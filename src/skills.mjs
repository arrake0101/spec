import fs from 'node:fs';
import path from 'node:path';

export const SKILL_MD = `---
name: spec
description: 当用户提出任何新项目、新功能、需求修改或讨论方案时必须首先加载本技能。使用 spec CLI 在对话中将需求拆解落库（含旅程步骤、版本切刀与按功能场景划分的业务状态流转）、一次性汇总全部未决问题请人类一轮拍板、验证回归并在全绿后执行 spec commit 存档。严禁绕过 spec CLI 直接写业务代码或直接编辑 .spec/。
---

# Spec 协作规程（对话推演 + 六视图实时看图 + 全绿存档）

本项目使用 **\`spec\` CLI**（SQLite 需求图谱）管理需求与验证状态。你通过 CLI 操作需求图谱，人类在对话中与你推演拍板，并在只读伴随工作台（\`spec ui\`）实时看图。

## 四条铁律（严格按顺序执行）

1. **收到需求首轮必做：先查图，再把候选需求、功能场景状态图与全部问题一次性落库**
   - 第一步先执行 \`spec status --json\` 掌握现有已知需求（✅ \`green\` 条目即为当前已知系统）及文件归属。
   - **不要只在终端空口聊天**：立即用 \`spec req set <ID>\` 将拆解出的候选需求写入图谱，填好：
     - \`--module\`（代码模块，如 \`core\` / \`ui\` / \`audio\`）
     - \`--step\`（故事地图横轴阶段，带序号如 \`"1.棋盘与方块"\`、\`"2.移动与旋转"\`）
     - \`--tier\`（纵轴版本切刀：核心闭环标 \`mvp\`，完整保障标 \`v1\`，锦上添花标 \`v2\`，人类要求砍掉/延后标 \`cut\`）
     - \`--rule\`（**务必附带 1 个具体数字或状态算账例子**，方便人类一眼验算对错）
     - \`--deps\`、\`--files\`、\`--test\`
   - **按「功能场景 (\`--scene\`)」维护业务状态图（首轮与后续加新功能均适用）**：
     - 凡存在「状态停留 + 事件触发切换」的独立功能场景（例如 \`--scene "对局启停与终局"\`、\`--scene "音效解锁与静音切换"\`、\`--scene "订单支付与退款"\`），每个场景用 3~6 条 \`spec flow set <F-ID> --scene "<功能场景>" --from "..." --to "..." --when "..." --reqs R1,R2\` 录入状态变迁并挂载负责需求。
     - **边界守则**：纯计算公式或纯数据结构（如棋盘数组模型、得分公式）没有停留态，**不要强凑假状态图**。
   - **严禁直接手改 \`.spec/state.db\` 或 \`.spec/snapshot.json\`**。

2. **严禁“挤牙膏”式逐个提问！必须一次性想透、批量登记、一轮问完**
   - 收到新需求或追加功能时，先把技术栈、玩法/业务边界、异常与持久化策略等**所有关键分歧一次性想全**（聚焦真正影响架构或体验的 2~4 个关键决策；琐碎实现细节直接选最佳实践写进 \`--rule\`，别拿小事烦人类）。
   - **批量执行完所有 \`spec q add Q1 ...\`、\`Q2 ...\` 后，在同一条回复里按编号汇总一次性问完**：
     - 每道题必须给出清晰的选项并标明 \`(A) ...（推荐）\`。
     - 末尾提示人类可直接简短回复（如 **「全按推荐，开干」** 或 **「Q1:A Q2:B，开干」**）一轮拍板。
   - **一轮拍板即开工**：人类答复后，立即批量执行 \`spec q resolve\`（及必要的 \`spec req set\` / \`--tier cut\` 调整）；**除非人类的回答主动引入了全新的功能范围，否则严禁答完一题又挤出一题新问题！**
   - 只要 \`spec status\` 显示 \`can_code: false\`，或人类尚未确认同意开工，**严禁创建或修改任何业务源码与测试文件**。

3. **按图施工，新老测试全绿才算验证通过**
   - 按 \`next_ready\` 拓扑顺序编写源码与测试，完成后执行 \`spec verify\`。
   - 若新改动触碰了老需求的源码文件，\`spec\` 会自动把老需求标为 \`🟠 stale\`（需重跑回归）；必须连同受牵连的老需求一起跑通 \`spec verify\` 全部回到 \`✅ green\`。

4. **每波闭环执行 \`spec commit\` 存档（自动绑定本波拍板决策）**
   - 当本轮全部有效需求均为 \`✅ green\`（\`can_commit: true\`）后，执行 \`spec commit -m "<本轮简明摘要>"\` 自动保存 Git 存档（系统会自动把本波拍板的 \`Q\` 决策与该次 Git 提交绑定归档），然后再向人类汇报完工。

## 常用命令速查

\`\`\`bash
spec status --focus --json
spec req set R1 --module core --step "1.基础模型" --tier mvp --title "棋盘与方块模型" --rule "10x20棋盘... 例子：I形横放占(0,0)..(3,0)" --files src/core/board.ts --test "npx vitest run tests/board.test.ts"
spec req set R8 --tier cut    # 将某条非核心需求设为延后不做（保留在故事地图备忘且不阻塞存档）
spec flow set F1 --scene "对局启停与终局" --from "idle" --to "playing" --when "按下开始或移动键" --reqs R7,R8
spec flow set F5 --scene "音效解锁与静音切换" --from "suspended" --to "unmuted" --when "首次按键触发 resume()" --reqs R10,R12
spec q add Q1 --ask "技术栈选型？(A) TS + Vite + Canvas + Vitest（推荐） (B) 单文件原生 JS" --blocks R1,R8
spec q add Q2 --ask "玩法范围？(A) 含 SRS 踢墙 + Hold + 幽灵（推荐） (B) 极简无 Hold" --blocks R4,R7
spec q resolve Q1 --answer "A TS + Vite + Canvas + Vitest"
spec verify
spec commit -m "完成核心闭环"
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
## Spec 需求状态图谱规约（必读）

本项目通过 \`spec\` CLI 管理全部需求拆解、依赖追踪、回归验证与 Git 波次存档。

1. **首轮必读技能**：收到任何新功能、需求讨论或代码修改请求时，**必须先读取 [\`${skillRelPath}\`](${skillRelPath})** 并执行 \`spec status --json\`。
2. **先落图对齐、后写码**：严禁绕过 \`spec\` 直接编写业务源码。必须先用 \`spec req set\` 将候选需求落图，对存在状态切换的功能场景用 \`spec flow set --scene "<功能场景>"\` 维护状态流转（纯计算公式不强凑状态图）。
3. **一次性汇总提问（严禁挤牙膏逐个问）**：把本轮所有关键分歧（2~4 题，每题附推荐项 A）一次性通过 \`spec q add\` 批量落库，并在同一条回复里编号汇总请人类一轮拍板；人类答复后立即批量 \`spec q resolve\` 并编码验证，全绿后执行 \`spec commit -m "..."\` 存档。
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
