# spec 1.0 — 大道至简的 SQLite 产品图谱与看板优先三视图工作台

`spec 1.0` 将产品需求管理收敛为**脱水后的四大核心板块**（彻底移除易腐烂的 `--files` 源码物理路径绑定与底层数据表 Schema），配合 **`spec apply -f -` 单轮原子建模**、**Feature 结构化 Markdown 小文档（`--doc` / `doc`）**、**`Modules × Screens` 正交界面矩阵**、**`.spec/tokens.css` 离线多变体原型预览**、**`spec ui-check` 多视口自检**、**同命令验证去重**、**真分波归档**以及**跨项目子树导出与 Fork 复用**。

## 核心设计

1. **四大极简图谱板块**：
   - **产品总纲（Charter）**：`goal`（一句话目标）、`form`（`cli | web | desktop` + `--note` 技术栈/UI 底座与视觉基调）、`non_goals`（明确不做的红线）；未锁定时自动给出元约束告警。
   - **能力模块与正交界面（`Modules × Screens` → `Features`）**：
     - **能力模块（`spec mod set`）**聚焦纯业务/技术能力域，下挂原子功能（`spec feat set`），支持结构化 Markdown 小文档 `--doc` / `doc`（100% 向下兼容 `--rule` / `rule`，底层复用 `features.rule` 单列存储，上限 1600 字符）、前置依赖 `deps`（自动环检测）、波次计划 `plan`（`active` 本波必做 | `later` 留待后续波次 | `cut` 明确砍掉）与客观可执行验收命令 `verify_cmd`（`active` 必填）。
     - **Feature 结构化 Markdown 小文档推荐格式**（工作台卡片折叠态自动提取首行作为 1 行摘要，点击原地展开完整小文档）：
       ```markdown
       首行一句话写清交付什么能力（工作台卡片折叠态自动取此行作为 1 行摘要）。

       - **设计思路**：1~2 句说明核心实现机制与边界（严禁写 SQL DDL 或源码路径清单）
       - **验收规则**：
         1. 正常路径确定性行为
         2. 异常与边界条件处理
       ```
     - **正交界面（`spec screen set`）**支持跨模块关联多个 `Features`（自动生成 `Screen × Feature` RTM 覆盖矩阵）、空间分栏 `layout`、Figma 设计链接 `--figma`（如 `https://www.figma.com/design/AltEGKCjOODnSzFMt3YVaA`）以及 `.spec/prototypes/<screen>/{a,b}.html` 多变体原型目录（同时向后兼容旧版 `kind=screen` 模块）。
   - **业务闭环（Flows，按需启用）**：按 `--scene` 记录状态变迁，自动执行元约束检查：消除非终态死胡同（`dead_end`）、孤岛（`island`）、无终态出口的死循环陷阱（`sink_trap_cycle`）及无功能承接边（`unbacked_edge`）；纯静态无状态工具允许为空。
   - **拍板决策（Questions）**：阻塞对应模块、界面或功能的未决问题；未结清前拦截业务源码写入（`can_code = false`，门禁允许先编写 `.spec/tokens.css` 与 `.spec/prototypes/**` 供预览对齐），随每次 `spec commit` 通过 Git Trailer 精确绑定。
2. **UI 级联规范、离线视觉令牌、多变体原型与 `spec ui-check` 多视口自检**：
   - **UI 级联与原型先行硬规则**：涉及界面时按 **`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML`** 级联，且所有 UI 必须先落盘 `.spec/prototypes/*.html`（或 `.spec/prototypes/<screen>/{a,b}.html`）参考图并与用户对齐后再写业务代码。
   - 静态原型统一引用本地 `.spec/tokens.css`，**离线零 CDN**（严禁引用 Preline / Tailwind 等任何远程 CDN 脚本或样式）。
   - `spec ui-check [--url <url> | --entry <fileOrDir>]` 在 `1280x800,720x800,390x844` 多视口下校验零横向溢出、零 JS/页面报错、零本地资源断链与文本对比度，支持原型目录（`--entry .spec/prototypes/triage/`）与构建产物（`--entry dist`）。
3. **验证去重与真分波归档**：
   - `spec verify` 自动合并同一次运行中完全相同的 `verify_cmd`（只跑 1 次并共享结果）；功能 `doc`/`rule`、`deps` 或 `verify_cmd` 变更自动标记为 `stale` 并向下游传播。
   - `spec commit` 只需本波 `plan=active` 功能全绿、元约束清零且无未决问题即可存档；`later` 与 `cut` 留在树中备忘绝不阻塞当前波次。
4. **跨项目子树导出与 Fork 复用**：
   - `spec export [--module M1] [--screen S1] -o xxx.spec-pack.json` 导出不含源码路径与历史验证记录的纯净契约包（自动剥离跨子树外部依赖）；
   - `spec import` / `spec fork` 支持 `--prefix` ID 前缀重映射防撞及冲突拦截，问题模板默认重开供新项目一轮重拍板。
5. **开局默认技术栈与 UI 选型参考（`references/` & `spec skill ref`）**：
   - 内置 `references/tech-stack-guide.md` 与 `references/ui-stack-guide.md`，随 `spec init --pi|--claude|--agents` 或 `spec skill install` 一并分发至本地技能目录，亦可通过 `spec skill ref [tech|ui|all]` 直接查阅。
   - Tier-1 稳定默认技术栈由 Agent 按场景自主定案写入总纲 `--note`，Tier-2 可选加速件须先预检可用性否则自动回退；正式 UI 底座或布局变体按「场景 → 推荐组合 → 一句话理由」汇总请人类一轮拍板。
6. **看板优先工作台（`spec ui` / `sidecar://spec/spec_board/`）**：
   - **推进看板**：常驻状态推进看板 + 按模块分泳道 + 模块能力列 + 分组列表；卡片折叠态默认展示 1 行目标摘要，点击原地展开渲染结构化 Markdown 小文档与验收契约（支持一键全部展开/收起，告别右侧侧边抽屉打断）。
   - **依赖拓扑**：DAG 拓扑图（点击节点在画布底部内嵌渲染 Markdown 详情）+ 思维导图 + 可原地展开的大纲树。
   - **界面与流转**：Figma 设计稿链接 + 多变体 A/B 原型切换与等比缩放沙箱预览 + `Screen × Feature` RTM 正交覆盖矩阵 + 业务状态闭环图（含元约束告警）。
   - **波次与决策**：响应式拍板决策签署账本 + Git 波次存档筛选账本。

## 快速开始（CLI Quickstart）

```bash
# 1. 初始化状态库与内置技能参考
spec init --pi
spec skill ref

# 2. 单轮原子落库整波图谱（Charter + Modules + Screens + Features 结构化 Markdown 小文档 + Flows + Questions）
spec apply -f - <<'EOF'
{
  "charter": {
    "goal": "轻量级多节点告警分诊与静默控制台",
    "form": "web",
    "form_note": "React 19 + TS + Vite + Tailwind v4 + Coss UI；三栏高密度零横向溢出",
    "non_goals": ["不做多租户计费", "不做移动端原生App"]
  },
  "modules": [
    { "id": "M_AUTH", "title": "值班鉴权模块", "resp": "角色校验与审计留痕" },
    { "id": "M_ALERT", "title": "告警聚合模块", "resp": "指纹去重与静默规则执行" }
  ],
  "screens": [
    {
      "id": "S_TRIAGE",
      "title": "告警分诊主控台",
      "layout": "顶部紧凑筛选条 + 中部分诊队列 + 右侧详情区",
      "figma": "https://www.figma.com/design/AltEGKCjOODnSzFMt3YVaA",
      "prototype": ".spec/prototypes/triage/",
      "features": ["F1", "F2"]
    }
  ],
  "features": [
    {
      "id": "F1",
      "parent": "M_AUTH",
      "title": "值班长静默权限校验",
      "doc": "仅具备值班长角色的操作员可执行全局静默并写入审计流。\n\n- **设计思路**：在静默写操作入口统一拦截校验会话角色，审计记录与状态变更在同一事务提交。\n- **验收规则**：\n  1. `duty_lead` 角色提交静默请求返回 `200` 并落盘操作人审计记录\n  2. 普通只读成员调用时返回 `403` 且原告警状态不变",
      "plan": "active",
      "verify": "npm test"
    },
    {
      "id": "F2",
      "parent": "M_ALERT",
      "title": "重复告警指纹收敛与一键静默",
      "doc": "5 分钟滑动窗口内相同指纹告警自动合并计数，支持一键静默 1h/4h。\n\n- **设计思路**：基于 `fingerprint` 归并重复事件抑制风暴，静默到期后自动恢复分诊提醒。\n- **验收规则**：\n  1. 5 分钟内同指纹告警仅展示 1 条聚合记录并递增计数\n  2. 设置 `1h` 或 `4h` 静默后在有效期内不再触发重复通知",
      "deps": ["F1"],
      "plan": "active",
      "verify": "npm run build && npm test"
    },
    { "id": "F3", "parent": "M_ALERT", "title": "历史月度周报导出", "plan": "later" }
  ],
  "flows": [
    { "id": "FL1", "scene": "告警处置", "from": "待分诊", "to": "已静默", "when": "校验通过并设置静默时长", "features": ["F1", "F2"], "terminal": true }
  ],
  "questions": [
    { "id": "Q1", "ask": "工作台 UI 底座：高密度分诊台 -> Coss UI：紧凑克制信噪比高（推荐）", "blocks": ["S_TRIAGE"] }
  ]
}
EOF

# 3. 先对齐 .spec/prototypes/*.html 参考原型并拍板解锁 -> UI 多视口自检 -> 同命令去重验收 -> 首波存档
spec q resolve Q1 --answer "采用 Coss UI + .spec/tokens.css，已对齐 .spec/prototypes/triage/ 原型"
spec ui-check --entry .spec/prototypes/triage/
spec ui-check --entry dist
spec verify
spec commit -m "Wave 1: 完成告警分诊主控台首波闭环"

# 4. Wave 2 演进（激活 later、通过 --doc 更新小文档触发 stale 并重验存档）与子树复用
spec feat set F3 --plan active --verify "npm test"
spec feat set F1 --doc $'值班长或授权代理可执行全局静默并写入操作审计。\n\n- **设计思路**：扩展鉴权中间件支持有效期内授权代理令牌。\n- **验收规则**：\n  1. 值班长与授权代理均可静默并记录审计主体\n  2. 过期代理令牌返回 `403`'
spec verify
spec commit -m "Wave 2: 激活历史周报导出并收紧鉴权审计规则"
spec export --screen S_TRIAGE -o triage.spec-pack.json

# 5. 启动本地工作台（默认 http://127.0.0.1:4310）
spec ui --port 4310
```

## 开发与测试

```bash
npm test          # 运行 node:test 全量单测（含文档与全局插件一致性校验）
npm run typecheck # TypeScript 类型检查（ui/）
npm run build:ui  # 构建工作台前端产物至 dist-ui/
```
