"""
VortexFlow Web API & Pipeline Tests
Verifies REST API endpoints, idempotency caching, sliding window velocity detection,
multi-factor risk scoring, DLQ routing, and load simulation.
"""

import pytest
from fastapi.testclient import TestClient
from web_server import app, stream_gateway

@pytest.fixture(autouse=True)
def reset_state():
    """Reset gateway memory state between test runs."""
    stream_gateway.reset()
    yield
    stream_gateway.reset()

client = TestClient(app)

def test_evaluate_standard_approved():
    payload = {
        "transaction_id": "TX_TEST_001",
        "account_id": "ACC_ALICE",
        "amount_cents": 3500,  # $35.00
        "country_code": "US",
        "previous_country": "US"
    }
    response = client.post("/api/evaluate", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["transaction_id"] == "TX_TEST_001"
    assert data["decision"] == "APPROVED"
    assert data["is_idempotent_hit"] is False
    assert data["velocity_count"] == 1
    assert data["risk_score"] < 40.0

def test_idempotency_deduplication():
    payload = {
        "transaction_id": "TX_TEST_DUP_99",
        "account_id": "ACC_BOB",
        "amount_cents": 5000,
        "country_code": "US"
    }
    # First submission
    r1 = client.post("/api/evaluate", json=payload)
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["is_idempotent_hit"] is False

    # Second submission with same transaction_id
    r2 = client.post("/api/evaluate", json=payload)
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["is_idempotent_hit"] is True
    assert d2["transaction_id"] == d1["transaction_id"]
    assert d2["decision"] == d1["decision"]
    assert d2["risk_score"] == d1["risk_score"]

def test_sliding_window_burst_velocity():
    account_id = "ACC_ATTACKER_01"
    # Send 6 rapid transactions
    results = []
    for i in range(6):
        tx_id = f"TX_BURST_{i}"
        resp = client.post("/api/evaluate", json={
            "transaction_id": tx_id,
            "account_id": account_id,
            "amount_cents": 1500,
            "country_code": "US"
        })
        assert resp.status_code == 200
        results.append(resp.json())

    # The 6th transaction must have velocity_count == 6 and be flagged or rejected due to velocity
    assert results[-1]["velocity_count"] == 6
    assert results[-1]["decision"] in ("FLAGGED_FOR_REVIEW", "REJECTED")
    assert any("VELOCITY" in r for r in results[-1]["reasons"])

def test_sanctioned_country_rejection():
    payload = {
        "transaction_id": "TX_SANCTION_01",
        "account_id": "ACC_CHUCK",
        "amount_cents": 10000,
        "country_code": "KP"
    }
    resp = client.post("/api/evaluate", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["decision"] in ("FLAGGED_FOR_REVIEW", "REJECTED")
    assert any("SANCTION" in r for r in data["reasons"])

def test_dead_letter_queue_failure_and_retries():
    payload = {
        "transaction_id": "TX_FAULTY_001",
        "account_id": "ACC_FAULT",
        "amount_cents": 2000,
        "country_code": "US",
        "simulate_failure": True
    }
    resp = client.post("/api/evaluate", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["decision"] == "DLQ_ROUTED"
    assert data["dlq_retries"] == 3

    # Check DLQ endpoint
    dlq_resp = client.get("/api/dlq")
    assert dlq_resp.status_code == 200
    dlq_list = dlq_resp.json()["items"]
    assert len(dlq_list) >= 1
    assert any(item["transaction_id"] == "TX_FAULTY_001" for item in dlq_list)

def test_simulate_stream_endpoint():
    resp = client.post("/api/simulate-stream", json={"event_count": 50})
    assert resp.status_code == 200
    summary = resp.json()
    assert summary["total_processed"] == 50
    assert summary["throughput_events_per_sec"] > 0
    assert "approved_count" in summary
    assert "flagged_count" in summary
    assert "rejected_count" in summary
    assert "p50_latency_micros" in summary
