import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAMPED_ROOT = '__SPECFLOW_ROOT__';
const SPECFLOW_ROOT =
  process.env.SPECFLOW_ROOT ||
  (!STAMPED_ROOT.startsWith('__') ? STAMPED_ROOT : path.resolve(__dirname, '..', '..', '..'));
const mode = process.argv[2] || '';
const ALLOWED_PROTO_EXTS = new Set(['.html', '.htm', '.svg', '.css', '.js', '.mjs']);

function readStdinJson() {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function normPath(p = '') {
  return path.resolve(String(p)).replace(/\\/g, '/').toLowerCase();
}

function isStrictSubpath(parentDir, childPath) {
  const p = normPath(parentDir);
  const c = normPath(childPath);
  const rel = path.posix.relative(p, c);
  return Boolean(rel && !rel.startsWith('..') && !path.posix.isAbsolute(rel));
}

function isInsideWorkspaces(repoPath, workspacePaths = []) {
  if (!repoPath || !Array.isArray(workspacePaths) || workspacePaths.length === 0) return false;
  const nr = normPath(repoPath);
  return workspacePaths.some((ws) => {
    if (!ws) return false;
    const nw = normPath(ws);
    return nr === nw || nr.startsWith(`${nw}/`);
  });
}

function hasSpecStateFiles(dir) {
  if (!dir) return false;
  try {
    const specDir = path.join(dir, '.spec');
    return (
      fs.existsSync(path.join(specDir, 'state.db')) ||
      fs.existsSync(path.join(specDir, 'snapshot.json'))
    );
  } catch {
    return false;
  }
}

function findAncestorSpecRoot(startDir) {
  if (!startDir) return null;
  let cur = path.resolve(startDir);
  while (true) {
    if (hasSpecStateFiles(cur)) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

function anyWorkspaceHasSpec(workspacePaths = []) {
  for (const ws of workspacePaths) {
    if (!ws) continue;
    if (findAncestorSpecRoot(ws)) return true;
    try {
      if (fs.existsSync(ws) && fs.statSync(ws).isDirectory()) {
        const entries = fs.readdirSync(ws, { withFileTypes: true });
        for (const ent of entries) {
          if (
            ent.isDirectory() &&
            !ent.isSymbolicLink() &&
            ent.name !== 'node_modules' &&
            ent.name !== '.git'
          ) {
            if (hasSpecStateFiles(path.join(ws, ent.name))) return true;
          }
        }
      }
    } catch {
      // ignore unreadable workspace entries
    }
  }
  return false;
}

function readLocalRegistryPure() {
  try {
    const regFile = path.join(os.homedir(), '.gemini', 'spec-registry.json');
    if (!fs.existsSync(regFile)) return {};
    return JSON.parse(fs.readFileSync(regFile, 'utf8')) || {};
  } catch {
    return {};
  }
}

function isAllowedMetaFile(targetPath, artifactDir = '') {
  const norm = normPath(targetPath);
  if (artifactDir && norm.startsWith(normPath(artifactDir))) return true;
  if (norm.includes('/.gemini/')) return true;
  if (norm.startsWith(normPath(SPECFLOW_ROOT))) return true;

  const base = path.basename(targetPath).toLowerCase();
  if (
    base === 'agents.md' ||
    base === 'claude.md' ||
    base === 'gemini.md' ||
    base === 'skill.md' ||
    base === '.gitignore'
  ) {
    return true;
  }
  if (/\/(?:\.agents|\.claude|\.pi)\/skills\/spec\/references\/[a-z0-9._-]+\.md$/.test(norm)) {
    return true;
  }
  return false;
}

function isAllowedTokensCssFile(absTarget, specRoot) {
  if (!specRoot) return false;
  const specDir = path.resolve(specRoot, '.spec');
  const expectedTokens = path.resolve(specDir, 'tokens.css');
  if (normPath(absTarget) !== normPath(expectedTokens)) return false;

  try {
    if (fs.existsSync(specDir)) {
      if (fs.lstatSync(specDir).isSymbolicLink()) return false;
      const realSpecDir = fs.realpathSync(specDir);
      if (fs.existsSync(expectedTokens)) {
        if (fs.lstatSync(expectedTokens).isSymbolicLink()) return false;
        const realTokens = fs.realpathSync(expectedTokens);
        if (!isStrictSubpath(realSpecDir, realTokens)) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function isAllowedPrototypeFile(absTarget, specRoot) {
  if (!specRoot) return false;
  const protoRoot = path.resolve(specRoot, '.spec', 'prototypes');
  if (!isStrictSubpath(protoRoot, absTarget)) return false;
  const ext = path.extname(absTarget).toLowerCase();
  if (!ALLOWED_PROTO_EXTS.has(ext)) return false;

  try {
    const specDir = path.resolve(specRoot, '.spec');
    if (fs.existsSync(specDir) && fs.lstatSync(specDir).isSymbolicLink()) return false;
    if (fs.existsSync(protoRoot)) {
      if (fs.lstatSync(protoRoot).isSymbolicLink()) return false;
      const realProtoRoot = fs.realpathSync(protoRoot);
      let cursor = absTarget;
      while (!fs.existsSync(cursor)) {
        const next = path.dirname(cursor);
        if (next === cursor) break;
        cursor = next;
      }
      if (fs.existsSync(cursor)) {
        if (fs.lstatSync(cursor).isSymbolicLink()) return false;
        const realCursor = fs.realpathSync(cursor);
        if (realCursor !== realProtoRoot && !isStrictSubpath(realProtoRoot, realCursor)) {
          return false;
        }
      }
    }
  } catch {
    return false;
  }
  return true;
}

async function importSpecflowModules() {
  const [{ computeStatus }, { readRegistry, recordActiveRepo, recordWorkspaceRoots }] =
    await Promise.all([
      import(pathToFileURL(path.join(SPECFLOW_ROOT, 'src', 'engine.mjs')).href),
      import(pathToFileURL(path.join(SPECFLOW_ROOT, 'src', 'registry.mjs')).href),
    ]);
  return { computeStatus, readRegistry, recordActiveRepo, recordWorkspaceRoots };
}

let inSpecRepo = false;

async function main() {
  const input = readStdinJson();
  const convId = String(input.conversationId || '').trim();
  const workspacePaths = Array.isArray(input.workspacePaths) ? input.workspacePaths : [];

  if (mode === 'session-start') {
    if (anyWorkspaceHasSpec(workspacePaths)) {
      try {
        const { recordWorkspaceRoots } = await importSpecflowModules();
        recordWorkspaceRoots(workspacePaths, convId);
      } catch {
        // Non-fatal on session-start
      }
    }
    process.stdout.write(JSON.stringify({}));
    return;
  }

  if (mode === 'post-tool') {
    const cmdLine = String(input.toolCall?.args?.CommandLine || '');
    if (
      /\bspec\s+(init|status|apply|doc|prd|charter|mod|module|screen|feat|feature|flow|q|pack|export|import|fork|verify|ui-check|uicheck|commit|db|ui|skill)\b/.test(
        cmdLine
      )
    ) {
      try {
        const { readRegistry, recordActiveRepo, recordWorkspaceRoots } =
          await importSpecflowModules();
        const reg = readRegistry();
        if (reg.last_active_repo && isInsideWorkspaces(reg.last_active_repo, workspacePaths)) {
          recordActiveRepo(reg.last_active_repo, { conversationId: convId, workspacePaths });
        } else {
          recordWorkspaceRoots(workspacePaths, convId);
        }
      } catch {
        // Non-fatal on post-tool registry sync
      }
    }
    process.stdout.write(JSON.stringify({}));
    return;
  }

  if (mode === 'pre-tool') {
    const targetPath = String(input.toolCall?.args?.Path || '').trim();
    if (!targetPath || isAllowedMetaFile(targetPath, input.artifactDirectoryPath)) {
      process.stdout.write(JSON.stringify({ decision: 'allow' }));
      return;
    }

    const absTarget = path.resolve(targetPath);
    const normTarget = normPath(absTarget);
    const specRoot = findAncestorSpecRoot(path.dirname(absTarget));

    if (specRoot) {
      inSpecRepo = true;
    }

    if (
      specRoot &&
      (isAllowedPrototypeFile(absTarget, specRoot) ||
        isAllowedTokensCssFile(absTarget, specRoot))
    ) {
      try {
        const { recordActiveRepo } = await importSpecflowModules();
        recordActiveRepo(specRoot, { conversationId: convId, workspacePaths });
      } catch {
        // Allow prototype/tokens authoring even if registry update fails
      }
      process.stdout.write(JSON.stringify({ decision: 'allow' }));
      return;
    }

    if (normTarget.includes('/.spec/') || normTarget.includes('/.specflow/')) {
      process.stdout.write(
        JSON.stringify({
          decision: 'deny',
          reason:
            '严禁直接用 write_file/edit_file 修改 .spec/ 状态库内部文件（仅允许编写 .spec/tokens.css 与 .spec/prototypes/** 静态原型草图）！请调用 `spec` CLI 管理产品图谱。',
        })
      );
      return;
    }

    if (!specRoot) {
      process.stdout.write(JSON.stringify({ decision: 'allow' }));
      return;
    }

    const { computeStatus, recordActiveRepo } = await importSpecflowModules();
    recordActiveRepo(specRoot, { conversationId: convId, workspacePaths });
    const st = computeStatus(specRoot, { includeGit: false });
    if (!st.can_code) {
      process.stdout.write(
        JSON.stringify({
          decision: 'deny',
          reason: `⛔ Spec 门禁拦截：${st.code_block_reason}。新项目开局请先参考 spec 技能下的 references/tech-stack-guide.md 与 references/ui-stack-guide.md 确定默认技术栈与 UI 底座，通过 spec apply -f - 录入图谱（令牌与界面原型可先写进 .spec/tokens.css 与 .spec/prototypes/），调用 ask_question 交互卡片请用户一轮拍板、执行 spec q resolve 清零后再写业务源码！`,
        })
      );
      return;
    }

    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }

  if (mode === 'stop') {
    const reason = String(input.terminationReason || '');
    if (reason === 'NO_TOOL_CALL' && convId) {
      const reg = readLocalRegistryPure();
      const boundRepo = reg.by_conversation?.[convId];
      const specRoot =
        boundRepo && isInsideWorkspaces(boundRepo, workspacePaths)
          ? findAncestorSpecRoot(boundRepo)
          : null;

      if (!specRoot) {
        process.stdout.write(JSON.stringify({ decision: 'allow' }));
        return;
      }

      inSpecRepo = true;
      const { computeStatus } = await importSpecflowModules();
      const st = computeStatus(specRoot, { includeGit: false });
      if (!st.is_legacy && st.can_code && st.summary.stale > 0) {
        process.stdout.write(
          JSON.stringify({
            decision: 'continue',
            reason: `检测到当前 Spec 项目（${specRoot}）有 ${st.summary.stale} 项 active 功能因规则或上游依赖变更处于 🟠 stale（需重跑验证）状态。请先执行 \`spec verify\` 确认本波 active 功能全绿后再结束回合。`,
          })
        );
        return;
      }
    }
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }

  process.stdout.write(JSON.stringify({}));
}

main().catch((err) => {
  if (mode === 'pre-tool' && inSpecRepo) {
    process.stdout.write(
      JSON.stringify({
        decision: 'deny',
        reason: `⛔ Spec 门禁校验异常（已安全阻断写入，请检查 spec 引擎状态）：${err?.message || String(err)}`,
      })
    );
  } else if (mode === 'pre-tool' || mode === 'stop') {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
  } else {
    process.stdout.write(JSON.stringify({}));
  }
});
