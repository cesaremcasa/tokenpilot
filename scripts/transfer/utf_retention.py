from __future__ import annotations

import base64
import binascii
import json
import math
import os
import secrets
import shlex
import time
from pathlib import Path

import httpx
from harbor.agents.base import BaseAgent

URL = "https://openrouter.ai/api/v1/chat/completions"
MAX_TURNS = 12
MAX_COST = 0.38
CLIP = 5000
MIN_COMPACT = 300
LATER_TURNS = 2

# Shell output capture bound (bytes per stream, applied inside the sandbox).
# If stdout or stderr exceeds this, the captured output is truncated (head only),
# a marker is appended to the observation, and the observation is NOT eligible
# for compaction (eligible=False), so restore/compaction never relies on partial data.
MAX_CAPTURE = 20000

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


def wrap_command(command):
    """Build a sandbox command that runs `command` safely.

    The original command is base64-encoded locally (alphabet A-Za-z0-9+/=), so it is
    never interpolated into shell syntax. It is decoded inside the sandbox into a
    randomly named temp file and executed with bash; stdout and stderr go to random
    temp files. The wrapper prints only ASCII lines:
      TPRC:<exit code>
      TPOS:<stdout bytes total>   TPES:<stderr bytes total>
      TPO:<base64 of first MAX_CAPTURE bytes of stdout>
      TPE:<base64 of first MAX_CAPTURE bytes of stderr>
    Temp files are removed on exit (trap). Stdout/stderr bytes never reach the
    Modal stream raw, which avoids UnicodeDecodeError."""
    b64 = base64.b64encode(command.encode("utf-8", "replace")).decode("ascii")
    tag = secrets.token_hex(12)
    base = f"/tmp/.tp_{tag}"
    script = (
        f"c={base}.cmd; o={base}.out; e={base}.err; "
        'trap \'rm -f "$c" "$o" "$e"\' EXIT; '
        f"printf %s {b64} | base64 -d > \"$c\"; "
        'bash "$c" >"$o" 2>"$e"; rc=$?; '
        'echo "TPRC:$rc"; '
        'echo "TPOS:$(wc -c < "$o" | tr -d \' \')"; '
        'echo "TPES:$(wc -c < "$e" | tr -d \' \')"; '
        f'echo "TPO:$(head -c {MAX_CAPTURE} "$o" | base64 | tr -d \'\\n\')"; '
        f'echo "TPE:$(head -c {MAX_CAPTURE} "$e" | base64 | tr -d \'\\n\')"; '
        "exit 0"
    )
    return "bash -c " + shlex.quote(script)


def parse_wrapped(res):
    """Returns (rc, stdout, stderr, truncated, ok). Never raises on content."""
    wrapper_rc = getattr(res, "return_code", None)
    fields = {}
    for line in (res.stdout or "").splitlines():
        k, sep, v = line.partition(":")
        if sep and k in ("TPRC", "TPOS", "TPES", "TPO", "TPE"):
            fields[k] = v.strip()
    try:
        rc = int(fields["TPRC"])
        so_n = int(fields["TPOS"])
        se_n = int(fields["TPES"])
        so = base64.b64decode(fields.get("TPO", ""), validate=True)
        se = base64.b64decode(fields.get("TPE", ""), validate=True)
    except (KeyError, ValueError, binascii.Error):
        msg = "[wrapper error: no valid result (timeout or sandbox failure)]"
        return (wrapper_rc if isinstance(wrapper_rc, int) and wrapper_rc != 0 else 1), "", msg, True, False
    truncated = so_n > MAX_CAPTURE or se_n > MAX_CAPTURE
    return (
        rc,
        so.decode("utf-8", errors="replace"),
        se.decode("utf-8", errors="replace"),
        truncated,
        True,
    )


def compact_ref(turn):
    return (
        f"[compacted: original shell result from turn {turn} removed from prompt; "
        f'call restore with {{"turn": {turn}}} to retrieve it]'
    )


def compact_messages(msgs, eligible, current_turn):
    """Pure. eligible: tool_call_id -> {"turn": int, "content": original str}.
    Only successful, unclipped shell observations with >= MIN_COMPACT chars that
    are at least LATER_TURNS tool turns old are replaced by a reference.
    Returns (new_msgs, n_compacted_now, chars_removed_now). Inputs not mutated."""
    out = []
    n = 0
    removed = 0
    for m in msgs:
        if m.get("role") == "tool":
            info = eligible.get(m.get("tool_call_id"))
            if (
                info
                and isinstance(m.get("content"), str)
                and m["content"] == info["content"]  # not already compacted
                and len(info["content"]) >= MIN_COMPACT
                and current_turn - info["turn"] - 1 >= LATER_TURNS
            ):
                ref = compact_ref(info["turn"])
                if len(ref) < len(m["content"]):
                    nm = dict(m)
                    nm["content"] = ref
                    removed += len(m["content"]) - len(ref)
                    n += 1
                    out.append(nm)
                    continue
        out.append(m)
    return out, n, removed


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
        eligible_obs = {}  # tool_call_id -> {"turn", "content"}
        total_compacted = 0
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
                    if arm == "candidate":
                        msgs, n_now, rm_now = compact_messages(msgs, eligible_obs, turn)
                        total_compacted += n_now
                        total_removed += rm_now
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
                        "compacted_observations": total_compacted,
                        "chars_removed": total_removed,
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
                        tcid = tc.get("id")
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
                                res = await environment.exec(
                                    command=wrap_command(args["command"]), timeout_sec=90
                                )
                                rc, so, se, truncated, parsed = parse_wrapped(res)
                                raw = f"exit={rc}\nSTDOUT:\n{so}\nSTDERR:\n{se}"
                                if truncated and parsed:
                                    raw += (
                                        f"\n[output truncated: capture limited to "
                                        f"{MAX_CAPTURE} bytes per stream]"
                                    )
                                out = clip(raw)
                                history[turn] = out
                                if (
                                    rc == 0
                                    and parsed
                                    and not truncated
                                    and len(raw) <= CLIP
                                    and len(raw) >= MIN_COMPACT
                                    and tcid is not None
                                ):
                                    eligible_obs[tcid] = {"turn": turn, "content": out}
                        else:
                            out = "invalid tool call"
                        msgs.append({"role": "tool", "tool_call_id": tcid, "content": out})
                    self._log({"arm": arm, "turn": turn, "event": "tools", "restores": restores})
                    if done:
                        break
        finally:
            set_ctx()
