/* ==========================================================================
   C2：组合求解 Worker 胶水（不是页面脚本 —— 页面不加载本文件）
   --------------------------------------------------------------------------
   由 deskrawl-damage-lab/build-standalone.mjs 拼进单文件产物的
   <script type="text/plain" id="comboWorkerSrc">，运行期 Blob → Worker。
   拼装顺序（不可颠倒）：
     prelude(self.window = self) → data.js → minion-data.js → engine.js
     → affix.js → runes.js → combo-solver.js → 本文件
   为什么需要 prelude：这些文件用 window.X = ... 挂全局（worker 没有 window），
   且 data.js 的 window.DESKRAWL_DATA 没有 typeof 守卫，必须先补别名。

   契约：
     收 { kind:'solve', opts:{cfg,unlock,locked,rounds,duration}, id }
     回 { kind:'progress', id, last:{frac,note,dps,stage}, yields }   ≤10 次/秒
        { kind:'done',    id, res:<solveComboGen 的返回值>, yields, ms }
        { kind:'error',   id, message }
   停止：主线程直接 terminate()（立刻停、不留残状态），下次求解新建 Worker。
   本文件不摸 DOM；combo-solver/engine 也不摸（摸底一次 grep document → 0 处）。
   ========================================================================== */
(function (self) {
  'use strict';
  const PROGRESS_MIN_MS = 100;      /* 进度节流：≤10 次/秒，frac 仍取生成器真值 */
  let running = false;
  let stopped = false;

  self.onmessage = function (e) {
    const m = e.data || {};
    if (!m || typeof m !== 'object') return;
    if (m.kind === 'solve') { run(m); return; }
    if (m.kind === 'stop') { stopped = true; return; }   /* 只在切片之间有效，主线程实际用 terminate() */
    if (m.kind === 'ping') { self.postMessage({ kind: 'pong', id: m.id || 0, busy: running }); }
  };

  function run(m) {
    const id = m.id || 0;
    const t0 = Date.now();
    const opts = m.opts || {};
    running = true;
    stopped = false;
    let yields = 0, lastPost = 0;
    const send = o => {
      try { self.postMessage(Object.assign({ id: id }, o)); return true; }
      catch (err) { return false; }        /* 结构化克隆失败（结果里有函数/循环） */
    };
    try {
      if (!self.ComboSolver || typeof self.ComboSolver.solveComboGen !== 'function') {
        throw new Error('Worker 里没有 ComboSolver.solveComboGen（依赖拼接顺序不对）');
      }
      const it = self.ComboSolver.solveComboGen(opts);
      for (;;) {
        if (stopped) { running = false; send({ kind: 'stopped', yields: yields, ms: Date.now() - t0 }); return; }
        const r = it.next();
        if (r.done) {
          running = false;
          if (!send({ kind: 'done', res: r.value, yields: yields, ms: Date.now() - t0 })) {
            send({ kind: 'error', message: '求解结果不能结构化克隆（含函数或循环引用），未应用任何改动' });
          }
          return;
        }
        yields++;
        const now = Date.now();
        if (now - lastPost >= PROGRESS_MIN_MS) {      /* 节流只丢中间帧，不插值、不造假 */
          lastPost = now;
          send({ kind: 'progress', last: r.value || {}, yields: yields });
        }
      }
    } catch (err) {
      running = false;
      send({ kind: 'error', message: String((err && err.message) || err) });
    }
  }

  self.postMessage({ kind: 'ready' });
})(self);
