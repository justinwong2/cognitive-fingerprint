"""Oracle detectability bound: eval-only tooling, never a production detector.

The oracle answers one question (plan task A2): what is the best possible
detection performance this synthetic world allows? It consumes the generator's
true per-day superposed domain states (``GroundTruthDay.domain_observed`` -
base domain wobble + drift, exactly what an ideal metric-fusion detector could
at best recover), knows the world's true AR(1) parameters and the population
drift direction (which domains drift loads on), and runs a whitened one-sided
CUSUM on the matched-filter combination of the domain innovations.

Hard rules:

- It must NOT read ``drift_component`` (or the per-user jittered drift
  loadings); that would be a trivially perfect detector rather than an
  information bound. It reads only the ``*_observed`` superpositions.
- It only ever runs on the tune profile (guarded in the harness and CLI); its
  numbers are a tune-side analysis reference, never a reportable result.
"""

from __future__ import annotations

from math import sqrt
from typing import Literal

from app.detection.types import Tier, TierState
from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import SyntheticConfig
from app.synthetic.world import GeneratedUser

DETECTOR_NAME = "oracle-bound-v1"

OracleDecisionRule = Literal["matched_filter", "all_domains"]

# Whitened-CUSUM defaults, chosen by the tune-profile grid sweep in
# scripts/oracle_sweep.py against the stable/confound false-positive budgets
# (see tasks/oracle-bound-findings.md; re-swept at Checkpoint 2 on the
# multi-latent world). k is in innovation-SD units; h is the one-sided
# decision interval. Rules:
#   matched_filter - one CUSUM on the drift-direction-weighted sum of domain
#                    innovations (magnitude-optimal, but a single-domain
#                    excursion can fool it);
#   all_domains    - one CUSUM per drift-loaded domain, Tier 2 only when ALL
#                    alarm (confound-robust: the bound for the multi-signal
#                    detector class the product actually ships).
DEFAULT_DECISION_RULE: OracleDecisionRule = "all_domains"
DEFAULT_ALLOWANCE_K = 0.25
DEFAULT_DECISION_H = 8.0


class OracleDetector:
    """Whitened one-sided CUSUM(s) over the drift-loaded domain innovations."""

    name = DETECTOR_NAME

    def __init__(
        self,
        user: GeneratedUser,
        config: SyntheticConfig,
        *,
        allowance_k: float = DEFAULT_ALLOWANCE_K,
        decision_h: float = DEFAULT_DECISION_H,
        decision_rule: OracleDecisionRule = DEFAULT_DECISION_RULE,
    ) -> None:
        self._ground_truth = user.ground_truth
        # Population drift direction (which domains decline loads on) is fair
        # matched-filter knowledge; the per-user jittered loadings are not.
        self._drift_domains = dict(config.drift.domain_loadings)
        self._processes = {domain: config.latent_states[domain] for domain in self._drift_domains}
        self._filter_norm = sqrt(sum(c * c for c in self._drift_domains.values()))
        self._allowance_k = allowance_k
        self._decision_h = decision_h
        self._decision_rule: OracleDecisionRule = decision_rule
        self.start_user()

    def start_user(self) -> None:
        self._cusum = 0.0
        self._domain_cusums = dict.fromkeys(self._drift_domains, 0.0)
        self._next_truth_index = 0
        self._previous: dict[str, float | None] = {domain: None for domain in self._drift_domains}

    def observe_day(self, day: DailyFeatureVectorRequest) -> TierState:
        # Ground truth exists for every calendar day (absent days included);
        # advance through everything up to the observed date so the CUSUMs see
        # the same superposed trajectories regardless of presence gaps.
        while (
            self._next_truth_index < len(self._ground_truth)
            and self._ground_truth[self._next_truth_index].date <= day.date
        ):
            truth = self._ground_truth[self._next_truth_index]
            self._next_truth_index += 1

            innovations: dict[str, float] = {}
            ready = True
            for domain in self._drift_domains:
                state = truth.domain_observed[domain]
                previous = self._previous[domain]
                self._previous[domain] = state
                if previous is None:
                    ready = False
                    continue
                process = self._processes[domain]
                innovations[domain] = (
                    state - process.ar_coefficient * previous
                ) / process.innovation_sd
            if not ready:
                continue

            weighted = sum(
                loading * innovations[domain] for domain, loading in self._drift_domains.items()
            )
            self._cusum = max(0.0, self._cusum + weighted / self._filter_norm - self._allowance_k)
            for domain, innovation_z in innovations.items():
                self._domain_cusums[domain] = max(
                    0.0,
                    self._domain_cusums[domain] + innovation_z - self._allowance_k,
                )

        level = (
            self._cusum
            if self._decision_rule == "matched_filter"
            else min(self._domain_cusums.values())
        )
        if level >= self._decision_h:
            tier = Tier.TIER_2
        elif level >= self._decision_h / 2.0:
            tier = Tier.TIER_1
        else:
            tier = Tier.TIER_0
        return TierState(tier=tier, composite_z=level)
