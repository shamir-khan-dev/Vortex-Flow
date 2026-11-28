"""
VortexFlow Web Server & Streaming API Gateway
Provides REST and SSE endpoints for transaction risk screening, sliding window velocity tracking,
idempotency caching, DLQ fault tolerance, and load simulation.
"""

import asyncio
from collections import deque
from dataclasses import dataclass, field
import os
import random
import time
from typing import Any, Deque, Dict, List, Optional
import uuid

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from risk_engine import VortexRiskEngine, RiskAssessment

# ==============================================================================
# GATEWAY DATA STRUCTURES & ENGINE
# ==============================================================================

@dataclass
class DeadLetterRecord:
    transaction_id: str
    account_id: str
    amount_cents: int
    error_reason: str
    retry_count: int
    timestamp_epoch: float

class StreamGateway:
    """
    In-memory dual-core gateway abstraction:
    - Idempotency Cache: exact-once deduplication
    - Sliding Window Velocity: per-account 60s sliding window
    - Dead Letter Queue (DLQ): fault isolation with retry budget
    """
    def __init__(self, window_seconds: float = 60.0, max_velocity_threshold: int = 5):
        self.window_seconds = window_seconds
        self.max_velocity_threshold = max_velocity_threshold
        self.idempotency_cache: Dict[str, Dict[str, Any]] = {}
        self.account_windows: Dict[str, Deque[float]] = {}
        self.dead_letter_queue: List[DeadLetterRecord] = []
        self.total_processed: int = 0
        self.total_flagged: int = 0
        self.total_rejected: int = 0
        self.total_approved: int = 0

    def reset(self):
        self.idempotency_cache.clear()
        self.account_windows.clear()
        self.dead_letter_queue.clear()
        self.total_processed = 0
        self.total_flagged = 0
        self.total_rejected = 0
        self.total_approved = 0

    def check_idempotency(self, transaction_id: str) -> Optional[Dict[str, Any]]:
        return self.idempotency_cache.get(transaction_id)

    def record_idempotency(self, transaction_id: str, result: Dict[str, Any]):
        self.idempotency_cache[transaction_id] = result

    def record_and_get_velocity(self, account_id: str, current_time: float) -> int:
        if account_id not in self.account_windows:
            self.account_windows[account_id] = deque()

        window = self.account_windows[account_id]
        cutoff = current_time - self.window_seconds

        # Amortized O(k) eviction of stale timestamps
        while window and window[0] < cutoff:
            window.popleft()

        window.append(current_time)
        return len(window)

    def get_active_velocity(self, account_id: str, current_time: float) -> int:
        window = self.account_windows.get(account_id)
        if not window:
            return 0
        cutoff = current_time - self.window_seconds
        while window and window[0] < cutoff:
            window.popleft()
        return len(window)

    def push_dlq(self, transaction_id: str, account_id: str, amount_cents: int, error_reason: str, retries: int):
        record = DeadLetterRecord(
            transaction_id=transaction_id,
            account_id=account_id,
            amount_cents=amount_cents,
            error_reason=error_reason,
            retry_count=retries,
            timestamp_epoch=time.time()
        )
        self.dead_letter_queue.append(record)

# Singleton instances
stream_gateway = StreamGateway(window_seconds=60.0, max_velocity_threshold=5)
risk_engine = VortexRiskEngine(baseline_ticket_cents=5000)  # $50.00 baseline

# ==============================================================================
# FASTAPI APPLICATION SETUP
# ==============================================================================

app = FastAPI(
    title="VortexFlow Console & Streaming Gateway",
    description="Dual-core financial transaction screening and real-time fraud classification engine",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Request / Response Schemas
class EvaluateRequest(BaseModel):
    transaction_id: str = Field(..., description="Unique client transaction token")
    account_id: str = Field(..., description="Account identifier")
    amount_cents: int = Field(..., gt=0, description="Amount in cents (e.g. 5000 = $50.00)")
    country_code: str = Field("US", description="Two-letter ISO country code")
    previous_country: Optional[str] = Field(None, description="Previous transaction origin country")
    simulate_failure: bool = Field(False, description="Simulate downstream timeout / network disruption")

class EvaluateResponse(BaseModel):
    transaction_id: str
    account_id: str
    amount_cents: int
    amount_dollars: float
    decision: str
    risk_score: float
    reasons: List[str]
    velocity_count: int
    is_idempotent_hit: bool
    processing_time_micros: int
    dlq_retries: int = 0
    cached_at_epoch: Optional[float] = None

class StreamSimulateRequest(BaseModel):
    event_count: int = Field(100, ge=1, le=10000, description="Number of events to simulate")

# ==============================================================================
# API ROUTES
# ==============================================================================

@app.post("/api/evaluate", response_model=EvaluateResponse)
def evaluate_transaction(req: EvaluateRequest):
    start_ns = time.perf_counter_ns()
    now_epoch = time.time()

    # 1. Idempotency Check
    cached = stream_gateway.check_idempotency(req.transaction_id)
    if cached:
        cached_resp = dict(cached)
        cached_resp["is_idempotent_hit"] = True
        cached_resp["processing_time_micros"] = (time.perf_counter_ns() - start_ns) // 1000
        return EvaluateResponse(**cached_resp)

    # 2. Simulated Downstream Failure & DLQ Handling
    if req.simulate_failure:
        max_retries = 3
        # Invariant: Exhausted retries route to DLQ
        stream_gateway.push_dlq(
            transaction_id=req.transaction_id,
            account_id=req.account_id,
            amount_cents=req.amount_cents,
            error_reason="DOWNSTREAM_TIMEOUT_EXHAUSTED_RETRIES_EXPONENTIAL_BACKOFF",
            retries=max_retries
        )
        duration_micros = (time.perf_counter_ns() - start_ns) // 1000
        result_data = {
            "transaction_id": req.transaction_id,
            "account_id": req.account_id,
            "amount_cents": req.amount_cents,
            "amount_dollars": round(req.amount_cents / 100.0, 2),
            "decision": "DLQ_ROUTED",
            "risk_score": 100.0,
            "reasons": ["DOWNSTREAM_GATEWAY_TIMEOUT", "EXHAUSTED_3X_EXPONENTIAL_BACKOFF", "QUARANTINED_TO_DLQ"],
            "velocity_count": 0,
            "is_idempotent_hit": False,
            "processing_time_micros": duration_micros,
            "dlq_retries": max_retries,
            "cached_at_epoch": now_epoch
        }
        stream_gateway.record_idempotency(req.transaction_id, result_data)
        return EvaluateResponse(**result_data)

    # 3. Sliding Window Velocity Tracking (Amortized O(k) Eviction)
    velocity_count = stream_gateway.record_and_get_velocity(req.account_id, now_epoch)

    # 4. Multi-Factor Risk Assessment (Python Risk Engine)
    assessment: RiskAssessment = risk_engine.calculate_risk(
        transaction_id=req.transaction_id,
        amount_cents=req.amount_cents,
        velocity_count=velocity_count,
        country_code=req.country_code,
        previous_country=req.previous_country
    )

    # Invariant: If velocity exceeds gateway threshold (5), ensure flagged/reviewed status
    final_decision = assessment.decision
    final_reasons = list(assessment.reasons)
    if velocity_count > stream_gateway.max_velocity_threshold and final_decision == "APPROVED":
        final_decision = "FLAGGED_FOR_REVIEW"
        if "BURST_VELOCITY_CRITICAL_SPIKE" not in final_reasons:
            final_reasons.append("VELOCITY_BURST_EXCEEDED_WINDOW_LIMIT")

    # Invariant: OFAC sanctioned jurisdictions cannot be silently approved
    if req.country_code.upper() in risk_engine.HIGH_RISK_COUNTRIES and final_decision == "APPROVED":
        final_decision = "FLAGGED_FOR_REVIEW"

    duration_micros = (time.perf_counter_ns() - start_ns) // 1000

    # Aggregate counters
    stream_gateway.total_processed += 1
    if final_decision == "APPROVED":
        stream_gateway.total_approved += 1
    elif final_decision == "FLAGGED_FOR_REVIEW":
        stream_gateway.total_flagged += 1
    else:
        stream_gateway.total_rejected += 1

    result_data = {
        "transaction_id": req.transaction_id,
        "account_id": req.account_id,
        "amount_cents": req.amount_cents,
        "amount_dollars": round(req.amount_cents / 100.0, 2),
        "decision": final_decision,
        "risk_score": assessment.risk_score,
        "reasons": final_reasons,
        "velocity_count": velocity_count,
        "is_idempotent_hit": False,
        "processing_time_micros": duration_micros,
        "dlq_retries": 0,
        "cached_at_epoch": now_epoch
    }

    # 5. Commit to Idempotency Cache
    stream_gateway.record_idempotency(req.transaction_id, result_data)

    return EvaluateResponse(**result_data)

@app.post("/api/simulate-stream")
def simulate_stream(req: StreamSimulateRequest):
    """
    Simulates a high-concurrency burst of mixed financial transactions:
    - Normal everyday charges
    - Burst velocity attacks from simulated bad actors
    - Whale transactions exceeding threshold
    - Sanctioned country attempts
    """
    start_time = time.perf_counter()
    latencies: List[int] = []
    events_sample: List[Dict[str, Any]] = []

    normal_accounts = [f"ACC_USER_{i:03d}" for i in range(1, 25)]
    attacker_accounts = [f"ACC_ATTACKER_{i:02d}" for i in range(1, 4)]
    sanctioned_countries = ["KP", "IR", "SY", "CU"]
    standard_countries = ["US", "CA", "GB", "DE", "FR", "JP", "AU"]

    counts = {"APPROVED": 0, "FLAGGED_FOR_REVIEW": 0, "REJECTED": 0, "DLQ_ROUTED": 0}

    for i in range(req.event_count):
        tx_id = f"TX_BURST_{uuid.uuid4().hex[:8].upper()}"

        # 10% chance of attacker velocity burst, 5% high value, 5% sanctioned
        roll = random.random()
        if roll < 0.10:
            account = random.choice(attacker_accounts)
            amount = random.randint(500, 4500)
            country = "US"
            prev_country = "US"
        elif roll < 0.15:
            account = random.choice(normal_accounts)
            amount = random.randint(60000, 250000)  # $600 - $2,500
            country = random.choice(standard_countries)
            prev_country = country
        elif roll < 0.18:
            account = random.choice(normal_accounts)
            amount = random.randint(1000, 15000)
            country = random.choice(sanctioned_countries)
            prev_country = "US"
        elif roll < 0.22:
            account = random.choice(normal_accounts)
            amount = random.randint(2000, 8000)
            country = "CA"
            prev_country = "US"
        else:
            account = random.choice(normal_accounts)
            amount = random.randint(350, 9500)
            country = "US"
            prev_country = "US"

        t_start = time.perf_counter_ns()
        now_ep = time.time()
        vel = stream_gateway.record_and_get_velocity(account, now_ep)
        res = risk_engine.calculate_risk(tx_id, amount, vel, country, prev_country)

        decision = res.decision
        if vel > stream_gateway.max_velocity_threshold and decision == "APPROVED":
            decision = "FLAGGED_FOR_REVIEW"

        t_micros = (time.perf_counter_ns() - t_start) // 1000
        latencies.append(t_micros)
        counts[decision] = counts.get(decision, 0) + 1

        stream_gateway.total_processed += 1
        if decision == "APPROVED":
            stream_gateway.total_approved += 1
        elif decision == "FLAGGED_FOR_REVIEW":
            stream_gateway.total_flagged += 1
        else:
            stream_gateway.total_rejected += 1

        ev_dict = {
            "transaction_id": tx_id,
            "account_id": account,
            "amount_dollars": round(amount / 100.0, 2),
            "country": country,
            "velocity": vel,
            "score": res.risk_score,
            "decision": decision,
            "latency_micros": t_micros
        }
        # Keep last 25 events for preview
        if len(events_sample) < 25 or i >= (req.event_count - 15):
            events_sample.append(ev_dict)

    elapsed_sec = time.perf_counter() - start_time
    latencies.sort()
    n = len(latencies)

    throughput = req.event_count / max(elapsed_sec, 0.00001)
    p50 = latencies[int(n * 0.50)] if n else 0
    p95 = latencies[int(n * 0.95)] if n else 0
    p99 = latencies[int(n * 0.99)] if n else 0

    return {
        "total_processed": req.event_count,
        "elapsed_seconds": round(elapsed_sec, 4),
        "throughput_events_per_sec": round(throughput, 1),
        "approved_count": counts["APPROVED"],
        "flagged_count": counts["FLAGGED_FOR_REVIEW"],
        "rejected_count": counts["REJECTED"],
        "p50_latency_micros": p50,
        "p95_latency_micros": p95,
        "p99_latency_micros": p99,
        "events_sample": events_sample[-15:]
    }

@app.get("/api/stats")
def get_stats():
    now_ep = time.time()
    active_accounts = []
    cutoff = now_ep - stream_gateway.window_seconds

    for acc, win in list(stream_gateway.account_windows.items()):
        while win and win[0] < cutoff:
            win.popleft()
        if win:
            active_accounts.append({
                "account_id": acc,
                "active_window_txs": len(win),
                "last_active_seconds_ago": round(now_ep - win[-1], 1)
            })

    # Sort descending by active transactions
    active_accounts.sort(key=lambda x: x["active_window_txs"], reverse=True)

    return {
        "total_processed": stream_gateway.total_processed,
        "total_approved": stream_gateway.total_approved,
        "total_flagged": stream_gateway.total_flagged,
        "total_rejected": stream_gateway.total_rejected,
        "dlq_count": len(stream_gateway.dead_letter_queue),
        "idempotency_cache_size": len(stream_gateway.idempotency_cache),
        "active_accounts_tracked": len(active_accounts),
        "active_accounts": active_accounts[:10]
    }

@app.get("/api/dlq")
def get_dlq():
    items = [
        {
            "transaction_id": r.transaction_id,
            "account_id": r.account_id,
            "amount_dollars": round(r.amount_cents / 100.0, 2),
            "error_reason": r.error_reason,
            "retry_count": r.retry_count,
            "timestamp_epoch": r.timestamp_epoch,
            "timestamp_iso": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(r.timestamp_epoch))
        }
        for r in reversed(stream_gateway.dead_letter_queue)
    ]
    return {"count": len(items), "items": items}

@app.post("/api/dlq/clear")
def clear_dlq():
    count = len(stream_gateway.dead_letter_queue)
    stream_gateway.dead_letter_queue.clear()
    return {"cleared": count}

@app.post("/api/reset")
def reset_gateway():
    stream_gateway.reset()
    return {"status": "RESET_SUCCESSFUL"}

# ==============================================================================
# STATIC FILES & SINGLE PAGE APP
# ==============================================================================

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
os.makedirs(STATIC_DIR, exist_ok=True)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

@app.get("/")
def serve_index():
    index_file = os.path.join(STATIC_DIR, "index.html")
    if os.path.exists(index_file):
        return FileResponse(
            index_file, 
            headers={"Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache"}
        )
    return {"message": "VortexFlow API is running. UI index.html not yet built."}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("web_server:app", host="127.0.0.1", port=8000, reload=False)
