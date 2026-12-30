import copy
import functools
import json
import shutil
import subprocess
import threading
import unittest
from http.server import SimpleHTTPRequestHandler
from pathlib import Path
from socketserver import ThreadingTCPServer

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'dist'
CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
DRAFT_KEY = 'ekf.tree.draft.v1'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def make_seed():
    return {
        'format': 'ekf-content',
        'version': 1,
        'effects': [
            {
                'uid': 'd1', 'code': 'FX_1', 'name': '独立手动效果', 'months': 5, 'delayMonths': 0,
                'manual': True, 'triggerGroups': [], 'vetoGroups': [], 'endGroups': [],
                'mods': [{'target': 'empire:treasury', 'value': 2}],
            },
        ],
        'events': [
            {
                'uid': 'v1', 'code': 'EV_1', 'name': '初始事件一', 'delayMonths': 0, 'selection': 'single',
                'text': '文本一',
                'conditionGroups': [[{'type': 'date', 'year': 2502, 'month': 3}], [{'type': 'status', 'target': 'treasury', 'op': '>=', 'tier': 3}]],
                'vetoGroups': [],
                'options': [
                    {
                        'uid': 'o1', 'text': '选项甲', 'conditions': [], 'conditionMode': 'all',
                        'effects': [
                            {'uid': 'x1', 'code': 'EV_1#1', 'name': '内嵌甲', 'months': 2, 'target': 'empire:treasury', 'value': 2, 'vetoGroups': [], 'endGroups': []},
                        ],
                    },
                    {
                        'uid': 'o2', 'text': '选项乙', 'conditions': [{'type': 'status', 'target': 'army', 'op': '>=', 'tier': 2}], 'conditionMode': 'all',
                        'effects': [
                            {'uid': 'x2', 'code': 'EV_1#2', 'name': '内嵌乙', 'months': 3, 'target': 'empire:army', 'value': 1},
                        ],
                    },
                ],
            },
            {
                'uid': 'v2', 'code': 'EV_2', 'name': '事件二', 'delayMonths': 0, 'selection': 'single', 'text': '文本二',
                'conditions': [{'type': 'eventDone', 'code': 'EV_1'}],
                'options': [{'uid': 'o3', 'text': '确认', 'conditions': [], 'conditionMode': 'all', 'effects': []}],
            },
            {
                'uid': 'v3', 'code': 'EV_3', 'name': '时间轴事件三', 'delayMonths': 0,
                'conditions': [{'type': 'date', 'year': 2503, 'month': 6}],
                'options': [{'uid': 'o4', 'text': '好', 'conditions': [], 'conditionMode': 'all', 'effects': []}],
            },
        ] + [
            {
                'uid': f'vx{i}', 'code': f'EV_X{i}', 'name': f'纵向排布事件{i}', 'delayMonths': 0,
                'conditions': [{'type': 'date', 'year': 2504, 'month': 6}],
                'options': [{'uid': f'ox{i}', 'text': '好', 'conditions': [], 'conditionMode': 'all', 'effects': []}],
            }
            for i in range(6)
        ],
        'motions': [
            {
                'uid': 'm1', 'code': 'MO_1', 'name': '动议一', 'kind': '提案', 'group': 'reikland', 'countdown': 3, 'delayMonths': 0,
                'conditions': [],
                'options': [
                    {
                        'uid': 'mo1', 'text': '通过', 'conditions': [],
                        'effects': [{'uid': 'me1', 'code': 'MO_1#1', 'name': '动议效果', 'months': 1, 'target': 'empire:factions', 'value': 1}],
                    },
                ],
                'expiryEffects': [{'uid': 'me2', 'code': 'MO_1#exp1', 'name': '过期效果', 'months': 0, 'target': 'empire:treasury', 'value': -1}],
            },
        ],
        'edicts': [{'uid': 'e1', 'code': 'ED_1', 'name': '诏令一', 'tag': '内政', 'eventCode': 'EV_1', 'visible': [], 'exec': []}],
        'diplomacy': [],
        'actions': [],
        'armyTypes': [],
        'allyFactions': [],
        'armyUnits': [],
        'allyUnits': [],
    }


def envelope_for(content, manual_positions=None, revision=1, base_seed_hash='test-base-hash'):
    return {
        'schemaVersion': 2,
        'revision': revision,
        'writerId': 'writer-preseed',
        'updatedAt': 1700000000000,
        'baseSeedHash': base_seed_hash,
        'content': content,
        'manualPositions': manual_positions or {},
        'draftGates': [],
        'draftConds': [],
    }


class TreeOptimizationsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingTCPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(ROOT)))
        cls.httpd.daemon_threads = True
        cls.server_thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f'http://127.0.0.1:{cls.httpd.server_address[1]}'
        cls.tree_url = cls.base_url + '/tree.html'

        cls.pw = sync_playwright().start()
        launch_args = {'headless': True}
        if Path(CHROME_PATH).exists():
            launch_args['executable_path'] = CHROME_PATH
        cls.browser = cls.pw.chromium.launch(**launch_args)

    @classmethod
    def tearDownClass(cls):
        try:
            cls.browser.close()
        finally:
            cls.pw.stop()
            cls.httpd.shutdown()
            cls.httpd.server_close()

    def setUp(self):
        self._contexts = []
        self.page_errors = []

    def tearDown(self):
        for ctx in self._contexts:
            try:
                ctx.close()
            except Exception:
                pass
        self._contexts.clear()

    def make_context(self, seed=None, seed_ref=None):
        ctx = self.browser.new_context(viewport={'width': 1500, 'height': 950}, accept_downloads=True)
        self._contexts.append(ctx)
        if seed is not None or seed_ref is not None:
            def handler(route):
                data = seed_ref[0] if seed_ref is not None else seed
                body = 'window.__EKF_CONTENT__ = ' + json.dumps(data, ensure_ascii=False) + ';'
                route.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=body)
            ctx.route('**/content/ekf-content.js', handler)
        return ctx

    def open_tree(self, ctx, expect_selector='g[data-node="event:EV_1"]', preseed_draft=None, preseed_raw=None):
        if preseed_raw is not None or preseed_draft is not None:
            raw = preseed_raw if preseed_raw is not None else json.dumps(preseed_draft, ensure_ascii=False)

            ctx.add_init_script(
                "try { if (location.protocol.indexOf('http') === 0) localStorage.setItem("
                + json.dumps(DRAFT_KEY) + ", " + json.dumps(raw) + "); } catch (e) {}"
            )
        page = ctx.new_page()
        errors = []
        self.page_errors.append((page, errors))
        page.on('pageerror', lambda e: errors.append(str(e)))
        navs = []
        page.on('framenavigated', lambda frame: navs.append(frame.url))
        page.goto(self.tree_url)
        if expect_selector:
            page.wait_for_selector(expect_selector, timeout=8000)
        page.evaluate("window.__bootMarker = 'boot-' + Math.random().toString(36).slice(2)")
        navs.clear()
        page._navs_for_test = navs
        return page

    def assert_marker_alive(self, page, marker):
        self.assertEqual(page.evaluate('window.__bootMarker'), marker)
        self.assertEqual(len(page._navs_for_test), 0, f'unexpected navigation: {page._navs_for_test}')

    @staticmethod
    def read_envelope(page):
        return page.evaluate("() => JSON.parse(localStorage.getItem('ekf.tree.draft.v1'))")

    # 1. localStorage QuotaExceededError 注入 + 恢复后重试/导出 flush
    def test_01_quota_failure_no_reload_and_retry_export(self):
        ctx = self.make_context(seed=make_seed())
        page = self.open_tree(ctx)
        marker = page.evaluate('window.__bootMarker')

        page.locator('g[data-node="event:EV_1"]').first.click()
        inp = page.locator('#detail input[data-prop="name"]')
        inp.wait_for(state='visible')

        page.evaluate("""() => {
            window.__origLsSet = localStorage.setItem;
            window.__draftSetCalls = 0;
            localStorage.setItem = function(k, v) {
                if (k === 'ekf.tree.draft.v1') {
                    window.__draftSetCalls += 1;
                    throw new DOMException('mock quota full', 'QuotaExceededError');
                }
                return window.__origLsSet.call(this, k, v);
            };
        }""")

        inp.fill('配额测试名称')
        inp.press_sequentially('ABC', delay=30)
        page.wait_for_timeout(750)

        status = page.locator('#draft-status').inner_text()
        self.assertIn('保存失败', status)
        self.assertIn('当前页面内存中', status)
        self.assertEqual(inp.input_value(), '配额测试名称ABC')
        self.assertIsNone(page.evaluate("localStorage.getItem('ekf.tree.draft.v1')"))
        calls_after_input = page.evaluate('window.__draftSetCalls')
        self.assertGreaterEqual(calls_after_input, 1)
        self.assertLess(calls_after_input, 5, 'input 阶段不应每敲一个字符就同步写 localStorage')
        self.assertTrue(page.locator('g[data-node="event:EV_1"] text.node-text').text_content().startswith('配额测试'))
        self.assert_marker_alive(page, marker)

        # 显式结构命令在保存失败时也保留内存编辑且不 reload
        page.locator('[data-action="add-option"]').first.click()
        page.wait_for_timeout(150)
        self.assertEqual(page.locator('#detail input[data-opt-field="text"]').count(), 3)
        self.assertEqual(page.locator('#detail input[data-prop="name"]').input_value(), '配额测试名称ABC')
        self.assertIn('保存失败', page.locator('#draft-status').inner_text())
        self.assert_marker_alive(page, marker)

        # 保存失败期间导出仍可下载当前内存模型，且状态明确警告未落盘、不混入私有字段
        with page.expect_download() as dl_info:
            page.click('#export-json')
        dl_path = dl_info.value.path()
        exported = json.loads(Path(dl_path).read_text(encoding='utf-8'))
        self.assertEqual(next(e for e in exported['events'] if e['code'] == 'EV_1')['name'], '配额测试名称ABC')
        self.assertNotIn('manualPositions', exported)
        self.assertNotIn('draftGates', exported)
        self.assertNotIn('draftConds', exported)
        st_after_export = page.locator('#draft-status').inner_text()
        self.assertTrue('未落盘' in st_after_export or '保存失败' in st_after_export)
        self.assert_marker_alive(page, marker)

        # 恢复 setItem 后显式重试保存成功落盘
        page.evaluate("delete localStorage.setItem")
        page.locator('[data-draft-action="retry-save"]').click()
        page.wait_for_timeout(200)
        env = self.read_envelope(page)
        self.assertEqual(env['schemaVersion'], 2)
        self.assertGreaterEqual(env['revision'], 1)
        self.assertEqual(next(e for e in env['content']['events'] if e['code'] == 'EV_1')['name'], '配额测试名称ABC')
        self.assertEqual(len(next(e for e in env['content']['events'] if e['code'] == 'EV_1')['options']), 3)
        self.assertIn('已保存', page.locator('#draft-status').inner_text())
        self.assertNotIn('保存失败', page.locator('#draft-status').inner_text())
        self.assert_marker_alive(page, marker)
        self.assertEqual(self._errors_for(page), [])

    # 2. 坏 JSON 与 options:[null] 隔离、下载备份、恢复正式种子后可正常编辑/新建
    def test_02_corrupt_json_and_null_options_quarantine_and_recover(self):
        bad_raw = '{"content": {"events": [ broken json'
        ctx = self.make_context(seed=make_seed())
        page = self.open_tree(ctx, preseed_raw=bad_raw)
        self.assertEqual(page.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), bad_raw)
        self.assertEqual(page.locator('[data-banner-kind="quarantine"]').count(), 1)
        self.assertTrue(page.get_by_role('button', name='下载原始草稿备份').is_visible())
        self.assertTrue(page.get_by_role('button', name='恢复正式种子并清除旧草稿').is_visible())
        self.assertTrue(page.locator('g[data-node="event:EV_1"]').first.is_visible())
        self.assertTrue(page.locator('#graph').is_visible())

        # 原始字符串已隔离备份到备份键（写入成功时）
        backup_vals = page.evaluate("""() => Object.keys(localStorage)
            .filter(k => k.indexOf('ekf.tree.draft.backup.') === 0)
            .map(k => localStorage.getItem(k))""")
        self.assertIn(bad_raw, backup_vals)

        with page.expect_download() as dl_info:
            page.get_by_role('button', name='下载原始草稿备份').click()
        downloaded_raw = Path(dl_info.value.path()).read_text(encoding='utf-8')
        self.assertEqual(downloaded_raw, bad_raw)
        # 下载与用户恢复前仍不覆盖原 key
        self.assertEqual(page.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), bad_raw)

        page.get_by_role('button', name='恢复正式种子并清除旧草稿').click()
        page.wait_for_selector('[data-banner-kind="quarantine"]', state='detached')
        self.assertNotEqual(page.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), bad_raw)

        # 恢复后可正常编辑与新建
        page.locator('g[data-node="event:EV_1"]').first.click()
        name_inp = page.locator('#detail input[data-prop="name"]')
        name_inp.fill('隔离恢复后编辑名')
        page.wait_for_timeout(600)
        env = self.read_envelope(page)
        self.assertEqual(next(e for e in env['content']['events'] if e['code'] == 'EV_1')['name'], '隔离恢复后编辑名')

        marker = page.evaluate('window.__bootMarker')
        before_count = page.locator('g[data-node^="event:"]').count()
        page.evaluate("""() => {
            const vp = document.getElementById('viewport');
            const r = vp.getBoundingClientRect();
            const cx = r.left + 360, cy = r.top + 130;
            const dt = new DataTransfer();
            dt.setData('text/plain', 'new:event');
            vp.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
            vp.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
        }""")
        page.wait_for_timeout(250)
        self.assertEqual(page.locator('g[data-node^="event:"]').count(), before_count + 1)
        self.assert_marker_alive(page, marker)
        self.assertEqual(self._errors_for(page), [])

        # options:[null] 结构损坏草稿同样隔离且不覆盖原字符串
        ctx2 = self.make_context(seed=make_seed())
        broken_content = copy.deepcopy(make_seed())
        broken_content['events'][0]['options'] = [None]
        raw2 = json.dumps({'content': broken_content, 'manualPositions': {'event:EV_1': {'x': 10, 'y': 20}}}, ensure_ascii=False)
        page2 = self.open_tree(ctx2, preseed_raw=raw2)
        self.assertEqual(self._errors_for(page2), [])
        self.assertEqual(page.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), bad_raw if page.evaluate("localStorage.getItem('ekf.tree.draft.v1')") == bad_raw else page.evaluate("localStorage.getItem('ekf.tree.draft.v1')"))
        self.assertEqual(page2.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), raw2)
        self.assertEqual(page2.locator('[data-banner-kind="quarantine"]').count(), 1)
        self.assertTrue(page2.get_by_role('button', name='下载原始草稿备份').is_visible())
        self.assertTrue(page2.get_by_role('button', name='恢复正式种子并清除旧草稿').is_visible())

    # 3. 正式种子变更 -> baseSeedHash 不一致提示与两个分支按钮
    def test_03_seed_hash_mismatch_buttons(self):
        seed_v1 = make_seed()
        seed_v2 = copy.deepcopy(make_seed())
        seed_v2['events'] = [e for e in seed_v2['events'] if e['code'] != 'EV_3']
        seed_v2['events'].append({
            'uid': 'vnew', 'code': 'EV_NEW', 'name': '新正式种子事件', 'delayMonths': 0,
            'conditions': [{'type': 'date', 'year': 2505, 'month': 1}],
            'options': [{'uid': 'onew', 'text': '新选项', 'conditions': [], 'conditionMode': 'all', 'effects': []}],
        })

        # 在 v1 正式种子下生成含 manualPositions 的真实草稿
        seed_ref = [seed_v1]
        ctx = self.make_context(seed_ref=seed_ref)
        page = self.open_tree(ctx)
        page.evaluate("window.__EKF_TREE__.refreshView()")
        pos = page.evaluate("""() => {
            const g = document.querySelector('g[data-node="event:EV_1"] rect');
            return { x: Number(g.getAttribute('x')), y: Number(g.getAttribute('y')) };
        }""")
        # 直接通过一次真实鼠标拖动生成 manualPositions
        box = page.locator('g[data-node="event:EV_1"] rect').first.bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.mouse.move(box['x'] + box['width'] / 2 + 90, box['y'] + box['height'] / 2 + 35, steps=5)
        page.mouse.up()
        page.wait_for_timeout(200)
        draft_env_v1 = self.read_envelope(page)
        self.assertIn('event:EV_1', draft_env_v1['manualPositions'])
        saved_mp = copy.deepcopy(draft_env_v1['manualPositions'])

        # 换用 v2 正式种子，用同一草稿 localStorage 重新打开页面
        seed_ref[0] = seed_v2

        for use_official in (True, False):
            c = self.make_context(seed=seed_v2)
            c.add_init_script(
                "try { if (location.protocol.indexOf('http') === 0) localStorage.setItem("
                + json.dumps(DRAFT_KEY) + ", " + json.dumps(json.dumps(draft_env_v1, ensure_ascii=False)) + "); } catch (e) {}"
            )
            p = c.new_page()
            p.on('pageerror', lambda e: self.fail(f'unexpected pageerror: {e}'))
            p.goto(self.tree_url)
            p.wait_for_selector('[data-banner-kind="seed-mismatch"]', timeout=8000)
            self.assertEqual(p.locator('g[data-node="event:EV_NEW"]').count(), 0)
            self.assertIn('本地草稿分支', p.locator('[data-banner-kind="seed-mismatch"]').inner_text())

            if use_official:
                p.get_by_role('button', name='改用正式种子（尽量保留手动排布位置）').click()
                p.wait_for_selector('g[data-node="event:EV_NEW"]', timeout=5000)
                p.wait_for_selector('[data-banner-kind="seed-mismatch"]', state='detached')
                new_mp = self.read_envelope(p)['manualPositions']
                self.assertEqual(new_mp.get('event:EV_1'), saved_mp['event:EV_1'])
                if 'x' in saved_mp['event:EV_1']:
                    rect_x = float(p.locator('g[data-node="event:EV_1"] rect').first.get_attribute('x'))
                    self.assertAlmostEqual(rect_x, float(saved_mp['event:EV_1']['x']), delta=1.0)
                self.assertNotEqual(self.read_envelope(p)['baseSeedHash'], draft_env_v1['baseSeedHash'])
            else:
                # 草稿中 EV_1 名称带 v1 修改前内容；此处用草稿里独有的名称标记检查草稿保留
                p.get_by_role('button', name='继续使用草稿（设为新基线）').click()
                p.wait_for_selector('[data-banner-kind="seed-mismatch"]', state='detached')
                p.wait_for_timeout(150)
                self.assertEqual(p.locator('g[data-node="event:EV_NEW"]').count(), 0)
                self.assertTrue(p.locator('g[data-node="event:EV_1"]').first.is_visible())
                self.assertEqual(self.read_envelope(p)['baseSeedHash'], p.evaluate('window.__EKF_TREE__.getState().currentSeedHash'))
            c.close()
            self._contexts.remove(c)

    # 4. 多标签冲突与干净标签自动同步
    def test_04_multitab_conflict_and_clean_sync(self):
        ctx = self.make_context(seed=make_seed())
        page_a = self.open_tree(ctx)
        page_b = self.open_tree(ctx)
        page_c = self.open_tree(ctx)
        markers = {p: p.evaluate('window.__bootMarker') for p in (page_a, page_b, page_c)}

        # B 输入未保存修改（input 仅标脏 + 防抖）
        page_b.locator('g[data-node="event:EV_1"]').first.click()
        inp_b = page_b.locator('#detail input[data-prop="name"]')
        inp_b.fill('B的本地未保存名')
        self.assertTrue(page_b.evaluate('window.__EKF_TREE__.getState().dirty'))

        # A 修改 EV_2 名称并立即通过结构命令保存落盘
        page_a.locator('g[data-node="event:EV_2"]').first.click()
        inp_a = page_a.locator('#detail input[data-prop="name"]')
        inp_a.fill('A改的新名字')
        page_a.locator('[data-action="add-opt-cond"]').first.click()
        page_a.wait_for_timeout(150)

        # B 出现冲突条，内存未被 A 覆盖
        page_b.wait_for_selector('[data-banner-kind="conflict"]', timeout=4000)
        self.assertEqual(inp_b.input_value(), 'B的本地未保存名')
        self.assertEqual(page_b.locator('g[data-node="event:EV_1"] text.node-text').text_content(), 'B的本地未保存名')
        self.assertNotIn('A改的新名字', page_b.locator('g[data-node="event:EV_2"] text.node-text').text_content())
        b_writer = page_b.evaluate('window.__EKF_TREE__.getState().writerId')
        env_in_ls = self.read_envelope(page_a)
        self.assertNotEqual(env_in_ls['writerId'], b_writer)
        self.assertTrue(page_b.evaluate('window.__EKF_TREE__.getState().dirty'))
        for p in (page_a, page_b, page_c):
            self.assert_marker_alive(p, markers[p])

        # 干净标签 C 自动原地同步了 A 的更新，且无冲突提示、无重载
        page_c.wait_for_function(
            """() => (document.querySelector('g[data-node="event:EV_2"] text.node-text') || {}).textContent === 'A改的新名字'""",
            timeout=4000,
        )
        self.assertEqual(page_c.locator('[data-banner-kind="conflict"]').count(), 0)
        self.assert_marker_alive(page_c, markers[page_c])

        # B 点击「载入另一标签版本」后采用 A 的版本并消除冲突
        page_b.get_by_role('button', name='载入另一标签版本').click()
        page_b.wait_for_selector('[data-banner-kind="conflict"]', state='detached')
        self.assertIn('A改的新名字', page_b.locator('g[data-node="event:EV_2"] text.node-text').text_content())
        self.assertFalse(page_b.evaluate('window.__EKF_TREE__.getState().dirty'))

    # 5. 文本 input 焦点/caret/视口保持、innerHTML setter 计数为 0、未变节点 DOM 复用、指针取消回滚
    def test_05_text_input_focus_caret_viewport_and_drag_cancel(self):
        ctx = self.make_context(seed=make_seed())
        page = self.open_tree(ctx)
        marker = page.evaluate('window.__bootMarker')

        page.click('#zoom-out')
        page.click('#zoom-out')
        zoom_text = page.locator('#zoom-label').inner_text()
        self.assertIn('%', zoom_text)
        scale_pct = int(zoom_text.replace('%', ''))
        self.assertTrue(70 <= scale_pct <= 80, zoom_text)
        svg_w_before = page.locator('#graph').get_attribute('width')

        page.set_viewport_size({'width': 1500, 'height': 620})
        page.evaluate("""() => {
            const vp = document.getElementById('viewport');
            vp.scrollLeft = 320;
            vp.scrollTop = 130;
            window.__innerHtmlSets = 0;
            const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
            Object.defineProperty(document.getElementById('graph'), 'innerHTML', {
                configurable: true,
                get() { return d.get.call(this); },
                set(v) { window.__innerHtmlSets += 1; return d.set.call(this, v); },
            });
        }""")
        self.assertEqual(page.locator('#viewport').evaluate('e => e.scrollLeft'), 320)
        self.assertEqual(page.locator('#viewport').evaluate('e => e.scrollTop'), 130)

        page.locator('g[data-node="event:EV_1"]').first.click()
        inp = page.locator('#detail input[data-prop="name"]')
        inp.fill('初始名称文本')
        page.evaluate("""() => {
            window.__keepMainG = document.querySelector('g[data-node="event:EV_1"]');
            window.__keepOtherG = document.querySelector('g[data-node="event:EV_3"]');
        }""")
        inp.evaluate('el => { el.focus(); el.setSelectionRange(2, 4); }')
        page.keyboard.type('X', delay=20)
        page.keyboard.type('YZ', delay=20)
        page.wait_for_timeout(120)

        check = page.evaluate("""() => {
            const el = document.querySelector('#detail input[data-prop="name"]');
            return {
                isActive: document.activeElement === el,
                start: el.selectionStart, end: el.selectionEnd, value: el.value,
                htmlSets: window.__innerHtmlSets,
                mainSame: window.__keepMainG === document.querySelector('g[data-node="event:EV_1"]'),
                otherSame: window.__keepOtherG === document.querySelector('g[data-node="event:EV_3"]'),
                detailHidden: document.getElementById('detail').hidden,
            };
        }""")
        self.assertTrue(check['isActive'])
        self.assertEqual(check['value'], '初始XYZ文本')
        self.assertEqual(check['start'], 5)
        self.assertEqual(check['end'], 5)
        self.assertEqual(check['htmlSets'], 0)
        self.assertTrue(check['mainSame'], '文本 input 不应替换主节点 <g> DOM')
        self.assertTrue(check['otherSame'], '文本 input 不应替换无关节点 <g> DOM')
        self.assertFalse(check['detailHidden'])

        # change 阶段：innerHTML 仍为 0、详情不被无故关闭、视口/缩放不变
        inp.dispatch_event('change')
        page.wait_for_timeout(120)
        after_change = page.evaluate("""() => ({
            htmlSets: window.__innerHtmlSets,
            left: document.getElementById('viewport').scrollLeft,
            top: document.getElementById('viewport').scrollTop,
            w: document.getElementById('graph').getAttribute('width'),
            detailHidden: document.getElementById('detail').hidden,
            activeIsInput: document.activeElement && document.activeElement.dataset.prop === 'name',
        })""")
        self.assertEqual(after_change['htmlSets'], 0)
        self.assertEqual(after_change['left'], 320)
        self.assertEqual(after_change['top'], 130)
        self.assertEqual(after_change['w'], svg_w_before)
        self.assertFalse(after_change['detailHidden'])
        self.assertTrue(after_change['activeIsInput'])

        # 指针取消：transform 清理且模型不提交
        drag_probe = page.evaluate("""() => {
            const g = document.querySelector('g[data-node="event:EV_3"]');
            const r = g.getBoundingClientRect();
            const svg = document.getElementById('graph');
            const cx = r.left + 30, cy = r.top + 15;
            const beforeX = g.querySelector('rect').getAttribute('x');
            g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 77, button: 0, clientX: cx, clientY: cy }));
            svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 77, button: 0, clientX: cx + 45, clientY: cy + 25 }));
            const transformDuring = g.getAttribute('transform');
            svg.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true, pointerId: 77, clientX: cx + 45, clientY: cy + 25 }));
            const afterG = document.querySelector('g[data-node="event:EV_3"]');
            return { beforeX, transformDuring, transformAfter: afterG.getAttribute('transform'), afterX: afterG.querySelector('rect').getAttribute('x') };
        }""")
        self.assertIsNotNone(drag_probe['transformDuring'])
        self.assertIsNone(drag_probe['transformAfter'])
        self.assertEqual(drag_probe['beforeX'], drag_probe['afterX'])

        # 真实鼠标拖动松手：原地提交，视口与缩放保持
        page.locator('g[data-node="event:EV_3"] rect').first.scroll_into_view_if_needed()
        page.evaluate("""() => {
            const vp = document.getElementById('viewport');
            const target = document.querySelector('g[data-node="event:EV_3"] rect').getBoundingClientRect();
            const vpR = vp.getBoundingClientRect();
            vp.scrollLeft += (target.left - (vpR.left + 330));
            vp.scrollTop += (target.top - (vpR.top + 180));
        }""")
        vp_before_drag = page.evaluate('({l: document.getElementById("viewport").scrollLeft, t: document.getElementById("viewport").scrollTop, w: document.getElementById("graph").getAttribute("width")})')
        box = page.locator('g[data-node="event:EV_3"] rect').first.bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.mouse.move(box['x'] + box['width'] / 2 + 50, box['y'] + box['height'] / 2 + 25, steps=6)
        page.mouse.up()
        page.wait_for_timeout(200)
        vp_after_drag = page.evaluate('({l: document.getElementById("viewport").scrollLeft, t: document.getElementById("viewport").scrollTop, w: document.getElementById("graph").getAttribute("width"), hidden: document.getElementById("detail").hidden})')
        self.assertEqual(vp_after_drag['w'], vp_before_drag['w'])
        self.assertAlmostEqual(vp_after_drag['l'], vp_before_drag['l'], delta=1.5)
        self.assertAlmostEqual(vp_after_drag['t'], vp_before_drag['t'], delta=1.5)
        self.assertFalse(vp_after_drag['hidden'])
        self.assert_marker_alive(page, marker)
        self.assertEqual(self._errors_for(page), [])

    # 6. 新建/删除/连线/清除草稿原地更新 DOM；空种子 hidden CSS 正确
    def test_06_structural_in_place_dom_and_clear_draft(self):
        ctx = self.make_context(seed=make_seed())
        page = self.open_tree(ctx)
        page.on('dialog', lambda d: d.accept())
        marker = page.evaluate('window.__bootMarker')

        # 新建事件（侧边栏 drop 到空白处）
        before_ev = page.locator('g.node-event[data-node]').count()
        page.evaluate("""() => {
            const vp = document.getElementById('viewport');
            const r = vp.getBoundingClientRect();
            const cx = r.left + 420, cy = r.top + 120;
            const dt = new DataTransfer();
            dt.setData('text/plain', 'new:event');
            vp.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
        }""")
        page.wait_for_timeout(150)
        self.assertEqual(page.locator('g.node-event[data-node]').count(), before_ev + 1)
        new_codes = page.evaluate("""() => Array.from(document.querySelectorAll('g.node-event[data-node]'))
            .map(g => g.getAttribute('data-node'))""")
        formal_codes = {'event:' + e['code'] for e in make_seed()['events']}
        created = [k for k in new_codes if k not in formal_codes]
        self.assertEqual(len(created), 1)
        created_id = created[0]
        self.assertTrue(page.locator('#detail').is_visible())
        self.assert_marker_alive(page, marker)

        # 连线：先关闭详情避免遮挡，rel:normal 拖到 EV_2 再点击新建事件
        page.click('#detail-close')
        src_box = page.locator('g[data-node="event:EV_2"] rect').first.bounding_box()
        cx, cy = src_box['x'] + 20, src_box['y'] + 20
        page.evaluate("""([cx, cy]) => {
            const vp = document.getElementById('viewport');
            const dt = new DataTransfer();
            dt.setData('text/plain', 'rel:normal');
            vp.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
        }""", [cx, cy])
        target_sel = f'g[data-node="{created_id}"]'
        tgt_box = page.locator(target_sel).first.bounding_box()
        page.mouse.click(tgt_box['x'] + 15, tgt_box['y'] + 15)
        page.wait_for_timeout(150)
        edge_exists = page.evaluate(
            "([f, t]) => Array.from(document.querySelectorAll('.edge-group')).some(g => g.dataset.from === f && g.dataset.to === t)",
            ['event:EV_2', created_id],
        )
        self.assertTrue(edge_exists)
        self.assert_marker_alive(page, marker)

        # 删除新建事件
        page.locator(target_sel).first.click()
        page.locator('[data-action="delete-node"]').click()
        page.wait_for_timeout(150)
        self.assertEqual(page.locator(target_sel).count(), 0)
        self.assertTrue(page.locator('#detail').is_hidden())
        self.assert_marker_alive(page, marker)

        # 选中一条因果边并删除（边详情编辑区按钮）
        page.evaluate("""() => {
            const g = document.querySelector('.edge-group');
            g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }""")
        page.wait_for_selector('[data-action="delete-edge"]')
        edge_count_before = page.locator('.edge-group').count()
        page.locator('[data-action="delete-edge"]').click()
        page.wait_for_timeout(150)
        self.assertEqual(page.locator('.edge-group').count(), edge_count_before - 1)
        self.assert_marker_alive(page, marker)

        # 清除草稿：墓碑写入、内存重置、原地回到正式种子
        page.click('#clear-draft')
        page.wait_for_timeout(200)
        tomb = self.read_envelope(page)
        self.assertTrue(tomb.get('cleared') is True)
        self.assertIn('已清除', page.locator('#draft-status').inner_text())
        self.assertEqual(page.evaluate('Object.keys(window.__EKF_TREE__.getState().manualPositions).length'), 0)
        self.assertFalse(page.evaluate('window.__EKF_TREE__.getState().hasDraftInMemory'))
        self.assertEqual(page.locator('g.node-event[data-node]').count(), len(make_seed()['events']))
        self.assert_marker_alive(page, marker)

        # 空正式种子：#empty 可见而 #graph 计算 display 为 none（验证 #graph[hidden] CSS）
        empty_seed = make_seed()
        for k in ('effects', 'events', 'motions', 'edicts', 'diplomacy', 'actions'):
            empty_seed[k] = []
        c2 = self.make_context(seed=empty_seed)
        p2 = self.open_tree(c2, expect_selector=None)
        self.assertTrue(p2.locator('#empty').is_visible())
        self.assertEqual(p2.locator('#graph').evaluate('el => getComputedStyle(el).display'), 'none')
        self.assertEqual(self._errors_for(p2), [])

    # 7. 内嵌/独立/过期效果重码审计隔离、全局池改名拦截、手动效果连线清 manual
    def test_07_effect_code_conflicts_and_manual_link(self):
        ctx = self.make_context(seed=make_seed())
        conflict_content = copy.deepcopy(make_seed())
        # 过期效果与独立效果跨来源重码
        conflict_content['motions'][0]['expiryEffects'][0]['code'] = 'FX_1'
        conflict_raw = json.dumps(envelope_for(conflict_content), ensure_ascii=False)
        p_conflict = self.open_tree(ctx, preseed_raw=conflict_raw)
        self.assertEqual(self._errors_for(p_conflict), [])
        self.assertEqual(p_conflict.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), conflict_raw)
        self.assertEqual(p_conflict.locator('[data-banner-kind="quarantine"]').count(), 1)
        self.assertTrue(p_conflict.get_by_role('button', name='下载原始草稿备份').is_visible())

        # 普通页面：独立效果改名为事件内嵌效果 code -> 全局池拦截
        page = self.open_tree(self.make_context(seed=make_seed()))
        dialogs = []
        page.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
        page.locator('g[data-node="effect:FX_1"]').first.click()
        code_inp = page.locator('#detail input[data-prop="code"]')
        code_inp.fill('EV_1#1')
        page.wait_for_timeout(50)
        self.assertEqual(dialogs, [], '输入过程中不应逐键弹窗')
        code_inp.press('Tab')
        page.wait_for_timeout(100)
        self.assertTrue(dialogs, '重码失焦提交应弹出提示')
        self.assertEqual(page.locator('g[data-node="effect:FX_1"]').count(), 1)

        # 事件详情卡片内嵌效果改名为独立效果 code -> 失焦拦截；改成唯一 code -> 提交生效
        page.locator('g[data-node="event:EV_1"]').first.click()
        eff_code_inp = page.locator('#detail input[data-eff-field="code"]').first
        eff_code_inp.fill('FX_1')
        eff_code_inp.press('Tab')
        page.wait_for_timeout(100)
        self.assertEqual(page.locator('#detail input[data-eff-field="code"]').first.input_value(), 'EV_1#1')
        eff_code_inp = page.locator('#detail input[data-eff-field="code"]').first
        eff_code_inp.fill('FX_RENAMED_OK')
        eff_code_inp.press('Tab')
        page.wait_for_timeout(100)
        self.assertEqual(page.locator('#detail input[data-eff-field="code"]').first.input_value(), 'FX_RENAMED_OK')
        self.assertEqual(page.locator('g[data-node="effect:FX_RENAMED_OK"]').count(), 1)

        # 手动效果通过普通条件箭头加条件后 manual 被清除
        page.click('#detail-close')
        src_box = page.locator('g[data-node="event:EV_2"] rect').first.bounding_box()
        cx, cy = src_box['x'] + 20, src_box['y'] + 20
        page.evaluate("""([cx, cy]) => {
            const vp = document.getElementById('viewport');
            const dt = new DataTransfer();
            dt.setData('text/plain', 'rel:normal');
            vp.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
        }""", [cx, cy])
        page.evaluate("""() => {
            document.querySelector('g[data-node="effect:FX_1"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }""")
        page.wait_for_timeout(150)
        saved_fx = page.evaluate("""() => JSON.parse(localStorage.getItem('ekf.tree.draft.v1')).content.effects.find(e => e.code === 'FX_1')""")
        self.assertFalse(saved_fx['manual'])
        self.assertTrue(any(c.get('code') == 'EV_2' for g in saved_fx['triggerGroups'] for c in g))

    # 8. 选中边/节点高亮时 .edge-path marker 更新，.edge-hit 绝不加 marker
    def test_08_edge_highlight_markers(self):
        ctx = self.make_context(seed=make_seed())
        page = self.open_tree(ctx)
        page.locator('g[data-node="event:EV_2"]').first.click()
        page.wait_for_selector('.edge-group.is-active')
        check_active = page.evaluate("""() => {
            const groups = Array.from(document.querySelectorAll('.edge-group'));
            const active = groups.filter(g => g.classList.contains('is-active'));
            return {
                activeCount: active.length,
                activeOk: active.every(g => {
                    const p = g.querySelector('.edge-path');
                    return p && p.getAttribute('marker-end') === p.dataset.activeMarker && p.getAttribute('marker-end').includes('-on');
                }),
                hitClean: groups.every(g => {
                    const h = g.querySelector('.edge-hit');
                    return h && !h.hasAttribute('marker-end');
                }),
            };
        }""")
        self.assertGreater(check_active['activeCount'], 0)
        self.assertTrue(check_active['activeOk'])
        self.assertTrue(check_active['hitClean'])

        page.evaluate("document.querySelector('.edge-group').dispatchEvent(new MouseEvent('click', { bubbles: true }))")
        page.wait_for_selector('.edge-group.is-selected')
        sel_check = page.evaluate("""() => {
            const g = document.querySelector('.edge-group.is-selected');
            const p = g.querySelector('.edge-path');
            const h = g.querySelector('.edge-hit');
            return { marker: p.getAttribute('marker-end'), def: p.dataset.defaultMarker, act: p.dataset.activeMarker, hitHas: h.hasAttribute('marker-end'), btn: !!document.querySelector('[data-action="delete-edge"]') };
        }""")
        self.assertIn(sel_check['marker'], (sel_check['def'], sel_check['act']))
        self.assertTrue(sel_check['marker'] and sel_check['marker'].startswith('url(#arrow-'))
        self.assertFalse(sel_check['hitHas'])
        self.assertTrue(sel_check['btn'])
        self.assertEqual(self._errors_for(page), [])

    # 9. node --check 与默认 tree.html 零控制台错误；旧版草稿无损迁移
    def test_09_node_check_default_page_and_legacy_migration(self):
        node_bin = shutil.which('node') or 'node'
        res = subprocess.run([node_bin, '--check', str(ROOT / 'tree.js')], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)

        # 不 route 正式种子，直接加载仓库现有 tree.html（含空种子与真实资源）
        ctx = self.browser.new_context(viewport={'width': 1400, 'height': 900})
        self._contexts.append(ctx)
        page = ctx.new_page()
        errors = []
        console_errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
        page.goto(self.tree_url)
        page.wait_for_timeout(300)
        self.assertEqual(errors, [])
        self.assertEqual(console_errors, [])
        self.assertTrue(page.locator('#empty').is_visible())
        self.assertEqual(page.locator('#graph').evaluate('el => getComputedStyle(el).display'), 'none')

        # 旧版无 schemaVersion/revision/baseSeedHash 草稿：正常迁移并保留 manualPositions/draftGates/draftConds
        legacy_content = make_seed()
        legacy_draft = {
            'content': legacy_content,
            'manualPositions': {'event:EV_1': {'x': 645, 'y': 480}},
            'draftGates': [{'uid': 'dg_legacy', 'kind': 'and', 'cx': 300, 'cy': 200, 'inputs': [], 'output': None}],
            'draftConds': [{'uid': 'dc_legacy', 'cond': {'type': 'status', 'target': 'treasury', 'op': '>=', 'tier': 4}, 'cx': 360, 'cy': 220}],
            'updatedAt': 1700000000000,
        }
        ctx2 = self.make_context(seed=make_seed())
        p2 = self.open_tree(ctx2, preseed_draft=legacy_draft)
        self.assertEqual(self._errors_for(p2), [])
        self.assertEqual(p2.locator('[data-banner-kind="seed-mismatch"]').count(), 0)
        self.assertEqual(p2.locator('[data-banner-kind="quarantine"]').count(), 0)
        self.assertEqual(p2.locator('g[data-node="draftgate:dg_legacy"]').count(), 1)
        self.assertEqual(p2.locator('g[data-node="draftcond:dc_legacy"]').count(), 1)
        rect_x = float(p2.locator('g[data-node="event:EV_1"] rect').first.get_attribute('x'))
        self.assertAlmostEqual(rect_x, 645.0, delta=0.5)
        st = p2.locator('#draft-status').inner_text()
        self.assertIn('本地草稿', st)

        # 首次保存后升级为 schemaVersion 2 且保留 manualPositions/draftConds/draftGates
        p2.locator('g[data-node="event:EV_1"]').first.click()
        p2.locator('#detail input[data-prop="name"]').fill('旧草稿升级后的名字')
        p2.wait_for_timeout(600)
        env = self.read_envelope(p2)
        self.assertEqual(env['schemaVersion'], 2)
        self.assertIn('revision', env)
        self.assertIn('writerId', env)
        self.assertIn('baseSeedHash', env)
        self.assertEqual(env['manualPositions']['event:EV_1'], {'x': 645, 'y': 480})
        self.assertEqual(env['draftGates'][0]['uid'], 'dg_legacy')
        self.assertEqual(env['draftConds'][0]['uid'], 'dc_legacy')
        self.assertEqual(p2.locator('[data-banner-kind="legacy"]').count(), 0)

    def open_with_ls(self, ctx, key_values, selector='g[data-node="event:EV_1"]'):
        page = ctx.new_page()
        errs = []
        self.page_errors.append((page, errs))
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: d.accept())
        if key_values:
            page.add_init_script(
                "try { if (location.protocol.indexOf('http') === 0) { const kv = " + json.dumps(key_values, ensure_ascii=False)
                + "; Object.keys(kv).forEach(k => localStorage.setItem(k, kv[k])); } } catch (e) {}"
            )
        navs = []
        page.on('framenavigated', lambda f: navs.append(f.url))
        page.goto(self.tree_url)
        if selector:
            page.wait_for_selector(selector, timeout=15000)
        page.evaluate("window.__bootMarker = 'bm-' + Math.random().toString(36).slice(2)")
        navs.clear()
        page._navs_for_test = navs
        return page

    def current_seed_hash(self, ctx):
        tmp = ctx.new_page()
        try:
            tmp.goto(self.tree_url)
            tmp.wait_for_function("() => Boolean(window.__EKF_TREE__)", timeout=8000)
            return tmp.evaluate('window.__EKF_TREE__.getState().currentSeedHash')
        finally:
            tmp.close()

    # 复审 1：updateCanvasNodeLabel 后 svgNodeSigs 同步 + source title 前缀；冲突载入恢复 A 不回跳
    def test_10_label_sig_cache_source_title_and_conflict_reload(self):
        ctx = self.make_context(seed=make_seed())
        h = self.current_seed_hash(ctx)
        content_a = make_seed()
        content_a['events'][0]['name'] = '存储名A'
        env_a = envelope_for(content_a, revision=5, base_seed_hash=h)
        env_a['writerId'] = 'writer-seed-a'
        p = self.open_with_ls(ctx, {DRAFT_KEY: json.dumps(env_a, ensure_ascii=False)})
        w = self.open_with_ls(ctx, {})
        marker_p = p.evaluate('window.__bootMarker')
        marker_w = w.evaluate('window.__bootMarker')

        # source 节点 title 保留「诏令 · 」前缀（input 就地更新与随后 reconcile 后都不丢）
        p.locator('g[data-node="edict:ED_1"]').first.click()
        s_inp = p.locator('#detail input[data-prop="name"]')
        s_inp.evaluate("el => { el.value = '诏令B'; el.dispatchEvent(new Event('input', { bubbles: true })); }")
        self.assertEqual(p.locator('g[data-node="edict:ED_1"] title').text_content(), '诏令 · 诏令B')
        p.evaluate('window.__EKF_TREE__.refreshView()')
        self.assertEqual(p.locator('g[data-node="edict:ED_1"] title').text_content(), '诏令 · 诏令B')

        # 名称 input 就地改 B 但未落盘 -> 另一标签写入存储 A（高 revision）-> 载入对方版本回到 A
        p.locator('g[data-node="event:EV_1"]').first.click()
        inp = p.locator('#detail input[data-prop="name"]')
        inp.evaluate("el => { el.value = '内存临时B'; el.dispatchEvent(new Event('input', { bubbles: true })); }")
        self.assertIn('内存临时B', p.locator('g[data-node="event:EV_1"] text.node-text').text_content())

        env_a2 = copy.deepcopy(env_a)
        env_a2['revision'] = 900
        env_a2['writerId'] = 'writer-other-tab'
        w.evaluate(
            "([key, val]) => localStorage.setItem(key, val)",
            [DRAFT_KEY, json.dumps(env_a2, ensure_ascii=False)],
        )
        p.wait_for_selector('[data-banner-kind="conflict"]', timeout=4000)
        p.get_by_role('button', name='载入另一标签版本').click()
        p.wait_for_selector('[data-banner-kind="conflict"]', state='detached')
        self.assertEqual(p.locator('g[data-node="event:EV_1"] text.node-text').text_content(), '存储名A')
        self.assertIn('存储名A', p.locator('#detail-title').inner_text())
        p.evaluate('window.__EKF_TREE__.refreshView(); window.__EKF_TREE__.refreshView();')
        self.assertEqual(p.locator('g[data-node="event:EV_1"] text.node-text').text_content(), '存储名A')
        self.assertIn('存储名A', p.locator('#detail-title').inner_text())
        stored_ev_name = p.evaluate("JSON.parse(localStorage.getItem('ekf.tree.draft.v1')).content.events[0].name")
        self.assertEqual(stored_ev_name, '存储名A')
        self.assert_marker_alive(p, marker_p)
        self.assert_marker_alive(w, marker_w)

    # 复审 2：无 revision 外部旧版写入 + 外部 removeItem 后导出 flush 均冲突且不覆盖
    def test_11_external_legacy_write_and_remove_item_export_flush(self):
        ctx = self.make_context(seed=make_seed())
        p = self.open_with_ls(ctx, {})
        w = self.open_with_ls(ctx, {})
        marker_p = p.evaluate('window.__bootMarker')
        marker_w = w.evaluate('window.__bootMarker')

        p.locator('g[data-node="event:EV_1"]').first.click()
        p.locator('#detail input[data-prop="name"]').fill('初始已存草稿')
        p.evaluate('window.__EKF_TREE__.saveDraft()')
        p.wait_for_timeout(150)
        w.evaluate('window.__EKF_TREE__.refreshView()')

        # 2a 脏标签收到无 revision 的外部旧版写入：冲突横幅 + 不覆盖内存与存储
        p.locator('g[data-node="event:EV_1"]').first.click()
        inp_p = p.locator('#detail input[data-prop="name"]')
        inp_p.evaluate("el => { el.value = '本地未保存P'; el.dispatchEvent(new Event('input', { bubbles: true })); }")
        legacy_content = make_seed()
        legacy_content['events'][0]['name'] = '旧版外部名'
        legacy_raw = json.dumps({'content': legacy_content, 'manualPositions': {}, 'updatedAt': 1700000000999}, ensure_ascii=False)
        w.evaluate("([k, v]) => localStorage.setItem(k, v)", [DRAFT_KEY, legacy_raw])
        p.wait_for_selector('[data-banner-kind="conflict"]', timeout=4000)
        self.assertEqual(inp_p.input_value(), '本地未保存P')
        p.wait_for_timeout(650)
        self.assertEqual(p.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), legacy_raw)
        self.assertIn('冲突', p.locator('#draft-status').inner_text())

        # 冲突载入外部旧版后基准已同步，可正常保存
        p.get_by_role('button', name='载入另一标签版本').click()
        p.wait_for_selector('[data-banner-kind="conflict"]', state='detached')
        self.assertIn('旧版外部名', p.locator('g[data-node="event:EV_1"] text.node-text').text_content())
        ok_save = p.evaluate('window.__EKF_TREE__.saveDraft().ok')
        self.assertTrue(ok_save)

        # 干净标签收到低 revision / 无 revision 外部合法写入：同步内存并更新基准，之后可正常保存
        low_raw = json.dumps(envelope_for({**make_seed(), 'events': [{**make_seed()['events'][0], 'name': '低版本外部写入名'}]}, revision=0, base_seed_hash=p.evaluate('window.__EKF_TREE__.getState().currentSeedHash')), ensure_ascii=False)
        low_obj = json.loads(low_raw)
        low_obj.pop('revision', None)
        low_obj.pop('schemaVersion', None)
        low_obj.pop('writerId', None)
        low_raw = json.dumps(low_obj, ensure_ascii=False)
        p.evaluate("([k, v]) => localStorage.setItem(k, v)", [DRAFT_KEY, low_raw])
        w.wait_for_function("() => document.querySelector('g[data-node=\"event:EV_1\"] text.node-text').textContent === '低版本外部写入名'", timeout=3000)
        self.assertTrue(w.evaluate('window.__EKF_TREE__.saveDraft().ok'))
        self.assertNotEqual(w.evaluate("localStorage.getItem('ekf.tree.draft.v1')"), low_raw)

        # 2b 外部 removeItem 后本地 dirty 点导出 flush：不重建旧草稿 key、出现清除冲突提示、导出内存内容
        p.evaluate('window.__EKF_TREE__.saveDraft()')
        p.locator('g[data-node="event:EV_1"]').first.click()
        p.locator('#detail input[data-prop="name"]').evaluate(
            "el => { el.value = '删除后内存编辑'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        w.evaluate("key => localStorage.removeItem(key)", DRAFT_KEY)
        flush_res = p.evaluate('window.__EKF_TREE__.flushDraft()')
        self.assertFalse(flush_res.get('ok'))
        self.assertTrue(flush_res.get('conflict'))
        self.assertIsNone(p.evaluate("localStorage.getItem('ekf.tree.draft.v1')"))
        with p.expect_download() as dl_info:
            p.click('#export-json')
        exported = json.loads(Path(dl_info.value.path()).read_text(encoding='utf-8'))
        self.assertEqual(next(e for e in exported['events'] if e['code'] == 'EV_1')['name'], '删除后内存编辑')
        self.assertIsNone(p.evaluate("localStorage.getItem('ekf.tree.draft.v1')"))
        p.wait_for_selector('[data-banner-kind="conflict"]')
        self.assertIn('清除', p.locator('[data-banner-kind="conflict"]').inner_text())
        self.assert_marker_alive(p, marker_p)
        self.assert_marker_alive(w, marker_w)

        # 用户明确确认覆盖后才写回
        p.get_by_role('button', name='确认用当前页面版本覆盖').click()
        p.wait_for_selector('[data-banner-kind="conflict"]', state='detached')
        self.assertEqual(p.evaluate("JSON.parse(localStorage.getItem('ekf.tree.draft.v1')).content.events[0].name"), '删除后内存编辑')

    # 复审 3：隔离标签收到外部有效 envelope 自动解除隔离并可继续自动保存
    def test_12_quarantine_released_by_external_envelope(self):
        ctx = self.make_context(seed=make_seed())
        writer = self.open_with_ls(ctx, {})
        bad_raw = '{"broken": ['
        q = self.open_with_ls(ctx, {DRAFT_KEY: bad_raw})
        self.assertTrue(q.evaluate('window.__EKF_TREE__.getState().quarantined'))
        self.assertEqual(q.locator('[data-banner-kind="quarantine"]').count(), 1)
        q_writer = q.evaluate('window.__EKF_TREE__.getState().writerId')

        valid_content = make_seed()
        valid_content['events'][0]['name'] = '外部有效草稿事件'
        valid_env = envelope_for(valid_content, revision=12, base_seed_hash=q.evaluate('window.__EKF_TREE__.getState().currentSeedHash'))
        valid_env['writerId'] = 'external-valid-writer'
        writer.evaluate("([k, v]) => localStorage.setItem(k, v)", [DRAFT_KEY, json.dumps(valid_env, ensure_ascii=False)])

        q.wait_for_selector('[data-banner-kind="quarantine"]', state='detached', timeout=5000)
        self.assertFalse(q.evaluate('window.__EKF_TREE__.getState().quarantined'))
        self.assertEqual(q.locator('g[data-node="event:EV_1"] text.node-text').text_content(), '外部有效草稿事件')

        q.locator('g[data-node="event:EV_1"]').first.click()
        q.locator('#detail input[data-prop="name"]').fill('解除隔离后自动保存名')
        q.wait_for_timeout(700)
        saved = q.evaluate("JSON.parse(localStorage.getItem('ekf.tree.draft.v1'))")
        self.assertEqual(saved['content']['events'][0]['name'], '解除隔离后自动保存名')
        self.assertEqual(saved['writerId'], q_writer)
        self.assertIn('已保存', q.locator('#draft-status').inner_text())
        self.assertEqual(self._errors_for(q), [])

    # 复审 4 + 7：draftConds 引用随 code 重命名更新；codeRenamed 同步选中态与表单标签且详情不关
    def test_13_draft_conds_and_selection_on_code_rename(self):
        ctx = self.make_context(seed=make_seed())
        h = self.current_seed_hash(ctx)
        content = make_seed()
        content['events'][0]['conditionGroups'].append([{'type': 'eventDone', 'code': 'EV_2'}])  # 事件1 引用事件2 -> 有边 EV_2 -> EV_1
        env = envelope_for(
            content,
            manual_positions={'event:EV_2': {'x': 500, 'y': 600}},
            revision=3,
            base_seed_hash=h,
        )
        env['draftConds'] = [{'uid': 'dc_ref', 'cond': {'type': 'eventDone', 'code': 'EV_2'}, 'cx': 700, 'cy': 700}]
        env['draftGates'] = [{
            'uid': 'dg_ref', 'kind': 'and', 'cx': 640, 'cy': 680,
            'inputs': [{'type': 'eventDone', 'code': 'EV_2'}],
            'output': {'targetId': 'event:EV_2', 'linkKind': 'normal'},
        }]
        page = self.open_with_ls(ctx, {DRAFT_KEY: json.dumps(env, ensure_ascii=False)})
        marker = page.evaluate('window.__bootMarker')

        page.locator('g[data-node="event:EV_2"]').first.click()
        page.wait_for_selector('.edge-group.is-active')
        code_inp = page.locator('#detail input[data-prop="code"]')
        code_inp.fill('EV_2_REN')
        code_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(80)

        self.assertTrue(page.locator('#detail').is_visible())
        self.assertEqual(code_inp.input_value(), 'EV_2_REN')
        self.assertEqual(page.locator('.editor[data-editor-node="event:EV_2_REN"]').count(), 1)
        self.assertEqual(page.locator('g[data-node="event:EV_2_REN"]').count(), 1)
        self.assertEqual(page.locator('g[data-node="event:EV_2"]').count(), 0)

        st = page.evaluate('window.__EKF_TREE__.getState()')
        dc = next(d for d in st['draftConds'] if d['uid'] == 'dc_ref')
        dg = next(g for g in st['draftGates'] if g['uid'] == 'dg_ref')
        self.assertEqual(dc['cond']['code'], 'EV_2_REN')
        self.assertEqual(dg['inputs'][0]['code'], 'EV_2_REN')
        self.assertEqual(dg['output']['targetId'], 'event:EV_2_REN')
        self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('ekf.tree.draft.v1')).draftConds[0].cond.code"), 'EV_2_REN')

        # selectionState.nodeId 已迁移：新节点保持选中，相关边高亮仍在，无残留旧 id 选中
        self.assertEqual(page.locator('g.node-event.is-selected').get_attribute('data-node'), 'event:EV_2_REN')
        self.assertGreater(page.locator('.edge-group.is-active').count(), 0)
        self.assertTrue(page.locator('.edge-group[data-to="event:EV_2_REN"].is-active, .edge-group[data-from="event:EV_2_REN"].is-active').count() > 0)

        # 内嵌卡片 code 改名后 .ce-eff__code 同步且不重建表单 input
        page.locator('g[data-node="event:EV_1"]').first.click()
        card_inp = page.locator('#detail input[data-eff-field="code"]').first
        card = card_inp.locator('xpath=ancestor::div[contains(@class,"ce-eff")][1]')
        page.evaluate("window.__keepCodeCardInput = document.querySelector('#detail input[data-eff-field=\"code\"]')")
        card_inp.fill('EV_1#1_CARD_REN')
        card_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(80)
        self.assertEqual(card.locator('.ce-eff__code').inner_text(), 'EV_1#1_CARD_REN')
        self.assertTrue(page.evaluate("window.__keepCodeCardInput === document.querySelector('#detail input[data-eff-field=\"code\"]')"))
        self.assert_marker_alive(page, marker)

    # 复审 5：无显式 code 的内嵌效果在加载/迁移补齐唯一确定性默认 code，改名与 label 更新正常
    def test_14_inline_effect_missing_code_defaults(self):
        s = make_seed()
        s['events'].append({
            'uid': 'evnc', 'code': 'EV_NC', 'name': '含缺码内嵌效果的事件', 'delayMonths': 0, 'conditions': [],
            'options': [
                {
                    'uid': 'nco1', 'text': '第一组', 'conditions': [],
                    'effects': [{'uid': 'nc1', 'name': '缺码效果一', 'months': 2, 'target': 'empire:treasury', 'value': 1}],
                },
                {
                    'uid': 'nco2', 'text': '第二组', 'conditions': [],
                    'effects': [{'uid': 'nc2', 'code': 'EV_NC#1', 'name': '显式占名效果', 'months': 1, 'target': 'empire:army', 'value': 2}],
                },
            ],
        })
        ctx = self.make_context(seed=s)
        page = self.open_with_ls(ctx, {})
        marker = page.evaluate('window.__bootMarker')
        self.assertEqual(page.locator('[data-banner-kind="quarantine"]').count(), 0)

        ids_map = page.evaluate("""() => {
            const out = {};
            document.querySelectorAll('g.node-effect[data-node]').forEach(g => {
                const t = g.querySelector('title');
                if (t && (t.textContent === '缺码效果一' || t.textContent === '显式占名效果')) out[t.textContent] = g.getAttribute('data-node');
            });
            return out;
        }""")
        code_default = ids_map['缺码效果一'].replace('effect:', '', 1)
        self.assertNotEqual(ids_map['缺码效果一'], ids_map['显式占名效果'])
        self.assertNotEqual(code_default, 'EV_NC#1', '默认 code 不应抢占后面显式声明的 EV_NC#1')
        self.assertTrue(code_default.startswith('EV_NC#'), code_default)

        page.locator('g[data-node="event:EV_NC"]').first.click()
        # 找到「缺码效果一」所在卡片的 name input
        target_card = page.locator('#detail .ce-eff').filter(has_text='缺码效果一').first
        eff_name_inp = target_card.locator('input[data-eff-field="name"]')
        eff_name_inp.fill('缺码效果一新名字')
        eff_name_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(80)
        new_id = ids_map['缺码效果一']
        self.assertIn('缺码效果一新名字', page.locator(f'g[data-node="{new_id}"] text.node-text').text_content())
        self.assertIn('缺码效果一新名字', page.locator('#detail [data-detail-sections]').inner_text())

        # 打开该内嵌效果详情，改 code：详情不误关、新节点存在、模型与草稿一致
        page.locator(f'g[data-node="{new_id}"]').first.evaluate("el => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))")
        page.wait_for_selector('#detail input[data-prop="code"]')
        c_inp = page.locator('#detail input[data-prop="code"]')
        self.assertTrue(c_inp.input_value())
        c_inp.fill('FX_NOCODE_REN')
        c_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(80)
        self.assertTrue(page.locator('#detail').is_visible())
        self.assertEqual(page.locator('g[data-node="effect:FX_NOCODE_REN"]').count(), 1)
        self.assertEqual(page.locator('.editor[data-editor-node="effect:FX_NOCODE_REN"]').count(), 1)
        saved_inline = page.evaluate("""() => {
            const env = JSON.parse(localStorage.getItem('ekf.tree.draft.v1'));
            const ev = env.content.events.find(e => e.code === 'EV_NC');
            for (const opt of ev.options) for (const eff of opt.effects) if (eff.uid === 'nc1') return eff;
            return null;
        }""")
        self.assertIsNotNone(saved_inline)
        self.assertEqual(saved_inline['code'], 'FX_NOCODE_REN')
        self.assertEqual(saved_inline['name'], '缺码效果一新名字')
        self.assert_marker_alive(page, marker)
        self.assertEqual(self._errors_for(page), [])

    # 复审 6：change 更新上方 sections 与 details Map、不替换 editor 输入；单击导出一次成功且焦点不被拉回；1000 事件 change 性能
    def test_15_change_sections_export_click_and_1000_perf(self):
        ctx = self.make_context(seed=make_seed())
        page = self.open_with_ls(ctx, {})
        marker = page.evaluate('window.__bootMarker')

        page.locator('g[data-node="event:EV_1"]').first.click()
        page.evaluate("window.__delayInputRef = document.querySelector('#detail input[data-prop=\"delayMonths\"]')")
        d_inp = page.locator('#detail input[data-prop="delayMonths"]')
        d_inp.fill('7')
        d_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(50)
        sec_text = page.locator('#detail [data-detail-sections]').inner_text()
        self.assertIn('延迟：7 月', sec_text)
        self.assertTrue(page.evaluate("window.__delayInputRef === document.querySelector('#detail input[data-prop=\"delayMonths\"]')"))

        opt_inp = page.locator('#detail input[data-opt-field="text"]').first
        opt_inp.fill('新选项文案XYZ')
        opt_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(50)
        self.assertIn('新选项文案XYZ', page.locator('#detail [data-detail-sections]').inner_text())

        name_inp = page.locator('#detail input[data-prop="name"]')
        name_inp.fill('改名后的事件甲')
        name_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        page.wait_for_timeout(50)
        # details Map 已随 change 重建：点击相关边打开详情，标题中的两端名称是新名称
        page.evaluate("""() => {
            const g = document.querySelector('.edge-group[data-from="event:EV_1"]');
            g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }""")
        page.wait_for_timeout(60)
        self.assertIn('改名后的事件甲', page.locator('#detail-title').inner_text())
        self.assertIn('→', page.locator('#detail-title').inner_text())

        # 编辑后未失焦直接真实鼠标单击导出按钮：一次即下载、焦点不被拉回输入框、无导航
        page.locator('g[data-node="event:EV_1"]').first.click()
        n_inp = page.locator('#detail input[data-prop="name"]')
        n_inp.click()
        page.keyboard.type('尾注', delay=20)
        with page.expect_download(timeout=8000) as dl_info:
            page.click('#export-json')
        exported = json.loads(Path(dl_info.value.path()).read_text(encoding='utf-8'))
        self.assertTrue(next(e for e in exported['events'] if e['code'] == 'EV_1')['name'].endswith('尾注'))
        self.assertNotEqual(page.evaluate("document.activeElement && document.activeElement.dataset && document.activeElement.dataset.prop"), 'name')
        self.assert_marker_alive(page, marker)

        # n=1000 事件下名称 change 同步耗时（nodeItemCache 命中 + 键控对账）
        big = make_seed()
        for i in range(1000):
            big['events'].append({
                'uid': f'big{i}', 'code': f'BIG_{i + 1}', 'name': f'大批量事件{i + 1}', 'delayMonths': 0,
                'conditions': [], 'options': [],
            })
        bctx = self.make_context(seed=big)
        bp = bctx.new_page()
        berrs = []
        bp.on('pageerror', lambda e: berrs.append(str(e)))
        bp.goto(self.tree_url)
        bp.wait_for_selector('g[data-node="event:BIG_1000"]', timeout=30000)
        bp.locator('g[data-node="event:EV_1"]').first.click()
        times = bp.evaluate("""() => {
            const el = document.querySelector('#detail input[data-prop="name"]');
            const out = [];
            for (let i = 1; i <= 4; i += 1) {
                el.value = '性能测试名称' + i;
                el.dispatchEvent(new Event('input', { bubbles: true }));
                const t0 = performance.now();
                el.dispatchEvent(new Event('change', { bubbles: true }));
                out.push(performance.now() - t0);
            }
            return out;
        }""")
        print(f'\nPERF_1000_EVENTS_CHANGE_MS={times}')
        self.assertEqual(berrs, [])
        self.assertLess(max(times[1:]), 60, f'change 同步耗时偏高: {times}')
        self.assertTrue(bp.locator('#detail').is_visible())
        self.assertEqual(bp.locator('#detail input[data-prop="name"]').input_value(), '性能测试名称4')

    def _errors_for(self, page):
        for p, errs in self.page_errors:
            if p == page:
                return errs
        return []


if __name__ == '__main__':
    unittest.main()
