import unittest

BASELINE = ("baseline", "")

SONNET_MODEL = "anthropic/claude-sonnet-5.5"
HAIKU_MODEL = "anthropic/claude-haiku-5.5"

SONNET_GUIDANCE = (
    "Be concise. Batch independent reads together. Bound command output. "
    "Group related edits, then verify all required behavior before finishing."
)
HAIKU_GUIDANCE = (
    "Stay brief. Combine independent reads, limit output size, "
    "and run every required check; never skip verification."
)

SONNET_TURN_SOFT = 2
SONNET_CHARS = 3000
SONNET_TURN_HARD = 4
HAIKU_TURN = 2
HAIKU_CHARS = 2500


def _total_chars(observations):
    """Return total chars of observations, or None if malformed."""
    if not isinstance(observations, (list, tuple)):
        return None
    total = 0
    for o in observations:
        if not isinstance(o, str):
            return None
        total += len(o)
    return total


def decide(model, turn, observations):
    """Return (strategy, additional system guidance). Offline, pure.

    Never removes context or tools; only suggests extra guidance text.
    """
    try:
        if not isinstance(model, str):
            return BASELINE
        if isinstance(turn, bool) or not isinstance(turn, int):
            return BASELINE
        if turn < 0:
            return BASELINE
        total = _total_chars(observations)
        if total is None:
            return BASELINE
        if turn == 0:
            return BASELINE
        if model == SONNET_MODEL:
            if turn >= SONNET_TURN_HARD or (
                turn >= SONNET_TURN_SOFT and total >= SONNET_CHARS
            ):
                return ("sonnet-focus", SONNET_GUIDANCE)
            return BASELINE
        if model == HAIKU_MODEL:
            if turn >= HAIKU_TURN or total >= HAIKU_CHARS:
                return ("haiku-focus", HAIKU_GUIDANCE)
            return BASELINE
        return BASELINE
    except Exception:
        return BASELINE


class TestDecide(unittest.TestCase):
    def test_guidance_lengths(self):
        self.assertLessEqual(len(SONNET_GUIDANCE.split()), 40)
        self.assertLessEqual(len(HAIKU_GUIDANCE.split()), 32)
        self.assertNotEqual(SONNET_GUIDANCE, HAIKU_GUIDANCE)

    def test_turn_zero_baseline(self):
        big = ["x" * 10000]
        self.assertEqual(decide(SONNET_MODEL, 0, big), BASELINE)
        self.assertEqual(decide(HAIKU_MODEL, 0, big), BASELINE)

    def test_sonnet_thresholds(self):
        self.assertEqual(decide(SONNET_MODEL, 1, ["x" * 9999]), BASELINE)
        self.assertEqual(decide(SONNET_MODEL, 2, ["x" * 2999]), BASELINE)
        self.assertEqual(decide(SONNET_MODEL, 2, ["x" * 3000])[0], "sonnet-focus")
        self.assertEqual(decide(SONNET_MODEL, 3, ["x" * 1500, "y" * 1500])[0], "sonnet-focus")
        self.assertEqual(decide(SONNET_MODEL, 3, [])[0], "baseline")
        self.assertEqual(decide(SONNET_MODEL, 4, [])[0], "sonnet-focus")
        self.assertEqual(decide(SONNET_MODEL, 4, [])[1], SONNET_GUIDANCE)

    def test_haiku_thresholds(self):
        self.assertEqual(decide(HAIKU_MODEL, 1, ["x" * 2499]), BASELINE)
        self.assertEqual(decide(HAIKU_MODEL, 1, ["x" * 2500])[0], "haiku-focus")
        self.assertEqual(decide(HAIKU_MODEL, 2, [])[0], "haiku-focus")
        self.assertEqual(decide(HAIKU_MODEL, 2, [])[1], HAIKU_GUIDANCE)

    def test_haiku_never_skips_checks(self):
        self.assertIn("never skip", HAIKU_GUIDANCE)

    def test_unknown_model(self):
        self.assertEqual(decide("other/model", 9, ["x" * 9999]), BASELINE)
        self.assertEqual(decide(None, 9, []), BASELINE)
        self.assertEqual(decide("", 9, []), BASELINE)

    def test_malformed(self):
        for t in (None, "3", 2.5, True, -1):
            self.assertEqual(decide(SONNET_MODEL, t, []), BASELINE)
        for o in (None, "abc", [1], ["a", None], {"a": "b"}):
            self.assertEqual(decide(HAIKU_MODEL, 5, o), BASELINE)

    def test_no_mutation_and_no_interpolation(self):
        obs = ["secret" * 1000]
        copy = list(obs)
        _, g = decide(HAIKU_MODEL, 3, obs)
        self.assertEqual(obs, copy)
        self.assertNotIn("secret", g)
        m = SONNET_MODEL
        self.assertNotIn(m, decide(m, 5, [])[1])

    def test_tuple_observations(self):
        self.assertEqual(decide(HAIKU_MODEL, 1, ("x" * 2500,))[0], "haiku-focus")


if __name__ == "__main__":
    unittest.main()
