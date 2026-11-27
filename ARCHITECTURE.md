# VORTEXFLOW: DISTRIBUTED EVENT STREAM AND REAL TIME FRAUD ENGINE
### Architectural Blueprint and Technical Specification

================================================================================
1. SYSTEM GOALS AND DOMAIN CONTEXT
================================================================================
Top enterprise employers and Tier 1 financial technology firms (such as Stripe, Amazon, Capital One, Bloomberg, Datadog) evaluate Java and Python candidates on four core engineering dimensions:
• High throughput stream ingestion without thread exhaustion
• Low latency stateful windowing (sliding window velocity detection)
• Fault tolerance patterns (Dead Letter Queues, retry budgets, exponential backoff)
• Clean distributed consistency (idempotency tokens, exact once processing semantics)

VortexFlow is engineered as a decoupled event stream pipeline:
• Java 21 Engine: Core transaction ingestion gateway, stateful sliding window accumulator, and virtual thread concurrency dispatcher.
• Python 3.13 Service: Vectorized risk rule evaluator, anomaly feature scorer, and high volume load benchmark harness.

================================================================================
2. COMPONENT ARCHITECTURE
================================================================================
```text
[ Client Traffic / Load Generator ]
               │
               ▼ (HTTP JSON Ingestion)
[ Java 21 Stream Gateway ]
   ├── Idempotency Filter (Token Cache)
   ├── Sliding Window Velocity Engine (Sliding 60 Second Time Windows)
   ├── Virtual Thread Dispatcher (Executors.newVirtualThreadPerTaskExecutor)
   └── Fault Tolerant Dead Letter Queue (Exponential Backoff with Jitter)
               │
               ▼ (Asynchronous Risk Evaluation Stream)
[ Python 3.13 Risk Scoring Service ]
   ├── Vectorized Heuristic Rules (Velocity, IP Anomaly, Rapid Geolocation Jumps)
   ├── Risk Score Classifier (Approved, Flagged, Denied)
   └── Prometheus Metric Instrumentation
```

================================================================================
3. CORE ALGORITHMS AND DATA STRUCTURES
================================================================================

1. Stateful Sliding Window Velocity Tracking:
• Data Structure: ConcurrentHashMap mapping account IDs to synchronized ArrayDeque timestamps.
• Algorithm: When a transaction arrives at timestamp T, timestamps older than (T minus 60 seconds) are evicted from the deque in O(k) amortized time.
• Rule Trigger: If the count of active transactions in the 60 second window exceeds the velocity threshold, the transaction is immediately flagged for review.

2. Distributed Idempotency Layer:
• Data Structure: Thread safe ConcurrentHashMap with automated TTL expiration.
• Invariant: If a client retries a transaction with identical transactionId, the cached evaluation is returned without duplicate processing or state corruption.

3. Dead Letter Queue (DLQ) with Exponential Backoff:
• Invariant: Downstream consumer degradation must not drop events or crash upstream ingest.
• Mechanism: Failed evaluations are retried up to 3 times with exponential backoff. Exhausted transactions route to a persistent DLQ audit log with error metadata.

================================================================================
4. VERIFICATION AND BENCHMARK OBJECTIVES
================================================================================
• Unit Test Coverage: 100 percent pass rate on core sliding window eviction, idempotency deduplication, and DLQ retry logic.
• Concurrency Stress Test: 50 concurrent worker threads processing interleaved transactions with zero race conditions or state corruption.
• Throughput Target: Processing 10,000+ events per second with sub millisecond median latency.
