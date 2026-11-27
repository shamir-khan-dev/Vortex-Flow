package com.vortexflow.core;

import java.util.ArrayDeque;
import java.util.concurrent.ConcurrentHashMap;

/*
Sliding window velocity tracking engine.
Tracks transaction timestamps per account over a configurable window.
Evicts stale timestamps in O(k) amortized time.
*/
public class SlidingWindowVelocityEngine {
    private final long windowDurationMs;
    private final int maxVelocityThreshold;
    private final ConcurrentHashMap<String, ArrayDeque<Long>> accountWindows = new ConcurrentHashMap<>();

    public SlidingWindowVelocityEngine(long windowDurationMs, int maxVelocityThreshold) {
        this.windowDurationMs = windowDurationMs;
        this.maxVelocityThreshold = maxVelocityThreshold;
    }

    /*
    Records a transaction timestamp and checks whether velocity threshold is exceeded.
    Synchronized on the deque per account to ensure thread safety without global locks.
    */
    public boolean recordAndCheckVelocityExceeded(String accountId, long currentTimestampMs) {
        ArrayDeque<Long> window = accountWindows.computeIfAbsent(accountId, k -> new ArrayDeque<>());

        synchronized (window) {
            long cutoffTimestamp = currentTimestampMs - windowDurationMs;

            /* Evict timestamps outside the active sliding window */
            while (!window.isEmpty() && window.peekFirst() < cutoffTimestamp) {
                window.pollFirst();
            }

            /* Record current transaction */
            window.addLast(currentTimestampMs);

            /* Return true if velocity exceeds allowed threshold */
            return window.size() > maxVelocityThreshold;
        }
    }

    public int getActiveWindowCount(String accountId, long currentTimestampMs) {
        ArrayDeque<Long> window = accountWindows.get(accountId);
        if (window == null) {
            return 0;
        }

        synchronized (window) {
            long cutoffTimestamp = currentTimestampMs - windowDurationMs;
            while (!window.isEmpty() && window.peekFirst() < cutoffTimestamp) {
                window.pollFirst();
            }
            return window.size();
        }
    }

    public void clear() {
        accountWindows.clear();
    }
}
