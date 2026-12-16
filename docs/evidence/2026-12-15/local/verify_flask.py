from pathlib import Path
import os
import re
import subprocess
import sys

if not __debug__:
    raise RuntimeError("Verification requires Python assertions")

EXPECTED = [
    "src/flask/json/provider.py",
    "docs/api.rst",
    "tests/test_json_lines.py",
]
ROOT = Path.cwd()


def scope():
    status = subprocess.check_output(
        ["git", "status", "--porcelain", "-uall"], text=True
    )
    rows = [row[3:] for row in status.splitlines() if row.strip()]
    assert sorted(rows) == sorted(EXPECTED), status
    for p in EXPECTED:
        path = ROOT / p
        assert not path.is_symlink(), f"symlink: {p}"
        assert path.is_file(), f"missing: {p}"
        assert path.stat().st_size > 0, f"empty: {p}"


def check(targets, minimum, allow_skip):
    env = dict(
        os.environ,
        PYTHONPATH=str(ROOT / "src"),
        PYTEST_DISABLE_PLUGIN_AUTOLOAD="1",
    )
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", *targets],
        env=env,
        text=True,
        capture_output=True,
    )
    lines = result.stdout.strip().splitlines()
    assert lines, result.stderr[-1500:]
    summary = lines[-1]
    print(summary, flush=True)
    assert result.returncode == 0, result.stdout[-1500:] + result.stderr[-500:]
    count = re.search(r"(\d+) passed", summary)
    assert count and int(count.group(1)) >= minimum, result.stdout[-1500:]
    if not allow_skip:
        assert not re.search(r"\d+ skipped", summary), result.stdout[-1500:]
        assert not re.search(r"\d+ (failed|error)", summary), result.stdout[-1500:]


scope()
hidden = Path(__file__).resolve().with_name("test_hidden.py")
check([str(hidden)], 22, False)
check(["tests/test_json_lines.py"], 5, False)
check(["tests/test_json.py"], 1, True)
scope()
print("OK")
