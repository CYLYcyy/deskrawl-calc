// Shared helpers for the knowledge generator.
// Data sources: engine/data.js (already projected from truth) and truth/*.json.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadData() {
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext('var window = globalThis;', sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'engine', 'data.js'), 'utf8'),
    sandbox,
    { filename: 'engine/data.js' },
  );
  const D = sandbox.window?.DESKRAWL_DATA;
  if (!D) throw new Error('engine/data.js did not define DESKRAWL_DATA');
  return D;
}

export function createContext() {
  const D = loadData();
  return {
    D,
    truth(name, { optional = false } = {}) {
      const file = path.join(ROOT, 'truth', name);
      if (!fs.existsSync(file)) {
        if (optional) return null;
        throw new Error(`missing truth source: truth/${name}`);
      }
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    },
  };
}

export function esc(value) {
  if (value === null || value === undefined) return '—';
  return String(value).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

export function table(headers, rows) {
  const lines = [
    `| ${headers.map(esc).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
  ];
  for (const row of rows) lines.push(`| ${row.map(esc).join(' | ')} |`);
  return `${lines.join('\n')}\n`;
}

export function bullets(items) {
  return `${items.map((item) => `- ${item}`).join('\n')}\n`;
}

export function num(value, digits = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const factor = 10 ** digits;
  return String(Math.round(n * factor) / factor);
}

export function fixed(value, digits = 2) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

export function pct(value, digits = 2) {
  const n = Number(value);
  return Number.isFinite(n) ? `${num(n * 100, digits)}%` : '—';
}

export function comma(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
}

export function versionLine(D) {
  const v = D.VERSION;
  const parts = [];
  if (v.game) parts.push(`游戏 ${v.game}（${v.gameDate ?? '—'}）`);
  if (v.patch) parts.push(v.patch);
  if (v.buildId) parts.push(`构建 ${v.buildId}`);
  return parts.join('；');
}

export function header(D, title) {
  return `# ${title}\n\n> 数据版本：${versionLine(D)}。本文件由 \`node tools/build-kb.mjs\` 从 \`truth/\` 与 \`engine/data.js\` 生成，请勿手改。\n`;
}

export function eleName(D, key) {
  const entry = D.ELEMENTS?.[key];
  if (typeof entry === 'string') return entry;
  return entry?.name ?? key ?? '—';
}
