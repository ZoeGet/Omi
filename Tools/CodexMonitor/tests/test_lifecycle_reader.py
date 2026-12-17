from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

TOOLS = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(TOOLS / "CodexMonitor"), str(TOOLS / "DeviceBridge"), str(TOOLS / "Desktop")]
from state_view import LifecycleReader
from protocol import Limits, ProtocolError, SnapshotMapper
from controller import ControlSession, SimulatedClient


class LifecycleReaderTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.binding_path = self.root / "bindings.json"
        self.clock = 1_000_000_000
        self.host = "running"
        self.reader = LifecycleReader(self.root, self.binding_path, max_age_seconds=30,
                                      monotonic_ns=lambda: self.clock,
                                      process_checker=lambda identity: dict(processState=self.host))
        self.write_event("working")

    def write_event(self, status, identity="host-a"):
        stamp = datetime.now(timezone.utc).isoformat()
        event = dict(sessionId="test", status=status, updatedAtUtc=stamp,
                     lastEvent="Stop" if status == "idle" else "PreToolUse", turnId="turn", toolUseId="call")
        self.snapshot = dict(schema=2, sessions=[event])
        self.bindings = dict(schema=2, sessions={"test": dict(confirmed=True, identity=identity,
            observedMonotonicNs=str(self.clock), proof={key: event[key] for key in
                ("updatedAtUtc", "lastEvent", "turnId", "toolUseId")})})
        self.save()

    def save(self):
        (self.root / "snapshot.json").write_text(json.dumps(self.snapshot), encoding="utf-8")
        self.binding_path.write_text(json.dumps(self.bindings), encoding="utf-8")

    def advance(self, seconds):
        self.clock += seconds * 1_000_000_000

    def wire(self, view):
        return SnapshotMapper().convert(view, Limits(4096, 16), delivery_reserve_seconds=8,
                                         monotonic_ns=lambda: self.clock)

    def test_long_quiet_task_stays_red_and_explicit_stop_turns_green(self):
        self.reader()
        for second in range(1, 62):
            self.advance(1)
            view = self.reader()
            self.assertEqual(view["sessions"][0]["observationAgeSeconds"], second)
            self.assertEqual(self.wire(view)["overallStatus"], "working")
            self.assertEqual(self.wire(view)["validForMs"], 22000)
            self.assertEqual(view["liveness"], "unverified")
        self.write_event("idle")
        self.assertEqual(self.wire(self.reader())["overallStatus"], "idle")

    def test_yellow_survives_long_wait(self):
        self.write_event("waitingApproval")
        self.reader()
        self.advance(90)
        self.assertEqual(self.wire(self.reader())["overallStatus"], "waitingApproval")

    def test_foreground_choices_take_priority_before_stop_until_last_reply(self):
        event = self.snapshot["sessions"][0]
        current = dict(turnId="turn", closed=False, pendingInputIds=["one", "two"],
                       asyncInputIds=["one", "two"])
        old = dict(turnId="old", closed=True, pendingInputIds=["old-call"], asyncInputIds=["old-call"])
        event.update(foregroundTurnId="turn", turnStates=[old, current], pendingInputCount=3)
        for remaining in (["one", "two"], ["two"], []):
            current["pendingInputIds"] = remaining
            event["pendingInputCount"] = len(remaining) + 1
            self.save()
            view = self.reader()
            expected = "waitingApproval" if remaining else "working"
            self.assertEqual(view["overallStatus"], expected)
            body = self.wire(view)
            self.assertEqual(body["overallStatus"], expected)
            self.assertEqual(body["sessions"][0]["observed"], "working")
            self.assertNotIn("old-call", json.dumps(view))
            self.advance(90)
            self.assertEqual(self.wire(self.reader())["overallStatus"], expected)

    def test_unverified_or_malformed_input_cannot_force_waiting(self):
        event = self.snapshot["sessions"][0]
        turn = dict(turnId="turn", closed=False, pendingInputIds=["one"], asyncInputIds=["one"])
        event.update(foregroundTurnId="turn", turnStates=[turn])
        self.host = "exited"
        self.save()
        self.assertEqual(self.wire(self.reader())["overallStatus"], "unknown")
        self.host = "running"
        for states in (None, [None], [dict(turn, pendingInputIds="one")], [dict(turn, asyncInputIds=[])],
                       [dict(turn, turnId="old")], [dict(turn, closed=True)]):
            event["turnStates"] = states
            self.save()
            self.assertEqual(self.wire(self.reader())["overallStatus"], "working")

    def test_historical_sessions_do_not_exhaust_device_capacity_or_modify_history(self):
        old = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        for number in range(17):
            self.snapshot["sessions"].append(dict(self.snapshot["sessions"][0],
                sessionId=f"history-{number}", updatedAtUtc=old))
        self.save()
        original = (self.root / "snapshot.json").read_bytes()
        view = self.reader()
        self.assertEqual(view["historicalSessionCount"], 17)
        self.assertEqual(self.wire(view)["overallStatus"], "working")
        self.assertEqual((self.root / "snapshot.json").read_bytes(), original)
        self.advance(90)
        self.assertEqual(self.wire(self.reader())["overallStatus"], "working")

    def test_completed_sessions_collapse_but_active_wait_and_real_overflow_remain(self):
        self.write_event("waitingApproval")
        self.reader()
        self.advance(90)
        for number in range(17):
            session = f"done-{number}"
            event = dict(self.snapshot["sessions"][0], sessionId=session, status="idle", lastEvent="Stop")
            self.snapshot["sessions"].append(event)
            self.bindings["sessions"][session] = dict(self.bindings["sessions"]["test"],
                observedMonotonicNs=str(self.clock), proof={key: event[key] for key in
                    ("updatedAtUtc", "lastEvent", "turnId", "toolUseId")})
        self.save()
        view = self.reader()
        self.assertEqual(len(view["sessions"]), 2)
        self.assertEqual(self.wire(view)["overallStatus"], "waitingApproval")
        for event in self.snapshot["sessions"]:
            event["status"] = "working"
        self.save()
        with self.assertRaises(ProtocolError):
            self.wire(self.reader())

    def test_lost_active_proof_is_not_archived_to_make_another_idle_session_green(self):
        self.reader()
        self.advance(90)
        done = dict(self.snapshot["sessions"][0], sessionId="done", status="idle", lastEvent="Stop")
        self.snapshot["sessions"].append(done)
        self.bindings["sessions"]["done"] = dict(self.bindings["sessions"]["test"],
            observedMonotonicNs=str(self.clock), proof={key: done[key] for key in
                ("updatedAtUtc", "lastEvent", "turnId", "toolUseId")})
        self.bindings["sessions"]["test"]["confirmed"] = False
        self.save()
        for _ in range(2):
            view = self.reader()
            self.assertEqual(view["overallStatus"], "unknown")
            self.assertEqual(len(view["sessions"]), 2)

    def test_old_record_is_not_admitted_on_start_or_reset(self):
        self.advance(31)
        self.assertEqual(self.reader()["overallStatus"], "unknown")
        self.write_event("working")
        self.reader()
        self.reader.reset()
        self.advance(31)
        self.assertEqual(self.reader()["overallStatus"], "unknown")

    def test_dead_reused_or_unverifiable_host_invalidates_retention(self):
        for host in ("exited", "identityMismatch", "unknown"):
            self.host = "running"
            self.write_event("working")
            self.reader()
            self.advance(31)
            self.host = host
            self.assertEqual(self.reader()["overallStatus"], "unknown")
            self.host = "running"
            self.assertEqual(self.reader()["overallStatus"], "unknown")

    def test_changed_binding_and_unconfirmed_proof_cannot_retain_old_state(self):
        self.reader()
        self.advance(31)
        self.bindings["sessions"]["test"]["identity"] = "new-host"
        self.save()
        self.assertEqual(self.reader()["overallStatus"], "unknown")
        self.bindings["sessions"]["test"]["confirmed"] = False
        self.save()
        self.assertEqual(self.reader()["overallStatus"], "unknown")

    def test_missing_or_corrupt_source_forgets_retention(self):
        self.reader()
        self.advance(31)
        (self.root / "snapshot.json").write_text("broken", encoding="utf-8")
        self.assertEqual(self.reader()["overallStatus"], "unknown")
        self.save()
        self.assertEqual(self.reader()["overallStatus"], "unknown")

    def test_cached_assessment_expires_and_does_not_extend_itself(self):
        view = self.reader()
        self.advance(22)
        self.assertEqual(self.wire(view)["overallStatus"], "unknown")
        self.assertEqual(self.wire(self.reader())["overallStatus"], "working")

    def test_unavailable_lock_forgets_retention_without_renewing_old_state(self):
        self.reader()
        self.advance(31)
        with patch("state_view.monitor_lock", side_effect=TimeoutError):
            view = self.reader()
        self.assertEqual(view["overallStatus"], "unknown")
        self.assertEqual(view["sourceReason"], "source-lock-unavailable")
        self.assertEqual(self.reader()["overallStatus"], "unknown")

    def test_desktop_device_flow_keeps_lifecycle_and_disconnect_lease(self):
        self.clock = time.monotonic_ns()
        started = self.clock
        self.write_event("working")
        client = SimulatedClient()
        client.now = lambda: (self.clock - started) // 1_000_000
        control = ControlSession(client, self.reader)
        control.connect()
        control.monitor()
        control.bridge.monotonic_ns = lambda: self.clock
        for second in range(61):
            self.advance(1)
            control.tick()
            self.assertEqual(control.state["displayStatus"], "working")
        self.write_event("waitingApproval")
        control.tick()
        self.assertEqual(control.state["displayStatus"], "waitingApproval")
        self.write_event("idle")
        control.tick()
        self.assertEqual(control.state["displayStatus"], "idle")
        self.advance(6)
        client.device.advance(client.now())
        self.assertEqual(client.device.monitor_output(), "disconnected")


if __name__ == "__main__":
    unittest.main()
