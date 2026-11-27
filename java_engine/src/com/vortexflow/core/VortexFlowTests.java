package com.vortexflow.core;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/*
Comprehensive automated test suite for VortexFlow.
Tests idempotency, sliding window eviction, DLQ handling,
and multithreaded concurrent load integrity.
*/
public class VortexFlowTests {

    private static void assertTrue(boolean condition, String message) {
        if (!condition) {
            System.err.println("TEST FAILURE: " + message);
            System.exit(1);
        }
    }

    private static void assertEquals(Object expected, Object actual, String message) {
        if (!expected.equals(actual)) {
            System.err.println("TEST FAILURE: " + message + " (Expected: " + expected + ", Actual: " + actual + ")");
            System.exit(1);
        }
    }

    /* Test 1: Idempotency deduplication guarantees exact once semantics */
    public static void testIdempotency() {
        VortexStreamEngine engine = new VortexStreamEngine(60000L, 5);

        Transaction tx = new Transaction("TX_1001", "ACC_A", 2500L, 1000L, "US", "192.168.1.1");

        EvaluationResult res1 = engine.evaluateTransaction(tx);
        assertEquals(DecisionStatus.APPROVED, res1.status(), "First submission should be approved");

        /* Re submit with identical transactionId */
        EvaluationResult res2 = engine.evaluateTransaction(tx);
        assertEquals(res1, res2, "Second submission should return exact cached instance");
        assertEquals(1L, engine.getTotalEventsProcessed(), "Total events processed should only count 1");

        engine.shutdown();
        System.out.println("PASS: testIdempotency");
    }

    /* Test 2: Sliding window velocity detection and eviction */
    public static void testSlidingWindowVelocity() {
        long windowDuration = 60000L; /* 60 seconds */
        int threshold = 3; /* Max 3 transactions per 60 seconds */
        VortexStreamEngine engine = new VortexStreamEngine(windowDuration, threshold);

        long baseTime = 100000L;

        /* Transactions 1, 2, 3 should be approved */
        for (int i = 1; i <= 3; i++) {
            Transaction tx = new Transaction("TX_VEL_" + i, "ACC_VELOCITY", 1000L, baseTime + (i * 1000L), "US", "10.0.0.1");
            EvaluationResult res = engine.evaluateTransaction(tx);
            assertEquals(DecisionStatus.APPROVED, res.status(), "Transaction " + i + " should be approved");
        }

        /* Transaction 4 exceeds threshold of 3 within window -> must be flagged */
        Transaction tx4 = new Transaction("TX_VEL_4", "ACC_VELOCITY", 1000L, baseTime + 4000L, "US", "10.0.0.1");
        EvaluationResult res4 = engine.evaluateTransaction(tx4);
        assertEquals(DecisionStatus.FLAGGED_FOR_REVIEW, res4.status(), "Transaction 4 should be flagged for review");
        assertEquals("VELOCITY_BURST_EXCEEDED_WINDOW_LIMIT", res4.reasonCode(), "Reason should indicate velocity burst");

        /* Transaction 5 occurs 70 seconds later -> previous timestamps evicted -> approved */
        Transaction tx5 = new Transaction("TX_VEL_5", "ACC_VELOCITY", 1000L, baseTime + 75000L, "US", "10.0.0.1");
        EvaluationResult res5 = engine.evaluateTransaction(tx5);
        assertEquals(DecisionStatus.APPROVED, res5.status(), "Transaction 5 after window cutoff should be approved");

        engine.shutdown();
        System.out.println("PASS: testSlidingWindowVelocity");
    }

    /* Test 3: High value single transaction risk threshold */
    public static void testHighValueThreshold() {
        VortexStreamEngine engine = new VortexStreamEngine(60000L, 5);

        /* $15,000.00 (1,500,000 cents) exceeds $10,000.00 threshold */
        Transaction tx = new Transaction("TX_WHALE", "ACC_WHALE", 1500000L, 1000L, "CA", "172.16.0.1");
        EvaluationResult res = engine.evaluateTransaction(tx);

        assertEquals(DecisionStatus.FLAGGED_FOR_REVIEW, res.status(), "Large transaction should be flagged");
        assertEquals("HIGH_VALUE_THRESHOLD_EXCEEDED", res.reasonCode(), "Reason should be high value");

        engine.shutdown();
        System.out.println("PASS: testHighValueThreshold");
    }

    /* Test 4: Dead letter queue routing */
    public static void testDeadLetterQueue() {
        DeadLetterQueue dlq = new DeadLetterQueue();
        Transaction failedTx = new Transaction("TX_FAIL", "ACC_ERR", 5000L, 1000L, "US", "127.0.0.1");

        dlq.routeToDlq(failedTx, "DOWNSTREAM_TIMEOUT_EXCEEDED", 3);
        assertEquals(1, dlq.size(), "DLQ should hold 1 failed entry");

        DeadLetterQueue.DeadLetterEntry entry = dlq.poll();
        assertEquals("TX_FAIL", entry.transaction().transactionId(), "Transaction ID must match");
        assertEquals("DOWNSTREAM_TIMEOUT_EXCEEDED", entry.failureReason(), "Failure reason must match");
        assertEquals(3, entry.retryAttempts(), "Retry attempts must match");

        System.out.println("PASS: testDeadLetterQueue");
    }

    /* Test 5: Massive concurrency test using Java 21 Virtual Threads */
    public static void testConcurrentLoadVirtualThreads() {
        int totalWorkers = 20;
        int txsPerWorker = 500;
        int expectedTotal = totalWorkers * txsPerWorker; /* 10,000 total transactions */

        VortexStreamEngine engine = new VortexStreamEngine(60000L, 10000);
        ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
        List<CompletableFuture<Void>> futures = new ArrayList<>();

        long startTime = System.currentTimeMillis();

        for (int w = 0; w < totalWorkers; w++) {
            final int workerId = w;
            CompletableFuture<Void> future = CompletableFuture.runAsync(() -> {
                for (int i = 0; i < txsPerWorker; i++) {
                    String txId = "TX_CONCUR_" + workerId + "_" + i;
                    String accId = "ACC_WORKER_" + (i % 50); /* 50 accounts shared across workers */
                    Transaction tx = new Transaction(txId, accId, 100L + i, System.currentTimeMillis(), "US", "10.0.0.1");
                    engine.evaluateTransaction(tx);
                }
            }, executor);
            futures.add(future);
        }

        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
        long elapsedMs = System.currentTimeMillis() - startTime;

        assertEquals((long)expectedTotal, engine.getTotalEventsProcessed(), "All concurrent transactions must be recorded");

        double throughput = (expectedTotal * 1000.0) / Math.max(elapsedMs, 1L);
        System.out.printf("PASS: testConcurrentLoadVirtualThreads (%d txs processed in %d ms | Throughput: %.1f tx/sec)\n", 
                          expectedTotal, elapsedMs, throughput);

        executor.close();
        engine.shutdown();
    }

    public static void main(String[] args) {
        System.out.println("Starting VortexFlow Automated Test Suite...\n");
        testIdempotency();
        testSlidingWindowVelocity();
        testHighValueThreshold();
        testDeadLetterQueue();
        testConcurrentLoadVirtualThreads();
        System.out.println("\nALL 5 AUTOMATED TEST SUITES PASSED SUCCESSFULLY.");
    }
}
