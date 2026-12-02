"""Deterministic transition checks with a stub SDK and model."""
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace

sdk = ModuleType("genlayer")
sdk.Address = str
sdk.u256 = int
sdk.TreeMap = dict
sdk.allow_storage = lambda value: value
sdk.gl = SimpleNamespace(
    Contract=object, UserError=ValueError,
    public=SimpleNamespace(write=lambda method: method, view=lambda method: method),
    message=SimpleNamespace(sender_address="operator"),
    nondet=SimpleNamespace(),
    eq_principle=SimpleNamespace(strict_eq=lambda run: run()),
)
spec = importlib.util.spec_from_file_location(
    "switchyard_contract", Path(__file__).resolve().parents[1] / "contracts/switchyard.py"
)
contract = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = contract
original_sdk = sys.modules.get("genlayer")
sys.modules["genlayer"] = sdk
try:
    spec.loader.exec_module(contract)
finally:
    if original_sdk is None:
        del sys.modules["genlayer"]
    else:
        sys.modules["genlayer"] = original_sdk


class Tests(unittest.TestCase):
    cases = json.dumps([["Everyone lost access", "INCIDENT"], ["Need an invoice copy", "SUPPORT"]])
    playbook = "Handle outages and ordinary invoice support."

    def setUp(self):
        self.desk = contract.Switchyard()
        self.desk.active, self.desk.trials, self.desk.tickets = {}, {}, {}
        self.user("operator")
        sdk.gl.eq_principle.strict_eq = lambda run: run()

    def user(self, address):
        sdk.gl.message.sender_address = address

    def submit_trial(self):
        self.desk.open_trial("builder", self.cases)
        trial_id = self.desk.count
        self.user("builder")
        self.desk.submit(trial_id, self.playbook)
        self.user("operator")
        return trial_id

    def benchmark(self, trial):
        answers = iter(["INCIDENT", "SUPPORT"])
        sdk.gl.nondet.exec_prompt = lambda _: next(answers)
        self.desk.evaluate(trial)

    def test_shadow_gate_keeps_dispatch_on_old_revision_until_pass(self):
        self.benchmark(self.submit_trial())
        shadow = json.dumps(["Payment requests fail everywhere", "Please update my billing address"])
        for expected, results in [
            ("SHADOW_BLOCKED", ["INCIDENT", "SUPPORT", "SUPPORT", "SUPPORT"]),
            ("SHADOW_INSUFFICIENT", ["SUPPORT", "SUPPORT", "SUPPORT", "SUPPORT"]),
            ("PROMOTED", ["INCIDENT", "INCIDENT", "SUPPORT", "REVIEW"]),
        ]:
            trial = self.submit_trial()
            self.benchmark(trial)
            self.assertEqual(self.desk.active_revision("operator"), 1)
            self.assertEqual(self.desk.get_trial(trial)["status"], "SHADOW_REQUIRED")
            self.user("builder")
            with self.assertRaisesRegex(ValueError, "Only the desk owner"):
                self.desk.freeze_shadow(trial, shadow)
            self.user("operator")
            with self.assertRaisesRegex(ValueError, "distinct"):
                self.desk.freeze_shadow(trial, json.dumps(["Everyone lost access", "Please update my billing address"]))
            self.desk.freeze_shadow(trial, shadow)
            with self.assertRaises(ValueError):
                self.desk.freeze_shadow(trial, shadow)
            answers = iter(results)
            sdk.gl.nondet.exec_prompt = lambda _: next(answers)
            self.desk.evaluate_shadow(trial)
            self.assertEqual(self.desk.get_trial(trial)["status"], expected)
            self.assertEqual(self.desk.active_revision("operator"), trial if expected == "PROMOTED" else 1)
            with self.assertRaises(ValueError):
                self.desk.evaluate_shadow(trial)
        with self.assertRaisesRegex(ValueError, "Refresh"):
            self.desk.route(1, "Everyone lost access")

    def test_shadow_disagreement_leaves_frozen_batch_and_stale_batch_cannot_promote(self):
        self.benchmark(self.submit_trial())
        older = self.submit_trial()
        newer = self.submit_trial()
        shadow = json.dumps(["Payment requests fail everywhere", "Please update my billing address"])
        for trial in (older, newer):
            self.benchmark(trial)
            self.desk.freeze_shadow(trial, shadow)
        def disagree(_):
            raise RuntimeError("Simulated model disagreement")
        sdk.gl.eq_principle.strict_eq = disagree
        with self.assertRaises(RuntimeError):
            self.desk.evaluate_shadow(older)
        self.assertEqual(self.desk.get_trial(older)["status"], "SHADOW_FROZEN")
        self.assertEqual(self.desk.get_trial(older)["shadow_trace"], "")
        sdk.gl.eq_principle.strict_eq = lambda run: run()
        answers = iter(["INCIDENT", "INCIDENT", "SUPPORT", "SUPPORT"])
        sdk.gl.nondet.exec_prompt = lambda _: next(answers)
        self.desk.evaluate_shadow(newer)
        with self.assertRaisesRegex(ValueError, "Active revision has changed"):
            self.desk.evaluate_shadow(older)
        self.assertEqual(self.desk.active_revision("operator"), newer)

    def test_missing_and_duplicate_cases(self):
        for cases in ["[]", '[["Everyone lost access","INCIDENT"],["Everyone lost access","SUPPORT"]]']:
            with self.assertRaises(ValueError):
                self.desk.open_trial("builder", cases)
        self.assertEqual(self.desk.count, 0)

    def test_consensus_mismatch_preserves_state(self):
        trial = self.submit_trial()
        def disagree(_):
            raise RuntimeError("Simulated model disagreement")
        sdk.gl.eq_principle.strict_eq = disagree
        with self.assertRaises(RuntimeError):
            self.desk.evaluate(trial)
        self.assertEqual(self.desk.get_trial(trial)["status"], "SUBMITTED")
        self.assertEqual(self.desk.active_revision("operator"), 0)

    def test_invalid_model_response_goes_to_review(self):
        sdk.gl.nondet.exec_prompt = lambda _: "UNKNOWN"
        self.assertEqual(contract.classify(self.playbook, "An ordinary support ticket"), "REVIEW")

    def test_older_trial_and_repeat_submission_fail(self):
        first = self.submit_trial()
        second = self.submit_trial()
        self.user("builder")
        with self.assertRaises(ValueError):
            self.desk.submit(first, self.playbook)
        self.user("operator")
        results = iter(["INCIDENT", "SUPPORT"])
        sdk.gl.nondet.exec_prompt = lambda _: next(results)
        self.desk.evaluate(first)
        with self.assertRaises(ValueError):
            self.desk.evaluate(first)
        with self.assertRaises(ValueError):
            self.desk.evaluate(second)
        self.assertEqual(self.desk.active_revision("operator"), first)


if __name__ == "__main__":
    unittest.main()
