import copy
import unittest

from scripts.transfer.retention_agent import compact_messages, compact_ref


def tool_msg(tcid, content):
    return {"role": "tool", "tool_call_id": tcid, "content": content}


def assistant_msg(tcid):
    return {
        "role": "assistant",
        "content": "",
        "tool_calls": [
            {"id": tcid, "type": "function",
             "function": {"name": "shell", "arguments": "{\"command\": \"ls\"}"}}
        ],
    }


LONG = "x" * 400
SHORT = "short output"


class TestCompactMessages(unittest.TestCase):

    def test_eligible_long_result_compacted_when_age_at_least_two(self):
        msgs = [tool_msg("c1", LONG)]
        eligible = {"c1": {"turn": 0, "content": LONG}}
        # age = current_turn - turn - 1 = 5 - 0 - 1 = 4 >= 2
        new, n, removed = compact_messages(msgs, eligible, 5)
        self.assertEqual(new[0]["content"], compact_ref(0))
        self.assertEqual(n, 1)
        self.assertEqual(removed, len(LONG) - len(compact_ref(0)))

    def test_exact_threshold_age_two_compacts(self):
        msgs = [tool_msg("c1", LONG)]
        eligible = {"c1": {"turn": 4, "content": LONG}}
        # age = 7 - 4 - 1 = 2
        new, n, _ = compact_messages(msgs, eligible, 7)
        self.assertEqual(n, 1)
        self.assertEqual(new[0]["content"], compact_ref(4))

    def test_no_change_before_threshold(self):
        msgs = [tool_msg("c1", LONG)]
        eligible = {"c1": {"turn": 3, "content": LONG}}
        # age = 5 - 3 - 1 = 1, below threshold
        new, n, removed = compact_messages(msgs, eligible, 5)
        self.assertEqual(new[0]["content"], LONG)
        self.assertEqual(n, 0)
        self.assertEqual(removed, 0)

    def test_preserves_ids_and_roles(self):
        msgs = [assistant_msg("c1"), tool_msg("c1", LONG)]
        eligible = {"c1": {"turn": 0, "content": LONG}}
        new, _, _ = compact_messages(msgs, eligible, 10)
        self.assertEqual(len(new), 2)
        self.assertEqual(new[0], msgs[0])
        self.assertEqual(new[1]["role"], "tool")
        self.assertEqual(new[1]["tool_call_id"], "c1")
        self.assertEqual(set(new[1].keys()), set(msgs[1].keys()))

    def test_inputs_not_mutated(self):
        msgs = [assistant_msg("c1"), tool_msg("c1", LONG)]
        eligible = {"c1": {"turn": 0, "content": LONG}}
        msgs_before = copy.deepcopy(msgs)
        eligible_before = copy.deepcopy(eligible)
        compact_messages(msgs, eligible, 10)
        self.assertEqual(msgs, msgs_before)
        self.assertEqual(eligible, eligible_before)

    def test_ineligible_not_in_map_untouched(self):
        # Errors and clipped results are never registered as eligible by the agent.
        clipped = "a" * 2000 + "\n...[clipped]...\n" + "b" * 2000
        msgs = [tool_msg("err", LONG), tool_msg("clip", clipped)]
        eligible = {}
        new, n, removed = compact_messages(msgs, eligible, 20)
        self.assertEqual(new[0]["content"], LONG)
        self.assertEqual(new[1]["content"], clipped)
        self.assertEqual(n, 0)
        self.assertEqual(removed, 0)

    def test_short_result_untouched_even_if_old(self):
        msgs = [tool_msg("s1", SHORT)]
        eligible = {"s1": {"turn": 0, "content": SHORT}}
        new, n, removed = compact_messages(msgs, eligible, 50)
        self.assertEqual(new[0]["content"], SHORT)
        self.assertEqual(n, 0)
        self.assertEqual(removed, 0)

    def test_restore_messages_untouched_unless_eligible(self):
        restored_text = LONG
        msgs = [
            tool_msg("orig", LONG),
            tool_msg("restore1", restored_text),
        ]
        # Only the original observation is eligible; the restore result is not.
        eligible = {"orig": {"turn": 0, "content": LONG}}
        new, n, _ = compact_messages(msgs, eligible, 10)
        self.assertEqual(new[0]["content"], compact_ref(0))
        self.assertEqual(new[1]["content"], restored_text)
        self.assertEqual(n, 1)

    def test_restore_message_eligible_is_compacted(self):
        msgs = [tool_msg("restore1", LONG)]
        eligible = {"restore1": {"turn": 1, "content": LONG}}
        new, n, _ = compact_messages(msgs, eligible, 4)
        self.assertEqual(n, 1)
        self.assertEqual(new[0]["content"], compact_ref(1))

    def test_two_messages_one_eligible(self):
        other = "y" * 350
        msgs = [tool_msg("old", LONG), tool_msg("new", other)]
        eligible = {
            "old": {"turn": 0, "content": LONG},
            "new": {"turn": 9, "content": other},
        }
        new, n, removed = compact_messages(msgs, eligible, 10)
        self.assertEqual(new[0]["content"], compact_ref(0))
        self.assertEqual(new[1]["content"], other)
        self.assertEqual(n, 1)
        self.assertEqual(removed, len(LONG) - len(compact_ref(0)))

    def test_repeat_compaction_is_idempotent(self):
        msgs = [tool_msg("c1", LONG)]
        eligible = {"c1": {"turn": 0, "content": LONG}}
        first, n1, r1 = compact_messages(msgs, eligible, 10)
        second, n2, r2 = compact_messages(first, eligible, 11)
        self.assertEqual(n1, 1)
        self.assertEqual(n2, 0)
        self.assertEqual(r2, 0)
        self.assertEqual(second, first)
        self.assertEqual(second[0]["content"], compact_ref(0))

    def test_exact_text_retained_for_non_compacted_messages(self):
        odd = "line1\n  indented\t\"quoted\"\n\u00e9\u4e2d " * 3
        msgs = [
            {"role": "system", "content": "sys prompt"},
            {"role": "user", "content": "do it"},
            tool_msg("young", odd),
            tool_msg("short", SHORT),
        ]
        eligible = {
            "young": {"turn": 9, "content": odd},
            "short": {"turn": 0, "content": SHORT},
        }
        new, n, _ = compact_messages(msgs, eligible, 10)
        self.assertEqual(new[0]["content"], "sys prompt")
        self.assertEqual(new[1]["content"], "do it")
        self.assertEqual(new[2]["content"], odd)
        self.assertEqual(new[3]["content"], SHORT)
        self.assertEqual(n, 0)


if __name__ == "__main__":
    unittest.main()
