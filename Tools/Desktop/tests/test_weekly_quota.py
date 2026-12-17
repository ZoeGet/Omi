from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from controller import ControlSession, SimulatedClient, demo_reader
from weekly_quota import WeeklyQuota, weekly_window


class WeeklyTests(unittest.TestCase):
    def test_week_is_selected_by_duration_not_position(self):
        short = dict(windowDurationMins=300, usedPercent=87)
        for key, other in (("primary", "secondary"), ("secondary", "primary")):
            for used in (0, 23, 100):
                week = dict(windowDurationMins=10080, usedPercent=used, resetsAt=600)
                bucket = {key: week, other: short}
                result = dict(rateLimitsByLimitId={"codex": bucket, "other": dict(primary=short)})
                self.assertEqual(weekly_window(result, 100), dict(remaining=100-used, resetsAt=600))
                self.assertEqual(weekly_window(dict(rateLimits=bucket), 100), weekly_window(result, 100))

    def test_missing_expired_unknown_and_ambiguous_buckets(self):
        week = dict(windowDurationMins=10080, usedPercent=25)
        for window in (dict(week, usedPercent=True), dict(week, usedPercent=-1), dict(week, usedPercent=101),
                       dict(week, resetsAt=100), dict(week, windowDurationMins=300)):
            self.assertIsNone(weekly_window(dict(rateLimits=dict(primary=window)), 100))
        self.assertIsNone(weekly_window(dict(rateLimits=dict(primary=week, secondary=week)), 100))
        self.assertIsNone(weekly_window(dict(rateLimitsByLimitId={"other": dict(primary=week)}), 100))

    def test_refresh_never_blocks_or_reuses_a_reset_value(self):
        start, release = threading.Event(), threading.Event()
        def delayed():
            start.set()
            release.wait(2)
            return None
        cache = WeeklyQuota(delayed)
        cache.value = dict(remaining=68, resetsAt=123)
        cache.refresh_at = 700
        with patch("weekly_quota.time.monotonic", return_value=500), patch("weekly_quota.time.time", return_value=123):
            self.assertIsNone(cache.current())
            self.assertTrue(start.wait(1))
            self.assertTrue(cache.busy)
            self.assertIsNone(cache.current())
            release.set()

    @patch("controller.WeeklyQuota")
    def test_only_negotiated_monitor_snapshots_carry_percentage(self, factory):
        client = SimulatedClient()
        control = ControlSession(client, demo_reader)
        control.connect()
        control.monitor()
        factory.assert_not_called()
        self.assertNotIn("weeklyRemaining", client.device.snapshot)
        client.host.weekly_quota = True
        factory.return_value.current.side_effect = [dict(remaining=0, resetsAt=123), None]
        control.tick()
        self.assertEqual(client.device.snapshot["weeklyRemaining"], 0)
        self.assertNotIn("resetsAt", client.device.snapshot)
        self.assertEqual(control.snapshot()["weeklyQuota"]["resetsAt"], 123)
        control.tick()
        self.assertNotIn("weeklyRemaining", client.device.snapshot)
        control.local()
        self.assertIsNone(control.snapshot()["weeklyQuota"])
        self.assertIsNone(control.quota)
