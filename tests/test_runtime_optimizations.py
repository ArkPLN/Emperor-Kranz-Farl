import http.server
import json
import subprocess
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'dist'
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

INNER_COUNTER_SCRIPT = """
(() => {
  window.__innerWrites = Object.create(null);
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  Object.defineProperty(Element.prototype, 'innerHTML', {
    configurable: true,
    enumerable: desc.enumerable,
    get: desc.get,
    set(value) {
      if (this.id) window.__innerWrites[this.id] = (window.__innerWrites[this.id] || 0) + 1;
      return desc.set.call(this, value);
    },
  });
})();
"""


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


class RuntimeOptimizationsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        subprocess.run(["node", "--check", "app.js"], cwd=ROOT, check=True)
        cls.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        cls.httpd.daemon_threads = True
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        cls.pw = sync_playwright().start()
        launch_options = {"headless": True}
        if Path(CHROME).exists():
            launch_options["executable_path"] = CHROME
        cls.browser = cls.pw.chromium.launch(**launch_options)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=5)

    def setUp(self):
        self.contexts = []

    def tearDown(self):
        for ctx in self.contexts:
            ctx.close()

    def make_context(self, **kwargs):
        ctx = self.browser.new_context(viewport={"width": 1440, "height": 960}, **kwargs)
        self.contexts.append(ctx)
        return ctx

    def make_page(self, ctx=None):
        page = (ctx or self.make_context()).new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page._test_errors = errors
        return page

    def inner_writes(self, page, element_id):
        return page.evaluate("id => (window.__innerWrites && window.__innerWrites[id]) || 0", element_id)

    def test_01_player_startup_single_write_advance_and_file_protocol(self):
        ctx = self.make_context()
        ctx.add_init_script(INNER_COUNTER_SCRIPT)
        page = self.make_page(ctx)
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.wait_for_selector("#status-list .status")
        page.wait_for_selector("#map-canvas.is-ready")

        state = page.evaluate("""() => ({
            workbench: Boolean(document.querySelector('#workbench')),
            gameHook: typeof window.__game,
            renderHook: typeof window.__renderAll,
            statuses: document.querySelectorAll('#status-list .status').length,
            orgs: document.querySelectorAll('#org-list .panel--org').length,
            factions: document.querySelectorAll('#faction-list .faction').length,
        })""")
        self.assertFalse(state["workbench"])
        self.assertEqual(state["gameHook"], "undefined")
        self.assertEqual(state["renderHook"], "undefined")
        self.assertGreaterEqual(state["statuses"], 5)
        self.assertGreater(state["orgs"], 1)
        self.assertGreater(state["factions"], 1)
        for element_id in ("status-list", "org-list", "faction-list"):
            self.assertEqual(self.inner_writes(page, element_id), 1, element_id)

        before = page.evaluate("""() => ({
            y: Number(document.querySelector('#era-year').textContent),
            m: Number(document.querySelector('#era-month').textContent),
            turn: document.querySelector('#turn-round').textContent,
            blocked: document.querySelector('#advance').classList.contains('is-blocked'),
        })""")
        self.assertFalse(before["blocked"])
        page.click("#advance")
        page.wait_for_function(
            "oldM => Number(document.querySelector('#era-month').textContent) !== oldM",
            arg=before["m"],
        )
        after = page.evaluate("""() => ({
            y: Number(document.querySelector('#era-year').textContent),
            m: Number(document.querySelector('#era-month').textContent),
            turn: document.querySelector('#turn-round').textContent,
        })""")
        self.assertEqual(after["m"], before["m"] % 12 + 1)
        self.assertEqual(after["y"], before["y"] + (1 if before["m"] == 12 else 0))
        self.assertNotEqual(after["turn"], before["turn"])
        for element_id in ("status-list", "org-list", "faction-list"):
            self.assertEqual(self.inner_writes(page, element_id), 2, element_id)
        self.assertEqual(page._test_errors, [])
        page.close()

        file_ctx = self.make_context()
        file_page = self.make_page(file_ctx)
        file_page.goto((ROOT / "index.html").as_uri(), wait_until="load")
        file_page.wait_for_selector("#status-list .status")
        file_page.wait_for_selector("#map-canvas.is-ready")
        self.assertGreater(file_page.locator("#map-canvas").evaluate("el => el.style.width.length"), 2)
        self.assertGreater(file_page.locator("#map-img").evaluate("img => img.naturalWidth"), 0)
        self.assertEqual(file_page._test_errors, [])

    def test_02_workbench_hidden_active_tab_save_dedupe_and_search(self):
        ctx = self.make_context()
        ctx.add_init_script(INNER_COUNTER_SCRIPT)
        page = self.make_page(ctx)
        page.goto(f"{self.base}/dev.html", wait_until="load")
        page.wait_for_selector("#status-list .status")

        self.assertTrue(page.evaluate("document.querySelector('#workbench').hidden"))
        self.assertTrue(page.evaluate("typeof window.__game === 'object'"))
        for element_id in ("def-list", "ev-list", "mo-list"):
            self.assertEqual(self.inner_writes(page, element_id), 0, element_id)

        m0 = page.evaluate("window.__game.month")
        page.click("#advance")
        self.assertEqual(page.evaluate("window.__game.month"), m0 % 12 + 1)
        for element_id in ("def-list", "ev-list", "mo-list"):
            self.assertEqual(self.inner_writes(page, element_id), 0, element_id)

        page.click("#wb-toggle")
        self.assertFalse(page.evaluate("document.querySelector('#workbench').hidden"))
        self.assertEqual(self.inner_writes(page, "def-list"), 1)
        self.assertEqual(self.inner_writes(page, "ev-list"), 0)
        self.assertTrue(page.locator("#def-list").inner_html())

        page.click("#advance")
        self.assertEqual(self.inner_writes(page, "def-list"), 2)
        self.assertEqual(self.inner_writes(page, "ev-list"), 0)
        self.assertEqual(self.inner_writes(page, "mo-list"), 0)

        page.click('.wb__tab[data-tab="event"]')
        self.assertEqual(self.inner_writes(page, "ev-list"), 1)
        self.assertEqual(self.inner_writes(page, "def-list"), 2)
        page.click('.wb__tab[data-tab="effect"]')
        self.assertEqual(self.inner_writes(page, "def-list"), 3)
        self.assertEqual(self.inner_writes(page, "ev-list"), 1)

        status_before = self.inner_writes(page, "status-list")
        defs_before = self.inner_writes(page, "def-list")
        page.fill("#eff-name", "运行时优化测试税令")
        page.fill("#eff-code", "OPT-SAVE-1")
        page.check("#eff-manual")
        page.locator("#eff-mod-list .mod-value").first.fill("5")
        page.click("#eff-save")
        self.assertEqual(self.inner_writes(page, "status-list"), status_before + 1)
        self.assertEqual(self.inner_writes(page, "def-list"), defs_before + 1)
        self.assertTrue(page.evaluate(
            "JSON.parse(localStorage.getItem('ekf.effect-defs')).some(d => d.code === 'OPT-SAVE-1')"
        ))

        page.fill("#def-search", "OPT-SAVE-1")
        self.assertIn("运行时优化测试税令", page.locator("#def-list").inner_text())
        page.fill("#def-search", "不存在的搜索词XYZ")
        self.assertIn("没有匹配", page.locator("#def-list").inner_text())
        page.fill("#def-search", "")

        treasury_before = page.evaluate("window.__game.empire.treasury")
        status_before = self.inner_writes(page, "status-list")
        defs_before = self.inner_writes(page, "def-list")
        page.fill("#eff-name", "运行时优化施加税令")
        page.fill("#eff-code", "OPT-APPLY-1")
        page.check("#eff-manual")
        page.locator("#eff-mod-list .mod-value").first.fill("7")
        page.click("#eff-save-apply")
        self.assertEqual(page.evaluate("window.__game.empire.treasury"), treasury_before + 7)
        self.assertEqual(self.inner_writes(page, "status-list"), status_before + 1)
        self.assertEqual(self.inner_writes(page, "def-list"), defs_before + 1)

        page.click('.wb__tab[data-tab="event"]')
        ev_before = self.inner_writes(page, "ev-list")
        status_before = self.inner_writes(page, "status-list")
        page.fill("#ev-code", "OPT-EV-1")
        page.fill("#ev-text", "优化保存流程测试事件")
        page.click("#ev-save")
        self.assertEqual(self.inner_writes(page, "ev-list"), ev_before + 1)
        self.assertEqual(self.inner_writes(page, "status-list"), status_before + 1)
        self.assertTrue(page.evaluate("window.__game.events.some(e => e.code === 'OPT-EV-1')"))

        player_page = self.make_page(ctx)
        player_page.goto(f"{self.base}/index.html", wait_until="load")
        player_page.wait_for_selector("#status-list .status")
        self.assertEqual(player_page.evaluate("typeof window.__game"), "undefined")
        self.assertIsNotNone(player_page.evaluate("localStorage.getItem('ekf.effect-defs')"))
        self.assertEqual(page._test_errors, [])
        self.assertEqual(player_page._test_errors, [])

    def test_03_lazy_folds_accordion_modern_and_target_cache_totals(self):
        page = self.make_page()
        page.goto(f"{self.base}/dev.html", wait_until="load")
        page.wait_for_selector("#status-list .status")

        initial = page.evaluate("""() => {
            const s = document.querySelector('.status[data-id="army"]');
            const d = s.querySelector('.status__detail');
            return {
                open: s.classList.contains('is-open'),
                exp: s.querySelector('.status__head').getAttribute('aria-expanded'),
                html: d.innerHTML.length,
                h: d.getBoundingClientRect().height,
                inert: d.inert,
                modern: document.documentElement.classList.contains('fold-calc-size'),
                transition: getComputedStyle(d).transitionProperty,
            };
        }""")
        self.assertFalse(initial["open"])
        self.assertEqual(initial["exp"], "false")
        self.assertEqual(initial["html"], 0)
        self.assertEqual(initial["h"], 0)
        self.assertTrue(initial["inert"])
        self.assertTrue(initial["modern"])
        self.assertIn("height", initial["transition"])

        page.click('.status[data-id="army"] .status__head')
        page.wait_for_timeout(450)
        opened = page.evaluate("""() => {
            const s = document.querySelector('.status[data-id="army"]');
            const d = s.querySelector('.status__detail');
            return {open: s.classList.contains('is-open'), exp: s.querySelector('.status__head').getAttribute('aria-expanded'),
                    text: d.innerText, h: d.getBoundingClientRect().height, inert: d.inert};
        }""")
        self.assertTrue(opened["open"])
        self.assertEqual(opened["exp"], "true")
        self.assertIn("近期影响", opened["text"])
        self.assertIn("总修正", opened["text"])
        self.assertGreater(opened["h"], 50)
        self.assertFalse(opened["inert"])

        page.evaluate("""() => {
            const g = window.__game;
            g.recent.push({uid: 'lazy-r1', code: 'LAZY-1', name: '惰性展开更新测试修正',
                mods: [{target: 'empire:army', value: 11}], year: g.year, month: g.month});
            window.__renderAll();
        }""")
        after_render = page.evaluate("""() => {
            const s = document.querySelector('.status[data-id="army"]');
            return {open: s.classList.contains('is-open'), exp: s.querySelector('.status__head').getAttribute('aria-expanded'),
                    text: s.querySelector('.status__detail').innerText, h: s.querySelector('.status__detail').getBoundingClientRect().height};
        }""")
        self.assertTrue(after_render["open"])
        self.assertEqual(after_render["exp"], "true")
        self.assertIn("惰性展开更新测试修正", after_render["text"])
        self.assertIn("+11", after_render["text"])
        self.assertGreater(after_render["h"], 50)

        page.click('.status[data-id="army"] .status__head')
        self.assertTrue(page.evaluate("document.querySelector('.status[data-id=army] .status__detail').inert"))
        page.wait_for_timeout(450)
        closed = page.evaluate("""() => {
            const s = document.querySelector('.status[data-id="army"]');
            const d = s.querySelector('.status__detail');
            return {exp: s.querySelector('.status__head').getAttribute('aria-expanded'), h: d.getBoundingClientRect().height, inert: d.inert};
        }""")
        self.assertEqual(closed["exp"], "false")
        self.assertEqual(closed["h"], 0)
        self.assertTrue(closed["inert"])

        electors_sel = '.panel--org[data-id="electors"]'
        self.assertEqual(page.locator(f"{electors_sel} .org__detail").inner_html(), "")
        page.click(f"{electors_sel} > .panel__head")
        page.wait_for_timeout(400)
        self.assertTrue(page.evaluate(f"document.querySelector('{electors_sel}').classList.contains('is-open')"))
        self.assertEqual(page.locator(f"{electors_sel} .org__toggle").get_attribute("aria-expanded"), "true")
        self.assertGreater(page.locator(f"{electors_sel} .org__detail").evaluate("d => d.getBoundingClientRect().height"), 100)
        self.assertEqual(page.locator("#elector-detail-reikland").inner_html(), "")

        page.evaluate("""() => {
            const g = window.__game;
            g.electors[0].satisfaction = 12;
            g.electors[1].satisfaction = -4;
            const idx = g.year * 12 + (g.month - 1) - 8;
            g.recent.push({uid: 'el-old', code: 'EL-OLD', name: '选帝侯共同旧税',
                year: Math.floor(idx / 12), month: (idx % 12) + 1,
                mods: [{target: 'group:*electors', value: 6}]});
            window.__renderAll();
        }""")
        # Re-open org after renderAll (open state is preserved; lazy inner already filled).
        for idx in (0, 1):
            head = page.locator(f"{electors_sel} .faction__head").nth(idx)
            if head.get_attribute("aria-expanded") != "true":
                head.click()
            page.wait_for_timeout(380)
        d0 = page.locator("#elector-detail-reikland")
        d1 = page.locator("#elector-detail-middenland")
        self.assertIn("更早的永久修正", d0.inner_text())
        self.assertIn("更早的永久修正", d1.inner_text())
        self.assertIn("+12", d0.locator(".mods__total").inner_text())
        self.assertIn("−4", d1.locator(".mods__total").inner_text())
        self.assertEqual(d0.locator(".mods__row--archive .mods__value").inner_text(), "+6")
        self.assertEqual(d1.locator(".mods__row--archive .mods__value").inner_text(), "+6")

        page.click(".panel--factions > .panel__head")
        page.wait_for_timeout(400)
        self.assertEqual(page.locator("#factions-toggle").get_attribute("aria-expanded"), "true")
        self.assertGreater(page.locator("#factions-fold").evaluate("el => el.getBoundingClientRect().height"), 50)
        card_head = page.locator('#faction-list .faction[data-id="reikland"] > .faction__head')
        card_head.click()
        page.wait_for_timeout(380)
        self.assertEqual(card_head.get_attribute("aria-expanded"), "true")
        self.assertGreater(page.locator("#faction-detail-reikland").evaluate("el => el.getBoundingClientRect().height"), 20)
        page.click(".panel--factions > .panel__head")
        page.wait_for_timeout(450)
        self.assertEqual(page.locator("#factions-toggle").get_attribute("aria-expanded"), "false")
        self.assertEqual(page.locator("#factions-fold").evaluate("el => el.getBoundingClientRect().height"), 0)
        self.assertTrue(page.locator("#factions-fold").evaluate("el => el.inert"))
        self.assertEqual(page._test_errors, [])

    def test_04_recent_compaction_archives_exact_bounds_and_idempotence(self):
        page = self.make_page()
        page.goto(f"{self.base}/dev.html", wait_until="load")
        page.wait_for_selector("#status-list .status")

        expected = page.evaluate("""() => {
            const g = window.__game;
            const dateAtAge = (age) => {
                const idx = g.year * 12 + (g.month - 1) - age;
                return {year: Math.floor(idx / 12), month: (idx % 12) + 1};
            };
            const make = (age, name, target, value) => ({
                uid: 'syn-' + name, code: 'SYN', name, mods: [{target, value}], ...dateAtAge(age),
            });
            g.recent = [
                make(0, '近财0', 'empire:treasury', 3),
                make(5, '近财5', 'empire:treasury', 4),
                make(6, '旧财6', 'empire:treasury', 10),
                make(11, '旧财11', 'empire:treasury', -4),
                make(8, '旧教派8', 'group:cults', 7),
                make(9, '旧教派9', 'group:cults', -2),
                make(1, '近教派1', 'group:cults', 2),
                make(12, '旧选帝侯12', 'group:*electors', 6),
            ];
            window.__renderAll();
            return {len: g.recent.length, recentAges: g.recent.map(e => g.year * 12 + g.month - (e.year * 12 + e.month))};
        }""")
        self.assertEqual(expected["len"], 3)
        self.assertTrue(all(age < 6 for age in expected["recentAges"]))
        self.assertEqual(page.locator("#detail-treasury .mods__row--archive .mods__value").inner_text(), "+6")
        treasury_text = page.locator("#detail-treasury").inner_text()
        self.assertIn("近财0", treasury_text)
        self.assertIn("近财5", treasury_text)
        self.assertNotIn("旧财6", treasury_text)

        page.click('.panel--org[data-id="cults"] > .panel__head')
        page.wait_for_timeout(380)
        for idx in (0, 1):
            head = page.locator(f'.panel--org[data-id="cults"] .faction__head').nth(idx)
            head.click()
            page.wait_for_timeout(380)
        self.assertEqual(page.locator("#cult-detail-0 .mods__row--archive .mods__value").inner_text(), "+5")
        self.assertEqual(page.locator("#cult-detail-1 .mods__row--archive .mods__value").inner_text(), "+5")

        snap1 = page.evaluate("JSON.stringify({recent: window.__game.recent, archive: window.__game.recentArchive})")
        page.evaluate("window.__renderAll(); window.__renderAll();")
        snap2 = page.evaluate("JSON.stringify({recent: window.__game.recent, archive: window.__game.recentArchive})")
        self.assertEqual(snap1, snap2)
        self.assertEqual(page.locator("#detail-treasury .mods__row--archive .mods__value").inner_text(), "+6")

        page.evaluate("""() => {
            const g = window.__game;
            g.pendingEvents = [];
            g.recent.push({uid: 'tick-age5', code: 'TICK5', name: '推进后归档测试', year: g.year, month: g.month - 5,
                mods: [{target: 'empire:treasury', value: 100}]});
        }""")
        page.click("#advance")
        self.assertEqual(page.evaluate("window.__game.recent.length"), 2)
        self.assertTrue(page.evaluate("window.__game.recent.every(e => window.__game.year * 12 + window.__game.month - (e.year * 12 + e.month) < 6)"))
        self.assertEqual(page.locator("#detail-treasury .mods__row--archive .mods__value").inner_text(), "+110")
        self.assertEqual(page._test_errors, [])

    def test_05_map_zoom_cache_preview_backdrop_and_loading_styles(self):
        page = self.make_page()
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.wait_for_selector("#map-canvas.is-ready")
        page.wait_for_function("document.querySelector('#map-img').complete && document.querySelector('#map-img').naturalWidth > 0")
        page.wait_for_selector(".map-img--preview.is-replaced", state="attached", timeout=4000)
        page.wait_for_function("getComputedStyle(document.querySelector('#map-loading')).visibility === 'hidden'")

        map_css = page.evaluate("""() => ({
            previewDisplay: getComputedStyle(document.querySelector('.map-img--preview')).display,
            fullDisplay: getComputedStyle(document.querySelector('#map-img')).display,
            fullOpacity: getComputedStyle(document.querySelector('#map-img')).opacity,
            fullLoaded: document.querySelector('#map-img').classList.contains('is-loaded'),
            canvasW: document.querySelector('#map-canvas').style.width,
            naturalW: document.querySelector('#map-img').naturalWidth,
            vis: getComputedStyle(document.querySelector('#map-loading')).visibility,
            spinAnim: getComputedStyle(document.querySelector('#map-loading .spinner')).animationName,
            toolsBf: getComputedStyle(document.querySelector('.map-tools')).backdropFilter,
            hintBf: getComputedStyle(document.querySelector('.map-hint')).backdropFilter,
        })""")
        self.assertEqual(map_css["previewDisplay"], "none")
        self.assertNotEqual(map_css["fullDisplay"], "none")
        self.assertTrue(map_css["fullLoaded"])
        self.assertGreater(map_css["naturalW"], 0)
        self.assertEqual(map_css["canvasW"], f'{map_css["naturalW"]}px')
        self.assertEqual(map_css["vis"], "hidden")
        self.assertEqual(map_css["spinAnim"], "none")
        self.assertEqual(map_css["toolsBf"], "none")
        self.assertEqual(map_css["hintBf"], "none")

        page.evaluate("""() => {
            const label = document.querySelector('#map-zoom');
            const desc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
            window.__zoomWrites = 0;
            Object.defineProperty(label, 'textContent', {
                get() { return desc.get.call(this); },
                set(v) { window.__zoomWrites += 1; desc.set.call(this, v); },
            });
            window.__rectReads = 0;
            const rDesc = Element.prototype.getBoundingClientRect;
            window.__origRect = rDesc;
            vp = document.querySelector('#map-viewport');
            vp.getBoundingClientRect = function() { window.__rectReads += 1; return rDesc.call(this); };
        }""")
        box = page.locator("#map-viewport").bounding_box()
        cx = box["x"] + box["width"] / 2
        cy = box["y"] + box["height"] / 2
        t0 = page.locator("#map-canvas").evaluate("el => el.style.transform")
        label0 = page.locator("#map-zoom").inner_text()
        page.mouse.move(cx, cy)
        page.mouse.wheel(0, -400)
        page.wait_for_timeout(100)
        t_wheel = page.locator("#map-canvas").evaluate("el => el.style.transform")
        self.assertNotEqual(t_wheel, t0)
        self.assertNotEqual(page.locator("#map-zoom").inner_text(), label0)

        page.evaluate("window.__zoomWrites = 0; window.__rectReads = 0")
        page.mouse.move(cx, cy)
        page.mouse.down()
        page.evaluate("window.__rectReads = 0")
        for i in range(1, 11):
            page.mouse.move(cx + i * 6, cy + i * 4)
        t_drag = page.locator("#map-canvas").evaluate("el => el.style.transform")
        rect_reads_during_move = page.evaluate("window.__rectReads")
        zoom_writes_during_move = page.evaluate("window.__zoomWrites")
        page.mouse.up()
        page.wait_for_timeout(80)

        self.assertNotEqual(t_drag, t_wheel)
        self.assertEqual(zoom_writes_during_move, 0)
        self.assertEqual(rect_reads_during_move, 0)
        self.assertEqual(page._test_errors, [])

    def test_06_fold_fallback_without_calc_size_and_reduced_motion(self):
        ctx = self.make_context()
        ctx.add_init_script("""
            const orig = CSS.supports.bind(CSS);
            CSS.supports = function(...args) {
                if (args.join(' ').includes('calc-size')) return false;
                return orig(...args);
            };
        """)
        page = self.make_page(ctx)
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.wait_for_selector("#status-list .status")
        self.assertFalse(page.evaluate("document.documentElement.classList.contains('fold-calc-size')"))

        page.click('.status[data-id="army"] .status__head')
        page.wait_for_timeout(450)
        open_info = page.evaluate("""() => {
            const s = document.querySelector('.status[data-id="army"]');
            const d = s.querySelector('.status__detail');
            return {exp: s.querySelector('.status__head').getAttribute('aria-expanded'), h: d.getBoundingClientRect().height,
                    mh: d.style.maxHeight, inert: d.inert, len: d.innerHTML.length};
        }""")
        self.assertEqual(open_info["exp"], "true")
        self.assertGreater(open_info["h"], 50)
        self.assertEqual(open_info["mh"], "none")
        self.assertFalse(open_info["inert"])
        self.assertGreater(open_info["len"], 0)

        page.click('.status[data-id="army"] .status__head')
        self.assertTrue(page.evaluate("document.querySelector('.status[data-id=army] .status__detail').inert"))
        page.wait_for_timeout(500)
        self.assertEqual(page.locator('.status[data-id="army"] .status__detail').evaluate("d => d.getBoundingClientRect().height"), 0)

        org_sel = '.panel--org[data-id="council"]'
        page.click(f"{org_sel} > .panel__head")
        page.wait_for_timeout(450)
        self.assertGreater(page.locator(f"{org_sel} .org__detail").evaluate("d => d.getBoundingClientRect().height"), 30)
        self.assertTrue(page.locator(f"{org_sel} .org__detail").evaluate("d => d.innerText.includes('待补充') || d.innerText.length > 0"))
        page.click(f"{org_sel} > .panel__head")
        page.wait_for_timeout(500)
        self.assertEqual(page.locator(f"{org_sel} .org__detail").evaluate("d => d.getBoundingClientRect().height"), 0)
        self.assertEqual(page._test_errors, [])
        page.close()

        rm_ctx = self.make_context(reduced_motion="reduce")
        rm_page = self.make_page(rm_ctx)
        rm_page.goto(f"{self.base}/index.html", wait_until="load")
        rm_page.wait_for_selector("#status-list .status")
        rm_page.click('.status[data-id="army"] .status__head')
        rm_page.wait_for_timeout(80)
        self.assertGreater(rm_page.locator('.status[data-id="army"] .status__detail').evaluate("d => d.getBoundingClientRect().height"), 50)
        rm_page.click('.status[data-id="army"] .status__head')
        rm_page.wait_for_timeout(120)
        self.assertEqual(rm_page.locator('.status[data-id="army"] .status__detail').evaluate("d => d.getBoundingClientRect().height"), 0)
        self.assertTrue(rm_page.locator('.status[data-id="army"] .status__detail').evaluate("d => d.inert"))
        self.assertEqual(rm_page._test_errors, [])

    def test_07_edict_and_royal_action_render_once(self):
        ctx = self.make_context()
        ctx.add_init_script(INNER_COUNTER_SCRIPT)
        ctx.add_init_script("""
            if (location.pathname.endsWith('/dev.html') && !sessionStorage.getItem('__optSeeded')) {
                sessionStorage.setItem('__optSeeded', '1');
                localStorage.setItem('ekf.edicts', JSON.stringify([{
                    uid: 'ed-opt-1', code: 'ED-OPT-1', name: '单次重绘测试诏令', tag: '测试', text: '测试诏令正文',
                    eventCode: '', visible: [], exec: [],
                }]));
                localStorage.setItem('ekf.actions', JSON.stringify([{
                    uid: 'ac-opt-1', code: 'AC-OPT-1', name: '单次重绘测试行动', category: '内政', months: 1,
                    text: '测试行动正文', eventCode: 'EV-OPT-ACT', visible: [], exec: [],
                }]));
                localStorage.setItem('ekf.events', JSON.stringify([{
                    uid: 'ev-opt-act', code: 'EV-OPT-ACT', name: '测试行动事件', text: '测试事件文本',
                    conditionGroups: [], vetoGroups: [], delayMonths: 0, selection: 'single', autoFired: false,
                    options: [{uid: 'ev-opt-act-o1', text: '好', conditions: [], conditionMode: 'all', effects: []}],
                }]));
            }
        """)
        page = self.make_page(ctx)
        page.goto(f"{self.base}/dev.html", wait_until="load")
        page.wait_for_selector("#status-list .status")

        page.click('.action[data-action="decree"]')
        page.wait_for_selector("#edicts.is-open [data-edict]")
        page.evaluate("window.__innerWrites['edicts-list'] = 0")
        page.click("#edicts-list [data-edict]")
        self.assertEqual(self.inner_writes(page, "edicts-list"), 1)
        self.assertTrue(page.evaluate("window.__game.issuedEdicts['ED-OPT-1'] === 1"))
        self.assertIn("已颁布", page.locator("#edicts-list").inner_text())

        page.click('.action[data-action="royal"]')
        page.wait_for_selector("#royal.is-open [data-royal]")
        self.assertFalse(page.locator("#edicts").evaluate("el => el.classList.contains('is-open')"))
        page.evaluate("window.__innerWrites['royal-list'] = 0")
        ap0 = page.evaluate("window.__game.actionPoints")
        page.click("#royal-list [data-royal]")
        self.assertEqual(self.inner_writes(page, "royal-list"), 1)
        self.assertEqual(page.evaluate("window.__game.actionPoints"), ap0 - 1)
        self.assertEqual(page.locator("#royal-token-state").inner_text(), f"{ap0 - 1}/4")
        self.assertEqual(page._test_errors, [])

    def test_08_map_full_before_delayed_preview_keeps_view(self):
        ctx = self.make_context()
        held_routes = []

        def hold_preview(route):
            held_routes.append(route)

        ctx.route("**/assets/map-preview.jpg", hold_preview)
        page = self.make_page(ctx)
        page.goto(f"{self.base}/index.html", wait_until="domcontentloaded")
        for _ in range(40):
            if held_routes:
                break
            page.wait_for_timeout(50)
        self.assertTrue(held_routes, "preview request should be held by route")

        page.wait_for_selector("#map-canvas.is-ready")
        page.wait_for_function("document.querySelector('#map-img').classList.contains('is-loaded')")
        self.assertTrue(page.evaluate("(() => { const p = document.querySelector('.map-img--preview'); return !p.complete || p.naturalWidth === 0; })()"))
        self.assertEqual(page.locator("#map-canvas").evaluate("el => el.style.width"), "5500px")

        box = page.locator("#map-viewport").bounding_box()
        cx = box["x"] + box["width"] / 2
        cy = box["y"] + box["height"] / 2
        page.mouse.move(cx, cy)
        page.mouse.wheel(0, -500)
        page.wait_for_timeout(120)
        t_wheel = page.locator("#map-canvas").evaluate("el => el.style.transform")
        zoom_wheel = page.locator("#map-zoom").inner_text()
        self.assertGreater(int(zoom_wheel.rstrip("%")), 100)

        page.mouse.move(cx, cy)
        page.mouse.down()
        for i in range(1, 13):
            page.mouse.move(cx - i * 8, cy - i * 5)
        page.mouse.up()
        page.wait_for_timeout(100)
        t_pan = page.locator("#map-canvas").evaluate("el => el.style.transform")
        self.assertNotEqual(t_pan, t_wheel)
        zoom_pan = page.locator("#map-zoom").inner_text()
        self.assertEqual(zoom_pan, zoom_wheel)

        for route in list(held_routes):
            route.fulfill(path=str(ROOT / "assets" / "map-preview.jpg"))
        held_routes.clear()
        page.wait_for_function("(() => { const p = document.querySelector('.map-img--preview'); return p.complete && p.naturalWidth > 0; })()")
        page.wait_for_timeout(200)

        after = page.evaluate("""() => ({
            canvasW: document.querySelector('#map-canvas').style.width,
            transform: document.querySelector('#map-canvas').style.transform,
            zoom: document.querySelector('#map-zoom').textContent,
            previewReplaced: document.querySelector('.map-img--preview').classList.contains('is-replaced'),
            previewDisplay: getComputedStyle(document.querySelector('.map-img--preview')).display,
            fullDisplay: getComputedStyle(document.querySelector('#map-img')).display,
            fullOpacity: Number(getComputedStyle(document.querySelector('#map-img')).opacity),
            fullNaturalW: document.querySelector('#map-img').naturalWidth,
        })""")
        self.assertEqual(after["canvasW"], "5500px")
        self.assertEqual(after["transform"], t_pan)
        self.assertEqual(after["zoom"], zoom_pan)
        self.assertTrue(after["previewReplaced"])
        self.assertEqual(after["previewDisplay"], "none")
        self.assertNotEqual(after["fullDisplay"], "none")
        self.assertEqual(after["fullOpacity"], 1)
        self.assertEqual(after["fullNaturalW"], 5500)
        self.assertEqual(page._test_errors, [])

    def test_09_recent_compaction_dedupes_external_replacement(self):
        page = self.make_page()
        page.goto(f"{self.base}/dev.html", wait_until="load")
        page.wait_for_selector("#status-list .status")

        result = page.evaluate("""() => {
            const g = window.__game;
            const dateAtAge = (age) => {
                const idx = g.year * 12 + (g.month - 1) - age;
                return {year: Math.floor(idx / 12), month: (idx % 12) + 1};
            };
            g.recent = [
                {uid: 'dedupe-a', code: 'DA', name: '去重归档A', ...dateAtAge(8), mods: [{target: 'empire:treasury', value: 10}]},
                {uid: 'recent-b', code: 'RB', name: '窗口内B', ...dateAtAge(1), mods: [{target: 'empire:treasury', value: 5}]},
            ];
            const original = g.recent.slice();
            window.__renderAll();

            const out = [{step: 'initial', len: g.recent.length, archive: g.recentArchive['empire:treasury']}];

            g.recent = original.slice();
            let ref = g.recent;
            window.__renderAll();
            out.push({step: 'shallow-full-slice', len: g.recent.length, archive: g.recentArchive['empire:treasury'], sameRef: g.recent === ref});

            g.recent = JSON.parse(JSON.stringify(original));
            ref = g.recent;
            window.__renderAll();
            out.push({step: 'cloned-same-uid', len: g.recent.length, archive: g.recentArchive['empire:treasury'], sameRef: g.recent === ref});

            g.recent = g.recent.slice();
            ref = g.recent;
            window.__renderAll();
            out.push({step: 'window-slice', len: g.recent.length, archive: g.recentArchive['empire:treasury'], sameRef: g.recent === ref});

            g.recent.push({uid: 'brand-new-c', code: 'NC', name: '新历史C', ...dateAtAge(9), mods: [{target: 'empire:treasury', value: 7}]});
            ref = g.recent;
            window.__renderAll();
            out.push({step: 'new-uid-old-entry', len: g.recent.length, archive: g.recentArchive['empire:treasury'], sameRef: g.recent === ref});
            return out;
        }""")
        self.assertEqual(result, [
            {"step": "initial", "len": 1, "archive": 10},
            {"step": "shallow-full-slice", "len": 1, "archive": 10, "sameRef": True},
            {"step": "cloned-same-uid", "len": 1, "archive": 10, "sameRef": True},
            {"step": "window-slice", "len": 1, "archive": 10, "sameRef": True},
            {"step": "new-uid-old-entry", "len": 1, "archive": 17, "sameRef": True},
        ])
        self.assertEqual(page.locator("#detail-treasury .mods__row--archive .mods__value").inner_text(), "+17")
        self.assertEqual(page._test_errors, [])

    def test_10_org_child_inert_and_open_state_survives_collapse_and_month_tick(self):
        page = self.make_page()
        page.goto(f"{self.base}/index.html", wait_until="load")
        page.wait_for_selector("#status-list .status")

        org_sel = '.panel--org[data-id="electors"]'
        page.click(f"{org_sel} > .panel__head")
        page.wait_for_timeout(400)
        self.assertTrue(page.evaluate(f"document.querySelector('{org_sel}').classList.contains('is-open')"))

        card_ids = ["elector-reikland", "elector-middenland", "elector-talabecland"]
        for cid in card_ids:
            self.assertTrue(page.evaluate(f"document.querySelector('[data-id={cid}] .faction__detail').inert"))

        for idx in (0, 2):
            head = page.locator(f"{org_sel} .faction__head").nth(idx)
            head.click()
            page.wait_for_timeout(400)
        for idx in (0, 2):
            self.assertFalse(page.evaluate(f"document.querySelectorAll('{org_sel} .faction')[{idx}].querySelector('.faction__detail').inert"))
            self.assertTrue(page.locator(f"{org_sel} .faction").nth(idx).evaluate("el => el.classList.contains('is-open')"))
        self.assertTrue(page.evaluate(f"document.querySelector('[data-id={card_ids[1]}] .faction__detail').inert"))

        page.click(f"{org_sel} > .panel__head")
        page.wait_for_timeout(100)
        self.assertFalse(page.evaluate(f"document.querySelector('{org_sel}').classList.contains('is-open')"))
        self.assertTrue(page.locator(f"{org_sel} .org__detail").evaluate("el => el.inert"))

        turn0 = page.locator("#turn-round").inner_text()
        page.click("#advance")
        page.wait_for_function("old => document.querySelector('#turn-round').textContent !== old", arg=turn0)
        self.assertEqual(page.locator(f"{org_sel} .org__detail").inner_html(), "")
        self.assertFalse(page.evaluate(f"document.querySelector('{org_sel}').classList.contains('is-open')"))

        page.click(f"{org_sel} > .panel__head")
        page.wait_for_timeout(450)
        for idx in (0, 2):
            card = page.locator(f"{org_sel} .faction").nth(idx)
            self.assertTrue(card.evaluate("el => el.classList.contains('is-open')"), idx)
            self.assertEqual(card.locator(".faction__head").get_attribute("aria-expanded"), "true")
            detail = card.locator(".faction__detail")
            self.assertIn("近期影响", detail.inner_text())
            self.assertFalse(detail.evaluate("d => d.inert"))
            self.assertGreater(detail.evaluate("d => d.getBoundingClientRect().height"), 30)
        self.assertFalse(page.locator(f"{org_sel} .faction").nth(1).evaluate("el => el.classList.contains('is-open')"))
        self.assertTrue(page.locator(f"{org_sel} .faction").nth(1).locator(".faction__detail").evaluate("d => d.inert"))

        head0 = page.locator(f"{org_sel} .faction__head").nth(0)
        head0.click()
        page.wait_for_timeout(450)
        self.assertEqual(head0.get_attribute("aria-expanded"), "false")
        self.assertTrue(page.locator(f"{org_sel} .faction").nth(0).locator(".faction__detail").evaluate("d => d.inert"))
        self.assertEqual(page.locator(f"{org_sel} .faction").nth(0).locator(".faction__detail").evaluate("d => d.getBoundingClientRect().height"), 0)

        turn1 = page.locator("#turn-round").inner_text()
        page.click("#advance")
        page.wait_for_function("old => document.querySelector('#turn-round').textContent !== old", arg=turn1)
        self.assertTrue(page.evaluate(f"document.querySelector('{org_sel}').classList.contains('is-open')"))
        self.assertFalse(page.locator(f"{org_sel} .faction").nth(0).evaluate("el => el.classList.contains('is-open')"))
        self.assertTrue(page.locator(f"{org_sel} .faction").nth(0).locator(".faction__detail").evaluate("d => d.inert"))
        self.assertTrue(page.locator(f"{org_sel} .faction").nth(2).evaluate("el => el.classList.contains('is-open')"))
        self.assertIn("总修正", page.locator(f"{org_sel} .faction").nth(2).locator(".faction__detail").inner_text())
        self.assertEqual(page._test_errors, [])


if __name__ == "__main__":
    unittest.main()
