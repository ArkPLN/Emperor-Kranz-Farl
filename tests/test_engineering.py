import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which('node') or 'node'


def run_node(args, cwd):
    return subprocess.run(
        [NODE, *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding='utf-8',
    )


class EngineeringTests(unittest.TestCase):
    def make_workspace(self, tmp_root: Path) -> Path:
        repo = tmp_root / 'repo copy'
        repo.mkdir()
        for name in ('index.html', 'dev.html', 'tree.html'):
            shutil.copy2(REPO_ROOT / name, repo / name)
        for sub in ('partials', 'scripts'):
            shutil.copytree(REPO_ROOT / sub, repo / sub)

        for rel in (
            'styles.css',
            'tree.css',
            'app.js',
            'tree.js',
            'content/ekf-content.js',
        ):
            target = repo / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text('/* test stub */\n', encoding='utf-8')

        assets = repo / 'assets'
        assets.mkdir(exist_ok=True)
        payload = b'm' * (101 * 1024)
        for name in ('map.jpg', 'map-preview.jpg'):
            (assets / name).write_bytes(payload)
        return repo

    def test_repo_sync_and_check_pass_from_arbitrary_cwd(self):
        with tempfile.TemporaryDirectory() as tmp:
            outside_cwd = Path(tmp)
            sync_script = str(REPO_ROOT / 'scripts' / 'sync-dev.mjs')
            sync = run_node([sync_script, '--check'], outside_cwd)
            self.assertEqual(sync.returncode, 0, sync.stdout + sync.stderr)

            check = run_node([str(REPO_ROOT / 'scripts' / 'check.mjs')], outside_cwd)
            self.assertEqual(check.returncode, 0, check.stdout + check.stderr)

    def test_tampered_dev_fails_check_without_rewriting(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.make_workspace(Path(tmp))
            sync_script = str(repo / 'scripts' / 'sync-dev.mjs')
            check_script = str(repo / 'scripts' / 'check.mjs')
            sync = run_node([sync_script, '--check'], tmp)
            self.assertEqual(sync.returncode, 0, sync.stdout + sync.stderr)

            dev_path = repo / 'dev.html'
            original = dev_path.read_text(encoding='utf-8')
            tampered = original + ' '
            dev_path.write_text(tampered, encoding='utf-8')

            before_stat = dev_path.stat().st_mtime_ns
            sync_bad = run_node([sync_script, '--check'], tmp)
            self.assertNotEqual(sync_bad.returncode, 0)
            self.assertIn('sync-dev.mjs', sync_bad.stdout + sync_bad.stderr)
            self.assertEqual(dev_path.read_text(encoding='utf-8'), tampered)
            self.assertEqual(dev_path.stat().st_mtime_ns, before_stat)

            check_bad = run_node([check_script], tmp)
            self.assertNotEqual(check_bad.returncode, 0)

    def test_duplicate_marker_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.make_workspace(Path(tmp))
            index_path = repo / 'index.html'
            text = index_path.read_text(encoding='utf-8')
            marker = '<!-- workbench:inject -->'
            self.assertEqual(text.count(marker), 1)
            index_path.write_text(text.replace(marker, marker + '\n' + marker), encoding='utf-8')

            res = run_node([str(repo / 'scripts' / 'sync-dev.mjs')], tmp)
            self.assertNotEqual(res.returncode, 0)
            self.assertTrue((res.stderr or res.stdout).strip())

    def test_missing_marker_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.make_workspace(Path(tmp))
            index_path = repo / 'index.html'
            text = index_path.read_text(encoding='utf-8')
            index_path.write_text(text.replace('<!-- workbench:inject -->', ''), encoding='utf-8')

            res = run_node([str(repo / 'scripts' / 'sync-dev.mjs'), '--check'], tmp)
            self.assertNotEqual(res.returncode, 0)
            self.assertTrue((res.stderr or res.stdout).strip())

    def test_check_detects_duplicate_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.make_workspace(Path(tmp))
            check_script = str(repo / 'scripts' / 'check.mjs')
            baseline = run_node([check_script], tmp)
            self.assertEqual(baseline.returncode, 0, baseline.stdout + baseline.stderr)

            index_path = repo / 'index.html'
            html = index_path.read_text(encoding='utf-8')
            html = html.replace('</body>', '<div id="turn-round"></div>\n</body>', 1)
            index_path.write_text(html, encoding='utf-8')

            res = run_node([check_script], tmp)
            self.assertNotEqual(res.returncode, 0)
            output = res.stdout + res.stderr
            self.assertIn('turn-round', output)

    def test_check_detects_broken_anchor_href(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.make_workspace(Path(tmp))
            partial = repo / 'partials' / 'workbench.html'
            partial.write_text(partial.read_text(encoding='utf-8').replace('href="tree.html"', 'href="missing-tree.html"'), encoding='utf-8')
            # dev.html 中也要同步替换，避免先被 dev 同步检查拦截而掩盖链接检查
            dev_path = repo / 'dev.html'
            dev_path.write_text(dev_path.read_text(encoding='utf-8').replace('href="tree.html"', 'href="missing-tree.html"'), encoding='utf-8')
            res = run_node([str(repo / 'scripts' / 'check.mjs')], tmp)
            self.assertNotEqual(res.returncode, 0)
            self.assertIn('missing-tree.html', res.stdout + res.stderr)


if __name__ == '__main__':
    unittest.main()
