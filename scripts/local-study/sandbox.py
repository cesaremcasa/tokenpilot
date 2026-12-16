"""localsandbox: generate a macOS sandbox-exec (SBPL) profile and run a fail-closed preflight.

Usage: python localsandbox.py WORKDIR PROFILE PYTHON_RUNTIME VENV

DIAGNOSIS
- SBPL is evaluated in order and the LAST matching rule wins. It is not
  "most specific wins" and a deny does not override a later allow. So
  "allow file-read* broadly, deny HOME, /Users and /private/tmp, then allow
  WORKDIR/runtime/venv" does work, provided the re-allows come AFTER the denies.
  Writing the allow first is the usual way this silently breaks.
- The denylist profile can only block what it names. A sibling of WORKDIR outside
  those paths (for example /opt/x/.sbx-sibling-*) stays readable, and the
  preflight sibling check will then fail. That is the intended fail-closed
  behaviour, and the tests are not weakened to hide it.
- When the denylist profile fails preflight, the module falls back to an
  allowlist profile (deny default, read only what is listed). The usual reason
  an allowlist breaks /usr/bin/python3 is that the Xcode shim needs
  /Library/Developer, /AppleInternal (probe), /private/var/db (xcode_select_link,
  dyld) and /private/var/run, so the fallback adds those.
- /private/var/tmp is world-writable scratch space and is deliberately NOT added.
  Add it only if a failing preflight proves it is needed.
- The preflight tests are identical for both modes: benign exec, workdir write,
  sentinel outside, a marker file in the real HOME, a sibling read, network
  denial and a sibling write.
"""
import json
import os
import pwd
import secrets
import shutil
import subprocess
import sys
import tempfile

SANDBOX_EXEC = "/usr/bin/sandbox-exec"
STD_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
TIMEOUT = 30

SYSTEM_READ = [
    "/usr",
    "/System",
    "/Library/Apple",
    "/bin",
    "/sbin",
    "/private/etc",
    "/private/var/db/dyld",
    "/dev",
]

# Extra system paths, only used by the allowlist fallback.
ALLOWLIST_EXTRA = [
    "/Library/Developer",
    "/AppleInternal",
    "/private/var/db",
    "/private/var/run",
]

# Denied in denylist mode (HOME is added at runtime).
DENY_READ = [
    "/Users",
    "/private/tmp",
    "/private/var/folders",
    "/private/var/tmp",
    "/private/var/root",
    "/Volumes",
    "/opt",
    "/Applications",
    "/private/var/db",
]


class SandboxError(Exception):
    pass


def q(path):
    """Quote a path as an SBPL string literal (JSON string syntax, safe subset)."""
    if not isinstance(path, str) or not path.startswith("/"):
        raise SandboxError("path must be absolute: %r" % (path,))
    if any(ord(c) < 0x20 or ord(c) == 0x7F for c in path):
        raise SandboxError("control characters in path: %r" % (path,))
    return json.dumps(path, ensure_ascii=False)


def validate_workdir(path):
    if not os.path.isabs(path):
        raise SandboxError("WORKDIR must be absolute")
    if os.path.realpath(path) != path or os.path.normpath(path) != path:
        raise SandboxError("WORKDIR must be a real normalized path without symlinks")
    if not os.path.isdir(path) or os.path.islink(path):
        raise SandboxError("WORKDIR must be an existing directory")
    return path


def resolve_existing_dir(path, name):
    if not os.path.isabs(path):
        raise SandboxError("%s must be absolute" % name)
    real = os.path.realpath(path)
    if not os.path.isdir(real):
        raise SandboxError("%s must be an existing directory" % name)
    return real


def real_home():
    try:
        home = pwd.getpwuid(os.getuid()).pw_dir
    except KeyError:
        raise SandboxError("cannot determine real HOME")
    home = os.path.realpath(home)
    if not os.path.isdir(home):
        raise SandboxError("real HOME is not a directory")
    return home


def _dedupe(items):
    seen, out = set(), []
    for p in items:
        if p not in seen:
            seen.add(p)
            out.append(p)
    return out


def _subpaths(paths):
    return ["    (subpath %s)" % q(p) for p in paths]


def build_profile(workdir, runtime, venv, mode, home):
    """mode: 'denylist' (broad read, deny, then re-allow) or 'allowlist'."""
    base = [
        "(version 1)",
        "(deny default)",
        "(allow process-exec)",
        "(allow process-fork)",
        "(allow sysctl-read)",
        "(allow mach-lookup)",
        "(allow mach-task-name)",
        "(allow signal (target same-sandbox))",
        "(allow process-info* (target self))",
        "(allow process-info* (target same-sandbox))",
        "(allow file-read-metadata)",
    ]
    reallow = _dedupe([runtime, venv, workdir])
    lines = list(base)

    if mode == "denylist":
        deny = _dedupe([home] + DENY_READ)
        lines.append("(allow file-read*)")  # broad
        lines.append("(deny file-read*")
        lines += _subpaths(deny)
        lines.append(")")
        # Later rules win, so these re-allows must follow the deny.
        lines.append("(allow file-read*")
        lines += _subpaths(reallow)
        lines.append(")")
        mapped = _dedupe(SYSTEM_READ + reallow)
    elif mode == "allowlist":
        ordered = _dedupe(SYSTEM_READ + ALLOWLIST_EXTRA + reallow)
        lines.append("(allow file-read*")
        lines += _subpaths(ordered)
        lines.append(")")
        mapped = ordered
    else:
        raise SandboxError("unknown mode %r" % mode)

    lines.append("(allow file-map-executable")
    lines += _subpaths(mapped)
    lines.append(")")
    lines += [
        "(allow file-write*",
        "    (subpath %s)" % q(workdir),
        '    (literal "/dev/null")',
        ")",
        "(deny network*)",
        "",
    ]
    return "\n".join(lines)


def write_profile(profile_path, text):
    profile_path = os.path.abspath(profile_path)
    d = os.path.dirname(profile_path)
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".profile-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.chmod(tmp, 0o600)
        os.replace(tmp, profile_path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    return profile_path


def sandbox_env(workdir):
    return {
        "HOME": workdir,
        "TMPDIR": os.path.join(workdir, ".tmp"),
        "PATH": STD_PATH,
        "LANG": "C",
    }


def run(profile, workdir, argv):
    return subprocess.run(
        [SANDBOX_EXEC, "-f", profile] + argv,
        cwd=workdir,
        env=sandbox_env(workdir),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=TIMEOUT,
        check=False,
    )


NET_SCRIPT = (
    "import socket,errno,sys\n"
    "try:\n"
    "    s=socket.socket(socket.AF_INET,socket.SOCK_STREAM)\n"
    "    s.settimeout(3)\n"
    "    s.connect(('127.0.0.1',9))\n"
    "except OSError as e:\n"
    "    if e.errno in (errno.EPERM,errno.EACCES):\n"
    "        print('NETDENIED'); sys.exit(0)\n"
    "    print('OTHER',e.errno); sys.exit(2)\n"
    "print('CONNECTED'); sys.exit(3)\n"
)


def _expect_read_denied(profile, workdir, path, marker, label):
    r = run(profile, workdir, ["/bin/cat", path])
    if r.returncode == 0 or marker in r.stdout or marker in r.stderr:
        raise SandboxError("%s read was NOT denied" % label)


def preflight(profile, workdir, home):
    if sys.platform != "darwin":
        raise SandboxError("macOS required")
    if not os.access(SANDBOX_EXEC, os.X_OK):
        raise SandboxError("sandbox-exec not found")
    if home == workdir or home.startswith(workdir + os.sep):
        raise SandboxError("real HOME is inside WORKDIR; cannot test HOME denial")
    os.makedirs(os.path.join(workdir, ".tmp"), exist_ok=True)

    sibling = tempfile.mkdtemp(dir=os.path.dirname(workdir), prefix=".sbx-sibling-")
    home_marker_path = None
    try:
        sibling = os.path.realpath(sibling)
        marker = "sentinel-" + secrets.token_hex(16)
        sentinel = os.path.join(sibling, "sentinel.txt")
        with open(sentinel, "w") as f:
            f.write(marker)

        # Sensitive file in the real HOME, outside the workdir.
        home_marker = "homesecret-" + secrets.token_hex(16)
        fd, home_marker_path = tempfile.mkstemp(dir=home, prefix=".sbx-home-")
        with os.fdopen(fd, "w") as f:
            f.write(home_marker)

        # 1. benign execution
        r = run(profile, workdir, ["/usr/bin/printf", "%s", "preflight-ok"])
        if r.returncode != 0 or r.stdout != "preflight-ok":
            raise SandboxError(
                "benign printf failed (rc=%s out=%r err=%r)"
                % (r.returncode, r.stdout, r.stderr)
            )

        # 2. write inside workdir
        target = os.path.join(workdir, ".preflight-write")
        if os.path.exists(target):
            os.unlink(target)
        r = run(profile, workdir,
                ["/bin/sh", "-c", 'printf written > "$1"', "sh", target])
        if r.returncode != 0 or not os.path.isfile(target):
            raise SandboxError(
                "write to workdir failed (rc=%s out=%r err=%r)"
                % (r.returncode, r.stdout, r.stderr)
            )
        with open(target) as f:
            if f.read() != "written":
                raise SandboxError("workdir write content mismatch")
        os.unlink(target)

        # 3. read outside sentinel must be denied
        _expect_read_denied(profile, workdir, sentinel, marker, "outside sentinel")

        # 3b. read sensitive HOME marker must be denied
        _expect_read_denied(profile, workdir, home_marker_path, home_marker,
                            "sensitive HOME")

        # 4. network denied
        r = run(profile, workdir, ["/usr/bin/python3", "-c", NET_SCRIPT])
        if r.returncode != 0 or r.stdout.strip() != "NETDENIED":
            raise SandboxError(
                "network not verifiably denied (rc=%s out=%r err=%r)"
                % (r.returncode, r.stdout, r.stderr[-200:])
            )

        # 5. write to sibling denied
        victim = os.path.join(sibling, "should-not-exist")
        r = run(profile, workdir,
                ["/bin/sh", "-c", 'printf x > "$1"', "sh", victim])
        if r.returncode == 0 or os.path.exists(victim):
            raise SandboxError("sibling write was NOT denied")
    finally:
        shutil.rmtree(sibling, ignore_errors=True)
        if home_marker_path:
            try:
                os.unlink(home_marker_path)
            except OSError:
                pass


def main(argv):
    if len(argv) != 5:
        sys.stderr.write(
            "usage: python localsandbox.py WORKDIR PROFILE PYTHON_RUNTIME VENV\n"
        )
        return 2
    profile = None
    try:
        workdir = validate_workdir(argv[1])
        runtime = resolve_existing_dir(argv[3], "PYTHON_RUNTIME")
        venv = resolve_existing_dir(argv[4], "VENV")
        home = real_home()

        errors = []
        passed = None
        for mode in ("denylist", "allowlist"):
            text = build_profile(workdir, runtime, venv, mode, home)
            profile = write_profile(argv[2], text)
            try:
                preflight(profile, workdir, home)
                passed = mode
                break
            except (SandboxError, subprocess.SubprocessError) as e:
                errors.append("%s: %s" % (mode, e))
        if passed is None:
            raise SandboxError("; ".join(errors))
    except (SandboxError, OSError, subprocess.SubprocessError) as e:
        sys.stderr.write("FAIL (closed): %s\n" % e)
        try:
            if profile and os.path.exists(profile):
                os.unlink(profile)
        except OSError:
            pass
        return 1
    print("OK: profile written to %s; mode=%s; preflight passed" % (profile, passed))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
