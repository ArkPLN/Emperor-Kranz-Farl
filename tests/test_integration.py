import http.server
import json
import re
import shutil
import tempfile
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'dist'
CHROME = Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


class SeedRoundTripIntegrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        cls.httpd.daemon_threads = True
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        cls.pw = sync_playwright().start()
        options = {"headless": True}
        if CHROME.exists():
            options["executable_path"] = str(CHROME)
        cls.browser = cls.pw.chromium.launch(**options)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=2)

    @staticmethod
    def parse_seed_js(text):
        match = re.search(r"window\.__EKF_CONTENT__\s*=\s*(\{.*\})\s*;", text, re.S)
        if not match:
            raise AssertionError("下载文件不是预期的 ekf-content.js 格式")
        return json.loads(match.group(1))

    def test_offline_entry_points(self):
        with self.browser.new_context(offline=True) as context:
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            for name, ready in [('index', 'document.querySelector(".status")'),
                                ('dev', 'window.__game'), ('tree', 'window.__EKF_TREE__')]:
                page.goto((ROOT / f'{name}.html').as_uri())
                self.assertTrue(page.evaluate(f'Boolean({ready})'), name)
                self.assertTrue(page.evaluate('Boolean(document.querySelector("link[rel=stylesheet]").sheet)'), name)
            self.assertEqual(errors, [])

    def test_workbench_tree_player_closed_loop_without_reload(self):
        errors = []
        ctx_dev = self.browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        dev = ctx_dev.new_page()
        dev.on("pageerror", lambda e: errors.append(f"dev: {e}"))
        dev.goto(f"{self.base}/dev.html", wait_until="networkidle")
        dev.click("#wb-toggle")

        dev.fill("#eff-name", "边境联动丰收")
        dev.fill("#eff-code", "FX_INT_ROUNDTRIP")
        dev.check("#eff-manual")
        dev.locator("#eff-mod-list .mod-target").first.select_option("empire:treasury")
        dev.locator("#eff-mod-list .mod-value").first.fill("7")
        dev.click("#eff-save")

        dev.click('.wb__tab[data-tab="event"]')
        dev.fill("#ev-code", "EV_INT_TRIGGER")
        dev.fill("#ev-name", "收获议决")
        dev.fill("#ev-text", "边境丰收后提交议事会裁夺。")
        dev.locator("#ev-options .ev-eff-value").first.fill("0")
        dev.click("#ev-save")
        self.assertEqual(errors, [])

        with dev.expect_download() as published_info:
            dev.click("#content-publish")
        published_js = Path(published_info.value.path()).read_text(encoding="utf-8")
        published_seed = self.parse_seed_js(published_js)
        manual_before = next(item for item in published_seed["effects"] if item["code"] == "FX_INT_ROUNDTRIP")
        self.assertTrue(manual_before["manual"])
        self.assertTrue(published_seed["armyTypes"])

        # 在独立发布目录中用真实下载文件替换正式内容。
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        release = shutil.copytree(ROOT, Path(tmp.name) / '离线发布')
        seed = release / 'content' / 'ekf-content.js'
        shutil.copyfile(published_info.value.path(), seed)
        ctx_tree = self.browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        tree = ctx_tree.new_page()
        tree.on("pageerror", lambda e: errors.append(f"tree: {e}"))
        tree.add_init_script("window.__roundTripAlive = (window.__roundTripAlive || 0) + 1")
        navigations = []
        tree.on("framenavigated", lambda frame: navigations.append(frame.url) if frame == tree.main_frame else None)
        tree.goto((release / 'tree.html').as_uri(), wait_until="networkidle")
        tree.wait_for_selector('g[data-node="effect:FX_INT_ROUNDTRIP"]', state="attached")
        self.assertEqual(len(navigations), 1)
        tree.evaluate("window.__roundTripBeforeEdit = window.__roundTripAlive")

        src_box = tree.locator('g[data-node="event:EV_INT_TRIGGER"] rect').first.bounding_box()
        tree.evaluate(
            """([cx, cy]) => {
                const vp = document.getElementById('viewport');
                const dt = new DataTransfer();
                dt.setData('text/plain', 'rel:normal');
                vp.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
            }""",
            [src_box["x"] + 20, src_box["y"] + 20],
        )
        tree.evaluate(
            """() => document.querySelector('g[data-node="effect:FX_INT_ROUNDTRIP"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))"""
        )
        saved_draft = tree.evaluate("JSON.parse(localStorage.getItem('ekf.tree.draft.v1'))")
        linked = next(item for item in saved_draft["content"]["effects"] if item["code"] == "FX_INT_ROUNDTRIP")
        self.assertFalse(linked["manual"])
        self.assertTrue(any(cond.get("code") == "EV_INT_TRIGGER" and cond.get("type") == "eventDone" for group in linked["triggerGroups"] for cond in group))

        # 输入尚未到防抖时间就直接点一次导出：应 flush 最新内存模型且绝不整页重载
        tree.locator('g[data-node="effect:FX_INT_ROUNDTRIP"]').first.click()
        name_input = tree.locator("#detail input[data-prop='name']")
        name_input.fill("边境联动丰收·已核")
        with tree.expect_download(timeout=5000) as exported_info:
            tree.locator("#export-seed").click()
        exported_js = Path(exported_info.value.path()).read_text(encoding="utf-8")
        exported_seed = self.parse_seed_js(exported_js)
        self.assertEqual(tree.evaluate("window.__roundTripAlive"), tree.evaluate("window.__roundTripBeforeEdit"))
        self.assertEqual(len(navigations), 1)

        exported_manual = next(item for item in exported_seed["effects"] if item["code"] == "FX_INT_ROUNDTRIP")
        self.assertFalse(exported_manual["manual"])
        self.assertEqual(exported_manual["name"], "边境联动丰收·已核")
        for key in ("armyTypes", "allyFactions", "armyUnits", "allyUnits"):
            self.assertEqual(exported_seed[key], published_seed[key], f"非编辑器字段 {key} 不应丢失")
        self.assertNotIn("draftGates", exported_seed)
        self.assertNotIn("manualPositions", exported_seed)

        # 玩家入口加载路线图导出的种子：处理触发事件后，刚连接的效果应自动结算
        ctx_player = self.browser.new_context(viewport={"width": 1440, "height": 900})
        shutil.copyfile(exported_info.value.path(), seed)
        player = ctx_player.new_page()
        player.on("pageerror", lambda e: errors.append(f"player: {e}"))
        player.goto((release / 'index.html').as_uri(), wait_until="networkidle")
        player.locator("#status-list").get_by_text("EV_INT_TRIGGER", exact=False).first.wait_for(state="visible")
        player.locator(".event-item").first.click()
        player.wait_for_selector("#event-modal[open]")
        self.assertEqual(player.evaluate("typeof window.__game"), "undefined")
        self.assertFalse(player.evaluate("document.querySelector('#workbench') !== null"))

        player.locator("#ev-modal-options .evm__option:not([disabled])").first.click()
        player.wait_for_function("!document.getElementById('event-modal').open")
        treasury = player.locator('.status[data-id="treasury"]')
        treasury.locator(".status__head").click()
        player.wait_for_timeout(450)
        detail_text = treasury.locator(".status__detail").inner_text()
        self.assertIn("边境联动丰收·已核", detail_text)
        self.assertIn("+7", detail_text)
        self.assertEqual(errors, [])

        ctx_player.close()
        ctx_tree.close()
        ctx_dev.close()

    def test_tree_keyed_parse_scope_and_gate_export_contract(self):
        events = []
        for i in range(120):
            conditions = [] if i == 0 else [[{"type": "eventDone", "code": f"E{i - 1}"}]]
            events.append({
                "uid": f"u{i}",
                "code": f"E{i}",
                "name": f"事件{i}",
                "text": "链式条件测试",
                "conditionGroups": conditions,
                "options": [{"text": "确认", "conditions": [], "effects": []}],
            })
        seed = {
            "format": "ekf-content",
            "version": 1,
            "events": events,
            "effects": [{
                "uid": "m1", "code": "FX_GATE_MANUAL", "name": "门连手动效果", "months": 0,
                "manual": True, "triggered": True, "delayCount": 2, "delayMonth": 4,
                "mods": [{"target": "empire:treasury", "value": 3}],
            }],
            "motions": [], "edicts": [], "diplomacy": [], "actions": [],
            "armyTypes": ["测试兵种"], "allyFactions": [], "armyUnits": [], "allyUnits": [],
        }
        body = "window.__EKF_CONTENT__ = " + json.dumps(seed, ensure_ascii=False) + ";"
        ctx = self.browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        ctx.route(
            "**/content/ekf-content.js",
            lambda route: route.fulfill(status=200, content_type="application/javascript; charset=utf-8", body=body),
        )
        ctx.add_init_script("""
            (() => {
              window.__svgHtmlParseWrites = 0;
              const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
              Object.defineProperty(Element.prototype, 'innerHTML', {
                configurable: d.configurable, enumerable: d.enumerable,
                get() { return d.get.call(this); },
                set(v) {
                  if (this.namespaceURI === 'http://www.w3.org/2000/svg') window.__svgHtmlParseWrites += 1;
                  return d.set.call(this, v);
                },
              });
            })();
        """)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{self.base}/tree.html", wait_until="networkidle")
        page.evaluate("window.__keepUnrelatedNode = document.querySelector('g[data-node=\"event:E119\"]')")
        page.locator('g[data-node="event:E0"]').first.click()
        page.evaluate("window.__svgHtmlParseWrites = 0")

        name_inp = page.locator("#detail input[data-prop='name']")
        page.evaluate("window.__keepNameInput = document.querySelector(\"#detail input[data-prop='name']\")")
        name_inp.evaluate("el => { el.value = '只改名称'; el.dispatchEvent(new Event('input', { bubbles: true })); }")
        self.assertEqual(page.evaluate("window.__svgHtmlParseWrites"), 0, "input 阶段只就地更新标签，不应解析 SVG innerHTML")
        name_inp.evaluate("el => el.dispatchEvent(new Event('change', { bubbles: true }))")
        self.assertLessEqual(page.evaluate("window.__svgHtmlParseWrites"), 4, "change 仅解析变化节点/局部片段，不全量解析整图")
        self.assertTrue(page.evaluate("window.__keepNameInput === document.querySelector(\"#detail input[data-prop='name']\")"), "change 不应替换编辑器输入框 DOM")

        page.evaluate("window.__svgHtmlParseWrites = 0")
        code_inp = page.locator("#detail input[data-prop='code']")
        code_inp.evaluate("el => { el.value = 'E0_RENAMED'; el.dispatchEvent(new Event('change', { bubbles: true })); }")
        self.assertLessEqual(page.evaluate("window.__svgHtmlParseWrites"), 6, "键控对账只应批量解析变化节点")
        self.assertTrue(page.evaluate("window.__keepUnrelatedNode === document.querySelector('g[data-node=\"event:E119\"]')"))

        page.evaluate("""() => {
          window.__EKF_TREE__.getState().draftGates.push({
            uid: 'dg-int', inputs: [{ type: 'eventDone', code: 'E10' }],
            output: { targetId: 'effect:FX_GATE_MANUAL', linkKind: 'normal' },
          });
        }""")
        with page.expect_download(timeout=5000) as exported_info:
            page.click("#export-seed")
        exported = self.parse_seed_js(Path(exported_info.value.path()).read_text(encoding="utf-8"))
        effect = exported["effects"][0]
        self.assertFalse(effect["manual"])
        self.assertFalse(any(key in effect for key in ("triggered", "delayCount", "delayMonth")))
        self.assertTrue(any(c.get("code") == "E10" for group in effect["triggerGroups"] for c in group))
        self.assertEqual(exported["armyTypes"], ["测试兵种"])
        self.assertEqual(errors, [])
        ctx.close()


if __name__ == "__main__":
    unittest.main()
