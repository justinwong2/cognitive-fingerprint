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
from datetime import date, timedelta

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


class MonthlyProxyGroup(BaseModel):
    """One eligible signal group's contribution to the monthly proxy."""

    key: str
    label: str
    mean_z: float | None
    direction: str

    model_config = ConfigDict(extra="forbid")


class MonthlyTrendProxy(BaseModel):
    """Exploratory, non-diagnostic monthly proxy for the dashboard.

    This is not a supervised prediction. It summarizes the shipped detector's
    direction-corrected group evidence over the most recent month for the
    multisignal groups only; usage remains context/common-mode data.
    """

    label: str
    window_start: date | None
    window_end: date | None
    scored_day_count: int
    proxy_z: float | None
    groups: list[MonthlyProxyGroup]
    formula: str
    interpretation: str
    usage_note: str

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
    monthly_trend_proxy: MonthlyTrendProxy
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

_MONTHLY_PROXY_DAYS = 31
_MONTHLY_PROXY_FORMULA = "monthly_proxy_z = mean(monthly mean group_z for multisignal groups)"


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


def _round_score(value: float) -> float:
    return round(value, 3)


def _proxy_direction(mean_z: float | None) -> str:
    if mean_z is None:
        return "insufficient data"
    if mean_z >= 1.0:
        return "above usual"
    if mean_z <= -1.0:
        return "below usual"
    return "near usual"


def _proxy_interpretation(proxy_z: float | None) -> str:
    if proxy_z is None:
        return "Not enough scored days yet for a monthly proxy."
    if proxy_z >= 2.0:
        return "Several eligible signals moved together this month; keep watching for persistence."
    if proxy_z >= 1.0:
        return "A mild shared movement is visible this month; treat it as context for trend review."
    return "Eligible signals are close to the user's own usual monthly pattern."


def _eligible_proxy_groups(config: DetectionConfig) -> list[str]:
    return [
        group
        for group, group_config in config.feature_groups.items()
        if group_config.counts_toward_multisignal
    ]


def _build_monthly_trend_proxy(
    scored_group_scores: Sequence[tuple[date, dict[str, float]]],
    config: DetectionConfig,
) -> MonthlyTrendProxy:
    eligible_groups = _eligible_proxy_groups(config)
    if not scored_group_scores:
        return MonthlyTrendProxy(
            label="Monthly trend proxy",
            window_start=None,
            window_end=None,
            scored_day_count=0,
            proxy_z=None,
            groups=[
                MonthlyProxyGroup(
                    key=group,
                    label=FEATURE_GROUP_LABELS.get(group, group),
                    mean_z=None,
                    direction="insufficient data",
                )
                for group in eligible_groups
            ],
            formula=_MONTHLY_PROXY_FORMULA,
            interpretation=_proxy_interpretation(None),
            usage_note="Routine shape is used as context/common-mode data, not as independent change evidence.",
        )

    window_end = scored_group_scores[-1][0]
    window_start = window_end - timedelta(days=_MONTHLY_PROXY_DAYS - 1)
    window = [
        (observed_on, scores)
        for observed_on, scores in scored_group_scores
        if observed_on >= window_start
    ]

    groups: list[MonthlyProxyGroup] = []
    proxy_values: list[float] = []
    for group in eligible_groups:
        values = [scores[group] for _, scores in window if group in scores]
        mean_z = _round_score(sum(values) / len(values)) if values else None
        if mean_z is not None:
            proxy_values.append(mean_z)
        groups.append(
            MonthlyProxyGroup(
                key=group,
                label=FEATURE_GROUP_LABELS.get(group, group),
                mean_z=mean_z,
                direction=_proxy_direction(mean_z),
            )
        )

    proxy_z = _round_score(sum(proxy_values) / len(proxy_values)) if proxy_values else None
    scored_day_count = sum(
        1 for _, scores in window if any(group in scores for group in eligible_groups)
    )
    return MonthlyTrendProxy(
        label="Monthly trend proxy",
        window_start=window_start,
        window_end=window_end,
        scored_day_count=scored_day_count,
        proxy_z=proxy_z,
        groups=groups,
        formula=_MONTHLY_PROXY_FORMULA,
        interpretation=_proxy_interpretation(proxy_z),
        usage_note="Routine shape is used as context/common-mode data, not as independent change evidence.",
    )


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
    scored_group_scores: list[tuple[date, dict[str, float]]] = []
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
        if scored:
            scored_group_scores.append((day.date, dict(result.group_z_scores)))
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
        monthly_trend_proxy=_build_monthly_trend_proxy(scored_group_scores, config),
        caregiver_disclosure=CaregiverDisclosure(shared=False, display_name=None),
    )
    return DashboardComputation(model=model, latest_result=result)


__all__ = [
    "DashboardComputation",
    "DashboardGroup",
    "DashboardModel",
    "DashboardStatus",
    "MonthlyProxyGroup",
    "MonthlyTrendProxy",
    "SteadinessPoint",
    "build_dashboard_model",
    "requests_from_rows",
]
