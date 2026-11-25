import fs from 'node:fs';
import path from 'node:path';

export const SKILL_MD = `---
name: spec
description: 当用户提出任何新项目、新功能、需求修改或讨论方案时必须首先加载本技能。使用 spec 1.0 CLI 管理脱水后的四大块产品图谱（Charter 产品总纲、Modules/Screens -> Features 两层功能树、按需 Flows 业务闭环、Questions 拍板决策），支持静态原型草图预览、同命令验证自动去重、active 真分波归档与子树跨项目导出 Fork。严禁绕过 spec CLI 直接写业务代码或直接手改 .spec/ 状态库。
---

# Spec 1.0 协同规程（极简四块图谱 + 原型预览一轮拍板 + 验证去重分波存档）

本项目使用 **\`spec\` CLI (v1.0)** 管理产品边界与验收闭环。核心数据模型（Schema/表字段）和源码物理路径不在 PRD 中手填（彻底告别 \`--files\` 路径维护负担），交由代码层固化。

## 四大核心板块

1. **产品总纲（Charter）**：记录 \`--goal\`（一句话目标）、\`--form <cli|web|desktop>\` 与 \`--note\`（窗口/视觉基调说明）、\`--non-goals\`（明确不做的边界红线）。总纲未填齐时会给出「边界未锁定」提示。
2. **两层功能模块树（Modules/Screens → Features）**：
   - **一级节点（\`spec mod set\`）**：\`--kind module\`（纯后台模块）或 \`--kind screen\`（带界面的窗口/页面模块，支持 \`--layout\` 一句话空间分栏与 \`--prototype .spec/prototypes/*.html\` 静态草图预览）。
   - **二级原子功能（\`spec feat set\`）**：归属 \`--parent <一级ID>\`，定义确定性业务规则 \`--rule\`（复杂计算/阈值附算例，简单交互不凑八股算例）、前置依赖 \`--deps\`、波次计划 \`--plan <active|later|cut>\` 及客观可执行验收命令 \`--verify <命令>\`（\`active\` 节点必填）。
3. **业务闭环（Flows，按需启用，无状态工具允许为空）**：按 \`--scene\` 录入状态变迁（\`--from\`、\`--to\`、\`--when\`、\`--features\`，终态可标 \`--terminal\`）。系统自动检查：① 非终态有入无出的死胡同/孤岛态；② 每条流转边是否至少有 1 个有效功能节点承接。
4. **拍板决策（Questions）**：阻塞对应模块或功能的未决问题（\`spec q add\` / \`spec q resolve\`）。存在 \`open\` 问题或无 \`active\` 功能时硬拦截业务源码写入（\`can_code = false\`），但在拍板前允许编写 \`.spec/prototypes/*.html\` 供人类在工作台预览界面草图。

## 四步标准协同流

1. **初始化或查图，首轮把四块草稿一次性落库**
   - 先执行 \`spec status --json\`（未初始化则 \`spec init --agents\`）。
   - 依次落库 \`spec charter set\`、一级模块/界面 \`spec mod set\`（若含关键界面可先写 \`.spec/prototypes/*.html\` 静态原型草图）、二级原子功能 \`spec feat set\`、按需状态闭环 \`spec flow set\`。
2. **一次性汇总登记未决问题，请人类一轮拍板（严禁挤牙膏逐个问！）**
   - 将真正影响架构、视觉布局或业务边界的 2~4 个分歧一次性通过 \`spec q add Q1 ...\` 落库，每题给出推荐项并在一轮内请人类拍板。
3. **结清问题后按拓扑施工，自动去重跑通验证**
   - 人类确认后立即批量 \`spec q resolve\`（延后项设 \`spec feat set <ID> --plan later\`，砍掉项设 \`--plan cut\`）。
   - 按 \`next_ready\` 顺序编写源码与测试后运行 \`spec verify\`（同一次运行中完全相同的 \`--verify\` 命令自动合并只跑 1 次并共享结果）。
4. **真分波归档（\`spec commit\`）**
   - 只要本波全部 \`plan=active\` 功能跑绿且无未决问题即可执行 \`spec commit -m "<本波摘要>"\` 归档；\`later\` 与 \`cut\` 节点留在树中备忘，绝不阻塞当前波次提交。

## 常用命令速查

\`\`\`bash
spec init --agents
spec charter set --goal "轻量级 SSH 节点体检与凭据工作台" --form desktop --note "1280x800 亮色双栏零横向溢出" --non-goals "不做多租户SaaS,不做移动端"
spec mod set M1 --kind module --title "加密凭据库" --resp "负责 SSH 密码与私钥本地加密存取"
spec mod set S1 --kind screen --title "主控工作台" --resp "商家文本提取复核与体检看板" --layout "左导航栏 + 中部主机卡片流 + 右侧体检抽屉" --prototype .spec/prototypes/workbench.html
spec feat set F1 --parent M1 --title "AES-GCM 凭据入库" --rule "明文仅在确认保存时加密写入 SQLite 并清空内存" --plan active --verify "npm test"
spec feat set F2 --parent S1 --title "商家文本正则提取与人工复核" --rule "识别非22端口(-p 42370)，提取后仅填表单不自动入库" --deps F1 --plan active --verify "npm run build && npm test"
spec feat set F3 --parent S1 --title "批量导出报表" --plan later
spec flow set FL1 --scene "主机开荒闭环" --from "待提取" --to "待人工复核" --when "粘贴文本点击提取" --features F2
spec flow set FL2 --scene "主机开荒闭环" --from "待人工复核" --to "已入库" --when "核对无误点击保存" --features F1,F2 --terminal
spec q add Q1 --ask "主界面默认主题？(A) 亮色优先双栏（推荐） (B) 纯暗色终端风" --blocks S1
spec q resolve Q1 --answer "A 亮色优先双栏"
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
  return `${AGENTS_BLOCK_START}
## Spec 1.0 产品图谱协同规约（必读）

本项目通过 \`spec\` CLI (v1.0) 管理产品总纲（Charter）、两层功能模块树（Modules/Screens → Features）、按需业务状态闭环（Flows）、拍板决策（Questions）与 Git 波次存档。

1. **首轮必读技能**：收到任何新功能、需求讨论或代码修改请求时，**必须先读取 [\`${skillRelPath}\`](${skillRelPath})** 并执行 \`spec status --json\`。
2. **极简四块先落图、后写码**：严禁绕过 \`spec\` 直接编写业务源码或手改 \`.spec/state.db\`。先用 \`spec charter set\`、\`spec mod set\`、\`spec feat set\`（无需手填 \`--files\`）与按需 \`spec flow set\` 落库图谱；涉及界面时可先在 \`.spec/prototypes/*.html\` 生成静态原型草图供工作台预览。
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
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, SKILL_MD, 'utf8');

  if (target === 'pi') {
    const legacySkillDir = path.join(repoRoot, '.pi', 'skills', 'specflow');
    if (fs.existsSync(legacySkillDir)) {
      fs.rmSync(legacySkillDir, { recursive: true, force: true });
    }
  }

  ensureAgentsMd(repoRoot, parts.join('/'));
  return dest;
}
