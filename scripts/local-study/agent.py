import hashlib, json, math, os, signal, subprocess, sys, time
import httpx

MODEL = "anthropic/claude-haiku-5.5"
URL = "https://openrouter.ai/api/v1/chat/completions"
CAP, RESERVE, TURNS = 0.38, 0.03, 12
GUIDE = ("First identify relevant files with focused searches. Read relevant functions and "
         "surrounding lines, expand when needed, avoid repeated reads. Preserve all requirements. "
         "Run tests and inspect failures.")
SYSTEM = ("You are a coding agent working in a local repository. Complete the coding task using the tools: "
          "shell(command) runs a bash command in the repo sandbox; finish() ends the task. "
          "There is no network access. Never tamper with, modify, or bypass the verifier or tests' "
          "grading logic. Call finish when done.")
TOOLS = [
    {"type": "function", "function": {
        "name": "shell", "description": "Run a bash command in the repo.",
        "parameters": {"type": "object", "properties": {"command": {"type": "string"}},
                       "required": ["command"]}}},
    {"type": "function", "function": {
        "name": "finish", "description": "Finish the task.",
        "parameters": {"type": "object", "properties": {}}}},
]


def h(s):
    return hashlib.sha256(s.encode("utf-8", "replace")).hexdigest()


class Log:
    def __init__(self, path, meta):
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        self.f = os.fdopen(fd, "w")
        self.doc = dict(meta, events=[], status="running")
        self.save()

    def save(self):
        self.f.seek(0)
        self.f.truncate()
        json.dump(self.doc, self.f)
        self.f.flush()
        os.fsync(self.f.fileno())

    def ev(self, **k):
        k["ts"] = time.time()
        self.doc["events"].append(k)
        self.save()

    def end(self, status):
        self.doc["status"] = status
        self.save()


def num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def valid_usage(r):
    u = r.get("usage")
    if not isinstance(u, dict):
        return None
    i, o, t, c = (u.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"))
    for v in (i, o, t):
        if not isinstance(v, int) or isinstance(v, bool) or v < 0:
            return None
    if t != i + o or not num(c) or c < 0:
        return None
    m, p = r.get("model"), r.get("provider")
    if not isinstance(m, str) or m != MODEL:
        return None
    if not isinstance(p, str) or p.lower() != "anthropic":
        return None
    d = u.get("prompt_tokens_details")
    cr = d.get("cached_tokens") if isinstance(d, dict) else None
    if not isinstance(cr, int) or isinstance(cr, bool) or cr < 0 or cr > i:
        cr = None
    return {"input": i, "output": o, "total": t, "cost": float(c), "model": m, "provider": p,
            "cache_read": cr}


def run(repo, profile, cmd, venv_bin):
    env = {"PATH": venv_bin + ":/usr/bin:/bin:/usr/sbin:/sbin", "HOME": repo,
           "TMPDIR": os.path.join(repo, ".tmp"), "LANG": "C",
           "PYTHONPATH": os.path.join(repo, "src"),
           "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1"}
    t0 = time.time()
    p = subprocess.Popen(["/usr/bin/sandbox-exec", "-f", profile, "/bin/bash", "-c", cmd],
                         cwd=repo, env=env, start_new_session=True,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    timed = False
    try:
        out, err = p.communicate(timeout=60)
    except subprocess.TimeoutExpired:
        timed = True
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        out, err = p.communicate()
    else:
        try:
            os.killpg(p.pid, signal.SIGKILL)  # reap stragglers
        except OSError:
            pass
    text = (out.decode("utf-8", "replace") + err.decode("utf-8", "replace"))[:5000]
    return text, p.returncode, timed, time.time() - t0


def main():
    if len(sys.argv) != 5 or sys.argv[4] not in ("candidate", "baseline"):
        sys.exit("usage: agent.py repo task_file output arm(candidate|baseline)")
    repo = os.path.realpath(sys.argv[1])
    task_file, output, arm = sys.argv[2], os.path.abspath(sys.argv[3]), sys.argv[4]
    key = os.environ.get("OPENROUTER_API_KEY")
    profile = os.environ.get("TP_SANDBOX_PROFILE")
    venv_bin = os.environ.get("TP_VENV_BIN")
    if not key or not profile:
        sys.exit("missing env")
    if not venv_bin or not os.path.isabs(venv_bin):
        sys.exit("TP_VENV_BIN must be a nonempty absolute path")
    profile = os.path.realpath(profile)
    if not os.path.isdir(repo) or not os.path.isfile(profile) or not os.path.exists("/usr/bin/sandbox-exec"):
        sys.exit("bad repo/profile/sandbox")
    if os.path.realpath(os.path.dirname(output)) .startswith(repo + os.sep) or os.path.dirname(output) == repo:
        sys.exit("output must be outside repo")
    if os.path.realpath(profile).startswith(repo + os.sep):
        sys.exit("profile must be outside repo")
    with open(task_file, encoding="utf-8", errors="replace") as f:
        task = f.read()
    prompt = task + ("\n\n" + GUIDE if arm == "candidate" else "")
    os.makedirs(os.path.join(repo, ".tmp"), exist_ok=True)
    log = Log(output, {"arm": arm, "model": MODEL, "provider_only": "anthropic",
                       "prompt_hash": h(SYSTEM + "\n" + prompt), "turns_max": TURNS,
                       "cost_total": 0.0, "tokens_total": 0, "shell_count": 0})
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
    spent, shells = 0.0, 0
    status = "max_turns"
    client = httpx.Client(timeout=180)
    hdr = {"Authorization": "Bearer " + key, "Content-Type": "application/json"}
    for turn in range(TURNS):
        if spent + RESERVE > CAP:
            status = "budget_cap"
            break
        body = {"model": MODEL, "messages": msgs, "tools": TOOLS,
                "provider": {"only": ["anthropic"], "allow_fallbacks": False},
                "usage": {"include": True}, "reasoning": {"effort": "low"},
                "max_tokens": 3000}
        t0 = time.time()
        try:
            resp = client.post(URL, headers=hdr, json=body)
            code = resp.status_code
            r = resp.json() if code == 200 else None
        except Exception as e:
            log.ev(type="api", turn=turn, ok=False, error=type(e).__name__, secs=time.time() - t0)
            status = "api_error"
            break
        secs = time.time() - t0
        if not isinstance(r, dict):
            log.ev(type="api", turn=turn, ok=False, http=code, secs=secs)
            status = "api_error"
            break
        u = valid_usage(r)
        if u is None:
            log.ev(type="api", turn=turn, ok=False, http=code, secs=secs, error="invalid_usage_or_model")
            status = "invalid_usage"
            break
        spent += u["cost"]
        log.doc["cost_total"] = spent
        log.doc["tokens_total"] += u["total"]
        try:
            m = r["choices"][0]["message"]
            calls = m.get("tool_calls") or []
        except Exception:
            log.ev(type="api", turn=turn, ok=False, http=code, secs=secs, usage=u, error="bad_shape")
            status = "api_error"
            break
        log.ev(type="api", turn=turn, ok=True, http=code, secs=secs, usage=u,
               tool_calls=len(calls), model=u["model"], provider=u["provider"])
        am = {"role": "assistant", "content": m.get("content") or ""}
        if calls:
            am["tool_calls"] = calls
        if m.get("reasoning_details") is not None:
            am["reasoning_details"] = m["reasoning_details"]
        if m.get("reasoning"):
            am["reasoning"] = m["reasoning"]
        msgs.append(am)
        if not calls:
            status = "no_tool_call"
            break
        done = False
        for c in calls:
            res = "error: invalid call"
            try:
                name = c["function"]["name"]
                args = json.loads(c["function"].get("arguments") or "{}")
                if name == "finish":
                    res, done = "ok", True
                elif name == "shell" and isinstance(args.get("command"), str):
                    cmd = args["command"]
                    try:
                        res, rc, timed, d = run(repo, profile, cmd, venv_bin)
                        shells += 1
                        log.doc["shell_count"] = shells
                        log.ev(type="shell", turn=turn, cmd_hash=h(cmd), out_hash=h(res),
                               out_chars=len(res), returncode=rc, timeout=timed, secs=d)
                    except Exception as e:
                        res = "error: execution failed"
                        log.ev(type="shell", turn=turn, cmd_hash=h(cmd), ok=False, error=type(e).__name__)
            except Exception:
                log.ev(type="tool", turn=turn, ok=False, error="bad_tool_call")
            msgs.append({"role": "tool", "tool_call_id": c.get("id", ""), "content": res})
        if done:
            status = "finished"
            break
    log.ev(type="end", status=status, turns=turn + 1 if TURNS else 0)
    log.end(status)


if __name__ == "__main__":
    main()
