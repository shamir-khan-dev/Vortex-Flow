package com.vortexflow.core;

import java.util.concurrent.ConcurrentLinkedQueue;

/*
Dead Letter Queue (DLQ) for failed or unprocessable stream events.
Provides auditability and prevents system halt when consumers degrade.
*/
public class DeadLetterQueue {

    public record DeadLetterEntry(
        Transaction transaction,
        String failureReason,
        int retryAttempts,
        long failedTimestampMs
    ) {}

    private final ConcurrentLinkedQueue<DeadLetterEntry> queue = new ConcurrentLinkedQueue<>();

    public void routeToDlq(Transaction transaction, String reason, int attempts) {
        queue.add(new DeadLetterEntry(transaction, reason, attempts, System.currentTimeMillis()));
    }

    public int size() {
        return queue.size();
    }

    public DeadLetterEntry poll() {
        return queue.poll();
    }

    public void clear() {
        queue.clear();
    }
}
