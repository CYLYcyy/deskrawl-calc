using System;
using System.Linq;
using DeskrawlProbe.Core;

namespace DeskrawlProbe.SelfTest
{
    internal static class Program
    {
        private static int _checks;
        private static int _failures;

        private static void Check(bool condition, string name)
        {
            _checks++;
            if (condition)
            {
                Console.WriteLine("PASS " + name);
                return;
            }
            _failures++;
            Console.Error.WriteLine("FAIL " + name);
        }

        private static void Equal(string actual, string expected, string name)
        {
            _checks++;
            if (actual == expected)
            {
                Console.WriteLine("PASS " + name);
                return;
            }
            _failures++;
            Console.Error.WriteLine("FAIL " + name + "\n  expected: " + expected + "\n  actual:   " + actual);
        }

        private static void Near(float actual, float expected, string name, float epsilon = 0.001f)
        {
            _checks++;
            if (Math.Abs(actual - expected) <= epsilon)
            {
                Console.WriteLine("PASS " + name);
                return;
            }
            _failures++;
            Console.Error.WriteLine("FAIL " + name + "\n  expected: " + expected + "\n  actual:   " + actual);
        }

        private static CharacterReadout Hero(long? health = 1234, long? mana = 321)
        {
            return new CharacterReadout { Hero = "MageHero", Level = 70, Health = health, Mana = mana };
        }

        private static int Main()
        {
            Check(PanelMonitor.Current.State == PanelReadState.Waiting && !PanelMonitor.Current.HasSuccessfulRead,
                "monitor starts in waiting state");
            Check(PanelReadout.Waiting.AfterFailure(100).State == PanelReadState.Failed &&
                  PanelReadout.Waiting.AfterFailure(100).Character == null,
                "failure before any success has no stale character");

            var waiting = PanelView.Format(CapturePhase.Off, "F8", PanelReadout.Waiting, 0);
            Equal(waiting,
                "[F8] 采集：关闭   |   角色：尚未读到   |   上次读数：尚未读取",
                "waiting line contains exactly three compact sections");
            Equal(PanelView.FormatToggle(CapturePhase.Recording, "F5"), "[F5] 采集：开启", "recording toggle");
            Equal(PanelView.FormatToggle(CapturePhase.Off, "F5"), "[F5] 采集：关闭", "off toggle");
            Equal(PanelView.FormatToggle(CapturePhase.Warming, "F5"), "[F5] 采集：预热中", "warming toggle");
            Equal(PanelView.FormatToggle(CapturePhase.Unavailable, "F8"), "[F8] 采集：不可用", "unavailable toggle");
            Equal(PanelView.FormatToggle(CapturePhase.Off, " "), "[F8] 采集：关闭", "blank key falls back to F8");

            var hero = Hero();
            Check(hero.IsComplete, "complete readout predicate");
            var success = PanelReadout.Waiting.AfterSuccess(hero, 1000);
            Check(success.State == PanelReadState.Ok && success.HasSuccessfulRead &&
                  ReferenceEquals(success.Character, hero) && success.ObservedAtMilliseconds == 1000 &&
                  success.LastSuccessAtMilliseconds == 1000,
                "success records character and timestamps");
            Equal(PanelView.FormatCharacter(hero),
                "角色：MageHero Lv.70 · 生命 1,234 · 法力 321",
                "compact character sections and thousand separators");
            Equal(PanelView.Format(CapturePhase.Off, "F8", success, 1400),
                "[F8] 采集：关闭   |   角色：MageHero Lv.70 · 生命 1,234 · 法力 321   |   上次读数：正常 · 0.4 秒前",
                "fresh full readout formats as three sections");
            Equal(PanelView.Format(CapturePhase.Recording, "F8", success, 1400),
                "[F8] 采集：开启   |   角色：MageHero Lv.70 · 生命 1,234 · 法力 321   |   上次读数：正常 · 0.4 秒前",
                "recording state does not add counters or debug details");
            Check(PanelView.Format(CapturePhase.Recording, "F8", success, 1400).Split('|').Length == 3,
                "line has exactly two separators");
            Check(!PanelView.Format(CapturePhase.Recording, "F8", success, 1400)
                      .Contains("dmg", StringComparison.OrdinalIgnoreCase),
                "recording line has no damage counter");
            Equal(PanelView.FormatReading(success, 1000), "上次读数：正常 · 0.0 秒前", "just-read age");
            Equal(PanelView.FormatReading(success, 6000), "上次读数：已过期 · 5.0 秒前", "stale sub-ten-second age precision");
            Check(!success.IsStale(4000), "exactly three seconds is not stale");
            Check(success.IsStale(4001), "more than three seconds is stale");
            Equal(PanelView.FormatReading(success, 4001), "上次读数：已过期 · 3.0 秒前", "stale readout label");
            Equal(PanelView.FormatReading(success, 11000), "上次读数：已过期 · 10 秒前", "ten-second age precision");
            Equal(PanelView.FormatReading(success, 66000), "上次读数：已过期 · 1 分钟前", "minute age precision");
            Check(!success.IsStale(500), "clock moving backwards clamps age instead of marking stale");
            Equal(PanelView.FormatReading(success, 500), "上次读数：正常 · 0.0 秒前", "negative age clamps to zero");

            var partialHero = new CharacterReadout { Hero = "TestHero", Level = 7, Health = null, Mana = 0 };
            Check(!partialHero.IsComplete, "partial readout predicate");
            var partial = PanelReadout.Waiting.AfterSuccess(partialHero, 2000);
            Check(partial.State == PanelReadState.Partial && partial.HasSuccessfulRead, "partial success state");
            Equal(PanelView.FormatCharacter(partialHero),
                "角色：TestHero Lv.7 · 生命 — · 法力 0",
                "missing health is dash while zero mana is a real value");
            Equal(PanelView.FormatReading(partial, 3500), "上次读数：部分缺失 · 1.5 秒前", "partial missing field label");
            Equal(PanelView.FormatReading(partial, 5001), "上次读数：已过期 · 3.0 秒前", "partial readout can grow stale");

            var weird = new CharacterReadout
            {
                Hero = "  Hero\r\n\tTwo   ",
                Level = 0,
                Health = -5,
                Mana = null
            };
            Equal(PanelView.FormatCharacter(weird),
                "角色：Hero Two Lv.— · 生命 — · 法力 —",
                "control characters collapse and invalid values become dashes");
            var longHero = new CharacterReadout { Hero = new string('A', 40), Level = 1, Health = 1, Mana = 1 };
            Equal(PanelView.FormatCharacter(longHero),
                "角色：" + new string('A', 23) + "… Lv.1 · 生命 1 · 法力 1",
                "hero display name is bounded");
            var blankHero = new CharacterReadout { Hero = " \t ", Level = 70, Health = 10, Mana = 20 };
            Check(!blankHero.IsComplete, "blank hero is incomplete");
            Equal(PanelView.FormatCharacter(blankHero), "角色：— Lv.70 · 生命 10 · 法力 20", "blank hero is a dash");

            var failedOnly = PanelReadout.Waiting.AfterFailure(500);
            Equal(PanelView.Format(CapturePhase.Off, "F8", failedOnly, 800),
                "[F8] 采集：关闭   |   角色：尚未读到   |   上次读数：未读到 · 0.3 秒前",
                "failed first read hides internals");
            var failedAfterSuccess = success.AfterFailure(1400);
            Check(failedAfterSuccess.State == PanelReadState.Failed &&
                  ReferenceEquals(failedAfterSuccess.Character, hero) &&
                  failedAfterSuccess.LastSuccessAtMilliseconds == 1000 &&
                  failedAfterSuccess.ObservedAtMilliseconds == 1400 &&
                  failedAfterSuccess.HasSuccessfulRead,
                "failure keeps last good character and last success time");
            Equal(PanelView.Format(CapturePhase.Off, "F8", failedAfterSuccess, 1400),
                "[F8] 采集：关闭   |   角色：MageHero Lv.70 · 生命 1,234 · 法力 321   |   上次读数：未读到 · 0.0 秒前",
                "failure shows last character with failure age");
            Equal(PanelView.FormatReading(failedAfterSuccess, 5000),
                "上次读数：未读到 · 3.6 秒前",
                "failure age follows the latest attempt");
            Check(!failedAfterSuccess.IsStale(9000), "failure is not relabelled as stale");
            var recovered = failedAfterSuccess.AfterSuccess(partialHero, 2000);
            Check(recovered.State == PanelReadState.Partial && ReferenceEquals(recovered.Character, partialHero) &&
                  recovered.LastSuccessAtMilliseconds == 2000, "later success replaces stale character");
            Equal(PanelView.FormatReading(recovered, 2000), "上次读数：部分缺失 · 0.0 秒前",
                "recovery clears failed label");

            Check(PanelView.Tone(CapturePhase.Unavailable, success, 1000) == PanelTone.Error, "unavailable tone");
            Check(PanelView.Tone(CapturePhase.Recording, failedOnly, 1000) == PanelTone.Recording, "recording tone");
            Check(PanelView.Tone(CapturePhase.Warming, success, 1000) == PanelTone.Warning, "warming tone");
            Check(PanelView.Tone(CapturePhase.Off, success, 1000) == PanelTone.Normal, "fresh normal tone");
            Check(PanelView.Tone(CapturePhase.Off, success, 4001) == PanelTone.Warning, "stale warning tone");
            Check(PanelView.Tone(CapturePhase.Off, failedOnly, 500) == PanelTone.Warning, "failed warning tone");
            Check(PanelView.Tone(CapturePhase.Off, PanelReadout.Waiting, 0) == PanelTone.Normal, "waiting neutral tone");

            var zeroTime = PanelReadout.Waiting.AfterSuccess(hero, 0);
            var zeroFailure = zeroTime.AfterFailure(100);
            Check(zeroTime.HasSuccessfulRead && zeroFailure.Character == hero,
                "success at monotonic time zero still counts as prior success");

            var published = PanelMonitor.PublishSuccess(hero, 1000);
            Check(ReferenceEquals(PanelMonitor.Current, published) && PanelMonitor.Current.State == PanelReadState.Ok,
                "monitor publishes successful read");
            var failedPublished = PanelMonitor.PublishFailure(1400);
            Check(ReferenceEquals(PanelMonitor.Current, failedPublished) && PanelMonitor.Current.State == PanelReadState.Failed &&
                  ReferenceEquals(PanelMonitor.Current.Character, hero), "monitor publishes failure retaining character");
            var second = new CharacterReadout { Hero = "TestHero", Level = 7, Health = 20, Mana = 30 };
            var republished = PanelMonitor.PublishSuccess(second, 2000);
            Check(ReferenceEquals(PanelMonitor.Current, republished) && PanelMonitor.Current.State == PanelReadState.Ok &&
                  ReferenceEquals(PanelMonitor.Current.Character, second), "monitor publishes recovered read");

            // 0.3.0 卡片分区使用的格式化与状态色。
            Equal(PanelView.NormalizeKey("  F5  "), "F5", "hotkey label is trimmed for card badge");
            Equal(PanelView.NormalizeKey(" \t"), "F8", "blank hotkey label falls back to F8");
            Equal(PanelView.FormatPhase(CapturePhase.Off), "采集：关闭", "card off phase label");
            Equal(PanelView.FormatPhase(CapturePhase.Warming), "采集：预热中", "card warming phase label");
            Equal(PanelView.FormatHeroName(hero), "MageHero", "card hero name without prefix");
            Equal(PanelView.FormatHeroName(null), "尚未读到角色", "card waiting hero hint");
            Equal(PanelView.FormatHeroName(blankHero), "—", "card blank hero is a dash");
            Equal(PanelView.FormatLevel(hero), "70", "card level without prefix");
            Equal(PanelView.FormatLevel(weird), "—", "card invalid level is a dash");
            Equal(PanelView.FormatLevel(null), "—", "card missing character level is a dash");
            Equal(PanelView.FormatHealth(hero), "1,234", "card health uses thousands separators");
            Equal(PanelView.FormatMana(hero), "321", "card mana value");
            Equal(PanelView.FormatHealth(null), "—", "card missing character health is a dash");
            Equal(PanelView.FormatMana(partialHero), "0", "card zero mana stays a real value");
            Check(PanelView.ReadingTone(success, 1000) == PanelTone.Normal, "fresh card reading is normal");
            Check(PanelView.ReadingTone(success, 4001) == PanelTone.Warning, "stale card reading is warning");
            Check(PanelView.ReadingTone(partial, 2500) == PanelTone.Warning, "partial card reading is warning");
            Check(PanelView.ReadingTone(failedOnly, 600) == PanelTone.Error, "failed card reading is error");
            Check(PanelView.ReadingTone(PanelReadout.Waiting, 0) == PanelTone.Normal, "waiting card reading is neutral");

            // 0.3.0 可拖动卡片的位置、缩放和夹取只依赖纯数学，可在无游戏环境验证。
            Near(PanelPlacement.ScaleForHeight(0f), 1f, "placement scale zero height is minimum");
            Near(PanelPlacement.ScaleForHeight(-10f), 1f, "placement scale negative height is minimum");
            Near(PanelPlacement.ScaleForHeight(float.NaN), 1f, "placement scale NaN height is minimum");
            Near(PanelPlacement.ScaleForHeight(720f), 1f, "placement scale 720 is minimum");
            Near(PanelPlacement.ScaleForHeight(1440f), 4f / 3f, "placement scale grows with height");
            Near(PanelPlacement.ScaleForHeight(2160f), 2f, "placement scale 2160 is double");
            Near(PanelPlacement.ScaleForHeight(4320f), 2.5f, "placement scale is capped at 2.5");

            var defaultPoint = PanelPlacement.Resolve(-1f, -1f, 1920f, 1080f, 1f);
            Near(defaultPoint.X, 16f, "default card sits 16px from left");
            Near(defaultPoint.Y, 1080f - 16f - PanelPlacement.BaseHeight, "default card sits 16px above bottom");
            var explicitDefault = PanelPlacement.Resolve(PanelPlacement.DefaultNormalizedX, PanelPlacement.DefaultNormalizedY,
                1920f, 1080f, 1f);
            Near(explicitDefault.X, defaultPoint.X, "explicit default X resolves to bottom-left");
            Near(explicitDefault.Y, defaultPoint.Y, "explicit default Y resolves to bottom-left");
            var centerPoint = PanelPlacement.Resolve(0.5f, 0.5f, 1920f, 1080f, 1f);
            Near(centerPoint.X, (1920f - PanelPlacement.BaseWidth) / 2f, "center normalized X maps to centered card");
            Near(centerPoint.Y, (1080f - PanelPlacement.BaseHeight) / 2f, "center normalized Y maps to centered card");
            var topRightPoint = PanelPlacement.Resolve(1f, 0f, 1920f, 1080f, 1f);
            Near(topRightPoint.X, 1920f - 16f - PanelPlacement.BaseWidth, "right normalized X stops 16px before right edge");
            Near(topRightPoint.Y, 16f, "top normalized Y sits 16px below top edge");
            var badXPoint = PanelPlacement.Resolve(float.NaN, 0.5f, 1920f, 1080f, 1f);
            Near(badXPoint.X, defaultPoint.X, "invalid X falls back to default X");
            Near(badXPoint.Y, defaultPoint.Y, "invalid X also falls back to default Y");
            var outOfRangePoint = PanelPlacement.Resolve(1.5f, 0.5f, 1920f, 1080f, 1f);
            Near(outOfRangePoint.X, defaultPoint.X, "above-one X falls back to default X");

            PanelPlacement.Normalize(centerPoint.X, centerPoint.Y, 1920f, 1080f, 1f, out var roundTripX, out var roundTripY);
            Near(roundTripX, 0.5f, "pixel to normalized X round trip");
            Near(roundTripY, 0.5f, "pixel to normalized Y round trip");
            PanelPlacement.Normalize(-500f, 5000f, 1920f, 1080f, 1f, out var clampedX, out var clampedY);
            Near(clampedX, 0f, "drag beyond left clamps normalized X to zero");
            Near(clampedY, 1f, "drag beyond bottom clamps normalized Y to one");
            PanelPlacement.Normalize(5000f, -500f, 1920f, 1080f, 1f, out var clampedRightX, out var clampedTopY);
            Near(clampedRightX, 1f, "drag beyond right clamps normalized X to one");
            Near(clampedTopY, 0f, "drag beyond top clamps normalized Y to zero");

            var hdScale = PanelPlacement.ScaleForHeight(1440f);
            var hdTopRight = PanelPlacement.Resolve(1f, 0f, 2560f, 1440f, hdScale);
            var hdMargin = PanelPlacement.ScreenMargin * hdScale;
            Near(2560f - (hdTopRight.X + PanelPlacement.BaseWidth * hdScale), hdMargin,
                "HD right margin scales with card");
            Near(hdTopRight.Y, hdMargin, "HD top margin scales with card");
            var hdBottomLeft = PanelPlacement.Resolve(0f, 1f, 2560f, 1440f, hdScale);
            Near(1440f - (hdBottomLeft.Y + PanelPlacement.BaseHeight * hdScale), hdMargin,
                "HD bottom margin scales with card");

            PanelPlacement.Normalize(100f, 100f, 400f, 200f, 1f, out var noTravelX, out var noTravelY);
            Near(noTravelX, 0f, "screen without horizontal travel clamps normalized X");
            Near(noTravelY, 0f, "screen without vertical travel clamps normalized Y");

            // 主面板与入口按钮各自定位；入口的边界只能按入口自身尺寸计算。
            var defaultEntry = PanelPlacement.ResolveEntry(-1f, -1f, 1920f, 1080f, 1f);
            Near(defaultEntry.X, 16f, "default entry button sits 16px from left");
            Near(defaultEntry.Y, 16f, "default entry button sits 16px from top");
            var entryCenter = PanelPlacement.ResolveEntry(0.5f, 0.5f, 1920f, 1080f, 1f);
            Near(entryCenter.X, (1920f - PanelPlacement.EntryWidth) / 2f, "center normalized entry X maps to centered button");
            Near(entryCenter.Y, (1080f - PanelPlacement.EntryHeight) / 2f, "center normalized entry Y maps to centered button");
            var entryBottomRight = PanelPlacement.ResolveEntry(1f, 1f, 1920f, 1080f, 1f);
            Near(entryBottomRight.X, 1920f - 16f - PanelPlacement.EntryWidth, "right normalized entry X stops 16px before right edge");
            Near(entryBottomRight.Y, 1080f - 16f - PanelPlacement.EntryHeight, "bottom normalized entry Y stops 16px above bottom edge");
            var badEntry = PanelPlacement.ResolveEntry(float.NaN, 1.5f, 1920f, 1080f, 1f);
            Near(badEntry.X, defaultEntry.X, "invalid entry X falls back to default X");
            Near(badEntry.Y, defaultEntry.Y, "invalid entry Y falls back to default Y");
            PanelPlacement.NormalizeEntry(entryCenter.X, entryCenter.Y, 1920f, 1080f, 1f, out var entryRoundTripX, out var entryRoundTripY);
            Near(entryRoundTripX, 0.5f, "entry pixel to normalized X round trip");
            Near(entryRoundTripY, 0.5f, "entry pixel to normalized Y round trip");
            PanelPlacement.NormalizeEntry(-500f, 5000f, 1920f, 1080f, 1f, out var entryClampedX, out var entryClampedY);
            Near(entryClampedX, 0f, "entry drag beyond left clamps normalized X to zero");
            Near(entryClampedY, 1f, "entry drag beyond bottom clamps normalized Y to one");
            PanelPlacement.NormalizeEntry(50f, 20f, 80f, 40f, 1f, out var entryNoTravelX, out var entryNoTravelY);
            Near(entryNoTravelX, 0f, "entry on screen without horizontal travel clamps normalized X");
            Near(entryNoTravelY, 0f, "entry on screen without vertical travel clamps normalized Y");
            var entryHdScale = PanelPlacement.ScaleForHeight(1440f);
            var entryHdRight = PanelPlacement.ResolveEntry(1f, 0f, 2560f, 1440f, entryHdScale);
            var entryHdMargin = PanelPlacement.ScreenMargin * entryHdScale;
            Near(2560f - (entryHdRight.X + PanelPlacement.EntryWidth * entryHdScale), entryHdMargin,
                "HD right margin scales with entry button");
            Near(entryHdRight.Y, entryHdMargin, "HD top margin scales with entry button");

            // 0.4.1 拖动恢复：鼠标在窗口外松开时不会收到 IMGUI MouseUp，物理左键状态必须能收尾。
            Check(PanelDragPolicy.CanStart(true, true), "drag starts with left button inside panel");
            Check(!PanelDragPolicy.CanStart(false, true), "right or middle button cannot start drag");
            Check(!PanelDragPolicy.CanStart(true, false), "left click outside panel cannot start drag");
            Check(!PanelDragPolicy.ShouldFinish(true, false, true), "drag stays active while left button is held");
            Check(PanelDragPolicy.ShouldFinish(true, true, true), "IMGUI MouseUp finishes drag");
            Check(PanelDragPolicy.ShouldFinish(true, true, false), "MouseUp also finishes when physical state already released");
            Check(PanelDragPolicy.ShouldFinish(true, false, false), "lost MouseUp recovers when physical left button is released");
            Check(!PanelDragPolicy.ShouldFinish(false, false, false), "idle panel is unaffected by released mouse button");
            Check(PanelDragPolicy.IsLeftButtonDown(unchecked((short)0x8000)), "GetAsyncKeyState high bit means button is down");
            Check(!PanelDragPolicy.IsLeftButtonDown(1), "GetAsyncKeyState low bit alone does not mean button is still down");
            Check(!PanelDragPolicy.IsLeftButtonDown(0), "zero mouse button state means released");

            // 构筑概览首次读取：只等待启动瞬态，不把真实配置错误或引擎错误拖进重试。
            var notReady = new GameNotReadyException("GameManager 元数据暂未挂上");
            Check(EngineReadRetry.IsTransient(notReady), "uninitialised game metadata is retryable");
            Check(EngineReadRetry.IsTransient(new InvalidOperationException("指针为空（角色还没加载完？）")),
                "character still loading is retryable");
            Check(EngineReadRetry.IsTransient(new InvalidOperationException("读取结果在 3 次重试后仍不一致")),
                "unstable double read during loading is retryable");
            Check(!EngineReadRetry.IsTransient(new InvalidOperationException("memory-map 缺少锚点 GameManager")),
                "missing static map anchor is not retryable");
            Check(!EngineReadRetry.IsTransient(new InvalidOperationException("引擎请求失败")),
                "engine error is not retryable");
            Check(!EngineReadRetry.IsTransient(new System.IO.FileNotFoundException("bridge missing")),
                "missing bridge file is not retryable");
            Check(EngineReadRetry.ShouldRetry(notReady, 0) &&
                  EngineReadRetry.ShouldRetry(notReady, EngineReadRetry.WindowMilliseconds - 1),
                "startup read retries before the window expires");
            Check(!EngineReadRetry.ShouldRetry(notReady, EngineReadRetry.WindowMilliseconds),
                "startup read stops retrying at the window boundary");
            Check(!EngineReadRetry.ShouldRetry(notReady, -1) &&
                  !EngineReadRetry.ShouldRetry(notReady, EngineReadRetry.WindowMilliseconds + 1),
                "startup retry rejects invalid or expired elapsed times");

            Check(PanelLogicCompilesWithoutGameAssemblies(), "test compiles linked panel logic without game assemblies");

            Console.WriteLine(_failures == 0 ? "ALL PASS (" + _checks + " checks)" : "FAILURES=" + _failures + "/" + _checks);
            return _failures == 0 ? 0 : 1;
        }

        private static bool PanelLogicCompilesWithoutGameAssemblies()
        {
            var assembly = typeof(PanelView).Assembly;
            return assembly.GetName().Name == "PanelSelfTest" &&
                   typeof(CharacterReadout).Assembly == assembly &&
                   assembly.GetReferencedAssemblies().All(a =>
                       !a.Name.StartsWith("UnityEngine", StringComparison.Ordinal) &&
                       !a.Name.StartsWith("Unity.", StringComparison.Ordinal) &&
                       !a.Name.StartsWith("BepInEx", StringComparison.Ordinal) &&
                       !a.Name.StartsWith("Il2Cpp", StringComparison.Ordinal));
        }
    }
}
