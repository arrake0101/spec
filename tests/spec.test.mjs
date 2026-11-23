import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, it } from 'node:test';
import { initDatabase, inspectDatabaseTables } from '../src/db.mjs';
import {
  addQuestion,
  commitWave,
  computeStatus,
  removeReq,
  resolveQuestion,
  upsertFlow,
  upsertReq,
  verifyReqs,
} from '../src/engine.mjs';
import { startUiServer } from '../src/server.mjs';
import { runCli } from '../src/cli.mjs';

const tempDirs = [];

function makeTempDir(prefix = 'spec-v3-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('spec v0.3 — 5-Stage Lifecycle + StoryMap + Domain Statechart + Silent Git Checkpoint', () => {
  it('tracks full lifecycle (question -> waiting -> ready -> building -> green + cut + stale) and flows', async () => {
    const dir = makeTempDir();
    const initCode = await runCli(['init', '--pi', '--dir', dir, '--json']);
    assert.equal(initCode, 0);
    assert.equal(fs.existsSync(path.join(dir, 'AGENTS.md')), true);

    // Empty DB blocks coding
    assert.equal(computeStatus(dir).can_code, false);

    upsertReq(dir, {
      id: 'R1',
      step: '1.基础模型',
      tier: 'mvp',
      title: '商品计价',
      rule: '默认原价 199 元',
      files: ['src/core/pricing.ts'],
      test_cmd: 'node -e "process.exit(0)"',
    });
    upsertReq(dir, {
      id: 'R2',
      step: '2.结算开课',
      tier: 'mvp',
      title: '单买支付',
      deps: ['R1'],
      files: ['src/pay/checkout.ts'],
      test_cmd: 'node -e "process.exit(0)"',
    });
    upsertReq(dir, {
      id: 'R3',
      step: '3.运营增强',
      tier: 'cut',
      title: '短信催付',
      deps: ['R2'],
      files: ['src/notify/sms.ts'],
      test_cmd: 'node -e "process.exit(1)"',
    });

    addQuestion(dir, { id: 'Q1', ask: '金额单位用分还是元？', blocks: ['R1'] });

    // R1 = question, R2 = waiting (waiting on R1), R3 = cut
    let st = computeStatus(dir);
    assert.equal(st.can_code, false);
    assert.equal(st.reqs.find((r) => r.id === 'R1').state, 'question');
    assert.equal(st.reqs.find((r) => r.id === 'R2').state, 'waiting');
    assert.deepEqual(st.reqs.find((r) => r.id === 'R2').waiting_on, ['R1']);
    assert.equal(st.reqs.find((r) => r.id === 'R3').state, 'cut');

    // Resolve Q1 -> R1 becomes `ready`, R2 stays `waiting`!
    resolveQuestion(dir, 'Q1', '统一使用分');
    st = computeStatus(dir);
    assert.equal(st.can_code, true);
    assert.equal(st.reqs.find((r) => r.id === 'R1').state, 'ready');
    assert.equal(st.reqs.find((r) => r.id === 'R2').state, 'waiting');

    // Wait 15ms then create src/core/pricing.ts -> R1 automatically jumps to `building`!
    await new Promise((r) => setTimeout(r, 15));
    writeFile(dir, 'src/core/pricing.ts', 'export const price = () => 19900;\n');
    st = computeStatus(dir);
    assert.equal(st.reqs.find((r) => r.id === 'R1').state, 'building');

    // Verify only R1 -> R1 becomes `green`, which automatically unlocks R2 from `waiting` to `ready`!
    verifyReqs(dir, { targetId: 'R1' });
    st = computeStatus(dir);
    assert.equal(st.reqs.find((r) => r.id === 'R1').state, 'green');
    assert.equal(st.reqs.find((r) => r.id === 'R2').state, 'ready');

    // Register domain flow
    upsertFlow(dir, {
      id: 'F1',
      entity: '订单',
      from_state: '待支付',
      to_state: '已结算',
      trigger_event: '完成付款回调',
      reqs: ['R1', 'R2'],
    });
    assert.equal(computeStatus(dir).flows.length, 1);

    // Verify remaining active reqs (R2; note R3 is `cut` so skipped and does NOT block commit!)
    writeFile(dir, 'src/pay/checkout.ts', 'export const pay = () => true;\n');
    const vAll = verifyReqs(dir);
    assert.equal(vAll.all_passed, true);
    assert.equal(vAll.can_commit, true);

    const c1 = commitWave(dir, { message: '完成 MVP 闭环' });
    assert.equal(c1.committed, true);
    assert.deepEqual(c1.wave_decisions, ['Q1']);

    // Wave 2: Add new feature scenario (--scene) + Q2 -> verify wave-decision binding across commits!
    upsertReq(dir, {
      id: 'R4',
      module: 'audio',
      step: '4.音效反馈',
      tier: 'v1',
      title: '付款成功提示音',
      deps: ['R2'],
      files: ['src/audio/sfx.ts'],
      test_cmd: 'node -e "process.exit(0)"',
    });
    upsertFlow(dir, {
      id: 'F2',
      scene: '音效解锁与静音切换',
      from_state: 'suspended',
      to_state: 'unmuted',
      trigger_event: '首次点击交互解锁',
      reqs: ['R4'],
    });
    addQuestion(dir, { id: 'Q2', ask: '提示音采用 WebAudio 合成还是音频文件？', blocks: ['R4'] });

    st = computeStatus(dir);
    assert.equal(st.git.total_commits, 1);
    assert.deepEqual(st.git.commits[0].decision_ids, ['Q1']);
    assert.deepEqual(st.git.commits[0].added_req_ids, ['R1', 'R2', 'R3']);
    assert.deepEqual(st.git.uncommitted_question_ids, ['Q2']);
    assert.deepEqual(st.git.uncommitted_req_ids, ['R4']);
    assert.equal(st.reqs.find((r) => r.id === 'R1').added_commit_index, 1);
    assert.equal(st.reqs.find((r) => r.id === 'R4').added_commit_index, null);
    assert.equal(st.flows.find((f) => f.id === 'F2').scene, '音效解锁与静音切换');

    resolveQuestion(dir, 'Q2', 'WebAudio 实时合成');
    writeFile(dir, 'src/audio/sfx.ts', 'export const ding = () => true;\n');
    verifyReqs(dir);

    const c2 = commitWave(dir, { message: '新增付款成功提示音' });
    assert.equal(c2.committed, true);
    assert.deepEqual(c2.wave_decisions, ['Q2']);
    assert.deepEqual(c2.added_reqs, ['R4']);

    st = computeStatus(dir);
    assert.equal(st.git.total_commits, 2);
    assert.equal(st.git.dirty_count, 0);
    assert.deepEqual(st.git.uncommitted_question_ids, []);
    assert.deepEqual(st.git.uncommitted_req_ids, []);
    // commits are newest-first (#2 then #1)
    assert.equal(st.git.commits[0].index, 2);
    assert.deepEqual(st.git.commits[0].decision_ids, ['Q2']);
    assert.deepEqual(st.git.commits[0].added_req_ids, ['R4']);
    assert.equal(st.git.commits[1].index, 1);
    assert.deepEqual(st.git.commits[1].decision_ids, ['Q1']);
    assert.deepEqual(st.git.commits[1].added_req_ids, ['R1', 'R2', 'R3']);
    assert.equal(st.reqs.find((r) => r.id === 'R4').added_commit_index, 2);

    const dbDump = inspectDatabaseTables(dir);
    assert.deepEqual(
      dbDump.tables.map((t) => t.name),
      ['reqs', 'req_deps', 'questions', 'verifications', 'flows']
    );
  });

  it('upgrades legacy databases seamlessly and serves UI + /api/state + /api/db', async () => {
    const dir = makeTempDir('spec-legacy-');
    const legacyDir = path.join(dir, '.specflow');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyDb = new DatabaseSync(path.join(legacyDir, 'state.db'));
    legacyDb.exec(`
      CREATE TABLE reqs (id TEXT PRIMARY KEY, title TEXT NOT NULL, rule TEXT NOT NULL DEFAULT '', files_json TEXT NOT NULL DEFAULT '[]', test_cmd TEXT NOT NULL DEFAULT '', req_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
      CREATE TABLE req_deps (req_id TEXT NOT NULL, dep_id TEXT NOT NULL, PRIMARY KEY (req_id, dep_id)) STRICT;
      CREATE TABLE questions (id TEXT PRIMARY KEY, ask TEXT NOT NULL, blocks_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'open', answer TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, resolved_at TEXT) STRICT;
      CREATE TABLE verifications (req_id TEXT PRIMARY KEY, req_hash TEXT NOT NULL, file_hashes_json TEXT NOT NULL DEFAULT '{}', command TEXT NOT NULL, exit_code INTEGER NOT NULL, passed INTEGER NOT NULL, output_excerpt TEXT NOT NULL DEFAULT '', verified_at TEXT NOT NULL) STRICT;
    `);
    legacyDb
      .prepare('INSERT INTO reqs VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('R1', '旧需求', '规则', '["src/render/canvas.ts"]', 'echo ok', 'h1', '2026-01-01', '2026-01-01');
    legacyDb
      .prepare('INSERT INTO verifications VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('R1', 'h1', '{}', 'echo ok', 0, 1, '\u001b[32m✓ passed\u001b[39m', '2026-01-01');
    legacyDb.close();

    initDatabase(dir);
    const srv = await startUiServer(dir, 0);
    try {
      const stateRes = await fetch(`http://127.0.0.1:${srv.port}/api/state`);
      assert.equal(stateRes.status, 200);
      const st = await stateRes.json();
      assert.equal(st.reqs[0].module, 'render');
      assert.equal(st.reqs[0].tier, 'mvp');
      assert.equal(st.reqs[0].last_verify.output_excerpt, '✓ passed');

      const dbRes = await fetch(`http://127.0.0.1:${srv.port}/api/db`);
      assert.equal(dbRes.status, 200);
      const htmlRes = await fetch(`http://127.0.0.1:${srv.port}/`);
      assert.equal(htmlRes.status, 200);
    } finally {
      await srv.close();
    }
  });
});
