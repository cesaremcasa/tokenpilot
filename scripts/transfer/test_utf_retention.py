import base64
import os
import shutil
import subprocess
import tempfile
import unittest
from types import SimpleNamespace

from scripts.transfer.utf_retention import MAX_CAPTURE, parse_wrapped, wrap_command

HAVE_BASH = shutil.which("bash") is not None and shutil.which("base64") is not None


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def fake_result(stdout="", stderr="", return_code=0):
    return SimpleNamespace(stdout=stdout, stderr=stderr, return_code=return_code)


def fake_wrapper_output(rc, so: bytes, se: bytes, so_n=None, se_n=None):
    so_n = len(so) if so_n is None else so_n
    se_n = len(se) if se_n is None else se_n
    return "\n".join(
        [
            f"TPRC:{rc}",
            f"TPOS:{so_n}",
            f"TPES:{se_n}",
            f"TPO:{b64(so)}",
            f"TPE:{b64(se)}",
        ]
    ) + "\n"


@unittest.skipUnless(HAVE_BASH, "bash and base64 are required")
class WrapperExecutionTests(unittest.TestCase):
    def run_wrapper(self, command):
        """Execute wrap_command(command) locally via shell=True and wrap the
        real process result in a SimpleNamespace, as the environment would."""
        proc = subprocess.run(
            wrap_command(command), shell=True, capture_output=True, timeout=60
        )
        return fake_result(
            stdout=proc.stdout.decode("ascii", errors="replace"),
            stderr=proc.stderr.decode("utf-8", errors="replace"),
            return_code=proc.returncode,
        )

    def test_stdout_and_stderr_captured_separately(self):
        res = self.run_wrapper("printf 'out\\n'; printf 'err\\n' >&2")
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 0)
        self.assertEqual(so, "out\n")
        self.assertEqual(se, "err\n")
        self.assertFalse(truncated)
        self.assertTrue(ok)

    def test_exit_code_7_is_propagated(self):
        res = self.run_wrapper("echo hi; echo oops >&2; exit 7")
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 7)
        self.assertEqual(so, "hi\n")
        self.assertEqual(se, "oops\n")
        self.assertTrue(ok)

    def test_arbitrary_bytes_use_replacement_character(self):
        # Emits 0xff 0xfe then "abc" on stdout and 0xff on stderr.
        res = self.run_wrapper("printf '\\377\\376abc'; printf '\\377' >&2")
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 0)
        self.assertTrue(ok)
        self.assertEqual(so, "\ufffd\ufffdabc")
        self.assertEqual(se, "\ufffd")
        self.assertFalse(truncated)

    def test_output_over_max_capture_is_truncated(self):
        n = MAX_CAPTURE + 500
        res = self.run_wrapper(f"head -c {n} /dev/zero | tr '\\0' x")
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 0)
        self.assertTrue(ok)
        self.assertTrue(truncated)
        self.assertEqual(len(so), MAX_CAPTURE)
        self.assertEqual(so, "x" * MAX_CAPTURE)

    def test_output_exactly_max_capture_is_not_truncated(self):
        res = self.run_wrapper(f"head -c {MAX_CAPTURE} /dev/zero | tr '\\0' y")
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertTrue(ok)
        self.assertFalse(truncated)
        self.assertEqual(len(so), MAX_CAPTURE)

    def test_roundtrip_quotes_and_newlines(self):
        command = "printf '%s|' \"it's\" 'say \"hi\"'\nprintf 'line2\\n'\necho \"$((6*7))\"\n"
        expected = subprocess.run(
            ["bash", "-c", command], capture_output=True, timeout=60
        ).stdout.decode("utf-8")
        res = self.run_wrapper(command)
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 0)
        self.assertTrue(ok)
        self.assertEqual(so, expected)
        self.assertEqual(so, "it's|say \"hi\"|line2\n42\n")

    def test_shell_injection_payload_is_not_executed_by_wrapper(self):
        marker_dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, marker_dir, True)
        marker = os.path.join(marker_dir, "pwned")

        # The payload is data: it prints a literal string containing shell
        # metacharacters. Neither the outer shell nor the inner bash should
        # execute the embedded touch.
        payload = f"printf '%s\\n' \"'; touch {marker}; '\"; printf '%s' '$(touch {marker})'"
        wrapped = wrap_command(payload)
        self.assertNotIn(marker, wrapped)

        res = self.run_wrapper(payload)
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 0)
        self.assertTrue(ok)
        self.assertEqual(so, f"'; touch {marker}; '\n$(touch {marker})")
        self.assertFalse(os.path.exists(marker))

    def test_wrapper_output_is_ascii_only(self):
        proc = subprocess.run(
            wrap_command("printf '\\377\\000\\n'"), shell=True, capture_output=True, timeout=60
        )
        proc.stdout.decode("ascii")  # raises if any non-ASCII byte is present


class ParseWrappedTests(unittest.TestCase):
    def test_exit_7_from_fake_result(self):
        res = fake_result(
            stdout=fake_wrapper_output(7, b"abc", b""),
            stderr="",
            return_code=0,
        )
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual((rc, so, se, truncated, ok), (7, "abc", "", False, True))

    def test_stdout_and_stderr_from_fake_result(self):
        res = fake_result(
            stdout=fake_wrapper_output(0, b"hello\n", b"warn\n"),
            return_code=0,
        )
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertEqual(rc, 0)
        self.assertEqual(so, "hello\n")
        self.assertEqual(se, "warn\n")
        self.assertTrue(ok)

    def test_invalid_utf8_replaced_in_fake_result(self):
        res = fake_result(
            stdout=fake_wrapper_output(0, b"\xff\xfe", b"\xff"),
            return_code=0,
        )
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertTrue(ok)
        self.assertEqual(so, "\ufffd\ufffd")
        self.assertEqual(se, "\ufffd")

    def test_truncated_flag_when_total_exceeds_max_capture(self):
        res = fake_result(
            stdout=fake_wrapper_output(0, b"x" * MAX_CAPTURE, b"", so_n=MAX_CAPTURE + 1),
            return_code=0,
        )
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertTrue(ok)
        self.assertTrue(truncated)

    def test_missing_fields_is_wrapper_error(self):
        res = fake_result(stdout="TPRC:0\n", return_code=0)
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertFalse(ok)
        self.assertTrue(truncated)
        self.assertEqual(so, "")
        self.assertIn("wrapper error", se)
        self.assertEqual(rc, 1)

    def test_wrapper_error_preserves_nonzero_wrapper_rc(self):
        res = fake_result(stdout="", return_code=124)
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertFalse(ok)
        self.assertEqual(rc, 124)

    def test_bad_base64_is_wrapper_error(self):
        res = fake_result(
            stdout="TPRC:0\nTPOS:1\nTPES:0\nTPO:!!!notb64!!!\nTPE:\n",
            return_code=0,
        )
        rc, so, se, truncated, ok = parse_wrapped(res)
        self.assertFalse(ok)

    def test_none_stdout_does_not_raise(self):
        rc, so, se, truncated, ok = parse_wrapped(fake_result(stdout=None, return_code=2))
        self.assertFalse(ok)
        self.assertEqual(rc, 2)


if __name__ == "__main__":
    unittest.main()
