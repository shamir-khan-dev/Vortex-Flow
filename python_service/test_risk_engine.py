"""
Automated Pytest Suite for VortexFlow Risk Engine
Validates heuristic boundaries, cross border logic, and input invariants.
"""

import pytest
from risk_engine import VortexRiskEngine

@pytest.fixture
def engine():
    return VortexRiskEngine(baseline_ticket_cents=5000)

def test_standard_transaction_approved(engine):
    assessment = engine.calculate_risk(
        transaction_id="TX_NORMAL",
        amount_cents=2500,
        velocity_count=1,
        country_code="US"
    )
    assert assessment.decision == "APPROVED"
    assert assessment.risk_score < 40.0
    assert "ALL_HEURISTICS_NORMAL" in assessment.reasons

def test_high_velocity_spike_flagged(engine):
    assessment = engine.calculate_risk(
        transaction_id="TX_VELOCITY",
        amount_cents=3000,
        velocity_count=4,
        country_code="US"
    )
    assert assessment.decision == "FLAGGED_FOR_REVIEW"
    assert assessment.risk_score >= 40.0
    assert "BURST_VELOCITY_ELEVATED" in assessment.reasons

def test_critical_fraud_rejected(engine):
    # Combines 10x baseline amount, critical velocity, and cross border jump
    assessment = engine.calculate_risk(
        transaction_id="TX_FRAUD",
        amount_cents=60000,
        velocity_count=6,
        country_code="KP",
        previous_country="US"
    )
    assert assessment.decision == "REJECTED"
    assert assessment.risk_score >= 75.0
    assert "SANCTIONED_OR_HIGH_RISK_JURISDICTION" in assessment.reasons
    assert "BURST_VELOCITY_CRITICAL_SPIKE" in assessment.reasons
    assert "TICKET_SIZE_EXCEEDS_10X_BASELINE" in assessment.reasons

def test_rapid_cross_border_geo_jump(engine):
    assessment = engine.calculate_risk(
        transaction_id="TX_JUMP",
        amount_cents=2000,
        velocity_count=1,
        country_code="GB",
        previous_country="CA"
    )
    assert "RAPID_CROSS_BORDER_GEO_JUMP" in assessment.reasons
    assert assessment.risk_score == 15.0

def test_invalid_negative_amount_raises(engine):
    with pytest.raises(ValueError, match="Amount must be strictly positive"):
        engine.calculate_risk(
            transaction_id="TX_BAD",
            amount_cents=0,
            velocity_count=1,
            country_code="US"
        )
