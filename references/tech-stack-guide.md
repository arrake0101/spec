# 默认技术栈速查手册（AI 协作参考）

> 给 Agent：根据项目上下文（目标平台、规模、部署环境）优先从 **Tier-1 稳定默认栈** 自主匹配并直接定案，不拿常规后端或测试工具链反问用户做选择题；涉及 **Tier-2 前沿可选加速件** 时必须先做环境可用性预检，缺失即无缝回退 Tier-1。

---

## 1. Tier-1 稳定默认栈（零额外环境门槛，直接定案）

| 场景 | 默认技术栈（Tier-1） | 适用边界与工程说明 |
| :--- | :--- | :--- |
| **全栈 Web 应用** | 前端：`React 19 + TS + Vite + Tailwind v4`（按需配 `TanStack Router / Query`）<br>后端：`Hono + Zod + Drizzle`（鉴权按需 `Better Auth`） | 单体或前后端同仓优先；需要 SSR/全栈路由时可加 `TanStack Start`。细分 UI 底座选型见 [ui-stack-guide.md](./ui-stack-guide.md)。 |
| **前端与端到端测试** | 单测：`Vitest`（纯 Node 库/CLI 直接用内置 `node:test`）<br>浏览器与多视口验收：`Playwright` + `spec ui-check` | 类型检查默认用稳健的 `tsc --noEmit`；含界面的项目配合 `spec ui-check` 校验 `1280x800,720x800,390x844` 零横向溢出与零控制台报错。 |
| **Python Web / AI 与数据脚本** | 服务/API：`FastAPI + uv + Pydantic`<br>本地数据处理/自动化：`Python + uv` + `pytest` | 涉及 LLM 编排、科学计算、数据清洗或 Python 生态库时首选，`uv` 统一锁依赖与运行环境。 |
| **高并发服务 / 独立后端** | `Go + Gin`（配合 `Docker Compose + Caddy` 部署） | 需要单二进制常驻进程、高并发长连接或独立 VPS 部署时选用，Caddy 负责自动 HTTPS。 |
| **关系存储与缓存队列** | 本地/单机轻量：`SQLite`（WAL 模式，Node 22+ 可直用 `node:sqlite`）<br>多实例服务端：`PostgreSQL`（按需配 `Valkey / Redis`、`pgmq`） | 零运维独立网页工具亦可用 Cloudflare `Workers + Hono + D1 + KV + R2`；未达集群规模不上 `Pigsty` 等重型运维套件。 |
| **纯 CLI 命令行工具** | Node 生态：`Node 22+`（`util.parseArgs` + `node:test`）<br>单二进制分发：`Go Cobra` 或 `Rust clap` | 强调跨平台零依赖单文件分发选 `Go Cobra` / `Rust clap`；与前端工程同仓脚本选 `Node 22+`。 |
| **TUI 终端交互应用** | Go：`Bubble Tea`<br>Rust：`Ratatui`<br>Python：`Textual` | 适用于需要在 SSH / 纯终端内提供面板导航、实时监控或键盘流操作的有状态终端工具。 |
| **跨平台桌面与原生端** | 重交互跨平台桌面：`Electron + React + Vite`<br>轻量/系统原生：macOS/iOS 用 `Swift`，Android 用 `Kotlin`，Windows/跨平台轻量用 `Rust + Tauri 2` | 多窗口工作台、重度本地插件生态选 Electron；追求小体积与系统级集成选 Tauri 2 或各平台原生语言。 |

---

## 2. Tier-2 前沿可选加速件（必做环境预检，缺失自动回退 Tier-1）

| 可选加速件（Tier-2） | 适用收益 | 动工前必跑预检与自动回退策略 |
| :--- | :--- | :--- |
| **`tsrs` / `Oxc`（`oxlint` / `oxfmt`）** | 极速代码检查、格式化与类型校验 | 先检查当前环境二进制可用性；未安装或遇到复杂类型边界兼容差异时，立即回退 `tsc --noEmit` 与项目既有脚本。 |
| **`Wails v3`（`Go + Wails v3 + SQLite`）** | 轻量 Go 跨平台桌面壳，内存与体积开销低 | 动工前必须先执行 `wails3 version` 预检本机 CLI；若本机未安装或构建受限，立即自动回退 `Tauri 2` 或 `Electron + React + Vite`。 |
| **`RustFS`** | 本地自建轻量 S3 兼容对象存储 | 先确认本机/容器镜像可用；无现成环境或无需自建对象存储时，直接回退本地文件目录或云端 `S3 / Cloudflare R2`。 |
| **`Ego Lite`** | 带登录态网页采集与自动化 | 先确认当前系统支持；在 Windows 环境或未安装时，自动回退 `Playwright` 复用本地浏览器上下文。 |

---

## 3. Agent 自主决策准则

1. **按规模从简**：单机 `SQLite` 或单进程服务能闭环的，绝不引入多余消息队列或高可用集群组件。
2. **控制语言数量**：单个项目优先用同一套语言闭环（如全栈 `TS + Hono + Drizzle` 或全栈 `Python + FastAPI`），仅在明确需要系统级能力、高并发或原生桌面壳时引入 Go / Rust / Swift / Kotlin。
3. **Tier-2 先验后用**：凡涉及 Tier-2 组件（`tsrs`、`Wails v3`、`RustFS`、`Ego Lite`），必须先跑命令验证当前机器可用；不可用时静默回退 Tier-1 兜底栈，绝不卡住研发流程。
4. **一句话定案落总纲**：立项时按上下文选定技术栈，用一句话将选型依据写入 `spec charter set --note` 即可推进，不把常规工程栈变成选择题抛给人类。
