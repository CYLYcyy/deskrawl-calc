# 第三方说明

本项目的 `Core/FrameHost.cs` 中借用游戏自带 `GUIControls` 实例取得 `Update`/`OnGUI` 回调的方式，`Core/Il2CppHooks.cs` 的部分钩子/槽扫描思路，以及 `Core/ClickThrough.cs` 中适配透明窗口与鼠标射线器以控制点击穿透的思路，参考或改编自 **DeskrawlQoL**。DeskrawlQoL 采用 MIT License，原版权声明如下：

```text
MIT License

Copyright (c) 2026 MessyComposer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

`Services/MemoryReader.cs` 与 `truth/memory-map.json` 来自同一作者的本地 Deskrawl 数值读取实现，随本仓库一起维护，仅做只读采集。BepInEx、Il2CppInterop 及其依赖归各自作者所有，本项目只引用游戏已安装的运行时程序集，不重新分发它们。
