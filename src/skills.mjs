import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUNDLED_REFS_DIR = path.join(PACKAGE_ROOT, 'references');
const BUNDLED_AGY_PLUGIN_DIR = path.join(PACKAGE_ROOT, 'plugins', 'antigravity');

export const SKILL_REFERENCE_DEFS = [
  {
    id: 'tech',
    filename: 'tech-stack-guide.md',
    relPath: 'references/tech-stack-guide.md',
    aliases: ['tech', 'tech-stack', 'tech-stack-guide', 'tech-stack-guide.md'],
    title: '默认技术栈速查手册（AI 协作参考）',
  },
  {
    id: 'ui',
    filename: 'ui-stack-guide.md',
    relPath: 'references/ui-stack-guide.md',
    aliases: ['ui', 'ui-stack', 'ui-stack-guide', 'ui-stack-guide.md'],
    title: 'UI 选型速查手册（AI 协作参考）',
  },
];

export function getSkillReferences(topic = 'all') {
  const isDefaultAll =
    topic === undefined || topic === null || (Array.isArray(topic) && topic.length === 0);
  const rawList = isDefaultAll ? ['all'] : Array.isArray(topic) ? topic : [topic];
  const tokens = rawList
    .flatMap((item) => String(item ?? '').split(','))
    .map((s) => s.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new Error(
      `未知选型参考文档 "${String(rawList[0] ?? '')}"，可选：tech (tech-stack-guide.md) | ui (ui-stack-guide.md) | all`
    );
  }

  const selectedIds = new Set();
  for (const raw of tokens) {
    const norm = raw
      .toLowerCase()
      .replace(/\\/g, '/')
      .replace(/\/+/g, '/')
      .replace(/^\.\//, '')
      .replace(/^(?:(?:\.pi|\.claude|\.agents)\/)?(?:skills\/spec\/)?references\//, '')
      .replace(/^docs\//, '');
    if (norm === 'all' || norm === '*') {
      for (const d of SKILL_REFERENCE_DEFS) selectedIds.add(d.id);
      continue;
    }
    const hit = SKILL_REFERENCE_DEFS.find(
      (d) =>
        d.id === norm ||
        d.filename.toLowerCase() === norm ||
        d.aliases.includes(norm)
    );
    if (!hit) {
      throw new Error(
        `未知选型参考文档 "${raw}"，可选：tech (tech-stack-guide.md) | ui (ui-stack-guide.md) | all`
      );
    }
    selectedIds.add(hit.id);
  }

  const matchedDefs = SKILL_REFERENCE_DEFS.filter((d) => selectedIds.has(d.id));

  return matchedDefs.map((d) => {
    const absPath = path.join(BUNDLED_REFS_DIR, d.filename);
    if (!fs.existsSync(absPath)) {
      throw new Error(`内置选型参考文档缺失: ${absPath}`);
    }
    return {
      id: d.id,
      filename: d.filename,
      rel_path: d.relPath,
      title: d.title,
      content: fs.readFileSync(absPath, 'utf8'),
    };
  });
}

export function formatSkillReferencesText(refs) {
  return refs.map((r) => r.content.trimEnd()).join('\n\n---\n\n');
}

export const SKILL_MD = `---
name: spec
description: >-
  使用 SQLite 产品图谱（spec 1.2 CLI）管理脱水四块 PRD（产品总纲 Charter、能力模块树 Modules -> Features 详细结构化 Markdown 规格与正交界面 Screens、按需业务闭环 Flows、关键方案决策 Questions），自动派生层级大纲序号（1 -> 1.1）并从 SQLite 反向输出 .spec/PRD.md 结构化需求文档，内置默认技术栈与 UI 选型速查手册（references/），支持 spec apply 单轮原子批量建模、Mobbin/Figma->HTML 多变体原型预览、spec ui-check 多视口校验、同命令验证去重、版本存档与模块子树一键 Fork，并在支持 Sidecar 的宿主打开五视图工作台（推进看板、需求文档与原生文档视图协同、依赖拓扑、界面与流转、迭代记录）。
  当目录存在 .spec/、用户输入 /spec、要求打开 Spec 工作台、或明确要求做新项目技术选型/UI 底座选型与重构时加载本技能。
---

# Spec 1.2 协同规程（单轮原子建模 + 详细结构化规格 + SQLite 反向 PRD 与原生文档视图 + UI 原型先行 + 验证去重归档）

本规程通过 **\`spec\` CLI (v1.2)** 管理产品边界、界面契约与验收闭环。底层数据库表结构（SQL DDL / ORM / JSON Schema）与源码文件路径清单**严禁写入产品图谱**（彻底移除 \`--files\` 维护负担），交由代码与迁移层固化。引擎自动根据树结构派生人类易读层级序号（模块 \`1 / 2 / 3\` → 需求 \`1.1 / 1.2 / 2.1\`，界面 \`S1 / S2\`），并实时从 SQLite 反向生成 \`.spec/PRD.md\` 结构化文档。

## 仅查看右侧工作台时（Antigravity 宿主）

若用户只是想打开可视化工作台（如 \`/spec 打开面板\`）：
1. 执行 \`spec status --dir "<目录>"\` 确认活跃仓库已绑定；
2. 单独一行输出右侧看板胶囊即可（无需前台阻塞运行 \`spec ui\`）：

\`\`\`markdown
[Spec 工作台](sidecar://spec/spec_board/)
\`\`\`

---

## 新项目开局与 UI 重构：必读选型参考（References）

在新项目立项、确定技术栈与测试工具链、设计正交界面或编写原型草图前，**必须先读取本技能内置的两份选型手册**（若当前工作区未落地本地技能目录，直接运行 \`spec skill ref\` 查看全文）：

| 参考手册 | 触发时机 | 决策分流与落地要求 |
| :--- | :--- | :--- |
| [references/tech-stack-guide.md](references/tech-stack-guide.md) | 新项目立项、确定前后端 / CLI / TUI / 桌面技术栈与测试工具链时 | **Tier-1 稳定默认栈**按目标平台与规模**自主定案**写入 \`charter.form_note\`，不拿常规后端或工具链做选择题；涉及 **Tier-2 可选加速件**（\`tsrs\`、\`Wails v3\`、\`RustFS\`、\`Ego Lite\`）必须先跑环境可用性预检，缺失即静默回退 Tier-1。 |
| [references/ui-stack-guide.md](references/ui-stack-guide.md) | 涉及 Web / 桌面 / 原生 / TUI 界面（\`--form web\\|desktop\`、\`spec screen set\` 或 UI 重构）及编写 \`.spec/tokens.css\` 与原型草图时 | 严格按 **\`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML\`** 级联，**所有 UI 必须先落盘 \`.spec/prototypes/*.html\` 参考图并与用户对齐后再写业务代码**；正式 UI 底座或布局变体存在多套偏好取舍时，按「场景 → 推荐组合 → 一句话理由」通过下方 **双层拍板适配器** 处理。 |

---

## 核心建模与视觉连续性规范

1. **单轮原子批量建模（\`spec apply -f -\`）**：
   - 创建或更新整波图谱时，优先使用 **1 条 \`spec apply -f -\` 命令**一次性原子写入 \`charter\`、\`modules\`、\`screens\`、\`features\`（内部自动按 \`deps\` 拓扑排序）、\`flows\` 与 \`questions\`，避免拆成 20 条零碎命令消耗回合。
2. **首波 MVP 切片（\`active\` vs \`later\` / \`cut\`）**：
   - 首波聚焦最小端到端闭环（\`plan: "active"\`，必填可执行 \`verify_cmd\`）；锦上添花的二期能力标为 \`plan: "later"\`，明确不做项写入 \`non_goals\` 或 \`plan: "cut"\`（\`later / cut\` 绝不阻塞本波 \`spec commit\`）。
3. **能力模块与正交界面解耦（\`Modules\` × \`Screens\`）**：
   - \`spec mod set <M-ID>\` 聚焦纯粹业务/技术能力模块，\`spec feat set <F-ID> --parent <M-ID> --doc "..."\` 挂载原子功能；
   - 跨模块聚合的窗口或页面用 \`spec screen set <S-ID> --title "..." --layout "..." --features F1,F2 [--figma https://www.figma.com/design/AltEGKCjOODnSzFMt3YVaA] [--prototype .spec/prototypes/s1/]\` 正交关联（自动生成 \`Screen × Feature\` RTM 覆盖矩阵）。
4. **单个 Feature 详细结构化 Markdown 规格规范（\`doc\` / \`--doc\`，兼容 \`rule\` / \`--rule\`，上限 8000 字符）**：
   - 看板与拓扑卡片表面默认仅展示**「层级序号 + 标题 + 首行一句话摘要」**保持清爽，点击卡片或在「需求文档」按需展开时呈现完整详细设计，因此**切勿只写一两句空洞口号**，推荐按以下结构写清详细业务规格：
     \`\`\`markdown
     首行一句话写清交付什么能力与核心价值（卡片表面与文档收起态自动取此行作为 1 行摘要）。

     ### 业务场景与交互流程
     - 角色/触发入口、关键交互反馈、状态变化与跨模块协同体验

     ### 核心设计机制
     - 核心协议、状态流转或算法策略与安全/性能边界（严禁写 SQL DDL 或源码文件路径清单）

     ### 确定性验收规则与异常边界
     1. 正常主路径确定性输入与输出断言
     2. 异常、越界、并发或降级边界处理
     \`\`\`
   - 在 Antigravity 宿主中，工作台「需求文档」提供 **「原生文档视图」** 按钮，可直接在 AGY 原生文档阅读器中打开实时同步的 \`.spec/PRD.md\` 进行原生划选引用与审阅。
5. **UI 级联规则与原型先行对齐门禁（\`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML\`）**：
   - 涉及界面时严格按 **\`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML\`** 级联执行：
     1. **\`Mobbin + Figma\`**：已接入 \`mobbin_mobbin\` 且具备 Figma（用户提供 Figma 链接如 \`https://www.figma.com/design/AltEGKCjOODnSzFMt3YVaA\`，或从零建稿前跑 \`whoami\` 确认配额充足）时，先搜 2~3 个真实上线产品界面锁定分栏密度，提取语义变量写入 \`.spec/tokens.css\` 并绑定 \`--figma\`；
     2. **\`缺 Figma 用 Mobbin + HTML\`**：无 Figma 环境或遇 Starter 配额受限时，基于 \`mobbin_mobbin\` 标杆分栏密度直接输出本地离线 HTML 原型；
     3. **\`缺 Mobbin 直出 HTML\`**：未接入外部设计工具时，直接基于 \`references/ui-stack-guide.md\` 与本地 \`.spec/tokens.css\` 直出高信噪比 HTML 原型；
   - **所有 UI 必须先落盘 \`.spec/prototypes/*.html\`（或多变体 \`.spec/prototypes/<screen>/{a,b}.html\`）参考图并与用户对齐确认后，再编写正式业务代码**（门禁在 \`can_code=false\` 拍板前放行 \`.spec/tokens.css\` 与 \`.spec/prototypes/**\`；静态原型必须离线零 CDN，严禁紫蓝渐变、毛玻璃滥用、Emoji 充当图标及假 KPI 仪表盘凑数）。
6. **有状态闭环检查（\`Flows\`）**：
   - Web / Desktop 有状态应用（\`screen_count > 0\` 且 \`active >= 2\`）必须定义闭合 \`flows\`（消除非终态死胡同 \`dead_end\`、孤岛 \`island\`、无终态出口的死循环陷阱 \`sink_trap_cycle\` 及无功能承接边 \`unbacked_edge\`；确属纯静态无状态工具时在 \`--note\` 注明 \`stateless\`）。

---

## 双层宿主自适应拍板适配器（2-Tier Elicitation Adapter）

遇到真正影响产品边界、正式 UI 底座组合或 A/B 界面变体的 2~4 个关键分歧时，按当前运行宿主自动分流（**严禁挤牙膏逐题追问**）：

- **Tier A · 原生结构化问答宿主（如 Antigravity 具备 \`ask_question\` 工具）**：
  1. 用 \`spec apply\` 或 \`spec q add\` 落库未决问题（此时 \`can_code: false\`，同步写好 \`.spec/tokens.css\` 与 \`.spec/prototypes/*.html\` 参考图供预览对齐）；
  2. 输出 \`[Spec 工作台](sidecar://spec/spec_board/)\` 胶囊，调用 \`ask_question\` 把全部 \`Q1..Qk\` 一次性发出（推荐项置顶加 \`(Recommended) \`）；
  3. 收到用户答复并与原型对齐后执行 \`spec q resolve <Q-ID> --answer "..."\` 解锁业务编码。
- **Tier B · 纯终端 CLI / 自动化评测宿主（如 \`pi\`、\`claude\` 终端代理）**：
  - **交互式人工终端**：落库 \`spec q add\` 并写好 \`.spec/prototypes/*.html\` 参考图后，在一轮文本中用紧凑编号列表给出 \`Q1..Qk\` 与推荐项，收到人工回复对齐后批量 \`spec q resolve\`；
  - **非交互自动化执行 / 无人值守评测（无人工输入通道）**：先落盘 \`.spec/tokens.css\` 与 \`.spec/prototypes/*.html\` 参考原型，在图谱中通过 \`questions\` + \`resolve_questions\`（或 \`spec q add\` 后紧跟 \`spec q resolve\`）将关键架构/UI 取舍显式留痕，按推荐方案附一句话理由自主拍板结清后进入实现，绝不挂起等待。

---

## 四步闭环速查

\`\`\`bash
# 1. 初始化状态库（仅初始化当前目录 .spec/ 与 Git；切勿在 --pi 环境混装无关目录）
spec init
spec skill ref                                        # 按需查看内置 tech / ui 选型手册

# 2. 单轮原子落库整波图谱（含结构化 Markdown 小文档 doc、正交 Screen、闭合 Flow 与拍板记录）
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
      "doc": "仅具备值班长角色的操作员可执行全局静默并写入审计流。\\n\\n- **设计思路**：在静默写操作入口统一拦截校验会话角色，审计记录与状态变更在同一事务提交。\\n- **验收规则**：\\n  1. \`duty_lead\` 角色提交静默请求返回 \`200\` 并落盘操作人审计记录\\n  2. 普通只读成员调用时返回 \`403\` 且原告警状态不变",
      "plan": "active",
      "verify": "npm test"
    },
    {
      "id": "F2",
      "parent": "M_ALERT",
      "title": "重复告警指纹收敛与一键静默",
      "doc": "5 分钟滑动窗口内相同指纹告警自动合并计数，支持一键静默 1h/4h。\\n\\n- **设计思路**：基于 \`fingerprint\` 归并重复事件抑制风暴，静默到期后自动恢复分诊提醒。\\n- **验收规则**：\\n  1. 5 分钟内同指纹告警仅展示 1 条聚合记录并递增计数\\n  2. 设置 \`1h\` 或 \`4h\` 静默后在有效期内不再触发重复通知",
      "deps": ["F1"],
      "plan": "active",
      "verify": "npm run build && npm test"
    },
    {
      "id": "F3",
      "parent": "M_ALERT",
      "title": "历史月度周报导出",
      "plan": "later"
    }
  ],
  "flows": [
    { "id": "FL1", "scene": "告警处置", "from": "待分诊", "to": "已静默", "when": "校验通过并设置静默时长", "features": ["F1", "F2"], "terminal": true }
  ],
  "questions": [
    { "id": "Q1", "ask": "工作台 UI 底座：高密度分诊台 -> Coss UI：紧凑克制信噪比高（推荐）", "blocks": ["S_TRIAGE"] }
  ]
}
EOF

# 3. 先写 .spec/prototypes/*.html 参考图对齐拍板 -> 编写业务代码 -> 多视口 UI 自检 + 自动去重验收
spec q resolve Q1 --answer "采用 Coss UI + .spec/tokens.css，已对齐 .spec/prototypes/triage/ 原型"
spec ui-check --entry .spec/prototypes/triage/       # 校验原型目录全部变体（1280x800,720x800,390x844 零横向溢出与对比度）
spec ui-check --entry dist                            # 校验构建产物 dist/（支持 /assets/* 与相对资源）
spec verify                                           # 相同 verify 命令自动合并只跑 1 次

# 4. 本波 active 全绿后真分波归档（later/cut 不阻塞提交）与按界面/模块导出复用
spec commit -m "完成告警分诊主控台首波闭环"
spec export --screen S_TRIAGE -o triage.spec-pack.json

# 5. Wave 2 演进：激活 later、通过 --doc 更新 Markdown 小文档触发 stale -> 重验全绿后二次存档
spec feat set F3 --plan active --verify "npm test"
spec feat set F1 --doc $'值班长或授权代理可执行全局静默并写入操作审计。\\n\\n- **设计思路**：扩展鉴权中间件支持有效期内授权代理令牌。\\n- **验收规则**：\\n  1. 值班长与授权代理均可静默并记录审计主体\\n  2. 过期代理令牌返回 \`403\`'  # 兼容 --rule，自动触发 F1 及下游 F2 变为 stale
spec verify                                           # 自动重跑 stale 项并按命令去重
spec commit -m "Wave 2: 激活历史周报导出并收紧鉴权审计规则"
\`\`\``;

const TARGET_PATHS = {
  pi: ['.pi', 'skills', 'spec', 'SKILL.md'],
  claude: ['.claude', 'skills', 'spec', 'SKILL.md'],
  codex: ['.codex', 'skills', 'spec', 'SKILL.md'],
  agents: ['.agents', 'skills', 'spec', 'SKILL.md'],
};

const GLOBAL_TARGET_PATHS = {
  agy: ['.gemini', 'config', 'plugins', 'spec', 'skills', 'spec', 'SKILL.md'],
  pi: ['.pi', 'agent', 'skills', 'spec', 'SKILL.md'],
  claude: ['.claude', 'skills', 'spec', 'SKILL.md'],
  codex: ['.codex', 'skills', 'spec', 'SKILL.md'],
  agents: ['.agents', 'skills', 'spec', 'SKILL.md'],
};

const AGENTS_BLOCK_START = '<!-- spec:begin -->';
const AGENTS_BLOCK_END = '<!-- spec:end -->';

function buildAgentsBlock(skillRelPath) {
  const normSkillRel = skillRelPath.replace(/\\/g, '/');
  const skillDirRel = path.posix.dirname(normSkillRel);
  const techRefRel = `${skillDirRel}/references/tech-stack-guide.md`;
  const uiRefRel = `${skillDirRel}/references/ui-stack-guide.md`;

  return `${AGENTS_BLOCK_START}
## Spec 1.2 产品图谱协同规约（必读）

本项目通过 \`spec\` CLI (v1.2) 管理产品总纲（Charter）、能力模块树与正交界面（Modules / Screens → Features）、按需业务状态闭环（Flows）、方案决策（Questions）、反向结构化 PRD（\`.spec/PRD.md\`）、模块子树 Fork 与版本存档。

1. **首轮必读技能与选型指南**：在本项目中处理新功能、架构/UI 选型或需求变更时，**先读取 [\`${normSkillRel}\`](${normSkillRel})** 并执行 \`spec status --json\`；涉及技术选型与界面设计时一并读取 [\`${techRefRel}\`](${techRefRel}) 与 [\`${uiRefRel}\`](${uiRefRel})（或运行 \`spec skill ref\`）——Tier-1 默认技术栈直接定案写入总纲 \`--note\`（Tier-2 加速件须先预检可用性），正式 UI 底座/变体取舍按技能中的双层拍板适配器处理。
2. **单轮原子落图与 UI 级联原型对齐**：严禁手改 \`.spec/state.db\`、\`.spec/PRD.md\` 或在图谱中堆砌 SQL DDL / ORM / 代码路径。优先用 \`spec apply -f -\` 单轮原子录入整波图谱（首波聚焦 \`active\` 闭环，次要项标 \`later\`；单个 Feature 用 \`doc\` 编写「首行一句话摘要 + 业务场景与交互流程 + 核心设计机制 + 验收规则」详细结构化 Markdown 规格文档）；涉及界面时按 \`Mobbin + Figma → 缺 Figma 用 Mobbin + HTML → 缺 Mobbin 直出 HTML\` 级联，所有 UI 必须先落盘本地 \`.spec/tokens.css\` 与 \`.spec/prototypes/*.html\` 参考图并与用户对齐后再写业务代码。
3. **多视口自检、去重验证与版本归档**：结清未决问题后编写业务代码，执行 \`spec ui-check\`（多视口零溢出）与 \`spec verify\`（同命令自动合并去重），全部 \`active\` 功能跑绿后执行 \`spec commit -m "..."\` 存档。
${AGENTS_BLOCK_END}`;
}

export function ensureAgentsMd(repoRoot, skillRelPath) {
  const agentsPath = path.join(repoRoot, 'AGENTS.md');
  const block = buildAgentsBlock(skillRelPath);

  if (!fs.existsSync(agentsPath)) {
    fs.writeFileSync(agentsPath, `# AGENTS.md\n\n${block}\n`, 'utf8');
    return agentsPath;
  }

  const existing = fs.readFileSync(agentsPath, 'utf8');
  const startIdx = existing.indexOf(AGENTS_BLOCK_START);
  const endIdx = existing.indexOf(AGENTS_BLOCK_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const updated =
      existing.slice(0, startIdx) + block + existing.slice(endIdx + AGENTS_BLOCK_END.length);
    fs.writeFileSync(agentsPath, updated, 'utf8');
  } else {
    const sep = existing.endsWith('\n') ? '\n' : '\n\n';
    fs.writeFileSync(agentsPath, `${existing}${sep}${block}\n`, 'utf8');
  }
  return agentsPath;
}

export function installSkill(repoRoot, target = 'pi') {
  const parts = TARGET_PATHS[target];
  if (!parts) {
    throw new Error(`不支持的目标框架 "${target}"，可选：pi | claude | agents`);
  }
  const dest = path.join(repoRoot, ...parts);
  const skillDir = path.dirname(dest);
  const refsDir = path.join(skillDir, 'references');

  fs.mkdirSync(refsDir, { recursive: true });
  fs.writeFileSync(dest, SKILL_MD, 'utf8');

  for (const ref of getSkillReferences('all')) {
    fs.writeFileSync(path.join(refsDir, ref.filename), ref.content, 'utf8');
  }

  if (target === 'pi') {
    const legacySkillDir = path.join(repoRoot, '.pi', 'skills', 'specflow');
    if (fs.existsSync(legacySkillDir)) {
      fs.rmSync(legacySkillDir, { recursive: true, force: true });
    }
  }

  ensureAgentsMd(repoRoot, parts.join('/'));
  return dest;
}

function copyDirWithSpecRootStamp(srcDir, destDir, specRootPosix) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, ent.name);
    const destPath = path.join(destDir, ent.name);
    if (ent.isDirectory()) {
      copyDirWithSpecRootStamp(srcPath, destPath, specRootPosix);
    } else if (ent.isFile()) {
      if (/\.(mjs|js|json|md)$/i.test(ent.name)) {
        const raw = fs.readFileSync(srcPath, 'utf8');
        fs.writeFileSync(destPath, raw.replaceAll('__SPECFLOW_ROOT__', specRootPosix), 'utf8');
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }
}

function resolveStablePackageRoot(pkgRoot) {
  const norm = path.resolve(pkgRoot).replace(/\\/g, '/');
  // Scoop: .../scoop/apps/spec/<version>/app -> .../scoop/apps/spec/current/app
  const scoopMatch = /^(.*\/scoop\/apps\/[^/]+)\/[^/]+(\/.*)?$/i.exec(norm);
  if (scoopMatch) {
    const candidate = `${scoopMatch[1]}/current${scoopMatch[2] || ''}`;
    if (fs.existsSync(candidate)) return candidate;
  }
  // Homebrew: .../<prefix>/Cellar/<formula>/<version>/libexec/app -> .../<prefix>/opt/<formula>/libexec/app
  const brewMatch = /^(.*)\/Cellar\/([^/]+)\/[^/]+(\/.*)?$/.exec(norm);
  if (brewMatch) {
    const candidate = `${brewMatch[1]}/opt/${brewMatch[2]}${brewMatch[3] || ''}`;
    if (fs.existsSync(candidate)) return candidate;
  }
  return norm;
}

export function installGlobalSkill(target = 'pi', homeDir = os.homedir()) {
  const parts = GLOBAL_TARGET_PATHS[target];
  if (!parts) {
    throw new Error(
      `不支持的全局目标 "${target}"，可选：agy | pi | claude | codex | agents`
    );
  }

  if (target === 'agy' && fs.existsSync(BUNDLED_AGY_PLUGIN_DIR)) {
    const pluginDest = path.join(homeDir, '.gemini', 'config', 'plugins', 'spec');
    const specRootPosix = resolveStablePackageRoot(PACKAGE_ROOT);
    copyDirWithSpecRootStamp(BUNDLED_AGY_PLUGIN_DIR, pluginDest, specRootPosix);
  }

  const dest = path.join(homeDir, ...parts);
  const skillDir = path.dirname(dest);
  const refsDir = path.join(skillDir, 'references');

  fs.mkdirSync(refsDir, { recursive: true });
  fs.writeFileSync(dest, SKILL_MD, 'utf8');

  for (const ref of getSkillReferences('all')) {
    fs.writeFileSync(path.join(refsDir, ref.filename), ref.content, 'utf8');
  }

  return dest;
}
