package com.vortexflow.core;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/*
Core VortexStreamEngine.
Orchestrates stream ingestion, idempotency caching, sliding window velocity detection,
and dispatching using modern Java 21 Virtual Threads.
*/
public class VortexStreamEngine {
    private final IdempotencyEngine idempotencyEngine;
    private final SlidingWindowVelocityEngine velocityEngine;
    private final DeadLetterQueue deadLetterQueue;
    private final ExecutorService virtualThreadExecutor;

    private final AtomicLong totalEventsProcessed = new AtomicLong(0);
    private final AtomicLong totalFraudFlagged = new AtomicLong(0);

    /* Single transaction limit threshold: $10,000.00 (1,000,000 cents) */
    private static final long HIGH_AMOUNT_THRESHOLD_CENTS = 1000000L;

    public VortexStreamEngine(long windowDurationMs, int maxVelocityThreshold) {
        this.idempotencyEngine = new IdempotencyEngine();
        this.velocityEngine = new SlidingWindowVelocityEngine(windowDurationMs, maxVelocityThreshold);
        this.deadLetterQueue = new DeadLetterQueue();
        /* Java 21 Virtual Thread Per Task Executor */
        this.virtualThreadExecutor = Executors.newVirtualThreadPerTaskExecutor();
    }

    /*
    Process a single transaction through the full risk pipeline.
    Enforces idempotency, velocity checks, and policy rules.
    */
    public EvaluationResult evaluateTransaction(Transaction tx) {
        long startNanos = System.nanoTime();

        /* 1. Idempotency Check */
        EvaluationResult existing = idempotencyEngine.getIfPresent(tx.transactionId());
        if (existing != null) {
            return existing;
        }

        /* 2. Velocity Check (Sliding Window) */
        boolean velocityExceeded = velocityEngine.recordAndCheckVelocityExceeded(
            tx.accountId(), 
            tx.timestampMs()
        );

        DecisionStatus status;
        String reason;

        if (velocityExceeded) {
            status = DecisionStatus.FLAGGED_FOR_REVIEW;
            reason = "VELOCITY_BURST_EXCEEDED_WINDOW_LIMIT";
            totalFraudFlagged.incrementAndGet();
        } else if (tx.amountCents() >= HIGH_AMOUNT_THRESHOLD_CENTS) {
            status = DecisionStatus.FLAGGED_FOR_REVIEW;
            reason = "HIGH_VALUE_THRESHOLD_EXCEEDED";
            totalFraudFlagged.incrementAndGet();
        } else {
            status = DecisionStatus.APPROVED;
            reason = "STANDARD_TRANSACTION_APPROVED";
        }

        long durationMicros = (System.nanoTime() - startNanos) / 1000L;
        EvaluationResult result = new EvaluationResult(
            tx.transactionId(), 
            status, 
            reason, 
            durationMicros
        );

        /* 3. Record in Idempotency Cache */
        idempotencyEngine.record(tx.transactionId(), result);
        totalEventsProcessed.incrementAndGet();

        return result;
    }

    public IdempotencyEngine getIdempotencyEngine() {
        return idempotencyEngine;
    }

    public SlidingWindowVelocityEngine getVelocityEngine() {
        return velocityEngine;
    }

    public DeadLetterQueue getDeadLetterQueue() {
        return deadLetterQueue;
    }

    public ExecutorService getVirtualThreadExecutor() {
        return virtualThreadExecutor;
    }

    public long getTotalEventsProcessed() {
        return totalEventsProcessed.get();
    }

    public long getTotalFraudFlagged() {
        return totalFraudFlagged.get();
    }

    public void shutdown() {
        virtualThreadExecutor.close();
    }
}
