<div align="center">
  <img src="./plugins/antigravity/assets/logo.svg" alt="spec logo" width="84" height="84" />
  <h1>spec</h1>
  <p><strong>面向 AI 编程的可执行需求规范（Spec）工作流、CLI 与可视化工作台</strong></p>
  <p>
    统一约定产品边界、界面原型与验收规则 · 拦截未对齐抢跑编码 · 看板 / 依赖图 / 原型沙箱实时联动 · 适配 Antigravity / Claude Code / Codex / pi
  </p>
  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb.svg" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-0d9488" alt="Cross-Platform" />
    <a href="https://github.com/arrake0101/scoop-bucket"><img src="https://img.shields.io/badge/Scoop-arrake%2Fspec-475569" alt="Scoop" /></a>
    <a href="https://github.com/arrake0101/homebrew-tap"><img src="https://img.shields.io/badge/Homebrew-arrake0101%2Ftap%2Fspec-d97706" alt="Homebrew" /></a>
  </p>
  <p>
    <a href="./README.md">English</a> · <strong>简体中文</strong>
  </p>
</div>

---

`spec` 是一款**交由 AI 编码代理操作、人类专注拍板与审阅**的跨平台 CLI 工具与本地可视化工作台。你只需用自然语言对 Agent 提需求，`spec` 会约束并引导 Agent 完成 **「边界与界面原型先行对齐 → 解锁业务编码 → 自动化多视口与功能验收 → 版本归档」**，彻底告别手写长篇 Markdown PRD 写完即过期的痛点。

## 目录

- [安装指南](#安装指南)
  - [Windows 安装（Scoop 推荐）](#windows-安装scoop-推荐)
  - [macOS 与 Linux 安装（Homebrew Tap 推荐）](#macos-与-linux-安装homebrew-tap-推荐)
  - [下载跨平台免环境预编译包](#下载跨平台免环境预编译包)
  - [从源码安装](#从源码安装)
- [快速使用：接入并让 AI Agent 使用](#快速使用接入并让-ai-agent-使用)
  - [第一步：一键接入你的 AI 编码工具](#第一步一键接入你的-ai-编码工具)
  - [第二步：在对话中用自然语言驱动 Agent](#第二步在对话中用自然语言驱动-agent)
  - [第三步：在可视化工作台中审阅与协同](#第三步在可视化工作台中审阅与协同)
- [工作台界面预览](#工作台界面预览)
  - [1. 推进看板与点击查看详细规格](#1-推进看板与点击查看详细规格)
  - [2. 自动生成的无框结构化需求文档](#2-自动生成的无框结构化需求文档)
  - [3. 自动分层依赖拓扑图与大纲树](#3-自动分层依赖拓扑图与大纲树)
  - [4. 多变体界面原型沙箱与业务流转](#4-多变体界面原型沙箱与业务流转)
  - [5. 迭代记录与关键方案确认](#5-迭代记录与关键方案确认)
- [工作原理](#工作原理)
- [底层 CLI 与数据契约参考](#底层-cli-与数据契约参考)
- [目录结构与发布流水线](#目录结构与发布流水线)
- [开源协议](#开源协议)

---

## 安装指南

`spec` 提供**内嵌 Node 22 运行时的跨平台免环境独立发行包**，无需预先安装 Node.js 或编译任何原生扩展即可直接使用。

### Windows 安装（Scoop 推荐）

```powershell
# 1. 添加软件源
scoop bucket add arrake https://github.com/arrake0101/scoop-bucket

# 2. 安装 spec（自动匹配 x64 / ARM64 架构）
scoop install arrake/spec

# 后续一键升级
scoop update spec
```

### macOS 与 Linux 安装（Homebrew Tap 推荐）

```bash
# 1. 添加软件源
brew tap arrake0101/tap

# 2. 安装 spec（自动匹配 Apple Silicon / Intel / Linux x64 / ARM64）
brew install arrake0101/tap/spec

# 后续一键升级
brew upgrade spec
```

### 下载跨平台免环境预编译包

可在 [GitHub Releases](../../releases) 下载对应系统的压缩包（附 `SHA256SUMS.txt` 校验值），解压并将目录加入 `PATH` 即可使用：

| 系统与架构 | 发行包文件名 | 说明 |
| :--- | :--- | :--- |
| Windows x64 | `spec_<version>_windows_x64.zip` | 免环境独立包（内含 `spec.cmd`、`spec.ps1` 与 Node 22 运行时） |
| Windows ARM64 | `spec_<version>_windows_arm64.zip` | 免环境独立包（Windows on ARM） |
| macOS Apple Silicon | `spec_<version>_darwin_arm64.tar.gz` | 免环境独立包（M1 ~ M4 芯片） |
| macOS Intel | `spec_<version>_darwin_x64.tar.gz` | 免环境独立包（x86_64） |
| Linux x64 | `spec_<version>_linux_x64.tar.gz` | 免环境独立包（x86_64） |
| Linux ARM64 | `spec_<version>_linux_arm64.tar.gz` | 免环境独立包（aarch64） |
| Universal (Node >= 22.5) | `spec_<version>_universal.tar.gz` | 超轻量通用包（复用系统已有 Node.js >= 22.5） |

### 从源码安装

若本机已安装 Node.js `>= 22.5.0`：

```bash
git clone https://github.com/arrake0101/spec.git
cd spec
npm install
npm run build:ui
npm link
```

---

## 快速使用：接入并让 AI Agent 使用

日常开发中**你不需要自己手敲 `spec` 的底层建模命令**——完成一次性接入后，只需像平时一样在对话框里向 Agent 提需求，由 Agent 自动调用 `spec` 维护需求、生成原型并跑通验收。

### 第一步：一键接入你的 AI 编码工具

安装好 `spec` 后，执行一条命令即可把技能规程、内置技术栈/UI 选型手册以及原生插件装入本机所有主流 Agent：

```bash
# 一次性同步至 Antigravity、Claude Code、Codex 与 pi：
spec skill install --global all
```

| 宿主工具 | 单独安装命令 | 接入后获得的能力 |
| :--- | :--- | :--- |
| **Antigravity 桌面端** | `spec skill install --global agy` | 注册 `/spec` 技能 + **右侧原生 Sidecar 工作台面板**（`sidecar://spec/spec_board/`）+ **物理级门禁 Hook**（未确认方案前自动拦截抢跑改业务源码，结束回合前自动检查漏验的 `stale` 节点） |
| **Claude Code** | `spec skill install --global claude` | 安装全局 `~/.claude/skills/spec/SKILL.md` 及技术栈/UI 选型参考手册 |
| **Codex CLI** | `spec skill install --global codex` | 安装全局 `~/.codex/skills/spec/SKILL.md` 及技术栈/UI 选型参考手册 |
| **pi Coding Agent** | `spec skill install --global pi` | 安装全局 `~/.pi/agent/skills/spec/SKILL.md` 及技术栈/UI 选型参考手册 |

> **按仓库分发（团队协作可选）**：若希望把规则随项目 Git 共享给协作者，在项目目录执行 `spec init --claude`、`spec init --pi` 或 `spec init --agents` 即可生成仓库级技能与 `AGENTS.md`。对未启用 `.spec/` 的普通日常仓库保持**零打扰**。

### 第二步：在对话中用自然语言驱动 Agent

打开你常用的 Agent，直接用自然语言发起立项或迭代：

**从零立项新项目：**
```text
/spec 帮我做一个多集群告警风暴收敛与值班分诊 Web 控制台，先对齐产品边界与界面原型，并打开右侧 Spec 工作台。
```
*（在 Claude Code、Codex、pi 等终端 Agent 中直接说：「用 spec 技能规划并实现一个多集群告警分诊 Web 控制台……」即可触发。）*

**Agent 会在后台自动替你完成以下闭环：**
1. **单轮建立产品契约**：自动初始化 `.spec/state.db`，调用 `spec apply` 一次性录入**产品总纲（Charter）**、**能力模块（Modules）**、**界面契约（Screens）**、**详细规格说明**（含业务场景、设计思路与确定性验收规则）以及待拍板的**关键分歧问题（Questions）**；
2. **原型先行对齐再写代码**：先编写本地 `.spec/tokens.css` 与 `.spec/prototypes/*.html` 静态界面原型供你预览，并把关键架构/UI 选择汇总一次性向你提问（此时编码门禁处于挂起态，防止 Agent 没对齐就盲写大堆业务代码）；
3. **自动验收与里程碑归档**：收到你的确认答复后，Agent 自动执行 `spec q resolve` 解锁门禁、编写正式代码、运行 `spec ui-check`（多视口零溢出与对比度巡检）和 `spec verify`（相同测试命令自动合并只跑一次），全部变绿后执行 `spec commit` 归档。

**后续需求变更与跨项目复用，同样一句话交给 Agent：**
```text
# 变更或新增需求（自动将受影响的下游需求标记为需重验 stale，防止漏跑回归）：
/spec 给分诊模块加上 P1 告警超过 5 分钟未接管自动升级寻呼，并重跑关联验收。

# 把当前项目沉淀成熟的界面或模块契约复用到新项目：
/spec 把 S_TRIAGE 分诊台界面导出契约包，带前缀 OPS_ Fork 到 ../ops-portal 项目里。
```

### 第三步：在可视化工作台中审阅与协同

- **在 Antigravity 桌面端**：直接点击 Agent 回复中的 **`[Spec 工作台](sidecar://spec/spec_board/)`** 胶囊即可在右侧面板打开工作台：
  - 在 **「推进看板」** 点击任意需求卡片弹出完整详细设计；
  - 在 **「需求文档」** 点击右上角 **「原生文档视图」**，即可在 AGY 原生阅读器中打开实时同步的 `.spec/PRD.md`，像读普通文档一样**直接选中任意段落添加评论引用到输入框上方**发给 Agent 修订；
  - 在 **「界面与流转」** 切换预览 A/B 界面原型变体，在 **「依赖拓扑」** 与 **「迭代记录」** 查看全局进度。
- **在终端 Agent 环境（Claude Code / Codex / pi）**：随时在终端启动本地实时工作台并在浏览器查看（通过 SSE 实时热刷新）：
  ```bash
  spec ui --port 4310
  ```

---

## 工作台界面预览

### 1. 推进看板与点击查看详细规格

看板卡片表面仅保留**「层级序号 + 标题 + 一句话摘要」**，告别冗长文字墙；点击任意卡片弹出完整结构化设计文档、上下游依赖跳转胶囊与验收命令。

![推进看板](./docs/screenshots/01-board.png)

![需求详细规格弹窗](./docs/screenshots/02-feature-detail.png)

### 2. 自动生成的无框结构化需求文档

每次变更自动从 `.spec/state.db` 同步生成 `.spec/PRD.md`。支持左侧目录检索、章节按需展开，以及在 Antigravity 中一键切入**「原生文档视图」**进行划选引用。

![无框结构化需求文档](./docs/screenshots/03-prd-doc.png)

### 3. 自动分层依赖拓扑图与大纲树

基于 Dagre + ReactFlow 自动计算有向无环图（DAG），清晰标示 `1.1 -> 2.1 -> 3.2` 前置阻塞关系与 `stale` 重验波及链路，支持模块子树一键 Fork。

![依赖拓扑视图](./docs/screenshots/04-topology-dag.png)

### 4. 多变体界面原型沙箱与业务流转

支持 A/B 原型变体切换与桌面/窄栏/移动视口等比缩放沙箱预览，自动生成 `Screen × Feature` 覆盖矩阵与状态闭环告警检查。

![界面多变体预览与流转](./docs/screenshots/05-screens-flows.png)

### 5. 迭代记录与关键方案确认

以无框流式时间线呈现关键架构/UI 确认结论及每次提交关联的功能演进记录（超长节点自动按需折叠）。

![迭代记录视图](./docs/screenshots/06-history-timeline.png)

---

## 工作原理

```mermaid
flowchart LR
  USER["开发者\n(自然语言提需求 + 原型确认)"] <--> AGENT["AI 编码代理\n(Antigravity / Claude / Codex / pi)"]
  AGENT --> CLI["spec CLI\n(apply / ui-check / verify / commit)"]
  CLI --> DB[(".spec/state.db\n本地状态库")]
  DB --> PRD[".spec/PRD.md +\nsnapshot.json"]
  DB --> UI["可视化工作台\n(Sidecar / spec ui)"]
  UI --> USER
```

- **聚焦四类核心契约（`Charter`、`Modules × Screens → Features`、`Flows`、`Questions`）**：彻底剥离易随重构失效的源码文件路径清单与底层 SQL DDL 表结构，自动按模块树派生 `1 -> 1.1` 与 `S1` 序号，让需求始终与代码演进保持同步。
- **UI 原型先行级联与离线视觉令牌**：涉及界面时引导 Agent 遵循 **`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML`** 级联，所有 UI 先落盘本地 `.spec/tokens.css` 与 `.spec/prototypes/*.html`（离线零远程 CDN）对齐后再写业务源码；单条功能通过 `--doc` 沉淀「首行一句话摘要 + 业务场景与设计思路 + 确定性验收规则」（上限 8000 字符）。
- **验证去重与变更波及守卫**：同一批验证中相同的 `verify_cmd` 只执行 1 次；修改任意功能规则或依赖关系后，引擎自动将该节点及全部下游节点置为 `stale`（需重验），杜绝改了需求却漏跑回归。

---

## 底层 CLI 与数据契约参考

Agent 在底层通过确定性的 JSON 原子批次与子命令操作状态库（高级用户亦可手动调用）：

<details>
<summary><strong>展开查看：Agent 调用的 <code>spec apply -f -</code> 单事务 JSON 结构示例</strong></summary>

```bash
spec apply -f - <<'EOF'
{
  "charter": {
    "goal": "轻量级多集群告警风暴收敛与值班分诊控制台",
    "form": "web",
    "form_note": "React 19 + TS + Vite + Tailwind v4 + Coss UI；三栏锁高零横向溢出",
    "non_goals": ["不做底层时序存储替代", "不做移动端原生 App"]
  },
  "modules": [
    { "id": "M_AUTH", "title": "值班鉴权与审计模块", "resp": "角色校验与不可篡改审计留痕" }
  ],
  "screens": [
    {
      "id": "S_TRIAGE",
      "title": "告警分诊主控台",
      "layout": "左侧队列导航 + 中部高密度告警表 + 右侧上下文面板",
      "prototype": ".spec/prototypes/triage/",
      "features": ["F_ROLE_GUARD"]
    }
  ],
  "features": [
    {
      "id": "F_ROLE_GUARD",
      "parent": "M_AUTH",
      "title": "值班长角色校验与操作审计",
      "doc": "仅具备值班长角色的操作员可执行全局静默。\n\n### 设计思路\n- 状态变更与审计流共享本地事务提交，杜绝半成功脏数据。\n\n### 验收规则\n1. `duty_lead` 提交静默返回 `200` 并落盘审计记录\n2. 只读成员调用返回 `403` 且原告警状态不变",
      "plan": "active",
      "verify": "npm test"
    }
  ],
  "flows": [
    { "id": "FL1", "scene": "告警处置", "from": "待分诊", "to": "已静默", "when": "角色校验通过", "features": ["F_ROLE_GUARD"], "terminal": true }
  ],
  "questions": [
    { "id": "Q1", "ask": "主控台桌面布局密度 -> 采用 Coss UI 三栏锁高零溢出布局（推荐）", "blocks": ["S_TRIAGE"] }
  ]
}
EOF
```

</details>

| 命令 | 用途说明 |
| :--- | :--- |
| `spec skill install --global <target>` | 安装全局技能与插件（支持 `agy`、`claude`、`codex`、`pi`、`agents` 或 `all`） |
| `spec skill ref [tech\|ui\|all]` | 输出内置默认技术栈与 UI 选型速查手册供 Agent 按需加载 |
| `spec init [--pi\|--claude\|--agents]` | 初始化 `.spec/state.db`、Git 仓库（可选 `--no-git`）及仓库级本地技能目录 |
| `spec status [--focus] [--json]` | 查看项目健康度、`1 -> 1.1` 层级序号、阻塞原因与待办就绪节点 |
| `spec apply [-f <file.json\|->]` | 单事务原子批量写入总纲、模块、界面、需求、流转与问题 |
| `spec charter / mod / screen / feat / flow` | 各板块细粒度增删改查子命令（`--doc` 上限 8000 字符） |
| `spec q add / resolve / rm / ls` | 记录未决方案问题并在确认后解锁编码门禁（`can_code`） |
| `spec ui-check [--entry <path> \| --url <url>]` | 多视口无头巡检横向溢出、断链资源、对比度与元素重叠 |
| `spec verify [<id>] [--all]` | 按命令去重运行可执行验收脚本并更新 `green / failed / stale` 状态 |
| `spec commit [-m <msg>]` | 校验当前活跃功能全绿后生成带决策与图谱元数据的 Git 提交 |
| `spec doc [-o <path>]` | 从本地状态库实时反向生成结构化 Markdown 需求文档 |
| `spec export / import / fork` | 按模块或界面导出 `.spec-pack.json` 契约包并跨项目复用 |
| `spec ui [--port 4310]` | 启动本地 HTTP + SSE 实时可视化工作台 |

---

## 目录结构与发布流水线

```text
.
├── bin/spec.mjs                     # CLI 入口
├── src/                             # 状态引擎、PRD 生成器、HTTP/SSE 服务与多视口巡检器
├── ui/                              # React 19 + TypeScript + Tailwind v4 + Coss UI 可视化工作台源码
├── plugins/antigravity/             # Antigravity 原生插件模板（Sidecar 面板、门禁 Hooks 与按需触发规则）
├── references/                      # 内置默认技术栈（tech-stack-guide.md）与 UI 选型手册（ui-stack-guide.md）
├── scripts/
│   ├── package-release.mjs          # 跨平台免环境独立包构建脚本（Windows / macOS / Linux / Universal）
│   └── generate-pm-manifests.mjs    # Scoop 与 Homebrew Tap 清单自动生成器
├── packaging/                       # Scoop Bucket 与 Homebrew Tap 初始清单及免密钥同步工作流模板
├── .github/workflows/
│   ├── ci.yml                       # 三大操作系统矩阵 CI（Typecheck + UI 构建 + 全量单测）
│   └── release.yml                  # 标签自动打包、发布 GitHub Release 并同步 Scoop Bucket 与 Homebrew Tap
└── tests/spec.test.mjs              # 单元与端到端全链路测试套件
```

本地开发与打包命令：

```bash
npm run typecheck                                    # TypeScript 严格类型检查
npm run build:ui                                     # 构建前端工作台产物至 dist-ui/
npm test                                             # 运行全量回归测试套件
npm run package:release -- --target windows-x64      # 构建指定平台免环境独立发行包
```

> **自动化发布说明**：推送 `v*` 标签（如 `git tag v1.2.3 && git push origin v1.2.3`）将自动触发 `.github/workflows/release.yml` 构建全平台产物并发布到 GitHub Releases。若在仓库 Secrets 中配置 `PACKAGE_MANAGER_TOKEN`，流水线还会自动更新 [arrake0101/scoop-bucket](https://github.com/arrake0101/scoop-bucket)（`bucket/spec.json`）与 [arrake0101/homebrew-tap](https://github.com/arrake0101/homebrew-tap)（`Formula/spec.rb`）；亦可直接采用 `scoop-bucket` 内置 `Excavator` 与 `packaging/homebrew/sync-spec.yml` 实现零跨仓密钥自动追更。

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
