#!/usr/bin/env python3
import json
import sys
import html
import math

W, H = 1100, 440
ORANGE = "#d9660a"
TEAL = "#0f8b8d"
INK = "#1f2933"
MUTED = "#52606d"
GRID = "#e4e7eb"


def load(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def num(v):
    return float(v)


def fmt(v, signed=True):
    s = f"{v:+.1f}" if signed else f"{v:.1f}"
    if s in ("+0.0", "-0.0"):
        s = "0.0"
    return s.replace("-", "\u2212") + "%"


def color(v):
    return ORANGE if v < 0 else TEAL


def esc(s):
    return html.escape(str(s), quote=True)


def main():
    if len(sys.argv) != 2:
        sys.stderr.write("usage: sensitivity.py economics.json\n")
        sys.exit(2)
    data = load(sys.argv[1])
    models = data.get("models", {})
    rows = []
    for key in ("sonnet", "haiku"):
        m = models.get(key, {}).get("both_pass_activated_leave_one_out_tokens")
        if not m:
            sys.stderr.write(f"missing data for {key}\n")
            sys.exit(1)
        rows.append({
            "name": key.capitalize(),
            "lo": num(m["min_leave_one_out_reduction_pct"]),
            "hi": num(m["max_leave_one_out_reduction_pct"]),
            "full": num(m["raw_token_reduction_pct"]),
            "pairs": m.get("pairs"),
            "task": m.get("most_influential_task"),
        })

    ext = max(max(abs(r["lo"]), abs(r["hi"]), abs(r["full"])) for r in rows)
    step = 2 if ext <= 12 else 5
    lim = max(step, math.ceil(ext * 1.1 / step) * step)

    x0, x1 = 210, 1030
    cx = (x0 + x1) / 2

    def X(v):
        return cx + v / lim * (x1 - x0) / 2

    o = []
    a = o.append
    a(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-labelledby="t d" font-family="Helvetica, Arial, sans-serif">')
    desc = "; ".join(
        f"{r['name']}: leave-one-out range {fmt(r['lo'])} to {fmt(r['hi'])}, full {fmt(r['full'])}" + (", crosses zero" if r['lo'] < 0 < r['hi'] else ", does not cross zero")
        for r in rows)
    crossing = [r['name'] for r in rows if r['lo'] < 0 < r['hi']]
    if len(crossing) == len(rows):
        summary = "Both ranges cross zero."
    elif crossing:
        summary = "Range crosses zero for " + ", ".join(crossing) + "."
    else:
        summary = "No range crosses zero."
    a('<title id="t">How much does one task change the result?</title>')
    a(f'<desc id="d">{esc(desc)}. {esc(summary)}</desc>')
    a(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')
    a(f'<text x="40" y="48" font-size="26" font-weight="700" fill="{INK}">How much does one task change the result?</text>')
    a(f'<text x="40" y="74" font-size="15" fill="{MUTED}">Token reduction on double passes where guidance activated · one task omitted at a time</text>')

    top, bot = 115, 330
    t = -lim
    while t <= lim + 1e-9:
        x = X(t)
        a(f'<line x1="{x:.1f}" y1="{top}" x2="{x:.1f}" y2="{bot}" stroke="{GRID}" stroke-width="1"/>')
        lab = "0%" if t == 0 else fmt(t)
        a(f'<text x="{x:.1f}" y="{bot+22}" font-size="13" fill="{MUTED}" text-anchor="middle">{lab}</text>')
        t += step
    a(f'<line x1="{x0}" y1="{bot}" x2="{x1}" y2="{bot}" stroke="#9aa5b1" stroke-width="1"/>')
    a(f'<line x1="{cx:.1f}" y1="{top-10}" x2="{cx:.1f}" y2="{bot}" stroke="{INK}" stroke-width="2.5"/>')
    a(f'<text x="{cx:.1f}" y="{top-16}" font-size="13" font-weight="700" fill="{INK}" text-anchor="middle">0 (no change)</text>')
    a(f'<text x="{cx:.1f}" y="{bot+44}" font-size="13" fill="{MUTED}" text-anchor="middle">Token reduction % (negative = more tokens, positive = fewer tokens)</text>')

    ys = [185, 275]
    for r, y in zip(rows, ys):
        xl, xh, xf = X(r["lo"]), X(r["hi"]), X(r["full"])
        a(f'<text x="40" y="{y+5}" font-size="18" font-weight="700" fill="{INK}">{esc(r["name"])}</text>')
        sub = f'{r["pairs"]} pairs' if r["pairs"] is not None else ""
        a(f'<text x="40" y="{y+25}" font-size="12" fill="{MUTED}">{esc(sub)}</text>')
        # split interval at zero
        if r["lo"] < 0:
            a(f'<line x1="{xl:.1f}" y1="{y}" x2="{min(cx,xh):.1f}" y2="{y}" stroke="{ORANGE}" stroke-width="8" stroke-linecap="butt" opacity="0.55"/>')
        if r["hi"] > 0:
            a(f'<line x1="{max(cx,xl):.1f}" y1="{y}" x2="{xh:.1f}" y2="{y}" stroke="{TEAL}" stroke-width="8" stroke-linecap="butt" opacity="0.55"/>')
        for xv, v, anchor in ((xl, r["lo"], "end"), (xh, r["hi"], "start")):
            a(f'<line x1="{xv:.1f}" y1="{y-14}" x2="{xv:.1f}" y2="{y+14}" stroke="{color(v)}" stroke-width="3"/>')
            dx = -10 if anchor == "end" else 10
            a(f'<text x="{xv+dx:.1f}" y="{y+5}" font-size="14" font-weight="700" fill="{color(v)}" text-anchor="{anchor}">{fmt(v)}</text>')
        a(f'<circle cx="{xf:.1f}" cy="{y}" r="9" fill="{color(r["full"])}" stroke="#ffffff" stroke-width="2.5"/>')
        a(f'<text x="{xf:.1f}" y="{y-20}" font-size="13" font-weight="700" fill="{color(r["full"])}" text-anchor="middle">full {fmt(r["full"])}</text>')
        if r["lo"] < 0 < r["hi"]:
            a(f'<text x="{x1+0:.1f}" y="{y+42}" font-size="12" fill="{MUTED}" text-anchor="end">Range crosses zero</text>')

    # legend
    ly = 408
    a(f'<circle cx="60" cy="{ly-4}" r="7" fill="{MUTED}"/>')
    a(f'<text x="74" y="{ly}" font-size="13" fill="{INK}">Full-sample reduction</text>')
    a(f'<line x1="240" y1="{ly-4}" x2="280" y2="{ly-4}" stroke="{MUTED}" stroke-width="8" opacity="0.55"/>')
    a(f'<line x1="240" y1="{ly-12}" x2="240" y2="{ly+4}" stroke="{MUTED}" stroke-width="3"/>')
    a(f'<line x1="280" y1="{ly-12}" x2="280" y2="{ly+4}" stroke="{MUTED}" stroke-width="3"/>')
    a(f'<text x="290" y="{ly}" font-size="13" fill="{INK}">Min to max leave-one-out</text>')
    a(f'<rect x="500" y="{ly-12}" width="14" height="14" fill="{ORANGE}"/>')
    a(f'<text x="520" y="{ly}" font-size="13" fill="{INK}">Negative (more tokens)</text>')
    a(f'<rect x="690" y="{ly-12}" width="14" height="14" fill="{TEAL}"/>')
    a(f'<text x="710" y="{ly}" font-size="13" fill="{INK}">Positive (fewer tokens)</text>')
    a(f'<line x1="870" y1="{ly-13}" x2="870" y2="{ly+3}" stroke="{INK}" stroke-width="2.5"/>')
    a(f'<text x="882" y="{ly}" font-size="13" fill="{INK}">Zero line</text>')
    a('</svg>')
    sys.stdout.write("\n".join(o) + "\n")


if __name__ == "__main__":
    main()
