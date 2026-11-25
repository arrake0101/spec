# 默认技术栈速查手册（AI 协作参考）

> 给 Agent：根据项目上下文（目标平台、规模、部署环境）自主匹配对应技术栈，直接落地，不反问用户做选择题。

---

## 1. 按场景匹配技术栈

| 场景 | 默认技术栈 | 上下文判断与兜底 |
| :--- | :--- | :--- |
| **全栈 Web 应用** | `React + TS + Vite 8 + Tailwind v4 + TanStack (Router / Query) + shadcn (Base UI) + Motion`<br>后端 `Hono + Zod + Drizzle`，鉴权 `Better Auth`，包管理 `pnpm` | 常规前后端分离用 `TanStack Router + Query`；需要 SSR/全栈路由时加 `TanStack Start`。细分 UI 组件选型见 [ui-stack-guide.md](./ui-stack-guide.md)。 |
| **前端工程与测试** | `Oxc` 工具链（`oxlint` 检查、`oxfmt` 格式化、`tsrs` 类型检查）+ `Vitest`（单测）+ `Playwright`（E2E） | 遇到 `tsrs` 类型边界兼容问题或 CI 严格发版校验时，自动回退 `tsc` / `tsgo`。 |
| **轻量网页小工具** | Cloudflare 全家桶：`Workers` + `Hono` + `Drizzle / D1`（库）+ `KV`（缓存）+ `Queues`（队列）+ `R2`（对象存储）+ `Cloudflare Email` | 适合零运维、低成本独立工具或轻量 SaaS；与全栈 Web 共享 `Hono + Drizzle` 代码。 |
| **独立服务器 / 高并发** | `Go + Gin`，配合 `Docker Compose + Caddy` 部署 | 需要常驻进程、长连接、高并发计算或国内/独立 VPS 部署时选用，Caddy 负责自动 HTTPS。 |
| **自建存储与中间件** | `PostgreSQL` + `pgmq`（队列插件）+ `Valkey / Redis`（缓存）+ `RustFS`（本地 S3 对象存储） | 单机/小项目直接 `Docker Compose` 启动；需要高可用集群时用 `Pigsty` 运维 PG。核心大文件若不想自建维护，优先云端 S3/R2。 |
| **跨平台桌面应用** | 轻量本地工具：`Go + Wails v3 + SQLite`<br>重交互工作台：`Electron + React + Vite` | 轻量工具优先打包体积与内存；重交互或复杂多窗口/插件生态直接上 Electron。 |
| **平台原生小工具** | macOS / iOS：`Swift` 原生<br>Android：`Kotlin` 原生<br>Windows：绕开 WPF，用 `Rust (Tauri 2 / Win32)` | 仅针对单一平台且强调系统级原生体验与极简体积时选用。 |
| **抓数据与自动化脚本** | 带登录态抓网页：`Ego Lite`<br>本地数据处理/脚本：`Python + uv` | 若在 Windows 环境 `Ego Lite` 支持受限，自动回退 `Playwright` 复用本地 Chrome Profile。 |

---

## 2. Agent 自主决策准则

1. **按规模从简**：单机、SQLite 或 Cloudflare Serverless 能解决的，不上高可用集群（如 `Pigsty`）或多余中间件。
2. **控制语言数量**：单个项目优先用一套语言闭环（例如 `TS + Hono + Drizzle`），仅在明确需要系统能力、高并发或原生体验时再切 Go / Rust / Swift / Kotlin。
3. **验证前沿工具可用性**：涉及实验性或平台敏感组件（`tsrs`、`Wails v3`、`RustFS`、`Ego Lite`）时，先确认当前环境可用，不可用则直接切到表中兜底项，不卡死流程。
4. **直接给结论**：立项时按上下文选定组合，用一句话说明选型依据即可开始实现。
