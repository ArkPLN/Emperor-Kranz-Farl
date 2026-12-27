import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MARKER = '<!-- workbench:inject -->';

const toLf = (text) => text.replace(/\r\n?/g, '\n');

function trimBlankEdges(text) {
  const lines = toLf(text).split('\n');
  while (lines.length > 0 && lines[0].trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines.join('\n');
}

export function repoRootFrom(importMetaUrl) {
  return path.resolve(path.dirname(fileURLToPath(importMetaUrl)), '..');
}

export function generateDevHtml(rootDir) {
  const templatePath = path.join(rootDir, 'index.html');
  const partialPath = path.join(rootDir, 'partials', 'workbench.html');
  const template = toLf(fs.readFileSync(templatePath, 'utf8'));
  const partial = trimBlankEdges(fs.readFileSync(partialPath, 'utf8'));

  const markerCount = template.split(MARKER).length - 1;
  if (markerCount !== 1) {
    throw new Error(
      `index.html 必须包含且仅包含一次标记 ${MARKER}，实际出现 ${markerCount} 次`,
    );
  }
  if (partial === '') {
    throw new Error(`片段文件为空：${partialPath}`);
  }

  return template.replace(MARKER, `\n${partial}\n`);
}

function firstDiffLine(a, b) {
  const al = a.split('\n');
  const bl = b.split('\n');
  const n = Math.min(al.length, bl.length);
  for (let i = 0; i < n; i += 1) {
    if (al[i] !== bl[i]) {
      return { line: i + 1, expected: al[i], actual: bl[i] };
    }
  }
  if (al.length !== bl.length) {
    return {
      line: n + 1,
      expected: al[n] ?? '<EOF>',
      actual: bl[n] ?? '<EOF>',
    };
  }
  return null;
}

export function main(argv = process.argv.slice(2)) {
  const rootDir = repoRootFrom(import.meta.url);
  const devPath = path.join(rootDir, 'dev.html');
  const checkOnly = argv.includes('--check');

  if (checkOnly) {
    const generated = generateDevHtml(rootDir);
    if (!fs.existsSync(devPath)) {
      console.error('dev.html 不存在，请运行：node scripts/sync-dev.mjs');
      return 1;
    }
    // --check 将磁盘文件的 CRLF/CR 归一为 LF 后比较内容；生成与写入始终使用 LF。
    const onDisk = toLf(fs.readFileSync(devPath, 'utf8'));
    if (onDisk !== generated) {
      const diff = firstDiffLine(generated, onDisk);
      console.error('dev.html 与 index.html + partials/workbench.html 生成结果不一致。');
      if (diff) {
        console.error(`首个差异在第 ${diff.line} 行：`);
        console.error(`  期望: ${diff.expected}`);
        console.error(`  实际: ${diff.actual}`);
      }
      console.error('请运行：node scripts/sync-dev.mjs');
      return 1;
    }
    console.log('dev.html 与生成结果一致（LF 归一比较）。');
    return 0;
  }

  const generated = generateDevHtml(rootDir);
  const existing = fs.existsSync(devPath) ? fs.readFileSync(devPath, 'utf8') : null;
  if (existing === generated) {
    console.log('dev.html 已是最新，跳过写入（保留 mtime）。');
  } else {
    fs.writeFileSync(devPath, generated, 'utf8');
    console.log('已生成 dev.html。');
  }
  return 0;
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(`sync-dev 失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
