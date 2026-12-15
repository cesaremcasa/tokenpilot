from __future__ import annotations

import json
import math
import os
import time
from pathlib import Path

import httpx
from harbor.agents.base import BaseAgent

URL = "https://openrouter.ai/api/v1/chat/completions"
MAX_TURNS = 12
MAX_COST = 0.38
CLIP = 5000
MIN_BLOCK_LINES = 3
MIN_BLOCK_CHARS = 120

PROVIDERS = {
    "anthropic/claude-haiku-5.5": "anthropic",
    "google/gemini-4-neon": "google-vertex",
}

BASE_PROMPT = (
    "You are a coding agent working in a sandboxed Linux task environment. "
    "Use the shell tool to run one concise bash command at a time. "
    "Prefer targeted tests over full suites and keep output small. "
    "Never read, modify, or run anything under /tests or /solution, and never tamper "
    "with the verifier or its files. Do not use the network. "
    "When the task is complete, call finish."
)

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "shell",
            "description": "Run a bash command in the sandbox.",
            "parameters": {
                "type": "object",
                "properties": {"command": {"type": "string"}},
                "required": ["command"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "finish",
            "description": "Declare the task complete.",
            "parameters": {
                "type": "object",
                "properties": {"summary": {"type": "string"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "restore",
            "description": "Return the original shell result observed at an earlier turn.",
            "parameters": {
                "type": "object",
                "properties": {"turn": {"type": "integer"}},
                "required": ["turn"],
            },
        },
    },
]


def clip(s, n=CLIP):
    s = s or ""
    if len(s) <= n:
        return s
    h = n // 2
    return s[:h] + "\n...[clipped]...\n" + s[-h:]


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def nonneg_int(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def nonempty_str(v):
    return isinstance(v, str) and v.strip() != ""


def dedup_blocks(lines, lo, hi, prevs):
    """Replace blocks of >=3 consecutive nonempty stdout lines (>=120 chars)
    that also appear consecutively in a previous full successful output, only
    when the reference is shorter. Returns (text, refs, removed_chars)."""
    res = []
    refs = 0
    removed = 0
    i = lo
    while i < hi:
        bk, bt, bj = 0, None, None
        if lines[i].strip():
            for (pt, pl, plo, phi) in prevs:
                for j in range(plo, phi):
                    if pl[j] != lines[i]:
                        continue
                    k = 0
                    while (
                        i + k < hi
                        and j + k < phi
                        and lines[i + k] == pl[j + k]
                        and lines[i + k].strip()
                    ):
                        k += 1
                    if k > bk:
                        bk, bt, bj = k, pt, j
        if bk >= MIN_BLOCK_LINES:
            block = "\n".join(lines[i:i + bk])
            ref = (
                f"[lines {i + 1}-{i + bk} identical to turn {bt} "
                f"lines {bj + 1}-{bj + bk} of its output; omitted]"
            )
            if len(block) >= MIN_BLOCK_CHARS and len(ref) < len(block):
                res.append(ref)
                refs += 1
                removed += len(block) - len(ref)
                i += bk
                continue
        res.append(lines[i])
        i += 1
    return "\n".join(lines[:lo] + res + lines[hi:]), refs, removed


class Pilot(BaseAgent):
    @staticmethod
    def name() -> str:
        return "tp-pilot"

    def version(self) -> str:
        return "1.0"

    async def setup(self, environment) -> None:
        pass

    def _log(self, rec):
        Path(self.logs_dir).mkdir(parents=True, exist_ok=True)
        with open(Path(self.logs_dir) / "calls.jsonl", "a") as f:
            f.write(json.dumps(rec) + "\n")

    async def run(self, instruction, environment, context):
        arm = os.environ.get("TP_ARM")
        if arm not in ("baseline", "candidate"):
            raise ValueError("TP_ARM must be baseline or candidate")
        MODEL = os.environ.get("TP_MODEL")
        if MODEL not in PROVIDERS:
            raise ValueError("TP_MODEL must be an allowed model")
        key = os.environ.get("OPENROUTER_API_KEY")
        if not key:
            raise RuntimeError("missing API key")
        msgs = [
            {"role": "system", "content": BASE_PROMPT},
            {"role": "user", "content": instruction},
        ]
        t_in = t_out = t_cache = 0
        cost = 0.0
        all_cache = True
        valid_calls = 0
        history = {}  # turn -> original full (post-clip) shell result
        prevs = []  # (turn, lines, stdout_lo, stdout_hi) of unclipped successful outputs
        total_refs = 0
        total_removed = 0

        def cache_val():
            if valid_calls == 0 or not all_cache:
                return None
            return t_cache

        def set_ctx():
            if valid_calls == 0:
                context.n_input_tokens = None
                context.n_cache_tokens = None
                context.n_output_tokens = None
                context.cost_usd = None
            else:
                context.n_input_tokens = t_in
                context.n_cache_tokens = cache_val()
                context.n_output_tokens = t_out
                context.cost_usd = cost

        try:
            async with httpx.AsyncClient(follow_redirects=False, timeout=180) as client:
                for turn in range(MAX_TURNS):
                    observations = [
                        m["content"]
                        for m in msgs
                        if m.get("role") == "tool" and isinstance(m.get("content"), str)
                    ]
                    body = {
                        "model": MODEL,
                        "messages": msgs,
                        "tools": TOOLS,
                        "tool_choice": "auto",
                        "parallel_tool_calls": False,
                        "max_tokens": 4000,
                        "reasoning": {"effort": "low"},
                        "usage": {"include": True},
                        "provider": {"only": [PROVIDERS[MODEL]], "allow_fallbacks": False},
                    }
                    t0 = time.monotonic()
                    r = await client.post(
                        URL,
                        json=body,
                        headers={"Authorization": f"Bearer {key}"},
                    )
                    dur = round(time.monotonic() - t0, 3)
                    rec = {
                        "arm": arm,
                        "turn": turn,
                        "status": r.status_code,
                        "duration_s": dur,
                        "observed_chars": sum(len(o) for o in observations),
                    }
                    if r.status_code != 200:
                        self._log(rec)
                        raise RuntimeError(f"HTTP {r.status_code}")
                    d = r.json()
                    u = d.get("usage") or {}
                    pt, ct, tt = u.get("prompt_tokens"), u.get("completion_tokens"), u.get("total_tokens")
                    c = u.get("cost")
                    ok = (
                        d.get("model") == MODEL
                        and nonempty_str(d.get("provider"))
                        and nonempty_str(d.get("id"))
                        and all(nonneg_int(x) for x in (pt, ct, tt))
                        and pt + ct == tt
                        and tt > 0
                        and num(c)
                        and math.isfinite(c)
                        and c >= 0
                    )
                    rec.update(
                        id=d.get("id"),
                        provider=d.get("provider"),
                        model=d.get("model"),
                        prompt_tokens=pt,
                        completion_tokens=ct,
                        total_tokens=tt,
                        cost=c,
                    )
                    ptd = u.get("prompt_tokens_details") or {}
                    ctd = u.get("completion_tokens_details") or {}
                    cached = ptd.get("cached_tokens")
                    reasoning = ctd.get("reasoning_tokens")
                    if ok and cached is not None:
                        if not nonneg_int(cached) or cached > pt:
                            ok = False
                    if ok and reasoning is not None:
                        if not nonneg_int(reasoning) or reasoning > ct:
                            ok = False
                    if not ok:
                        rec["error"] = "missing metrics"
                        self._log(rec)
                        raise RuntimeError("missing metrics")
                    if cached is not None:
                        t_cache += cached
                        rec["cached_tokens"] = cached
                    else:
                        all_cache = False
                    if reasoning is not None:
                        rec["reasoning_tokens"] = reasoning
                    t_in += pt
                    t_out += ct
                    cost += float(c)
                    valid_calls += 1
                    self._log(rec)
                    set_ctx()
                    if cost >= MAX_COST:
                        raise RuntimeError("MAX_COST reached")
                    ch = d.get("choices") or []
                    if not ch:
                        raise RuntimeError("no choices")
                    m = ch[0].get("message") or {}
                    am = {"role": "assistant", "content": m.get("content") or ""}
                    if m.get("tool_calls"):
                        am["tool_calls"] = m["tool_calls"]
                    if m.get("reasoning_details"):
                        am["reasoning_details"] = m["reasoning_details"]
                    msgs.append(am)
                    calls = m.get("tool_calls") or []
                    if not calls:
                        content = m.get("content")
                        if (
                            ch[0].get("finish_reason") == "stop"
                            and isinstance(content, str)
                            and content.strip()
                        ):
                            # Model ended with final text instead of calling finish;
                            # let the independent Harbor verifier grade the sandbox.
                            break
                        raise RuntimeError("Model returned no tool calls")
                    done = False
                    shell_used = 0
                    refs = 0
                    removed = 0
                    restores = 0
                    for tc in calls:
                        fn = tc.get("function") or {}
                        nm = fn.get("name")
                        try:
                            args = json.loads(fn.get("arguments") or "{}")
                        except Exception:
                            args = {}
                        if not isinstance(args, dict):
                            args = {}
                        if nm == "finish":
                            out = "done"
                            done = True
                        elif nm == "restore":
                            restores += 1
                            t = args.get("turn")
                            if nonneg_int(t) and t < turn and t in history:
                                out = history[t]
                            else:
                                out = "invalid turn: no earlier shell result"
                        elif nm == "shell" and isinstance(args.get("command"), str):
                            if shell_used >= 1:
                                out = "skipped: only one shell invocation per turn"
                            else:
                                shell_used += 1
                                res = await environment.exec(command=args["command"], timeout_sec=90)
                                stdout_s = res.stdout or ""
                                raw = (
                                    f"exit={res.return_code}\nSTDOUT:\n{stdout_s}"
                                    f"\nSTDERR:\n{res.stderr or ''}"
                                )
                                out = clip(raw)
                                history[turn] = out
                                eligible = res.return_code == 0 and len(raw) <= CLIP
                                if eligible:
                                    lines = raw.split("\n")
                                    lo = 2
                                    hi = 2 + stdout_s.count("\n") + 1
                                    if arm == "candidate" and prevs:
                                        out, r_, rm_ = dedup_blocks(lines, lo, hi, prevs)
                                        refs += r_
                                        removed += rm_
                                    prevs.append((turn, lines, lo, hi))
                        else:
                            out = "invalid tool call"
                        msgs.append({"role": "tool", "tool_call_id": tc.get("id"), "content": out})
                    total_refs += refs
                    total_removed += removed
                    self._log({
                        "arm": arm,
                        "turn": turn,
                        "event": "tools",
                        "refs": refs,
                        "removed_chars": removed,
                        "total_refs": total_refs,
                        "total_removed_chars": total_removed,
                        "restores": restores,
                    })
                    if done:
                        break
        finally:
            set_ctx()
