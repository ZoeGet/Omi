import base64
import copy
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from task_cards import TaskCards, render_title
from protocol import Limits, ProtocolError, validate_snapshot, encode, envelope, token
from host_session import HostSession
from simulator import DeviceSimulator


def body(count=6):
    return dict(revision=1, validForMs=5000, sourceLiveness='unverified', overallStatus='working',
                sessions=[dict(id=f's{i+1}', display='working', observed='working', host='running') for i in range(count)])


class TaskCardTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.index = Path(self.tmp.name) / 'session_index.jsonl'
        self.index.write_text(json.dumps(dict(id='chat1', thread_name='修复灯光预览'))+'\n', encoding='utf-8')
        self.rendered = []
        def render(text):
            self.rendered.append(text)
            return bytes([0xA5] * 320)
        self.cards = TaskCards(self.index, render)

    def test_second_card_moves_to_first_with_its_own_title(self):
        value = body(2)
        self.cards.renderer = lambda title: title.encode().ljust(320, b'\0')
        first = self.cards.build(value, {})['cards']
        value['sessions'][0].update(display='idle', observed='idle')
        remaining = self.cards.build(value, {})
        self.assertEqual(remaining['active'], 1)
        self.assertEqual(remaining['cards'], [dict(first[1], slot=0)])
        self.assertEqual(self.cards.build(value, {}), remaining)

    def test_survivors_keep_relative_order_before_new_and_overflow_cards(self):
        value = body(6)
        def check(*ids):
            result = self.cards.build(value, {})
            self.assertEqual([(c['slot'], c['id']) for c in result['cards']], list(enumerate(ids)))

        check('s1', 's2', 's3', 's4')
        value['sessions'].reverse()
        value['sessions'][3]['display'] = 'waitingApproval'
        check('s1', 's2', 's3', 's4')
        value['sessions'] = [s for s in value['sessions'] if s['id'] not in ('s2', 's4')]
        check('s1', 's3', 's5', 's6')
        value['sessions'] = value['sessions'][:2] + body(1)['sessions']
        check('s1', 's5', 's6')
        value['sessions'] = []
        check()
        value = body(1)
        check('s1')

    def test_titles_stable_order_waiting_priority_overflow_and_completion(self):
        value = body()
        first = self.cards.build(value, {'chat1': 's1'})
        self.assertIn('修复灯光预览', self.rendered)
        self.assertEqual(first['active'], 6)
        self.assertEqual([c['id'] for c in first['cards']], ['s1','s2','s3','s4'])
        value['sessions'][5]['display'] = 'waitingApproval'
        second = self.cards.build(value, {})
        positions = {c['id']: c['slot'] for c in second['cards']}
        self.assertIn('s6', positions)
        self.assertEqual(positions['s1'], 0)
        self.assertEqual(positions['s2'], 1)
        value['sessions'] = []
        self.assertEqual(self.cards.build(value, {})['cards'], [])

    def test_worst_supported_snapshot_fits_usb_and_wss_budget(self):
        value = body(16)
        for s in value['sessions']: s.update(display='waitingApproval', observed='waitingApproval')
        value.update(overallStatus='waitingApproval', challengeSeq=4294967295)
        value['taskCards'] = self.cards.build(value, {})
        validate_snapshot(value, Limits(4096,16))
        raw = encode(envelope(token(),token(),token(),4294967295,'snapshot',value), Limits(4096,16))
        self.assertLessEqual(len(raw),4096)

    def test_bad_slots_aliases_rasters_counts_rejected(self):
        good = body(4)
        good['taskCards'] = self.cards.build(good,{})
        for mutate in [lambda s:s['cards'][1].update(slot=0), lambda s:s['cards'][1].update(id='s1'),
                       lambda s:s['cards'][0].update(bitmap='!'+s['cards'][0]['bitmap'][1:]),
                       lambda s:s.update(active=99), lambda s:s['cards'][0].update(id='s9'),
                       lambda s:s['cards'][0].update(id=[])]:
            value=copy.deepcopy(good)
            mutate(value['taskCards'])
            with self.assertRaises(ProtocolError): validate_snapshot(value, Limits(4096,16))

    def test_missing_metadata_uses_alias_and_bad_capability_is_rejected(self):
        self.index.unlink()
        self.cards.build(body(1),{})
        self.assertEqual(self.rendered, ['Conversation s1'])
        simulator=DeviceSimulator(Limits(4096,16),lease_ms=5000,task_cards=True)
        welcome=simulator.open(0)
        self.assertTrue(HostSession(welcome,Limits(4096,16)).task_cards)
        welcome['body']['taskCards']='true'
        with self.assertRaises(ProtocolError): HostSession(welcome,Limits(4096,16))

    @unittest.skipUnless(os.name=='nt','Windows system font renderer')
    def test_solo_title_rows_and_legacy_list_switch(self):
        aliases = {'chat1': 's1'}
        value = body(1)
        value['taskCards'] = self.cards.build(value, aliases, solo_rows=2)
        validate_snapshot(value, Limits(4096, 16))
        self.assertEqual(value['taskCards']['soloRows'], 1)
        self.assertNotIn('labels', value['taskCards'])
        self.assertNotIn('修复灯光预览', json.dumps(value, ensure_ascii=False))
        text = '调整无线配对页面布局并优化设备连接提示'
        self.index.write_text(json.dumps(dict(id='chat1', thread_name=text)), encoding='utf-8')
        screen = value['taskCards'] = self.cards.build(value, aliases, solo_rows=2)
        validate_snapshot(value, Limits(4096, 16))
        self.assertEqual(screen['soloRows'], 2)
        self.assertEqual(render_title(text, solo_rows=2),
                         render_title(text[:10], solo_rows=1) + render_title(text[10:], solo_rows=1))
        self.assertNotEqual(render_title(text, solo_rows=1), render_title(text[:10], solo_rows=1))
        for invalid in (True, 0, 1, 3):
            with self.assertRaises(ProtocolError):
                validate_snapshot(dict(value, taskCards=dict(screen, soloRows=invalid)), Limits(4096, 16))
        for count, rows in ((2, 2), (1, 0), (0, 2)):
            other = body(count)
            if not count:
                other['overallStatus'] = 'unknown'
            other['taskCards'] = self.cards.build(other, aliases, solo_rows=rows)
            self.assertNotIn('soloRows', other['taskCards'])
            validate_snapshot(other, Limits(4096, 16))

    @unittest.skipUnless(os.name=='nt','Windows system font renderer')
    def test_real_cjk_raster_has_ink_and_is_cached(self):
        pixels=render_title('任务气泡中文测试')
        self.assertEqual(len(pixels),320)
        self.assertTrue(any(pixels))
        self.assertIs(pixels,render_title('任务气泡中文测试'))


if __name__=='__main__': unittest.main()
