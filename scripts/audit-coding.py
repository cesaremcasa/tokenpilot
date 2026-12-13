#!/usr/bin/env python3
"""Audit paired coding benchmark JSON files without contacting a provider."""
import json
import sys
from decimal import Decimal, InvalidOperation
from collections import defaultdict


def number(value, label, integer=False):
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError(f'{label} must be a nonnegative number')
    try:
        n = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError(f'{label} is invalid') from exc
    if not n.is_finite() or n < 0 or (integer and n != n.to_integral_value()):
        raise ValueError(f'{label} must be a finite nonnegative {"integer" if integer else "number"}')
    return n


def arm(raw):
    if not isinstance(raw, dict) or not isinstance(raw.get('calls'), list):
        raise ValueError('each arm must contain a calls array')
    passed = number(raw.get('passed'), 'passed', True)
    checks = number(raw.get('checks'), 'checks', True)
    number(raw.get('tools'), 'tools', True)
    if passed > checks:
        raise ValueError('passed cannot exceed checks')
    tokens = cost = Decimal(0)
    identities = set()
    for call in raw['calls']:
        if not isinstance(call, dict):
            raise ValueError('call must be an object')
        for field in ('input', 'output', 'total'):
            number(call.get(field), field, True)
        if call['input'] + call['output'] != call['total']:
            raise ValueError("inconsistent total")
        for detail, parent in (('cached','input'),('reasoning','output')):
            if detail in call and number(call[detail], detail, True) > call[parent]:
                raise ValueError("invalid detail")
        number(call.get('latencyMs'), 'latencyMs')
        tokens += number(call['total'], 'total', True)
        cost += number(call.get('cost'), 'cost')
        provider, model = call.get('provider'), call.get('model')
        if not isinstance(provider, str) or not provider.strip() or not isinstance(model, str) or not model.strip():
            raise ValueError('call provider and model must be nonempty strings')
        identities.add((provider, model))
    if 'error' in raw and not isinstance(raw['error'], str):
        raise ValueError('error must be a string')
    return dict(has_usage=bool(raw["calls"]), tokens=tokens, cost=cost, passed=passed, checks=checks,
                identity=next(iter(identities)) if len(identities) == 1 else None,
                unavailable=bool(raw.get("error")), good=bool(raw['calls']) and not raw.get('error') and checks > 0 and passed == checks)


def pct(n, d):
    return 'n/a' if not d else f'{n / d * 100:.2f}%'


def fmt(n):
    return format(n, 'f')


def render(name, rows):
    matched = [(a, b) for a, b in rows if a['good'] and b['good'] and a['checks'] == b['checks'] and a['identity'] is not None and a['identity'] == b['identity']]
    sums = lambda pairs, key, side: sum((p[side][key] for p in pairs), Decimal(0))
    bt, ct = sums(matched, 'tokens', 0), sums(matched, 'tokens', 1)
    bc, cc = sums(matched, 'cost', 0), sums(matched, 'cost', 1)
    unpaired = [(a, b) for a, b in rows if not (a['good'] and b['good'] and a['checks'] == b['checks'] and a['identity'] is not None and a['identity'] == b['identity'])]
    bp = sum((a['passed'] for a, _ in rows), Decimal(0)); bchecks = sum((a['checks'] for a, _ in rows), Decimal(0))
    cp = sum((b['passed'] for _, b in rows), Decimal(0)); cchecks = sum((b['checks'] for _, b in rows), Decimal(0))
    failures = sum(not a["good"] and not a["unavailable"] for row in rows for a in row)
    unavailable = sum(a["unavailable"] for row in rows for a in row)
    print(f'### {name}\n')
    print(f'- Attempts: {len(rows) * 2} arms in {len(rows)} pairs; failed arms {failures}; unavailable arms {unavailable}; unmatched pairs {len(unpaired)}.')
    print(f'- Verified passes out of planned checks (includes unexecuted checks in denominator): baseline {pct(bp, bchecks)} ({fmt(bp)}/{fmt(bchecks)} checks); candidate {pct(cp, cchecks)} ({fmt(cp)}/{fmt(cchecks)} checks).')
    def spend(side):
        amounts = [pair[side]['cost'] for pair in unpaired if pair[side]['has_usage']]
        return '$' + fmt(sum(amounts)) if amounts else 'n/a'
    print(f'- Unmatched spend with reported usage only, baseline {spend(0)}, candidate {spend(1)}.')
    if not matched:
        print("- No comparable usage.\n")
        return
    print(f'- Matched pairs: {len(matched)}; total tokens: baseline {fmt(bt)}, candidate {fmt(ct)}, reduction {pct(bt-ct, bt)}; token increases: {sum(b["tokens"] > a["tokens"] for a,b in matched)} pairs.')
    print(f'- Matched USD: baseline ${fmt(bc)}, candidate ${fmt(cc)}, reduction {pct(bc-cc, bc)}; cost increases: {sum(b["cost"] > a["cost"] for a,b in matched)} pairs.\n')


def main(paths):
    if not paths:
        raise ValueError('provide one or more JSON files')
    groups = defaultdict(list); models = defaultdict(list); seen = set()
    for path in paths:
        with open(path, encoding='utf-8') as f:
            data = json.load(f, parse_float=Decimal, parse_constant=lambda x: (_ for _ in ()).throw(ValueError('non-finite JSON number')))
        if not isinstance(data, list):
            raise ValueError(f'{path}: top-level value must be an array')
        for pair in data:
            if not isinstance(pair, dict):
                raise ValueError('pair must be an object')
            strategy, model = pair.get('strategy'), pair.get('model')
            if not all(isinstance(x, str) and x.strip() for x in (strategy, model)):
                raise ValueError('strategy and model must be nonempty strings')
            rnd, order = pair.get('round'), pair.get('order')
            if isinstance(rnd, bool) or not isinstance(rnd, (str, int)) or rnd == '' or not isinstance(order, (str, list)) or not order:
                raise ValueError('each pair must have a nonempty round and order')
            if order not in (['baseline','candidate'],['candidate','baseline']):
                raise ValueError("invalid order")
            for side in order:
                a = pair[side]
                if a['checks'] != 88:
                    raise ValueError("expected the 88-case coding protocol")
                if not a.get("error"):
                    tasks = [t for c in a["calls"] for t in c["tasks"]]
                    if tasks != ["isSupportedNodeVersion","isPricingProfile","upsertPricingProfile"] or any(c.get("incomplete") for c in a["calls"]):
                        raise ValueError("invalid task coverage or incomplete reply")
                if any(c['model'] != model for c in a['calls']):
                    raise ValueError("unexpected model")
                if not a.get('error') and (a['passed']+len(a['failures'])!=a['checks'] or len(a['calls'])!=(3 if strategy.endswith('batch') and side=='baseline' else 1)):
                    raise ValueError("inconsistent arm")
            key = (strategy, model, rnd)
            if key in seen:
                raise ValueError(f'duplicate pair: {key}')
            seen.add(key)
            row = (arm(pair.get('baseline')), arm(pair.get('candidate')))
            groups[strategy].append(row); models[(strategy, model)].append(row)
    print('# Coding benchmark audit\n')
    print('Matched pairs require both arms to pass all equal, nonzero checks, have calls with the same actual provider and model, and have no error. Reductions use matched pairs only; negative reductions indicate increases. Pass coverage includes all planned checks. Missing charges remain unknown.\n')
    for strategy in sorted(groups):
        render(f'Strategy: {strategy}', groups[strategy])
        for s, model in sorted(models):
            if s == strategy:
                render(f'Strategy: {s} / Model: {model}', models[(s, model)])


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f'audit error: {exc}', file=sys.stderr)
        sys.exit(1)
