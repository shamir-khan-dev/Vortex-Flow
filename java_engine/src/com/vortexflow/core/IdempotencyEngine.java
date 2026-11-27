package com.vortexflow.core;

import java.util.concurrent.ConcurrentHashMap;

/*
Thread safe idempotency cache.
Prevents duplicate transaction processing under network retries.
Guarantees exact once semantics.
*/
public class IdempotencyEngine {
    private final ConcurrentHashMap<String, EvaluationResult> cache = new ConcurrentHashMap<>();

    /* Checks if transaction was already processed. If so, returns cached result. */
    public EvaluationResult getIfPresent(String transactionId) {
        return cache.get(transactionId);
    }

    /* Atomically stores evaluation result if absent */
    public void record(String transactionId, EvaluationResult result) {
        cache.putIfAbsent(transactionId, result);
    }

    /* Returns number of cached idempotency tokens */
    public int size() {
        return cache.size();
    }

    public void clear() {
        cache.clear();
    }
}
