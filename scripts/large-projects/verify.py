"""Run inside an isolated environment with no network and a disposable checkout."""
from pathlib import Path
import os
import subprocess
import sys

if not __debug__:
    raise RuntimeError("Verification requires Python assertions")

name = sys.argv[1]
paths, suite, existing, acceptance = {
    "click": (["src/click/types.py", "src/click/__init__.py", "docs/parameter-types.rst",
               "tests/test_delimited.py"], ["tests"], 738, 18),
    "requests": (["src/requests/sessions.py", "docs/user/advanced.rst",
                  "tests/test_default_timeout.py"],
                 ["tests/test_" + mod + ".py" for mod in
                  ("adapters", "hooks", "structures", "utils", "packages")], 232, 14),
}[name]


def scope():
    status = subprocess.check_output(["git", "status", "--porcelain", "-uall"], text=True)
    assert sorted(row[3:] for row in status.splitlines()) == sorted(paths), status
    assert all(not Path(p).is_symlink() and Path(p).stat().st_size for p in paths)


def check(targets, minimum):
    import re
    result = subprocess.run([sys.executable, "-m", "pytest", "-q", "--disable-warnings",
                             "-p", "no:cacheprovider", *targets],
                            env=dict(os.environ, PYTHONPATH=str(Path.cwd() / "src"),
                                     PYTEST_DISABLE_PLUGIN_AUTOLOAD="1"),
                            text=True, capture_output=True)
    summary = result.stdout.strip().splitlines()[-1]
    print(summary, flush=True)
    count = re.search(r"(\d+) passed", summary)
    assert result.returncode == 0 and count and int(count[1]) >= minimum, result.stdout[-1500:]


scope()
check([str(Path(__file__).with_name("test_" + name + ".py"))], acceptance)
check([paths[-1]], 3)
check(suite if name == "requests" else ["tests", "--ignore=" + paths[-1]], existing)
scope()
