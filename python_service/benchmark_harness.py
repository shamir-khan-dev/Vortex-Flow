"""
VortexFlow Asynchronous Load and Benchmark Harness
Simulates high concurrency transaction ingestion pipelines and measures latency percentiles.
"""

import asyncio
import time
from typing import List
from risk_engine import VortexRiskEngine, RiskAssessment

async def worker_task(
    engine: VortexRiskEngine, 
    worker_id: int, 
    iterations: int, 
    results_collector: List[int]
):
    for i in range(iterations):
        tx_id = f"TX_BENCH_{worker_id}_{i}"
        amount = 2500 + (i % 5000)
        velocity = (i % 7) + 1
        country = "US" if i % 10 != 0 else "CA"
        
        assessment = engine.calculate_risk(
            transaction_id=tx_id,
            amount_cents=amount,
            velocity_count=velocity,
            country_code=country
        )
        results_collector.append(assessment.processing_time_micros)

async def run_benchmark(total_workers: int = 25, tx_per_worker: int = 1000):
    engine = VortexRiskEngine()
    latencies: List[int] = []
    
    total_tx = total_workers * tx_per_worker
    start_time = time.perf_counter()

    tasks = [
        worker_task(engine, w, tx_per_worker, latencies)
        for w in range(total_workers)
    ]
    await asyncio.gather(*tasks)

    elapsed_sec = time.perf_counter() - start_time
    latencies.sort()

    throughput = total_tx / max(elapsed_sec, 0.0001)
    p50 = latencies[int(len(latencies) * 0.50)]
    p95 = latencies[int(len(latencies) * 0.95)]
    p99 = latencies[int(len(latencies) * 0.99)]

    print(f"VortexFlow Python Benchmark Results:")
    print(f"Total Transactions Processed: {total_tx}")
    print(f"Wall Clock Time: {elapsed_sec:.4f} seconds")
    print(f"Throughput: {throughput:.1f} events/sec")
    print(f"p50 Latency: {p50} microseconds")
    print(f"p95 Latency: {p95} microseconds")
    print(f"p99 Latency: {p99} microseconds")

    return throughput, p50, p95, p99

if __name__ == "__main__":
    asyncio.run(run_benchmark())
