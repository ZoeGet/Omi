import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from protocol import Limits
from test_usb_client import Stream
from usb_client import UsbClient
from verify_fallback import run
import verify_lights


class FallbackTests(unittest.TestCase):
    def test_light_probe_checks_lease_after_explicit_release(self):
        local = "[LED] owner=local reason=fallback"
        off = "[LED] owner=off reason=monitor-disconnected"
        for modern, expiry, expected in ((True, off, True), (True, local, False),
                                         (False, local, True), (False, off, False)):
            with self.subTest(modern=modern, expiry=expiry), TemporaryDirectory() as folder:
                stream = Stream()
                stream.open, stream.close, stream.is_open = Mock(), Mock(), True
                stream.device.freshness_challenge = stream.device.monitor_lights = True
                stream.device.monitor_green_off = modern
                pattern = ("status={} profile_revision=1 effect=4" if modern
                           else "effect=center_expand status={}")
                lines = [f"[LED] owner=monitor {pattern.format(state)} brightness=16"
                         for state in ("working", "waitingApproval", "idle")]
                logs = iter([*lines, "[SYS] alive ms=123 wifi=connected", off + "\n" + local, expiry])
                report, log = Path(folder) / "report.json", Path(folder) / "trace.log"
                args = ["verify_lights", "--port", "mock", "--timeout-seconds", "1", "--retries", "0",
                        "--max-json-bytes", "4096", "--max-sessions", "16", "--report", str(report),
                        "--log", str(log), "--observation-budget-ms", "3000", "--dwell-seconds", "0.1",
                        "--check-lease"]

                def observe(client, seconds):
                    stream.now += seconds
                    client.on_bytes((next(logs) + "\n").encode())

                with patch.object(sys, "argv", args), patch("verify_usb.serial_stream", return_value=stream), \
                        patch.object(UsbClient, "observe", observe), patch("builtins.print"):
                    self.assertEqual(verify_lights.main(), 0 if expected else 1)
                result = json.loads(report.read_text(encoding="utf-8"))
                self.assertEqual(result["leaseFallbackVerified"], expected)
                self.assertTrue(result["localFallback"])
                self.assertFalse(result["visualVerified"])
                self.assertIn(expiry, log.read_text(encoding="utf-8"))
                stream.close.assert_called_once()

    def test_held_nonunknown_snapshot_cannot_reacquire_after_silence(self):
        stream = Stream()
        client = UsbClient(stream, Limits(4096, 16), timeout_seconds=0.2, retries=1,
                           clock=lambda: stream.now)
        result = run(client, 30000, clock=lambda: stream.now)
        self.assertEqual(result["firstDisplay"], "working")
        self.assertEqual(result["lateState"]["displayStatus"], "unknown")
        self.assertEqual(result["lateState"]["mode"], "local")
        self.assertGreaterEqual(result["silentMs"], result["leaseMs"])
        self.assertTrue(result["releaseConfirmed"])


if __name__ == "__main__":
    unittest.main()
