#!/usr/bin/env python3
import json
import sys
from xml.sax.saxutils import escape

W, H = 1200, 680
DMIN, DMAX = -40.0, 70.0
BLUE = "#2563eb"
ORANGE = "#d99a5b"


class Bad(Exception):
    pass


def need(cond, msg):
    if not cond:
        raise Bad(msg)


def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def num(v, name):
    need(isinstance(v, (int, float)) and not isinstance(v, bool), "bad number: " + name)
    return v


def get(d, k, t=dict):
    need(isinstance(d, dict) and k in d and isinstance(d[k], t), "missing/invalid key: " + k)
    return d[k]


def grade(v, name):
    need(v in ("PASS", "FAIL"), "bad grade: " + name)
    return v == "PASS"


def reduction(b, c):
    need(b > 0, "baseline total must be positive")
    return (b - c) / b * 100.0


def parse(s1, s2):
    rows = []
    need(s1.get("status") == "OK", "summary status not OK")
    pairs = get(s1, "pairs", list)
    need(len(pairs) == 4, "expected 4 click/requests pairs")
    for p in pairs:
        name = get(p, "pair", str)
        b = num(get(get(p, "baseline"), "total_tokens", (int, float)), name)
        c = num(get(get(p, "candidate"), "total_tokens", (int, float)), name)
        g = get(p, "independent_grade")
        bp = grade(g.get("baseline"), name)
        cp = grade(g.get("candidate"), name)
        rows.append((name, reduction(b, c), bp, cp))
    need(s2.get("ok") is True, "flask summary not ok")
    fp = get(s2, "pairs")
    for k in ("flask-1", "flask-2"):
        p = get(fp, k)
        b = num(get(get(get(p, "baseline"), "tokens"), "total", (int, float)), k)
        c = num(get(get(get(p, "candidate"), "tokens"), "total", (int, float)), k)
        bp = get(get(p, "baseline"), "passed", bool)
        cp = get(get(p, "candidate"), "passed", bool)
        rows.append((k.replace("flask-", "flask round "), reduction(b, c), bp, cp))
    need(len(rows) == 6, "need 6 pairs")
    return rows


def main():
    need(len(sys.argv) == 3, "usage: localchart.py summary.json flask-summary.json")
    rows = parse(load(sys.argv[1]), load(sys.argv[2]))
    L, R, T = 190, 1010, 150
    rowh, bh = 70, 34
    def X(v):
        return L + (v - DMIN) / (DMAX - DMIN) * (R - L)
    x0 = X(0)
    bottom = T + rowh * len(rows)
    o = []
    a = o.append
    a(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Inter, Arial, sans-serif">')
    a(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')
    a('<text x="60" y="62" font-size="32" font-weight="700" fill="#111827">%s</text>' % escape("Real repositories · focused inspection"))
    a('<text x="60" y="94" font-size="18" fill="#4b5563">%s</text>' % escape("Claude Haiku 5.5 · 2 pairs per task · no oracle"))
    for t in range(-40, 71, 10):
        x = X(t)
        a(f'<line x1="{x:.1f}" y1="{T-10}" x2="{x:.1f}" y2="{bottom}" stroke="#e5e7eb" stroke-width="1"/>')
        a(f'<text x="{x:.1f}" y="{bottom+24}" font-size="13" text-anchor="middle" fill="#4b5563">{t:+d}%</text>'.replace("+0%", "0%"))
    a(f'<line x1="{x0:.1f}" y1="{T-10}" x2="{x0:.1f}" y2="{bottom}" stroke="#111827" stroke-width="1.5"/>')
    a(f'<line x1="{L}" y1="{bottom}" x2="{R}" y2="{bottom}" stroke="#9ca3af"/>')
    a(f'<text x="{(L+R)/2:.0f}" y="{bottom+52}" font-size="14" text-anchor="middle" fill="#374151">Signed token reduction (%)</text>')
    for i, (name, v, bp, cp) in enumerate(rows):
        yc = T + i * rowh + rowh / 2
        ok = bp and cp
        col = BLUE if ok else ORANGE
        xv = X(v)
        xl, w = min(x0, xv), abs(xv - x0)
        a(f'<text x="{L-16}" y="{yc+5:.1f}" font-size="16" text-anchor="end" fill="#111827">{escape(name)}</text>')
        a(f'<rect x="{xl:.1f}" y="{yc-bh/2:.1f}" width="{w:.1f}" height="{bh}" fill="{col}" rx="2"/>')
        pct = f"{v:+.2f}%"
        qs = f"{'pass' if bp else 'fail'} → {'pass' if cp else 'fail'}"
        label = f"{qs} · {pct}"
        if v >= 0:
            a(f'<text x="{xv+8:.1f}" y="{yc+5:.1f}" font-size="14" fill="#111827">{escape(label)}</text>')
        else:
            a(f'<text x="{xv+8:.1f}" y="{yc+5:.1f}" font-size="14" text-anchor="start" fill="#ffffff">{escape(label)}</text>')
    ly = 122
    a(f'<rect x="{L}" y="{ly-12}" width="14" height="14" fill="{BLUE}"/><text x="{L+22}" y="{ly}" font-size="14" fill="#374151">both pass</text>')
    a(f'<rect x="{L+120}" y="{ly-12}" width="14" height="14" fill="{ORANGE}"/><text x="{L+142}" y="{ly}" font-size="14" fill="#374151">failed either</text>')
    a('<text x="60" y="%d" font-size="14" fill="#4b5563">%s</text>' % (H - 22, escape("Input + output tokens · negative means more tokens · one task per repository")))
    a('</svg>')
    sys.stdout.write("\n".join(o) + "\n")


if __name__ == "__main__":
    try:
        main()
    except (Bad, OSError, ValueError) as e:
        sys.stderr.write("error: %s\n" % e)
        sys.exit(1)
