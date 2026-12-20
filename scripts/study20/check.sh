#!/usr/bin/env bash
set -euo pipefail

export PYTHONDONTWRITEBYTECODE=1

ev=docs/evidence/2026-12-14
root=$(pwd)

tmp=$(mktemp -d "${TMPDIR:-/tmp}/study20.XXXXXX")
cleanup() {
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# Adaptive + verify
python3 scripts/study20/adaptive.py
python3 scripts/study20/verify.py "$ev" > "$tmp/summary.json"
cmp "$tmp/summary.json" "$ev/summary.json"

# Economics
python3 scripts/study20/economics.py "$ev" > "$tmp/economics.json"
cmp "$tmp/economics.json" "$ev/economics.json"
python3 scripts/study20/sensitivity.py "$ev/economics.json" > "$tmp/sensitivity.svg"
cmp "$tmp/sensitivity.svg" "$ev/sensitivity.svg"

# Charts
mkdir -p "$tmp/export20"
cp "$ev/pairs.csv" "$tmp/export20/pairs.csv"
plot="$root/scripts/study20/plot.py"
(cd "$tmp" && python3 "$plot")
cmp "$tmp/export20/outcomes.svg" "$ev/outcomes.svg"
cmp "$tmp/export20/quality.svg" "$ev/quality.svg"

python3 scripts/study20/dot_matrix.py "$tmp/summary.json" "$tmp/export20"
cmp "$tmp/export20/dot-matrix-approvals.svg" "$ev/dot-matrix-approvals.svg"
cmp "$tmp/export20/dot-matrix-pairs.svg" "$ev/dot-matrix-pairs.svg"

# Negative test: calls.csv with a row removed must be rejected
neg="$tmp/negative"
mkdir -p "$neg"
cp "$ev/trials.csv" "$neg/trials.csv"
cp "$ev/pairs.csv" "$neg/pairs.csv"
sed '2d' "$ev/calls.csv" > "$neg/calls.csv"
if python3 scripts/study20/verify.py "$neg" >/dev/null 2>&1; then
  echo "FAIL: verify.py accepted corrupted negative evidence" >&2
  exit 1
fi

echo "study20 check OK"
