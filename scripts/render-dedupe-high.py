import json
import os
from xml.sax.saxutils import escape

BASE = "docs/evidence/2026-12-24/dedupe-high/runs"
OUT = "docs/evidence/2026-12-24/dedupe-high/dedupe-high.svg"

MODELS = [
    ("sonnet", "Sonnet 5.6"),
    ("opus", "Opus 5.6"),
]

def load(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)

def validate(doc, path):
    assert doc.get("ineligible") is False, f"{path}: ineligible must be false"
    cfg = doc.get("configuration", {})
    assert cfg.get("reasoningEffort") == "high" and cfg.get("maxTokens") == 4096 and cfg.get("task") == "isPricingProfile", f"{path}: configuration must be reasoningEffort high, maxTokens 4096, task isPricingProfile"
    arms = doc.get("arms")
    assert isinstance(arms, list) and len(arms) == 2, f"{path}: expected 2 arms"
    names = [a.get("arm") for a in arms]
    assert names.count("baseline") == 1 and names.count("candidate") == 1, f"{path}: arms must be baseline and candidate once"
    for a in arms:
        assert a.get("status") == "pass", f"{path}: arm status must pass"
    recs = doc.get("records")
    assert isinstance(recs, list) and len(recs) == 2, f"{path}: expected 2 records"
    by_arm = {}
    for r in recs:
        arm = r.get("arm")
        assert arm in ("baseline", "candidate"), f"{path}: bad arm {arm}"
        assert arm not in by_arm, f"{path}: duplicate arm {arm}"
        by_arm[arm] = r
        tests = r.get("tests", {})
        assert tests.get("total") == 42 and tests.get("passed") == 42, f"{path}: tests must be 42/42"
        ind = r.get("independentTests", {})
        assert ind.get("total") == 20 and ind.get("passed") == 20, f"{path}: independentTests must be 20/20"
        usage = r.get("usage", {})
        prompt = usage.get("prompt")
        output = usage.get("output")
        total = usage.get("total")
        cost = usage.get("cost")
        assert isinstance(prompt, (int, float)) and prompt >= 0, f"{path}: bad prompt"
        assert isinstance(output, (int, float)) and output >= 0, f"{path}: bad output"
        assert isinstance(total, (int, float)) and total >= 0, f"{path}: bad total"
        assert total == prompt + output, f"{path}: total != input + output"
        assert isinstance(cost, (int, float)) and cost >= 0, f"{path}: bad cost"
        assert r.get("status") == "pass", f"{path}: record status must pass"
        if arm == "baseline":
            assert r.get("contextDedupe") is False, f"{path}: baseline contextDedupe must be false"
        else:
            assert r.get("contextDedupe") is True, f"{path}: candidate contextDedupe must be true"
    assert "baseline" in by_arm and "candidate" in by_arm, f"{path}: missing arm record"
    return by_arm

def main():
    data = {}
    for key, label in MODELS:
        arm_totals = {
            "baseline": {"tokens": 0, "cost": 0.0},
            "candidate": {"tokens": 0, "cost": 0.0},
        }
        for ab in (1, 2):
            path = os.path.join(BASE, f"tokenpilot-high-{key}-ab{ab}-20261224.json")
            doc = load(path)
            by_arm = validate(doc, path)
            for arm in ("baseline", "candidate"):
                usage = by_arm[arm]["usage"]
                arm_totals[arm]["tokens"] += usage["total"]
                arm_totals[arm]["cost"] += usage["cost"]
        data[key] = arm_totals

    rows = []
    for key, label in MODELS:
        b = data[key]["baseline"]
        c = data[key]["candidate"]
        token_reduction = (b["tokens"] - c["tokens"]) / b["tokens"] * 100.0 if b["tokens"] else 0.0
        cost_reduction = (b["cost"] - c["cost"]) / b["cost"] * 100.0 if b["cost"] else 0.0
        rows.append({
            "label": label,
            "b_tokens": b["tokens"],
            "c_tokens": c["tokens"],
            "b_cost": b["cost"],
            "c_cost": c["cost"],
            "token_reduction": token_reduction,
            "cost_reduction": cost_reduction,
        })

    width = 1200
    height = 760
    parts = []
    parts.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-label="Dedupe replay token and cost reduction chart">')
    parts.append('<rect width="100%" height="100%" fill="#ffffff"/>')
    parts.append('<style>')
    parts.append('text{font-family:Helvetica,Arial,sans-serif;fill:#000000;}')
    parts.append('.title{font-size:34px;font-weight:700;}')
    parts.append('.subtitle{font-size:16px;font-weight:400;}')
    parts.append('.rowlabel{font-size:26px;font-weight:700;}')
    parts.append('.metric{font-size:20px;font-weight:700;}')
    parts.append('.detail{font-size:15px;font-weight:400;}')
    parts.append('.note{font-size:14px;font-weight:400;}')
    parts.append('.foot{font-size:12px;font-weight:400;}')
    parts.append('</style>')

    parts.append('<text class="title" x="40" y="56">Dedupe replay with high reasoning</text>')
    parts.append('<text class="subtitle" x="40" y="84">Same model and high reasoning in both arms · 2 pairs per model · 42/42 + 20/20 cases</text>')

    dot_r = 7
    grid_cols = 20
    grid_rows = 5
    grid_x0 = 40
    grid_y0 = 150
    cell_w = 22
    cell_h = 22
    row_gap = 250

    for idx, row in enumerate(rows):
        y = grid_y0 + idx * row_gap
        parts.append(f'<text class="rowlabel" x="40" y="{y - 18}">{escape(row["label"])}</text>')

        reduction = row["token_reduction"]
        if reduction > 0:
            filled = int(round(reduction))
            if filled > 100:
                filled = 100
            if filled < 0:
                filled = 0
        else:
            filled = 0

        for i in range(100):
            col = i % grid_cols
            r = i // grid_cols
            cx = grid_x0 + col * cell_w + dot_r
            cy = y + r * cell_h + dot_r
            color = "#0f9d9a" if i < filled else "#e6e6e6"
            parts.append(f'<circle cx="{cx}" cy="{cy}" r="{dot_r}" fill="{color}"/>')

        tx = grid_x0 + grid_cols * cell_w + 40
        parts.append(f'<text class="metric" x="{tx}" y="{y + 18}">Token reduction: {reduction:.2f}%</text>')
        parts.append(f'<text class="detail" x="{tx}" y="{y + 44}">Tokens: {row["b_tokens"]} -&gt; {row["c_tokens"]}</text>')
        parts.append(f'<text class="detail" x="{tx}" y="{y + 68}">Cost: ${row["b_cost"]:.6f} -&gt; ${row["c_cost"]:.6f}</text>')
        parts.append(f'<text class="detail" x="{tx}" y="{y + 92}">Cost reduction: {row["cost_reduction"]:.2f}%</text>')

        if reduction <= 0:
            parts.append(f'<text class="note" x="{tx}" y="{y + 120}">No token reduction shown; graph omitted for increase or zero.</text>')

    parts.append('<text class="note" x="40" y="690">Reasoning tokens are included in output; reasoning quality is not proven. Synthetic replay.</text>')
    parts.append('<text class="foot" x="40" y="714">Experimental source build; not installed CLI or real agentic repository benchmark; task-specific results.</text>')
    parts.append('</svg>')

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))

if __name__ == "__main__":
    main()