import fs from 'node:fs';
import path from 'node:path';
import { findRepoRoot, initDatabase, inspectDatabaseTables } from './db.mjs';
import {
  addQuestion,
  addReviewComment,
  applySpecBatch,
  clearCharter,
  clearReviewComments,
  commitWave,
  computeStatus,
  exportPrdDocument,
  exportSpecPack,
  importSpecPack,
  listReviewComments,
  removeFeature,
  removeFlow,
  removeModule,
  removeQuestion,
  removeReviewComment,
  removeScreen,
  resolveQuestion,
  resolveReviewComment,
  setCharter,
  upsertFeature,
  upsertFlow,
  upsertModule,
  upsertScreen,
  verifyFeatures,
  writeSnapshot,
} from './engine.mjs';
import { ensureGitRepo } from './git.mjs';
import { hasSpecProject, recordActiveRepo } from './registry.mjs';
import {
  formatSkillReferencesText,
  getSkillReferences,
  installGlobalSkill,
  installSkill,
  SKILL_MD,
} from './skills.mjs';
import { startUiServer } from './server.mjs';
import { DEFAULT_UI_VIEWPORTS, runUiCheck } from './ui-check.mjs';

export const VERSION = '1.2.1';

const HELP_TEXT = `spec v${VERSION} — 极简四块产品图谱 · 反向结构化 PRD 与按需展开批注 · 验证去重 · 分波存档与子树 Fork

用法:
  spec init [--pi] [--claude] [--agents] [--no-git] [--dir <path>] [--json]
  spec status [--focus] [--json]
  spec apply [-f <file.json|->] [--dir <path>] [--json]
  spec doc [-o <PRD.md>] [--dir <path>] [--json]

  # 板块 1：产品总纲（Charter）
  spec charter set [--goal <一句话目标>] [--form <cli|web|desktop>] [--note <技术栈/UI底座与视觉基调>] [--non-goals <红线1,红线2>]
  spec charter show [--json]
  spec charter clear

  # 板块 3：两层能力树（Modules -> Features）与正交界面（Screens <-> Features）
  spec mod set <id> --title <标题> [--kind <module|screen>] [--resp <职责边界>] [--layout <空间分栏>] [--prototype <.spec/prototypes/xx.html>] [--figma <url>] [--features F1,F2]
  spec mod rm <id> [--force]
  spec mod ls [--kind <module|screen>] [--json]

  spec screen set <S-ID> --title <标题> [--resp <职责边界>] [--layout <空间分栏>] [--prototype <.spec/prototypes/xx.html|dir/>] [--figma <url>] [--features F1,F2]
  spec screen rm <S-ID> [--force]
  spec screen ls [--json]

  spec feat set <id> --parent <模块ID> --title <标题> [--doc <详细结构化Markdown规格> | --rule <确定性业务规则>] [--deps F1,F2] [--plan <active|later|cut>] [--verify <可执行验收命令>]
  spec feat rm <id>
  spec feat ls [--parent <模块ID>] [--plan <active|later|cut>] [--json]

  # 板块 2：业务闭环（Flows，按需启用，无状态工具可为空）
  spec flow set <id> --from <原状态> --to <新状态> [--scene <业务场景>] [--when <触发条件>] [--features F1,F2] [--terminal]
  spec flow rm <id>
  spec flow ls [--scene <业务场景>] [--json]

  # 板块 4：拍板决策（Questions）与文档划选批注（Comments）
  spec q add <id> --ask <问题与推荐项> [--blocks M1,S1,F1]
  spec q resolve <id> [--answer <拍板结论>]
  spec q rm <id>
  spec q ls [--all] [--json]

  spec comment add --text <批注意见> [--target <F-ID>] [--section <章节定位>] [--quote <划选原文>] [--json]
  spec comment ls [--all] [--json]
  spec comment resolve [<C-ID|all>] [--json]
  spec comment rm <C-ID> [--json]
  spec comment clear [--resolved] [--json]

  # 跨项目子树导出与 Fork 复用
  spec export [--module M1] [--screen S1] [-o <pack.spec-pack.json>] [--json]
  spec import <pack.spec-pack.json> [--prefix <ID前缀>] [--keep-answers] [--overwrite-charter] [--dir <path>] [--json]
  spec fork <pack.spec-pack.json> [--prefix <ID前缀>] [--keep-answers] [--dir <path>] [--json]

  # 验证去重、UI 多视口自检与真分波归档
  spec verify [<featureId|moduleId|screenId>] [--all] [--json]
  spec ui-check [--url <url> | --entry <fileOrDir>] [--viewports 1280x800,720x800,390x844] [--dir <path>] [--json]
  spec commit [-m <提交说明>] [--allow-warnings] [--json]

  # 诊断、工作台与技能安装
  spec db [--table <charter|modules|screens|features|feature_deps|screen_features|flows|questions|review_comments|verifications>] [--json]
  spec ui [--port 4310]
  spec skill install [<pi|claude|agents>] [--pi] [--claude] [--agents] [--target <pi|claude|agents>] [--global|-g] [--json]
  spec skill show [--refs|--tech|--ui] [--json]
  spec skill ref [<tech|ui|all>] [--tech] [--ui] [--topic <tech|ui|all>] [--json]
`;

const BOOLEAN_FLAGS = new Set([
  'help',
  'version',
  'json',
  'focus',
  'all',
  'refs',
  'tech',
  'ui',
  'pi',
  'claude',
  'agents',
  'no-git',
  'terminal',
  'no-terminal',
  'final',
  'force',
  'keep-answers',
  'reopen-questions',
  'overwrite-charter',
  'allow-warnings',
  'init',
  'global',
  'agy',
  'codex',
  'resolved',
]);

const REPEATABLE_CSV_FLAGS = new Set([
  'deps',
  'blocks',
  'features',
  'feats',
  'reqs',
  'module',
  'modules',
  'mod',
  'screen',
  'screens',
  'viewports',
  'non-goals',
  'non-goal',
  'redlines',
  'topic',
  'target',
]);

const SHORT_VALUE_FLAGS = {
  '-m': 'message',
  '-o': 'out',
  '-f': 'file',
};
const SHORT_BOOLEAN_FLAGS = new Set(['-h', '-v', '-g']);

function isFlagToken(tok) {
  if (typeof tok !== 'string') return false;
  return tok.startsWith('--') || SHORT_BOOLEAN_FLAGS.has(tok) || tok in SHORT_VALUE_FLAGS;
}

function assignFlag(flags, key, value) {
  if (
    REPEATABLE_CSV_FLAGS.has(key) &&
    typeof flags[key] === 'string' &&
    typeof value === 'string' &&
    flags[key] &&
    value
  ) {
    flags[key] = `${flags[key]},${value}`;
  } else {
    flags[key] = value;
  }
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  const errors = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const k = token.slice(2, eqIdx);
        const v = token.slice(eqIdx + 1);
        assignFlag(flags, k, BOOLEAN_FLAGS.has(k) ? v !== 'false' && v !== '0' : v);
      } else {
        const key = token.slice(2);
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else if (argv[i + 1] !== undefined && !isFlagToken(argv[i + 1])) {
          assignFlag(flags, key, argv[++i]);
        } else {
          errors.push(`参数 --${key} 缺少参数值`);
        }
      }
    } else if (token in SHORT_VALUE_FLAGS) {
      const flagKey = SHORT_VALUE_FLAGS[token];
      if (argv[i + 1] !== undefined && !isFlagToken(argv[i + 1])) {
        assignFlag(flags, flagKey, argv[++i]);
      } else {
        errors.push(`参数 ${token} 缺少参数值`);
      }
    } else if (token === '-h') {
      flags.help = true;
    } else if (token === '-v') {
      flags.version = true;
    } else if (token === '-g') {
      flags.global = true;
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags, errors };
}

function splitCsv(val) {
  if (val === undefined) return undefined;
  if (val === true || val === '') return [];
  return String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitNonGoals(val) {
  if (val === undefined) return undefined;
  if (val === true || val === '') return [];
  return String(val)
    .split(/[,;，；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function requireNonEmptyDir(flags) {
  if (flags.dir === undefined) return '';
  const dirStr = String(flags.dir).trim();
  if (!dirStr) throw new Error('参数 --dir 不能为空');
  return path.resolve(dirStr);
}

function resolveRoot(flags) {
  if (flags.dir !== undefined) {
    return requireNonEmptyDir(flags);
  }
  const found = findRepoRoot(process.cwd());
  if (!found) {
    throw new Error('当前目录及上级目录未初始化 .spec/state.db，请先运行：spec init');
  }
  return found;
}

async function readStdinUtf8() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const STATE_ICON = {
  green: '✅',
  question: '🟡',
  waiting: '🔒',
  ready: '🎯',
  building: '⚡',
  stale: '🟠',
  failed: '🔴',
  later: '⏳',
  cut: '✂️',
};

function printStatusText(st) {
  const s = st.summary;
  const gitStr = st.git?.enabled ? ` ｜ 📦 Git 存档 ${st.git.total_commits} 次` : '';
  console.log(`spec v${VERSION} (${st.repo_root})${st.is_legacy ? ' [旧版图谱只读兼容]' : ''}`);

  if (st.charter?.goal || st.charter?.form || st.charter?.non_goals?.length > 0) {
    const formTag = st.charter.form
      ? `[${st.charter.form.toUpperCase()}${st.charter.form_note ? ` · ${st.charter.form_note}` : ''}] `
      : '';
    const redlineStr =
      st.charter.non_goals.length > 0 ? ` ｜ 🚫 不做: ${st.charter.non_goals.join(' / ')}` : '';
    console.log(`🧭 总纲: ${formTag}${st.charter.goal || '(未设目标)'}${redlineStr}`);
  }

  console.log(
    `模块 ${s.module_count} · 界面 ${s.screen_count} ｜ 本波必做(active) ${s.active_total}：✅ 已落地 ${s.green} · 🟡 待拍板 ${s.question} · 🔒 等前置 ${s.waiting} · 🎯 就绪 ${s.ready} · 🟠 需重验 ${s.stale} · 🔴 失败 ${s.failed}${s.later > 0 ? ` ｜ ⏳ 后续(later) ${s.later}` : ''}${s.cut > 0 ? ` ｜ ✂️ 砍掉(cut) ${s.cut}` : ''}${gitStr}`
  );
  console.log(
    st.can_code
      ? `编码许可: ✅ 允许（当前可推进: ${st.next_ready.join(', ') || '无'}）｜ 波次归档: ${st.can_commit ? '✅ 可执行 spec commit' : '⏳ 待 active 功能全绿且元约束清零'}`
      : `编码许可: ⛔ 拦截业务源码写入（${st.code_block_reason}）`
  );

  if (st.charter_warnings.length > 0) {
    console.log('\n⚠️ 总纲元约束提示:');
    for (const w of st.charter_warnings) console.log(`  - ${w}`);
  }

  if (st.broken_warnings.length > 0) {
    console.log('\n⚠️ 波次依赖倒挂告警:');
    for (const w of st.broken_warnings) console.log(`  - ${w}`);
  }

  if (st.flow_warnings.length > 0) {
    console.log('\n⚠️ 业务状态闭环元约束告警:');
    for (const w of st.flow_warnings) console.log(`  - ${w.message}`);
  }

  if (st.open_questions.length > 0) {
    console.log('\n未决拍板问题:');
    for (const q of st.open_questions) {
      console.log(`  🟡 ${q.id} [阻塞: ${q.blocks.join(', ') || '全局'}] ${q.ask}`);
    }
  }

  if (Array.isArray(st.open_comments) && st.open_comments.length > 0) {
    console.log(`\n💬 待处理文档审阅批注 (${st.open_comments.length} 条):`);
    for (const c of st.open_comments) {
      const ref = c.section_ref || c.target_id || 'PRD';
      const quote = c.selection ? ` 「${c.selection}」` : '';
      console.log(`  📌 ${c.id} [${ref}]${quote} => ${c.comment}`);
    }
  }

  console.log('\n产品功能模块树:');
  const modIdsSet = new Set(st.modules.map((m) => m.id));
  const orthogonalScreens = (st.screens || []).filter((scr) => !modIdsSet.has(scr.id));

  if (st.modules.length === 0 && orthogonalScreens.length === 0 && st.features.length === 0) {
    console.log('  (空)');
  } else {
    const featsByMod = new Map();
    for (const f of st.features) {
      if (!featsByMod.has(f.parent_id)) featsByMod.set(f.parent_id, []);
      featsByMod.get(f.parent_id).push(f);
    }

    for (let mIdx = 0; mIdx < st.modules.length; mIdx++) {
      const m = st.modules[mIdx];
      const mSeq = m.seq || String(mIdx + 1);
      const children = featsByMod.get(m.id) || [];
      if (st.features.length < st.all_features_count && children.length === 0) continue;
      const icon = m.kind === 'screen' ? '🖥️' : '📦';
      const protoTag =
        m.kind === 'screen' && m.prototype
          ? ` [原型: ${m.prototype}${m.prototype_exists ? ' ✓' : ' (待生成)'}]`
          : '';
      console.log(
        `  ${icon} ${mSeq}. ${m.title} [${m.id}]${m.responsibility ? ` — ${m.responsibility}` : ''}${protoTag}`
      );
      if (m.kind === 'screen' && m.layout) {
        console.log(`     └─ 布局: ${m.layout}`);
      }
      if (children.length === 0) {
        console.log('     (暂无下属原子功能)');
      } else {
        for (let fIdx = 0; fIdx < children.length; fIdx++) {
          const f = children[fIdx];
          const fSeq = f.seq || `${mSeq}.${fIdx + 1}`;
          const depLabels =
            Array.isArray(f.dep_seqs) && f.dep_seqs.length > 0 ? f.dep_seqs : f.deps;
          const depsStr = depLabels.length ? ` <- [${depLabels.join(', ')}]` : '';
          const waitLabels =
            Array.isArray(f.waiting_on_seqs) && f.waiting_on_seqs.length > 0
              ? f.waiting_on_seqs
              : f.waiting_on;
          const waitStr =
            f.state === 'waiting' && waitLabels.length
              ? ` (等 ${waitLabels.join(', ')})`
              : '';
          const reason = f.stale_reason ? ` (${f.stale_reason})` : '';
          console.log(
            `     ${STATE_ICON[f.state] || '•'} ${fSeq} ${f.title} [${f.id} · ${f.plan}]${depsStr}${waitStr}${reason}`
          );
        }
      }
    }

    if (orthogonalScreens.length > 0) {
      console.log('\n正交界面表面（Screens）:');
      for (const scr of orthogonalScreens) {
        const protoTag = scr.prototype
          ? ` [原型: ${scr.prototype}${scr.prototype_exists ? ' ✓' : ' (待生成)'}${scr.variants?.length > 1 ? ` · ${scr.variants.length} 变体` : ''}]`
          : '';
        const figmaTag = scr.figma_url ? ` [Figma ✓]` : '';
        console.log(
          `  🖥️ ${scr.id} ${scr.title}${scr.responsibility ? ` — ${scr.responsibility}` : ''}${protoTag}${figmaTag} => [${scr.feature_ids.join(', ') || '未关联功能'}]`
        );
      }
    }
  }
}

export async function runCli(argv) {
  let flags = { json: Array.isArray(argv) && argv.includes('--json') };
  try {
    const parsed = parseArgs(argv);
    const { positionals, errors } = parsed;
    flags = parsed.flags;

    if (flags.version) {
      console.log(VERSION);
      return 0;
    }
    if (flags.help) {
      console.log(HELP_TEXT);
      return 0;
    }
    if (errors.length > 0) {
      throw new Error(errors[0]);
    }
    if (positionals.length === 0) {
      console.log(HELP_TEXT);
      return 0;
    }

    const [cmd, sub, ...rest] = positionals;

    if (cmd === 'init') {
      const root = flags.dir !== undefined ? requireNonEmptyDir(flags) : process.cwd();
      const dbPath = initDatabase(root);
      const snapPath = writeSnapshot(root);
      recordActiveRepo(root);
      const gitInfo = flags['no-git']
        ? { git_initialized: false, git_enabled: false }
        : ensureGitRepo(root);
      const installed = [];
      if (flags.pi) installed.push(installSkill(root, 'pi'));
      if (flags.claude) installed.push(installSkill(root, 'claude'));
      if (flags.agents) installed.push(installSkill(root, 'agents'));

      if (flags.json) {
        console.log(
          JSON.stringify(
            { db_path: dbPath, snapshot_path: snapPath, ...gitInfo, installed_skills: installed },
            null,
            2
          )
        );
      } else {
        console.log(`已初始化状态库: ${dbPath}`);
        console.log(`已生成可读快照: ${snapPath}`);
        if (gitInfo.git_initialized) console.log('已自动初始化 Git 仓库与 .gitignore');
        for (const p of installed) console.log(`已安装 Agent Skill（含 references 选型手册）: ${p}`);
        console.log('新项目技术选型与 UI 底座参考: spec skill ref');
      }
      return 0;
    }

    if (cmd === 'skill') {
      if (sub === 'show') {
        if (flags.topic === true) {
          throw new Error('参数 --topic 缺少选型文档名称（可选：tech | ui | all）');
        }
        const refReq = [];
        if (flags.refs || flags.all) refReq.push('all');
        if (flags.tech) refReq.push('tech');
        if (flags.ui) refReq.push('ui');
        if (flags.topic !== undefined) refReq.push(String(flags.topic));
        if (rest.length > 0) refReq.push(...rest);
        const refs = refReq.length > 0 ? getSkillReferences(refReq) : [];

        if (flags.json) {
          console.log(JSON.stringify({ skill_md: SKILL_MD, references: refs }, null, 2));
        } else if (refs.length > 0) {
          console.log(
            `${SKILL_MD.trimEnd()}\n\n---\n\n${formatSkillReferencesText(refs)}\n`
          );
        } else {
          console.log(SKILL_MD);
        }
        return 0;
      }
      if (sub === 'ref' || sub === 'refs' || sub === 'reference' || sub === 'references') {
        if (flags.topic === true) {
          throw new Error('参数 --topic 缺少选型文档名称（可选：tech | ui | all）');
        }
        const requested = [];
        if (rest.length > 0) requested.push(...rest);
        if (flags.topic !== undefined) requested.push(String(flags.topic));
        if (flags.tech) requested.push('tech');
        if (flags.ui) requested.push('ui');
        if (flags.all) requested.push('all');
        const refs = getSkillReferences(requested.length > 0 ? requested : 'all');
        if (flags.json) {
          console.log(JSON.stringify({ references: refs }, null, 2));
        } else {
          console.log(formatSkillReferencesText(refs));
        }
        return 0;
      }
      if (sub === 'install') {
        if (flags.target === true) {
          throw new Error('参数 --target 缺少目标框架名称（可选：pi | claude | codex | agents | agy | all）');
        }
        const isGlobal = Boolean(flags.global || flags.g);
        const root = isGlobal
          ? ''
          : flags.dir !== undefined
            ? requireNonEmptyDir(flags)
            : findRepoRoot(process.cwd()) || process.cwd();
        const rawTargets = [];
        if (flags.pi) rawTargets.push('pi');
        if (flags.claude) rawTargets.push('claude');
        if (flags.codex) rawTargets.push('codex');
        if (flags.agents) rawTargets.push('agents');
        if (flags.agy) rawTargets.push('agy');
        if (flags.all) {
          rawTargets.push(...(isGlobal ? ['agy', 'pi', 'claude', 'codex'] : ['pi', 'claude', 'agents']));
        }
        if (flags.target !== undefined) {
          const parsedTargets = splitCsv(flags.target);
          rawTargets.push(...(parsedTargets && parsedTargets.length > 0 ? parsedTargets : ['']));
        }
        for (const r of rest) {
          const parsedPos = splitCsv(r);
          for (const item of parsedPos && parsedPos.length > 0 ? parsedPos : [r]) {
            if (item === 'all') {
              rawTargets.push(...(isGlobal ? ['agy', 'pi', 'claude', 'codex'] : ['pi', 'claude', 'agents']));
            } else {
              rawTargets.push(item);
            }
          }
        }
        const targets =
          rawTargets.length > 0
            ? Array.from(new Set(rawTargets))
            : isGlobal
              ? ['agy', 'pi', 'claude', 'codex']
              : ['pi'];
        const installedItems = targets.map((t) => {
          const dest = isGlobal ? installGlobalSkill(t) : installSkill(root, t);
          return {
            scope: isGlobal ? 'global' : 'workspace',
            target: t,
            skill_path: dest,
            references_dir: path.join(path.dirname(dest), 'references'),
          };
        });
        const primary = installedItems[installedItems.length - 1];
        if (flags.json) {
          console.log(
            JSON.stringify(
              installedItems.length === 1
                ? { ...primary, installed: installedItems }
                : {
                    ...primary,
                    targets: installedItems.map((x) => x.target),
                    installed: installedItems,
                  },
              null,
              2
            )
          );
        } else {
          for (const item of installedItems) {
            console.log(`已安装 ${item.target} Skill（含 references 选型手册）: ${item.skill_path}`);
          }
        }
        return 0;
      }
      throw new Error(
        '用法: spec skill show [--refs] [--json] | spec skill ref [<tech|ui|all>] [--json] | spec skill install [<pi|claude|agents>] [--pi|--claude|--agents]'
      );
    }

    if (cmd === 'ui-check' || cmd === 'uicheck') {
      const root =
        flags.dir !== undefined
          ? requireNonEmptyDir(flags)
          : findRepoRoot(process.cwd()) || process.cwd();
      if (flags.url !== undefined && !String(flags.url).trim()) {
        throw new Error('参数 --url 不能为空');
      }
      if (flags.entry !== undefined && !String(flags.entry).trim()) {
        throw new Error('参数 --entry 不能为空');
      }
      if (flags.viewports !== undefined && !String(flags.viewports).trim()) {
        throw new Error('参数 --viewports 不能为空');
      }
      const targetUrl = flags.url !== undefined ? String(flags.url).trim() : '';
      const targetEntry = flags.entry !== undefined ? String(flags.entry).trim() : sub || '';
      const vpSpec =
        flags.viewports !== undefined ? String(flags.viewports).trim() : DEFAULT_UI_VIEWPORTS;

      const res = await runUiCheck({
        repoRoot: root,
        url: targetUrl,
        entry: targetEntry,
        viewports: vpSpec,
      });

      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.skipped) {
        console.log(`ℹ️ UI 多视口检查已跳过: ${res.reason}`);
      } else {
        for (const t of res.targets) {
          console.log(
            `${t.passed ? '✅' : '🔴'} ${t.target} [溢出视口: ${t.overflow_viewports.join(', ') || '0'} · JS错误: ${t.console_errors.length + t.page_errors.length} · 断链: ${t.failed_local_assets.length} · 低对比度: ${t.low_contrast_count} · 元素重叠: ${t.overlap_pairs_count ?? 0}]`
          );
          if (!t.passed && (t.overlap_pairs_count ?? 0) > 0) {
            const samples = [];
            for (const vp of t.viewports || []) {
              for (const pair of vp.overlap_pairs || []) {
                samples.push({ viewport: vp.viewport, ...pair });
                if (samples.length >= 3) break;
              }
              if (samples.length >= 3) break;
            }
            for (const s of samples) {
              console.log(
                `   ↳ [${s.viewport}] ${s.a_selector} (${JSON.stringify(s.a_text || '')}) ⇄ ${s.b_selector} (${JSON.stringify(s.b_text || '')}) (overlap_ratio=${s.overlap_ratio_min})`
              );
            }
          }
        }
      }
      return res.skipped || res.passed ? 0 : 1;
    }

    // `spec fork` / `spec import` can initialize target `--dir` if it doesn't have `.spec` yet
    if (cmd === 'fork' || cmd === 'import' || (cmd === 'pack' && (sub === 'import' || sub === 'fork'))) {
      const packFile = cmd === 'pack' ? rest[0] : sub;
      if (!packFile) {
        throw new Error('用法: spec import <pack.spec-pack.json> [--prefix <前缀>] [--keep-answers]');
      }
      let root = '';
      if (flags.dir !== undefined) {
        root = requireNonEmptyDir(flags);
        if (!hasSpecProject(root)) {
          initDatabase(root);
          if (!flags['no-git']) ensureGitRepo(root);
        }
      } else {
        root = resolveRoot(flags);
      }
      recordActiveRepo(root);

      const res = importSpecPack(root, packFile, {
        prefix: flags.prefix ? String(flags.prefix) : '',
        keepAnswers: Boolean(flags['keep-answers']) && !flags['reopen-questions'],
        overwriteCharter: Boolean(flags['overwrite-charter']),
      });

      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(
          `✅ 已导入子树包至 ${root}${res.prefix ? ` (ID 前缀: ${res.prefix})` : ''}：模块 ${res.imported_modules.length} 个 · 界面 ${(res.imported_screens || []).length} 个 · 功能 ${res.imported_features.length} 项 · 状态流 ${res.imported_flows.length} 条 · 问题模板 ${res.imported_questions.length} 项`
        );
      }
      return 0;
    }

    if (cmd === 'req') {
      throw new Error(
        'spec 1.0 已用两层产品模块树替代散装 req：请先运行 "spec mod set <M-ID> --title ..." 定义一级模块，再运行 "spec feat set <F-ID> --parent <M-ID> --title ... --verify <命令>" 定义原子功能（已彻底移除 --files/--step/--tier）'
      );
    }

    if (cmd === 'apply') {
      let root = '';
      if (flags.dir !== undefined && flags.init) {
        root = requireNonEmptyDir(flags);
        if (!hasSpecProject(root)) {
          initDatabase(root);
          if (!flags['no-git']) ensureGitRepo(root);
        }
      } else {
        root = resolveRoot(flags);
      }
      recordActiveRepo(root);

      if (flags.file !== undefined && !String(flags.file).trim()) {
        throw new Error('参数 -f/--file 不能为空');
      }
      const fileSpec = flags.file !== undefined ? String(flags.file) : sub || '-';
      let rawJson = '';
      if (fileSpec === '-') {
        rawJson = await readStdinUtf8();
        if (!rawJson.trim()) {
          throw new Error('spec apply 未读取到 JSON 内容（请通过 -f <file.json> 或标准输入管道传入）');
        }
      } else {
        const absFile = path.resolve(fileSpec);
        if (!fs.existsSync(absFile)) {
          throw new Error(`批量图谱文件不存在: ${fileSpec}`);
        }
        rawJson = fs.readFileSync(absFile, 'utf8');
      }

      let parsedBatch;
      try {
        parsedBatch = JSON.parse(rawJson);
      } catch (e) {
        throw new Error(`spec apply JSON 解析失败: ${e.message}`);
      }

      const res = applySpecBatch(root, parsedBatch);
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        const c = res.applied_counts;
        console.log(
          `✅ 已原子应用产品图谱：模块 ${c.modules} · 界面 ${c.screens} · 功能 ${c.features} · 状态流 ${c.flows} · 问题 ${c.questions}（已结清 ${c.resolved_questions}）｜ can_code=${res.can_code}`
        );
      }
      return 0;
    }

    const root = resolveRoot(flags);
    recordActiveRepo(root);

    if (cmd === 'status') {
      const st = computeStatus(root, { focus: Boolean(flags.focus) });
      if (flags.json) console.log(JSON.stringify(st, null, 2));
      else printStatusText(st);
      return 0;
    }

    if (cmd === 'charter') {
      const hasSetFlags =
        flags.goal !== undefined ||
        flags.form !== undefined ||
        flags.note !== undefined ||
        flags['form-note'] !== undefined ||
        flags.tone !== undefined ||
        flags.style !== undefined ||
        flags['non-goals'] !== undefined ||
        flags['non-goal'] !== undefined ||
        flags.redlines !== undefined;

      if (sub === 'set' || (!sub && hasSetFlags)) {
        const noteVal =
          flags.note ?? flags['form-note'] ?? flags.tone ?? flags.style;
        const nonGoalsVal =
          flags['non-goals'] ?? flags['non-goal'] ?? flags.redlines;
        const res = setCharter(root, {
          goal: flags.goal,
          form: flags.form,
          form_note: noteVal,
          non_goals: splitNonGoals(nonGoalsVal),
        });
        if (flags.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(
            `✅ 已更新产品总纲 [${res.form ? res.form.toUpperCase() : '未定形态'}]：${res.goal || '(未设目标)'}${res.is_locked ? '（边界已锁定）' : '（⚠️ 仍有总纲项待填）'}`
          );
        }
        return 0;
      }

      if (sub === 'clear') {
        const res = clearCharter(root);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log('已清空产品总纲');
        return 0;
      }

      if (!sub || sub === 'show') {
        const st = computeStatus(root, { includeGit: false });
        if (flags.json) {
          console.log(
            JSON.stringify(
              { charter: st.charter, charter_warnings: st.charter_warnings },
              null,
              2
            )
          );
        } else {
          const c = st.charter;
          console.log(`目标 (goal): ${c.goal || '(未填写)'}`);
          console.log(
            `形态 (form): ${c.form || '(未填写)'}${c.form_note ? ` — ${c.form_note}` : ''}`
          );
          console.log(
            `不做红线 (non_goals): ${c.non_goals.length ? c.non_goals.join(' ｜ ') : '(未填写)'}`
          );
          for (const w of st.charter_warnings) console.log(`⚠️ ${w}`);
        }
        return 0;
      }

      throw new Error('用法: spec charter <set|show|clear> ...');
    }

    if (cmd === 'screen') {
      if (sub === 'set') {
        const id = rest[0];
        const res = upsertScreen(root, {
          id,
          title: flags.title,
          responsibility: flags.resp ?? flags.responsibility ?? flags.desc,
          layout: flags.layout,
          prototype: flags.prototype ?? flags.proto,
          figma_url: flags.figma ?? flags['figma-url'],
          features: splitCsv(flags.features ?? flags.feats),
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(
            `${res.created ? '已新增' : '已更新'}界面(screen) ${res.id}: ${res.title}${res.prototype ? ` [原型: ${res.prototype}]` : ''}${res.figma_url ? ` [Figma: ${res.figma_url}]` : ''}`
          );
        }
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeScreen(root, id, { force: Boolean(flags.force) });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(
            `已删除界面 ${res.removed}${res.removed_features.length ? `（级联移除功能: ${res.removed_features.join(', ')}）` : ''}`
          );
        }
        return 0;
      }
      if (sub === 'ls' || !sub) {
        const st = computeStatus(root, { includeGit: false });
        const list = st.screens || [];
        if (flags.json) console.log(JSON.stringify(list, null, 2));
        else if (list.length === 0) console.log('暂无界面(screen)节点');
        else {
          for (const s of list) {
            console.log(
              `🖥️ ${s.id} [screen] ${s.title} (active ${s.green_count}/${s.active_count} 绿)${s.responsibility ? ` — ${s.responsibility}` : ''}${s.prototype ? ` | 原型: ${s.prototype}` : ''}${s.figma_url ? ` | Figma: ${s.figma_url}` : ''} | 功能: [${s.feature_ids.join(', ')}]`
            );
          }
        }
        return 0;
      }
      throw new Error('用法: spec screen <set|rm|ls> ...');
    }

    if (cmd === 'mod' || cmd === 'module') {
      if (sub === 'set') {
        const id = rest[0];
        const res = upsertModule(root, {
          id,
          title: flags.title,
          kind: flags.kind,
          responsibility: flags.resp ?? flags.responsibility ?? flags.desc,
          layout: flags.layout,
          prototype: flags.prototype ?? flags.proto,
          figma_url: flags.figma ?? flags['figma-url'],
          features: splitCsv(flags.features ?? flags.feats),
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(
            `${res.created ? '已新增' : '已更新'}一级${res.kind === 'screen' ? '界面(screen)' : '模块(module)'} ${res.id}: ${res.title}${res.prototype ? ` [原型: ${res.prototype}]` : ''}`
          );
        }
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeModule(root, id, { force: Boolean(flags.force) });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(
            `已删除模块 ${res.removed}${res.removed_features.length ? `（级联移除功能: ${res.removed_features.join(', ')}）` : ''}`
          );
        }
        return 0;
      }
      if (sub === 'ls' || !sub) {
        const st = computeStatus(root, { includeGit: false });
        const filterKind = flags.kind;
        const list = filterKind
          ? st.modules.filter((m) => m.kind === filterKind)
          : st.modules;
        if (flags.json) console.log(JSON.stringify(list, null, 2));
        else if (list.length === 0) console.log('暂无一级模块/界面节点');
        else {
          for (const m of list) {
            const icon = m.kind === 'screen' ? '🖥️' : '📦';
            console.log(
              `${icon} ${m.id} [${m.kind}] ${m.title} (active ${m.green_count}/${m.active_count} 绿)${m.responsibility ? ` — ${m.responsibility}` : ''}${m.prototype ? ` | 原型: ${m.prototype}` : ''}`
            );
          }
        }
        return 0;
      }
      throw new Error('用法: spec mod <set|rm|ls> ...');
    }

    if (cmd === 'feat' || cmd === 'feature') {
      if (sub === 'set') {
        const id = rest[0];
        const res = upsertFeature(root, {
          id,
          parent_id: flags.parent ?? flags.module ?? flags.mod,
          title: flags.title,
          rule: flags.rule,
          doc: flags.doc,
          deps: splitCsv(flags.deps),
          plan: flags.plan,
          verify_cmd: flags.verify ?? flags['verify-cmd'] ?? flags.test,
          files: flags.files,
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(
            `${res.created ? '已新增' : '已更新'}功能 ${res.id} [归属 ${res.parent_id} · ${res.plan}]: ${res.title}`
          );
        }
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeFeature(root, id);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已删除功能 ${res.removed}`);
        return 0;
      }
      if (sub === 'ls' || !sub) {
        const st = computeStatus(root);
        let list = st.features;
        const parentFilter = flags.parent ?? flags.module ?? flags.mod;
        if (parentFilter) list = list.filter((f) => f.parent_id === String(parentFilter));
        if (flags.plan) list = list.filter((f) => f.plan === String(flags.plan));
        if (flags.json) console.log(JSON.stringify(list, null, 2));
        else printStatusText({ ...st, features: list });
        return 0;
      }
      throw new Error('用法: spec feat <set|rm|ls> ...');
    }

    if (cmd === 'flow') {
      if (sub === 'set') {
        const id = rest[0];
        const isTerminalFlag = flags['no-terminal']
          ? false
          : flags.terminal || flags.final
            ? true
            : undefined;
        const res = upsertFlow(root, {
          id,
          scene: flags.scene ?? flags.entity,
          from_state: flags.from,
          to_state: flags.to,
          trigger_event: flags.when,
          features: splitCsv(flags.features ?? flags.feats ?? flags.reqs),
          is_terminal: isTerminalFlag,
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(
            `${res.created ? '已新增' : '已更新'}状态流转 ${res.id} [${res.scene}]: ${res.from_state} -> ${res.to_state}${res.is_terminal ? ' (终态)' : ''}`
          );
        }
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeFlow(root, id);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已删除状态流转 ${res.removed}`);
        return 0;
      }
      if (sub === 'ls' || !sub) {
        const st = computeStatus(root, { includeGit: false });
        const list = flags.scene
          ? st.flows.filter((f) => f.scene === String(flags.scene))
          : st.flows;
        if (flags.json) {
          console.log(JSON.stringify(list, null, 2));
        } else if (list.length === 0) {
          console.log('暂无业务状态流转记录（无状态工具允许为空）');
        } else {
          for (const fl of list) {
            console.log(
              `🔄 ${fl.id} [${fl.scene}] ${fl.from_state} ──(${fl.trigger_event || '触发'})──▶ ${fl.to_state}${fl.is_terminal ? '[终态]' : ''}  (承接功能: ${fl.features.join(', ') || '⚠️无'})`
            );
          }
          if (st.flow_warnings.length > 0) {
            console.log('\n⚠️ 状态闭环元约束提示:');
            for (const w of st.flow_warnings) console.log(`  - ${w.message}`);
          }
        }
        return 0;
      }
      throw new Error('用法: spec flow <set|rm|ls> ...');
    }

    if (cmd === 'q') {
      if (sub === 'add') {
        const id = rest[0];
        const res = addQuestion(root, {
          id,
          ask: flags.ask,
          blocks: splitCsv(flags.blocks) || [],
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else {
          console.log(`已登记未决问题 ${res.id} (阻塞: ${res.blocks.join(', ') || '全局'})`);
        }
        return 0;
      }
      if (sub === 'resolve') {
        const id = rest[0];
        const res = resolveQuestion(root, id, flags.answer || '');
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已结清问题 ${res.id}`);
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeQuestion(root, id);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已删除问题 ${res.removed}`);
        return 0;
      }
      if (sub === 'ls' || !sub) {
        const st = computeStatus(root);
        const list = flags.all ? st.questions : st.open_questions;
        if (flags.json) console.log(JSON.stringify(list, null, 2));
        else if (list.length === 0) console.log('无未决问题');
        else {
          for (const q of list) {
            console.log(
              `${q.status === 'open' ? '🟡' : '✅'} ${q.id} [${q.blocks.join(', ') || '全局'}] ${q.ask}${q.answer ? ` => ${q.answer}` : ''}`
            );
          }
        }
        return 0;
      }
      throw new Error('用法: spec q <add|resolve|rm|ls> ...');
    }

    if (cmd === 'doc' || cmd === 'prd') {
      if (flags.out !== undefined && !String(flags.out).trim()) {
        throw new Error('参数 -o/--out 不能为空');
      }
      const outPath = flags.out !== undefined ? String(flags.out) : '';
      const res = exportPrdDocument(root, { outPath });
      recordActiveRepo(root);
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (outPath) {
        console.log(`✅ 已反向生成结构化 PRD 文档 -> ${res.prd_path} (${res.char_count} 字符)`);
      } else {
        process.stdout.write(res.markdown);
      }
      return 0;
    }

    if (cmd === 'comment' || cmd === 'comments') {
      if (sub === 'add') {
        const text = flags.text ?? flags.comment ?? flags.message ?? rest.join(' ');
        const res = addReviewComment(root, {
          id: flags.id || '',
          target_id: flags.target ?? flags['target-id'] ?? '',
          section_ref: flags.section ?? flags['section-ref'] ?? '',
          selection: flags.quote ?? flags.selection ?? '',
          comment: text,
        });
        recordActiveRepo(root);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已记录审阅批注 ${res.id} [${res.section_ref || res.target_id || 'PRD'}]`);
        return 0;
      }
      if (sub === 'resolve') {
        const target = rest[0] || (flags.all ? 'all' : 'all');
        const res = resolveReviewComment(root, target);
        recordActiveRepo(root);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else if (res.resolved_all) console.log(`已将 ${res.count} 条待处理批注标记为已处理`);
        else console.log(`已处理批注 ${res.id}`);
        return 0;
      }
      if (sub === 'rm' || sub === 'remove') {
        const res = removeReviewComment(root, rest[0]);
        recordActiveRepo(root);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已删除批注 ${res.removed}`);
        return 0;
      }
      if (sub === 'clear') {
        const res = clearReviewComments(root, { onlyResolved: Boolean(flags.resolved) });
        recordActiveRepo(root);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已清理 ${res.removed_count} 条批注记录`);
        return 0;
      }
      if (sub === 'ls' || !sub) {
        const list = listReviewComments(root, { includeResolved: Boolean(flags.all) });
        if (flags.json) {
          console.log(JSON.stringify(list, null, 2));
        } else if (list.length === 0) {
          console.log('暂无待处理的文档审阅批注');
        } else {
          for (const c of list) {
            const ref = c.section_ref || c.target_id || 'PRD';
            const quote = c.selection ? ` 「${c.selection}」` : '';
            console.log(
              `${c.status === 'open' ? '📌' : '✅'} ${c.id} [${ref}]${quote} => ${c.comment}`
            );
          }
        }
        return 0;
      }
      throw new Error('用法: spec comment <add|ls|resolve|rm|clear> ...');
    }

    if (cmd === 'export' || (cmd === 'pack' && sub === 'export')) {
      const positionalArg = cmd === 'pack' ? rest[0] : sub;
      const looksLikePath =
        positionalArg &&
        (/\.json$/i.test(positionalArg) ||
          positionalArg.includes('/') ||
          positionalArg.includes('\\'));
      const flagMods = splitCsv(flags.module ?? flags.modules ?? flags.mod) || [];
      const flagScreens = splitCsv(flags.screen ?? flags.screens) || [];
      const posMods = positionalArg && !looksLikePath ? splitCsv(positionalArg) || [] : [];
      const modIds = Array.from(new Set([...flagMods, ...posMods]));

      if (flags.out !== undefined && !String(flags.out).trim()) {
        throw new Error('参数 -o/--out 不能为空');
      }
      let outFile = flags.out !== undefined
        ? String(flags.out)
        : looksLikePath
          ? String(positionalArg)
          : '';
      if (!outFile && !flags.json) {
        const allRequested = [...modIds, ...flagScreens];
        const baseName =
          allRequested.length === 1
            ? allRequested[0]
            : allRequested.length > 1
              ? 'subtree'
              : 'project';
        outFile = `${baseName}.spec-pack.json`;
      }

      const res = exportSpecPack(root, {
        moduleIds: modIds,
        screenIds: flagScreens,
        outPath: outFile,
      });
      if (flags.json) {
        console.log(JSON.stringify(outFile ? res : res.pack, null, 2));
      } else {
        console.log(
          `✅ 已导出纯净子树包 (${res.summary.scope}) -> ${res.out_path}\n   包含：模块 ${res.summary.modules} 个 · 界面 ${res.summary.screens} 个 · 功能规则 ${res.summary.features} 项 · 状态流转 ${res.summary.flows} 条 · 问题模板 ${res.summary.questions} 项`
        );
        if (res.dropped_external_deps.length > 0) {
          console.log(
            `   ℹ️ 已自动剥离 ${res.dropped_external_deps.length} 条跨子树外部依赖：${res.dropped_external_deps.map((d) => `${d.feature_id}->${d.dropped_dep_id}`).join(', ')}`
          );
        }
      }
      return 0;
    }

    if (cmd === 'verify') {
      const targetId = sub || null;
      const res = verifyFeatures(root, { targetId, all: Boolean(flags.all) });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.verified_count === 0) {
        console.log('没有需要验证的本波 active 功能（均已落地跑绿）。');
      } else {
        for (const r of res.results) {
          const dedupNote = r.deduplicated
            ? `复用 ${r.shared_with} 同命令结果, exit ${r.exit_code}`
            : `${r.duration_ms}ms, exit ${r.exit_code}`;
          console.log(`${r.passed ? '✅' : '🔴'} ${r.id} ${r.title} (${dedupNote})`);
          if (!r.passed && !r.deduplicated && r.output_excerpt) {
            console.log(`   ${r.output_excerpt.replace(/\n/g, '\n   ')}`);
          }
        }
        if (res.deduplicated_count > 0) {
          console.log(
            `⚡ 命令自动合并去重：验证 ${res.verified_count} 项功能，仅实际执行 ${res.unique_commands_run} 条唯一命令（省去 ${res.deduplicated_count} 次重复构建/测试）`
          );
        }
        if (res.can_commit) {
          console.log(
            '\n✨ 本波全部 active 功能均已跑绿！现在可运行 `spec commit -m "..."` 保存波次存档（later/cut 节点不阻塞提交）。'
          );
        }
      }
      return res.all_passed ? 0 : 1;
    }

    if (cmd === 'commit') {
      if (flags.message !== undefined && !String(flags.message).trim()) {
        throw new Error('参数 -m/--message 不能为空');
      }
      const msg = flags.message ?? sub ?? '';
      const res = commitWave(root, {
        message: msg,
        allowWarnings: Boolean(flags['allow-warnings']),
      });
      if (res.blocked_by_warnings) {
        throw new Error(res.note);
      }
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.committed) {
        console.log(`✅ 已创建波次绿灯存档 [${res.commit_sha}]: ${res.message}`);
      } else {
        console.log(`ℹ️ ${res.note} (当前 HEAD: ${res.commit_sha || '无'})`);
      }
      return 0;
    }

    if (cmd === 'db') {
      if (flags.table === true || (flags.table !== undefined && !String(flags.table).trim())) {
        throw new Error('参数 --table 缺少数据表名称');
      }
      const info = inspectDatabaseTables(root);
      if (flags.table) {
        const tableExists = info.tables.some((t) => t.name === String(flags.table));
        if (!tableExists) {
          const validTables = info.tables.map((t) => t.name).join(', ');
          throw new Error(`未知数据表 "${flags.table}"（可选表：${validTables}）`);
        }
      }
      const filtered = flags.table
        ? info.tables.filter((t) => t.name === String(flags.table))
        : info.tables;
      if (flags.json) {
        console.log(JSON.stringify({ db_path: info.db_path, tables: filtered }, null, 2));
      } else {
        console.log(`SQLite 数据库路径: ${info.db_path}\n`);
        for (const t of filtered) {
          console.log(`=== 表 ${t.name} (${t.row_count} 行) ===`);
          console.log(
            `列定义: ${t.columns.map((c) => `${c.name}:${c.type}${c.pk ? '[PK]' : ''}`).join(', ')}`
          );
          for (const row of t.rows.slice(0, 20)) {
            console.log(`  ${JSON.stringify(row)}`);
          }
          if (t.rows.length > 20) console.log(`  ... 其余 ${t.rows.length - 20} 行已省略`);
          console.log('');
        }
      }
      return 0;
    }

    if (cmd === 'ui') {
      let port = 4310;
      if (flags.port !== undefined) {
        const rawPort = String(flags.port).trim();
        if (!/^\d+$/.test(rawPort)) {
          throw new Error(`无效端口号 --port "${flags.port}"（应为 0–65535 整数）`);
        }
        port = Number(rawPort);
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
          throw new Error(`无效端口号 --port "${flags.port}"（应为 0–65535 整数）`);
        }
      }
      const srv = await startUiServer(root, port);
      console.log(`spec v${VERSION} 四视图工作台已启动: http://127.0.0.1:${srv.port}`);
      console.log('按 Ctrl+C 退出。');
      await new Promise((resolve) => {
        process.on('SIGINT', async () => {
          await srv.close();
          resolve();
        });
        process.on('SIGTERM', async () => {
          await srv.close();
          resolve();
        });
      });
      return 0;
    }

    throw new Error(`未知命令: ${cmd}（运行 spec --help 查看用法）`);
  } catch (err) {
    if (flags.json) {
      console.error(JSON.stringify({ error: err.message }));
    } else {
      console.error(`错误: ${err.message}`);
    }
    return 1;
  }
}
