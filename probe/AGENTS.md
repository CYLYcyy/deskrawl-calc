# probe/ · 只读探测能力库 · 工作规则

> 本目录是运行时只读探测能力的唯一实现处：把游戏里实际发生的读数、操作数与状态原样记下来。
> 整仓边界见仓库根 `AGENTS.md`；能力说明与接口见 `README.md`。

## 范围

- 只读读取游戏运行时（角色、属性、装备、状态、命中事件、原生操作数）并写入归档与观测。
- 归档协议与观测契约的 schema 由本层定义（`docs/SCHEMA.md`）；`mod/`、`engine/`、`kernel/` 只消费，不重新定义。

## 规则

- 只读：不得写游戏内存、存档、游戏文件；钩子必须原样调用原函数并原样返回；采集代码的任何异常都不得改变游戏行为或返回值。
- 不算公式、不做解释、不碰 UI；读数与操作数原样记录，语义留给消费方。
- 缺失字段写 `null`，确认空列表写 `[]`，局部缺口写 `warnings`；不得以 0、估算值或半份列表填充。
- 偏移、字段映射与构建指纹来自 `ground/` 锚点与 `truth/memory-map.json`；命中构建校验（SHA / 大小）不通过时拒绝读取并报原因。
- 不新增对游戏对象的写操作或自动操作；不调用会改变游戏状态的方法。
- 跨项目共享只通过 `InternalsVisibleTo` 暴露给 `mod/` 与自测；探测逻辑不得下沉到 `mod/` 或复制到消费端。
- 缺字段与协议变更按仓库根 `WORKFLOW.md` §2 E4 / E5 与 §3 传播：先定字段与 schema，再同步消费侧（`engine/` 观测判定、`kernel/` replay）、`mod/` 展示字段与能力边界记录。
- 归档 / 观测 schema 变化属于协议变更：同步更新 `docs/SCHEMA.md`、消费端适配（`engine/` 观测判定、`kernel/` replay）与版本号，并在变更说明里写清兼容边界。
- 改动范围：`Core/`（钩子、读数、状态、归档写入）、`Services/`（只读模型）、`truth/memory-map.json`、`docs/SCHEMA.md`、`docs/research/`、`tests/`、`tools/`。
- 验证：`dotnet build probe/Deskrawl.Probe.csproj -c Release`；自测 `ArchiveSelfTest` / `NativeOperandSelfTest` / `ValueSelfTest` 与消费端 `observation.test.mjs`；离线自测不等于实机验收，实机步骤见 `mod/NOTES.md`。
