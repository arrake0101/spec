# Spec 1.2 工作台 (Antigravity Native Plugin)

将大道至简的 SQLite 产品图谱（`spec` CLI）与 Antigravity 深度融合的原生插件：

- **单轮原子四块图谱（`spec apply -f -`）**：聚焦 **产品总纲（Charter）**、**能力模块树与正交界面（Modules / Screens → Features）**、**按需业务状态闭环（Flows）** 与 **方案决策（Questions）**，自动派生 `1 -> 1.1` 层级序号并从 SQLite 实时反向输出 `.spec/PRD.md`。
- **技术栈分级与 UI 原型先行级联（`skills/spec/references/`）**：内置 `tech-stack-guide.md` 与 `ui-stack-guide.md`；涉及 UI 按 `Mobbin + Figma → Mobbin + HTML → 直出 HTML` 级联，所有 UI 先落盘 `.spec/prototypes/*.html` 参考图对齐后再写业务代码。
- **右侧五视图工作台 (`sidecar://spec/spec_board/`)**：
  1. `推进看板`：卡片简洁呈现层级序号、标题与 1 行摘要，点击弹出详细结构化规格说明，支持状态列 / 模块列 / 泳道 / 分组列表与模块子树一键 Fork。
  2. `需求文档`：从 SQLite 反向生成的无框编辑排版 PRD，支持目录跳转、按需展开以及一键在 AGY **「原生文档视图」** 打开 `.spec/PRD.md` 进行原生选中引用。
  3. `依赖拓扑`：Dagre + ReactFlow 自动分层有向依赖图 + 产品大纲树 + 导图树。
  4. `界面与流转`：Figma 设计稿外链 + 多变体 A/B 原型切换与等比缩放沙箱预览 + `Screen × Feature` 覆盖矩阵 + 业务状态闭环图。
  5. `迭代记录`：无框 Git 提交时间线与关键方案确认归档记录。
- **精准按需触发与物理级门禁**：普通非 Spec 仓库零打扰；`.spec/` 仓库在未结清问题前允许编写 `.spec/tokens.css` 与 `.spec/prototypes/**` 供预览，拦截抢跑改业务源码，异常自动 fail-closed。
