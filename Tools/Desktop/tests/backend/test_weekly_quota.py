from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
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
        clock = Mock(monotonic=Mock(return_value=500), time=Mock(return_value=123))
        cache = WeeklyQuota(delayed, clock=clock)
        cache.value = dict(remaining=68, resetsAt=123)
        cache.refresh_at = 700
        self.assertIsNone(cache.current())
        self.assertTrue(start.wait(1))
        self.assertTrue(cache.busy)
        self.assertIsNone(cache.current())
        release.set()

    @patch("weekly_quota.threading.Thread.start")
    def test_refresh_keeps_sending_last_percentage_until_replaced(self, start):
        client = SimulatedClient()
        control = ControlSession(client, demo_reader)
        control.connect()
        control.monitor()
        client.host.weekly_quota = True
        values = iter([dict(remaining=i, resetsAt=None) for i in (67, 0, 66)])
        cache = control.quota = WeeklyQuota(lambda: next(values))
        cache._refresh()
        for previous, current in ((67, 0), (0, 66)):
            cache.refresh_at = 0
            start.reset_mock()
            for _ in range(3):
                control.tick()
                self.assertEqual(client.device.snapshot["weeklyRemaining"], previous)
                self.assertEqual(control.snapshot()["weeklyQuota"]["remaining"], previous)
            start.assert_called_once()
            cache._refresh()
            control.tick()
            self.assertEqual(client.device.snapshot["weeklyRemaining"], current)
        control.local()
        self.assertIsNone(control.quota)

    @patch("weekly_quota.threading.Thread.start")
    def test_timeout_does_not_extend_last_success_or_mask_zero(self, start):
        zero = dict(remaining=0, resetsAt=None)
        now = Mock(return_value=100)
        cache = WeeklyQuota(Mock(side_effect=[zero, TimeoutError(), ConnectionError()]), clock=Mock(monotonic=now))
        cache._refresh()
        now.return_value = 400
        self.assertEqual(cache.current(), zero)
        now.return_value = 420
        cache._refresh()
        now.return_value = 699
        self.assertEqual(cache.current(), zero)
        start.assert_called_once()
        now.return_value = 700
        self.assertIsNone(cache.current())
        self.assertEqual(start.call_count, 2)
        cache._refresh()
        self.assertIsNone(cache.current())
        self.assertEqual(start.call_count, 2)

    @patch("weekly_quota.threading.Thread.start")
    def test_reset_during_refresh_and_invalid_source_drop_old_value(self, start):
        old = dict(remaining=33, resetsAt=1100)
        clock = Mock(return_value=1000)
        cache = WeeklyQuota(Mock(side_effect=[old, TimeoutError(), old, None]),
                            clock=Mock(time=clock, monotonic=Mock(return_value=100)))
        cache._refresh()
        cache.refresh_at = 0
        self.assertEqual(cache.current(), old)
        clock.return_value = 1100
        self.assertIsNone(cache.current())
        cache._refresh()
        self.assertIsNone(cache.current())
        start.assert_called_once()
        clock.return_value = 1000
        cache._refresh()
        self.assertEqual(cache.current(), old)
        cache._refresh()
        self.assertIsNone(cache.current())

    @patch("controller.WeeklyQuota")
    def test_close_releases_weekly_data_even_without_switching_to_local(self, factory):
        client = SimulatedClient()
        control = ControlSession(client, demo_reader)
        control.connect()
        control.monitor()
        client.host.weekly_quota = True
        factory.return_value.current.return_value = dict(remaining=0, resetsAt=None)
        control.tick()
        self.assertEqual(client.device.snapshot["weeklyRemaining"], 0)
        control.close()
        self.assertFalse(control.monitor_requested)
        self.assertIsNone(control.quota)
        self.assertIsNone(control.weekly)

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
