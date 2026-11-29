# Spec 1.2 图谱协同感知规则（精准按需触发）

- **精准触发边界（普通非 Spec 仓库零打扰）**：仅在满足以下任一条件时加载 `spec` 技能并读取其内置的 `references/tech-stack-guide.md` 与 `references/ui-stack-guide.md`（亦可运行 `spec skill ref`）；对于**不存在 `.spec/` 目录、用户未输入 `/spec`、且未要求做项目技术栈/UI 选型或界面重构**的常规代码维护、缺陷修复、单测补充与日常问答，保持常规工作流，**不加载本规则且绝不擅自执行 `spec init`**：
  1. 目标项目目录（或其上级目录）已存在 `.spec/state.db` 或 `.spec/snapshot.json`；
  2. 用户主动输入 `/spec` 命令或要求打开/查看 Spec 工作台；
  3. 用户明确要求从零立项做架构/技术栈选型、UI 底座方案选型或既有界面重构设计。
- **技术栈与 UI 视觉连续性分流**：
  - **常规后端 / 工程栈（`tech-stack-guide.md`）**：Tier-1 稳定默认栈按目标平台与规模自主匹配，一句话说明依据直接定案；涉及 Tier-2 可选加速件（`tsrs`、`Wails v3`、`RustFS`、`Ego Lite`）须先预检当前环境可用，缺失即自动回退 Tier-1；
  - **正式 UI 底座与 Mobbin/Figma 令牌贯通（`ui-stack-guide.md`）**：涉及正式界面选型且存在多套底座或布局变体取舍时，按「场景 → 推荐组合 → 一句话理由」通过 `ask_question` 请用户一轮拍板后再编码（未启用 `/spec` 的普通项目拍板后直接写代码，不擅自建 `.spec/`）；遵循本地 `.spec/tokens.css` 离线令牌贯通与反 AI 塑料感禁令。
- **Spec 图谱项目闭环与原生文档协同**：在已启用 `.spec/` 或使用 `/spec` 的项目中，优先通过 `spec apply -f -` 单轮原子维护产品图谱（`Charter` 总纲、`Modules` 能力模块树与 `Screens` 正交界面、`Features` 详细结构化 Markdown 规格文档、按需闭合 `Flows` 与 `Questions` 方案确认记录，引擎自动派生 `1 -> 1.1` 层级序号并反向生成 `.spec/PRD.md`，可在工作台「需求文档」点击「原生文档视图」用 AGY 原生阅读器打开并划选引用）；涉及 UI 按 `Mobbin+Figma → Mobbin+HTML → 直出 HTML` 级联先落盘 `.spec/prototypes/**` 参考图并与用户对齐后再写业务源码，结清后运行 `spec ui-check` 与 `spec verify` 验证全绿并执行 `spec commit` 存档；严禁手改 `.spec/state.db`、`snapshot.json` 或 `.spec/PRD.md`。
- **右侧工作台展示**：当需要向用户展示 Spec 五视图工作台（推进看板 / 需求文档 / 依赖拓扑 / 界面与流转 / 迭代记录）时，在回复中单独一行输出原生右侧面板胶囊 `[Spec 工作台](sidecar://spec/spec_board/)`，无需在终端前台阻塞运行 `spec ui`。
