import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUNDLED_REFS_DIR = fileURLToPath(new URL('../references', import.meta.url));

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
description: 当用户提出任何新项目、技术选型/UI 选型、新功能、需求修改或讨论方案时必须首先加载本技能。使用 spec 1.0 CLI 管理脱水后的四大块产品图谱（Charter 产品总纲、Modules/Screens -> Features 两层功能树、按需 Flows 业务闭环、Questions 拍板决策），内置默认技术栈与 UI 选型速查手册（references/），支持静态原型草图预览、同命令验证自动去重、active 真分波归档与子树跨项目导出 Fork。严禁绕过 spec CLI 直接写业务代码或直接手改 .spec/ 状态库。
---

# Spec 1.0 协同规程（极简四块图谱 + 技术/UI 选型参考 + 原型预览一轮拍板 + 验证去重分波存档）

本项目使用 **\`spec\` CLI (v1.0)** 管理产品边界与验收闭环。核心数据模型（Schema/表字段）和源码物理路径不在 PRD 中手填（彻底告别 \`--files\` 路径维护负担），交由代码层固化。

## 新项目开局：技术选型与 UI 底座参考（必读 References）

在新项目立项、确定架构与工程测试工具链、新增前端/桌面界面或编写静态原型草图前，**必须先读取本技能内置的两份选型手册**（若当前项目未安装本地技能目录，可直接运行 \`spec skill ref\` 查看全文）：

| 参考手册 | 触发时机 | 决策分流与落地要求 |
| :--- | :--- | :--- |
| [references/tech-stack-guide.md](references/tech-stack-guide.md) | 新项目立项、确定技术栈 / 存储中间件 / 构建与测试工具链时 | 无分歧的常规技术栈按目标平台、规模与部署环境**自主匹配默认栈直接定案**（按规模从简、单语言优先闭环；涉及 \`tsrs\`、\`Wails v3\`、\`RustFS\`、\`Ego Lite\` 等前沿/平台敏感组件时先确认当前环境可用，不可用自动切兜底项），一句话说明依据写入 \`spec charter set --note\`，**不拿常规后端/工程工具链做无关选择题**。 |
| [references/ui-stack-guide.md](references/ui-stack-guide.md) | 涉及 Web / 桌面正式界面（\`--form web\\|desktop\`、\`--kind screen\` 或 UI 重构）及编写 \`.spec/prototypes/*.html\` 原型草图时 | **正式界面底座须交人类拍板**：同一场景下有多套候选底座/增强组合（如效率台选 \`Coss UI\`、\`Coss UI + Kibo UI\` 还是 \`shadcn/ui + Kibo UI\`）时，**严禁跳过人类擅自敲定开写**，必须按「场景 → 推荐组合 → 一句话理由」记入 \`spec q add\` 请人类一轮拍板后再落定施工；仅 \`.spec/prototypes/*.html\` 静态预览草图可直接采用零构建 \`Preline UI + Tailwind CSS\`。 |

## 四大核心板块

1. **产品总纲（Charter）**：记录 \`--goal\`（一句话目标）、\`--form <cli|web|desktop>\` 与 \`--note\`（选定技术栈/UI 底座 + 窗口/视觉基调说明）、\`--non-goals\`（明确不做的边界红线）。总纲未填齐时会给出「边界未锁定」提示。
2. **两层功能模块树（Modules/Screens → Features）**：
   - **一级节点（\`spec mod set\`）**：\`--kind module\`（纯后台模块）或 \`--kind screen\`（带界面的窗口/页面模块，支持 \`--layout\` 一句话空间分栏与 \`--prototype .spec/prototypes/*.html\` 静态草图预览）。
   - **二级原子功能（\`spec feat set\`）**：归属 \`--parent <一级ID>\`，定义确定性业务规则 \`--rule\`（复杂计算/阈值附算例，简单交互不凑八股算例）、前置依赖 \`--deps\`、波次计划 \`--plan <active|later|cut>\` 及与所选技术栈匹配的客观可执行验收命令 \`--verify <命令>\`（\`active\` 节点必填）。
3. **业务闭环（Flows，按需启用，无状态工具允许为空）**：按 \`--scene\` 录入状态变迁（\`--from\`、\`--to\`、\`--when\`、\`--features\`，终态可标 \`--terminal\`）。系统自动检查：① 非终态有入无出的死胡同/孤岛态；② 每条流转边是否至少有 1 个有效功能节点承接。
4. **拍板决策（Questions）**：阻塞对应模块或功能的未决问题（\`spec q add\` / \`spec q resolve\`）。存在 \`open\` 问题或无 \`active\` 功能时硬拦截业务源码写入（\`can_code = false\`），但在拍板前允许编写 \`.spec/prototypes/*.html\` 供人类在工作台预览界面草图。

## 四步标准协同流

1. **初始化或查图，结合选型指南把四块草稿一次性落库**
   - 新项目开局或引入新端/新界面时，**先读取 [references/tech-stack-guide.md](references/tech-stack-guide.md)**（涉及界面或原型草图时同步读取 **[references/ui-stack-guide.md](references/ui-stack-guide.md)**，或运行 \`spec skill ref\`）敲定默认技术栈与 UI 底座。
   - 执行 \`spec status --json\`（未初始化则 \`spec init --agents\`）。
   - 依次落库 \`spec charter set\`（在 \`--note\` 中用一句话写明选定技术栈/UI 底座与窗口基调）、一级模块/界面 \`spec mod set\`（含关键界面时先按 \`ui-stack-guide.md\` 用 \`Preline UI + Tailwind CSS\` 编写 \`.spec/prototypes/*.html\` 静态草图）、二级原子功能 \`spec feat set\`、按需状态闭环 \`spec flow set\`。
2. **一次性汇总登记未决问题，请人类一轮拍板（严禁挤牙膏逐个问！）**
   - 常规技术栈按 \`tech-stack-guide.md\` 直接定案，**严禁拿常规技术选型让用户做选择题**；仅将真正影响产品形态取舍、UI 方案偏好（按「场景 → 推荐组合 → 一句话理由」表述）或核心业务边界的 2~4 个分歧一次性通过 \`spec q add Q1 ...\` 落库，每题给出推荐项并在一轮内请人类拍板。
3. **结清问题后按拓扑施工，自动去重跑通验证**
   - 人类确认后立即批量 \`spec q resolve\`（延后项设 \`spec feat set <ID> --plan later\`，砍掉项设 \`--plan cut\`）。
   - 按 \`next_ready\` 顺序编写源码与测试后运行 \`spec verify\`（同一次运行中完全相同的 \`--verify\` 命令自动合并只跑 1 次并共享结果）。
4. **真分波归档（\`spec commit\`）**
   - 只要本波全部 \`plan=active\` 功能跑绿且无未决问题即可执行 \`spec commit -m "<本波摘要>"\` 归档；\`later\` 与 \`cut\` 节点留在树中备忘，绝不阻塞当前波次提交。

## 常用命令速查

\`\`\`bash
spec init --agents
spec skill ref                                        # 查看内置技术栈与 UI 选型速查手册（亦支持 spec skill ref tech | ui）
spec charter set --goal "轻量级 SSH 节点体检与凭据工作台" --form desktop --note "Go + Wails v3 + SQLite + Coss UI；1280x800 亮色双栏零横向溢出" --non-goals "不做多租户SaaS,不做移动端"
spec mod set M1 --kind module --title "加密凭据库" --resp "负责 SSH 密码与私钥本地加密存取"
spec mod set S1 --kind screen --title "主控工作台" --resp "商家文本提取复核与体检看板" --layout "左导航栏 + 中部主机卡片流 + 右侧体检抽屉" --prototype .spec/prototypes/workbench.html
spec feat set F1 --parent M1 --title "AES-GCM 凭据入库" --rule "明文仅在确认保存时加密写入 SQLite 并清空内存" --plan active --verify "go test ./..."
spec feat set F2 --parent S1 --title "商家文本正则提取与人工复核" --rule "识别非22端口(-p 42370)，提取后仅填表单不自动入库" --deps F1 --plan active --verify "wails3 build && go test ./..."
spec feat set F3 --parent S1 --title "批量导出报表" --plan later
spec flow set FL1 --scene "主机开荒闭环" --from "待提取" --to "待人工复核" --when "粘贴文本点击提取" --features F2
spec flow set FL2 --scene "主机开荒闭环" --from "待人工复核" --to "已入库" --when "核对无误点击保存" --features F1,F2 --terminal
spec q add Q1 --ask "工作台桌面方案？(A) 轻量桌面 → Go + Wails v3 + Coss UI：单机本地凭据体积小高密度（推荐） (B) 重工作台 → Electron + shadcn + Kibo UI：预留多窗口插件" --blocks S1
spec q resolve Q1 --answer "A Go + Wails v3 + Coss UI"
spec verify
spec commit -m "完成凭据加密与工作台首波闭环"
spec export --module S1 -o workbench.spec-pack.json
spec import workbench.spec-pack.json --prefix WB
\`\`\`
`;

const TARGET_PATHS = {
  pi: ['.pi', 'skills', 'spec', 'SKILL.md'],
  claude: ['.claude', 'skills', 'spec', 'SKILL.md'],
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
## Spec 1.0 产品图谱协同规约（必读）

本项目通过 \`spec\` CLI (v1.0) 管理产品总纲（Charter）、两层功能模块树（Modules/Screens → Features）、按需业务状态闭环（Flows）、拍板决策（Questions）与 Git 波次存档。

1. **首轮必读技能与选型指南**：收到任何新项目、新功能、需求讨论、UI 重构或代码修改请求时，**必须先读取 [\`${normSkillRel}\`](${normSkillRel})** 并执行 \`spec status --json\`；**新项目开局做技术选型与 UI 底座设计时**，必须一并读取 [\`${techRefRel}\`](${techRefRel}) 与 [\`${uiRefRel}\`](${uiRefRel})（亦可运行 \`spec skill ref\`）——无分歧的常规后端/工程默认栈直接定案写入总纲 \`--note\`，而存在多套候选偏好的正式 UI 底座组合必须按「场景 → 推荐组合 → 一句话理由」记入 \`spec q add\` 请人类拍板确认后再动工。
2. **极简四块先落图、后写码**：严禁绕过 \`spec\` 直接编写业务源码或手改 \`.spec/state.db\`。先用 \`spec charter set\`、\`spec mod set\`、\`spec feat set\`（无需手填 \`--files\`）与按需 \`spec flow set\` 落库图谱；涉及界面时可先按 UI 指南在 \`.spec/prototypes/*.html\` 生成静态原型草图供工作台预览。
3. **一轮拍板与分波归档**：把关键分歧一次性通过 \`spec q add\` 汇总请人类一轮拍板；结清（\`spec q resolve\`）后施工并执行 \`spec verify\`（同命令自动合并去重），所有 \`active\` 功能跑绿后执行 \`spec commit -m "..."\` 存档（\`later\` / \`cut\` 节点不阻塞当前波次提交）。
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
