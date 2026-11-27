"""
VortexFlow Python Risk Scoring Engine
Calculates composite risk scores across transaction events using multi factor heuristic weights.
"""

from dataclasses import dataclass
from typing import Dict, List, Optional
import time

@dataclass(frozen=True)
class RiskAssessment:
    transaction_id: str
    risk_score: float
    decision: str
    reasons: List[str]
    processing_time_micros: int

class VortexRiskEngine:
    # Risk score decision boundaries
    THRESHOLD_APPROVE = 40.0
    THRESHOLD_REVIEW = 75.0

    HIGH_RISK_COUNTRIES = {"KP", "IR", "SY", "CU"}

    def __init__(self, baseline_ticket_cents: int = 5000):
        self.baseline_ticket_cents = baseline_ticket_cents

    def calculate_risk(
        self,
        transaction_id: str,
        amount_cents: int,
        velocity_count: int,
        country_code: str,
        previous_country: Optional[str] = None
    ) -> RiskAssessment:
        start_ns = time.perf_counter_ns()
        reasons: List[str] = []
        score = 0.0

        # 1. Amount Risk Factor (weight 35)
        if amount_cents <= 0:
            raise ValueError("Amount must be strictly positive")
        
        amount_ratio = amount_cents / self.baseline_ticket_cents
        if amount_ratio > 10.0:
            score += 35.0
            reasons.append("TICKET_SIZE_EXCEEDS_10X_BASELINE")
        elif amount_ratio > 4.0:
            score += 20.0
            reasons.append("TICKET_SIZE_EXCEEDS_4X_BASELINE")
        elif amount_ratio > 2.0:
            score += 10.0

        # 2. Velocity Risk Factor (weight 50)
        if velocity_count > 5:
            score += 50.0
            reasons.append("BURST_VELOCITY_CRITICAL_SPIKE")
        elif velocity_count > 3:
            score += 40.0
            reasons.append("BURST_VELOCITY_ELEVATED")
        elif velocity_count > 1:
            score += 15.0

        # 3. Geolocation and Cross Border Risk Factor (weight 25)
        country_upper = country_code.upper()
        if country_upper in self.HIGH_RISK_COUNTRIES:
            score += 25.0
            reasons.append("SANCTIONED_OR_HIGH_RISK_JURISDICTION")
        elif previous_country and previous_country.upper() != country_upper:
            score += 15.0
            reasons.append("RAPID_CROSS_BORDER_GEO_JUMP")

        # Cap score at 100.0
        final_score = min(score, 100.0)

        # Decision classification
        if final_score < self.THRESHOLD_APPROVE:
            decision = "APPROVED"
            if not reasons:
                reasons.append("ALL_HEURISTICS_NORMAL")
        elif final_score < self.THRESHOLD_REVIEW:
            decision = "FLAGGED_FOR_REVIEW"
        else:
            decision = "REJECTED"

        elapsed_micros = (time.perf_counter_ns() - start_ns) // 1000

        return RiskAssessment(
            transaction_id=transaction_id,
            risk_score=final_score,
            decision=decision,
            reasons=reasons,
            processing_time_micros=elapsed_micros
        )
