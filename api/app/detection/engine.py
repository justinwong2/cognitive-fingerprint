from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime
from math import sqrt
from statistics import fmean

from app.detection.models import (
    FEATURE_GROUP_LABELS,
    AlertTier,
    BaselineStats,
    DailyFeatureVector,
    DetectionResult,
    FeatureGroup,
    StoredDailyFeatureVector,
    feature_group_from_key,
    flatten_feature_groups,
)

MIN_BASELINE_DAYS = 14
TARGET_BASELINE_DAYS = 21
GROUP_DRIFT_Z = 1.5
# Persistence is measured PER GROUP (consecutive days that one group stays drifted), not by a
# shared "any group drifted" counter. Tier 1 = at least one group drifted for this many days;
# Tier 2 = at least TIER2_MIN_GROUPS groups each drifted for TIER2_SUSTAINED_DAYS. Requiring the
# same signals to persist is what keeps a single noisy signal from escalating to a family alert.
TIER1_SUSTAINED_DAYS = 3
TIER2_SUSTAINED_DAYS = 5
TIER2_MIN_GROUPS = 2
MIN_ACTIVE_MINUTES = 10.0
MIN_STD_DEV = 0.001


class DriftDetector:
    """Personal-baseline detector for daily aggregate feature vectors."""

    def evaluate(
        self,
        *,
        payload: DailyFeatureVector,
        history: list[StoredDailyFeatureVector],
        baseline: BaselineStats | None,
    ) -> tuple[DetectionResult, BaselineStats | None]:
        if not _is_usable(payload):
            result = DetectionResult(
                user_id=payload.user_id,
                date=payload.date,
                composite_deviation=0.0,
                alert_tier="tier_0",
                drifting_feature_groups=[],
                recovered_confound=True,
                plain_language_summary="Today does not have enough regular use to compare with the usual baseline.",
            )
            return result, baseline

        if baseline is None:
            candidate_baseline = self._maybe_build_baseline(payload, history)
            result = DetectionResult(
                user_id=payload.user_id,
                date=payload.date,
                composite_deviation=0.0,
                alert_tier="tier_0",
                drifting_feature_groups=[],
                recovered_confound=False,
                plain_language_summary=(
                    "A personal baseline is being built from usable days."
                    if candidate_baseline is None
                    else "A personal baseline is ready; new days will be compared with usual patterns."
                ),
            )
            return result, candidate_baseline

        result, updated_baseline = self._score_against_baseline(payload, baseline)
        return result, updated_baseline

    def _maybe_build_baseline(
        self,
        payload: DailyFeatureVector,
        history: list[StoredDailyFeatureVector],
    ) -> BaselineStats | None:
        usable_records = [record for record in history if _is_usable(record)]
        usable_records.append(StoredDailyFeatureVector(**payload.model_dump()))
        usable_records.sort(key=lambda record: record.date)

        if len(usable_records) < MIN_BASELINE_DAYS:
            return None

        baseline_records = usable_records[:TARGET_BASELINE_DAYS]
        vectors = [flatten_feature_groups(record.feature_groups) for record in baseline_records]
        common_features = set(vectors[0])
        for vector in vectors[1:]:
            common_features &= set(vector)

        means: dict[str, float] = {}
        deviations: dict[str, float] = {}
        for feature in sorted(common_features):
            values = [vector[feature] for vector in vectors]
            mean = fmean(values)
            variance = fmean([(value - mean) ** 2 for value in values])
            means[feature] = mean
            deviations[feature] = max(sqrt(variance), MIN_STD_DEV)

        return BaselineStats(
            user_id=payload.user_id,
            schema_version=payload.schema_version,
            baseline_start=baseline_records[0].date,
            baseline_end=baseline_records[-1].date,
            usable_days=len(baseline_records),
            feature_means=means,
            feature_standard_deviations=deviations,
            cusum_state={},
            updated_at=datetime.now(tz=UTC),
        )

    def _score_against_baseline(
        self, payload: DailyFeatureVector, baseline: BaselineStats
    ) -> tuple[DetectionResult, BaselineStats]:
        vector = flatten_feature_groups(payload.feature_groups)
        feature_scores: dict[str, float] = {}
        for feature, mean in baseline.feature_means.items():
            if feature in vector:
                deviation = baseline.feature_standard_deviations.get(feature, MIN_STD_DEV)
                feature_scores[feature] = abs(
                    (vector[feature] - mean) / max(deviation, MIN_STD_DEV)
                )

        group_scores: dict[FeatureGroup, list[float]] = defaultdict(list)
        for feature, score in feature_scores.items():
            group_scores[feature_group_from_key(feature)].append(score)

        group_deviations = {
            group: fmean(scores) for group, scores in group_scores.items() if scores
        }
        today_drifting: set[FeatureGroup] = {
            group for group, score in group_deviations.items() if score >= GROUP_DRIFT_Z
        }

        composite_deviation = fmean(feature_scores.values()) if feature_scores else 0.0
        updated_cusum = dict(baseline.cusum_state)

        # Per-group persistence: consecutive days each group has stayed drifted. Tiering is driven
        # by these counters so a tier reflects the SAME signal(s) persisting, not unrelated
        # day-to-day crossings across different groups.
        group_run_lengths: dict[FeatureGroup, int] = {}
        for group in ("keystroke", "linguistic", "mouse", "usage"):
            previous = int(updated_cusum.get(group, 0))
            run_length = previous + 1 if group in today_drifting else 0
            group_run_lengths[group] = run_length
            updated_cusum[group] = run_length

        # "composite" tracks the length of the current drift episode (any group drifting). It is
        # used for alert-episode dedup (see app.notifications.alerting), not for tier decisions.
        episode_length = int(updated_cusum.get("composite", 0))
        episode_length = episode_length + 1 if today_drifting else 0
        updated_cusum["composite"] = episode_length

        persistent_groups: list[FeatureGroup] = sorted(
            group for group, run in group_run_lengths.items() if run >= TIER1_SUSTAINED_DAYS
        )
        multi_signal_groups = [
            group for group, run in group_run_lengths.items() if run >= TIER2_SUSTAINED_DAYS
        ]

        tier: AlertTier = "tier_0"
        if persistent_groups:
            tier = "tier_1"
        if len(multi_signal_groups) >= TIER2_MIN_GROUPS:
            tier = "tier_2"

        result = DetectionResult(
            user_id=payload.user_id,
            date=payload.date,
            composite_deviation=round(composite_deviation, 3),
            alert_tier=tier,
            drifting_feature_groups=persistent_groups,
            recovered_confound=False,
            plain_language_summary=_summary_for_tier(tier, persistent_groups),
        )
        updated_baseline = baseline.model_copy(
            update={"cusum_state": updated_cusum, "updated_at": datetime.now(tz=UTC)}
        )
        return result, updated_baseline


def _is_usable(payload: DailyFeatureVector) -> bool:
    if not payload.quality.usable_day:
        return False
    usage = payload.feature_groups.get("usage", {})
    active_minutes = usage.get("active_minutes")
    if active_minutes is not None and active_minutes < MIN_ACTIVE_MINUTES:
        return False
    return True


def _summary_for_tier(tier: str, drifting_groups: list[FeatureGroup]) -> str:
    if tier == "tier_2":
        labels = [FEATURE_GROUP_LABELS[group] for group in drifting_groups]
        return f"Several usual patterns have shifted for multiple days: {', '.join(labels)}."
    if tier == "tier_1":
        return "A few patterns have shifted from the usual baseline and are being watched."
    return "Patterns are within the usual personal range."
