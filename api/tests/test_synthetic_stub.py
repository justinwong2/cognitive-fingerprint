import numpy as np
import pytest

from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import StubDetectorConfig
from app.synthetic.detector import Detector, Tier
from app.synthetic.stub_detector import ZScoreStubDetector, flatten_feature_groups

# 18-metric template mirroring the real keystroke/mouse/usage shape.
_METRIC_MEANS = {
    "keystroke": {f"k{i}": 100.0 + 10 * i for i in range(7)},
    "mouse": {f"m{i}": 400.0 + 20 * i for i in range(7)},
    "usage": {f"u{i}": 50.0 + 5 * i for i in range(4)},
}
_DAILY_SD = 5.0


def _build_day(rng: np.random.Generator, *, shift_sigma: float = 0.0, usable: bool = True):
    feature_groups: dict[str, dict[str, float]] = {}
    for group, metrics in _METRIC_MEANS.items():
        feature_groups[group] = {
            name: float(mean + rng.normal(0.0, _DAILY_SD) + shift_sigma * _DAILY_SD)
            for name, mean in metrics.items()
        }
    return DailyFeatureVectorRequest(
        user_id="syn_test_0001",
        device_id="dev_syn_test",
        date="2026-01-01",
        schema_version="2026-07-04",
        feature_groups=feature_groups,
        quality={"usable_day": usable, "session_count": 3, "source": "synthetic_eval"},
    )


@pytest.fixture
def stub_config() -> StubDetectorConfig:
    return StubDetectorConfig(
        baseline_usable_days=21,
        rolling_window_days=7,
        tier1_threshold=1.5,
        tier1_sustain_days=3,
        tier2_threshold=2.5,
        tier2_sustain_days=5,
    )


@pytest.mark.synthetic
@pytest.mark.unit
def test_stub_satisfies_detector_protocol(stub_config: StubDetectorConfig) -> None:
    assert isinstance(ZScoreStubDetector(stub_config), Detector)
    assert ZScoreStubDetector(stub_config).name == "stub-zscore-v0"


@pytest.mark.synthetic
@pytest.mark.unit
def test_flatten_is_deterministic_and_sorted() -> None:
    rng = np.random.default_rng(0)
    keys, values = flatten_feature_groups(_build_day(rng).feature_groups)

    assert keys == sorted(keys)
    assert len(keys) == 18
    assert keys[0].startswith("keystroke.")


@pytest.mark.synthetic
@pytest.mark.unit
def test_baseline_window_is_all_tier_zero_and_stable_stays_quiet(
    stub_config: StubDetectorConfig,
) -> None:
    rng = np.random.default_rng(7)
    detector = ZScoreStubDetector(stub_config)

    baseline_states = [detector.observe_day(_build_day(rng)).tier for _ in range(21)]
    assert baseline_states == [Tier.TIER_0] * 21

    # A stable continuation must never escalate — the false-positive guard.
    quiet_states = [detector.observe_day(_build_day(rng)).tier for _ in range(30)]
    assert all(state == Tier.TIER_0 for state in quiet_states)


@pytest.mark.synthetic
@pytest.mark.unit
def test_sustained_shift_reaches_tier_two_after_five_usable_days(
    stub_config: StubDetectorConfig,
) -> None:
    rng = np.random.default_rng(11)
    detector = ZScoreStubDetector(stub_config)
    for _ in range(21):
        detector.observe_day(_build_day(rng))

    shifted = [detector.observe_day(_build_day(rng, shift_sigma=4.0)).tier for _ in range(8)]

    # Tier 2 requires the composite sustained above threshold for 5 usable days.
    assert Tier.TIER_2 not in shifted[:4]
    assert shifted[4] == Tier.TIER_2
    assert shifted[-1] == Tier.TIER_2


@pytest.mark.synthetic
@pytest.mark.unit
def test_non_usable_days_do_not_count_toward_baseline(
    stub_config: StubDetectorConfig,
) -> None:
    rng = np.random.default_rng(3)
    detector = ZScoreStubDetector(stub_config)

    # 20 usable + absent calendar days + several thin days: baseline must not
    # freeze until the 21st usable vector.
    for _ in range(20):
        detector.observe_day(_build_day(rng))
    # Absent days produce no vector, so the detector is deliberately not called.
    for _ in range(10):
        pass
    for _ in range(5):
        state = detector.observe_day(_build_day(rng, usable=False))
        assert state.tier == Tier.TIER_0

    # The 21st usable day completes the baseline (still Tier 0 that day).
    assert detector.observe_day(_build_day(rng)).tier == Tier.TIER_0
    # A large sustained shift now scores; baseline froze on usable days only.
    escalated = [detector.observe_day(_build_day(rng, shift_sigma=5.0)).tier for _ in range(8)]
    assert Tier.TIER_2 in escalated
