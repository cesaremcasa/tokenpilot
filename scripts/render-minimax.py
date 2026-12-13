#!/usr/bin/env python3
"""Render docs/assets/minimax-cost.svg from docs/evidence/2026-12-12/batch-minimax-m4.json."""
import json
from decimal import Decimal, getcontext
from html import escape
from pathlib import Path

getcontext().prec = 28
ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs/evidence/2026-12-12/batch-minimax-m4.json"
OUT = ROOT / "docs/assets/minimax-cost.svg"

BLUE, TEAL, AMBER, INK, GRID = "#1f5fa8", "#0f766e", "#b45309", "#1f2937", "#d1d5db"

rows = json.loads(SRC.read_text(encoding="utf-8"), parse_float=Decimal)
resp = [r for r in rows if r.get("type") == "response"]
groups = {"single": [], "batch": []}
for r in resp:
    groups[r["mode"]].append(r)


def total(rs, fn):
    return sum((Decimal(fn(r)) for r in rs), Decimal(0))


# Validate the evidence before rendering
assert len(groups["single"]) == 18, f"expected 18 single, got {len(groups['single'])}"
assert len(groups["batch"]) == 6, f"expected 6 batch, got {len(groups['batch'])}"
assert total(groups["single"], lambda r: r["total"]) == Decimal(5074), "single total tokens != 5074"
assert total(groups["batch"], lambda r: r["total"]) == Decimal(2101), "batch total tokens != 2101"
assert total(groups["single"], lambda r: r["cost"]) == Decimal("0.0009610"), "single cost != 0.0009610"
assert total(groups["batch"], lambda r: r["cost"]) == Decimal("0.0013993"), "batch cost != 0.0013993"

metrics = [
    ("input", lambda r: r["input"], 0),
    ("cached", lambda r: r["cached"], 0),
    ("uncached", lambda r: r["input"] - r["cached"], 0),
    ("output", lambda r: r["output"], 0),
    ("reasoning", lambda r: r["reasoning"], 0),
    ("total tokens", lambda r: r["total"], 0),
    ("USD cost", lambda r: r["cost"], 7),
]

data = []
for name, fn, dp in metrics:
    b = total(groups["single"], fn)
    a = total(groups["batch"], fn)
    pct = ((a - b) / b * 100).quantize(Decimal("0.01")) if b != 0 else None
    data.append((name, b, a, pct, dp))


def fmt(v, dp):
    if dp:
        return f"${v:.{dp}f}"
    return f"{v:,.0f}"


def pct_s(p):
    if p is None:
        return "n/a"
    return f"{'+' if p > 0 else ''}{p:.2f}%"


W, LEFT, BARX, BARMAX = 1200, 60, 260, 520
TOP, RH = 190, 96
H = TOP + RH * len(data) + 130
nb, na = len(groups["single"]), len(groups["batch"])

o = []
o.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-labelledby="t d" font-family="Helvetica, Arial, sans-serif">')
tot = {d[0]: d for d in data}
desc = "; ".join(
    f"{n}: single {fmt(b, dp)}, batch {fmt(a, dp)}, change {pct_s(p)}" for n, b, a, p, dp in data
)
o.append(f'<title id="t">MiniMax M4 summed totals: {nb} single requests versus {na} batch requests</title>')
o.append(f'<desc id="d">Sums over all records per mode ({nb} single, {na} batch). {escape(desc)}. Reasoning tokens are a subset of output tokens.</desc>')
o.append(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')
o.append(f'<text x="{LEFT}" y="60" font-size="28" font-weight="700" fill="{INK}">MiniMax M4: single vs batch, summed totals per mode</text>')
tt, cc = tot["total tokens"], tot["USD cost"]
o.append(f'<text x="{LEFT}" y="96" font-size="18" fill="{INK}">total tokens {pct_s(tt[3])}, USD cost {pct_s(cc[3])} (batch total vs single total)</text>')
o.append(f'<text x="{LEFT}" y="124" font-size="15" fill="#4b5563">single = sum over {nb} single-mode records; batch = sum over {na} batch-mode records. Record counts differ; values are not averages.</text>')

# legend
ly = 154
o.append(f'<rect x="{LEFT}" y="{ly-14}" width="18" height="18" fill="{BLUE}"/>')
o.append(f'<text x="{LEFT+28}" y="{ly}" font-size="15" fill="{INK}">single ({nb} records)</text>')
o.append(f'<rect x="{LEFT+200}" y="{ly-14}" width="18" height="18" fill="{TEAL}"/>')
o.append(f'<text x="{LEFT+228}" y="{ly}" font-size="15" fill="{INK}">batch ({na} records)</text>')
o.append(f'<text x="1000" y="{ly}" font-size="15" font-weight="700" fill="{AMBER}">change (batch vs single)</text>')

for i, (name, b, a, p, dp) in enumerate(data):
    y = TOP + i * RH
    mx = max(b, a)
    o.append(f'<line x1="{LEFT}" y1="{y-12}" x2="{W-LEFT}" y2="{y-12}" stroke="{GRID}" stroke-width="1"/>')
    indent = 20 if name == "reasoning" else 0
    o.append(f'<text x="{LEFT+indent}" y="{y+36}" font-size="20" font-weight="700" fill="{INK}">{escape(name)}</text>')
    if name == "reasoning":
        o.append(f'<text x="{LEFT+indent}" y="{y+58}" font-size="13" fill="#4b5563">subset of output</text>')
    for k, (val, col, lab) in enumerate(((b, BLUE, "single"), (a, TEAL, "batch"))):
        by = y + k * 36
        w = float(val / mx * BARMAX) if mx != 0 else 0
        w = max(w, 2.0)
        o.append(f'<rect x="{BARX}" y="{by}" width="{w:.1f}" height="26" fill="{col}"><title>{lab} sum: {escape(fmt(val, dp))}</title></rect>')
        o.append(f'<text x="{BARX+w+12:.1f}" y="{by+19}" font-size="15" fill="{INK}">{lab} sum {escape(fmt(val, dp))}</text>')
    o.append(f'<text x="1000" y="{y+40}" font-size="24" font-weight="700" fill="{AMBER}">{escape(pct_s(p))}</text>')

fy = TOP + RH * len(data)
o.append(f'<line x1="{LEFT}" y1="{fy-12}" x2="{W-LEFT}" y2="{fy-12}" stroke="{GRID}" stroke-width="1"/>')
o.append(f'<text x="{LEFT}" y="{fy+20}" font-size="14" fill="#4b5563">Each metric is scaled independently to its larger sum; compare bar length only within a metric. uncached = input - cached.</text>')
o.append(f'<text x="{LEFT}" y="{fy+44}" font-size="14" fill="#4b5563">Source: docs/evidence/2026-12-12/batch-minimax-m4.json. Sums and percent changes computed with Decimal; percents rounded to 0.01.</text>')
o.append("</svg>")

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text("\n".join(o) + "\n", encoding="utf-8")
print(f"wrote {OUT}")
