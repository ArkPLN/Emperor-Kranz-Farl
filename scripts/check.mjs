import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = process.argv.includes('--dist');
const rootDir = dist ? path.join(repo, 'dist') : repo;
const HTML_FILES = ['index.html', 'dev.html', 'tree.html'];
const MAP_FILES = ['assets/map.jpg', 'assets/map-preview.jpg'];
const MIN_MAP_BYTES = 100 * 1024;

const errors = [];
const stats = { jsChecked: 0, htmlChecked: 0, refsChecked: 0 };

function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

function collectScriptFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist', '.rspack-cache'].includes(entry.name)) continue;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectScriptFiles(full, out);
    } else if (entry.isFile() && (full.endsWith('.js') || full.endsWith('.mjs'))) {
      out.push(full);
    }
  }
  return out;
}

function getAttr(tag, attr) {
  const re = new RegExp(`(?:^|\\s)${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? '';
}

function isDynamicOrRemote(value) {
  const v = value.trim();
  return (
    /^(?:data:|https?:|mailto:|tel:|javascript:)/i.test(v) ||
    v.startsWith('#') ||
    v.includes('${') ||
    v.includes('{{') ||
    v.includes('<%')
  );
}

// 1. dev.html 同步检查
if (dist) {
  for (const file of ['index.html', 'dev.html', 'tree.html', 'content/ekf-content.js', ...MAP_FILES]) {
    if (!fs.readFileSync(path.join(repo, file)).equals(fs.readFileSync(path.join(rootDir, file)))) {
      errors.push(`构建文件与原文件内容不同：${file}`);
    }
  }
  for (const file of fs.readdirSync(rootDir, { recursive: true })) {
    if (file.endsWith('.map')) errors.push(`发布目录包含 Source Map：${file}`);
  }
}
const syncResult = spawnSync(
  process.execPath,
  [path.join(repo, 'scripts', 'sync-dev.mjs'), '--check'],
  { cwd: rootDir, encoding: 'utf8' },
);
if (syncResult.error || syncResult.status !== 0) {
  const detail = syncResult.error
    ? syncResult.error.message
    : `${syncResult.stdout || ''}${syncResult.stderr || ''}`.trim();
  errors.push(`dev.html 同步检查失败：\n${detail}`);
}

// 2. 所有 .js / .mjs 语法检查
const jsFiles = collectScriptFiles(rootDir).sort();
for (const file of jsFiles) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    const detail = res.error
      ? res.error.message
      : `${res.stderr || ''}${res.stdout || ''}`.trim();
    errors.push(`JS 语法检查失败：${path.relative(rootDir, file)}\n${detail}`);
  }
}
stats.jsChecked = jsFiles.length;

// 3. HTML id 唯一性与本地静态引用检查
for (const name of HTML_FILES) {
  const file = path.join(rootDir, name);
  if (!fs.existsSync(file)) {
    errors.push(`缺少 HTML 文件：${name}`);
    continue;
  }
  const raw = fs.readFileSync(file, 'utf8');
  const html = stripComments(raw);
  stats.htmlChecked += 1;

  const ids = new Map();
  const idRe = /(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = idRe.exec(html)) !== null) {
    const id = m[1] ?? m[2];
    if (!id) {
      errors.push(`${name} 存在空的 id 属性`);
      continue;
    }
    ids.set(id, (ids.get(id) || 0) + 1);
  }
  for (const [id, count] of ids) {
    if (count > 1) {
      errors.push(`${name} 存在重复 id="${id}"（共 ${count} 次）`);
    }
  }

  const refRules = [
    { tag: 'script', attr: 'src' },
    { tag: 'link', attr: 'href' },
    { tag: 'img', attr: 'src' },
    { tag: 'source', attr: 'src' },
    { tag: 'a', attr: 'href' },
  ];
  for (const { tag, attr } of refRules) {
    const tagRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
    let tm;
    while ((tm = tagRe.exec(html)) !== null) {
      const value = getAttr(tm[0], attr);
      if (value === null) continue;
      const trimmed = value.trim();
      if (!trimmed) {
        errors.push(`${name} 的 <${tag}> 含空的 ${attr} 引用`);
        continue;
      }
      if (isDynamicOrRemote(trimmed)) continue;
      const clean = decodeSafe(trimmed.split(/[?#]/)[0]);
      if (!clean) continue;
      const target = path.resolve(path.dirname(file), clean);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        errors.push(`${name} 引用不存在：${tag} ${attr}="${trimmed}"`);
      } else if (fs.statSync(target).size === 0) {
        errors.push(`${name} 引用为空文件：${tag} ${attr}="${trimmed}"`);
      } else {
        stats.refsChecked += 1;
      }
    }
  }

  // 5. workbench DOM 检查
  const hasWorkbenchId = /(?:^|\s)id\s*=\s*["']workbench["']/.test(html);
  if (name === 'index.html' && hasWorkbenchId) {
    errors.push('index.html 不应包含 id="workbench" 工作台 DOM');
  }
  if (name === 'dev.html' && !hasWorkbenchId) {
    errors.push('dev.html 应包含 id="workbench" 工作台 DOM');
  }
}

function decodeSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// 4. 地图资源存在且 > 100KB
for (const rel of MAP_FILES) {
  const p = path.join(rootDir, rel);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) {
    errors.push(`缺少地图资源：${rel}`);
  } else if (fs.statSync(p).size <= MIN_MAP_BYTES) {
    errors.push(`地图资源小于等于 100KB：${rel}（${fs.statSync(p).size} 字节）`);
  }
}

// 5. index.html marker 数量检查
const indexPath = path.join(rootDir, 'index.html');
if (fs.existsSync(indexPath)) {
  const indexRaw = fs.readFileSync(indexPath, 'utf8');
  const markerCount = (indexRaw.match(/<!--\s*workbench:inject\s*-->/g) || []).length;
  if (markerCount !== 1) {
    errors.push(`index.html 必须含有且仅含一个 workbench:inject 标记，实际为 ${markerCount} 个`);
  }
}

if (errors.length > 0) {
  console.error(`check 失败（${errors.length} 个问题）：`);
  for (const err of errors) console.error(`- ${err}`);
  process.exitCode = 1;
} else {
  console.log(
    `check 通过：dev.html 同步一致；${stats.jsChecked} 个 JS/MJS 语法通过；` +
      `${stats.htmlChecked} 个 HTML 无重复 id 且 ${stats.refsChecked} 个本地引用有效；` +
      `地图资源与 workbench 标记检查通过。`,
  );
}

export { rootDir };
