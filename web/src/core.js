/* Deskrawl Lab Web 2.0 · core.js
 * 命名空间、格式化、存储、提示、确认框、文件 IO。不含任何业务数值算法。
 */
(function () {
  'use strict';
  var DL = (window.DL = window.DL || {});
  DL.VERSION = '2.0.0';

  /* ---------------- 基础工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function clamp(v, a, b) { var n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : a; }
  function isNum(v) { return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)); }
  function debounce(fn, ms) {
    var t = null;
    function w() {
      var args = arguments, self = this;
      if (t) clearTimeout(t);
      t = setTimeout(function () { t = null; fn.apply(self, args); }, ms);
    }
    w.cancel = function () { if (t) { clearTimeout(t); t = null; } };
    w.pending = function () { return t !== null; };
    w.flush = function () { if (t) { clearTimeout(t); t = null; fn(); } };
    return w;
  }
  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function nextFrame() { return new Promise(function (r) { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { r(); }); else setTimeout(r, 16); }); }
  var uidSeq = 0;
  function uid(prefix) { uidSeq += 1; return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + uidSeq; }
  function getPath(obj, path) {
    return String(path).split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function pad2(n) { return String(n).padStart(2, '0'); }

  /* ---------------- 数字格式化 ---------------- */
  var nf = new Intl.NumberFormat('en-US');
  function fmtInt(n) {
    if (!isNum(n)) return '—';
    var v = Number(n);
    return nf.format(Math.round(v));
  }
  function fmtNum(n, d) {
    d = d == null ? 1 : d;
    if (!isNum(n)) return '—';
    var s = Number(n).toFixed(d);
    var parts = s.split('.');
    var head = nf.format(Number(parts[0]));
    if (head === '-0') head = '0';
    return parts.length > 1 ? head + '.' + parts[1] : head;
  }
  /* 中文量级短写：≥1 亿 → x.xx亿；≥1 万 → x.x万/xx.xx万；否则整数千分位 */
  function fmtWan(n) {
    if (!isNum(n)) return '—';
    var v = Number(n), a = Math.abs(v);
    if (a >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (a >= 1e4) return (v / 1e4).toFixed(a >= 1e6 ? 1 : 2) + '万';
    if (a >= 100) return fmtInt(v);
    return fmtNum(v, a < 10 ? 2 : 1);
  }
  function fmtPct(n, d, sign) {
    d = d == null ? 1 : d;
    if (!isNum(n)) return '—';
    var v = Number(n);
    var s = fmtNum(Math.abs(v), d);
    if (v < 0) return '−' + s + '%';
    return (sign && v > 0 ? '+' : '') + s + '%';
  }
  function fmtSignedInt(n) {
    if (!isNum(n)) return '—';
    var v = Math.round(Number(n));
    return (v > 0 ? '+' : v < 0 ? '−' : '') + nf.format(Math.abs(v));
  }
  function fmtSignedWan(n) {
    if (!isNum(n)) return '—';
    var v = Number(n);
    return (v > 0 ? '+' : v < 0 ? '−' : '') + fmtWan(Math.abs(v));
  }
  function fmtSec(s) {
    if (s === null || s === undefined || !Number.isFinite(Number(s))) return null;
    var v = Number(s);
    if (v < 10) return v.toFixed(2) + 's';
    if (v < 100) return v.toFixed(1) + 's';
    return Math.round(v) + 's';
  }
  /* 距离短写：8 → "8.0m"（与玩家口语一致，不带空格） */
  function fmtDist(v) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return n.toFixed(1) + 'm';
  }
  function fmtT(t) {
    if (!isNum(t)) return '—';
    var v = Number(t);
    return v.toFixed(v < 10 ? 2 : 1) + 's';
  }
  function fmtLevelTime(t) {
    if (!isNum(t)) return '—';
    var v = Number(t), m = Math.floor(v / 60), s = v - m * 60;
    return m + ':' + pad2(Math.round(s)).slice(-2);
  }
  function nowStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function dateShort(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ---------------- 图标 ---------------- */
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + esc(cls) : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + esc(name) + '"></use></svg>';
  }

  /* ---------------- 本地存储 ---------------- */
  var PREFIX = 'deskrawl.lab.v2.';
  var store = {
    ok: null,
    get: function (key, fallback) {
      try {
        var raw = window.localStorage.getItem(PREFIX + key);
        if (raw == null) return fallback === undefined ? null : fallback;
        return JSON.parse(raw);
      } catch (e) { return fallback === undefined ? null : fallback; }
    },
    set: function (key, val) {
      try { window.localStorage.setItem(PREFIX + key, JSON.stringify(val)); this.ok = true; return true; }
      catch (e) { this.ok = false; return false; }
    },
    remove: function (key) {
      try { window.localStorage.removeItem(PREFIX + key); } catch (e) {}
    }
  };

  /* ---------------- 轻提示 ---------------- */
  var toastSeq = 0;
  function toast(msg, kind, ms) {
    kind = kind || 'info';
    var root = document.getElementById('toast-root');
    if (!root) return;
    var ic = kind === 'ok' ? 'check' : kind === 'warn' ? 'alert' : kind === 'bad' ? 'alert' : 'info';
    var el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.setAttribute('role', kind === 'bad' || kind === 'warn' ? 'alert' : 'status');
    toastSeq += 1;
    el.dataset.toastId = String(toastSeq);
    el.innerHTML = icon(ic) + '<span>' + esc(msg) + '</span>';
    root.appendChild(el);
    while (root.children.length > 4) root.removeChild(root.firstChild);
    requestAnimationFrame(function () { el.classList.add('in'); });
    var ttl = ms == null ? (kind === 'bad' ? 3600 : 2600) : ms;
    setTimeout(function () {
      el.classList.remove('in');
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, ttl);
    return el;
  }
  function announce(msg) {
    var el = document.getElementById('sr-live');
    if (el) { el.textContent = ''; el.textContent = msg; }
  }

  /* ---------------- 确认框 ---------------- */
  var activeDialog = null;
  function closeDialog(result) {
    if (!activeDialog) return;
    var d = activeDialog;
    activeDialog = null;
    document.removeEventListener('keydown', d.onKey, true);
    if (d.el && d.el.parentNode) d.el.parentNode.removeChild(d.el);
    if (d.prev && d.prev.focus) { try { d.prev.focus({ preventScroll: true }); } catch (e) {} }
    d.resolve(result);
  }
  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      if (activeDialog) closeDialog(false);
      var prev = document.activeElement;
      var title = opts.title || '请确认';
      var body = opts.body || '';
      var okText = opts.confirmText || '确认';
      var cancelText = opts.cancelText || '取消';
      var danger = !!opts.danger;
      var wrap = document.createElement('div');
      wrap.className = 'modal-wrap';
      wrap.innerHTML =
        '<div class="modal-backdrop" data-modal-backdrop></div>' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle" aria-describedby="modalBody">' +
          '<div class="modal-ic ' + (danger ? 'is-danger' : '') + '">' + icon(danger ? 'alert' : 'info') + '</div>' +
          '<h2 class="modal-title" id="modalTitle">' + esc(title) + '</h2>' +
          '<div class="modal-body" id="modalBody">' + (opts.html ? body : esc(body)) + '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-ghost" data-modal="cancel" data-fk="modal-cancel">' + esc(cancelText) + '</button>' +
            '<button type="button" class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-modal="ok" data-fk="modal-ok">' + esc(okText) + '</button>' +
          '</div>' +
        '</div>';
      document.getElementById('layer-root').appendChild(wrap);
      var d = { el: wrap, prev: prev, resolve: resolve };
      d.onKey = function (ev) {
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeDialog(false); }
        else if (ev.key === 'Tab') {
          var f = wrap.querySelectorAll('button');
          if (!f.length) return;
          var first = f[0], last = f[f.length - 1];
          if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
          else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener('keydown', d.onKey, true);
      wrap.addEventListener('click', function (ev) {
        var t = ev.target.closest('[data-modal]');
        if (t) closeDialog(t.getAttribute('data-modal') === 'ok');
        else if (ev.target.hasAttribute('data-modal-backdrop')) closeDialog(false);
      });
      activeDialog = d;
      requestAnimationFrame(function () {
        var b = wrap.querySelector(danger ? '[data-modal="cancel"]' : '[data-modal="ok"]');
        if (b) b.focus();
      });
    });
  }

  /* ---------------- 文件 IO ---------------- */
  function download(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: (mime || 'application/json') + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 800);
      return true;
    } catch (e) { return false; }
  }
  function pickFile() {
    return new Promise(function (resolve, reject) {
      var input = document.getElementById('importFile');
      if (!input) { reject(new Error('找不到文件输入控件')); return; }
      input.value = '';
      var onChange = function () {
        input.removeEventListener('change', onChange);
        var f = input.files && input.files[0];
        if (!f) { resolve(null); return; }
        if (f.size > 2 * 1024 * 1024) { reject(new Error('文件过大（>2MB），不像是方案 JSON')); return; }
        var reader = new FileReader();
        reader.onload = function () { resolve({ name: f.name, text: String(reader.result || '') }); };
        reader.onerror = function () { reject(new Error('读取文件失败')); };
        reader.readAsText(f, 'utf-8');
      };
      input.addEventListener('change', onChange);
      input.click();
    });
  }

  /* ---------------- 小工具 ---------------- */
  function highlight(text, query) {
    var t = String(text == null ? '' : text);
    var q = String(query || '').trim();
    if (!q) return esc(t);
    var idx = t.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return esc(t);
    return esc(t.slice(0, idx)) + '<mark>' + esc(t.slice(idx, idx + q.length)) + '</mark>' + esc(t.slice(idx + q.length));
  }
  function ease(p) { p = clamp(p, 0, 1); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }

  DL.esc = esc;
  DL.clone = clone;
  DL.clamp = clamp;
  DL.isNum = isNum;
  DL.debounce = debounce;
  DL.tick = tick;
  DL.nextFrame = nextFrame;
  DL.uid = uid;
  DL.getPath = getPath;
  DL.fmtInt = fmtInt;
  DL.fmtNum = fmtNum;
  DL.fmtWan = fmtWan;
  DL.fmtPct = fmtPct;
  DL.fmtSignedInt = fmtSignedInt;
  DL.fmtSignedWan = fmtSignedWan;
  DL.fmtSec = fmtSec;
  DL.fmtT = fmtT;
  DL.fmtDist = fmtDist;
  DL.fmtLevelTime = fmtLevelTime;
  DL.nowStamp = nowStamp;
  DL.dateShort = dateShort;
  DL.icon = icon;
  DL.store = store;
  DL.toast = toast;
  DL.announce = announce;
  DL.confirm = confirmDialog;
  DL.closeDialog = closeDialog;
  DL.download = download;
  DL.pickFile = pickFile;
  DL.highlight = highlight;
  DL.ease = ease;
})();
