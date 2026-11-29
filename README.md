# spec — 面向 AI Agent 协作的 SQLite 产品图谱与五视图工作台

`spec` 是一套专为 AI 编码代理（Antigravity、Claude Code、Codex、pi 等）与开发者协同设计的**轻量级需求与验收状态机（Specification-Driven Development）**。

它将易腐烂的长篇文本 PRD 收敛为**脱水后的四大 SQLite 图谱板块**（彻底剔除源码物理路径清单与底层 SQL DDL 表结构），自动派生人类易读的 `1 -> 1.1` 层级序号并实时反向生成 `.spec/PRD.md`，配合**五视图可视化工作台**、**离线 HTML 多变体原型沙箱**、**`spec ui-check` 多视口零溢出校验**与**同命令去重验收**，让“需求对齐 → 原型预览 → 编码实现 → 回归归档”形成确定性闭环。

---

## 工作台预览

### 1. 推进看板与点击查看详细规格

看板卡片表面仅保留**「层级序号 + 标题 + 一句话摘要」**，避免大段规则挤占视线；点击任意卡片即可弹出完整三段式结构化规格说明、上下游依赖跳转胶囊与可执行验收命令。

![推进看板](./docs/screenshots/01-board.png)

![需求详细规格弹窗](./docs/screenshots/02-feature-detail.png)

### 2. SQLite 反向生成的无框结构化需求文档

引擎在每次状态变更时自动从 `.spec/state.db` 反向编译出 `.spec/PRD.md`。工作台内提供常驻目录检索与章节按需展开；在 Antigravity 桌面端还可一键切入**「原生文档视图」**直接划选引用。

![无框结构化需求文档](./docs/screenshots/03-prd-doc.png)

### 3. 自动分层依赖拓扑（DAG）与模块大纲树

基于 Dagre + ReactFlow 自动计算有向无环依赖层级，直观呈现阻塞链路、待重验（`stale`）向下游传播范围，并支持按模块或界面一键导出/Fork 子树契约包。

![依赖拓扑视图](./docs/screenshots/04-topology-dag.png)

### 4. 正交界面多变体预览与业务状态流转

解耦能力模块（`Modules`）与用户界面（`Screens`），内置离线 `.spec/tokens.css` 沙箱支持桌面/窄栏/移动多视口及 A/B 原型变体切换，自动生成 `Screen × Feature` 覆盖矩阵与业务状态闭环检查。

![界面多变体预览与流转](./docs/screenshots/05-screens-flows.png)

### 5. 迭代记录与关键方案确认

以无框流式时间线串联关键架构/UI 方案确认结论与每次版本提交关联的需求演进轨迹。

![迭代记录视图](./docs/screenshots/06-history-timeline.png)

---

## 核心特性

```mermaid
flowchart LR
  CLI["spec CLI\n(spec apply / verify / ui-check)"] --> DB[(".spec/state.db\nSQLite 严格图谱")]
  DB --> SNAP[".spec/snapshot.json\nGit 友好快照"]
  DB --> PRD[".spec/PRD.md\n反向编译需求文档"]
  DB --> UI["五视图工作台\n(spec ui / Antigravity Sidecar)"]
  PROTO[".spec/tokens.css +\n.spec/prototypes/**"] --> UI
```

- **脱水四块产品图谱**：
  1. **产品总纲（Charter）**：一句话目标 `goal`、产品形态 `form`（`cli | web | desktop` + 技术栈/UI 基调说明）与明确不做红线 `non_goals`。
  2. **能力模块与正交界面（`Modules × Screens → Features`）**：模块聚焦纯业务/技术职责，界面跨模块聚合多项功能并绑定 Figma 与本地原型；引擎自动派生模块 `1 / 2 / 3`、需求 `1.1 / 2.1`、界面 `S1 / S2` 序号。
  3. **业务状态闭环（Flows，按需）**：自动检测非终态死胡同（`dead_end`）、孤岛状态（`island`）、死循环陷阱（`sink_trap_cycle`）与无功能承接边（`unbacked_edge`）。
  4. **关键方案决策（Questions）**：存在未决问题时自动挂起业务源码写入（`can_code = false`），同时放行 `.spec/tokens.css` 与 `.spec/prototypes/**` 供原型先行对齐。
- **UI 原型先行级联与离线视觉令牌**：涉及界面时按 **`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML`** 级联执行，所有界面先落盘本地 `.spec/tokens.css` 与 `.spec/prototypes/*.html`（零远程 CDN）对齐后再编码；每项需求通过 `--doc` 沉淀「首行摘要 + 业务场景与设计思路 + 确定性验收规则」详细规格（上限 8000 字符），严禁堆砌 SQL DDL 或源码路径清单。
- **验证命令自动去重与 `stale` 传播**：`spec verify` 在单轮执行中自动合并相同的 `verify_cmd`（只跑一次共享结果）；上游需求修订后自动将自身及下游依赖标记为 `stale`（需重验）。
- **`spec ui-check` 多视口自动化巡检**：在 `1280x800`、`720x800`、`390x844` 视口下使用无头浏览器检测横向滚动溢出、控制台报错、断链资源、文本对比度与兄弟元素重叠。
- **跨项目子树导出与 Fork**：支持按模块或界面导出纯净 `.spec-pack.json`（自动剥离外部依赖与历史验证状态），通过 `--prefix` 前缀映射一键植入新项目。

---

## 安装与多端集成

**环境要求**：Node.js `>= 22.5.0`（使用内置 `node:sqlite`，零原生编译依赖）。

```bash
# 1. 安装依赖并构建前端工作台产物
npm install
npm run build:ui

# 2. 注册全局 spec 命令
npm link

# 3. 一键同步全局 Agent 技能与 Antigravity 原生插件（含右侧 Sidecar 工作台与物理级门禁 Hook）
spec skill install --global all
```

> `spec skill install --global <target>` 支持单独指定 `agy`（Antigravity 插件 + Sidecar）、`claude`、`codex`、`pi`、`agents` 或 `all`。在单个仓库内执行 `spec init --pi|--claude|--agents` 也可按项目分发技能与选型参考手册（`references/`）。

---

## 快速上手

### 1. 初始化并单轮原子录入产品图谱

使用 `spec apply -f -` 在单次事务内写入总纲、模块、正交界面、详细规格文档（`doc`）、业务流转与待确认问题：

```bash
spec init

spec apply -f - <<'EOF'
{
  "charter": {
    "goal": "轻量级多集群告警风暴收敛与值班分诊控制台",
    "form": "web",
    "form_note": "React 19 + TS + Vite + Tailwind v4 + Coss UI；三栏锁高零横向溢出",
    "non_goals": ["不做底层时序存储替代", "不做移动端原生 App"]
  },
  "modules": [
    { "id": "M_AUTH", "title": "值班鉴权与审计模块", "resp": "角色校验与不可篡改审计留痕" },
    { "id": "M_ALERT", "title": "告警指纹收敛模块", "resp": "滑动窗口去重与受控静默执行" }
  ],
  "screens": [
    {
      "id": "S_TRIAGE",
      "title": "告警分诊主控台",
      "layout": "左侧队列导航 + 中部高密度告警表 + 右侧上下文面板",
      "prototype": ".spec/prototypes/triage/",
      "features": ["F_ROLE_GUARD", "F_DEDUP_MUTE"]
    }
  ],
  "features": [
    {
      "id": "F_ROLE_GUARD",
      "parent": "M_AUTH",
      "title": "值班长角色校验与操作审计",
      "doc": "仅具备值班长角色的操作员可执行全局静默，并在同一事务写入审计记录。\n\n### 业务场景与交互流程\n- 写操作入口统一校验会话角色，被拒请求即时提示所需权限。\n\n### 核心设计机制\n- 状态变更与审计流共享本地事务提交，杜绝半成功脏数据。\n\n### 确定性验收规则与异常边界\n1. `duty_lead` 提交静默返回 `200` 并落盘审计记录\n2. 只读成员调用返回 `403` 且原告警状态不变",
      "plan": "active",
      "verify": "npm test"
    },
    {
      "id": "F_DEDUP_MUTE",
      "parent": "M_ALERT",
      "title": "5 分钟滑动窗口指纹合并与分档静默",
      "doc": "5 分钟窗口内同指纹告警自动合并计数，支持 30m/1h/4h/24h 四档受控静默。\n\n### 确定性验收规则与异常边界\n1. 同窗口重复指纹仅展示 1 条聚合记录并递增计数\n2. 静默期内抑制重复外部通知，到期自动解封",
      "deps": ["F_ROLE_GUARD"],
      "plan": "active",
      "verify": "npm test"
    },
    {
      "id": "F_REPORT",
      "parent": "M_ALERT",
      "title": "值班周报导出",
      "plan": "later"
    }
  ],
  "flows": [
    {
      "id": "FL1",
      "scene": "告警处置",
      "from": "待分诊",
      "to": "已静默归档",
      "when": "校验角色通过并设置静默窗口",
      "features": ["F_ROLE_GUARD", "F_DEDUP_MUTE"],
      "terminal": true
    }
  ],
  "questions": [
    {
      "id": "Q1",
      "ask": "主控台桌面布局密度 -> 采用 Coss UI 三栏锁高零溢出布局（推荐）",
      "blocks": ["S_TRIAGE"]
    }
  ]
}
EOF
```

### 2. 原型对齐、方案确认、去重验证与版本归档

```bash
# 确认方案解锁业务编码（门禁由 can_code=false 转为 true）
spec q resolve Q1 --answer "采用 Coss UI 三栏锁高布局 + 本地 .spec/tokens.css"

# 多视口检查离线 HTML 原型与构建产物（1280x800 / 720x800 / 390x844）
spec ui-check --entry .spec/prototypes/triage/
spec ui-check --entry dist

# 自动合并相同验收命令执行，全部 active 变绿后归档提交（later/cut 不阻塞）
spec verify
spec commit -m "feat: 完成告警分诊主控台首波闭环"
```

### 3. 打开可视化工作台、导出 PRD 与子树复用

```bash
# 本地浏览器打开五视图工作台（Antigravity 内可直接点击 [Spec 工作台](sidecar://spec/spec_board/)）
spec ui --port 4310

# 输出或另存从 SQLite 反向生成的结构化 PRD Markdown
spec doc -o docs/PRD.md

# 按界面或模块导出纯净契约包并在其他项目中带前缀 Fork
spec export --screen S_TRIAGE -o triage.spec-pack.json
spec fork triage.spec-pack.json --prefix OPS_ --dir ../another-project
```

---

## CLI 命令速查

| 命令 | 说明 |
| :--- | :--- |
| `spec init [--pi\|--claude\|--agents]` | 初始化 `.spec/state.db`、Git 仓库（可选 `--no-git`）及项目本地技能目录 |
| `spec status [--focus] [--json]` | 查看图谱健康度、层级序号、阻塞原因、待办就绪节点与模块树 |
| `spec apply [-f <file.json\|->]` | 单事务原子批量写入总纲、模块、界面、需求、流转与问题 |
| `spec charter set / show / clear` | 设定、查看或重置产品总纲（`--goal`、`--form`、`--note`、`--non-goals`） |
| `spec mod set / rm / ls` | 管理业务或技术能力模块（`Modules`） |
| `spec screen set / rm / ls` | 管理正交用户界面（`--layout`、`--figma`、`--prototype`、`--features`） |
| `spec feat set / rm / ls` | 管理原子功能节点（`--parent`、`--doc`、`--deps`、`--plan`、`--verify`） |
| `spec flow add / rm / ls` | 管理有状态业务流转边并执行死胡同/孤岛/死循环元约束检查 |
| `spec q add / resolve / rm / ls` | 记录未决方案问题并在确认后解锁编码门禁 |
| `spec verify [<id>] [--all]` | 按命令去重运行可执行验收脚本并更新 `green / failed / stale` 状态 |
| `spec ui-check [--entry <path> \| --url <url>]` | 多视口无头巡检横向溢出、断链、对比度与元素重叠 |
| `spec commit [-m <msg>]` | 校验当前活跃功能全绿后生成带决策与图谱元数据的 Git 提交 |
| `spec doc [-o <path>]` | 从 SQLite 实时反向编译输出结构化 Markdown 需求文档 |
| `spec export / import / fork` | 按模块或界面导出 `.spec-pack.json` 契约包并跨项目复用 |
| `spec ui [--port 4310]` | 启动本地 HTTP + SSE 实时五视图可视化工作台 |
| `spec skill install / ref / show` | 分发多平台 Agent 技能与插件，或查阅内置技术栈与 UI 选型速查手册 |

---

## 目录结构

```text
.
├── bin/
│   └── spec.mjs                 # CLI 可执行入口
├── src/
│   ├── cli.mjs                  # 命令行参数解析与子命令分发
│   ├── db.mjs                   # SQLite STRICT 表结构、快照水合与历史版本只读兼容
│   ├── engine.mjs               # 四块图谱引擎、1->1.1 序号派生、反向 PRD 编译、去重验证与子树导出
│   ├── git.mjs                  # Git 提交关联与 Trailer 解析
│   ├── registry.mjs             # 多工作区与会话级活跃仓库注册表
│   ├── server.mjs               # 本地五视图工作台 HTTP + SSE 服务与安全原型沙箱
│   ├── skills.mjs               # 多宿主 SKILL.md 与 Antigravity 插件一键安装器
│   └── ui-check.mjs             # 多视口横向溢出、对比度与元素重叠巡检器
├── ui/                          # React 19 + TypeScript + Tailwind v4 + Coss UI 工作台前端源码
│   ├── views/                   # 五大视图（推进看板 / 需求文档 / 依赖拓扑 / 界面与流转 / 迭代记录）
│   └── components/              # 需求详细规格弹窗、Markdown 渲染器、子树 Fork 弹窗与基础组件
├── plugins/
│   └── antigravity/             # Antigravity 原生插件模板（Sidecar 面板、门禁 Hooks 与按需触发规则）
├── references/                  # 内置默认技术栈（tech-stack-guide.md）与 UI 选型手册（ui-stack-guide.md）
├── docs/
│   └── screenshots/             # 工作台高清展示截图
└── tests/
    └── spec.test.mjs            # 全链路单元与端到端回归测试套件
```

---

## 开发与验证

```bash
npm run typecheck   # TypeScript 严格类型检查
npm run build:ui    # 构建前端静态资源至 dist-ui/
npm test            # 运行 node:test 全量单元与集成测试套件
```

## License

MIT
