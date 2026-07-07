"""Shared dashboard model: one drift-detector-v2 replay behind every read view.

M4 decision #1/#5: the plain-language dashboard is computed server-side, once,
by the shipped v2 detector, and the same JSON contract backs the desktop user
dashboard, the caregiver page, and self-status — so the user and caregiver are
provably looking at the same computation (design-doc §11 invariant). Detection
is re-run on demand over stored daily vectors; no detection-results
persistence exists.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, ConfigDict

from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.detection.config import DetectionConfig
from app.detection.detector import _configured_metric_keys
from app.detection.detector_v2 import DriftDetectorV2
from app.detection.types import DetectionResult, Tier
from app.notifications.disclosure import CaregiverDisclosure
from app.notifications.renderer import FEATURE_GROUP_LABELS
from app.routes.daily_features import DailyFeatureVectorRequest, serialize_daily_feature


class DashboardStatus(BaseModel):
    """Plain-language, second-person tier copy shown on the user dashboard."""

    headline: str
    detail: str

    model_config = ConfigDict(extra="forbid")


class DashboardGroup(BaseModel):
    """One plain-language feature-group status chip (drifting / steady)."""

    key: str
    label: str
    drifting: bool

    model_config = ConfigDict(extra="forbid")


class SteadinessPoint(BaseModel):
    """One replayed day on the overall-steadiness line.

    ``composite_z`` is null for days the detector did not score: the baseline
    calibration window, the whitener-seed day, and thin days. Nulls render as
    gaps, never as fake zeros.
    """

    date: date
    composite_z: float | None
    tier: int

    model_config = ConfigDict(extra="forbid")


class DashboardModel(BaseModel):
    """The shared dashboard contract for GET /v1/users/{user_id}/dashboard.

    ``tier`` and ``status`` are null while ``calibrating`` so a short history
    never surfaces a bogus tier or drift language.
    """

    user_id: str
    calibrating: bool
    usable_day_count: int
    baseline_usable_days: int
    tier: str | None
    status: DashboardStatus | None
    groups: list[DashboardGroup]
    overall_steadiness: list[SteadinessPoint]
    caregiver_disclosure: CaregiverDisclosure

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class DashboardComputation:
    """A built model plus the raw latest result for disclosure resolution."""

    model: DashboardModel
    latest_result: DetectionResult


# Second-person variants of the caregiver status copy; same calm register, no
# clinical certainty language (renderer.BANNED_WORDS must never appear here).
_STATUS_COPY: dict[Tier, tuple[str, str]] = {
    Tier.TIER_0: (
        "Things look steady.",
        "Your everyday patterns are close to your usual self.",
    ),
    Tier.TIER_1: (
        "A small shift worth noting.",
        "A few patterns have wobbled a little recently. Often this is nothing — "
        "worth a gentle check-in.",
    ),
    Tier.TIER_2: (
        "A sustained change across a few signals.",
        "Several patterns have stayed different from your usual baseline for a while. "
        "This isn't a diagnosis, but it may be worth a caring conversation.",
    ),
}


def requests_from_rows(rows: Sequence[DailyFeatureVectorRow]) -> list[DailyFeatureVectorRequest]:
    """Convert stored day rows into the request models the detector consumes."""

    return [DailyFeatureVectorRequest.model_validate(serialize_daily_feature(row)) for row in rows]


def _display_order(config: DetectionConfig) -> list[str]:
    # Multisignal-eligible groups first (config order), excluded groups last —
    # the UI renders excluded groups (usage) muted at the end of the chip row.
    eligible = [
        group
        for group, group_config in config.feature_groups.items()
        if group_config.counts_toward_multisignal
    ]
    excluded = [
        group
        for group, group_config in config.feature_groups.items()
        if not group_config.counts_toward_multisignal
    ]
    return [*eligible, *excluded]


def _has_configured_metrics(day: DailyFeatureVectorRequest, metric_keys: tuple[str, ...]) -> bool:
    for key in metric_keys:
        group, metric = key.split(".", maxsplit=1)
        metrics = day.feature_groups.get(group)
        if metrics is None or metric not in metrics:
            return False
    return True


def build_dashboard_model(
    days: Sequence[DailyFeatureVectorRequest],
    config: DetectionConfig,
) -> DashboardComputation:
    """Replay drift-detector-v2 over one user's day stream and build the model.

    ``days`` must be non-empty and in ascending date order (the repository's
    ``list_daily_feature_vectors`` order). The returned model carries a
    not-shared caregiver disclosure; routes with access to settings overwrite
    it via the self-status disclosure logic.

    A stored day missing configured metrics (a real captured vector can lag
    the detection config, e.g. before semantic coherence ships) is replayed
    as a thin day: no evidence, a gap on the line, never a crash.
    """

    if not days:
        raise ValueError("build_dashboard_model requires at least one stored day.")

    baseline_usable_days = config.baseline.baseline_usable_days
    metric_keys = _configured_metric_keys(config)
    detector = DriftDetectorV2(config)
    points: list[SteadinessPoint] = []
    usable_seen = 0
    result: DetectionResult | None = None
    for day in days:
        if day.quality.usable_day and not _has_configured_metrics(day, metric_keys):
            day = day.model_copy(
                update={"quality": day.quality.model_copy(update={"usable_day": False})}
            )
        result = detector.observe_day(day)
        if day.quality.usable_day:
            usable_seen += 1
        # v2 scores a usable day only after the baseline freezes (day
        # ``baseline_usable_days``) and the whitener is seeded (one more day).
        scored = day.quality.usable_day and usable_seen > baseline_usable_days + 1
        points.append(
            SteadinessPoint(
                date=day.date,
                composite_z=result.composite_z if scored else None,
                tier=int(result.tier),
            )
        )
    assert result is not None  # days is non-empty

    calibrating = usable_seen < baseline_usable_days
    drift_status = {} if calibrating else dict(result.feature_group_drift_status)
    groups = [
        DashboardGroup(
            key=group,
            label=FEATURE_GROUP_LABELS.get(group, group),
            drifting=bool(drift_status.get(group, False)),
        )
        for group in _display_order(config)
    ]

    status: DashboardStatus | None = None
    tier_name: str | None = None
    if not calibrating:
        headline, detail = _STATUS_COPY[result.tier]
        status = DashboardStatus(headline=headline, detail=detail)
        tier_name = f"tier_{int(result.tier)}"

    model = DashboardModel(
        user_id=days[0].user_id,
        calibrating=calibrating,
        usable_day_count=usable_seen,
        baseline_usable_days=baseline_usable_days,
        tier=tier_name,
        status=status,
        groups=groups,
        overall_steadiness=points,
        caregiver_disclosure=CaregiverDisclosure(shared=False, display_name=None),
    )
    return DashboardComputation(model=model, latest_result=result)


__all__ = [
    "DashboardComputation",
    "DashboardGroup",
    "DashboardModel",
    "DashboardStatus",
    "SteadinessPoint",
    "build_dashboard_model",
    "requests_from_rows",
]
