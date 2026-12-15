from __future__ import annotations

import sys
import types
import unittest

# Stub optional runtime dependencies so the module imports without network
# access or installed packages. The dedup logic itself uses neither.
try:
    import httpx  # noqa: F401
except ImportError:
    sys.modules["httpx"] = types.ModuleType("httpx")

try:
    from harbor.agents.base import BaseAgent  # noqa: F401
except ImportError:
    _harbor = types.ModuleType("harbor")
    _agents = types.ModuleType("harbor.agents")
    _base = types.ModuleType("harbor.agents.base")

    class BaseAgent:  # minimal stand-in
        pass

    _base.BaseAgent = BaseAgent
    _harbor.agents = _agents
    _agents.base = _base
    sys.modules["harbor"] = _harbor
    sys.modules["harbor.agents"] = _agents
    sys.modules["harbor.agents.base"] = _base

from scripts.transfer.line_agent import dedup_blocks


def _raw(stdout, stderr=""):
    return f"exit=0\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}"


def _current(stdout, stderr=""):
    """Return (lines, lo, hi) exactly as the agent loop computes them."""
    lines = _raw(stdout, stderr).split("\n")
    lo = 2
    hi = 2 + stdout.count("\n") + 1
    return lines, lo, hi


def _prev(turn, stdout, stderr=""):
    """Return a prevs entry (turn, lines, lo, hi)."""
    lines = _raw(stdout, stderr).split("\n")
    return (turn, lines, 2, 2 + stdout.count("\n") + 1)


LONG = [("alpha " * 9) + str(i) for i in range(3)]  # ~55 chars each
LONG_OUT = "\n".join(LONG)


class DedupBlocksTests(unittest.TestCase):

    def test_long_matching_three_line_block_is_replaced(self):
        lines, lo, hi = _current(LONG_OUT)
        prevs = [_prev(0, LONG_OUT)]
        text, refs, removed = dedup_blocks(lines, lo, hi, prevs)

        block = "\n".join(LONG)
        ref = "[lines 3-5 identical to turn 0 lines 3-5 of its output; omitted]"
        self.assertEqual(refs, 1)
        self.assertEqual(removed, len(block) - len(ref))
        self.assertEqual(text, "exit=0\nSTDOUT:\n" + ref + "\nSTDERR:\n")

    def test_different_output_preserves_unmatched_content(self):
        other = "\n".join(["beta " * 9 + str(i) for i in range(3)])
        lines, lo, hi = _current(other)
        prevs = [_prev(0, LONG_OUT)]
        text, refs, removed = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 0)
        self.assertEqual(removed, 0)
        self.assertEqual(text, "\n".join(lines))

    def test_partial_match_keeps_unmatched_lines_around_block(self):
        cur_out = "new-first\n" + LONG_OUT + "\nnew-last"
        lines, lo, hi = _current(cur_out)
        prevs = [_prev(0, LONG_OUT)]
        text, refs, _ = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 1)
        self.assertIn("new-first", text)
        self.assertIn("new-last", text)
        self.assertNotIn(LONG[1], text)

    def test_short_block_is_untouched(self):
        short = "a\nb\nc"
        lines, lo, hi = _current(short)
        prevs = [_prev(0, short)]
        text, refs, removed = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 0)
        self.assertEqual(removed, 0)
        self.assertEqual(text, "\n".join(lines))

    def test_blank_line_breaks_run_below_minimum(self):
        # Two matching long lines, then a blank, then one more matching line:
        # the blank stops each run, so no run reaches three lines.
        cur_out = LONG[0] + "\n" + LONG[1] + "\n\n" + LONG[2]
        lines, lo, hi = _current(cur_out)
        prevs = [_prev(0, cur_out)]
        text, refs, removed = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 0)
        self.assertEqual(removed, 0)
        self.assertEqual(text, "\n".join(lines))

    def test_correct_earlier_turn_reference(self):
        prev_out = "x\n" + LONG_OUT
        lines, lo, hi = _current(LONG_OUT)
        prevs = [_prev(4, prev_out)]
        text, refs, _ = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 1)
        self.assertIn(
            "[lines 3-5 identical to turn 4 lines 4-6 of its output; omitted]",
            text,
        )

    def test_multiple_previous_outputs_picks_matching_turn(self):
        unrelated = "\n".join(["gamma " * 9 + str(i) for i in range(3)])
        lines, lo, hi = _current(LONG_OUT)
        prevs = [_prev(1, unrelated), _prev(2, LONG_OUT)]
        text, refs, _ = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 1)
        self.assertIn("identical to turn 2 ", text)
        self.assertNotIn("turn 1 ", text)

    def test_no_matches_returns_input_unchanged(self):
        lines, lo, hi = _current(LONG_OUT)
        prevs = [_prev(0, "\n".join(["delta " * 9 + str(i) for i in range(3)]))]
        text, refs, removed = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual((refs, removed), (0, 0))
        self.assertEqual(text, "\n".join(lines))

    def test_empty_prevs_returns_input_unchanged(self):
        lines, lo, hi = _current(LONG_OUT)
        text, refs, removed = dedup_blocks(lines, lo, hi, [])

        self.assertEqual((refs, removed), (0, 0))
        self.assertEqual(text, "\n".join(lines))

    def test_stderr_is_never_removed(self):
        stderr_block = "\n".join(LONG)
        lines, lo, hi = _current("unique-stdout", stderr=stderr_block)
        prevs = [_prev(0, LONG_OUT, stderr=stderr_block)]
        text, refs, removed = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 0)
        self.assertEqual(removed, 0)
        self.assertIn(stderr_block, text)
        self.assertTrue(text.endswith("STDERR:\n" + stderr_block))

    def test_stderr_lines_outside_stdout_bounds_are_preserved(self):
        # Stdout matches a previous block; stderr repeats the same block.
        # Only the stdout range may be rewritten.
        stderr_block = "\n".join(LONG)
        lines, lo, hi = _current(LONG_OUT, stderr=stderr_block)
        prevs = [_prev(0, LONG_OUT, stderr=stderr_block)]
        text, refs, _ = dedup_blocks(lines, lo, hi, prevs)

        self.assertEqual(refs, 1)
        self.assertTrue(text.endswith("STDERR:\n" + stderr_block))
        self.assertEqual(text.count(LONG[0]), 1)  # only the stderr copy remains


if __name__ == "__main__":
    unittest.main()
