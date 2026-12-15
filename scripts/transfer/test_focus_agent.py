import unittest

import scripts.transfer.focus_agent as fa


class TestMakeSystemPrompt(unittest.TestCase):
    def test_baseline_equals_base_prompt_exactly(self):
        self.assertEqual(fa.make_system_prompt("baseline"), fa.BASE_PROMPT)

    def test_candidate_equals_base_prompt_space_guidance(self):
        self.assertEqual(
            fa.make_system_prompt("candidate"),
            fa.BASE_PROMPT + " " + fa.GUIDANCE,
        )

    def test_candidate_guidance_preserves_task_constraints(self):
        self.assertIn("Preserve all task constraints", fa.GUIDANCE)
        self.assertIn("implementation details", fa.GUIDANCE)

    def test_candidate_guidance_preserves_verification(self):
        self.assertIn("Run the required tests", fa.GUIDANCE)
        self.assertIn("Never skip verification", fa.GUIDANCE)

    def test_candidate_prompt_keeps_base_constraints(self):
        prompt = fa.make_system_prompt("candidate")
        self.assertTrue(prompt.startswith(fa.BASE_PROMPT))
        self.assertIn("/tests", prompt)
        self.assertIn("/solution", prompt)

    def test_invalid_arm_raises(self):
        for bad in ("", "Baseline", "control", None):
            with self.subTest(arm=bad):
                with self.assertRaises(ValueError):
                    fa.make_system_prompt(bad)


class TestTools(unittest.TestCase):
    def test_tool_names_are_unique(self):
        names = [t["function"]["name"] for t in fa.TOOLS]
        self.assertEqual(len(names), len(set(names)))

    def test_tool_names_are_expected(self):
        names = [t["function"]["name"] for t in fa.TOOLS]
        self.assertEqual(names, ["shell", "finish", "restore"])

    def test_tools_are_function_typed(self):
        for t in fa.TOOLS:
            with self.subTest(tool=t["function"]["name"]):
                self.assertEqual(t["type"], "function")

    def test_tools_identical_across_arms(self):
        before = repr(fa.TOOLS)
        fa.make_system_prompt("baseline")
        fa.make_system_prompt("candidate")
        self.assertEqual(repr(fa.TOOLS), before)


class TestNoCompaction(unittest.TestCase):
    def test_no_compaction_function(self):
        for name in dir(fa):
            if name.startswith("__"):
                continue
            with self.subTest(name=name):
                self.assertNotIn("compact", name.lower())
        self.assertFalse(callable(getattr(fa, "compact", None)))
        self.assertFalse(callable(getattr(fa, "compaction", None)))


if __name__ == "__main__":
    unittest.main()
