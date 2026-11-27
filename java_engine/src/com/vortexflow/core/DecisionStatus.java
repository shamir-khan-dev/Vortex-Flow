package com.vortexflow.core;

/*
Decision classification produced by the fraud evaluation pipeline.
*/
public enum DecisionStatus {
    APPROVED,
    FLAGGED_FOR_REVIEW,
    REJECTED
}
