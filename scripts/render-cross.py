from pathlib import Path
from decimal import Decimal as Dc
import json

ROOT = Path(__file__).resolve().parent.parent
D = ROOT / 'docs/evidence/2026-12-13/cross'


def dec(x):
    return Dc(str(x))


def usage(side):
    if not isinstance(side, dict):
        return None
    calls = [c for c in side.get('calls') or [] if isinstance(c, dict)]
    return {
        'in': sum(dec(c.get('input') or 0) for c in calls),
        'out': sum(dec(c.get('output') or 0) for c in calls),
        'tok': sum(dec(c.get('total') or 0) for c in calls),
        'usd': sum(dec(c.get('cost') or 0) for c in calls),
        'n': len(calls),
    }


def side_ok(side):
    if not isinstance(side, dict):
        return False
    calls = side.get('calls')
    if side.get('passed') != 36 or not calls or any(not isinstance(c, dict) for c in calls):
        return False
    last = calls[-1]
    if last.get('action') != 'write-test' or last.get('passed') != 36:
        return False
    if side.get('error') or any(c.get('error') for c in calls):
        return False
    return all(dec(c.get('input', 0)) + dec(c.get('output', 0)) == dec(c.get('total', -1)) and 'input' in c and 'output' in c and 'total' in c for c in calls)


def provs(side):
    return {c.get('provider') for c in (side or {}).get('calls', []) if isinstance(c, dict)}


def mods(side):
    return {c.get('model') for c in (side or {}).get('calls', []) if isinstance(c, dict)}


def status(r):
    b, c = r.get('baseline'), r.get('candidate')
    if not isinstance(b, dict) or not isinstance(c, dict):
        return 'missing side'
    if not r.get('finished'):
        return 'incomplete'
    return 'complete' if not (r.get('error') or b.get('error') or c.get('error')) else 'error'


def valid_call(c):
    import math
    def isint(v):
        return isinstance(v, int) and not isinstance(v, bool) and v >= 0
    cost = c.get('cost')
    return (all(isint(c.get(k)) for k in ('input', 'output', 'total'))
            and isinstance(cost, (int, float)) and not isinstance(cost, bool)
            and math.isfinite(cost) and cost >= 0)


def qualifies(r):
    b, c = r.get('baseline'), r.get('candidate')
    if not (side_ok(b) and side_ok(c) and r.get('finished') and not r.get('error')):
        return False
    pb, pc, mb, mc = provs(b), provs(c), mods(b), mods(c)
    m = r.get('model')
    return (len(pb) == 1 and pb == pc and mb == {m} and mc == {m}
            and all(isinstance(p, str) and p.strip() for p in pb)
            and all(valid_call(x) for x in b['calls'] + c['calls'])
            and not r.get('failedIndices') and not b.get('failedIndices') and not c.get('failedIndices'))


def fmt(u, k):
    if u is None:
        return 'unknown'
    return f"{u[k]:.11f}" if k == 'usd' else str(u[k])


def chk(s):
    return f"{s.get('passed', '?')}/{s.get('checks', '?')}" if isinstance(s, dict) else 'unknown'


def pct(a, b):
    return f"{(a - b) / a * 100:.2f}%" if a else 'n/a'


files = sorted(D.glob('ledger-*.json'))
assert len(files) == 38, len(files)
rows, agg, nq = [], {}, 0
seen, rr = set(), {}
for f in files:
    r = json.loads(f.read_text(encoding='utf-8'))
    q = qualifies(r)
    key = (r.get('model'), r.get('round'))
    assert key not in seen, key
    seen.add(key)
    if q:
        rr.setdefault(r['model'], []).append(r['round'])
    b, c = r.get('baseline'), r.get('candidate')
    ub, uc = usage(b), usage(c)
    pv = ', '.join(sorted(map(str, provs(b) | provs(c)))) or 'unknown'
    rows.append(f"| {r.get('model', 'unknown')} | {pv} | {r.get('round', '?')} | {status(r)}{' (qualifying)' if q else ''} | "
                f"{chk(b)} → {chk(c)} | {fmt(ub, 'tok')} → {fmt(uc, 'tok')} | "
                f"{fmt(ub, 'usd')} → {fmt(uc, 'usd')} | {fmt(ub, 'n')} → {fmt(uc, 'n')} | [{f.name}]({f.name}) |")
    if q:
        nq += 1
        a = agg.setdefault(r['model'], {'n': 0, 'bt': 0, 'ct': 0, 'bu': Dc(0), 'cu': Dc(0), 'bc': 0, 'cc': 0})
        a['n'] += 1
        a['bt'] += ub['tok']; a['ct'] += uc['tok']
        a['bu'] += ub['usd']; a['cu'] += uc['usd']
        a['bc'] += ub['n']; a['cc'] += uc['n']
assert nq == 32, nq
assert all(v == [1, 2] for v in rr.values()), rr
assert len(agg) == 16 and all(a['n'] == 2 for a in agg.values())

out = ['# Cross-model results', '',
       '## Trials', '',
       '| Model | Provider | Round | Status | Checks passed (before → after) | Tokens (before → after) | USD (before → after) | Calls (before → after) | Raw |',
       '|---|---|---|---|---|---|---|---|---|']
out += rows
out += ['', '## Summary (qualifying models, both rounds)', '',
        '| Model | Pairs | Tokens before | Tokens after | Token reduction | USD before | USD after | USD reduction |',
        '|---|---|---|---|---|---|---|---|']
for m in sorted(agg):
    a = agg[m]
    out.append(f"| {m} | {a['n']} | {a['bt']} | {a['ct']} | {pct(a['bt'], a['ct'])} | "
               f"{a['bu']:.11f} | {a['cu']:.11f} | {pct(a['bu'], a['cu'])} |")
(D / 'RESULTS.md').write_text('\n'.join(out) + '\n', encoding='utf-8')
import html
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
D = ROOT / 'docs/evidence/2026-12-13/cross'
OUT = ROOT / 'docs/assets/ledger-models.svg'

# model, pairs, tok_before, tok_after, usd_before, usd_after, calls_before, calls_after, tok_red%, cost_red%
ROWS = []
for _m, _a in agg.items():
    assert _a['bt'] and _a['bu'], _m
    ROWS.append((_m, _a['n'], int(_a['bt']), int(_a['ct']), float(_a['bu']), float(_a['cu']),
                 _a['bc'], _a['cc'],
                 float((_a['bt'] - _a['ct']) / _a['bt'] * 100),
                 float((_a['bu'] - _a['cu']) / _a['bu'] * 100)))
ROWS.sort(key=lambda r: -r[8])

INDIGO, RUST, INK, GRID = "#3f3fa6", "#b5482a", "#1a1a2e", "#d8d8e0"
W, LM = 1400, 270          # width, label column width
TOKX, COSTX = 620, 1010    # panel left edges
PW = 330                   # panel width
RH, TOP = 34, 130
H = TOP + RH * len(ROWS) + 60

def bar_panel(x0, vals, mn, mx, title):
    """Return svg for a diverging panel; vals are percent values per row."""
    s = []
    scale = PW / (mx - mn)
    zx = x0 + (-mn) * scale
    s.append(f'<text x="{x0}" y="{TOP-18}" font-size="14" font-weight="bold" fill="{INK}">{title}</text>')
    for i, v in enumerate(vals):
        y = TOP + i * RH
        w = abs(v) * scale
        bx = zx if v >= 0 else zx - w
        c = INDIGO if v >= 0 else RUST
        s.append(f'<rect x="{bx:.1f}" y="{y+6}" width="{w:.1f}" height="{RH-14}" fill="{c}"/>')
    s.append(f'<line x1="{zx:.1f}" y1="{TOP-4}" x2="{zx:.1f}" y2="{TOP+RH*len(vals)}" stroke="{INK}"/>')
    return "\n".join(s)

o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-labelledby="t d" font-family="Helvetica,Arial,sans-serif">',
     '<title id="t">Ledger repair · OpenRouter</title>',
     '<desc id="d">Diverging bars per model showing token and cost reduction from context preload. Indigo is savings, rust is increase. '
     + html.escape("; ".join(f"{r[0]}: tokens {r[8]:+.2f}%, cost {r[9]:+.2f}%" for r in ROWS)) + '</desc>',
     f'<rect width="{W}" height="{H}" fill="#fff"/>',
     f'<text x="30" y="46" font-size="26" font-weight="bold" fill="{INK}">Ledger repair · OpenRouter</text>',
     f'<text x="30" y="72" font-size="15" fill="#444">2 pairs per model · both sides passed 36/36 · experimental context preload</text>',
     f'<rect x="30" y="88" width="12" height="12" fill="{INDIGO}"/><text x="48" y="99" font-size="13" fill="{INK}">savings</text>',
     f'<rect x="120" y="88" width="12" height="12" fill="{RUST}"/><text x="138" y="99" font-size="13" fill="{INK}">increase</text>',
     f'<text x="{LM+20}" y="{TOP-18}" font-size="14" font-weight="bold" fill="{INK}">Tokens before → after</text>']
# panels: tokens (-20..60 range), cost (-65..60)
o.append(bar_panel(TOKX, [r[8] for r in ROWS], -20, 60, "Token reduction %"))
o.append(bar_panel(COSTX, [r[9] for r in ROWS], -65, 60, "Cost reduction %"))
for i, r in enumerate(ROWS):
    y = TOP + i * RH
    ty = y + 22
    if i % 2 == 0:
        o.insert(4, f'<rect x="20" y="{y}" width="{W-40}" height="{RH}" fill="#f6f6fa"/>')
    o.append(f'<text x="30" y="{ty}" font-size="13" fill="{INK}">{html.escape(r[0])}</text>')
    o.append(f'<text x="{LM+20}" y="{ty}" font-size="12" fill="{INK}">{r[2]:,} → {r[3]:,}</text>')
    o.append(f'<text x="{LM+20+110}" y="{ty}" font-size="12" fill="#444">${r[4]:.4f} → ${r[5]:.4f}</text>')
    # value labels placed in dedicated column to avoid overlap
    o.append(f'<text x="{TOKX+PW+8}" y="{ty}" font-size="12" font-weight="bold" fill="{INDIGO if r[8]>=0 else RUST}">{r[8]:+.2f}%</text>')
    o.append(f'<text x="{COSTX+PW+8}" y="{ty}" font-size="12" font-weight="bold" fill="{INDIGO if r[9]>=0 else RUST}">{r[9]:+.2f}%</text>')
o.append(f'<text x="30" y="{H-20}" font-size="12" fill="#555">Totals before → after: tokens and USD per model; calls dropped in most runs. Reduction = (before − after) / before.</text>')
o.append('</svg>')
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text("\n".join(o), encoding="utf-8")
print(f"wrote {OUT}")
