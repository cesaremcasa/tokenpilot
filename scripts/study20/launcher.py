#!/usr/bin/env python3
"""Launcher for study20 pilot runs.

WARNING: --execute launches real Modal sandboxes and paid model API calls.
Costs are real and scale with the number of arms and the task.
Without --execute, only the plan is printed.
"""
import argparse
import os
import subprocess
import sys
from pathlib import Path

ROOTS = ("swe/v2/tasks", "terminal-bench-2")
MODELS = {
    "sonnet": "anthropic/claude-sonnet-5.5",
    "haiku": "anthropic/claude-haiku-5.5",
}


def die(msg):
    sys.exit(f"error: {msg}")


def resolve_task(cwd, index):
    tasks_file = cwd / "study20" / "tasks.txt"
    if not tasks_file.is_file():
        die(f"missing {tasks_file}")
    lines = [l.strip() for l in tasks_file.read_text().splitlines()]
    lines = [l for l in lines if l and not l.startswith("#")]
    if len(lines) < index:
        die(f"tasks.txt has only {len(lines)} entries")
    raw = lines[index - 1]
    path = (cwd / raw).resolve()
    for root in ROOTS:
        base = (cwd / root).resolve()
        if path != base and path.is_relative_to(base):
            if not path.is_dir():
                die(f"task is not a directory: {raw}")
            return path
    die(f"task path outside allowed roots: {raw}")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("index", type=int, choices=range(1, 21), metavar="INDEX")
    ap.add_argument("kind", choices=["nop", "oracle", "sonnet", "haiku"])
    ap.add_argument("--execute", action="store_true",
                    help="actually run (incurs real costs)")
    a = ap.parse_args()

    cwd = Path.cwd().resolve()
    if not (cwd / "study20").is_dir():
        die("run from the directory containing study20/")
    harbor = Path(sys.executable).parent / "harbor"
    if not harbor.exists():
        die(f"harbor not found at {harbor}")

    task = resolve_task(cwd, a.index)
    t = f"t{a.index:02d}"
    control = a.kind in ("nop", "oracle")

    if control:
        arms = [(f"{t}-{a.kind}", None)]
    else:
        order = ["baseline", "candidate"]
        # Sonnet: odd index baseline first; Haiku reversed.
        if (a.index % 2 == 1) != (a.kind == "sonnet"):
            order.reverse()
        arms = [(f"{t}-{a.kind}-{o}", o) for o in order]

    out = cwd / "runs20"
    for job, _ in arms:
        if (out / job).exists():
            die(f"refusing to overwrite existing {out / job}")

    env = os.environ.copy()
    env["PYTHONPATH"] = str(cwd)
    if control:
        env.pop("OPENROUTER_API_KEY", None)
    else:
        if not env.get("OPENROUTER_API_KEY"):
            die("OPENROUTER_API_KEY not set in host environment")
        env["TP_MODEL"] = MODELS[a.kind]

    plans = []
    for job, arm in arms:
        agent = a.kind if control else "study20.agent20:Pilot"
        cmd = [str(harbor), "run", "-p", str(task), "-e", "modal",
               "-a", agent, "-r", "0", "-o", "runs20", "--job-name", job]
        e = dict(env)
        if arm:
            e["TP_ARM"] = arm
        plans.append((cmd, e))

    for cmd, e in plans:
        extra = f" TP_ARM={e['TP_ARM']} TP_MODEL={e['TP_MODEL']}" if "TP_ARM" in e else ""
        print("plan:" + extra, " ".join(cmd))

    if not a.execute:
        print("dry run only; pass --execute to run (real Modal and API costs).")
        return

    for cmd, e in plans:
        r = subprocess.run(cmd, env=e, cwd=cwd, shell=False)
        if r.returncode:
            die(f"{cmd[-1]} failed with exit code {r.returncode}")


if __name__ == "__main__":
    main()
