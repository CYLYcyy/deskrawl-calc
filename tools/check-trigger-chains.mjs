#!/usr/bin/env node
/**
 * 三件联动装备（战饮腰带 / 炼血者之履 / 收割者护肩）的全链路门禁。
 *
 * 为什么单独有一条：2da71a2 把 triggerChains 写进了 engine.js，但「只写进引擎」是不够的——
 * 桥不透传 triggerRates、桌面端白名单不带 triggerRates、真源没有对账项，
 * 结果就是装备穿在身上、引擎也有实现，桌面端/网页端永远按 0 计还静默不报错。
 * 这条门禁同时钉三层：
 *   ① engine.js  triggerChains 的联立期望（不摊覆盖率进单跳，周期口径才并入平均增益）
 *   ② bridge.mjs  calc 透传 triggerRates 并原样带出 triggerChains 与 warnings
 *   ③ 桌面端 CalcExtraKeys 含 triggerRates、CalcResultDto 含 TriggerChains、单跳页显示 warnings
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ① 引擎层 */
const ctx = { console };
vm.createContext(ctx);
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine', f), 'utf8'), ctx, { filename: f });
}
const E = ctx.window.Engine;
const legs = ['draught', 'blooddistiller', 'reaperpauldrons'];
const eng = E.triggerChains({ legendaries: legs, classKey: 'sorcerer' }, {
  directHitsPerSec: 3, potionMaxCharges: 3
});
if (!eng.equipped.belt || !eng.equipped.boots || !eng.equipped.shoulder) fail('引擎未识别三件联动装备');
if (Math.abs(eng.buff.uptime - 0.055045871559633044) > 1e-9) fail('引擎战饮 uptime 漂移：' + eng.buff.uptime);
if (Math.abs(eng.buff.averageAllPct - 1.9266055045871566) > 1e-9) fail('引擎平均全伤增益漂移：' + eng.buff.averageAllPct);
const noInput = E.triggerChains({ legendaries: legs, classKey: 'sorcerer' }, {});
if (noInput.buff.uptime !== 0 || noInput.warnings.length < 3) fail('未给触发速率时应按 0 计并留 3 条 warnings，不得暗摊覆盖率');

/* ② 桥层：calc 必须透传 triggerRates，并在无输入时把 warnings 原样带出 */
const ask = (params) => {
  const req = { id: 'tc', method: 'calc', params };
  const res = spawnSync(process.execPath, [path.join(ROOT, 'engine', 'bridge.mjs')], {
    input: JSON.stringify(req) + '\n', encoding: 'utf8'
  });
  if (res.status !== 0) fail('bridge 退出码 ' + res.status + '：' + (res.stderr || '').slice(0, 300));
  const line = (res.stdout || '').split(/\r?\n/).find(x => x.startsWith('{"id":"tc"'));
  if (!line) fail('bridge 没有返回 calc 结果');
  const out = JSON.parse(line);
  if (!out.ok) fail('bridge calc 报错：' + JSON.stringify(out.error || out).slice(0, 300));
  return out.result;
};
const base = {
  classKey: 'sorcerer', element: 'lightning', primaryType: 'strong', skillId: 's_storm',
  gearPanel: {}, legendaries: legs
};
const withRates = ask(Object.assign({}, base, { triggerRates: { directHitsPerSec: 3, potionMaxCharges: 3 } }));
if (!withRates.triggerChains || !withRates.triggerChains.buff) fail('bridge 没带出 triggerChains（triggerRates 未透传）');
if (Math.abs(withRates.triggerChains.buff.uptime - eng.buff.uptime) > 1e-9) fail('bridge 与引擎的联动 uptime 不一致');
const withoutRates = ask(base);
if (!withoutRates.triggerChains || withoutRates.triggerChains.warnings.length < 3) fail('bridge 缺省输入时未带出联动 warnings（静默按 0 是假绿）');

/* ③ 桌面端接线 */
const session = read('desktop/DeskrawlLab.App/Services/LabSession.cs');
if (!/CalcExtraKeys[^\n]*"triggerRates"/.test(session)) fail('桌面端 CalcExtraKeys 白名单缺 triggerRates');
const dto = read('desktop/DeskrawlLab.App/Models/Dto.cs');
if (!/class TriggerChainDto/.test(dto) || !/TriggerChainDto\? TriggerChains/.test(dto)) fail('桌面端 CalcResultDto 缺 TriggerChains');
const view = read('desktop/DeskrawlLab.App/Views/SingleShotView.xaml.cs');
if (!/chainWarnings/.test(view)) fail('桌面端单跳页未显示联动链 warnings');

console.log('OK: 三件联动装备全链路一致（引擎 triggerChains ↔ bridge triggerRates ↔ 桌面端白名单/展示）');
