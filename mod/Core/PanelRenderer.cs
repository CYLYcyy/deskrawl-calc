using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

namespace DeskrawlProbe.Core
{
    /// <summary>引擎视图的纯显示层。所有数值、分类和说明文字均来自 EnginePanelController 保留的引擎返回。</summary>
    internal sealed class PanelRenderer
    {
        private const float Width = PanelPlacement.BaseWidth;
        private const float Height = PanelPlacement.BaseHeight;
        private const float OverviewTop = 72f;
        private const float ReviewTop = 96f;
        private const float HitTop = 72f;
        private const float ViewBottom = Height - 42f;
        private const float FooterTop = Height - 42f;
        private const float OverviewGap = 3f;
        private const float ReviewGap = 5f;
        private const float HitGap = 2f;
        private const int VkLeftButton = 0x01;
        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int virtualKey);

        private static readonly Color Bg = new Color(0.055f, 0.071f, 0.106f, 0.985f);
        private static readonly Color Border = new Color(0.27f, 0.35f, 0.48f, 0.92f);
        private static readonly Color Row = new Color(0.10f, 0.14f, 0.21f, 0.98f);
        private static readonly Color ButtonBg = new Color(0.15f, 0.22f, 0.33f, 1f);
        private static readonly Color ButtonOn = new Color(0.20f, 0.43f, 0.56f, 1f);
        private static readonly Color Primary = new Color(0.955f, 0.973f, 0.992f, 1f);
        private static readonly Color Secondary = new Color(0.69f, 0.76f, 0.86f, 1f);
        private static readonly Color Red = new Color(1f, 0.48f, 0.44f, 1f);
        private static readonly Color Good = new Color(0.42f, 0.86f, 0.55f, 1f);
        private static readonly Color Gold = new Color(1f, 0.77f, 0.42f, 1f);

        private sealed class Click { public Rect Rect; public Action Action; }
        private sealed class OverviewRow { public string Key; public string CardKey; public string Text; public float RowHeight; public bool Header; public bool Core; }
        private sealed class DetailRow { public string Key = ""; public string Kind = ""; public string C1 = ""; public string C2 = ""; public string C3 = ""; public string C4 = ""; public bool Inherited; }

        private readonly List<Click> _clicks = new List<Click>();
        private readonly EnginePanelController _engine;
        private readonly Action<float, float> _onPositionCommitted;
        private readonly Action<float, float> _onEntryPositionCommitted;
        private readonly PanelViewState _view = new PanelViewState();
        private float _nx = PanelPlacement.DefaultNormalizedX, _ny = PanelPlacement.DefaultNormalizedY;
        private bool _dragging, _moved;
        private float _dx, _dy, _scale = -1f, _drawnScale = -1f;
        private float _entryX = PanelPlacement.DefaultEntryNormalizedX, _entryY = PanelPlacement.DefaultEntryNormalizedY;
        private bool _entryDragging, _entryMoved, _collapsed;
        private float _entryDx, _entryDy, _entryDownX, _entryDownY;
        private GUIStyle _fill, _row, _button, _buttonOn, _gold, _title, _head, _value, _body, _bodyWrap, _small, _smallWrap, _wrap, _core, _error, _entry, _inherit, _ok, _bad;

        private ScrollState _activeScroll;
        private float _viewTop, _viewBottom;
        private ProbeState _seenOverviewState, _seenReviewState, _seenHitState;

        internal PanelRenderer(Action<float, float> onPositionCommitted, Action<float, float> onEntryPositionCommitted, EnginePanelController engine)
        {
            _onPositionCommitted = onPositionCommitted;
            _onEntryPositionCommitted = onEntryPositionCommitted;
            _engine = engine;
        }

        internal void RestorePosition(float x, float y)
        {
            if (PanelPlacement.IsValidNormalized(x) && PanelPlacement.IsValidNormalized(y)) { _nx = x; _ny = y; }
        }

        internal void RestoreEntryPosition(float x, float y)
        {
            if (PanelPlacement.IsValidNormalized(x) && PanelPlacement.IsValidNormalized(y)) { _entryX = x; _entryY = y; }
        }

        internal void Handle(CapturePhase phase, string keyLabel, long now)
        {
            var ev = Event.current;
            if (ev == null) return;
            var sw = (float)Screen.width; var sh = (float)Screen.height;
            var scale = PanelPlacement.ScaleForHeight(sh);
            var p = PanelPlacement.Resolve(_nx, _ny, sw, sh, scale);
            var rect = new Rect(p.X, p.Y, Width * scale, Height * scale);
            var ep = PanelPlacement.ResolveEntry(_entryX, _entryY, sw, sh, scale);
            var entryRect = new Rect(ep.X, ep.Y, PanelPlacement.EntryWidth * scale, PanelPlacement.EntryHeight * scale);
            Pointer(ev, rect, entryRect, sw, sh, scale);
            _engine.SetVisible(!_collapsed);
            if (ev.type != EventType.Repaint) return;
            if (_dragging || _entryDragging) ClickThrough.Block(new Rect(0, 0, sw, sh));
            else
            {
                if (!_collapsed) ClickThrough.Block(rect);
                ClickThrough.Block(entryRect);
            }
            Ensure(scale);
            _clicks.Clear();
            if (!_collapsed) Draw(phase, keyLabel ?? "F8", p.X, p.Y, scale);
            DrawEntry(entryRect, scale);
        }

        private void Pointer(Event ev, Rect rect, Rect entryRect, float sw, float sh, float scale)
        {
            var up = ev.type == EventType.MouseUp || ev.rawType == EventType.MouseUp;
            var down = !_dragging || PhysicalDown();
            if (PanelDragPolicy.ShouldFinish(_dragging, up, down))
            {
                EndDrag(true);
                if (up || ev.type != EventType.Repaint) ev.Use();
                return;
            }
            if (_entryDragging)
            {
                var entryUp = ev.type == EventType.MouseUp || ev.rawType == EventType.MouseUp;
                if (entryUp || !PhysicalDown())
                {
                    // 快速点按时可能在下一帧上报前就松开；物理键已释放同样算一次点击。
                    // 只有越过阈值才视为拖动，手指的 1~2 像素抖动不能把开关吞掉。
                    var click = !_entryMoved;
                    EndEntryDrag(true);
                    if (entryUp || ev.type != EventType.Repaint) ev.Use();
                    if (click) { _collapsed = !_collapsed; ev.Use(); }
                }
                else if (ev.type == EventType.MouseDrag && ev.button == 0)
                {
                    if (!_entryMoved && Mathf.Abs(ev.mousePosition.x - _entryDownX) <= 4f * scale && Mathf.Abs(ev.mousePosition.y - _entryDownY) <= 4f * scale)
                    { ev.Use(); return; }
                    _entryMoved = true;
                    PanelPlacement.NormalizeEntry(ev.mousePosition.x - _entryDx, ev.mousePosition.y - _entryDy, sw, sh, scale, out var ex, out var ey);
                    if (ex != _entryX || ey != _entryY) { _entryX = ex; _entryY = ey; }
                    ev.Use();
                }
                return;
            }
            if (ev.type == EventType.ScrollWheel && !_collapsed && rect.Contains(ev.mousePosition) && _activeScroll != null)
            {
                var localY = (ev.mousePosition.y - rect.y) / Mathf.Max(0.0001f, scale);
                if (localY >= _viewTop && localY <= _viewBottom)
                {
                    _activeScroll.Offset = ScrollLayout.Clamp(_activeScroll.Offset + ev.delta.y * 42f, _activeScroll.ContentHeight, _activeScroll.ViewHeight);
                    _activeScroll.RestoreAnchor = false;
                    ev.Use();
                    return;
                }
            }
            if (ev.type == EventType.MouseDown)
            {
                if (entryRect.Contains(ev.mousePosition))
                {
                    if (ev.button != 0) return;
                    _entryDragging = true; _entryMoved = false;
                    _entryDx = ev.mousePosition.x - entryRect.x; _entryDy = ev.mousePosition.y - entryRect.y;
                    _entryDownX = ev.mousePosition.x; _entryDownY = ev.mousePosition.y;
                    ev.Use();
                    return;
                }
                if (_collapsed || !rect.Contains(ev.mousePosition)) return;
                for (int i = _clicks.Count - 1; i >= 0; i--)
                    if (_clicks[i].Rect.Contains(ev.mousePosition))
                    {
                        var action = _clicks[i].Action;
                        ev.Use();
                        try { action(); } catch (Exception ex) { ProbeLog.Warn("panel button failed: " + ex.Message); }
                        return;
                    }
                if (ev.button != 0) return;
                _dragging = true; _moved = false;
                _dx = ev.mousePosition.x - rect.x; _dy = ev.mousePosition.y - rect.y;
                ev.Use();
            }
            else if (ev.type == EventType.MouseDrag && _dragging && ev.button == 0)
            {
                PanelPlacement.Normalize(ev.mousePosition.x - _dx, ev.mousePosition.y - _dy, sw, sh, scale, out var nx, out var ny);
                if (nx != _nx || ny != _ny) { _nx = nx; _ny = ny; _moved = true; }
                ev.Use();
            }
        }

        private static bool PhysicalDown()
        {
            try { return PanelDragPolicy.IsLeftButtonDown(GetAsyncKeyState(VkLeftButton)); }
            catch { return true; }
        }

        private void EndDrag(bool save)
        {
            if (!_dragging) return;
            _dragging = false;
            if (save && _moved) { try { _onPositionCommitted?.Invoke(_nx, _ny); } catch (Exception ex) { ProbeLog.Warn("panel position save failed: " + ex.Message); } }
            _moved = false;
        }

        private void EndEntryDrag(bool save)
        {
            if (!_entryDragging) return;
            _entryDragging = false;
            if (save && _entryMoved)
            {
                try { _onEntryPositionCommitted?.Invoke(_entryX, _entryY); }
                catch (Exception ex) { ProbeLog.Warn("entry position save failed: " + ex.Message); }
            }
            _entryMoved = false;
        }

        private void DrawEntry(Rect rect, float scale)
        {
            Ensure(scale);
            GUI.Label(rect, "", _buttonOn);
            var border = new Rect(rect.x, rect.y, rect.width, 2f * scale);
            GUI.Label(border, "", _gold);
            // 入口按钮就是插件开关：只显示 Mod 名，点按切换面板，不把“探针”作为玩家称谓。
            GUI.Label(rect, "破晓之眼", _entry);
        }

        private void Draw(CapturePhase phase, string key, float ox, float oy, float s)
        {
            if (Mathf.Abs(_drawnScale - s) > 1e-4f)
            {
                _drawnScale = s;
                _view.OverviewScroll.KeepAnchor();
                _view.ReviewScroll.KeepAnchor();
                _view.DetailScroll.KeepAnchor();
            }
            var state = _engine.Current ?? new ProbeState();
            Rect R(float x, float y, float w, float h) => new Rect(ox + x * s, oy + y * s, w * s, h * s);
            void Fill(float x, float y, float w, float h, GUIStyle style) => GUI.Label(R(x, y, w, h), "", style);
            void Txt(float x, float y, float w, float h, string text, GUIStyle style) => GUI.Label(R(x, y, w, h), text ?? "", style);
            void Hit(float x, float y, float w, float h, Action action) => _clicks.Add(new Click { Rect = R(x, y, w, h), Action = action });
            void Button(float x, float y, float w, float h, string text, Action action, bool on = false)
            {
                Fill(x, y, w, h, on ? _buttonOn : _button);
                Txt(x, y, w, h, text, _body);
                Hit(x, y, w, h, action);
            }
            Action<float, float, float, float, string, Action, bool> btn = (x, y, w, h, text, action, on) => Button(x, y, w, h, text, action, on);

            Fill(0, 0, Width, Height, _fill);
            Fill(0, 0, Width, 2, _buttonOn); Fill(0, Height - 2, Width, 2, _buttonOn);
            Fill(0, 0, 2, Height, _buttonOn); Fill(Width - 2, 0, 2, Height, _buttonOn);
            if (state.Loading)
            {
                PaintTopBase(state, 70f, Txt, Fill);
                Txt(24, 154, Width - 48, 40, state.Status, _value);
                Footer(state, R, Txt, Fill, btn);
                return;
            }
            if (!string.IsNullOrEmpty(state.Error))
            {
                PaintTopBase(state, 70f, Txt, Fill);
                Txt(24, 96, Width - 48, 70, state.Error, _error);
                Footer(state, R, Txt, Fill, btn);
                return;
            }
            if (state.Tab == ProbeTab.Overview) DrawOverview(state, ox, oy, s, R, Txt, Fill, Hit, btn);
            else if (state.Tab == ProbeTab.Review) DrawReview(state, ox, oy, s, R, Txt, Fill, Hit, btn);
            else DrawHit(state, ox, oy, s, R, Txt, Fill, Hit, btn);
            Footer(state, R, Txt, Fill, btn);
        }

        /// <summary>在固定视口内裁切绘制列表行；行坐标仍用面板逻辑坐标（y 为绝对面板坐标），内部换算为裁切区局部像素。</summary>
        private void WithClip(float ox, float oy, float s, float viewTop, float viewBottom,
            Action<Action<float, float, float, float, GUIStyle>, Action<float, float, float, float, string, GUIStyle>> draw)
        {
            var clip = new Rect(ox, oy + viewTop * s, Width * s, (viewBottom - viewTop) * s);
            GUI.BeginClip(clip);
            try
            {
                void RF(float x, float y, float w, float h, GUIStyle style) => GUI.Label(new Rect(x * s, (y - viewTop) * s, w * s, h * s), "", style);
                void RT(float x, float y, float w, float h, string text, GUIStyle style) => GUI.Label(new Rect(x * s, (y - viewTop) * s, w * s, h * s), text ?? "", style);
                draw(RF, RT);
            }
            finally { GUI.EndClip(); }
        }

        private void PaintTopBase(ProbeState state, float bottom, Action<float, float, float, float, string, GUIStyle> Txt, Action<float, float, float, float, GUIStyle> Fill)
        {
            Fill(2, 2, Width - 4, bottom, _fill);
            Fill(0, 0, Width, 2, _buttonOn);
            Txt(16, 6, 370, 30, "破晓之眼 · DESKRAWL ORACLE", _title);
            Txt(390, 9, Width - 406, 26, "只显示引擎给出的结果", _small);
            Txt(16, 40, Width - 32, 22, state.Tab == ProbeTab.Overview ? "构筑概览" : state.Tab == ProbeTab.Review ? "复盘 · " + state.ArchiveId : "实际伤害详情", _head);
        }

        private void Footer(ProbeState state, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, string, Action, bool> Button)
        {
            Fill(2, FooterTop, Width - 4, 40, _fill);
            Fill(0, Height - 2, Width, 2, _buttonOn);
            var phase = DeskrawlProbe.Plugin.ActiveSession != null ? "记录中 · " + DeskrawlProbe.Plugin.ActiveSession.Id : "未记录";
            Txt(16, Height - 31, 360, 24, phase, _small);
            if (state.Tab == ProbeTab.Overview || state.Tab == ProbeTab.Review)
                Button(Width - 166, Height - 34, 150, 27, "返回构筑概览", () => { _view.OverviewScroll.KeepAnchor(); _engine.RefreshOverview(); }, false);
            if (state.Tab == ProbeTab.Review)
                Button(Width - 332, Height - 34, 156, 27, "刷新本次复盘", () => { _view.OpenGroupKey = null; _view.ReviewScroll.Reset(); _engine.LoadReview(); }, false);
            if (state.Tab == ProbeTab.Hit)
                Button(Width - 126, Height - 34, 110, 27, "← 返回", () => _engine.ReturnToReview(), false);
        }

        /* ---------------- 滚动视口工具 ---------------- */

        private static void PrepareScroll(ScrollState sc, string[] keys, float[] heights, float gap, float viewHeight, float[] ys, out int first, out int last)
        {
            ScrollLayout.Measure(heights, ys, gap);
            float contentH = heights.Length > 0 ? ys[heights.Length - 1] + heights[heights.Length - 1] : 0f;
            sc.ViewHeight = viewHeight;
            sc.ContentHeight = contentH;
            if (sc.RestoreAnchor)
            {
                int idx = ScrollLayout.FindKey(keys, sc.AnchorKey);
                if (idx >= 0) sc.Offset = ys[idx] - sc.AnchorOffset;
                sc.RestoreAnchor = false;
            }
            sc.Offset = ScrollLayout.Clamp(sc.Offset, contentH, viewHeight);
            first = -1;
            last = -1;
            for (int i = 0; i < heights.Length; i++)
            {
                if (ys[i] + heights[i] > sc.Offset && ys[i] < sc.Offset + viewHeight)
                {
                    if (first < 0) first = i;
                    last = i;
                }
            }
            if (first >= 0)
            {
                sc.AnchorKey = keys[first];
                sc.AnchorOffset = ys[first] - sc.Offset;
            }
            else
            {
                sc.AnchorKey = "";
                sc.AnchorOffset = 0f;
            }
        }

        private void Scrollbar(ScrollState sc, float viewTop, float viewBottom, float viewHeight, float contentHeight,
            Action<float, float, float, float, Action> Hit, Action<float, float, float, float, GUIStyle> Fill)
        {
            if (contentHeight <= viewHeight + 0.5f) return;
            var trackX = Width - 12f;
            var trackTop = viewTop + 2f;
            var trackH = Mathf.Max(8f, viewBottom - viewTop - 4f);
            Fill(trackX, trackTop, 5f, trackH, _row);
            var thumbH = Mathf.Max(26f, trackH * (viewHeight / contentHeight));
            var maxOff = Mathf.Max(1f, contentHeight - viewHeight);
            var thumbY = trackTop + (trackH - thumbH) * (sc.Offset / maxOff);
            Fill(trackX, thumbY, 5f, thumbH, _buttonOn);
            if (thumbY > trackTop + 1f)
            {
                var h = thumbY - trackTop;
                Hit(trackX - 2f, trackTop, 9f, h, () =>
                {
                    sc.Offset = ScrollLayout.Clamp(sc.Offset - sc.ViewHeight * 0.8f, sc.ContentHeight, sc.ViewHeight);
                    sc.RestoreAnchor = false;
                });
            }
            if (thumbY + thumbH < trackTop + trackH - 1f)
            {
                var top = thumbY + thumbH;
                var h = trackTop + trackH - top;
                Hit(trackX - 2f, top, 9f, h, () =>
                {
                    sc.Offset = ScrollLayout.Clamp(sc.Offset + sc.ViewHeight * 0.8f, sc.ContentHeight, sc.ViewHeight);
                    sc.RestoreAnchor = false;
                });
            }
        }

        /* ---------------- 构筑概览 ---------------- */

        private void DrawOverview(ProbeState state, float ox, float oy, float s, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, Action> Hit, Action<float, float, float, float, string, Action, bool> Button)
        {
            if (!ReferenceEquals(state, _seenOverviewState)) { _seenOverviewState = state; _view.OverviewScroll.KeepAnchor(); }
            float viewTop = OverviewTop, viewBottom = ViewBottom, viewH = viewBottom - viewTop;
            var sc = _view.OverviewScroll;
            _activeScroll = sc; _viewTop = viewTop; _viewBottom = viewBottom;

            var rows = new List<OverviewRow>();
            foreach (var c in state.Cards)
            {
                string key = string.IsNullOrEmpty(c.Id) ? (c.Label ?? "") : c.Id;
                bool expanded = _view.ExpandedCards.Contains(key);
                rows.Add(new OverviewRow { Key = "card:" + key, CardKey = key, Text = (expanded ? "－ " : "＋ ") + (c.Label ?? "") + "  ·  " + (c.Value ?? ""), RowHeight = 32, Header = true });
                if (!expanded) continue;
                if (!string.IsNullOrEmpty(c.Detail)) rows.Add(new OverviewRow { Key = "card:" + key + ":detail", Text = c.Detail, RowHeight = 23 });
                int li = 0;
                foreach (var line in c.Lines)
                    if (line != null && !string.IsNullOrEmpty(line.Text))
                    {
                        // 兼容仍在运行的旧引擎/新引擎：核心行由引擎用固定文字前缀标记，探针只负责着重显示。
                        bool core = line.Tone == "core" || line.Text.StartsWith("核心 · ");
                        rows.Add(new OverviewRow { Key = "card:" + key + ":line:" + li, Text = "  " + line.Text, RowHeight = core ? 25 : 23, Core = core });
                        li++;
                    }
            }
            if (!string.IsNullOrEmpty(state.OverviewMissing))
                rows.Add(new OverviewRow { Key = "missing", Text = state.OverviewMissing, RowHeight = 23 });
            int ni = 0;
            foreach (var notice in state.Notices)
                if (!string.IsNullOrEmpty(notice))
                    rows.Add(new OverviewRow { Key = "notice:" + ni++, Text = "提示：" + notice, RowHeight = 23 });
            if (rows.Count == 0)
                rows.Add(new OverviewRow { Key = "empty", Text = "引擎未返回构筑明细。", RowHeight = 32 });
            foreach (var row in rows)
                if (!row.Header)
                    row.RowHeight = Mathf.Max(row.RowHeight, Mathf.Ceil((row.Core ? _core : _wrap).CalcHeight(new GUIContent(row.Text), Width - 48)));

            int n = rows.Count;
            var keys = new string[n]; var hs = new float[n]; var ys = new float[n];
            for (int i = 0; i < n; i++) { keys[i] = rows[i].Key; hs[i] = rows[i].RowHeight; }
            void RowHit(float x, float y, float w, float h, Action act)
            {
                float t = Mathf.Max(y, viewTop), b = Mathf.Min(y + h, viewBottom);
                if (b > t) Hit(x, t, w, b - t, act);
            }
            PrepareScroll(sc, keys, hs, OverviewGap, viewH, ys, out int first, out int last);
            WithClip(ox, oy, s, viewTop, viewBottom, (RF, RT) =>
            {
                for (int i = first; i >= 0 && i <= last; i++)
                {
                    var row = rows[i];
                    var y = viewTop + ys[i] - sc.Offset;
                    RF(16, y, Width - 32, row.RowHeight, row.Header ? _buttonOn : _row);
                    if (row.Core) RF(16, y, 4, row.RowHeight, _gold);
                    RT(28, y, Width - 48, row.RowHeight, row.Text, row.Header ? _head : (row.Core ? _core : _wrap));
                    if (row.Header)
                    {
                        var cardKey = row.CardKey;
                        RowHit(16, y, Width - 32, row.RowHeight, () =>
                        {
                            if (!_view.ExpandedCards.Remove(cardKey)) _view.ExpandedCards.Add(cardKey);
                            _view.OverviewScroll.KeepAnchor();
                        });
                    }
                }
            });
            Scrollbar(sc, viewTop, viewBottom, viewH, sc.ContentHeight, Hit, Fill);
            PaintTopBase(state, 70f, Txt, Fill);
            Button(Width - 140, 38, 124, 28, "刷新构筑", () => _engine.RefreshOverview(), true);
            Button(Width - 260, 38, 110, 28, "查看复盘", () => { _view.OpenGroupKey = null; _view.ReviewScroll.Reset(); _engine.LoadReview(); }, false);
        }

        /* ---------------- 复盘 ---------------- */

        private void DrawReview(ProbeState state, float ox, float oy, float s, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, Action> Hit, Action<float, float, float, float, string, Action, bool> Button)
        {
            if (!ReferenceEquals(state, _seenReviewState)) { _seenReviewState = state; _view.ReviewScroll.KeepAnchor(); }
            float viewTop = ReviewTop, viewBottom = ViewBottom, viewH = viewBottom - viewTop;
            var sc = _view.ReviewScroll;
            _activeScroll = sc; _viewTop = viewTop; _viewBottom = viewBottom;

            if (state.Groups.Count == 0)
            {
                PaintTopBase(state, 94f, Txt, Fill);
                Txt(24, 108, Width - 48, 40, "这次归档没有可显示的实际伤害。", _body);
                return;
            }
            ProbeGroup open = _view.OpenGroupKey == null ? null : state.Groups.Find(g => g.Key == _view.OpenGroupKey);
            if (_view.OpenGroupKey != null && open == null) _view.OpenGroupKey = null;
            void RowHit(float x, float y, float w, float h, Action act)
            {
                float t = Mathf.Max(y, viewTop), b = Mathf.Min(y + h, viewBottom);
                if (b > t) Hit(x, t, w, b - t, act);
            }

            if (_view.OpenGroupKey == null)
            {
                int n = state.Groups.Count;
                var keys = new string[n]; var hs = new float[n]; var ys = new float[n];
                for (int i = 0; i < n; i++) { keys[i] = "group:" + state.Groups[i].Key; hs[i] = 42f; }
                PrepareScroll(sc, keys, hs, ReviewGap, viewH, ys, out int first, out int last);
                WithClip(ox, oy, s, viewTop, viewBottom, (RF, RT) =>
                {
                    for (int i = first; i >= 0 && i <= last; i++)
                    {
                        var g = state.Groups[i];
                        var y = viewTop + ys[i] - sc.Offset;
                        RF(16, y, Width - 32, 41, _row);
                        RT(30, y, 280, 41, g.Label, _body);
                        RT(320, y, Width - 360, 41, g.Summary, _small);
                        RT(Width - 34, y, 24, 41, "›", _value);
                        var key = g.Key;
                        RowHit(16, y, Width - 32, 41, () =>
                        {
                            _view.OpenGroupKey = key;
                            _view.ReviewScroll.Reset();
                        });
                    }
                });
                Scrollbar(sc, viewTop, viewBottom, viewH, sc.ContentHeight, Hit, Fill);
                PaintTopBase(state, 94f, Txt, Fill);
                var total = state.Archives != null ? state.Archives.Count : 0;
                var idx = state.ArchiveIndex;
                if (total > 1 && idx >= 0)
                {
                    Txt(22, 66, Width - 300, 24, "采数 " + (idx + 1) + " / " + total + " · " + state.ArchiveId, _small);
                    if (idx > 0)
                        Button(Width - 258, 63, 118, 26, "‹ 上一份", () => { _view.OpenGroupKey = null; _view.ReviewScroll.Reset(); _engine.LoadReviewAt(idx - 1); }, false);
                    if (idx + 1 < total)
                        Button(Width - 132, 63, 116, 26, "下一份 ›", () => { _view.OpenGroupKey = null; _view.ReviewScroll.Reset(); _engine.LoadReviewAt(idx + 1); }, false);
                }
                else
                {
                    Txt(22, 66, Width - 44, 24, "按技能查看全部实际伤害数值；点技能进入。", _small);
                }
                return;
            }

            int en = open.Values.Count;
            var ekeys = new string[en]; var ehs = new float[en]; var eys = new float[en];
            for (int i = 0; i < en; i++) { ekeys[i] = "event:" + open.Values[i].Ref; ehs[i] = 36f; }
            PrepareScroll(sc, ekeys, ehs, ReviewGap, viewH, eys, out int ef, out int el);
            WithClip(ox, oy, s, viewTop, viewBottom, (RF, RT) =>
            {
                for (int i = ef; i >= 0 && i <= el; i++)
                {
                    var v = open.Values[i];
                    var y = viewTop + eys[i] - sc.Offset;
                    RF(16, y, Width - 32, 35, _row);
                    RT(30, y, 330, 35, v.Text, _value);
                    RT(350, y, 245, 35, "#" + v.Ref + "  ·  " + v.KindText + "  ·  " + v.CritText, _small);
                    var ratioText = string.IsNullOrEmpty(v.RatioText) && v.RatioState == "na" ? "—" : v.RatioText;
                    if (!string.IsNullOrEmpty(ratioText))
                        RT(598, y, 78, 35, ratioText, v.RatioState == "pass" ? _ok : v.RatioState == "fail" ? _bad : _small);
                    RT(Width - 60, y, 34, 35, "›", _value);
                    var vv = v;
                    RowHit(16, y, Width - 32, 35, () =>
                    {
                        _view.DetailScroll.Reset();
                        _view.ExplainOpen = false;
                        _engine.OpenHit(vv.Ref, vv.ObservationHitId);
                    });
                }
            });
            Scrollbar(sc, viewTop, viewBottom, viewH, sc.ContentHeight, Hit, Fill);
            PaintTopBase(state, 94f, Txt, Fill);
            Button(18, 62, 106, 26, "← 技能列表", () => { _view.OpenGroupKey = null; _view.ReviewScroll.Reset(); }, false);
            var openHead = open.Label + " · " + open.Summary;
            if (!string.IsNullOrEmpty(open.CritRateText) || !string.IsNullOrEmpty(open.PassRateText))
                openHead += "  ·  暴击率 " + open.CritRateText + "  ·  通过率 " + open.PassRateText;
            Txt(138, 62, Width - 156, 27, openHead, _head);
        }

        /* ---------------- 单发详情 ---------------- */

        private void DrawHit(ProbeState state, float ox, float oy, float s, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, Action> Hit, Action<float, float, float, float, string, Action, bool> Button)
        {
            if (!ReferenceEquals(state, _seenHitState)) { _seenHitState = state; _view.DetailScroll.KeepAnchor(); }
            var h = state.Hit;
            float viewTop = HitTop, viewBottom = ViewBottom, viewH = viewBottom - viewTop;
            var sc = _view.DetailScroll;
            _activeScroll = sc; _viewTop = viewTop; _viewBottom = viewBottom;
            if (h == null)
            {
                PaintTopBase(state, 70f, Txt, Fill);
                Txt(24, 100, Width - 48, 40, "引擎未返回这一发的明细。", _body);
                return;
            }
            var rows = BuildDetailRows(h);
            int n = rows.Count;
            var keys = new string[n]; var hs = new float[n]; var ys = new float[n];
            for (int i = 0; i < n; i++) { keys[i] = rows[i].Key; hs[i] = DetailRowHeight(rows[i]); }
            void RowHit(float x, float y, float w, float h, Action act)
            {
                float t = Mathf.Max(y, viewTop), b = Mathf.Min(y + h, viewBottom);
                if (b > t) Hit(x, t, w, b - t, act);
            }
            PrepareScroll(sc, keys, hs, HitGap, viewH, ys, out int first, out int last);
            WithClip(ox, oy, s, viewTop, viewBottom, (RF, RT) =>
            {
                for (int i = first; i >= 0 && i <= last; i++)
                    DrawDetailRow(rows[i], viewTop + ys[i] - sc.Offset, hs[i], RF, RT, RowHit);
            });
            Scrollbar(sc, viewTop, viewBottom, viewH, sc.ContentHeight, Hit, Fill);
            PaintTopBase(state, 70f, Txt, Fill);
            Button(18, 38, 124, 27, "← 返回技能", () => _engine.ReturnToReview(), false);
            Txt(156, 38, Width - 172, 27, h.Title, _head);
        }

        /// <summary>详情页的行清单：全部文字与数值来自引擎返回，插件只决定行的顺序与稳定 key（滚动锚点用）。</summary>
        private List<DetailRow> BuildDetailRows(ProbeHit h)
        {
            var rows = new List<DetailRow>();
            int fi = 0;
            foreach (var f in h.Facts)
                if (!string.IsNullOrEmpty(f.Label) || !string.IsNullOrEmpty(f.Value))
                    rows.Add(new DetailRow { Key = "fact:" + (fi++), Kind = "pair", C1 = f.Label, C2 = f.Value });
            if (h.Trigger != null && h.Trigger.Present)
            {
                int ti = 0;
                foreach (var f in h.Trigger.Facts)
                    rows.Add(new DetailRow { Key = "trigger:" + (ti++), Kind = "pair", C1 = f.Label, C2 = f.Value });
            }

            rows.Add(new DetailRow { Key = "head:breakdown", Kind = "head", C1 = "乘区拆解" });
            var b = h.Breakdown;
            if (b != null && b.Available)
            {
                rows.Add(new DetailRow { Key = "thead:breakdown", Kind = "thead", C1 = "乘区", C2 = "倍率", C3 = "累计伤害", C4 = "计算来源" });
                rows.Add(new DetailRow { Key = "bd:base", Kind = "trow", C1 = b.BaseLabel, C2 = "—", C3 = b.BaseValue, C4 = b.BaseSource });
                int si = 0;
                foreach (var st in b.Steps)
                    rows.Add(new DetailRow { Key = "bd:step:" + (si++), Kind = "trow", C1 = st.Name, C2 = st.Mult, C3 = st.After, C4 = st.Source, Inherited = st.Inherited });
                rows.Add(new DetailRow { Key = "bd:final", Kind = "trow", C1 = "最终（截断取整）", C2 = "—", C3 = b.FinalValue, C4 = b.Rule });
            }
            else
            {
                var why = b != null && !string.IsNullOrEmpty(b.Reason) ? b.Reason : "引擎未提供这一发的乘区拆解。";
                if ((b == null || !b.Available) && h.Reference != null && !h.Reference.Available)
                {
                    var lines = SplitReason(h.Reference.Reason);
                    if (lines.Length > 0) why = lines[0];
                }
                rows.Add(new DetailRow { Key = "bd:why", Kind = "pair", C1 = "拆解", C2 = why });
            }

            bool hasObs = !string.IsNullOrEmpty(h.Observation.Status);
            if (hasObs)
            {
                rows.Add(new DetailRow { Key = "head:verdict", Kind = "head", C1 = "引擎判定" });
                rows.Add(new DetailRow { Key = "verdict:label", Kind = "pair", C1 = "判定", C2 = h.Observation.Label });
                if (!string.IsNullOrEmpty(h.Observation.Headline)) rows.Add(new DetailRow { Key = "verdict:headline", Kind = "pair", C1 = "说明", C2 = h.Observation.Headline });
                if (!string.IsNullOrEmpty(h.Observation.Summary)) rows.Add(new DetailRow { Key = "verdict:summary", Kind = "pair", C1 = "实测与预测", C2 = h.Observation.Summary });
                int dn = 0;
                foreach (var line in h.Observation.Detail) if (!string.IsNullOrEmpty(line)) dn++;
                if (dn > 0)
                {
                    // 引擎解释逐条收纳在一个可展开栏目里，默认收起；展开/收起不会移动当前阅读位置。
                    rows.Add(new DetailRow { Key = "fold:explain", Kind = "fold", C1 = (_view.ExplainOpen ? "－ " : "＋ ") + "引擎解释（" + dn + " 条）" });
                    if (_view.ExplainOpen)
                    {
                        int ei = 0;
                        foreach (var line in h.Observation.Detail)
                            if (!string.IsNullOrEmpty(line)) rows.Add(new DetailRow { Key = "explain:" + (ei++), Kind = "text", C1 = line });
                    }
                }
            }
            else if (!string.IsNullOrEmpty(h.Comparison.Label))
            {
                rows.Add(new DetailRow { Key = "head:cmp", Kind = "head", C1 = "对拍结果" });
                rows.Add(new DetailRow { Key = "cmp:label", Kind = "pair", C1 = "结果", C2 = h.Comparison.Label });
                if (!string.IsNullOrEmpty(h.Comparison.Summary)) rows.Add(new DetailRow { Key = "cmp:summary", Kind = "pair", C1 = "数值对照", C2 = h.Comparison.Summary });
                if (!string.IsNullOrEmpty(h.Comparison.Detail)) rows.Add(new DetailRow { Key = "cmp:detail", Kind = "pair", C1 = "怎么读", C2 = h.Comparison.Detail });
            }
            if (!hasObs)
            {
                rows.Add(new DetailRow { Key = "head:ref", Kind = "head", C1 = "引擎单发参照" });
                if (h.Reference.Available)
                {
                    rows.Add(new DetailRow { Key = "ref:value", Kind = "pair", C1 = "引擎计算值", C2 = h.Reference.Value });
                    int ri = 0;
                    foreach (var reason in SplitReason(h.Reference.Reason)) rows.Add(new DetailRow { Key = "ref:note:" + (ri++), Kind = "text", C1 = reason });
                }
                else if (!string.IsNullOrEmpty(h.Reference.Reason))
                {
                    int ri = 0;
                    foreach (var reason in SplitReason(h.Reference.Reason)) rows.Add(new DetailRow { Key = "ref:reason:" + (ri++), Kind = "pair", C1 = "原因", C2 = reason });
                }
            }

            rows.Add(new DetailRow { Key = "head:buffs", Kind = "head", C1 = "影响当次伤害的 buff" });
            if (h.Buffs.Count == 0)
            {
                rows.Add(new DetailRow { Key = "buff:none", Kind = "pair", C1 = "buff", C2 = "本次快照没有记录到状态" });
            }
            else
            {
                int bi = 0;
                foreach (var bf in h.Buffs)
                {
                    var meta = new List<string>();
                    if (!string.IsNullOrEmpty(bf.Owner)) meta.Add(bf.Owner);
                    if (!string.IsNullOrEmpty(bf.StacksText)) meta.Add(bf.StacksText);
                    if (!string.IsNullOrEmpty(bf.RemainingText)) meta.Add(bf.RemainingText);
                    var metaText = string.Join(" · ", meta);
                    var value = string.IsNullOrEmpty(bf.Effect) ? metaText : (metaText.Length > 0 ? metaText + "：" + bf.Effect : bf.Effect);
                    rows.Add(new DetailRow { Key = "buff:" + (bi++), Kind = "pair", C1 = bf.Name, C2 = value });
                }
            }
            return rows;
        }

        private static string[] SplitReason(string text)
        {
            return string.IsNullOrEmpty(text) ? new string[0] : text.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
        }

        private float DetailRowHeight(DetailRow row)
        {
            switch (row.Kind)
            {
                case "head": return 28f;
                case "fold": return 28f;
                case "thead": return 28f;
                case "trow": return Mathf.Max(30f, _smallWrap.CalcHeight(new GUIContent(row.C4 ?? ""), 344f) + 8f);
                case "text": return Mathf.Max(20f, _smallWrap.CalcHeight(new GUIContent(row.C1 ?? ""), Width - 56f) + 4f);
                default: return Mathf.Max(30f, _bodyWrap.CalcHeight(new GUIContent(row.C2 ?? ""), Width - 204f) + 8f);
            }
        }

        private void DrawDetailRow(DetailRow row, float y, float hgt, Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, string, GUIStyle> Txt, Action<float, float, float, float, Action> Hit)
        {
            float w = Width - 32;
            switch (row.Kind)
            {
                case "head":
                    Txt(24, y, Width - 48, hgt, row.C1, _head);
                    break;
                case "fold":
                    Fill(16, y, w, hgt, _button);
                    Txt(26, y, w - 20, hgt, row.C1, _body);
                    Hit(16, y, w, hgt, () =>
                    {
                        _view.ExplainOpen = !_view.ExplainOpen;
                        _view.DetailScroll.KeepAnchor();
                    });
                    break;
                case "thead":
                    Fill(16, y, w, hgt, _row);
                    Txt(24, y, 158, hgt, row.C1, _small);
                    Txt(186, y, 78, hgt, row.C2, _small);
                    Txt(268, y, 148, hgt, row.C3, _small);
                    Txt(420, y, 344, hgt, row.C4, _small);
                    break;
                case "trow":
                    Fill(16, y, w, hgt, _row);
                    Txt(24, y, 158, hgt, row.C1, row.Inherited ? _inherit : _body);
                    Txt(186, y, 78, hgt, row.C2, _body);
                    Txt(268, y, 148, hgt, row.C3, _body);
                    Txt(420, y, 344, hgt, row.C4, _smallWrap);
                    break;
                case "text":
                    Txt(28, y, Width - 56, hgt, row.C1, _smallWrap);
                    break;
                default:
                    Fill(16, y, w, hgt, _row);
                    Txt(24, y, 148, hgt, row.C1, _small);
                    Txt(176, y, Width - 204, hgt, row.C2, _bodyWrap);
                    break;
            }
        }

        private void Ensure(float scale)
        {
            if (_fill == null)
            {
                _fill = FillStyle(Bg); _row = FillStyle(Row); _button = FillStyle(ButtonBg); _buttonOn = FillStyle(ButtonOn); _gold = FillStyle(Gold);
            }
            if (_scale == scale && _title != null) return;
            _scale = scale;
            _title = TextStyle(20, FontStyle.Bold, Primary, scale);
            _head = TextStyle(16, FontStyle.Bold, Primary, scale);
            _value = TextStyle(21, FontStyle.Bold, Primary, scale);
            _body = TextStyle(16, FontStyle.Normal, Primary, scale);
            _bodyWrap = TextStyle(16, FontStyle.Normal, Primary, scale);
            _bodyWrap.wordWrap = true;
            _small = TextStyle(14, FontStyle.Normal, Secondary, scale);
            _smallWrap = TextStyle(14, FontStyle.Normal, Secondary, scale);
            _smallWrap.wordWrap = true;
            _inherit = TextStyle(14, FontStyle.Normal, Gold, scale);
            _inherit.wordWrap = true;
            _wrap = TextStyle(14, FontStyle.Normal, Secondary, scale);
            _wrap.wordWrap = true;
            _core = TextStyle(14, FontStyle.Bold, Gold, scale);
            _core.wordWrap = true;
            _error = TextStyle(16, FontStyle.Normal, Red, scale);
            _ok = TextStyle(14, FontStyle.Bold, Good, scale);
            _bad = TextStyle(14, FontStyle.Bold, Red, scale);
            _entry = TextStyle(15, FontStyle.Bold, Primary, scale);
            _entry.alignment = TextAnchor.MiddleCenter;
        }

        private static GUIStyle FillStyle(Color c)
        {
            var tex = new Texture2D(1, 1); tex.SetPixel(0, 0, c); tex.Apply(); tex.hideFlags = HideFlags.HideAndDontSave;
            var s = new GUIStyle(); s.normal.background = tex; return s;
        }

        private static GUIStyle TextStyle(int size, FontStyle style, Color c, float scale)
        {
            var s = new GUIStyle(GUI.skin.label) { fontSize = Mathf.Max(1, Mathf.RoundToInt(size * scale)), fontStyle = style, wordWrap = false, alignment = TextAnchor.MiddleLeft };
            s.normal.textColor = c; return s;
        }
    }
}
