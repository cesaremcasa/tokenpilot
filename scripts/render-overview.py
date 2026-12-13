#!/usr/bin/env python3
"""Render docs/assets/provider-overview.svg and refresh the README hero. Standard library only."""
import re, sys
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"
SVG = ROOT / "docs/assets/provider-overview.svg"
START, END = "<!-- tokenpilot-overview:start -->", "<!-- tokenpilot-overview:end -->"
GONE = ["gpt-5.5", "gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.3-astra", "kimi-k3"]


def die(msg):
    sys.exit("render-overview: " + msg)


def need(cond, msg):
    if not cond:
        die(msg)


def num(s):
    return int(s.replace(",", ""))


def table(text, name):
    m = re.search(r"<!-- %s -->\n(.*?)\n<!-- /%s -->" % (name, name), text, re.S)
    need(m, "missing table " + name)
    lines = m.group(1).split("\n")
    return [[c.strip() for c in l.split("|")] for l in lines[2:]]


def pct(b, a):
    return round((b - a) / b * 100, 2)


def parse(text):
    tickets = []
    for r in table(text, "ticket-models"):
        need(len(r) == 4, "bad ticket row")
        for col in (2, 3):
            m = re.fullmatch(r"([\d,]+) → ([\d,]+) \((-?[\d.]+)%\)", r[col])
            need(m, "bad ticket cell " + r[col])
            b, a, p = num(m.group(1)), num(m.group(2)), float(m.group(3))
            need(abs(pct(b, a) - p) <= 0.006, "ticket reduction mismatch " + r[1])
            if col == 3:
                tickets.append((r[0], r[1].strip("`"), b, a, p))
    need(len(tickets) == 13 and len({t[1] for t in tickets}) == 13, "need 13 ticket models")
    need(all(t[4] > 0 for t in tickets), "unexpected non-positive batching value")
    native = {}
    rows = table(text, "native-models")
    need(len(rows) == 5, "need 5 native rows")
    for r in rows:
        need(len(r) == 7, "bad native row")
        m = re.fullmatch(r"([\d,]+) → ([\d,]+)", r[4])
        q = re.fullmatch(r"(-?[\d.]+)%", r[5])
        need(m and q, "bad native cell")
        b, a, p = num(m.group(1)), num(m.group(2)), float(q.group(1))
        need(abs(pct(b, a) - p) <= 0.006, "native reduction mismatch " + r[2])
        native[(r[1].strip("`"), r[2])] = (b, a, p, r[3], r[6])
    need(len(table(text, "coding-models")) == 4, "need 4 coding rows")
    frozen = {"Click 8.2.1": (253299, 207359, 18.14), "Requests 2.32.5": (242788, 189760, 21.84)}
    cards = []
    for task, (fb, fa, fp) in frozen.items():
        v = native.get(("gpt-6.3-astra", task))
        need(v and v[:3] == (fb, fa, fp), "frozen native values changed for " + task)
        cards.append((task,) + v)
    m = re.search(r"No matched API data for (.*?)\. Native Codex", text, re.S)
    need(m, "missing unavailable models sentence")
    seg = m.group(1)
    need(re.findall(r"`([^`]+)`", seg) == GONE, "unavailable models changed")
    need(re.findall(r"\(HTTP (\d+)\)", seg) == ["403", "429"], "unavailable statuses changed")
    need("13 completed ticket benchmarks" in text and "five unavailable" in text, "model matrix counts changed")
    return sorted(tickets, key=lambda t: -t[4]), cards


def f(n):
    return "{:,}".format(n)


def render(tickets, cards):
    o = []
    add = o.append
    W, H = 1000, 770
    desc = ("Horizontal bars show batched-queue token reduction for 13 OpenRouter ticket models, "
            "then separate native GPT-6.3 Astra Click and Requests coding results, "
            "then five API models with no matched data.")
    add('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img" '
        'aria-labelledby="t d" font-family="Helvetica,Arial,sans-serif">' % (W, H, W, H))
    add('<title id="t">TokenPilot measured token reductions by provider and model</title>')
    add('<desc id="d">%s</desc>' % escape(desc))
    add('<rect width="1000" height="770" fill="#fff"/>')
    add('<text x="24" y="34" font-size="22" font-weight="700" fill="#1b2a5c">Token reduction by provider and model</text>')
    add('<text x="24" y="56" font-size="13" fill="#333">December 2026 · Controlled comparisons · Results are specific to each task</text>')
    add('<text x="24" y="90" font-size="15" font-weight="700" fill="#1b2a5c">OpenRouter · Ticket classification · Three calls vs. one batch · 6 matched pairs per model</text>')
    for x, t, a in ((24, "Serving provider", "start"), (150, "Model ID", "start"), (372, "Token reduction", "start"), (976, "Tokens before → after", "end")):
        add('<text x="%d" y="114" font-size="12" font-weight="700" fill="#111" text-anchor="%s">%s</text>' % (x, a, t))
    X0, S = 372, 4.6
    for g in (0, 20, 40, 60):
        gx = X0 + g * S
        add('<line x1="%.1f" y1="120" x2="%.1f" y2="447" stroke="#c9d1db" stroke-width="1"/>' % (gx, gx))
        add('<text x="%.1f" y="463" font-size="11" fill="#333" text-anchor="middle">%d%%</text>' % (gx, g))
    for i, (prov, mid, b, a, p) in enumerate(tickets):
        y = 134 + i * 25
        if i % 2 == 0:
            add('<rect x="16" y="%d" width="968" height="25" fill="#f2f6fa"/>' % (y - 17))
        add('<text x="24" y="%d" font-size="12" fill="#111">%s</text>' % (y, escape(prov)))
        add('<text x="150" y="%d" font-size="12" font-family="Menlo,Consolas,monospace" fill="#111">%s</text>' % (y, escape(mid)))
        w = p * S
        add('<rect x="%d" y="%d" width="%.1f" height="16" rx="8" fill="#4f46e5"/>' % (X0, y - 12, w))
        add('<text x="%.1f" y="%d" font-size="12" font-weight="700" fill="#111">%.2f%%</text>' % (X0 + w + 8, y, p))
        add('<text x="976" y="%d" font-size="12" fill="#111" text-anchor="end">%s → %s</text>' % (y, f(b), f(a)))
    add('<rect x="24" y="480" width="952" height="160" rx="8" fill="#eef3f8" stroke="#8fa3b8" stroke-width="2"/>')
    add('<text x="40" y="504" font-size="16" font-weight="700" fill="#1b2a5c">Native GPT-6.3 Astra coding results (separate from tickets)</text>')
    add('<text x="40" y="522" font-size="12" fill="#222">Codex observe vs TokenPilot v18. Input incl. cached plus output, 3 matched pairs per task.</text>')
    for k, (task, b, a, p, pairs, fewer) in enumerate(cards):
        x = 40 + k * 476
        add('<text x="%d" y="552" font-size="16" font-weight="700" fill="#111">%s</text>' % (x, escape(task)))
        add('<text x="%d" y="558" font-size="21" font-weight="700" fill="#0a5c33" text-anchor="end">%.2f%% fewer</text>' % (x + 436, p))
        add('<rect x="%d" y="566" width="400" height="20" rx="3" fill="#444"/>' % x)
        add('<text x="%d" y="581" font-size="12" fill="#fff">Observe %s</text>' % (x + 8, f(b)))
        add('<rect x="%d" y="592" width="%.1f" height="20" rx="3" fill="#0a6b3d"/>' % (x, 400.0 * a / b))
        add('<text x="%d" y="607" font-size="12" fill="#fff">TokenPilot v18 %s</text>' % (x + 8, f(a)))
        add('<text x="%d" y="630" font-size="12" fill="#222">%s pairs used fewer tokens</text>' % (x, escape(fewer)))
    add('<rect x="24" y="656" width="952" height="100" rx="8" fill="#f4f4f4" stroke="#333" stroke-width="1.5"/>')
    add('<text x="40" y="680" font-size="14" font-weight="700" fill="#111">Unavailable API models (5), no matched data and not charted</text>')
    add('<text x="40" y="702" font-size="13" fill="#111">OpenAI %s · HTTP 403</text>' % escape(", ".join(GONE[:4])))
    add('<text x="40" y="722" font-size="13" fill="#111">Moonshot %s · HTTP 429</text>' % GONE[4])
    add('<text x="40" y="743" font-size="12" fill="#333">Native Codex results are independent of these API routes.</text>')
    add("</svg>")
    return "\n".join(o) + "\n"


HERO = (START + "\n"
        "[![TokenPilot measured token reductions: 13 OpenRouter ticket models, native GPT-6.3 Astra Click and Requests results, "
        "and five unavailable API models](docs/assets/provider-overview.svg)](docs/assets/provider-overview.svg)\n\n"
        "Ticket classification and native coding use separate metrics and are never combined.\n\n"
        "[native Codex table](#openai-codex--agentic-coding) · "
        "[OpenRouter ticket table](#token-reduction-by-provider-and-model) · "
        "[agentic table](#agentic-coding) · "
        "[native project evidence](docs/evidence/2026-12-13/README.md) · "
        "[ticket evidence](docs/evidence/2026-12-12/README.md) · "
        "[agentic evidence](docs/evidence/2026-12-12/agentic/README.md)\n"
        + END + "\n")


def inject(text):
    ns, ne = text.count(START), text.count(END)
    need(ns == ne and ns <= 1, "unexpected overview markers")
    if ns:
        i, j = text.index(START), text.index(END)
        need(i < j, "overview markers out of order")
        return text[:i] + HERO.rstrip("\n") + text[j + len(END):]
    need(text.count("\n## Install and run\n") == 1, "Install heading not found exactly once")
    k = text.index("\n## Install and run\n")
    need("Local token measurement" in text[:k], "intro not found before Install")
    return text[:k].rstrip("\n") + "\n\n" + HERO + text[k:]


def main():
    need(README.is_file(), "README.md not found")
    text = README.read_text(encoding="utf-8")
    tickets, cards = parse(text)
    svg = render(tickets, cards)
    new = inject(text)
    base = re.sub(re.escape(START) + r".*?" + re.escape(END) + r"\n*", "", new, flags=re.S)
    orig = re.sub(re.escape(START) + r".*?" + re.escape(END) + r"\n*", "", text, flags=re.S)
    need(re.sub(r"\s+", "", base) == re.sub(r"\s+", "", orig), "README content outside hero would change")
    for name in ("ticket-models", "native-models", "coding-models"):
        need(table(new, name) == table(text, name), "generated table changed")
    SVG.parent.mkdir(parents=True, exist_ok=True)
    if not SVG.exists() or SVG.read_text(encoding="utf-8") != svg:
        SVG.write_text(svg, encoding="utf-8")
    if new != text:
        README.write_text(new, encoding="utf-8")
    print("render-overview: ok (13 ticket models, 5 native rows, 5 unavailable)")


if __name__ == "__main__":
    main()