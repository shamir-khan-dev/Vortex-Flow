package com.vortexflow.core;

/*
Immutable transaction event payload.
Uses modern Java 21 Record features for zero boilerplate and built in thread safety.
*/
public record Transaction(
    String transactionId,
    String accountId,
    long amountCents,
    long timestampMs,
    String countryCode,
    String ipAddress
) {
    public Transaction {
        if (transactionId == null || transactionId.isBlank()) {
            throw new IllegalArgumentException("transactionId cannot be null or empty");
        }
        if (accountId == null || accountId.isBlank()) {
            throw new IllegalArgumentException("accountId cannot be null or empty");
        }
        if (amountCents <= 0) {
            throw new IllegalArgumentException("amountCents must be positive");
        }
    }
}
