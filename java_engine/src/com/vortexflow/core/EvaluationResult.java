package com.vortexflow.core;

/*
Result object returned after stream evaluation.
*/
public record EvaluationResult(
    String transactionId,
    DecisionStatus status,
    String reasonCode,
    long evaluationLatencyMicros
) {}
