#!/usr/bin/env python3
"""Generate outcomes.svg and quality.svg from export20/pairs.csv (stdlib only)."""
import csv
import sys
from pathlib import Path
from xml.sax.saxutils import escape

DIR = Path("export20")
SRC = DIR / "pairs.csv"

TASKS = ["Edition reindex", "MARC roles", "Contents editing", "Author honorifics",
         "Variable merge", "Multipart encoding", "YAML undefined", "Host labels",
         "Topic sorting", "Topic thumbnails", "Album grid", "Artist response",
         "Log dates", "Log ranges", "Vim editing", "Regex chess", "Merge sources",
         "C and Python", "SQL query", "Distribution"]
MODELS = [("anthropic/claude-sonnet-5.5", "Sonnet 5.5"),
          ("anthropic/claude-haiku-5.5", "Haiku 5.5")]

TEAL, ORANGE, INK, MUTED, GRID = "#0f766e", "#c2410c", "#111827", "#4b5563", "#d1d5db"
FONT = "font-family=\"Helvetica, Arial, sans-serif\""

CATS = [("both_pass", "Both passed", "#0f766e"),
        ("regression", "Baseline only", "#c2410c"),
        ("gain", "Adaptive only", "#2563eb"),
        ("both_fail", "Neither passed", "#6b7280"),
        ("excluded", "Excluded", "#d1d5db")]
TEXT = {"regression": "baseline only", "gain": "adaptive only",
        "both_fail": "neither passed", "excluded": "excluded"}


def fail(msg):
    sys.exit(f"error: {msg}")


def load():
    if not SRC.exists():
        fail(f"{SRC} not found")
    with SRC.open(newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    need = {"task", "model", "valid", "classification", "activated_calls",
            "token_reduction_pct"}
    if not rows or not need <= set(rows[0].keys()):
        fail(f"missing columns: {need - set(rows[0].keys() if rows else [])}")
    data = {}
    for r in rows:
        key = ((r["task"] or "").strip(), (r["model"] or "").strip())
        if key in data:
            fail(f"duplicate row {key}")
        data[key] = r
    task_ids = sorted({k[0] for k in data})
    if len(task_ids) != 20:
        fail(f"expected 20 tasks, found {len(task_ids)}")
    for m, _ in MODELS:
        n = sum(1 for k in data if k[1] == m)
        if n != 20:
            fail(f"{m}: expected 20 unique rows, found {n}")
    return data, task_ids


def num(s):
    try:
        return float((s or "").strip())
    except ValueError:
        return None


def cell(r):
    """Return (category, pct, starred)."""
    valid = (r["valid"] or "").strip().lower() in ("yes", "true", "1", "y")
    if not valid:
        return "excluded", None, False
    cls = (r["classification"] or "").strip()
    acts = num(r["activated_calls"])
    star = acts == 0
    if cls == "both_pass":
        p = num(r["token_reduction_pct"])
        if p is None:
            b, c = num(r.get("baseline_total_tokens")), num(r.get("candidate_total_tokens"))
            if b and c is not None:
                p = (b - c) / b * 100
        if p is None:
            fail(f"both_pass without token reduction: {r['task']} {r['model']}")
        return "both_pass", p, star
    if cls in TEXT:
        return cls, None, star
    fail(f"unknown classification '{cls}' for {r['task']} {r['model']}")


def t(x, y, s, size=14, anchor="start", weight="normal", fill=INK):
    return (f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" text-anchor="{anchor}" '
            f'font-weight="{weight}" fill="{fill}" {FONT}>{escape(s)}</text>')


def svg_wrap(w, h, title, desc, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
            f'viewBox="0 0 {w} {h}" role="img" aria-labelledby="t d">\n'
            f'<title id="t">{escape(title)}</title><desc id="d">{escape(desc)}</desc>\n'
            f'<rect width="{w}" height="{h}" fill="#fff"/>\n' + "\n".join(body) + "\n</svg>\n")


def outcomes(data, tids, cells):
    W, top, rh = 1100, 150, 30
    H = top + rh * 20 + 40
    labx = 30
    col_x = [250, 700]       # column starts
    colw = 400               # column width: bar area 290 + value area 110
    barw, valx = 290, 100    # value text right edge offset from column start+barw+...
    vals = [abs(c[1]) for cs in cells.values() for c in [cs] if c[1] is not None]
    dom = max(vals) if vals else 1.0
    dom = max(dom, 1.0)
    # round domain up to nice step
    step = 5 if dom <= 50 else 10
    dom = -(-dom // step) * step
    b = []
    b.append(t(30, 40, "Adaptive guidance · 20 coding tasks", 26, weight="bold"))
    b.append(t(30, 66, "OpenRouter · one pair per model and task · bars show token reduction on double passes", 14, fill=MUTED))
    # legend
    ly = 92
    b.append(f'<rect x="30" y="{ly-11}" width="14" height="14" fill="{TEAL}"/>')
    b.append(t(50, ly, "Positive: adaptive used fewer tokens (savings)", 12))
    b.append(f'<rect x="330" y="{ly-11}" width="14" height="14" fill="{ORANGE}"/>')
    b.append(t(350, ly, "Negative: adaptive used more tokens", 12))
    b.append(t(590, ly, "* = policy stayed off (0 activated calls)", 12))
    b.append(t(30, ly + 20, f"Bar scale: ±{dom:g}% (same for all bars); value shown at right of each column.", 12, fill=MUTED))
    hy = top - 12
    for (m, name), cx in zip(MODELS, col_x):
        b.append(t(cx + barw / 2, hy, name, 15, "middle", "bold"))
        b.append(t(cx + barw + valx, hy, "Change", 12, "end", fill=MUTED))
    b.append(t(labx, hy, "Task", 15, weight="bold"))
    b.append(f'<line x1="30" y1="{top-5}" x2="1070" y2="{top-5}" stroke="{INK}"/>')
    for i, (tid, name) in enumerate(zip(tids, TASKS)):
        y = top + i * rh
        mid = y + rh / 2 + 5
        if i % 2 == 0:
            b.append(f'<rect x="20" y="{y}" width="1060" height="{rh}" fill="#f3f4f6"/>')
        b.append(t(labx, mid, name, 14))
        for (m, _), cx in zip(MODELS, col_x):
            cat, p, star = cells[(tid, m)]
            zero = cx + barw / 2
            if cat == "both_pass":
                half = barw / 2 - 8
                bl = abs(p) / dom * half
                color = TEAL if p >= 0 else ORANGE
                x = zero if p >= 0 else zero - bl
                b.append(f'<rect x="{x:.1f}" y="{y+7}" width="{max(bl,0.5):.1f}" height="{rh-14}" fill="{color}"/>')
                b.append(f'<line x1="{zero}" y1="{y+3}" x2="{zero}" y2="{y+rh-3}" stroke="{INK}"/>')
                s = f"{p:+.1f}%" + ("*" if star else "")
                b.append(t(cx + barw + valx, mid, s, 14, "end", "bold", TEAL if p >= 0 else ORANGE))
            else:
                s = TEXT[cat] + ("*" if star else "")
                b.append(t(cx + barw / 2, mid, s, 13, "middle", fill=MUTED))
    # axis
    ay = top + rh * 20 + 6
    for (m, _), cx in zip(MODELS, col_x):
        zero = cx + barw / 2
        half = barw / 2 - 8
        for v, anc in ((-dom, "middle"), (0, "middle"), (dom, "middle")):
            x = zero + v / dom * half
            b.append(f'<line x1="{x:.1f}" y1="{ay-6}" x2="{x:.1f}" y2="{ay}" stroke="{MUTED}"/>')
            b.append(t(x, ay + 12, f"{v:+g}%" if v else "0", 11, anc, fill=MUTED))
    return svg_wrap(W, H + 10, "Adaptive guidance · 20 coding tasks",
                    "Diverging bars of token reduction per task and model for double passes; other outcomes as text.", b)


def quality(data, tids, cells):
    W = 1100
    b = [t(30, 40, "Adaptive guidance · outcome mix", 26, weight="bold"),
         t(30, 66, "OpenRouter · 20 tasks per model · counts of each outcome", 14, fill=MUTED)]
    counts = {}
    for m, _ in MODELS:
        c = {k: 0 for k, _, _ in CATS}
        for tid in tids:
            c[cells[(tid, m)][0]] += 1
        counts[m] = c
    x0, bw = 170, 880
    y = 110
    for m, name in MODELS:
        b.append(t(30, y + 20, name, 16, weight="bold"))
        x = x0
        for k, lab, col in CATS:
            n = counts[m][k]
            w = n / 20 * bw
            if n:
                b.append(f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="36" fill="{col}" stroke="#fff"/>')
                tc = INK if k == "excluded" else "#fff"
                if w >= 22:
                    b.append(t(x + w / 2, y + 24, str(n), 14, "middle", "bold", tc))
            x += w
        y += 70
    # legend table
    y += 10
    b.append(t(30, y, "Counts", 15, weight="bold"))
    cols = [x0 + 0, x0 + 0]
    hx = [260 + i * 150 for i in range(5)]
    for (k, lab, col), x in zip(CATS, hx):
        b.append(f'<rect x="{x-60}" y="{y-12}" width="12" height="12" fill="{col}" stroke="{MUTED}"/>')
        b.append(t(x - 44, y - 1, lab, 12))
    b.append(f'<line x1="30" y1="{y+10}" x2="1070" y2="{y+10}" stroke="{GRID}"/>')
    for m, name in MODELS:
        y += 34
        b.append(t(30, y, name, 14, weight="bold"))
        for (k, _, _), x in zip(CATS, hx):
            b.append(t(x - 44, y, str(counts[m][k]), 14))
    H = y + 30
    return svg_wrap(W, H, "Adaptive guidance · outcome mix",
                    "Stacked bars of outcome counts per model, with a count table including zeros.", b)


def main():
    data, tids = load()
    # tasks are ordered by id (t01..t20) and mapped to the required names
    cells = {k: cell(r) for k, r in data.items()}
    (DIR / "outcomes.svg").write_text(outcomes(data, tids, cells), encoding="utf-8")
    (DIR / "quality.svg").write_text(quality(data, tids, cells), encoding="utf-8")
    print("20 unique rows per model verified; wrote outcomes.svg and quality.svg")


if __name__ == "__main__":
    main()
