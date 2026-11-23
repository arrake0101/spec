import path from 'node:path';
import { findRepoRoot, initDatabase, inspectDatabaseTables } from './db.mjs';
import {
  addQuestion,
  commitWave,
  computeStatus,
  removeFlow,
  removeReq,
  resolveQuestion,
  upsertFlow,
  upsertReq,
  verifyReqs,
  writeSnapshot,
} from './engine.mjs';
import { ensureGitRepo } from './git.mjs';
import { recordActiveRepo } from './registry.mjs';
import { installSkill, SKILL_MD } from './skills.mjs';
import { startUiServer } from './server.mjs';

const VERSION = '0.4.0';

const HELP_TEXT = `spec v${VERSION} — SQLite 需求图谱 · 六视图工作台 · 自动 Git 存档

用法:
  spec init [--pi] [--claude] [--agents] [--no-git] [--dir <path>]
  spec status [--focus] [--json]
  spec req set <id> --title <标题> [--module <模块>] [--step <"1.旅程步骤">] [--tier <mvp|v1|v2|cut>] [--rule <规则例子>] [--deps R1,R2] [--files a.ts,b.ts] [--test <命令>]
  spec req rm <id>
  spec req ls [--json]
  spec flow set <id> --from <原状态> --to <新状态> [--scene <功能场景>] [--when <触发条件>] [--reqs R1,R2]
  spec flow rm <id>
  spec flow ls [--json]
  spec q add <id> --ask <问题> [--blocks R1,R2]
  spec q resolve <id> [--answer <结论>]
  spec q ls [--all] [--json]
  spec verify [<id>] [--all] [--json]
  spec commit [-m <提交说明>] [--json]
  spec db [--table <reqs|req_deps|questions|verifications|flows>] [--json]
  spec ui [--port 4310]
  spec skill install [<pi|claude|agents>] [--target <pi|claude|agents>]
  spec skill show
`;

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === '-m') {
      flags.message = argv[++i] || '';
    } else if (token === '-h') {
      flags.help = true;
    } else if (token === '-v') {
      flags.version = true;
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

function splitCsv(val) {
  if (val === undefined) return undefined;
  if (val === true || val === '') return [];
  return String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function resolveRoot(flags) {
  if (flags.dir) return path.resolve(String(flags.dir));
  const found = findRepoRoot(process.cwd());
  if (!found) {
    throw new Error('当前目录及上级目录未初始化 .spec/state.db，请先运行：spec init');
  }
  return found;
}

const STATE_ICON = {
  green: '✅',
  question: '🟡',
  waiting: '🔒',
  ready: '🎯',
  building: '⚡',
  stale: '🟠',
  failed: '🔴',
  cut: '✂️',
};

function printStatusText(st) {
  const s = st.summary;
  const gitStr = st.git?.enabled ? ` ｜ 📦 Git 存档 ${st.git.total_commits} 次` : '';
  console.log(`spec (${st.repo_root})`);
  console.log(
    `有效 ${s.active_total} ｜ ✅ 已落地 ${s.green} ｜ 🟡 待拍板 ${s.question} ｜ 🔒 等前置 ${s.waiting} ｜ 🎯 就绪 ${s.ready} ｜ ⚡ 建造中 ${s.building} ｜ 🟠 需重验 ${s.stale} ｜ 🔴 失败 ${s.failed}${s.cut > 0 ? ` ｜ ✂️ 延后 ${s.cut}` : ''}${gitStr}`
  );
  console.log(
    st.can_code
      ? `编码许可: ✅ 允许（当前可推进: ${st.next_ready.join(', ') || '无'}）｜ 存档就绪: ${st.can_commit ? '✅ 可执行 spec commit' : '⏳ 待全部跑绿'}`
      : `编码许可: ⛔ 暂停（${st.code_block_reason}）`
  );

  if (st.broken_warnings.length > 0) {
    console.log('\n⚠️ 依赖/版本切刀告警:');
    for (const w of st.broken_warnings) console.log(`  - ${w}`);
  }

  if (st.open_questions.length > 0) {
    console.log('\n未决问题:');
    for (const q of st.open_questions) {
      console.log(`  🟡 ${q.id} [阻塞: ${q.blocks.join(', ') || '全局'}] ${q.ask}`);
    }
  }

  console.log('\n需求列表:');
  if (st.reqs.length === 0) {
    console.log('  (空)');
  } else {
    for (const r of st.reqs) {
      const depsStr = r.deps.length ? ` <- [${r.deps.join(', ')}]` : '';
      const waitStr = r.state === 'waiting' && r.waiting_on.length ? ` (等 ${r.waiting_on.join(', ')})` : '';
      const reason = r.stale_reason ? ` (${r.stale_reason})` : '';
      console.log(`  ${STATE_ICON[r.state]} ${r.id} [${r.module}|${r.tier}] ${r.title}${depsStr}${waitStr}${reason}`);
    }
  }
}

export async function runCli(argv) {
  const { positionals, flags } = parseArgs(argv);

  if (flags.version) {
    console.log(VERSION);
    return 0;
  }
  if (flags.help || positionals.length === 0) {
    console.log(HELP_TEXT);
    return 0;
  }

  const [cmd, sub, ...rest] = positionals;

  try {
    if (cmd === 'init') {
      const root = flags.dir ? path.resolve(String(flags.dir)) : process.cwd();
      const dbPath = initDatabase(root);
      const snapPath = writeSnapshot(root);
      recordActiveRepo(root);
      const gitInfo = flags['no-git'] ? { git_initialized: false, git_enabled: false } : ensureGitRepo(root);
      const installed = [];
      if (flags.pi) installed.push(installSkill(root, 'pi'));
      if (flags.claude) installed.push(installSkill(root, 'claude'));
      if (flags.agents) installed.push(installSkill(root, 'agents'));

      if (flags.json) {
        console.log(JSON.stringify({ db_path: dbPath, snapshot_path: snapPath, ...gitInfo, installed_skills: installed }, null, 2));
      } else {
        console.log(`已初始化状态库: ${dbPath}`);
        console.log(`已生成可读快照: ${snapPath}`);
        if (gitInfo.git_initialized) console.log('已自动初始化 Git 仓库与 .gitignore');
        for (const p of installed) console.log(`已安装 Agent Skill: ${p}`);
      }
      return 0;
    }

    if (cmd === 'skill') {
      if (sub === 'show') {
        console.log(SKILL_MD);
        return 0;
      }
      if (sub === 'install') {
        const root = flags.dir ? path.resolve(String(flags.dir)) : findRepoRoot(process.cwd()) || process.cwd();
        const target = String(flags.target || rest[0] || 'pi');
        const dest = installSkill(root, target);
        console.log(`已安装 ${target} Skill: ${dest}`);
        return 0;
      }
      throw new Error('用法: spec skill show | spec skill install [<pi|claude|agents>]');
    }

    const root = resolveRoot(flags);
    recordActiveRepo(root);

    if (cmd === 'status') {
      const st = computeStatus(root, { focus: Boolean(flags.focus) });
      if (flags.json) console.log(JSON.stringify(st, null, 2));
      else printStatusText(st);
      return 0;
    }

    if (cmd === 'req') {
      if (sub === 'set') {
        const id = rest[0];
        const res = upsertReq(root, {
          id,
          title: flags.title,
          module: flags.module,
          step: flags.step,
          tier: flags.tier,
          rule: flags.rule,
          deps: splitCsv(flags.deps),
          files: splitCsv(flags.files),
          test_cmd: flags.test,
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`${res.created ? '已新增' : '已更新'}需求 ${res.id} [${res.module} · ${res.tier}]: ${res.title}`);
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeReq(root, id);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已删除需求 ${res.removed}`);
        return 0;
      }
      if (sub === 'ls') {
        const st = computeStatus(root);
        if (flags.json) console.log(JSON.stringify(st.reqs, null, 2));
        else printStatusText(st);
        return 0;
      }
      throw new Error('用法: spec req <set|rm|ls> ...');
    }

    if (cmd === 'flow') {
      if (sub === 'set') {
        const id = rest[0];
        const res = upsertFlow(root, {
          id,
          scene: flags.scene,
          entity: flags.entity,
          from_state: flags.from,
          to_state: flags.to,
          trigger_event: flags.when,
          reqs: splitCsv(flags.reqs),
        });
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`${res.created ? '已新增' : '已更新'}状态流转 ${res.id} [${res.scene}]: ${res.from_state} -> ${res.to_state}`);
        return 0;
      }
      if (sub === 'rm') {
        const id = rest[0];
        const res = removeFlow(root, id);
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已删除状态流转 ${res.removed}`);
        return 0;
      }
      if (sub === 'ls') {
        const st = computeStatus(root);
        if (flags.json) console.log(JSON.stringify(st.flows, null, 2));
        else if (st.flows.length === 0) console.log('暂无业务状态流转记录');
        else {
          for (const f of st.flows) {
            console.log(`🔄 ${f.id} [${f.entity}] ${f.from_state} ──(${f.trigger_event || '触发'})──▶ ${f.to_state}  (需求: ${f.reqs.join(', ') || '无'})`);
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
        else console.log(`已登记未决问题 ${res.id} (阻塞: ${res.blocks.join(', ') || '全局'})`);
        return 0;
      }
      if (sub === 'resolve') {
        const id = rest[0];
        const res = resolveQuestion(root, id, flags.answer || '');
        if (flags.json) console.log(JSON.stringify(res, null, 2));
        else console.log(`已结清问题 ${res.id}`);
        return 0;
      }
      if (sub === 'ls') {
        const st = computeStatus(root);
        const list = flags.all ? st.questions : st.open_questions;
        if (flags.json) console.log(JSON.stringify(list, null, 2));
        else if (list.length === 0) console.log('无未决问题');
        else {
          for (const q of list) {
            console.log(`${q.status === 'open' ? '🟡' : '✅'} ${q.id} [${q.blocks.join(', ') || '全局'}] ${q.ask}${q.answer ? ` => ${q.answer}` : ''}`);
          }
        }
        return 0;
      }
      throw new Error('用法: spec q <add|resolve|ls> ...');
    }

    if (cmd === 'verify') {
      const targetId = sub || null;
      const res = verifyReqs(root, { targetId, all: Boolean(flags.all) });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        if (res.verified_count === 0) {
          console.log('没有需要验证的需求（所有有效需求均已落地跑绿）。');
        } else {
          for (const r of res.results) {
            console.log(`${r.passed ? '✅' : '🔴'} ${r.id} ${r.title} (${r.duration_ms}ms, exit ${r.exit_code})`);
            if (!r.passed && r.output_excerpt) console.log(`   ${r.output_excerpt.replace(/\n/g, '\n   ')}`);
          }
          if (res.can_commit) {
            console.log('\n✨ 全部有效需求均已落地！现在可运行 `spec commit -m "..."` 自动保存 Git 存档。');
          }
        }
      }
      return res.all_passed ? 0 : 1;
    }

    if (cmd === 'commit') {
      const msg = flags.message || sub || '';
      const res = commitWave(root, { message: msg });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.committed) {
        console.log(`✅ 已创建 Git 绿灯存档 [${res.commit_sha}]: ${res.message}`);
      } else {
        console.log(`ℹ️ ${res.note} (当前 HEAD: ${res.commit_sha || '无'})`);
      }
      return 0;
    }

    if (cmd === 'db') {
      const info = inspectDatabaseTables(root);
      const filtered = flags.table ? info.tables.filter((t) => t.name === flags.table) : info.tables;
      if (flags.json) {
        console.log(JSON.stringify({ db_path: info.db_path, tables: filtered }, null, 2));
      } else {
        console.log(`SQLite 数据库路径: ${info.db_path}\n`);
        for (const t of filtered) {
          console.log(`=== 表 ${t.name} (${t.row_count} 行) ===`);
          console.log(`列定义: ${t.columns.map((c) => `${c.name}:${c.type}${c.pk ? '[PK]' : ''}`).join(', ')}`);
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
      const port = flags.port ? Number(flags.port) : 4310;
      const srv = await startUiServer(root, port);
      console.log(`spec 六视图工作台已启动: http://127.0.0.1:${srv.port}`);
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
