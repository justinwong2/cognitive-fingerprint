import ast
from pathlib import Path

import pytest


@pytest.mark.synthetic
@pytest.mark.unit
def test_synthetic_world_model_does_not_import_detection_modules() -> None:
    synthetic_dir = Path(__file__).resolve().parents[1] / "app" / "synthetic"
    guarded_paths = [synthetic_dir / "world.py", *synthetic_dir.glob("*injection*.py")]

    for path in guarded_paths:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imported = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                imported = [node.module or ""]
            else:
                continue

            assert all(not name.startswith("app.detection") for name in imported), path
