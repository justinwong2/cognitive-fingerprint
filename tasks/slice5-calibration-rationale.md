# Slice 5 Calibration Rationale

Status: Working note for Milestone 2 slice 5
Date: 2026-07-05
Consumes: `api/app/synthetic/config/default.yaml`
For promotion in: slice 7 synthetic-data spec

## Scope

This note captures the rationale behind the calibrated synthetic-world defaults.
The values are plausible priors for evaluation and demo data, not clinical
parameters, detector thresholds, or diagnostic claims. The generator still
compares each synthetic user only with their own sampled baseline.

Source tags match the comments in `default.yaml`:

- `researched`: anchored to cited typing/computer-use literature or public HCI norms.
- `design-doc target`: directional effect comes from the project research notes.
- `assumed`: engineering prior chosen for plausible synthetic data only.

## Sources Used

- `cognitive-fingerprint-design-doc.md` sections 5, 10, and 14a for signal
  direction, non-diagnostic framing, world-first generator rules, and validation
  limits.
- `docs/SCHEMAS.md` field-semantics notes for exact metric units, especially
  `movement_speed_variability`, `movement_count`, rates per 100 keys, and
  unit-interval metrics.
- Vizer and Sears, 2011, keystroke + linguistic monitoring:
  https://link.springer.com/chapter/10.1007/978-3-642-25364-5_34
- Seelye et al., 2015, computer mouse movement patterns in MCI:
  https://alz-journals.onlinelibrary.wiley.com/doi/10.1016/j.dadm.2015.09.006
- Stringer et al., 2018, computer-use behaviors and cognition:
  https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6033108/
- Public typing-speed convention: 1 word = 5 keystrokes; Karat et al. average
  desktop typing speeds are summarized at https://en.wikipedia.org/wiki/Words_per_minute.

## Metric Constants

| Group | Metric | Mean | Between-user SD | Daily noise SD | Loading | Source tag | Rationale |
|---|---:|---:|---:|---:|---:|---|---|
| keystroke | `flight_time_median_ms` | 145.0 | 35.0 | 18.0 | 1.00 | researched | Release-to-press latency is the main typing-rhythm timing signal; sluggishness lengthens gaps. |
| keystroke | `flight_time_iqr_ms` | 70.0 | 25.0 | 12.0 | 0.85 | researched | Cadence variability is a key signal, so IQR is broad and positively loaded. |
| keystroke | `hold_time_median_ms` | 92.0 | 18.0 | 10.0 | 0.45 | researched | Dwell time is retained as a motor companion signal but weighted below flight timing. |
| keystroke | `hold_time_iqr_ms` | 34.0 | 10.0 | 6.0 | 0.55 | researched | Fine-motor steadiness can increase dwell variability, but less strongly than flight variability. |
| keystroke | `typing_speed_keys_per_min` | 170.0 | 35.0 | 22.0 | -1.00 | researched | 34 WPM converted at 5 keys/word; sluggishness lowers speed. |
| keystroke | `backspace_rate_per_100_keys` | 5.5 | 2.2 | 1.4 | 0.75 | assumed | Correction burden should rise with search/planning difficulty but varies strongly by user and keyboard. |
| keystroke | `pause_rate_per_100_keys` | 4.0 | 1.6 | 1.1 | 0.95 | design-doc target | In-session long pauses are meaningful; absence between sessions remains missing data. |
| mouse | `movement_speed_mean` | 480.0 | 150.0 | 70.0 | -0.90 | assumed | Pixel speed depends on hardware/settings, so only order of magnitude is calibrated. |
| mouse | `movement_speed_variability` | 170.0 | 60.0 | 35.0 | 0.90 | design-doc target | This is SD of per-sample px/s speeds, not variance; less steady movement increases it. |
| mouse | `path_efficiency` | 0.78 | 0.07 | 0.035 | -0.65 | design-doc target | Straight-line divided by actual path, clamped to [0, 1]; less direct motion lowers it. |
| mouse | `pause_count` | 30.0 | 12.0 | 7.0 | 0.90 | design-doc target | Counts pause episodes during active use; sluggish days create more stops. |
| mouse | `pause_duration_mean_ms` | 1100.0 | 300.0 | 180.0 | 0.85 | design-doc target | Longer mouse pauses model in-session hesitation. |
| mouse | `click_rate_per_min` | 2.8 | 1.1 | 0.7 | -0.20 | assumed | Context dependent and weakly loaded so it cannot dominate drift. |
| mouse | `movement_count` | 600.0 | 180.0 | 90.0 | -0.70 | design-doc target | Gesture episodes bounded by the episode gap, not raw hardware samples. |
| usage | `active_minutes` | 120.0 | 35.0 | 22.0 | -0.55 | assumed | Captured active minutes per present day; low usage supports quality/context, not decline by itself. |
| usage | `session_count` | 5.0 | 2.0 | 1.2 | -0.35 | assumed | Daily closed-session count is routine-heavy, so only weakly follows sluggishness. |
| usage | `session_length_mean_minutes` | 22.0 | 9.0 | 6.0 | -0.30 | assumed | Distinguishes short check-ins from longer work blocks. |
| usage | `routine_variability` | 0.20 | 0.07 | 0.04 | 0.55 | assumed | Unit-interval proxy for routine irregularity; synthetic-only until a real routine metric lands. |

## Latent And Presence Knobs

| Knob | Value | Source tag | Rationale |
|---|---:|---|---|
| `latent_state.ar_coefficient` | 0.88 | assumed | Produces week-scale autocorrelation without making users static. |
| `latent_state.innovation_sd` | 0.48 | assumed | Keeps day-to-day changes visible but below between-user differences. |
| `latent_state.initial_sd` | 0.90 | assumed | Starts users in a plausible state distribution. |
| `presence.weekday_rhythm_probability` | 0.45 | assumed | Mixes weekday-rhythm users with daily users. |
| `presence.daily_presence_probability` | 0.94 | assumed | Daily-rhythm users usually emit a vector. |
| `presence.weekday_presence_probability` | 0.96 | assumed | Weekday-rhythm users usually emit weekday vectors. |
| `presence.weekend_presence_probability` | 0.42 | assumed | Weekday-rhythm users often skip weekends. |
| `presence.random_absence_probability` | 0.018 | assumed | Adds one-off gaps independent of decline. |
| `presence.thin_day_probability` | 0.055 | assumed | Emits low-usage vectors marked `usable_day: false`. |
| `presence.thin_day_usage_multiplier` | 0.40 | assumed | Keeps thin-day usage visibly lower without deleting the vector. |
| `outliers.probability` | 0.025 | assumed | Rare messy days. |
| `outliers.magnitude_sigma` | 2.20 | assumed | Noticeable shocks that remain sparse. |

## Smoke Check

No owner real captured rows are committed in this repository, and this pass did
not read local `userData/day-state` files because those are personal local data.
The required owner eyeball remains pending.

Synthetic stable cohort quantiles for `master_seed=0` after calibration:

| Metric | Min | P10 | Median | P90 | Max |
|---|---:|---:|---:|---:|---:|
| `keystroke.typing_speed_keys_per_min` | 88.04 | 118.41 | 163.92 | 203.04 | 231.95 |
| `keystroke.flight_time_median_ms` | 53.93 | 86.13 | 137.21 | 165.41 | 228.66 |
| `mouse.movement_speed_mean` | 150.26 | 299.37 | 480.34 | 657.28 | 856.94 |
| `usage.active_minutes` | 29.92 | 69.01 | 116.45 | 162.45 | 191.52 |

One fixed-seed stable user (`syn_00000_stable_0000`) produced 137 usable days
and 148 emitted days with weekday rhythm. Its usable-day means were:

- `keystroke.flight_time_median_ms`: 141.12
- `keystroke.typing_speed_keys_per_min`: 91.31
- `keystroke.backspace_rate_per_100_keys`: 3.79
- `mouse.movement_speed_mean`: 695.31
- `mouse.path_efficiency`: 0.72
- `mouse.movement_count`: 850.74
- `usage.active_minutes`: 162.45
- `usage.session_count`: 4.20
- `usage.routine_variability`: 0.11

Manual HITL follow-up: compare these distributions with the owner's real
captured rows once the owner chooses to provide a few aggregate daily vectors.
