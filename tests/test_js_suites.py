"""Run every standalone JavaScript suite under pytest, so CI covers all of them.

The topic-specific wrappers stay where they are; this parametrized test is the
net that also catches a new tests/test_*.js file without another wrapper.
"""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SUITES = sorted((ROOT / "tests").glob("test_*.js"))


@pytest.mark.parametrize("suite", SUITES, ids=lambda path: path.name)
def test_js_suite(suite: Path):
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    result = subprocess.run(
        [node, str(suite)],
        capture_output=True, text=True, timeout=120, cwd=ROOT,
    )
    assert result.returncode == 0, result.stdout + result.stderr
