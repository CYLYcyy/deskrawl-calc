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
        private const int EventsPerPage = 9;
        private const int GroupsPerPage = 8;
        private const int DetailLinesPerPage = 11;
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
        private static readonly Color Gold = new Color(1f, 0.77f, 0.42f, 1f);

        private sealed class Click { public Rect Rect; public Action Action; }
        private sealed class OverviewRow { public string Text; public float RowHeight; public bool Header; public bool Core; public string Key; }
        private sealed class DetailRow { public string Kind = ""; public string C1 = ""; public string C2 = ""; public string C3 = ""; public string C4 = ""; public bool Inherited; }
        private readonly List<Click> _clicks = new List<Click>();
        private readonly EnginePanelController _engine;
        private readonly Action<float, float> _onPositionCommitted;
        private readonly Action<float, float> _onEntryPositionCommitted;
        private float _nx = PanelPlacement.DefaultNormalizedX, _ny = PanelPlacement.DefaultNormalizedY;
        private bool _dragging, _moved;
        private float _dx, _dy, _scale = -1f;
        private float _entryX = PanelPlacement.DefaultEntryNormalizedX, _entryY = PanelPlacement.DefaultEntryNormalizedY;
        private bool _entryDragging, _entryMoved, _collapsed;
        private float _entryDx, _entryDy, _entryDownX, _entryDownY;
        private GUIStyle _fill, _row, _button, _buttonOn, _gold, _title, _head, _value, _body, _bodyWrap, _small, _smallWrap, _wrap, _core, _error, _entry, _inherit;
        private readonly HashSet<string> _expandedCards = new HashSet<string>();
        private string _openGroup = null;
        private int _overviewPage, _groupPage, _eventPage, _detailPage;
        private bool _explainOpen;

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
            var t = R(0, 0, Width, Height);
            Fill(0, 0, Width, 2, _buttonOn); Fill(0, Height - 2, Width, 2, _buttonOn);
            Fill(0, 0, 2, Height, _buttonOn); Fill(Width - 2, 0, 2, Height, _buttonOn);
            Txt(16, 6, 370, 30, "破晓之眼 · DESKRAWL ORACLE", _title);
            Txt(390, 9, Width - 406, 26, "只显示引擎给出的结果", _small);
            Txt(16, 40, Width - 32, 22, state.Tab == ProbeTab.Overview ? "构筑概览" : state.Tab == ProbeTab.Review ? "复盘 · " + state.ArchiveId : "实际伤害详情", _head);
            if (state.Loading) { Txt(24, 154, Width - 48, 40, state.Status, _value); return; }
            if (!string.IsNullOrEmpty(state.Error)) { Txt(24, 96, Width - 48, 70, state.Error, _error); Footer(state, R, Txt, Fill, btn); return; }
            if (state.Tab == ProbeTab.Overview) DrawOverview(state, R, Txt, Fill, Hit, btn);
            else if (state.Tab == ProbeTab.Review) DrawReview(state, R, Txt, Fill, Hit, btn);
            else DrawHit(state, R, Txt, Fill, Hit, btn);
            Footer(state, R, Txt, Fill, btn);
        }

        private void Footer(ProbeState state, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, string, Action, bool> Button)
        {
            var phase = DeskrawlProbe.Plugin.ActiveSession != null ? "记录中 · " + DeskrawlProbe.Plugin.ActiveSession.Id : "未记录";
            Txt(16, Height - 31, 360, 24, phase, _small);
            if (state.Tab == ProbeTab.Overview || state.Tab == ProbeTab.Review)
                Button(Width - 166, Height - 34, 150, 27, "返回构筑概览", () => _engine.RefreshOverview(), false);
            if (state.Tab == ProbeTab.Review)
                Button(Width - 332, Height - 34, 156, 27, "刷新本次复盘", () => { _openGroup = null; _eventPage = 0; _engine.LoadReview(); }, false);
            if (state.Tab == ProbeTab.Hit)
                Button(Width - 126, Height - 34, 110, 27, "← 返回", () => { _detailPage = 0; _engine.ReturnToReview(); }, false);
        }

        private void DrawOverview(ProbeState state, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, Action> Hit, Action<float, float, float, float, string, Action, bool> Button)
        {
            Button(Width - 140, 38, 124, 28, "刷新构筑", () => _engine.RefreshOverview(), true);
            Button(Width - 260, 38, 110, 28, "查看复盘", () => { _openGroup = null; _groupPage = 0; _engine.LoadReview(); }, false);
            if (state.Cards.Count == 0) { Txt(24, 100, Width - 48, 40, "引擎未返回构筑概览。", _body); return; }
            var rows = new List<OverviewRow>();
            foreach (var c in state.Cards)
            {
                // 栏头同时是点击区；默认只看摘要，点一下展开，再点收起，四个栏目各自记忆状态。
                string key = string.IsNullOrEmpty(c.Id) ? (c.Label ?? "") : c.Id;
                bool expanded = _expandedCards.Contains(key);
                rows.Add(new OverviewRow { Text = (expanded ? "－ " : "＋ ") + (c.Label ?? "") + "  ·  " + (c.Value ?? ""), RowHeight = 32, Header = true, Key = key });
                if (!expanded) continue;
                if (!string.IsNullOrEmpty(c.Detail))
                    rows.Add(new OverviewRow { Text = c.Detail, RowHeight = 23 });
                foreach (var line in c.Lines)
                    if (line != null && !string.IsNullOrEmpty(line.Text))
                    {
                        // 兼容仍在运行的旧引擎/新引擎：核心行由引擎用固定文字前缀标记，探针只负责着重显示。
                        bool core = line.Tone == "core" || line.Text.StartsWith("核心 · ");
                        rows.Add(new OverviewRow { Text = "  " + line.Text, RowHeight = core ? 25 : 23, Core = core });
                    }
            }
            if (!string.IsNullOrEmpty(state.OverviewMissing))
                rows.Add(new OverviewRow { Text = state.OverviewMissing, RowHeight = 23 });
            foreach (var notice in state.Notices)
                if (!string.IsNullOrEmpty(notice))
                    rows.Add(new OverviewRow { Text = "提示：" + notice, RowHeight = 23 });
            if (rows.Count == 0) { Txt(24, 100, Width - 48, 40, "引擎未返回构筑明细。", _body); return; }
            // 长清单（核心天赋、已培养记录、提示）在窄窗口里换行后仍占实际高度，分页不能裁掉后半行。
            foreach (var row in rows)
                if (!row.Header)
                    row.RowHeight = Mathf.Max(row.RowHeight, Mathf.Ceil((row.Core ? _core : _wrap).CalcHeight(new GUIContent(row.Text), Width - 48)));

            const float available = 479;
            var pages = new List<List<OverviewRow>>();
            var page = new List<OverviewRow>();
            float used = 0;
            foreach (var row in rows)
            {
                if (page.Count > 0 && used + row.RowHeight > available)
                {
                    pages.Add(page);
                    page = new List<OverviewRow>();
                    used = 0;
                }
                page.Add(row);
                used += row.RowHeight + 3;
            }
            if (page.Count > 0) pages.Add(page);
            if (_overviewPage >= pages.Count) _overviewPage = pages.Count - 1;
            if (_overviewPage < 0) _overviewPage = 0;
            float y = 77;
            foreach (var row in pages[_overviewPage])
            {
                Fill(16, y, Width - 32, row.RowHeight, row.Header ? _buttonOn : _row);
                if (row.Core) Fill(16, y, 4, row.RowHeight, _gold);
                Txt(28, y, Width - 48, row.RowHeight, row.Text, row.Header ? _head : (row.Core ? _core : _wrap));
                y += row.RowHeight + 3;
            }
            if (pages.Count > 1)
            {
                Txt(24, Height - 62, 170, 24, "第 " + (_overviewPage + 1) + " / " + pages.Count + " 页", _small);
                if (_overviewPage > 0) Button(194, Height - 66, 80, 26, "上一页", () => _overviewPage = Math.Max(0, _overviewPage - 1), false);
                if (_overviewPage + 1 < pages.Count) Button(284, Height - 66, 80, 26, "下一页", () => _overviewPage = Math.Min(pages.Count - 1, _overviewPage + 1), false);
            }
            // 点击表头切换；命中区要在分页后按实际位置登记，避免收起后仍点到旧行。
            float hy = 77;
            foreach (var row in pages[_overviewPage])
            {
                if (row.Header)
                {
                    string key = row.Key;
                    Hit(16, hy, Width - 32, row.RowHeight, () => { if (!_expandedCards.Remove(key)) _expandedCards.Add(key); _overviewPage = 0; });
                }
                hy += row.RowHeight + 3;
            }
        }

        private void DrawReview(ProbeState state, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, Action> Hit, Action<float, float, float, float, string, Action, bool> Button)
        {
            if (state.Groups.Count == 0) { Txt(24, 100, Width - 48, 40, "这次归档没有可显示的实际伤害。", _body); return; }
            if (_openGroup == null)
            {
                Txt(22, 68, Width - 300, 24, "按技能查看全部实际伤害数值；点技能进入。", _small);
                var total = state.Archives != null ? state.Archives.Count : 0;
                var idx = state.ArchiveIndex;
                if (total > 1 && idx >= 0)
                {
                    Txt(22, 68, Width - 290, 24, "采数 " + (idx + 1) + " / " + total + " · " + state.ArchiveId, _small);
                    if (idx > 0) Button(Width - 258, 63, 118, 26, "‹ 上一份", () => { _openGroup = null; _groupPage = 0; _eventPage = 0; _engine.LoadReviewAt(idx - 1); }, false);
                    if (idx + 1 < total) Button(Width - 132, 63, 116, 26, "下一份 ›", () => { _openGroup = null; _groupPage = 0; _eventPage = 0; _engine.LoadReviewAt(idx + 1); }, false);
                }
                int start = _groupPage * GroupsPerPage, end = Math.Min(state.Groups.Count, start + GroupsPerPage);
                for (int i = start; i < end; i++)
                {
                    var g = state.Groups[i]; float y = 98 + (i - start) * 47;
                    Fill(16, y, Width - 32, 41, _row);
                    Txt(30, y, 280, 41, g.Label, _body);
                    Txt(320, y, Width - 360, 41, g.Summary, _small);
                    Txt(Width - 34, y, 24, 41, "›", _value);
                    Hit(16, y, Width - 32, 41, () => { _openGroup = g.Key; _eventPage = 0; });
                }
                if (state.Groups.Count > GroupsPerPage)
                {
                    Txt(24, Height - 62, 150, 24, "第 " + (_groupPage + 1) + " 页", _small);
                    if (_groupPage > 0) Button(170, Height - 66, 80, 26, "上一页", () => _groupPage--, false);
                    if (end < state.Groups.Count) Button(260, Height - 66, 80, 26, "下一页", () => _groupPage++, false);
                }
                return;
            }
            ProbeGroup open = state.Groups.Find(g => g.Key == _openGroup);
            if (open == null) { _openGroup = null; return; }
            Button(18, 62, 106, 26, "← 技能列表", () => { _openGroup = null; _eventPage = 0; }, false);
            Txt(138, 62, Width - 156, 27, open.Label + " · " + open.Summary, _head);
            int st = _eventPage * EventsPerPage, en = Math.Min(open.Values.Count, st + EventsPerPage);
            for (int i = st; i < en; i++)
            {
                var v = open.Values[i]; float y = 94 + (i - st) * 40;
                Fill(16, y, Width - 32, 35, _row);
                Txt(30, y, 330, 35, v.Text, _value);
                Txt(350, y, 295, 35, "#" + v.Ref + "  ·  " + v.KindText + "  ·  " + v.CritText, _small);
                Txt(Width - 60, y, 34, 35, "›", _value);
                Hit(16, y, Width - 32, 35, () => { _detailPage = 0; _explainOpen = false; _engine.OpenHit(v.Ref, v.ObservationHitId); });
            }
            if (open.Values.Count > EventsPerPage)
            {
                Txt(24, Height - 60, 150, 24, "第 " + (_eventPage + 1) + " / " + ((open.Values.Count + EventsPerPage - 1) / EventsPerPage) + " 页", _small);
                if (_eventPage > 0) Button(170, Height - 64, 80, 25, "上一页", () => _eventPage--, false);
                if (en < open.Values.Count) Button(260, Height - 64, 80, 25, "下一页", () => _eventPage++, false);
            }
        }

        private void DrawHit(ProbeState state, Func<float, float, float, float, Rect> R, Action<float, float, float, float, string, GUIStyle> Txt,
            Action<float, float, float, float, GUIStyle> Fill, Action<float, float, float, float, Action> Hit, Action<float, float, float, float, string, Action, bool> Button)
        {
            var h = state.Hit;
            if (h == null) { Txt(24, 100, Width - 48, 40, "引擎未返回这一发的明细。", _body); return; }
            Button(18, 38, 124, 27, "← 返回技能", () => { _detailPage = 0; _engine.ReturnToReview(); }, false);
            Txt(156, 38, Width - 172, 27, h.Title, _head);
            var rows = BuildDetailRows(h);
            const float top = 72f;
            float avail = Height - 46f - top;
            var heights = new float[rows.Count];
            for (int i = 0; i < rows.Count; i++) heights[i] = DetailRowHeight(rows[i]);
            var pages = new List<List<int>>();
            var page = new List<int>();
            float used = 0f;
            for (int i = 0; i < rows.Count; i++)
            {
                float rh = heights[i];
                if (page.Count > 0 && used + rh > avail) { pages.Add(page); page = new List<int>(); used = 0f; }
                page.Add(i);
                used += rh + 2f;
            }
            if (page.Count > 0) pages.Add(page);
            if (pages.Count == 0) pages.Add(new List<int>());
            if (_detailPage >= pages.Count) _detailPage = pages.Count - 1;
            if (_detailPage < 0) _detailPage = 0;
            float y = top;
            foreach (int i in pages[_detailPage])
            {
                DrawDetailRow(rows[i], y, heights[i], Fill, Txt, Hit);
                y += heights[i] + 2f;
            }
            if (pages.Count > 1)
            {
                Txt(24, Height - 62, 300, 24, "明细第 " + (_detailPage + 1) + " / " + pages.Count + " 页", _small);
                if (_detailPage > 0) Button(340, Height - 66, 80, 26, "上一页", () => _detailPage--, false);
                if (_detailPage + 1 < pages.Count) Button(430, Height - 66, 80, 26, "下一页", () => _detailPage++, false);
            }
        }

        /// <summary>详情页的行清单：全部文字与数值来自引擎返回，插件只决定行的顺序与分页。</summary>
        private List<DetailRow> BuildDetailRows(ProbeHit h)
        {
            var rows = new List<DetailRow>();
            foreach (var f in h.Facts)
                if (!string.IsNullOrEmpty(f.Label) || !string.IsNullOrEmpty(f.Value))
                    rows.Add(new DetailRow { Kind = "pair", C1 = f.Label, C2 = f.Value });
            if (h.Trigger != null && h.Trigger.Present)
                foreach (var f in h.Trigger.Facts)
                    rows.Add(new DetailRow { Kind = "pair", C1 = f.Label, C2 = f.Value });

            rows.Add(new DetailRow { Kind = "head", C1 = "乘区拆解" });
            var b = h.Breakdown;
            if (b != null && b.Available)
            {
                rows.Add(new DetailRow { Kind = "thead", C1 = "乘区", C2 = "倍率", C3 = "累计伤害", C4 = "计算来源" });
                rows.Add(new DetailRow { Kind = "trow", C1 = b.BaseLabel, C2 = "—", C3 = b.BaseValue, C4 = b.BaseSource });
                foreach (var st in b.Steps)
                    rows.Add(new DetailRow { Kind = "trow", C1 = st.Name, C2 = st.Mult, C3 = st.After, C4 = st.Source, Inherited = st.Inherited });
                rows.Add(new DetailRow { Kind = "trow", C1 = "最终（截断取整）", C2 = "—", C3 = b.FinalValue, C4 = b.Rule });
            }
            else
            {
                var why = b != null && !string.IsNullOrEmpty(b.Reason) ? b.Reason : "引擎未提供这一发的乘区拆解。";
                if ((b == null || !b.Available) && h.Reference != null && !h.Reference.Available)
                {
                    var lines = SplitReason(h.Reference.Reason);
                    if (lines.Length > 0) why = lines[0];
                }
                rows.Add(new DetailRow { Kind = "pair", C1 = "拆解", C2 = why });
            }

            bool hasObs = !string.IsNullOrEmpty(h.Observation.Status);
            if (hasObs)
            {
                rows.Add(new DetailRow { Kind = "head", C1 = "引擎判定" });
                rows.Add(new DetailRow { Kind = "pair", C1 = "判定", C2 = h.Observation.Label });
                if (!string.IsNullOrEmpty(h.Observation.Headline)) rows.Add(new DetailRow { Kind = "pair", C1 = "说明", C2 = h.Observation.Headline });
                if (!string.IsNullOrEmpty(h.Observation.Summary)) rows.Add(new DetailRow { Kind = "pair", C1 = "实测与预测", C2 = h.Observation.Summary });
                int n = 0;
                foreach (var line in h.Observation.Detail) if (!string.IsNullOrEmpty(line)) n++;
                if (n > 0)
                {
                    // 引擎解释逐条收纳在一个可展开栏目里，默认收起，避免挤占乘区拆解表。
                    rows.Add(new DetailRow { Kind = "fold", C1 = (_explainOpen ? "－ " : "＋ ") + "引擎解释（" + n + " 条）" });
                    if (_explainOpen)
                        foreach (var line in h.Observation.Detail)
                            if (!string.IsNullOrEmpty(line)) rows.Add(new DetailRow { Kind = "text", C1 = line });
                }
            }
            else if (!string.IsNullOrEmpty(h.Comparison.Label))
            {
                rows.Add(new DetailRow { Kind = "head", C1 = "对拍结果" });
                rows.Add(new DetailRow { Kind = "pair", C1 = "结果", C2 = h.Comparison.Label });
                if (!string.IsNullOrEmpty(h.Comparison.Summary)) rows.Add(new DetailRow { Kind = "pair", C1 = "数值对照", C2 = h.Comparison.Summary });
                if (!string.IsNullOrEmpty(h.Comparison.Detail)) rows.Add(new DetailRow { Kind = "pair", C1 = "怎么读", C2 = h.Comparison.Detail });
            }
            if (!hasObs)
            {
                rows.Add(new DetailRow { Kind = "head", C1 = "引擎单发参照" });
                if (h.Reference.Available)
                {
                    rows.Add(new DetailRow { Kind = "pair", C1 = "引擎计算值", C2 = h.Reference.Value });
                    foreach (var reason in SplitReason(h.Reference.Reason)) rows.Add(new DetailRow { Kind = "text", C1 = reason });
                }
                else if (!string.IsNullOrEmpty(h.Reference.Reason))
                    foreach (var reason in SplitReason(h.Reference.Reason)) rows.Add(new DetailRow { Kind = "pair", C1 = "原因", C2 = reason });
            }

            rows.Add(new DetailRow { Kind = "head", C1 = "影响当次伤害的 buff" });
            if (h.Buffs.Count == 0) rows.Add(new DetailRow { Kind = "pair", C1 = "buff", C2 = "本次快照没有记录到状态" });
            else foreach (var bf in h.Buffs)
            {
                var meta = new List<string>();
                if (!string.IsNullOrEmpty(bf.Owner)) meta.Add(bf.Owner);
                if (!string.IsNullOrEmpty(bf.StacksText)) meta.Add(bf.StacksText);
                if (!string.IsNullOrEmpty(bf.RemainingText)) meta.Add(bf.RemainingText);
                var metaText = string.Join(" · ", meta);
                var value = string.IsNullOrEmpty(bf.Effect) ? metaText : (metaText.Length > 0 ? metaText + "：" + bf.Effect : bf.Effect);
                rows.Add(new DetailRow { Kind = "pair", C1 = bf.Name, C2 = value });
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
                case "text": return Mathf.Max(20f, _small.CalcHeight(new GUIContent(row.C1 ?? ""), Width - 56f) + 4f);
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
                    Hit(16, y, w, hgt, () => { _explainOpen = !_explainOpen; _detailPage = 0; });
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
                    Txt(28, y, Width - 56, hgt, row.C1, _small);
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
