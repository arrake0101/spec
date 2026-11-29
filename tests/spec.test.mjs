import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, it } from 'node:test';
import {
  hasTable,
  hydrateFromSnapshotIfMissingDb,
  initDatabase,
  inspectDatabaseTables,
} from '../src/db.mjs';
import {
  addQuestion,
  applySpecBatch,
  commitWave,
  computeStatus,
  discoverScreenVariants,
  exportSpecPack,
  importSpecPack,
  removeModule,
  removeScreen,
  resolveQuestion,
  setCharter,
  upsertFeature,
  upsertFlow,
  upsertModule,
  upsertScreen,
  verifyFeatures,
} from '../src/engine.mjs';
import { buildExportPackPayload, readPrototypePayload, startUiServer } from '../src/server.mjs';
import {
  dedupeRepoPaths,
  isEphemeralTempPath,
  recordActiveRepo,
  resolveTargetRepo,
} from '../src/registry.mjs';
import { getSkillReferences, SKILL_MD } from '../src/skills.mjs';
import { runCli } from '../src/cli.mjs';
import { runUiCheck, startLocalStaticServer } from '../src/ui-check.mjs';

const PLUGIN_ROOT = 'C:/Users/Arrake/.gemini/config/plugins/spec';
const PLUGIN_GATE_SCRIPT = `${PLUGIN_ROOT}/hooks/spec-gate.mjs`;
const SPEC_BIN = path.resolve(import.meta.dirname, '..', 'bin', 'spec.mjs');
const tempDirs = [];

function makeTempDir(prefix = 'spec-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeDiskFile(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

function invokeSpecGate(mode, payload) {
  const res = spawnSync(process.execPath, [PLUGIN_GATE_SCRIPT, mode], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `spec-gate exited ${res.status}: ${res.stderr}`);
  return JSON.parse(res.stdout || '{}');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('spec 1.0 — Four-Block PRD + Prototype Gate + Verify Deduplication + Wave Commit + Subtree Fork', () => {
  it('enforces Charter meta-constraints, Module/Screen -> Feature tree, verify_cmd dedup, and non-blocking later/cut wave commits', async () => {
    const dir = makeTempDir();
    const initCode = await runCli(['init', '--agents', '--dir', dir, '--json']);
    assert.equal(initCode, 0);
    assert.equal(fs.existsSync(path.join(dir, 'AGENTS.md')), true);

    // 1. Empty project: coding blocked & Charter unlocked warning emitted
    let st = computeStatus(dir);
    assert.equal(st.can_code, false);
    assert.equal(st.charter.is_locked, false);
    assert.equal(st.charter_warnings.length, 1);
    assert.match(st.charter_warnings[0], /边界未锁定/);

    // Partial charter still warns about missing fields
    setCharter(dir, { goal: '轻量级 SSH 节点体检工作台' });
    st = computeStatus(dir);
    assert.equal(st.charter.is_locked, false);
    assert.equal(st.charter_warnings.length, 1);
    assert.match(st.charter_warnings[0], /产品形态/);

    // Lock full charter
    setCharter(dir, {
      form: 'desktop: 1280x800 亮色双栏零溢出',
      non_goals: ['不做多租户SaaS', '不做移动端适配'],
    });
    st = computeStatus(dir);
    assert.equal(st.charter.form, 'desktop');
    assert.equal(st.charter.form_note, '1280x800 亮色双栏零溢出');
    assert.equal(st.charter.is_locked, true);
    assert.equal(st.charter_warnings.length, 0);

    // 2. Reject deprecated --files and req command
    upsertModule(dir, {
      id: 'M1',
      kind: 'module',
      title: '凭据加密模块',
      responsibility: '本地 AES-GCM 凭据加密存取',
    });
    upsertModule(dir, {
      id: 'S1',
      kind: 'screen',
      title: '主机开荒工作台',
      responsibility: '商家文本提取复核与白盒体检',
      layout: '左导航 + 中部提取表单 + 右侧步骤抽屉',
      prototype: 'workbench.html',
    });

    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_BAD',
          parent_id: 'M1',
          title: '手填文件报错',
          files: ['src/foo.ts'],
          verify_cmd: 'echo ok',
        }),
      /移除手填 --files/
    );

    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_NO_VERIFY',
          parent_id: 'M1',
          title: '缺少验收命令报错',
          plan: 'active',
        }),
      /必须提供客观可执行验收命令/
    );

    assert.throws(
      () =>
        upsertModule(dir, {
          id: 'S_TRAVERSAL',
          kind: 'screen',
          title: '非法原型路径',
          prototype: '../../outside.html',
        }),
      /禁止路径穿越/
    );

    // 3. Create active, later, and cut features sharing identical verify_cmd
    const counterFile = path.join(dir, 'verify-runs.txt').replace(/\\/g, '/');
    const sharedVerifyCmd = `node -e "const fs=require('fs'); const p='${counterFile}'; const n=fs.existsSync(p)?Number(fs.readFileSync(p,'utf8')):0; fs.writeFileSync(p,String(n+1));"`;

    upsertFeature(dir, {
      id: 'F1',
      parent_id: 'M1',
      title: 'AES-GCM 凭据入库',
      rule: '仅在确认保存时加密落库',
      plan: 'active',
      verify_cmd: sharedVerifyCmd,
    });
    upsertFeature(dir, {
      id: 'F2',
      parent_id: 'S1',
      title: '商家文本非22端口提取',
      rule: '解析 ssh root@host -p 42370 提取端口 42370',
      deps: ['F1'],
      plan: 'active',
      verify_cmd: sharedVerifyCmd,
    });
    upsertFeature(dir, {
      id: 'F3',
      parent_id: 'S1',
      title: '提取结果人工复核显隐掩码',
      rule: '密码默认掩码，点击切换显隐',
      deps: ['F2'],
      plan: 'active',
      verify_cmd: `  ${sharedVerifyCmd}  `,
    });
    upsertFeature(dir, {
      id: 'F4',
      parent_id: 'S1',
      title: '批量 CSV 导出报表',
      rule: '后续波次支持导出体检汇总',
      deps: ['F2'],
      plan: 'later',
      // No verify_cmd required for `later`!
    });
    upsertFeature(dir, {
      id: 'F5',
      parent_id: 'M1',
      title: '云端同步备份',
      plan: 'cut',
      verify_cmd: 'node -e "process.exit(1)"',
    });

    // Cycle check
    assert.throws(
      () => upsertFeature(dir, { id: 'F1', deps: ['F3'] }),
      /依赖存在循环/
    );

    // Stateful desktop app with Screen S1 + 3 active features requires closed Flow before coding/committing
    st = computeStatus(dir, { includeGit: false });
    assert.equal(
      st.flow_warnings.some((w) => w.kind === 'missing_stateful_flows'),
      true
    );
    upsertFlow(dir, {
      id: 'FL1',
      scene: '主机开荒体检',
      from_state: '待提取',
      to_state: '体检完成',
      trigger_event: '复核并执行白盒体检',
      features: ['F2', 'F3'],
      is_terminal: true,
    });

    // 4. Question blocking Screen S1 blocks both F2 and F3 (and sets can_code = false)
    addQuestion(dir, {
      id: 'Q1',
      ask: '工作台默认主题？(A) 亮色优先 (B) 纯暗色',
      blocks: ['S1'],
    });
    st = computeStatus(dir);
    assert.equal(st.can_code, false);
    assert.equal(st.features.find((f) => f.id === 'F1').state, 'ready');
    assert.equal(st.features.find((f) => f.id === 'F2').state, 'question');
    assert.equal(st.features.find((f) => f.id === 'F3').state, 'question');
    assert.equal(st.features.find((f) => f.id === 'F4').state, 'later');
    assert.equal(st.features.find((f) => f.id === 'F5').state, 'cut');

    // Test spec-gate PreToolUse hook while Q1 is open (`can_code = false`):
    // (a) Writing .spec/prototypes/workbench.html MUST be allowed before formal coding!
    const protoAbs = path.join(dir, '.spec', 'prototypes', 'workbench.html');
    const gateProto = invokeSpecGate('pre-tool', {
      workspacePaths: [dir],
      toolCall: { args: { Path: protoAbs } },
    });
    assert.equal(gateProto.decision, 'allow');
    writeDiskFile(dir, '.spec/prototypes/workbench.html', '<!doctype html><h1>Workbench Prototype</h1>');

    // (b) Writing .spec/snapshot.json manually MUST be denied!
    const gateSnap = invokeSpecGate('pre-tool', {
      workspacePaths: [dir],
      toolCall: { args: { Path: path.join(dir, '.spec', 'snapshot.json') } },
    });
    assert.equal(gateSnap.decision, 'deny');

    // (c) Writing business code src/app.js while Q1 is open MUST be denied!
    const gateCodeBlocked = invokeSpecGate('pre-tool', {
      workspacePaths: [dir],
      toolCall: { args: { Path: path.join(dir, 'src', 'app.js') } },
    });
    assert.equal(gateCodeBlocked.decision, 'deny');

    // Resolve Q1 -> coding unlocked!
    resolveQuestion(dir, 'Q1', 'A 亮色优先');
    const gateCodeAllowed = invokeSpecGate('pre-tool', {
      workspacePaths: [dir],
      toolCall: { args: { Path: path.join(dir, 'src', 'app.js') } },
    });
    assert.equal(gateCodeAllowed.decision, 'allow');
    writeDiskFile(dir, 'src/app.js', 'export const ok = true;\n');

    // 5. Verify deduplication: 3 active features share `sharedVerifyCmd` -> executes ONLY ONCE!
    const vRes = verifyFeatures(dir);
    assert.equal(vRes.all_passed, true);
    assert.equal(vRes.verified_count, 3);
    assert.equal(vRes.unique_commands_run, 1);
    assert.equal(vRes.deduplicated_count, 2);
    assert.equal(fs.readFileSync(counterFile, 'utf8'), '1');
    assert.equal(vRes.can_commit, true);

    // 6. Wave 1 commit succeeds even though F4 is `later` (unverified) and F5 is `cut`!
    const c1 = commitWave(dir, { message: '完成凭据入库与提取复核首波闭环' });
    assert.equal(c1.committed, true);
    assert.deepEqual(c1.wave_decisions, ['Q1']);
    assert.deepEqual(c1.added_modules, ['M1', 'S1']);
    assert.deepEqual(c1.added_features, ['F1', 'F2', 'F3', 'F4', 'F5']);

    // 7. Wave 2: Promote F4 from `later` -> `active` + add Q2 -> commit Wave 2
    upsertFeature(dir, {
      id: 'F4',
      plan: 'active',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    addQuestion(dir, {
      id: 'Q2',
      ask: 'CSV 编码格式？(A) UTF-8 BOM (B) 纯 UTF-8',
      blocks: ['F4'],
    });

    st = computeStatus(dir);
    assert.equal(st.can_code, false);
    assert.equal(st.can_commit, false);
    assert.deepEqual(st.git.uncommitted_question_ids, ['Q2']);

    resolveQuestion(dir, 'Q2', 'A UTF-8 BOM');
    writeDiskFile(dir, 'src/csv.js', 'export const csv = () => "\\uFEFFid,name";\n');
    const v2 = verifyFeatures(dir);
    assert.equal(v2.all_passed, true);
    assert.equal(v2.verified_count, 1); // Only F4 needed verification!

    const c2 = commitWave(dir, { message: '第二波完成 CSV 报表导出' });
    assert.equal(c2.committed, true);
    assert.deepEqual(c2.wave_decisions, ['Q2']);
    assert.deepEqual(c2.updated_features, ['F4']);

    st = computeStatus(dir);
    assert.equal(st.git.total_commits, 2);
    assert.deepEqual(st.git.commits[0].decision_ids, ['Q2']);
    assert.deepEqual(st.git.commits[1].decision_ids, ['Q1']);
  });

  it('validates Flow meta-constraints (dead-end non-terminal states, islands, and unbacked edges)', () => {
    const dir = makeTempDir('spec-flows-');
    initDatabase(dir);
    setCharter(dir, {
      goal: '订单流转测试',
      form: 'web',
      non_goals: ['不做跨境结算'],
    });
    upsertModule(dir, { id: 'M_ORD', title: '订单引擎' });
    upsertFeature(dir, {
      id: 'F_CREATE',
      parent_id: 'M_ORD',
      title: '创建订单',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(dir, {
      id: 'F_CUT',
      parent_id: 'M_ORD',
      title: '已砍掉催付',
      plan: 'cut',
    });

    // Case 1: Half-drawn flow `draft -> validating` (non-terminal dead end!) + unbacked edge `FL_UNBACKED`
    upsertFlow(dir, {
      id: 'FL1',
      scene: '订单支付',
      from_state: 'draft',
      to_state: 'validating',
      trigger_event: '提交校验',
      features: ['F_CREATE'],
    });
    upsertFlow(dir, {
      id: 'FL2',
      scene: '订单支付',
      from_state: 'validating',
      to_state: 'paying',
      trigger_event: '风控通过',
      features: ['F_CUT'], // Only bound to a `cut` feature -> unbacked!
    });

    let st = computeStatus(dir, { includeGit: false });
    assert.equal(
      st.flow_warnings.some((w) => w.kind === 'dead_end' && w.state === 'paying'),
      true,
      'Expected dead_end warning on non-terminal sink state `paying`'
    );
    assert.equal(
      st.flow_warnings.some((w) => w.kind === 'unbacked_edge' && w.flow_id === 'FL2'),
      true,
      'Expected unbacked_edge warning when bound only to cut feature'
    );

    // Fix FL2 feature binding and add terminal edge `paying -> paid --terminal`
    upsertFlow(dir, {
      id: 'FL2',
      features: ['F_CREATE'],
    });
    upsertFlow(dir, {
      id: 'FL3',
      scene: '订单支付',
      from_state: 'paying',
      to_state: 'paid_custom_state',
      trigger_event: '回调成功',
      features: ['F_CREATE'],
      is_terminal: true,
    });

    // Also add a resident toggle cycle (`unmuted <-> muted`) -> should NOT trigger dead-end false positives!
    upsertFlow(dir, {
      id: 'FL_MUTE_1',
      scene: '静音切换',
      from_state: 'unmuted',
      to_state: 'muted',
      trigger_event: '点击静音',
      features: ['F_CREATE'],
    });
    upsertFlow(dir, {
      id: 'FL_MUTE_2',
      scene: '静音切换',
      from_state: 'muted',
      to_state: 'unmuted',
      trigger_event: '取消静音',
      features: ['F_CREATE'],
    });

    st = computeStatus(dir, { includeGit: false });
    assert.deepEqual(st.flow_warnings, []);
  });

  it('exports clean subtree .spec-pack.json and forks with prefix remapping & conflict protection', async () => {
    const srcDir = makeTempDir('spec-src-');
    initDatabase(srcDir);
    setCharter(srcDir, {
      goal: '源项目总纲',
      form: 'web',
      non_goals: ['不做客户端'],
    });
    upsertModule(srcDir, { id: 'CORE', title: '底层存储' });
    upsertModule(srcDir, {
      id: 'AUTH',
      kind: 'screen',
      title: '登录认证页',
      responsibility: '邮箱验证码登录与会话管理',
      layout: '居中卡片表单',
      prototype: '.spec/prototypes/login.html',
    });

    upsertFeature(srcDir, {
      id: 'C1',
      parent_id: 'CORE',
      title: '数据库连接池',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(srcDir, {
      id: 'A1',
      parent_id: 'AUTH',
      title: '发送验证码',
      deps: ['C1'], // External dependency outside AUTH subtree!
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(srcDir, {
      id: 'A2',
      parent_id: 'AUTH',
      title: '验证码校验登录',
      deps: ['A1'], // Internal dependency within AUTH subtree!
      verify_cmd: 'node -e "process.exit(0)"',
    });

    upsertFlow(srcDir, {
      id: 'FL_AUTH',
      scene: '登录闭环',
      from_state: 'logged_out',
      to_state: 'authenticated',
      trigger_event: '验证码通过',
      features: ['A1', 'A2', 'C1'],
      is_terminal: true,
    });
    addQuestion(srcDir, {
      id: 'Q_AUTH',
      ask: '验证码有效期？(A) 5分钟 (B) 10分钟',
      blocks: ['AUTH', 'A1'],
    });
    resolveQuestion(srcDir, 'Q_AUTH', 'A 5分钟');
    verifyFeatures(srcDir);

    const packPath = path.join(srcDir, 'auth.spec-pack.json');
    const exp = exportSpecPack(srcDir, { moduleIds: ['AUTH'], outPath: packPath });
    assert.equal(fs.existsSync(packPath), true);
    assert.equal(exp.pack.scope, 'subtree');
    assert.equal(exp.pack.charter, null);
    assert.deepEqual(
      exp.pack.modules.map((m) => m.id),
      ['AUTH']
    );
    assert.deepEqual(
      exp.pack.features.map((f) => f.id),
      ['A1', 'A2']
    );
    // External dep C1 stripped cleanly, internal dep A1 preserved
    assert.deepEqual(exp.pack.features.find((f) => f.id === 'A1').deps, []);
    assert.deepEqual(exp.pack.features.find((f) => f.id === 'A2').deps, ['A1']);
    assert.equal(exp.dropped_external_deps.length, 1);
    // Flow features filtered to AUTH features only, and zero verification/files leaked
    assert.deepEqual(exp.pack.flows[0].features, ['A1', 'A2']);
    assert.equal('verifications' in exp.pack, false);
    assert.equal('files' in exp.pack.features[0], false);
    assert.equal(exp.pack.questions[0].prior_answer, 'A 5分钟');

    // Target Project 1: Already has `AUTH` -> importing without prefix fails atomically with conflict message!
    const dstDir = makeTempDir('spec-dst-');
    initDatabase(dstDir);
    upsertModule(dstDir, { id: 'AUTH', title: '已有同名模块' });

    assert.throws(
      () => importSpecPack(dstDir, packPath),
      /导入冲突.*--prefix/
    );

    // Importing WITH `--prefix IAM` succeeds and reopens question template for re-decision!
    const imp = importSpecPack(dstDir, packPath, { prefix: 'IAM' });
    assert.equal(imp.imported, true);
    assert.deepEqual(imp.imported_modules, ['IAM_AUTH']);
    assert.deepEqual(imp.imported_features, ['IAM_A1', 'IAM_A2']);

    const dstSt = computeStatus(dstDir, { includeGit: false });
    assert.deepEqual(dstSt.features.find((f) => f.id === 'IAM_A2').deps, ['IAM_A1']);
    assert.equal(dstSt.open_questions.length, 1);
    assert.equal(dstSt.open_questions[0].id, 'IAM_Q_AUTH');
    assert.equal(dstSt.can_code, false);

    // Target Project 2: CLI `spec fork` into brand-new directory with `--keep-answers`
    const forkDir = path.join(makeTempDir('spec-fork-parent-'), 'new-project');
    const forkCode = await runCli([
      'fork',
      packPath,
      '--dir',
      forkDir,
      '--keep-answers',
      '--json',
    ]);
    assert.equal(forkCode, 0);
    let forkSt = computeStatus(forkDir, { includeGit: false });
    assert.equal(forkSt.open_questions.length, 0);
    // Subtree pack omits Charter (`charter: null`), so hardened Charter gate blocks coding until Charter is locked
    assert.equal(forkSt.charter.is_locked, false);
    assert.equal(forkSt.can_code, false);
    setCharter(forkDir, {
      goal: '独立认证子项目',
      form: 'web',
      non_goals: ['不做SSO企业目录'],
    });
    forkSt = computeStatus(forkDir, { includeGit: false });
    assert.equal(forkSt.can_code, true);

    // Module removal safety: cannot remove AUTH in srcDir without --force, succeeds with --force
    assert.throws(() => removeModule(srcDir, 'AUTH'), /无法删除模块 AUTH/);
    const rmRes = removeModule(srcDir, 'AUTH', { force: true });
    assert.deepEqual(rmRes.removed_features, ['A1', 'A2']);
  });

  it('hydrates v4 snapshot when state.db is missing, preserves legacy DBs read-only, and serves /api/prototype securely', async () => {
    // Part A: Snapshot v4 hydration
    const snapDir = makeTempDir('spec-snap-');
    initDatabase(snapDir);
    setCharter(snapDir, {
      goal: '快照恢复验证',
      form: 'cli',
      non_goals: ['不做GUI'],
    });
    upsertModule(snapDir, {
      id: 'S_PROTO',
      kind: 'screen',
      title: '原型页',
      layout: '单栏居中',
      prototype: '.spec/prototypes/demo.html',
    });
    upsertModule(snapDir, {
      id: 'S_OVERLAY',
      kind: 'screen',
      title: '状态覆盖层',
      layout: '全屏半透明遮罩居中卡片',
      prototype: '.spec/prototypes/overlay.html',
    });
    upsertFeature(snapDir, {
      id: 'F_SNAP',
      parent_id: 'S_PROTO',
      title: '快照功能',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    writeDiskFile(snapDir, '.spec/prototypes/demo.html', '<main>Hello Prototype</main>');
    writeDiskFile(
      snapDir,
      '.spec/prototypes/overlay.html',
      '<section id="overlay">Overlay State Card</section>'
    );

    // Delete state.db* to simulate fresh `git clone`
    for (const f of fs.readdirSync(path.join(snapDir, '.spec'))) {
      if (f.startsWith('state.db')) {
        fs.rmSync(path.join(snapDir, '.spec', f), { force: true });
      }
    }
    assert.equal(fs.existsSync(path.join(snapDir, '.spec', 'state.db')), false);

    // Read-only computeStatus works from snapshot.json WITHOUT recreating state.db on disk!
    const roSt = computeStatus(snapDir, { includeGit: false });
    assert.equal(roSt.charter.goal, '快照恢复验证');
    assert.equal(roSt.features[0].id, 'F_SNAP');
    assert.equal(fs.existsSync(path.join(snapDir, '.spec', 'state.db')), false);

    // Part B: Legacy DB read-only non-mutation + write migration + HTTP /api/prototype security
    const legacyDir = makeTempDir('spec-legacy-');
    fs.mkdirSync(path.join(legacyDir, '.spec'), { recursive: true });
    const legacyDbPath = path.join(legacyDir, '.spec', 'state.db');
    const legacyDb = new DatabaseSync(legacyDbPath);
    legacyDb.exec(`
      CREATE TABLE reqs (id TEXT PRIMARY KEY, title TEXT NOT NULL, module TEXT NOT NULL DEFAULT 'render', step TEXT NOT NULL DEFAULT '1.渲染', tier TEXT NOT NULL DEFAULT 'mvp', rule TEXT NOT NULL DEFAULT '', files_json TEXT NOT NULL DEFAULT '[]', test_cmd TEXT NOT NULL DEFAULT '', req_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
      CREATE TABLE req_deps (req_id TEXT NOT NULL, dep_id TEXT NOT NULL, PRIMARY KEY (req_id, dep_id)) STRICT;
      CREATE TABLE questions (id TEXT PRIMARY KEY, ask TEXT NOT NULL, blocks_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'open', answer TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, resolved_at TEXT) STRICT;
      CREATE TABLE verifications (req_id TEXT PRIMARY KEY, req_hash TEXT NOT NULL, file_hashes_json TEXT NOT NULL DEFAULT '{}', command TEXT NOT NULL, exit_code INTEGER NOT NULL, passed INTEGER NOT NULL, output_excerpt TEXT NOT NULL DEFAULT '', verified_at TEXT NOT NULL) STRICT;
    `);
    legacyDb
      .prepare('INSERT INTO reqs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        'R1',
        '旧版渲染需求',
        'render',
        '1.渲染',
        'mvp',
        '规则描述',
        '["src/render/canvas.ts"]',
        'echo ok',
        'legacy_hash_1',
        '2026-01-01T00:00:00Z',
        '2026-01-01T00:00:00Z'
      );
    legacyDb
      .prepare('INSERT INTO verifications VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        'R1',
        'legacy_hash_1',
        '{}',
        'echo ok',
        0,
        1,
        '\u001b[32m✓ passed\u001b[39m',
        '2026-01-01T00:00:00Z'
      );
    legacyDb.close();

    // Read-only status on legacy DB must NOT drop `reqs` table!
    const legRo = computeStatus(legacyDir, { includeGit: false });
    assert.equal(legRo.is_legacy, true);
    assert.equal(legRo.modules[0].id, 'render');
    assert.equal(legRo.features[0].id, 'R1');
    assert.equal(legRo.features[0].state, 'green');
    assert.equal(legRo.features[0].last_verify.output_excerpt, '✓ passed');

    const checkLegacyUntouched = new DatabaseSync(legacyDbPath, { readOnly: true });
    assert.equal(hasTable(checkLegacyUntouched, 'reqs'), true);
    assert.equal(hasTable(checkLegacyUntouched, 'features'), false);
    checkLegacyUntouched.close();

    // Explicit initDatabase migrates legacy DB cleanly to v1.0 while keeping R1 green!
    initDatabase(legacyDir);
    const legUpgraded = computeStatus(legacyDir, { includeGit: false });
    assert.equal(legUpgraded.is_legacy, false);
    assert.equal(legUpgraded.features[0].state, 'green');
    const dbDump = inspectDatabaseTables(legacyDir);
    assert.deepEqual(
      dbDump.tables.map((t) => t.name),
      [
        'charter',
        'modules',
        'screens',
        'features',
        'feature_deps',
        'screen_features',
        'flows',
        'questions',
        'review_comments',
        'verifications',
      ]
    );

    // Part C: UI Server + /api/prototype + classic IIFE bundle verification
    const srv = await startUiServer(snapDir, 0);
    try {
      const stateRes = await fetch(`http://127.0.0.1:${srv.port}/api/state`);
      assert.equal(stateRes.status, 200);
      const stJson = await stateRes.json();
      assert.equal(stJson.modules[0].id, 'S_PROTO');
      assert.equal(stJson.modules[0].prototype_exists, true);
      assert.equal(stJson.modules[1].id, 'S_OVERLAY');
      assert.equal(stJson.modules[1].prototype_exists, true);

      // Valid prototype JSON + multi-screen distinct prototype switching + raw HTML fetch
      const protoJsonRes = await fetch(
        `http://127.0.0.1:${srv.port}/api/prototype?path=.spec/prototypes/demo.html`
      );
      assert.equal(protoJsonRes.status, 200);
      const protoJson = await protoJsonRes.json();
      assert.equal(protoJson.exists, true);
      assert.equal(protoJson.path, '.spec/prototypes/demo.html');
      assert.match(protoJson.content, /Hello Prototype/);
      assert.doesNotMatch(protoJson.content, /Overlay State Card/);

      const overlayJsonRes = await fetch(
        `http://127.0.0.1:${srv.port}/api/prototype?repo=${encodeURIComponent(snapDir)}&path=.spec/prototypes/overlay.html`
      );
      assert.equal(overlayJsonRes.status, 200);
      const overlayJson = await overlayJsonRes.json();
      assert.equal(overlayJson.exists, true);
      assert.equal(overlayJson.path, '.spec/prototypes/overlay.html');
      assert.match(overlayJson.content, /Overlay State Card/);
      assert.doesNotMatch(overlayJson.content, /Hello Prototype/);

      const protoRawRes = await fetch(
        `http://127.0.0.1:${srv.port}/api/prototype?path=demo.html&raw=1`
      );
      assert.equal(protoRawRes.status, 200);
      const rawCsp = protoRawRes.headers.get('content-security-policy') || '';
      assert.match(rawCsp, /sandbox allow-scripts allow-forms/);
      assert.match(rawCsp, /https:/);
      assert.match(rawCsp, /connect-src 'none'/);
      assert.match(await protoRawRes.text(), /Hello Prototype/);

      // Path traversal & .spec/state.db access MUST be blocked with 403!
      const travRes = await fetch(
        `http://127.0.0.1:${srv.port}/api/prototype?path=../../package.json`
      );
      assert.equal(travRes.status, 403);

      const dbLeakRes = await fetch(
        `http://127.0.0.1:${srv.port}/api/prototype?path=.spec/snapshot.json`
      );
      assert.equal(dbLeakRes.status, 403);

      // Classic IIFE index.html + CSS/JS bundle check (no type="module", no crossorigin)
      const htmlRes = await fetch(`http://127.0.0.1:${srv.port}/`);
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.equal(htmlText.includes('type="module"'), false);
      assert.equal(htmlText.includes('crossorigin'), false);
      assert.equal(htmlText.includes('/assets/app.js'), true);
      assert.equal(htmlText.includes('/assets/app.css'), true);

      const jsRes = await fetch(`http://127.0.0.1:${srv.port}/assets/app.js`);
      assert.equal(jsRes.status, 200);
      assert.equal((await jsRes.text()).length > 1000, true);

      const cssRes = await fetch(`http://127.0.0.1:${srv.port}/assets/app.css`);
      assert.equal(cssRes.status, 200);
      const cssText = await cssRes.text();
      assert.equal(cssText.length > 1000, true);
      assert.match(cssText, /isolation:\s*isolate/);
    } finally {
      await srv.close();
    }
  });

  it('handles failed deduplicated verify commands, upstream stale propagation, and full CLI subcommands', async () => {
    const dir = makeTempDir('spec-cli-e2e-');
    assert.equal(await runCli(['init', '--dir', dir, '--no-git', '--json']), 0);
    assert.equal(
      await runCli([
        'charter',
        'set',
        '--dir',
        dir,
        '--goal',
        'CLI 全链路自检',
        '--form',
        'cli',
        '--note',
        '纯终端零依赖',
        '--non-goals',
        '不做Web后台;不做云存储',
        '--json',
      ]),
      0
    );
    assert.equal(
      await runCli([
        'mod',
        'set',
        'M_CORE',
        '--dir',
        dir,
        '--title',
        '核心解析器',
        '--resp',
        '参数与规则解析',
        '--json',
      ]),
      0
    );

    const failCounter = path.join(dir, 'fail-count.txt').replace(/\\/g, '/');
    const failCmd = `node -e "const fs=require('fs'); const p='${failCounter}'; const n=fs.existsSync(p)?Number(fs.readFileSync(p,'utf8')):0; fs.writeFileSync(p,String(n+1)); process.exit(2);"`;

    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_BASE',
        '--dir',
        dir,
        '--parent',
        'M_CORE',
        '--title',
        '基础词法解析',
        '--rule',
        '-p 42370 等负数/短横线开头参数也能正常解析',
        '--verify',
        failCmd,
        '--json',
      ]),
      0
    );
    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_DOWN',
        '--dir',
        dir,
        '--parent',
        'M_CORE',
        '--title',
        '语法树组装',
        '--deps',
        'F_BASE',
        '--verify',
        failCmd,
        '--json',
      ]),
      0
    );

    // Verify failing shared command runs ONCE and exits non-zero (1), marking both failed
    const failExit = await runCli(['verify', '--dir', dir, '--json']);
    assert.equal(failExit, 1);
    assert.equal(fs.readFileSync(failCounter, 'utf8'), '1');

    let st = computeStatus(dir, { includeGit: false });
    assert.equal(st.features.find((f) => f.id === 'F_BASE').state, 'failed');
    assert.equal(st.features.find((f) => f.id === 'F_DOWN').state, 'failed');
    assert.equal(st.can_commit, false);

    // Fix verify_cmd to pass -> both become green
    upsertFeature(dir, { id: 'F_BASE', verify_cmd: 'node -e "process.exit(0)"' });
    upsertFeature(dir, { id: 'F_DOWN', verify_cmd: 'node -e "process.exit(0)"' });
    assert.equal(await runCli(['verify', '--dir', dir, '--json']), 0);
    st = computeStatus(dir, { includeGit: false });
    assert.equal(st.features.find((f) => f.id === 'F_BASE').state, 'green');
    assert.equal(st.features.find((f) => f.id === 'F_DOWN').state, 'green');

    // Mutating upstream F_BASE rule turns F_BASE `stale` AND propagates `stale` to downstream F_DOWN!
    upsertFeature(dir, { id: 'F_BASE', rule: '更新后的规则说明' });
    st = computeStatus(dir, { includeGit: false });
    assert.equal(st.features.find((f) => f.id === 'F_BASE').state, 'stale');
    assert.equal(st.features.find((f) => f.id === 'F_DOWN').state, 'stale');
    assert.match(st.features.find((f) => f.id === 'F_DOWN').stale_reason, /F_BASE/);

    // Deprecated `spec req` returns exit code 1 with migration hint
    assert.equal(await runCli(['req', 'ls', '--dir', dir, '--json']), 1);
  });

  it('migrates legacy DB seamlessly during direct verifyFeatures, handles waiting->ready unlock, positional export, and global pack questions', async () => {
    // 1. Direct verifyFeatures on an unmigrated legacy v0.x DB (without calling initDatabase first)
    const legDir = makeTempDir('spec-direct-verify-leg-');
    fs.mkdirSync(path.join(legDir, '.spec'), { recursive: true });
    const ldb = new DatabaseSync(path.join(legDir, '.spec', 'state.db'));
    ldb.exec(`
      CREATE TABLE reqs (id TEXT PRIMARY KEY, title TEXT NOT NULL, module TEXT NOT NULL DEFAULT 'core', step TEXT NOT NULL DEFAULT '1', tier TEXT NOT NULL DEFAULT 'mvp', rule TEXT NOT NULL DEFAULT '', files_json TEXT NOT NULL DEFAULT '[]', test_cmd TEXT NOT NULL DEFAULT '', req_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
      CREATE TABLE req_deps (req_id TEXT NOT NULL, dep_id TEXT NOT NULL, PRIMARY KEY (req_id, dep_id)) STRICT;
      CREATE TABLE questions (id TEXT PRIMARY KEY, ask TEXT NOT NULL, blocks_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'open', answer TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, resolved_at TEXT) STRICT;
      CREATE TABLE verifications (req_id TEXT PRIMARY KEY, req_hash TEXT NOT NULL, file_hashes_json TEXT NOT NULL DEFAULT '{}', command TEXT NOT NULL, exit_code INTEGER NOT NULL, passed INTEGER NOT NULL, output_excerpt TEXT NOT NULL DEFAULT '', verified_at TEXT NOT NULL) STRICT;
    `);
    ldb
      .prepare('INSERT INTO reqs VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(
        'R1',
        '旧功能直接验证',
        'core',
        '1',
        'mvp',
        '规则',
        '[]',
        'node -e "process.exit(0)"',
        'legacy_pre_v1_hash',
        '2026-01-01T00:00:00Z',
        '2026-01-01T00:00:00Z'
      );
    ldb.close();

    const directV = verifyFeatures(legDir);
    assert.equal(directV.all_passed, true);
    // Migrated v1.0 DB has empty Charter, so hardened gate keeps can_commit=false until Charter is locked
    assert.equal(directV.can_commit, false);
    setCharter(legDir, {
      goal: '迁移后补全产品总纲',
      form: 'cli',
      non_goals: ['不做GUI'],
    });
    const directSt = computeStatus(legDir, { includeGit: false });
    assert.equal(directSt.features[0].state, 'green');
    assert.equal(directSt.can_commit, true);

    // 2. Module -> Screen promotion on --layout/--prototype & explicit --kind module rejection
    const dir = makeTempDir('spec-edge-');
    await runCli(['init', '--dir', dir, '--json']);
    upsertModule(dir, { id: 'S_PROMO', title: '初始未标screen' });
    assert.equal(computeStatus(dir, { includeGit: false }).modules[0].kind, 'module');

    const promoted = upsertModule(dir, {
      id: 'S_PROMO',
      layout: '左树右表',
      prototype: 'promo.html',
    });
    assert.equal(promoted.kind, 'screen');
    assert.equal(promoted.layout, '左树右表');
    assert.equal(promoted.prototype, '.spec/prototypes/promo.html');

    assert.throws(
      () =>
        upsertModule(dir, {
          id: 'M_STRICT',
          kind: 'module',
          title: '纯后台',
          layout: '非法分栏',
        }),
      /不支持 --layout 或 --prototype/
    );

    // 3. Upstream waiting -> single-target verify -> downstream unlocks to ready; manual git commit resilience
    upsertModule(dir, { id: 'M_PAY', title: '支付模块' });
    upsertFeature(dir, {
      id: 'P1',
      parent_id: 'M_PAY',
      title: '支付下单',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(dir, {
      id: 'P2',
      parent_id: 'M_PAY',
      title: '支付回调',
      deps: ['P1'],
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(dir, {
      id: 'P3',
      parent_id: 'S_PROMO',
      title: '对账导出',
      plan: 'later',
    });

    let st = computeStatus(dir, { includeGit: false });
    assert.equal(st.features.find((f) => f.id === 'P1').state, 'ready');
    assert.equal(st.features.find((f) => f.id === 'P2').state, 'waiting');
    assert.deepEqual(st.features.find((f) => f.id === 'P2').waiting_on, ['P1']);

    verifyFeatures(dir, { targetId: 'P1' });
    st = computeStatus(dir, { includeGit: false });
    assert.equal(st.features.find((f) => f.id === 'P1').state, 'green');
    assert.equal(st.features.find((f) => f.id === 'P2').state, 'ready');

    verifyFeatures(dir);
    writeDiskFile(dir, 'src/pay.js', 'export const ok = 1;\n');
    // Without Charter locked, default commitWave is blocked by warnings unless allowWarnings: true
    const blockedW1 = commitWave(dir, { message: 'Wave 1 pay' });
    assert.equal(blockedW1.committed, false);
    assert.equal(blockedW1.blocked_by_warnings, true);
    const w1 = commitWave(dir, { message: 'Wave 1 pay', allowWarnings: true });
    assert.equal(w1.committed, true);

    // Promote P3 later -> active, verify it, then make a manual non-spec git commit BEFORE spec commit
    upsertFeature(dir, { id: 'P3', plan: 'active', verify_cmd: 'node -e "process.exit(0)"' });
    verifyFeatures(dir, { targetId: 'P3' });
    writeDiskFile(dir, 'README.md', '# manual doc commit\n');
    spawnSync('git', ['add', 'README.md'], { cwd: dir });
    spawnSync('git', ['commit', '-m', 'docs: manual commit without trailers'], { cwd: dir });

    st = computeStatus(dir);
    assert.equal(
      st.features.find((f) => f.id === 'P3').in_current_wave,
      true,
      'Promoted feature P3 must remain in_current_wave despite manual git commit'
    );

    // 4. Positional `spec export M_PAY -o ...` exports ONLY M_PAY subtree (not full project!)
    const payPackPath = path.join(dir, 'pay-only.spec-pack.json');
    assert.equal(
      await runCli(['export', 'M_PAY', '-o', payPackPath, '--dir', dir, '--json']),
      0
    );
    const payPack = JSON.parse(fs.readFileSync(payPackPath, 'utf8'));
    assert.equal(payPack.scope, 'subtree');
    assert.deepEqual(
      payPack.modules.map((m) => m.id),
      ['M_PAY']
    );

    // 5. Importing a full pack with a global question (`blocks: []`) into a non-empty repo scopes blocks to imported modules!
    addQuestion(dir, { id: 'Q_GLOBAL', ask: '全局日志级别？' }); // blocks: []
    resolveQuestion(dir, 'Q_GLOBAL', 'info');
    const fullPackPath = path.join(dir, 'full.spec-pack.json');
    exportSpecPack(dir, { outPath: fullPackPath });

    const hostRepo = makeTempDir('spec-host-nonempty-');
    initDatabase(hostRepo);
    upsertModule(hostRepo, { id: 'EXISTING_MOD', title: '既有业务模块' });
    upsertFeature(hostRepo, {
      id: 'E1',
      parent_id: 'EXISTING_MOD',
      title: '既有功能',
      verify_cmd: 'node -e "process.exit(0)"',
    });

    importSpecPack(hostRepo, fullPackPath, { prefix: 'FORK' });
    const hostSt = computeStatus(hostRepo, { includeGit: false });
    // Existing feature E1 stays `ready` (not hijacked into `question` state by FORK_Q_GLOBAL!)
    assert.equal(hostSt.features.find((f) => f.id === 'E1').state, 'ready');
    assert.deepEqual(hostSt.open_questions[0].blocks, ['FORK_M_PAY', 'FORK_S_PROMO']);
  });

  it('inlines safe multi-file prototype assets (.css/.js/.svg), allows .css in spec-gate, and blocks directory junction escapes', () => {
    const dir = makeTempDir('spec-multifile-proto-');
    initDatabase(dir);
    upsertModule(dir, {
      id: 'S_MULTI',
      kind: 'screen',
      title: '多文件原型页',
      prototype: 'multi.html',
    });
    upsertModule(dir, {
      id: 'S_SVG',
      kind: 'screen',
      title: 'SVG 线框页',
      prototype: 'wire.svg',
    });

    // spec-gate allows writing .spec/prototypes/theme.css even while can_code = false!
    const cssGate = invokeSpecGate('pre-tool', {
      workspacePaths: [dir],
      toolCall: { args: { Path: path.join(dir, '.spec', 'prototypes', 'theme.css') } },
    });
    assert.equal(cssGate.decision, 'allow');

    writeDiskFile(dir, '.spec/prototypes/theme.css', 'body { background: rgb(240, 249, 255); }');
    writeDiskFile(dir, '.spec/prototypes/app.js', 'window.__PROTO_READY = 42;');
    writeDiskFile(
      dir,
      '.spec/prototypes/badge.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'
    );
    writeDiskFile(
      dir,
      '.spec/prototypes/multi.html',
      '<!doctype html><html><head><link rel="stylesheet" href="./theme.css"></head><body><img src="./badge.svg"><script src="./app.js"></script></body></html>'
    );
    writeDiskFile(
      dir,
      '.spec/prototypes/wire.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50"/></svg>'
    );

    const payload = readPrototypePayload(dir, '.spec/prototypes/multi.html');
    assert.equal(payload.exists, true);
    // Raw content stays untouched for source inspection
    assert.match(payload.content, /<link rel="stylesheet" href="\.\/theme\.css">/);
    // Rendered content inlines local CSS, JS, and SVG data URI for sandboxed srcDoc!
    assert.match(payload.rendered_content, /rgb\(240, 249, 255\)/);
    assert.match(payload.rendered_content, /window\.__PROTO_READY = 42/);
    assert.match(payload.rendered_content, /data:image\/svg\+xml;base64,/);

    const svgPayload = readPrototypePayload(dir, '.spec/prototypes/wire.svg');
    assert.match(svgPayload.rendered_content, /<!doctype html>.*<svg/s);

    // Block directory symlink/junction inside .spec/prototypes/ pointing outside!
    const outsideDir = makeTempDir('spec-outside-secret-');
    writeDiskFile(outsideDir, 'secret.html', '<h1>SECRET</h1>');
    const junctionPath = path.join(dir, '.spec', 'prototypes', 'escape_dir');
    fs.symlinkSync(
      outsideDir,
      junctionPath,
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    assert.throws(
      () => readPrototypePayload(dir, '.spec/prototypes/escape_dir/secret.html'),
      /安全拦截/
    );
    const gateEscape = invokeSpecGate('pre-tool', {
      workspacePaths: [dir],
      toolCall: { args: { Path: path.join(junctionPath, 'pwn.html') } },
    });
    assert.equal(gateEscape.decision, 'deny');

    // Windows case-insensitive path deduplication
    if (process.platform === 'win32') {
      const deduped = dedupeRepoPaths(['w:/project/routehelm', 'W:\\project\\routehelm']);
      assert.equal(deduped.length, 1);
    }
  });

  it('bundles tech-stack & ui-stack guides, distributes references/ across pi/claude/agents & Antigravity plugin, and serves spec skill ref before init', async () => {
    const normLf = (s) => String(s).replace(/\r\n/g, '\n').trim();

    // 1. Unit test getSkillReferences aliases, multi-select deduplication, and invalid topic errors
    const allRefs = getSkillReferences('all');
    assert.deepEqual(
      allRefs.map((r) => r.id),
      ['tech', 'ui']
    );
    assert.match(allRefs[0].content, /默认技术栈速查手册/);
    assert.match(allRefs[0].content, /\[ui-stack-guide\.md\]\(\.\/ui-stack-guide\.md\)/);
    assert.match(allRefs[1].content, /UI 选型速查手册/);
    assert.match(allRefs[1].content, /\.spec\/prototypes\/\*\.html/);

    assert.equal(getSkillReferences('references/tech-stack-guide.md')[0].id, 'tech');
    assert.equal(getSkillReferences('./references/ui-stack-guide.md')[0].id, 'ui');
    assert.equal(
      getSkillReferences('.agents/skills/spec/references/tech-stack-guide.md')[0].id,
      'tech'
    );
    assert.equal(
      getSkillReferences('skills/spec/references/ui-stack-guide.md')[0].id,
      'ui'
    );
    assert.equal(getSkillReferences('docs/tech-stack-guide.md')[0].id, 'tech');
    assert.deepEqual(
      getSkillReferences(['ui', 'tech', 'ui']).map((r) => r.id),
      ['tech', 'ui']
    );
    assert.deepEqual(
      getSkillReferences('tech,ui').map((r) => r.id),
      ['tech', 'ui']
    );
    assert.throws(() => getSkillReferences('nonexistent-guide'), /未知选型参考文档/);
    assert.throws(() => getSkillReferences(['tech', 'bogus']), /未知选型参考文档/);
    assert.throws(() => getSkillReferences(''), /未知选型参考文档/);
    assert.throws(() => getSkillReferences('   '), /未知选型参考文档/);
    assert.throws(
      () => getSkillReferences('arbitrary/folder/tech-stack-guide.md'),
      /未知选型参考文档/
    );

    // 2. Parity check against source docs (w:/project/agentinfra/docs/*.md) and Antigravity global plugin
    const upstreamDocsDir = 'w:/project/agentinfra/docs';
    if (fs.existsSync(upstreamDocsDir)) {
      for (const ref of allRefs) {
        const upstreamFile = path.join(upstreamDocsDir, ref.filename);
        if (fs.existsSync(upstreamFile)) {
          assert.equal(normLf(ref.content), normLf(fs.readFileSync(upstreamFile, 'utf8')));
        }
      }
    }

    const pluginSkillDir = path.join(PLUGIN_ROOT, 'skills', 'spec');
    if (fs.existsSync(pluginSkillDir)) {
      const pluginSkillMd = fs.readFileSync(path.join(pluginSkillDir, 'SKILL.md'), 'utf8');
      assert.match(pluginSkillMd, /\[references\/tech-stack-guide\.md\]\(references\/tech-stack-guide\.md\)/);
      assert.match(pluginSkillMd, /\[references\/ui-stack-guide\.md\]\(references\/ui-stack-guide\.md\)/);
      assert.equal(normLf(pluginSkillMd), normLf(SKILL_MD));

      for (const ref of allRefs) {
        const pluginRefPath = path.join(pluginSkillDir, 'references', ref.filename);
        assert.equal(fs.existsSync(pluginRefPath), true, `Missing plugin reference: ${pluginRefPath}`);
        assert.equal(normLf(fs.readFileSync(pluginRefPath, 'utf8')), normLf(ref.content));
      }

      const pluginRulesMd = fs.readFileSync(path.join(PLUGIN_ROOT, 'rules', 'AGENTS.md'), 'utf8');
      assert.match(pluginRulesMd, /精准触发边界（普通非 Spec 仓库零打扰）/);
      assert.match(pluginRulesMd, /references\/tech-stack-guide\.md/);
      assert.match(pluginRulesMd, /references\/ui-stack-guide\.md/);
    }

    // 3. `spec init --pi --claude --agents` installs SKILL.md + references/*.md + valid AGENTS.md links
    const projDir = makeTempDir('spec-refs-install-');
    writeDiskFile(projDir, '.pi/skills/specflow/SKILL.md', 'legacy');
    writeDiskFile(projDir, 'AGENTS.md', '# Custom Project Rules\n\nKeep this header.\n');

    const initExit = await runCli([
      'init',
      '--pi',
      '--claude',
      '--agents',
      '--no-git',
      '--dir',
      projDir,
      '--json',
    ]);
    assert.equal(initExit, 0);
    assert.equal(fs.existsSync(path.join(projDir, '.pi', 'skills', 'specflow')), false);

    for (const target of ['pi', 'claude', 'agents']) {
      const skillDir = path.join(projDir, `.${target}`, 'skills', 'spec');
      const skillMdPath = path.join(skillDir, 'SKILL.md');
      const techPath = path.join(skillDir, 'references', 'tech-stack-guide.md');
      const uiPath = path.join(skillDir, 'references', 'ui-stack-guide.md');
      assert.equal(fs.existsSync(skillMdPath), true);
      assert.equal(fs.existsSync(techPath), true);
      assert.equal(fs.existsSync(uiPath), true);
      assert.match(
        fs.readFileSync(skillMdPath, 'utf8'),
        /\[references\/tech-stack-guide\.md\]\(references\/tech-stack-guide\.md\)/
      );
      // Verify `./ui-stack-guide.md` link inside `tech-stack-guide.md` resolves cleanly
      assert.equal(fs.existsSync(path.resolve(path.dirname(techPath), './ui-stack-guide.md')), true);
    }

    let agentsMd = fs.readFileSync(path.join(projDir, 'AGENTS.md'), 'utf8');
    assert.match(agentsMd, /Keep this header\./);
    assert.match(agentsMd, /\.agents\/skills\/spec\/SKILL\.md/);
    assert.match(agentsMd, /\.agents\/skills\/spec\/references\/tech-stack-guide\.md/);
    assert.match(agentsMd, /\.agents\/skills\/spec\/references\/ui-stack-guide\.md/);

    // Re-running `spec skill install` supports positional, `--claude`, `--agents`, repeatable `--target`, and upgrades legacy skill dirs
    assert.equal(
      await runCli(['skill', 'install', 'claude', '--dir', projDir, '--json']),
      0
    );
    agentsMd = fs.readFileSync(path.join(projDir, 'AGENTS.md'), 'utf8');
    assert.equal(agentsMd.match(/<!-- spec:begin -->/g)?.length, 1);
    assert.match(agentsMd, /\.claude\/skills\/spec\/references\/tech-stack-guide\.md/);

    // Upgrade legacy project that had old `.agents/skills/spec/SKILL.md` WITHOUT `references/` via `--agents` boolean flag!
    const legacySkillRepo = makeTempDir('spec-legacy-skill-upgrade-');
    writeDiskFile(legacySkillRepo, '.agents/skills/spec/SKILL.md', '# old v0.x skill without refs\n');
    writeDiskFile(
      legacySkillRepo,
      'AGENTS.md',
      '# Team Conventions\n\n<!-- spec:begin -->\nold block\n<!-- spec:end -->\n\nFooter kept.\n'
    );
    assert.equal(
      await runCli(['skill', 'install', '--agents', '--dir', legacySkillRepo, '--json']),
      0
    );
    assert.equal(
      fs.existsSync(path.join(legacySkillRepo, '.agents', 'skills', 'spec', 'references', 'tech-stack-guide.md')),
      true
    );
    assert.equal(
      fs.existsSync(path.join(legacySkillRepo, '.agents', 'skills', 'spec', 'references', 'ui-stack-guide.md')),
      true
    );
    assert.equal(
      fs.existsSync(path.join(legacySkillRepo, '.pi', 'skills', 'spec', 'SKILL.md')),
      false,
      '`spec skill install --agents` must NOT mistakenly install into .pi!'
    );
    const upgradedAgentsMd = fs.readFileSync(path.join(legacySkillRepo, 'AGENTS.md'), 'utf8');
    assert.match(upgradedAgentsMd, /# Team Conventions/);
    assert.match(upgradedAgentsMd, /Footer kept\./);
    assert.match(upgradedAgentsMd, /\.agents\/skills\/spec\/references\/tech-stack-guide\.md/);

    assert.equal(await runCli(['skill', 'install', 'invalid-target', '--dir', projDir, '--json']), 1);
    assert.equal(await runCli(['skill', 'install', '--target', '--dir', projDir, '--json']), 1);

    // spec-gate allows skill reference meta files while still blocking premature business code edits (`can_code = false`)
    const skillRefAllow = invokeSpecGate('pre-tool', {
      workspacePaths: [projDir],
      toolCall: {
        args: {
          Path: path.join(projDir, '.agents', 'skills', 'spec', 'references', 'tech-stack-guide.md'),
        },
      },
    });
    assert.equal(skillRefAllow.decision, 'allow');

    const freshDeny = invokeSpecGate('pre-tool', {
      workspacePaths: [projDir],
      toolCall: { args: { Path: path.join(projDir, 'src', 'index.ts') } },
    });
    assert.equal(freshDeny.decision, 'deny');
    assert.match(freshDeny.reason, /tech-stack-guide\.md/);
    assert.match(freshDeny.reason, /ui-stack-guide\.md/);

    // spec-gate allows .spec/tokens.css while can_code=false, allows non-Spec workspaces when SPECFLOW_ROOT moves, and fails closed inside .spec/ repos
    const tokensAllow = invokeSpecGate('pre-tool', {
      workspacePaths: [projDir],
      toolCall: { args: { Path: path.join(projDir, '.spec', 'tokens.css') } },
    });
    assert.equal(tokensAllow.decision, 'allow');

    const nonSpecDir = makeTempDir('non-spec-plain-repo-');
    const movedEnv = { ...process.env, SPECFLOW_ROOT: path.join(nonSpecDir, 'missing-specflow') };
    const nonSpecGateRes = spawnSync(process.execPath, [PLUGIN_GATE_SCRIPT, 'pre-tool'], {
      input: JSON.stringify({
        workspacePaths: [nonSpecDir],
        toolCall: { args: { Path: path.join(nonSpecDir, 'src', 'plain.ts') } },
      }),
      encoding: 'utf8',
      env: movedEnv,
    });
    assert.equal(nonSpecGateRes.status, 0);
    assert.equal(JSON.parse(nonSpecGateRes.stdout).decision, 'allow');

    const failClosedRes = spawnSync(process.execPath, [PLUGIN_GATE_SCRIPT, 'pre-tool'], {
      input: JSON.stringify({
        workspacePaths: [projDir],
        toolCall: { args: { Path: path.join(projDir, 'src', 'blocked.ts') } },
      }),
      encoding: 'utf8',
      env: movedEnv,
    });
    assert.equal(failClosedRes.status, 0);
    assert.equal(JSON.parse(failClosedRes.stdout).decision, 'deny');

    // spec-gate stop hook reminds on stale > 0 even when executionNum > 2 (no execNum <= 2 cap)
    const fakeHome = makeTempDir('fake-home-stop-');
    setCharter(projDir, { goal: '门禁停止提醒验证', form: 'cli', non_goals: ['不做GUI'] });
    upsertModule(projDir, { id: 'M_STOP', title: '停止钩子模块' });
    upsertFeature(projDir, {
      id: 'F_STOP',
      parent_id: 'M_STOP',
      title: '测试Stale提醒',
      rule: 'v1',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    verifyFeatures(projDir);
    upsertFeature(projDir, { id: 'F_STOP', rule: 'v2-mutated' }); // now F_STOP is stale & can_code=true!
    writeDiskFile(
      fakeHome,
      '.gemini/spec-registry.json',
      JSON.stringify({ by_conversation: { 'conv-stop-test': projDir } })
    );
    const stopContinueRes = spawnSync(process.execPath, [PLUGIN_GATE_SCRIPT, 'stop'], {
      input: JSON.stringify({
        conversationId: 'conv-stop-test',
        terminationReason: 'NO_TOOL_CALL',
        executionNum: 5,
        workspacePaths: [projDir],
      }),
      encoding: 'utf8',
      env: { ...process.env, USERPROFILE: fakeHome, HOME: fakeHome },
    });
    assert.equal(stopContinueRes.status, 0);
    assert.equal(JSON.parse(stopContinueRes.stdout).decision, 'continue');

    // 4. Standalone CLI `spec skill show` & `spec skill ref` work BEFORE `spec init` in an empty folder
    const bareDir = makeTempDir('spec-bare-uninitialized-');
    const runBin = (args) =>
      spawnSync(process.execPath, [SPEC_BIN, ...args], {
        cwd: bareDir,
        encoding: 'utf8',
      });

    const showRes = runBin(['skill', 'show']);
    assert.equal(showRes.status, 0);
    assert.match(showRes.stdout, /references\/tech-stack-guide\.md/);
    assert.match(showRes.stdout, /spec skill ref/);

    const showJsonRes = runBin(['skill', 'show', '--refs', '--json']);
    assert.equal(showJsonRes.status, 0);
    const showJsonPayload = JSON.parse(showJsonRes.stdout);
    assert.match(showJsonPayload.skill_md, /references\/tech-stack-guide\.md/);
    assert.deepEqual(
      showJsonPayload.references.map((r) => r.id),
      ['tech', 'ui']
    );

    const showWithRefs = runBin(['skill', 'show', '--refs']);
    assert.equal(showWithRefs.status, 0);
    assert.match(showWithRefs.stdout, /默认技术栈速查手册/);
    assert.match(showWithRefs.stdout, /UI 选型速查手册/);

    const refJsonRes = runBin(['skill', 'ref', '--json']);
    assert.equal(refJsonRes.status, 0);
    const refPayload = JSON.parse(refJsonRes.stdout);
    assert.equal(refPayload.references.length, 2);

    const refMultiTopicRes = runBin(['skill', 'ref', '--topic', 'tech', '--topic', 'ui', '--json']);
    assert.equal(refMultiTopicRes.status, 0);
    assert.deepEqual(
      JSON.parse(refMultiTopicRes.stdout).references.map((r) => r.id),
      ['tech', 'ui']
    );

    const parseLastJsonLine = (s) =>
      JSON.parse(
        String(s)
          .trim()
          .split(/\r?\n/)
          .filter((line) => line.trim().startsWith('{'))
          .pop() || '{}'
      );

    const refMissingTopicRes = runBin(['skill', 'ref', '--topic', '--json']);
    assert.equal(refMissingTopicRes.status, 1);
    assert.match(parseLastJsonLine(refMissingTopicRes.stderr).error, /--topic/);

    const refBlankPosRes = runBin(['skill', 'ref', '   ', '--json']);
    assert.equal(refBlankPosRes.status, 1);
    assert.match(parseLastJsonLine(refBlankPosRes.stderr).error, /未知选型参考文档/);

    const refNestedPathRes = runBin([
      'skill',
      'ref',
      '.agents/skills/spec/references/tech-stack-guide.md',
      '--json',
    ]);
    assert.equal(refNestedPathRes.status, 0);
    assert.deepEqual(
      JSON.parse(refNestedPathRes.stdout).references.map((r) => r.id),
      ['tech']
    );

    const refTechRes = runBin(['skill', 'ref', 'tech']);
    assert.equal(refTechRes.status, 0);
    assert.equal(refTechRes.stderr, '', 'bin/spec.mjs must emit 0 bytes on stderr');
    assert.match(refTechRes.stdout, /默认技术栈速查手册/);
    assert.doesNotMatch(refTechRes.stdout, /# UI 选型速查手册/);

    // SPEC_DEBUG_WARNINGS=1 restores underlying Node experimental warnings
    const debugWarnRes = spawnSync(process.execPath, [SPEC_BIN, 'skill', 'ref', 'tech'], {
      cwd: bareDir,
      encoding: 'utf8',
      env: { ...process.env, SPEC_DEBUG_WARNINGS: '1' },
    });
    assert.equal(debugWarnRes.status, 0);

    const refUiFlagRes = runBin(['skill', 'ref', '--ui', '--json']);
    assert.equal(refUiFlagRes.status, 0);
    assert.equal(refUiFlagRes.stderr, '');
    const uiOnly = JSON.parse(refUiFlagRes.stdout);
    assert.deepEqual(
      uiOnly.references.map((r) => r.id),
      ['ui']
    );

    const refBadRes = runBin(['skill', 'ref', 'unknown-guide']);
    assert.equal(refBadRes.status, 1);
    assert.match(refBadRes.stderr, /未知选型参考文档/);
  });

  it('supports orthogonal Screens, --figma, M:N screen_features, multi-variant prototypes, RTM triplets, and --screen export/fork', async () => {
    const dir = makeTempDir('spec-ortho-screen-');
    initDatabase(dir);
    setCharter(dir, {
      goal: '多模块告警控制台正交界面测试',
      form: 'web',
      form_note: 'React + Coss UI',
      non_goals: ['不做移动端App'],
    });

    upsertModule(dir, { id: 'M_AUTH', title: '鉴权能力模块', responsibility: '令牌签发与会话校验' });
    upsertModule(dir, { id: 'M_ALERT', title: '告警引擎模块', responsibility: '阈值聚合与静默规则' });

    upsertFeature(dir, {
      id: 'F_AUTH',
      parent_id: 'M_AUTH',
      title: '操作员权限校验',
      rule: '确认静默操作需具备值班长角色',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(dir, {
      id: 'F_ACK',
      parent_id: 'M_ALERT',
      title: '告警一键确认与静默',
      rule: '支持静默 1 小时并记录审计人',
      deps: ['F_AUTH'],
      verify_cmd: 'node -e "process.exit(0)"',
    });

    // Write design tokens + multi-variant prototypes (directory + stem variants)
    writeDiskFile(dir, '.spec/tokens.css', ':root { --bg: #0f172a; --fg: #f8fafc; }\n');
    writeDiskFile(dir, '.spec/prototypes/triage/a.html', '<!doctype html><main>Variant A Split</main>');
    writeDiskFile(dir, '.spec/prototypes/triage/b.html', '<!doctype html><main>Variant B Drawer</main>');
    writeDiskFile(dir, '.spec/prototypes/summary.html', '<!doctype html><main>Summary Base</main>');
    writeDiskFile(dir, '.spec/prototypes/summary.v2.html', '<!doctype html><main>Summary V2</main>');

    // First-class orthogonal screen linking features from BOTH M_AUTH and M_ALERT
    const s1 = upsertScreen(dir, {
      id: 'S_TRIAGE',
      title: '告警分诊主控台',
      responsibility: '跨模块聚合权限校验与告警确认操作',
      layout: '三栏高密度分诊工作台',
      prototype: '.spec/prototypes/triage/',
      figma_url: 'https://www.figma.com/design/abc123/SpecWorkbench?node-id=1-2',
      features: ['F_AUTH', 'F_ACK'],
    });
    assert.equal(s1.figma_url, 'https://www.figma.com/design/abc123/SpecWorkbench?node-id=1-2');
    assert.deepEqual(s1.features, ['F_ACK', 'F_AUTH']);

    // Legacy `mod set --kind screen --figma --features` mirrors cleanly into `screens`
    await runCli([
      'mod',
      'set',
      'S_SUMMARY',
      '--kind',
      'screen',
      '--title',
      '值班概览页',
      '--prototype',
      'summary.html',
      '--figma',
      'https://www.figma.com/design/abc123/Summary',
      '--features',
      'F_ACK',
      '--dir',
      dir,
      '--json',
    ]);

    upsertFlow(dir, {
      id: 'FL_ACK',
      scene: '告警分诊',
      from_state: 'open',
      to_state: 'closed',
      features: ['F_ACK'],
      is_terminal: true,
    });

    let st = computeStatus(dir, { includeGit: false });
    assert.equal(st.tokens_css_exists, true);
    assert.equal(st.summary.module_count, 2);
    assert.equal(st.summary.screen_count, 2);
    assert.equal(st.screens.length, 2);

    const scrTriage = st.screens.find((s) => s.id === 'S_TRIAGE');
    assert.equal(scrTriage.tokens_css_exists, true);
    assert.equal(scrTriage.prototype_exists, true);
    assert.equal(scrTriage.variants.length, 2);
    assert.deepEqual(
      scrTriage.variants.map((v) => v.path),
      ['.spec/prototypes/triage/a.html', '.spec/prototypes/triage/b.html']
    );
    assert.ok(
      st.rtm_triplets.includes('Screen S_TRIAGE (告警分诊主控台) surfaces [F_AUTH, F_ACK]')
    );

    const scrSummary = st.screens.find((s) => s.id === 'S_SUMMARY');
    assert.equal(scrSummary.variants.length, 2);
    assert.equal(scrSummary.figma_url, 'https://www.figma.com/design/abc123/Summary');

    // Blocking orthogonal screen S_TRIAGE marks linked features F_AUTH & F_ACK as `question` and blocks coding
    addQuestion(dir, {
      id: 'Q_VAR',
      ask: '分诊主控台选用变体 A 三栏还是变体 B 抽屉？',
      blocks: ['S_TRIAGE'],
    });
    st = computeStatus(dir, { includeGit: false });
    assert.equal(st.can_code, false);
    assert.equal(st.features.find((f) => f.id === 'F_AUTH').state, 'question');
    assert.equal(st.features.find((f) => f.id === 'F_ACK').state, 'question');

    resolveQuestion(dir, 'Q_VAR', '选用变体 A 三栏');
    const vScr = verifyFeatures(dir, { targetId: 'S_TRIAGE' });
    assert.equal(vScr.all_passed, true);
    assert.equal(vScr.verified_count, 2);

    // Export subtree by `--screen S_TRIAGE` and fork into a new repo with `--prefix OPS`
    const scrPackPath = path.join(dir, 'triage-screen.spec-pack.json');
    assert.equal(
      await runCli([
        'export',
        '--screen',
        'S_TRIAGE',
        '-o',
        scrPackPath,
        '--dir',
        dir,
        '--json',
      ]),
      0
    );
    const forkDir = makeTempDir('spec-fork-scr-');
    assert.equal(
      await runCli([
        'fork',
        scrPackPath,
        '--prefix',
        'OPS',
        '--keep-answers',
        '--dir',
        forkDir,
        '--json',
      ]),
      0
    );
    const forkSt = computeStatus(forkDir, { includeGit: false });
    assert.ok(forkSt.screens.some((s) => s.id === 'OPS_S_TRIAGE'));
    assert.equal(
      forkSt.screens.find((s) => s.id === 'OPS_S_TRIAGE').figma_url,
      'https://www.figma.com/design/abc123/SpecWorkbench?node-id=1-2'
    );
    assert.deepEqual(
      forkSt.screens.find((s) => s.id === 'OPS_S_TRIAGE').feature_ids.slice().sort(),
      ['OPS_F_ACK', 'OPS_F_AUTH']
    );

    // Removing orthogonal screen S_TRIAGE unlinks M:N features without deleting capability features
    removeScreen(dir, 'S_TRIAGE');
    st = computeStatus(dir, { includeGit: false });
    assert.equal(st.screens.some((s) => s.id === 'S_TRIAGE'), false);
    assert.equal(st.features.length, 2);
  });

  it('enforces Anti-Schema/Anti-Bloat text validation, Tarjan SCC sink_trap_cycle, missing_stateful_flows, and broken_warnings gates', async () => {
    const dir = makeTempDir('spec-hardened-gates-');
    initDatabase(dir);

    // 1. Positive technical prose (SQLite WAL, Argon2id (64MB), JSON fallback, single prototype path) passes cleanly
    setCharter(dir, {
      goal: '本地优先加密知识库与 JSON 导入工具',
      form: 'desktop',
      form_note: 'Wails v3 + SQLite WAL + Coss UI',
      non_goals: ['不做多租户云同步'],
    });
    upsertModule(dir, { id: 'M_STORE', title: '加密存储模块', responsibility: '读取 JSON 损坏回退默认值并加密写入 SQLite' });
    upsertScreen(dir, { id: 'S_MAIN', title: '主工作区', prototype: '.spec/prototypes/main.html' });
    upsertFeature(dir, {
      id: 'F_OK1',
      parent_id: 'M_STORE',
      title: '主密钥派生加密',
      rule: '使用 Argon2id (64MB) 派生密钥写入本地 SQLite，读取 JSON 损坏回退默认值',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(dir, {
      id: 'F_OK2',
      parent_id: 'M_STORE',
      title: '笔记全文检索',
      rule: '响应延迟小于 50ms，高亮匹配摘要',
      deps: ['F_OK1'],
      verify_cmd: 'node -e "process.exit(0)"',
    });

    // 2. Reject all 5 Anti-Schema / Anti-Bloat trap classes via both JS API and CLI (exitCode != 0)
    assert.throws(
      () => setCharter(dir, { goal: 'CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR(120))' }),
      /SQL DDL/
    );
    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_BAD_ORM',
        '--parent',
        'M_STORE',
        '--title',
        'ORM泄露',
        '--rule',
        "export const t = sqliteTable('t', { id: integer('id') });",
        '--verify',
        'echo ok',
        '--dir',
        dir,
        '--json',
      ]),
      1
    );
    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_BAD_PRISMA',
          parent_id: 'M_STORE',
          title: 'Prisma泄露',
          rule: 'model User { id Int @id @default(autoincrement()) }',
          verify_cmd: 'echo ok',
        }),
      /ORM/
    );
    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_BAD_MD',
          parent_id: 'M_STORE',
          title: '字段表泄露',
          rule: '| 字段 | 类型 | 约束 |\n| --- | --- | --- |\n| id | uuid | PK |',
          verify_cmd: 'echo ok',
        }),
      /Markdown 字段类型表/
    );
    assert.throws(
      () =>
        addQuestion(dir, {
          id: 'Q_BAD_SCHEMA',
          ask: '请确认 Schema: {"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string"}}}',
        }),
      /JSON Schema/
    );
    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_BAD_PATHS',
          parent_id: 'M_STORE',
          title: '路径堆砌',
          rule: '依次修改 src/a/one.ts, src/b/two.ts, src/c/three.tsx 三个文件实现逻辑',
          verify_cmd: 'echo ok',
        }),
      /源码文件路径清单/
    );

    // 3. `missing_stateful_flows` blocks can_code & can_commit until Flows are defined (unless `--note stateless/无状态`)
    let st = computeStatus(dir, { includeGit: false });
    assert.equal(
      st.flow_warnings.some((w) => w.kind === 'missing_stateful_flows'),
      true
    );
    assert.equal(st.can_code, false);

    setCharter(dir, { form_note: '纯静态无状态预览工具 (stateless)' });
    st = computeStatus(dir, { includeGit: false });
    assert.deepEqual(st.flow_warnings, []);
    assert.equal(st.can_code, true);

    // Restore stateful note and test Tarjan SCC `sink_trap_cycle` vs 3-state resident cycle
    setCharter(dir, { form_note: 'Wails v3 有状态桌面端' });
    upsertFlow(dir, { id: 'FL_TRAP_1', scene: '死循环流', from_state: 'init', to_state: 'loop_a', features: ['F_OK1'] });
    upsertFlow(dir, { id: 'FL_TRAP_2', scene: '死循环流', from_state: 'loop_a', to_state: 'loop_b', features: ['F_OK2'] });
    upsertFlow(dir, { id: 'FL_TRAP_3', scene: '死循环流', from_state: 'loop_b', to_state: 'loop_a', features: ['F_OK2'] });

    st = computeStatus(dir, { includeGit: false });
    assert.equal(
      st.flow_warnings.some((w) => w.kind === 'sink_trap_cycle' && w.scene === '死循环流'),
      true
    );
    assert.equal(st.can_code, false);

    // Add terminal escape from loop_b -> done, plus a standalone 3-state theme cycle (light -> dark -> system -> light) -> 0 warnings!
    upsertFlow(dir, {
      id: 'FL_TRAP_EXIT',
      scene: '死循环流',
      from_state: 'loop_b',
      to_state: 'done',
      features: ['F_OK2'],
      is_terminal: true,
    });
    upsertFlow(dir, { id: 'FL_TH1', scene: '主题轮换', from_state: 'light', to_state: 'dark', features: ['F_OK1'] });
    upsertFlow(dir, { id: 'FL_TH2', scene: '主题轮换', from_state: 'dark', to_state: 'system', features: ['F_OK1'] });
    upsertFlow(dir, { id: 'FL_TH3', scene: '主题轮换', from_state: 'system', to_state: 'light', features: ['F_OK1'] });

    st = computeStatus(dir, { includeGit: false });
    assert.deepEqual(st.flow_warnings, []);
    assert.equal(st.can_code, true);

    // 4. `broken_warnings` (`active` -> `later`) blocks BOTH `can_code` and `can_commit`, CLI `spec commit` fails without `--allow-warnings`
    upsertFeature(dir, { id: 'F_LAT', parent_id: 'M_STORE', title: '二期导出', plan: 'later' });
    upsertFeature(dir, { id: 'F_OK2', deps: ['F_OK1', 'F_LAT'] });
    st = computeStatus(dir, { includeGit: false });
    assert.equal(st.broken_warnings.length, 1);
    assert.equal(st.can_code, false);
    assert.equal(st.can_commit, false);
  });

  it('supports atomic batch spec apply, rejects unknown --table, fixes registry/server/prototype ESM+tokens bundling, and runs spec ui-check', async () => {
    const dir = makeTempDir('spec-batch-srv-');
    await runCli(['init', '--dir', dir, '--json']);

    // 1. Atomic rollback when an item inside `spec apply` fails validation
    assert.throws(
      () =>
        applySpecBatch(dir, {
          charter: { goal: '原子回滚验证', form: 'cli', non_goals: ['不做GUI'] },
          modules: [{ id: 'M1', title: '核心模块' }],
          features: [
            {
              id: 'F_BAD',
              parent_id: 'M1',
              title: '违规DDL',
              rule: 'CREATE TABLE bad_dump (id INT PRIMARY KEY)',
              verify_cmd: 'echo ok',
            },
          ],
        }),
      /SQL DDL/
    );
    // Charter & M1 must NOT have been committed due to transaction rollback
    assert.equal(computeStatus(dir, { includeGit: false }).modules.length, 0);

    // 2. Valid `spec apply -f <json>` with out-of-order feature `deps` + orthogonal screens + resolved questions
    const batchFile = writeDiskFile(
      dir,
      'batch.json',
      JSON.stringify({
        charter: {
          goal: '批量原子建模工作台',
          form: 'web',
          form_note: 'React + Coss UI',
          non_goals: ['不做移动端'],
        },
        modules: [{ id: 'M_CORE', title: '规则核心', resp: '计算与校验' }],
        screens: [
          {
            id: 'S_DASH',
            title: '控制台主屏',
            layout: '双栏工作台',
            prototype: '.spec/prototypes/dash.html',
            figma: 'https://www.figma.com/design/xyz/Dash',
            features: ['F_TOP', 'F_BASE'],
          },
        ],
        features: [
          // Listed BEFORE F_BASE to verify topological sort inside applySpecBatch!
          {
            id: 'F_TOP',
            parent: 'M_CORE',
            title: '上层聚合',
            deps: ['F_BASE'],
            verify: 'node -e "process.exit(0)"',
          },
          {
            id: 'F_BASE',
            parent: 'M_CORE',
            title: '底层采集',
            verify: 'node -e "process.exit(0)"',
          },
        ],
        flows: [
          {
            id: 'FL1',
            scene: '主控流',
            from: 'idle',
            to: 'done',
            features: ['F_TOP'],
            terminal: true,
          },
        ],
        questions: [{ id: 'Q1', ask: '默认密度？', blocks: ['S_DASH'] }],
        resolve_questions: { Q1: '紧凑高密度' },
      })
    );

    assert.equal(await runCli(['apply', '-f', batchFile, '--dir', dir, '--json']), 0);
    const stAfterBatch = computeStatus(dir, { includeGit: false });
    assert.equal(stAfterBatch.can_code, true);
    assert.equal(stAfterBatch.screens.length, 1);
    assert.deepEqual(stAfterBatch.screens[0].feature_ids, ['F_BASE', 'F_TOP']);

    // 3. `spec db --table <unknown>` exits 1 with clear error message
    const badDbRes = spawnSync(
      process.execPath,
      [SPEC_BIN, 'db', '--table', 'no_such_table', '--dir', dir],
      { encoding: 'utf8' }
    );
    assert.equal(badDbRes.status, 1);
    assert.match(badDbRes.stderr, /未知数据表 "no_such_table"/);

    // 4. `registry.mjs` allows `W:\tmp\spec-my-app` when system TMP is elsewhere, while filtering `os.tmpdir()` and `spec-bench-*`
    const prevTmp = process.env.TMP;
    const prevTemp = process.env.TEMP;
    try {
      process.env.TMP = path.join(dir, 'fake_sys_tmp');
      process.env.TEMP = path.join(dir, 'fake_sys_tmp');
      assert.equal(isEphemeralTempPath('W:\\tmp\\spec-my-app'), false);
      assert.equal(isEphemeralTempPath('W:\\tmp\\spec-bench-local-123'), true);
      assert.equal(isEphemeralTempPath(path.join(dir, 'fake_sys_tmp', 'any-temp-proj')), true);
    } finally {
      if (prevTmp === undefined) delete process.env.TMP;
      else process.env.TMP = prevTmp;
      if (prevTemp === undefined) delete process.env.TEMP;
      else process.env.TEMP = prevTemp;
    }

    // 5. `server.mjs`: `.spec/tokens.css` @import, CSS `url(...)`, `<script type="module">` relative ESM, and transparent SVG wrapper
    writeDiskFile(
      dir,
      '.spec/tokens.css',
      ':root { --bg-canvas: #f8fafc; --fg-ink: #0f172a; --accent: #0f766e; }\n'
    );
    writeDiskFile(
      dir,
      '.spec/prototypes/dot.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>'
    );
    writeDiskFile(
      dir,
      '.spec/prototypes/lib/math.js',
      'export const ANSWER = 42;\n'
    );
    writeDiskFile(
      dir,
      '.spec/prototypes/entry.js',
      "import { ANSWER } from './lib/math.js';\ndocument.body.dataset.answer = String(ANSWER);\n"
    );
    writeDiskFile(
      dir,
      '.spec/prototypes/dash.html',
      `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Dash Prototype</title>
  <style>
    @import "../tokens.css";
    * { box-sizing: border-box; }
    body { margin: 0; padding: 16px; background: var(--bg-canvas); color: var(--fg-ink); font-family: system-ui, sans-serif; }
    .icon { background-image: url("./dot.svg"); width: 16px; height: 16px; display: inline-block; }
    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  </style>
</head>
<body>
  <main>
    <h1>控制台预览</h1>
    <label class="sr-only" for="q">搜索过滤关键词</label>
    <input id="q" type="text" value="gateway-01">
    <span class="icon"></span>
  </main>
  <script type="module" src="./entry.js"></script>
</body>
</html>`
    );

    const dashPayload = readPrototypePayload(dir, '.spec/prototypes/dash.html');
    assert.match(dashPayload.rendered_content, /--bg-canvas:\s*#f8fafc/);
    assert.match(dashPayload.rendered_content, /url\("data:image\/svg\+xml;base64,/);
    assert.match(dashPayload.rendered_content, /data-prototype-esm-bootstrapper="1"/);
    assert.match(dashPayload.rendered_content, /export const ANSWER = 42/);

    const dotSvgPayload = readPrototypePayload(dir, '.spec/prototypes/dot.svg');
    assert.doesNotMatch(dotSvgPayload.rendered_content, /background:#ffffff/i);
    assert.match(dotSvgPayload.rendered_content, /background:transparent/);

    // 6. `spec ui-check`: passes responsive prototype (ignoring 1x1 `.sr-only` label) & catches overflow/JS errors (must NOT skip/deadlock)
    const tUi0 = Date.now();
    const uiOk = await runUiCheck({
      repoRoot: dir,
      entry: '.spec/prototypes/dash.html',
      viewports: '1280x800,720x800,390x844',
    });
    const uiOkElapsedMs = Date.now() - tUi0;
    assert.equal(uiOk.skipped, false, `Expected ui-check not to skip: ${JSON.stringify(uiOk)}`);
    assert.ok(uiOkElapsedMs < 15000, `Expected ui-check to finish in < 15s, took ${uiOkElapsedMs}ms`);
    assert.equal(uiOk.passed, true, `Expected clean dash.html to pass ui-check: ${JSON.stringify(uiOk)}`);
    assert.equal(uiOk.targets[0].viewports[0].clipped_elements_count, 0);

    writeDiskFile(
      dir,
      '.spec/prototypes/bad-overflow.html',
      '<!doctype html><html><head><meta charset="utf-8"></head><body><div style="width:1600px;height:40px;background:#000;color:#fff">Wide Overflow</div><script>console.error("bad-console"); throw new Error("boom");</script></body></html>'
    );
    const uiBad = await runUiCheck({
      repoRoot: dir,
      entry: '.spec/prototypes/bad-overflow.html',
      viewports: '1280x800,720x800,390x844',
    });
    assert.equal(uiBad.skipped, false);
    assert.equal(uiBad.passed, false);
    assert.ok(uiBad.targets[0].overflow_viewports.length > 0);
    assert.ok(uiBad.targets[0].page_errors.length > 0);
    assert.ok(uiBad.targets[0].console_errors.length > 0);

    const uiBadExit = await runCli([
      'ui-check',
      '--entry',
      '.spec/prototypes/bad-overflow.html',
      '--dir',
      dir,
      '--json',
    ]);
    assert.equal(uiBadExit, 1);
  });

  it('runs async ui-check across prototype directories, built dist/ SPAs with oklch tokens, unreachable/invalid targets, and hardened static server paths', async () => {
    const rawHttpGet = (port, rawPath) =>
      new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () =>
            resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') })
          );
        });
        req.on('error', reject);
        req.end();
      });

    // 1. Prototype variant directory (`--entry .spec/prototypes/s1/`) + default auto-discovery
    const protoRepo = makeTempDir('spec-uicheck-proto-');
    writeDiskFile(
      protoRepo,
      '.spec/tokens.css',
      ':root { --bg: #0f172a; --fg: #f8fafc; } body { margin: 0; background: var(--bg); color: var(--fg); font-family: system-ui, sans-serif; }'
    );
    writeDiskFile(
      protoRepo,
      '.spec/prototypes/s1/v1.html',
      '<!doctype html><html><head><meta charset="utf-8"><style>@import "../../tokens.css";</style></head><body><main style="padding:16px"><h1>Variant 1</h1><p>Clean responsive layout.</p></main></body></html>'
    );
    writeDiskFile(
      protoRepo,
      '.spec/prototypes/s1/v2.html',
      '<!doctype html><html><head><meta charset="utf-8"><style>@import "../../tokens.css";</style></head><body><main style="padding:16px"><h1>Variant 2</h1><p>Alternate density layout.</p></main></body></html>'
    );

    const tProto0 = Date.now();
    const protoDirRes = await runUiCheck({
      repoRoot: protoRepo,
      entry: '.spec/prototypes/s1/',
      viewports: '1280x800,720x800,390x844',
    });
    assert.ok(Date.now() - tProto0 < 15000);
    assert.equal(protoDirRes.skipped, false);
    assert.equal(protoDirRes.passed, true, JSON.stringify(protoDirRes));
    assert.equal(protoDirRes.targets.length, 2);
    assert.equal(protoDirRes.targets[0].failed_local_assets.length, 0);
    assert.equal(protoDirRes.targets[1].failed_local_assets.length, 0);

    assert.equal(
      await runCli(['ui-check', '--entry', '.spec/prototypes/s1/', '--dir', protoRepo, '--json']),
      0
    );

    // Default auto-discovery without --entry finds `.spec/prototypes/s1/{v1,v2}.html`
    const autoProtoRes = await runUiCheck({ repoRoot: protoRepo, viewports: '1280x800' });
    assert.equal(autoProtoRes.skipped, false);
    assert.equal(autoProtoRes.passed, true);
    assert.equal(autoProtoRes.targets.length, 2);

    // 2. Built SPA `dist/` with root-relative `/assets/*` and `oklch(...)` background + `#fff` text
    const spaDir = makeTempDir('spec-uicheck-dist-');
    writeDiskFile(
      spaDir,
      'dist/assets/app.css',
      'body { margin: 0; background: #ffffff; color: #0f172a; font-family: system-ui, sans-serif; } .badge-dark { background: oklch(26.9% 0 none); color: #ffffff; padding: 6px 12px; display: inline-block; }'
    );
    writeDiskFile(
      spaDir,
      'dist/assets/app.js',
      'document.getElementById("root").innerHTML = "<main style=\\"padding:16px\\"><span class=\\"badge-dark\\">OKLCH White Contrast</span></main>";'
    );
    writeDiskFile(
      spaDir,
      'dist/index.html',
      '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/app.css"></head><body><div id="root"></div><script src="/assets/app.js"></script></body></html>'
    );

    const distDirRes = await runUiCheck({ repoRoot: spaDir, entry: 'dist', viewports: '1280x800,390x844' });
    assert.equal(distDirRes.skipped, false);
    assert.equal(distDirRes.passed, true, `Expected dist/ SPA to pass: ${JSON.stringify(distDirRes)}`);
    assert.equal(distDirRes.targets[0].failed_local_assets.length, 0);
    assert.equal(distDirRes.targets[0].renders_non_empty, true);
    assert.equal(distDirRes.targets[0].low_contrast_count, 0);

    const distFileRes = await runUiCheck({
      repoRoot: spaDir,
      entry: 'dist/index.html',
      viewports: '1280x800',
    });
    assert.equal(distFileRes.skipped, false);
    assert.equal(distFileRes.passed, true, JSON.stringify(distFileRes));
    assert.equal(distFileRes.targets[0].failed_local_assets.length, 0);

    const distFallbackRes = await runUiCheck({ repoRoot: spaDir, viewports: '1280x800' });
    assert.equal(distFallbackRes.skipped, false);
    assert.equal(distFallbackRes.passed, true, JSON.stringify(distFallbackRes));
    assert.equal(distFallbackRes.targets[0].failed_local_assets.length, 0);

    assert.equal(await runCli(['ui-check', '--entry', 'dist', '--dir', spaDir, '--json']), 0);

    // 3. Error exit `1` for invalid `--url`, missing `--entry`, and unreachable local URL
    assert.equal(await runCli(['ui-check', '--url', 'invalid://foo', '--dir', spaDir, '--json']), 1);
    assert.equal(await runCli(['ui-check', '--entry', 'nonexistent.html', '--dir', spaDir, '--json']), 1);

    const unusedPort = await new Promise((resolve, reject) => {
      const s = net.createServer();
      s.on('error', reject);
      s.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        const p = typeof addr === 'object' && addr ? addr.port : 0;
        s.close(() => resolve(p));
      });
    });
    const unreachableUrl = `http://127.0.0.1:${unusedPort}/missing`;
    const unreachableRes = await runUiCheck({
      repoRoot: spaDir,
      url: unreachableUrl,
      viewports: '1280x800',
      timeoutMs: 3000,
    });
    assert.equal(unreachableRes.skipped, false);
    assert.equal(unreachableRes.passed, false);
    assert.ok(unreachableRes.targets[0].navigation_error);
    assert.equal(unreachableRes.targets[0].viewports.length, 0);
    assert.equal(unreachableRes.targets[0].renders_non_empty, false);
    assert.equal(await runCli(['ui-check', '--url', unreachableUrl, '--dir', spaDir, '--json']), 1);

    // 4. Static server malformed URI -> 400, traversal -> 403, server stays alive
    const staticRoot = path.join(spaDir, 'dist');
    const srv = await startLocalStaticServer(staticRoot);
    try {
      const badUriResp = await rawHttpGet(srv.port, '/%ZZ');
      assert.equal(badUriResp.status, 400);

      const travResp = await rawHttpGet(srv.port, '/%2f..%2foutside.txt');
      assert.equal(travResp.status, 403);

      const okResp = await rawHttpGet(srv.port, '/index.html');
      assert.equal(okResp.status, 200);
    } finally {
      await srv.close();
    }
  });

  it('detects element overlap_pairs on positioned/scroll-overflow layouts without false positives', async () => {
    const ovDir = makeTempDir('spec-uicheck-overlap-');

    // 1. True positive A: two overlapping position:absolute buttons -> fails with overlap_pairs_count > 0 and CLI exit 1
    writeDiskFile(
      ovDir,
      '.spec/prototypes/abs-overlap.html',
      `<!doctype html><html><head><meta charset="utf-8"><style>
        body { margin: 0; font-family: system-ui, sans-serif; background: #fff; color: #0f172a; }
        .stage { position: relative; width: 320px; height: 120px; }
        .btn-a { position: absolute; left: 16px; top: 16px; width: 140px; height: 40px; background: #0f172a; color: #fff; border: 0; }
        .btn-b { position: absolute; left: 40px; top: 24px; width: 140px; height: 40px; background: #1e293b; color: #fff; border: 0; }
      </style></head><body><main class="stage"><button class="btn-a">Confirm</button><button class="btn-b">Cancel</button></main></body></html>`
    );

    const absRes = await runUiCheck({
      repoRoot: ovDir,
      entry: '.spec/prototypes/abs-overlap.html',
      viewports: '1280x800',
    });
    assert.equal(absRes.skipped, false);
    assert.equal(absRes.passed, false);
    assert.ok(absRes.targets[0].overlap_pairs_count > 0);
    assert.ok(absRes.targets[0].viewports[0].overlap_pairs.length > 0);
    assert.equal(
      await runCli(['ui-check', '--entry', '.spec/prototypes/abs-overlap.html', '--dir', ovDir]),
      1
    );

    // 2. True positive B: max-height: 120px; overflow-y: auto list whose scrolled-out <p> overlaps a <button> below
    writeDiskFile(
      ovDir,
      '.spec/prototypes/scroll-overlap.html',
      `<!doctype html><html><head><meta charset="utf-8"><style>
        body { margin: 0; padding: 16px; font-family: system-ui, sans-serif; background: #fff; color: #0f172a; }
        .queue { list-style: none; margin: 0 0 12px; padding: 0; max-height: 120px; overflow-y: auto; }
        .queue li { padding: 8px; margin-bottom: 6px; }
        .queue p { margin: 0; line-height: 20px; }
        .cta { display: inline-block; padding: 10px 18px; background: #0f172a; color: #fff; border: 0; }
      </style></head><body>
        <ul class="queue">
          <li><p>Item 1 visible</p></li>
          <li><p>Item 2 visible</p></li>
          <li><p>Item 3 visible</p></li>
          <li><p>Item 4 overflows scroll box onto button below</p></li>
          <li><p>Item 5 overflows scroll box further</p></li>
        </ul>
        <button class="cta">Submit Action</button>
      </body></html>`
    );

    const scrollRes = await runUiCheck({
      repoRoot: ovDir,
      entry: '.spec/prototypes/scroll-overlap.html',
      viewports: '1280x800',
    });
    assert.equal(scrollRes.skipped, false);
    assert.equal(scrollRes.passed, false);
    assert.ok(scrollRes.targets[0].overlap_pairs_count > 0);

    // 3. False-positive guards: nested <svg>, fixed/dialog overlay isolation, height:0 overflow:hidden, .sr-only + empty div/span, and ix=2 touch
    writeDiskFile(
      ovDir,
      '.spec/prototypes/clean-guards.html',
      `<!doctype html><html><head><meta charset="utf-8"><style>
        * { box-sizing: border-box; }
        body { margin: 0; padding: 72px 16px 24px; font-family: system-ui, sans-serif; background: #fff; color: #0f172a; }
        .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0; }
        .sticky-bar { position: fixed; top: 0; left: 0; right: 0; height: 48px; padding: 12px 16px; background: #0f172a; color: #fff; }
        .collapsed-hidden { height: 0; overflow: hidden; }
        .deco-empty { position: relative; width: 120px; height: 40px; }
        .row-touch { position: relative; width: 300px; height: 50px; margin-top: 12px; }
        .touch-a { position: absolute; left: 0; top: 0; width: 100px; height: 36px; background: #0f172a; color: #fff; border: 0; }
        .touch-b { position: absolute; left: 98px; top: 0; width: 100px; height: 36px; background: #1e293b; color: #fff; border: 0; }
        dialog.modal-layer { position: fixed; top: 80px; left: 16px; margin: 0; padding: 16px; border: 1px solid #0f172a; background: #fff; color: #0f172a; }
      </style></head><body>
        <header class="sticky-bar"><p style="margin:0">Fixed Header</p></header>
        <div class="collapsed-hidden"><p>Clipped hidden paragraph that must be culled</p></div>
        <div class="deco-empty"><span></span></div>
        <label class="sr-only" for="search-box">Hidden accessible label</label>
        <input id="search-box" type="text" value="ok">
        <a href="#next" style="display:inline-flex;align-items:center;gap:6px;color:#0f172a">
          <svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#0f172a"/></svg>
          <span>Nested Link</span>
        </a>
        <button style="display:inline-flex;align-items:center;gap:6px;background:#0f172a;color:#fff;border:0;padding:8px 12px">
          <svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" fill="#fff"/></svg>
          Save
        </button>
        <div class="row-touch">
          <button class="touch-a">Left 2px</button>
          <button class="touch-b">Right 2px</button>
        </div>
        <dialog open class="modal-layer"><p style="margin:0">Modal Overlay Content</p></dialog>
      </body></html>`
    );

    const guardRes = await runUiCheck({
      repoRoot: ovDir,
      entry: '.spec/prototypes/clean-guards.html',
      viewports: '1280x800,390x844',
    });
    assert.equal(guardRes.skipped, false);
    assert.equal(guardRes.passed, true, `Expected clean-guards.html to pass: ${JSON.stringify(guardRes)}`);
    assert.equal(guardRes.targets[0].overlap_pairs_count, 0);
  });

  it('validates missing CLI flag values, hardens server URL/attr handling, and keeps snapshot hydration atomic', async () => {
    const dir = makeTempDir('spec-f4-hardening-');
    assert.equal(await runCli(['init', '--dir', dir, '--json']), 0);
    setCharter(dir, {
      goal: 'F4 健壮性验证',
      form: 'cli',
      non_goals: ['不做多余重构'],
    });
    upsertModule(dir, { id: 'M1', title: '核心模块' });
    upsertFeature(dir, {
      id: 'F1',
      parent_id: 'M1',
      title: '基础能力',
      rule: '正常规则',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    verifyFeatures(dir);
    commitWave(dir, { message: 'Initial clean wave' });

    const runBinLocal = (args, cwd = dir, stdinInput = undefined) =>
      spawnSync(process.execPath, [SPEC_BIN, ...args], {
        cwd,
        input: stdinInput,
        encoding: 'utf8',
      });
    const parseLastJsonLine = (s) =>
      JSON.parse(
        String(s)
          .trim()
          .split(/\r?\n/)
          .filter((line) => line.trim().startsWith('{'))
          .pop() || '{}'
      );

    // 1. CLI value-flag & short-flag guards
    assert.equal(await runCli(['ui', '--port', '--json']), 1);
    const badPortMissing = runBinLocal(['ui', '--port', '--json']);
    assert.equal(badPortMissing.status, 1);
    assert.match(parseLastJsonLine(badPortMissing.stderr).error, /--port/);

    assert.equal(await runCli(['ui', '--port', 'abc', '--json']), 1);
    assert.equal(await runCli(['ui', '--port', '70000', '--json']), 1);
    assert.equal(await runCli(['ui', '--port', '', '--json']), 1);

    assert.equal(await runCli(['status', '--dir', '--json']), 1);
    assert.equal(await runCli(['status', '--dir', '', '--json']), 1);

    const beforeCommits = computeStatus(dir).git.total_commits;
    const badCommitRes = runBinLocal(['commit', '-m', '--json']);
    assert.equal(badCommitRes.status, 1);
    assert.match(parseLastJsonLine(badCommitRes.stderr).error, /-m/);
    assert.equal(computeStatus(dir).git.total_commits, beforeCommits);

    const badExportRes = runBinLocal(['export', '-o', '--json', '--dir', dir]);
    assert.equal(badExportRes.status, 1);
    assert.match(parseLastJsonLine(badExportRes.stderr).error, /-o/);
    assert.equal(fs.existsSync(path.join(dir, '--json')), false);

    const badApplyRes = runBinLocal(['apply', '-f', '--json', '--dir', dir]);
    assert.equal(badApplyRes.status, 1);
    assert.match(parseLastJsonLine(badApplyRes.stderr).error, /-f/);

    assert.equal(await runCli(['ui-check', '--entry', '--json']), 1);
    assert.equal(await runCli(['ui-check', '--url', '--json']), 1);
    assert.equal(await runCli(['db', '--table', '--json']), 1);

    // Regression: `apply -f -` stdin, negative/dash `--rule "-p 42370 ..."`, and boolean flags still work
    const applyStdinRes = runBinLocal(
      ['apply', '-f', '-', '--dir', dir, '--json'],
      dir,
      JSON.stringify({
        features: [
          {
            id: 'F1',
            parent: 'M1',
            title: '基础能力',
            rule: '-p 42370 参数兼容',
            plan: 'active',
            verify: 'node -e "process.exit(0)"',
          },
        ],
      })
    );
    assert.equal(applyStdinRes.status, 0, applyStdinRes.stderr);
    assert.equal(
      computeStatus(dir).features.find((f) => f.id === 'F1').rule,
      '-p 42370 参数兼容'
    );

    // 2. Server malformed URI -> 400 + server alive, and HTML attribute escaping in `readPrototypePayload`
    writeDiskFile(dir, '.spec/prototypes/theme.css', 'body { color: #111; }');
    writeDiskFile(dir, '.spec/prototypes/app.js', 'console.log("ok");');
    writeDiskFile(
      dir,
      '.spec/prototypes/attr.html',
      `<!doctype html><html><head><link rel="stylesheet" href='./theme.css?x=" data-evil="1'></head><body><script src='./app.js?x=" data-evil="2'></script></body></html>`
    );
    const attrPayload = readPrototypePayload(dir, '.spec/prototypes/attr.html');
    assert.match(attrPayload.rendered_content, /data-prototype-inline="\.\/theme\.css\?x=&quot; data-evil=&quot;1"/);
    assert.match(attrPayload.rendered_content, /data-prototype-inline="\.\/app\.js\?x=&quot; data-evil=&quot;2"/);
    assert.doesNotMatch(attrPayload.rendered_content, /data-prototype-inline="[^"]*" data-evil=/);

    const uiSrv = await startUiServer(dir, 0);
    try {
      const badReqStatus = await new Promise((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: uiSrv.port, path: '/%E0%A4%A', method: 'GET' },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          }
        );
        req.on('error', reject);
        req.end();
      });
      assert.equal(badReqStatus, 400);

      const healthRes = await fetch(`http://127.0.0.1:${uiSrv.port}/api/state`);
      assert.equal(healthRes.status, 200);
    } finally {
      await uiSrv.close();
    }

    // 3. Atomic snapshot hydration in `db.mjs`
    const snapFailDir = makeTempDir('spec-atomic-hydrate-');
    const dbFile = path.join(snapFailDir, '.spec', 'state.db');

    // Case A: corrupt JSON
    writeDiskFile(snapFailDir, '.spec/snapshot.json', '{not-json');
    assert.throws(() => hydrateFromSnapshotIfMissingDb(snapFailDir), /snapshot\.json 解析失败/);
    assert.throws(() => upsertModule(snapFailDir, { id: 'M_X', title: 'X' }), /snapshot\.json 解析失败/);
    assert.equal(fs.existsSync(dbFile), false);
    assert.equal(
      fs.readdirSync(path.join(snapFailDir, '.spec')).some((n) => n.includes('.hydrating.')),
      false
    );

    // Case B: non-object JSON (`null`)
    writeDiskFile(snapFailDir, '.spec/snapshot.json', 'null');
    assert.throws(() => hydrateFromSnapshotIfMissingDb(snapFailDir), /无效的 snapshot\.json/);
    assert.equal(fs.existsSync(dbFile), false);

    // Case C: schema constraint error mid-populate (`questions.ask` NOT NULL)
    writeDiskFile(
      snapFailDir,
      '.spec/snapshot.json',
      JSON.stringify({
        schema_version: 4,
        modules: [{ id: 'M1', title: 'Ok' }],
        questions: [{ id: 'Q_BAD' }],
      })
    );
    assert.throws(() => hydrateFromSnapshotIfMissingDb(snapFailDir));
    assert.equal(fs.existsSync(dbFile), false);
    assert.equal(
      fs.readdirSync(path.join(snapFailDir, '.spec')).some((n) => n.includes('.hydrating.')),
      false
    );

    // Case D: recovery with valid snapshot JSON
    writeDiskFile(
      snapFailDir,
      '.spec/snapshot.json',
      JSON.stringify({
        schema_version: 4,
        charter: { goal: '恢复测试', form: 'cli', non_goals: ['无'] },
        modules: [{ id: 'M_OK', title: '恢复模块', kind: 'module' }],
        features: [
          {
            id: 'F_OK',
            parent_id: 'M_OK',
            title: '恢复功能',
            rule: '有效',
            plan: 'active',
            verify_cmd: 'node -e "process.exit(0)"',
          },
        ],
      })
    );
    hydrateFromSnapshotIfMissingDb(snapFailDir);
    assert.equal(fs.existsSync(dbFile), true);
    const recovered = computeStatus(snapFailDir);
    assert.equal(recovered.modules.length, 1);
    assert.equal(recovered.features[0].id, 'F_OK');

    // 4. Quoted `>` inside `<link href>` / `<script src>` attributes still inlines & escapes cleanly
    writeDiskFile(
      dir,
      '.spec/prototypes/attr-gt.html',
      `<!doctype html><html><head><link rel="stylesheet" href='./theme.css?x="><script>alert(1)</script>'></head><body><script src='./app.js?x="><script>alert(2)</script>'></script></body></html>`
    );
    const attrGtPayload = readPrototypePayload(dir, '.spec/prototypes/attr-gt.html');
    assert.match(
      attrGtPayload.rendered_content,
      /<style data-prototype-inline="\.\/theme\.css\?x=&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;">/
    );
    assert.match(attrGtPayload.rendered_content, /body \{ color: #111; \}/);
    assert.match(
      attrGtPayload.rendered_content,
      /<script data-prototype-inline="\.\/app\.js\?x=&quot;&gt;&lt;script&gt;alert\(2\)&lt;\/script&gt;">/
    );
    assert.match(attrGtPayload.rendered_content, /console\.log\("ok"\);/);
    assert.doesNotMatch(attrGtPayload.rendered_content, /<link\b/i);

    // 5. Legacy `.specflow/prototypes` compatibility in `engine.mjs` & `readPrototypePayload`
    const legacyRepo = makeTempDir('spec-legacy-proto-');
    initDatabase(legacyRepo);
    fs.renameSync(path.join(legacyRepo, '.spec'), path.join(legacyRepo, '.specflow'));
    assert.equal(fs.existsSync(path.join(legacyRepo, '.spec')), false);
    writeDiskFile(legacyRepo, '.specflow/tokens.css', ':root { --legacy-brand: #112233; }');
    writeDiskFile(
      legacyRepo,
      '.specflow/prototypes/legacy.html',
      '<!doctype html><html><head><link rel="stylesheet" href="../tokens.css"></head><body>Legacy</body></html>'
    );
    writeDiskFile(legacyRepo, '.specflow/prototypes/triage/a.html', '<html><body>A</body></html>');
    writeDiskFile(legacyRepo, '.specflow/prototypes/triage/b.html', '<html><body>B</body></html>');

    for (const reqPath of [
      '.specflow/prototypes/legacy.html',
      'legacy.html',
      'prototypes/legacy.html',
    ]) {
      const legacyPayload = readPrototypePayload(legacyRepo, reqPath);
      assert.equal(legacyPayload.exists, true, `expected exists=true for ${reqPath}`);
      assert.equal(legacyPayload.path, '.specflow/prototypes/legacy.html');
      assert.match(legacyPayload.rendered_content, /--legacy-brand: #112233/);
    }

    const legacyDirPayload = readPrototypePayload(legacyRepo, '.specflow/prototypes/triage/');
    assert.equal(legacyDirPayload.exists, true);
    assert.equal(legacyDirPayload.path, '.specflow/prototypes/triage/a.html');

    const legacyVariants = discoverScreenVariants(legacyRepo, 'S1', '.specflow/prototypes/triage/');
    assert.deepEqual(
      legacyVariants.map((v) => v.path),
      ['.specflow/prototypes/triage/a.html', '.specflow/prototypes/triage/b.html']
    );
  });

  it('supports structured Markdown mini-docs (600~1200 chars) via --doc and apply doc alias, enforces 1600-char cap, and preserves SQL DDL guards', async () => {
    const dir = makeTempDir('spec-markdown-doc-');
    assert.equal(await runCli(['init', '--dir', dir, '--no-git', '--json']), 0);
    setCharter(dir, {
      goal: '结构化 Markdown 功能小文档与 UI 级联规约验证',
      form: 'cli',
      non_goals: ['不改底层 SQLite features.rule 单列表结构'],
    });
    upsertModule(dir, { id: 'M_AUTH', title: '鉴权与审计模块', responsibility: '角色鉴权与静默审计流' });

    // 1. Verify CLI help exposes `--doc` and skill/README docs contain Markdown mini-doc & UI cascade rules
    const helpRes = spawnSync(process.execPath, [SPEC_BIN, '--help'], { encoding: 'utf8' });
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /--doc/);

    const readmeMd = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'README.md'), 'utf8');
    for (const docText of [SKILL_MD, readmeMd]) {
      assert.match(docText, /设计思路/);
      assert.match(docText, /验收规则/);
      assert.match(docText, /Mobbin \+ Figma → 缺 Figma 用 Mobbin \+ HTML → 缺 Mobbin 直出 HTML/);
      assert.match(docText, /\.spec\/prototypes\/\*\.html/);
    }

    // 2. Write a 600~1200 char structured Markdown mini-doc via `spec feat set --doc`
    const cliMarkdownDoc = [
      '仅具备值班长或有效授权代理角色的操作员可执行全局告警静默，并将完整操作上下文原子写入不可篡改审计流（工作台卡片折叠态自动提取此行作为 1 行摘要）。',
      '',
      '- **设计思路**：在静默写接口入口通过会话中间件校验 `duty_lead` 与短期代理令牌 `delegate_token` 的签名及时效窗口，状态更新与审计事件写入复用同一本地事务提交，杜绝半成功脏状态；异常请求统一返回结构化错误码且不泄露内部栈追踪。',
      '- **约束边界**：单次静默窗口仅允许枚举档位 `30m`、`1h`、`4h` 与 `24h`，超出档位或针对已归档事件发起静默时直接幂等拒绝，避免无限期屏蔽高优生产故障。',
      '- **验收规则**：',
      '  1. 持有 `duty_lead` 角色的合法会话提交 `1h` 或 `4h` 静默请求时，接口在 `50ms` 内返回 `200 OK`，并同步产出含操作人标识、开始时间与到期时间戳的审计记录。',
      '  2. 普通只读值班员或携带已过期 `delegate_token` 的调用方请求静默接口时，确定性返回 `403 Forbidden`，目标告警状态保持 `open` 且零副作用。',
      '  3. 同一操作员在 `5s` 内重复提交相同告警指纹的静默动作时按幂等成功处理，不重复追加冗余审计条目，并在静默到期后自动恢复告警通知流转。',
      '  4. 当传入非法时长参数（如 `-10m` 或 `72h`）时返回 `400 Bad Request` 并附带合法档位提示文本。',
    ].join('\n');

    assert.ok(
      cliMarkdownDoc.length >= 600 && cliMarkdownDoc.length <= 1200,
      `Expected cliMarkdownDoc length in 600..1200, got ${cliMarkdownDoc.length}`
    );

    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_DOC_CLI',
        '--dir',
        dir,
        '--parent',
        'M_AUTH',
        '--title',
        '值班长全局静默鉴权与审计',
        '--doc',
        cliMarkdownDoc,
        '--verify',
        'node -e "process.exit(0)"',
        '--json',
      ]),
      0
    );

    // Underlying SQLite table keeps single `rule` column (no schema break)
    const featTable = inspectDatabaseTables(dir).tables.find((t) => t.name === 'features');
    assert.deepEqual(
      featTable.columns.map((c) => c.name),
      ['id', 'parent_id', 'title', 'rule', 'plan', 'verify_cmd', 'feat_hash', 'created_at', 'updated_at']
    );

    // 3. Batch `spec apply` with `doc` (600~1200 chars) + `rule` vs `doc` precedence
    const batchMarkdownDoc = [
      '在 5 分钟滑动窗口内按告警指纹自动归并重复风暴事件，支持按服务分组聚合计数并联动静默状态实时刷新工作台视图（卡片折叠态默认展示此首行摘要）。',
      '',
      '- **设计思路**：采集端对规范化标签集合计算稳定摘要 `fingerprint`，内存聚合器维护滑动时间窗计数、首次触发与末次活跃时间戳，并通过增量事件流推送到前端分诊队列，避免风暴期间高频全量重绘导致界面卡顿。',
      '- **性能与降级边界**：单节点内存时间窗上限保留 `10,000` 个活跃指纹桶，超出容量水位时按 `LRU` 淘汰已恢复的冷门桶并记录 `aggregator_evictions_total` 指标，确保核心分诊链路延迟稳定低于 `20ms`。',
      '- **验收规则**：',
      '  1. 5 分钟窗口内连续收到 `100` 条相同 `fingerprint` 告警时，分诊队列仅呈现 `1` 条聚合记录，其 `repeat_count` 精确递增至 `100` 且保留最新负载摘要。',
      '  2. 当关联告警已被上游 `F_DOC_CLI` 标记为 `silenced` 时，新到达的同指纹事件静默累加计数但不触发声音或弹窗打断。',
      '  3. 滑动窗口跨越静默到期时刻后到达的新告警自动重新激活为 `open` 待分诊状态，并在状态流转历史中记录恢复原因。',
      '  4. 空负载或缺失必填路由键的畸形事件进入死信统计指标 `malformed_events_total`，绝不阻塞正常告警管道。',
    ].join('\n');

    assert.ok(
      batchMarkdownDoc.length >= 600 && batchMarkdownDoc.length <= 1200,
      `Expected batchMarkdownDoc length in 600..1200, got ${batchMarkdownDoc.length}`
    );

    const batchJsonPath = writeDiskFile(
      dir,
      'doc-batch.json',
      JSON.stringify({
        features: [
          {
            id: 'F_DOC_BATCH',
            parent: 'M_AUTH',
            title: '重复告警指纹滑动窗口收敛',
            doc: batchMarkdownDoc,
            deps: ['F_DOC_CLI'],
            plan: 'active',
            verify: 'node -e "process.exit(0)"',
          },
          {
            id: 'F_RULE_WINS',
            parent: 'M_AUTH',
            title: '非空 rule 优先兼容',
            rule: '显式非空 rule 优先保留',
            doc: '当 rule 非空时此 doc 仅作后备',
            plan: 'later',
          },
          {
            id: 'F_EMPTY_RULE_FALLBACK',
            parent: 'M_AUTH',
            title: '空 rule 回退采用 doc',
            rule: '   ',
            doc: '当 rule 为空白时自动采用 doc 内容',
            plan: 'later',
          },
        ],
      })
    );

    assert.equal(await runCli(['apply', '-f', batchJsonPath, '--dir', dir, '--json']), 0);

    const st = computeStatus(dir, { includeGit: false });
    assert.equal(st.features.find((f) => f.id === 'F_DOC_CLI').rule, cliMarkdownDoc);
    assert.equal(st.features.find((f) => f.id === 'F_DOC_BATCH').rule, batchMarkdownDoc);
    assert.equal(st.features.find((f) => f.id === 'F_RULE_WINS').rule, '显式非空 rule 优先保留');
    assert.equal(
      st.features.find((f) => f.id === 'F_EMPTY_RULE_FALLBACK').rule,
      '当 rule 为空白时自动采用 doc 内容'
    );

    // Snapshot export & cold snapshot hydration preserve multi-line Markdown `rule` losslessly
    const snapJson = JSON.parse(fs.readFileSync(path.join(dir, '.spec', 'snapshot.json'), 'utf8'));
    assert.equal(snapJson.features.find((f) => f.id === 'F_DOC_CLI').rule, cliMarkdownDoc);
    assert.equal(snapJson.features.find((f) => f.id === 'F_DOC_BATCH').rule, batchMarkdownDoc);

    // Verify green -> update via `--doc` triggers stale propagation to dependent F_DOC_BATCH
    assert.equal(verifyFeatures(dir).all_passed, true);
    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_DOC_CLI',
        '--dir',
        dir,
        '--doc',
        `${cliMarkdownDoc}\n  5. 撤销授权代理后立即失效。`,
        '--json',
      ]),
      0
    );
    const stAfterDocEdit = computeStatus(dir, { includeGit: false });
    assert.equal(stAfterDocEdit.features.find((f) => f.id === 'F_DOC_CLI').state, 'stale');
    assert.equal(stAfterDocEdit.features.find((f) => f.id === 'F_DOC_BATCH').state, 'stale');

    // 4. Allow rich multi-section specs > 1600 chars (up to 8000) and reject > 8000 chars
    const richSpec3000 = `${cliMarkdownDoc}\n\n### 业务场景与交互流程\n${'- 详细操作场景、交互状态流转与跨节点协同反馈说明。\n'.repeat(65)}`;
    assert.ok(
      richSpec3000.length > 1800 && richSpec3000.length < 8000,
      `Expected richSpec3000 in 1800..8000, got ${richSpec3000.length}`
    );
    upsertFeature(dir, {
      id: 'F_RICH_SPEC',
      parent_id: 'M_AUTH',
      title: '支持详细多章节结构化规格',
      doc: richSpec3000,
      plan: 'later',
    });

    const over8000Doc = `${cliMarkdownDoc}\n\n${'- 补充超长验收细节条目说明，用于构造超过八千字符上限的文档载荷。\n'.repeat(240)}`;
    assert.ok(over8000Doc.length > 8000, `Expected >8000 chars, got ${over8000Doc.length}`);

    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_TOO_LONG',
          parent_id: 'M_AUTH',
          title: '超长文档拦截测试',
          doc: over8000Doc,
          verify_cmd: 'node -e "process.exit(0)"',
        }),
      (err) => {
        assert.match(err.message, /上限 8000/);
        assert.match(err.message, /结构化 Markdown/);
        assert.doesNotMatch(err.message, /浓缩为一句话/);
        return true;
      }
    );
    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_TOO_LONG_CLI',
        '--dir',
        dir,
        '--parent',
        'M_AUTH',
        '--title',
        'CLI超长文档拦截',
        '--doc',
        over8000Doc,
        '--verify',
        'echo ok',
        '--json',
      ]),
      1
    );

    // 5. SQL DDL, ORM schema, field-type table, and >=3 source code paths are STILL strictly blocked in `doc` / `--doc`
    assert.throws(
      () =>
        upsertFeature(dir, {
          id: 'F_DDL_IN_DOC',
          parent_id: 'M_AUTH',
          title: '混入DDL的小文档',
          doc: '静默规则存储说明。\n\n- **设计思路**：执行 `CREATE TABLE alert_silences (id INTEGER PRIMARY KEY, reason TEXT)` 建表。',
          verify_cmd: 'echo ok',
        }),
      /SQL DDL/
    );
    assert.equal(
      await runCli([
        'feat',
        'set',
        'F_DDL_CLI',
        '--dir',
        dir,
        '--parent',
        'M_AUTH',
        '--title',
        'CLI混入DDL拦截',
        '--doc',
        '首行摘要。\n\n- **设计思路**：CREATE TABLE bad_silences (id UUID PRIMARY KEY);',
        '--verify',
        'echo ok',
        '--json',
      ]),
      1
    );
    assert.throws(
      () =>
        applySpecBatch(dir, {
          features: [
            {
              id: 'F_PATHS_IN_DOC',
              parent: 'M_AUTH',
              title: '混入路径清单拦截',
              doc: '首行摘要。\n\n- **设计思路**：修改 `src/auth/guard.ts`、`src/alert/silence.ts` 与 `src/audit/writer.ts` 三个文件。',
              verify: 'echo ok',
            },
          ],
        }),
      /源码文件路径清单/
    );
  });

  it('serves in-memory spec-pack/1.0 payloads via buildExportPackPayload and GET /api/export-pack with external dep pruning and 400/404 guards', async () => {
    const dir = makeTempDir('spec-export-pack-api-');
    initDatabase(dir);
    setCharter(dir, {
      goal: '工作台一键子树 Fork 打包接口测试',
      form: 'web',
      non_goals: ['不落地临时本地导出文件'],
    });

    // Module M_AUTH: self-contained (0 external deps)
    upsertModule(dir, {
      id: 'M_AUTH',
      title: '会话鉴权模块',
      responsibility: '本地令牌签发与校验',
    });
    upsertFeature(dir, {
      id: 'F_LOGIN',
      parent_id: 'M_AUTH',
      title: '通行密钥登录',
      rule: '校验本地签名后签发短期会话',
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertFeature(dir, {
      id: 'F_REFRESH',
      parent_id: 'M_AUTH',
      title: '令牌续期',
      rule: '到期前自动静默刷新',
      deps: ['F_LOGIN'],
      verify_cmd: 'node -e "process.exit(0)"',
    });

    // Module M_BILLING: cross-module dependency on F_LOGIN (M_AUTH) + orthogonal screen + flow + question
    upsertModule(dir, {
      id: 'M_BILLING',
      title: '计费结算模块',
      responsibility: '账单生成与扣款回执',
    });
    upsertFeature(dir, {
      id: 'F_CHARGE',
      parent_id: 'M_BILLING',
      title: '发起扣款结算',
      rule: '鉴权通过后幂等扣款',
      deps: ['F_LOGIN'],
      verify_cmd: 'node -e "process.exit(0)"',
    });
    upsertScreen(dir, {
      id: 'S_CHECKOUT',
      title: '收银结算台',
      responsibility: '展示账单明细并触发扣款',
      layout: '左账单摘要 + 右支付确认区',
      features: ['F_CHARGE'],
    });
    upsertFlow(dir, {
      id: 'FL_PAY',
      scene: '收银结算',
      from_state: 'pending_pay',
      to_state: 'paid',
      trigger_event: '确认扣款',
      features: ['F_CHARGE'],
      is_terminal: true,
    });
    addQuestion(dir, {
      id: 'Q_BILL',
      ask: '账单币种精度？(A) 分整数 (B) 四位小数',
      blocks: ['M_BILLING'],
    });

    // 1. Pure function: self-contained module M_AUTH (no files created on disk)
    const beforeFiles = fs.readdirSync(dir);
    const authPayload = buildExportPackPayload(dir, { moduleId: 'M_AUTH' });
    assert.deepEqual(fs.readdirSync(dir), beforeFiles);
    assert.equal(authPayload.repo_root, dir);
    assert.equal(authPayload.target_id, 'M_AUTH');
    assert.equal(authPayload.suggested_filename, 'm-auth.spec-pack.json');
    assert.equal(authPayload.cli_export_cmd, 'spec export --module M_AUTH -o m-auth.spec-pack.json');
    assert.deepEqual(authPayload.dropped_external_deps, []);
    assert.deepEqual(authPayload.summary, {
      scope: 'subtree',
      modules: 1,
      screens: 0,
      features: 2,
      flows: 0,
      questions: 0,
    });
    assert.equal(authPayload.pack.pack_format, 'spec-pack/1.0');
    assert.equal(authPayload.pack.scope, 'subtree');
    assert.equal(authPayload.pack.charter, null);
    assert.deepEqual(
      authPayload.pack.features.map((f) => ({ id: f.id, deps: f.deps })),
      [
        { id: 'F_LOGIN', deps: [] },
        { id: 'F_REFRESH', deps: ['F_LOGIN'] },
      ]
    );

    // 2. Pure function: cross-module subtree M_BILLING prunes external dep F_LOGIN & round-trips into importSpecPack
    const billingPayload = buildExportPackPayload(dir, { moduleId: 'M_BILLING' });
    assert.equal(billingPayload.target_id, 'M_BILLING');
    assert.equal(billingPayload.suggested_filename, 'm-billing.spec-pack.json');
    assert.equal(
      billingPayload.cli_export_cmd,
      'spec export --module M_BILLING -o m-billing.spec-pack.json'
    );
    assert.deepEqual(billingPayload.dropped_external_deps, [
      { feature_id: 'F_CHARGE', dropped_dep_id: 'F_LOGIN' },
    ]);
    assert.deepEqual(billingPayload.summary, {
      scope: 'subtree',
      modules: 1,
      screens: 1,
      features: 1,
      flows: 1,
      questions: 1,
    });
    assert.deepEqual(billingPayload.pack.features[0].deps, []);

    const forkDest = makeTempDir('spec-export-pack-dest-');
    initDatabase(forkDest);
    const impRes = importSpecPack(forkDest, billingPayload.pack, { prefix: 'BILL_' });
    assert.equal(impRes.imported, true);
    assert.deepEqual(impRes.imported_modules, ['BILL_M_BILLING']);
    assert.deepEqual(impRes.imported_screens, ['BILL_S_CHECKOUT']);
    assert.deepEqual(impRes.imported_features, ['BILL_F_CHARGE']);

    // 3. Pure function: screen-scoped export & full-project export + error status codes
    const screenPayload = buildExportPackPayload(dir, { screenId: 'S_CHECKOUT' });
    assert.equal(screenPayload.target_id, 'S_CHECKOUT');
    assert.equal(screenPayload.suggested_filename, 's-checkout.spec-pack.json');
    assert.equal(
      screenPayload.cli_export_cmd,
      'spec export --screen S_CHECKOUT -o s-checkout.spec-pack.json'
    );
    assert.deepEqual(
      screenPayload.pack.features.map((f) => f.id),
      ['F_LOGIN', 'F_CHARGE']
    );

    const fullPayload = buildExportPackPayload(dir);
    assert.equal(fullPayload.target_id, '');
    assert.equal(fullPayload.suggested_filename, 'full.spec-pack.json');
    assert.equal(fullPayload.cli_export_cmd, 'spec export -o full.spec-pack.json');
    assert.equal(fullPayload.pack.pack_format, 'spec-pack/1.0');
    assert.equal(fullPayload.pack.scope, 'full');
    assert.equal(fullPayload.pack.charter?.goal, '工作台一键子树 Fork 打包接口测试');

    assert.throws(
      () => buildExportPackPayload('', { moduleId: 'M_AUTH' }),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => buildExportPackPayload(dir, { moduleId: 'M_MISSING' }),
      (err) => err.statusCode === 404 && /不存在/.test(err.message)
    );
    assert.throws(
      () => buildExportPackPayload(dir, { screenId: 'S_MISSING' }),
      (err) => err.statusCode === 404 && /不存在/.test(err.message)
    );

    // 4. HTTP GET /api/export-pack route + ?repo= override + 400/404 error responses
    const uiSrv = await startUiServer(dir, 0);
    try {
      const m1Res = await fetch(`http://127.0.0.1:${uiSrv.port}/api/export-pack?module=M_AUTH`);
      assert.equal(m1Res.status, 200);
      const m1Json = await m1Res.json();
      assert.equal(m1Json.pack.pack_format, 'spec-pack/1.0');
      assert.equal(m1Json.suggested_filename, 'm-auth.spec-pack.json');
      assert.deepEqual(m1Json.dropped_external_deps, []);

      const m2Res = await fetch(`http://127.0.0.1:${uiSrv.port}/api/export-pack?module=M_BILLING`);
      assert.equal(m2Res.status, 200);
      const m2Json = await m2Res.json();
      assert.equal(m2Json.pack.pack_format, 'spec-pack/1.0');
      assert.deepEqual(m2Json.dropped_external_deps, [
        { feature_id: 'F_CHARGE', dropped_dep_id: 'F_LOGIN' },
      ]);

      const fullHttpRes = await fetch(`http://127.0.0.1:${uiSrv.port}/api/export-pack`);
      assert.equal(fullHttpRes.status, 200);
      const fullHttpJson = await fullHttpRes.json();
      assert.equal(fullHttpJson.suggested_filename, 'full.spec-pack.json');
      assert.equal(fullHttpJson.pack.scope, 'full');

      const repoOverrideRes = await fetch(
        `http://127.0.0.1:${uiSrv.port}/api/export-pack?module=BILL_M_BILLING&repo=${encodeURIComponent(forkDest)}`
      );
      assert.equal(repoOverrideRes.status, 200);
      const repoOverrideJson = await repoOverrideRes.json();
      assert.equal(repoOverrideJson.repo_root, forkDest);
      assert.equal(repoOverrideJson.target_id, 'BILL_M_BILLING');

      const missingModRes = await fetch(
        `http://127.0.0.1:${uiSrv.port}/api/export-pack?module=NO_SUCH_MOD`
      );
      assert.ok([400, 404].includes(missingModRes.status));
      const missingModJson = await missingModRes.json();
      assert.match(missingModJson.error, /不存在/);

      const missingScrRes = await fetch(
        `http://127.0.0.1:${uiSrv.port}/api/export-pack?screen=NO_SUCH_SCREEN`
      );
      assert.ok([400, 404].includes(missingScrRes.status));
      const missingScrJson = await missingScrRes.json();
      assert.match(missingScrJson.error, /不存在/);
    } finally {
      await uiSrv.close();
    }

    // 5. Sidecar main.mjs syntax & route registration parity check
    const sidecarMainPath = path.join(PLUGIN_ROOT, 'sidecars', 'spec_board', 'main.mjs');
    if (fs.existsSync(sidecarMainPath)) {
      const syntaxCheck = spawnSync(process.execPath, ['--check', sidecarMainPath], {
        encoding: 'utf8',
      });
      assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr);
      const sidecarSrc = fs.readFileSync(sidecarMainPath, 'utf8');
      assert.match(sidecarSrc, /buildExportPackPayload/);
      assert.match(sidecarSrc, /['"]\/api\/export-pack['"]/);
      assert.match(sidecarSrc, /['"]\/api\/doc['"]/);
      assert.match(sidecarSrc, /['"]\/api\/comments['"]/);
    }
  });

  it('derives hierarchical 1->1.1 outline numbers, reverse-compiles .spec/PRD.md, and persists PRD review comments across CLI & HTTP APIs', async () => {
    const dir = makeTempDir('spec-v12-prd-comments-');
    initDatabase(dir);
    applySpecBatch(dir, {
      charter: {
        goal: 'Spec 1.2 反向结构化 PRD 与划选批注验证',
        form: 'desktop',
        form_note: 'Wails v3 + React 19 + Coss UI；stateless',
        non_goals: ['不做多端云同步'],
      },
      modules: [
        { id: 'M_SHELL_CORE', title: '桌面外壳模块', resp: '承载主窗口与命令面板' },
        { id: 'M_THEME_ENGINE', title: '主题与配置模块', resp: '管理语义主题与对比度守卫' },
      ],
      screens: [
        {
          id: 'S_MAIN_WINDOW',
          title: '桌面主控台',
          layout: '左侧导航轨 + 右侧主画布',
          features: ['F_CMD_PALETTE', 'F_SETTINGS_THEME_SLICE'],
        },
      ],
      features: [
        {
          id: 'F_CMD_PALETTE',
          parent: 'M_SHELL_CORE',
          title: '全局命令面板',
          doc: '支持快捷键唤起全局命令检索。\n\n### 验收规则\n1. 按 Ctrl+K 在 50ms 内打开面板。',
          verify: 'node -e "process.exit(0)"',
        },
        {
          id: 'F_SETTINGS_THEME_SLICE',
          parent: 'M_THEME_ENGINE',
          title: '语义主题预设与对比度守卫',
          doc: '管理双语义主题并拦截低对比度配置。\n\n### 核心设计机制\n- 校验正文与背景相对亮度对比度 >= 4.5:1。',
          deps: ['F_CMD_PALETTE'],
          verify: 'node -e "process.exit(0)"',
        },
      ],
    });

    const st = computeStatus(dir, { includeGit: false });
    assert.deepEqual(
      st.modules.map((m) => ({ id: m.id, seq: m.seq })),
      [
        { id: 'M_SHELL_CORE', seq: '1' },
        { id: 'M_THEME_ENGINE', seq: '2' },
      ]
    );
    assert.equal(st.screens[0].seq, 'S1');
    assert.deepEqual(
      st.features.map((f) => ({ id: f.id, seq: f.seq, dep_seqs: f.dep_seqs })),
      [
        { id: 'F_CMD_PALETTE', seq: '1.1', dep_seqs: [] },
        { id: 'F_SETTINGS_THEME_SLICE', seq: '2.1', dep_seqs: ['1.1'] },
      ]
    );

    // .spec/PRD.md was auto-generated from SQLite!
    const prdPath = path.join(dir, '.spec', 'PRD.md');
    assert.equal(fs.existsSync(prdPath), true);
    const prdMd = fs.readFileSync(prdPath, 'utf8');
    assert.match(prdMd, /# Spec 1\.2 反向结构化 PRD 与划选批注验证/);
    assert.match(prdMd, /### 1\. 桌面外壳模块/);
    assert.match(prdMd, /#### 2\.1 语义主题预设与对比度守卫/);
    assert.match(prdMd, /前置依赖：1\.1/);

    // CLI `spec comment add / ls / resolve` & HTTP `/api/doc` + `/api/comments`
    assert.equal(
      await runCli([
        'comment',
        'add',
        '--dir',
        dir,
        '--target',
        'F_SETTINGS_THEME_SLICE',
        '--section',
        '2.1 语义主题预设与对比度守卫',
        '--quote',
        '对比度 >= 4.5:1',
        '--text',
        '大字号标题对比度阈值可放宽至 3.0:1',
        '--json',
      ]),
      0
    );

    const stWithComment = computeStatus(dir, { includeGit: false });
    assert.equal(stWithComment.open_comments.length, 1);
    assert.equal(stWithComment.open_comments[0].id, 'C1');
    assert.match(
      fs.readFileSync(prdPath, 'utf8'),
      /大字号标题对比度阈值可放宽至 3\.0:1/
    );

    const uiSrv = await startUiServer(dir, 0);
    try {
      const docRes = await fetch(`http://127.0.0.1:${uiSrv.port}/api/doc`);
      assert.equal(docRes.status, 200);
      const docJson = await docRes.json();
      assert.match(docJson.markdown, /#### 2\.1 语义主题预设与对比度守卫/);

      const postCommentRes = await fetch(`http://127.0.0.1:${uiSrv.port}/api/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add',
          target_id: 'F_CMD_PALETTE',
          section_ref: '1.1 全局命令面板',
          selection: '50ms 内打开面板',
          comment: '补充 Esc 关闭且还原焦点断言',
        }),
      });
      assert.equal(postCommentRes.status, 200);
      const postJson = await postCommentRes.json();
      assert.equal(postJson.item.id, 'C2');
      assert.equal(postJson.comments.length, 2);

      const resolveRes = await fetch(`http://127.0.0.1:${uiSrv.port}/api/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolve', id: 'all' }),
      });
      assert.equal(resolveRes.status, 200);
      assert.equal(computeStatus(dir, { includeGit: false }).open_comments.length, 0);
    } finally {
      await uiSrv.close();
    }
  });
});
