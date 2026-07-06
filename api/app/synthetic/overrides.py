"""CLI ``--set`` overrides for synthetic evaluation configs."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from app.detection.config import DetectionConfig
from app.synthetic.config import SyntheticConfig

_COHORT_ALIASES = {
    "world.cohorts.stable.size": "world.cohort.stable_users",
    "world.cohorts.drift.size": "world.cohort.drift_users",
    "world.cohorts.confound.size": "world.cohort.confound_users",
    "world.cohorts.duration_days": "world.cohort.duration_days",
}
_SEED_KEY_PARTS = {"seed", "seeds", "master_seed", "profile_seed"}


class OverrideError(ValueError):
    """Raised when an evaluation ``--set`` override is malformed or invalid."""


@dataclass(frozen=True)
class AppliedOverride:
    """One validated override as recorded in the evaluation report."""

    path: str
    canonical_path: str
    value: Any

    def to_dict(self) -> dict[str, Any]:
        return {
            "path": self.path,
            "canonical_path": self.canonical_path,
            "value": self.value,
        }


def apply_evaluation_overrides(
    world_config: SyntheticConfig,
    detection_config: DetectionConfig | None,
    raw_overrides: Sequence[str],
) -> tuple[SyntheticConfig, DetectionConfig | None, list[dict[str, Any]]]:
    """Apply repeatable CLI overrides and re-validate both config models."""

    if not raw_overrides:
        return world_config, detection_config, []

    world_data = world_config.model_dump(mode="json")
    detection_data = (
        detection_config.model_dump(mode="json") if detection_config is not None else None
    )
    applied: list[AppliedOverride] = []

    for raw in raw_overrides:
        valid_keys = _valid_keys(world_data, detection_data)
        assignment = _parse_assignment(raw, valid_keys)
        if assignment.canonical_path.startswith("detection.") and detection_data is None:
            raise OverrideError(
                "Detection overrides require --detector drift because the stub detector "
                "does not use detection config."
            )

        target_data = (
            detection_data if assignment.canonical_path.startswith("detection.") else world_data
        )
        if target_data is None:
            raise AssertionError("detection override target must have detection data")
        _set_value(
            target_data,
            assignment.canonical_path,
            assignment.value,
            original_path=assignment.path,
            valid_keys=valid_keys,
        )
        applied.append(assignment)

    try:
        updated_world = SyntheticConfig.model_validate(world_data)
    except ValidationError as exc:
        raise OverrideError(f"World config overrides are invalid:\n{exc}") from exc

    if detection_data is None:
        updated_detection = None
    else:
        try:
            updated_detection = DetectionConfig.model_validate(detection_data)
        except ValidationError as exc:
            raise OverrideError(f"Detection config overrides are invalid:\n{exc}") from exc

    return updated_world, updated_detection, [override.to_dict() for override in applied]


def _parse_assignment(raw: str, valid_keys: Sequence[str]) -> AppliedOverride:
    if "=" not in raw:
        raise OverrideError(
            f"Override {raw!r} must use dotted.path=value syntax. {_valid_key_text(valid_keys)}"
        )

    path_text, value_text = raw.split("=", 1)
    path = path_text.strip()
    if not path:
        raise OverrideError(f"Override {raw!r} has an empty key. {_valid_key_text(valid_keys)}")

    canonical_path = _COHORT_ALIASES.get(path, path)
    parts = canonical_path.split(".")
    if any(part in _SEED_KEY_PARTS for part in parts):
        raise OverrideError(
            "Seed overrides are not supported via --set; use --profile tune/report for "
            f"code-owned seed namespaces. {_valid_key_text(valid_keys)}"
        )
    if parts[0] not in {"world", "detection"}:
        raise OverrideError(
            f"Override key {path!r} must start with 'world.' or 'detection.'. "
            f"{_valid_key_text(valid_keys)}"
        )

    return AppliedOverride(
        path=path,
        canonical_path=canonical_path,
        value=_parse_scalar(value_text),
    )


def _parse_scalar(raw: str) -> Any:
    value = raw.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        return value[1:-1]

    lowered = value.lower()
    if lowered == "true":
        return True
    if lowered == "false":
        return False
    if lowered in {"none", "null"}:
        return None

    try:
        return int(value)
    except ValueError:
        pass

    try:
        return float(value)
    except ValueError:
        return value


def _set_value(
    data: dict[str, Any] | list[Any],
    canonical_path: str,
    value: Any,
    *,
    original_path: str,
    valid_keys: Sequence[str],
) -> None:
    parts = canonical_path.split(".")[1:]
    if not parts:
        raise OverrideError(
            f"Override key {original_path!r} is incomplete. {_valid_key_text(valid_keys)}"
        )

    cursor: Any = data
    for part in parts[:-1]:
        cursor = _descend(cursor, part, original_path=original_path, valid_keys=valid_keys)

    leaf = parts[-1]
    if isinstance(cursor, dict):
        if leaf not in cursor:
            raise _unknown_key(original_path, valid_keys)
        cursor[leaf] = value
        return

    if isinstance(cursor, list):
        if not leaf.isdigit() or int(leaf) >= len(cursor):
            raise _unknown_key(original_path, valid_keys)
        cursor[int(leaf)] = value
        return

    raise _unknown_key(original_path, valid_keys)


def _descend(
    cursor: Any,
    part: str,
    *,
    original_path: str,
    valid_keys: Sequence[str],
) -> Any:
    if isinstance(cursor, dict):
        if part not in cursor:
            raise _unknown_key(original_path, valid_keys)
        return cursor[part]

    if isinstance(cursor, list):
        if not part.isdigit() or int(part) >= len(cursor):
            raise _unknown_key(original_path, valid_keys)
        return cursor[int(part)]

    raise _unknown_key(original_path, valid_keys)


def _unknown_key(path: str, valid_keys: Sequence[str]) -> OverrideError:
    return OverrideError(f"Unknown override key {path!r}. {_valid_key_text(valid_keys)}")


def _valid_keys(
    world_data: dict[str, Any],
    detection_data: dict[str, Any] | None,
) -> list[str]:
    keys = [f"world.{path}" for path in _leaf_paths(world_data)]
    if detection_data is not None:
        keys.extend(f"detection.{path}" for path in _leaf_paths(detection_data))
    keys.extend(_COHORT_ALIASES)
    return sorted(set(keys))


def _leaf_paths(value: Any, prefix: str = "") -> list[str]:
    if isinstance(value, dict):
        paths: list[str] = []
        for key in sorted(value):
            child_prefix = f"{prefix}.{key}" if prefix else str(key)
            paths.extend(_leaf_paths(value[key], child_prefix))
        return paths

    if isinstance(value, list):
        paths = []
        for index, item in enumerate(value):
            child_prefix = f"{prefix}.{index}" if prefix else str(index)
            paths.extend(_leaf_paths(item, child_prefix))
        return paths

    return [prefix]


def _valid_key_text(valid_keys: Sequence[str]) -> str:
    return "Valid keys: " + ", ".join(valid_keys)
