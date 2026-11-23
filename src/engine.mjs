import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { getSnapshotPath, inferModuleFromFiles, stripAnsi, withDb, withTx } from './db.mjs';
import { getGitOverview, stageAndCommit } from './git.mjs';

const VALID_TIERS = new Set(['mvp', 'v1', 'v2', 'cut']);
const TIER_RANK = { mvp: 0, v1: 1, v2: 2, cut: 3 };

export function nowIso() {
  return new Date().toISOString();
}

export function toPosixRelPath(p, repoRoot) {
  const cleaned = String(p || '').trim();
  if (!cleaned) return '';
  const rel = path.isAbsolute(cleaned) ? path.relative(repoRoot, cleaned) : cleaned;
  return rel.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function hashString(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex').slice(0, 16);
}

export function inspectFileOnDisk(repoRoot, relPath) {
  const abs = path.resolve(repoRoot, relPath);
  if (!fs.existsSync(abs)) return { hash: null, mtimeMs: 0 };
  const stat = fs.statSync(abs);
  if (!stat.isFile()) return { hash: null, mtimeMs: 0 };
  const raw = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const hash = crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
  return { hash, mtimeMs: stat.mtimeMs };
}

export function computeReqHash({ id, title, rule, deps, files, test_cmd }) {
  // module / step / tier are planning & visualization coordinates — excluded from req_hash
  const payload = JSON.stringify({
    id,
    title,
    rule,
    deps: [...deps].sort(),
    files: [...files].sort(),
    test_cmd,
  });
  return hashString(payload);
}

function mapsEqual(a, b) {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    if (keysA[i] !== keysB[i] || a[keysA[i]] !== b[keysB[i]]) return false;
  }
  return true;
}

function assertNoCycle(db, reqId, newDeps) {
  const rows = db.prepare('SELECT req_id, dep_id FROM req_deps').all();
  const adj = new Map();
  for (const r of rows) {
    if (r.req_id === reqId) continue;
    if (!adj.has(r.req_id)) adj.set(r.req_id, []);
    adj.get(r.req_id).push(r.dep_id);
  }
  adj.set(reqId, [...newDeps]);

  const visiting = new Set();
  const visited = new Set();

  function dfs(node, trail) {
    if (visiting.has(node)) {
      const idx = trail.indexOf(node);
      const cycle = [...trail.slice(idx), node].join(' -> ');
      throw new Error(`依赖存在循环：${cycle}`);
    }
    if (visited.has(node)) return;
    visiting.add(node);
    for (const next of adj.get(node) || []) {
      dfs(next, [...trail, next]);
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of adj.keys()) {
    dfs(node, [node]);
  }
}

export function writeSnapshot(repoRoot) {
  const snapshot = withDb(
    repoRoot,
    (db) => {
      const reqRows = db.prepare('SELECT * FROM reqs ORDER BY id ASC').all();
      const depRows = db.prepare('SELECT req_id, dep_id FROM req_deps ORDER BY dep_id ASC').all();
      const qRows = db.prepare('SELECT * FROM questions ORDER BY id ASC').all();
      const fRows = db.prepare('SELECT * FROM flows ORDER BY id ASC').all();

      const depsByReq = new Map();
      for (const d of depRows) {
        if (!depsByReq.has(d.req_id)) depsByReq.set(d.req_id, []);
        depsByReq.get(d.req_id).push(d.dep_id);
      }

      return {
        schema_version: 3,
        reqs: reqRows.map((r) => ({
          id: r.id,
          title: r.title,
          module: r.module,
          step: r.step || '',
          tier: r.tier || 'mvp',
          rule: r.rule,
          deps: depsByReq.get(r.id) || [],
          files: JSON.parse(r.files_json),
          test_cmd: r.test_cmd,
          req_hash: r.req_hash,
          created_at: r.created_at,
          updated_at: r.updated_at,
        })),
        questions: qRows.map((q) => ({
          id: q.id,
          ask: q.ask,
          blocks: JSON.parse(q.blocks_json),
          status: q.status,
          answer: q.answer,
          created_at: q.created_at,
          resolved_at: q.resolved_at,
        })),
        flows: fRows.map((f) => ({
          id: f.id,
          entity: f.entity,
          from_state: f.from_state,
          to_state: f.to_state,
          trigger_event: f.trigger_event,
          reqs: JSON.parse(f.reqs_json),
          created_at: f.created_at,
          updated_at: f.updated_at,
        })),
      };
    },
    { readonly: true }
  );

  const snapPath = getSnapshotPath(repoRoot);
  fs.mkdirSync(path.dirname(snapPath), { recursive: true });
  fs.writeFileSync(snapPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  return snapPath;
}

export function upsertReq(repoRoot, input) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('需求 id 不能为空');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT * FROM reqs WHERE id = ?').get(id);
      const existingDeps = existing
        ? db.prepare('SELECT dep_id FROM req_deps WHERE req_id = ? ORDER BY dep_id').all(id).map((r) => r.dep_id)
        : [];
      const existingFiles = existing ? JSON.parse(existing.files_json) : [];

      const title = input.title !== undefined ? String(input.title).trim() : existing?.title;
      if (!title) throw new Error(`新建需求 ${id} 必须提供 --title`);

      const rule = input.rule !== undefined ? String(input.rule).trim() : (existing?.rule ?? '');
      const test_cmd = input.test_cmd !== undefined ? String(input.test_cmd).trim() : (existing?.test_cmd ?? '');
      const step = input.step !== undefined ? String(input.step).trim() : (existing?.step ?? '');

      const tier = input.tier !== undefined ? String(input.tier).trim().toLowerCase() : (existing?.tier || 'mvp');
      if (!VALID_TIERS.has(tier)) {
        throw new Error(`无效的 --tier "${tier}"，可选值：mvp | v1 | v2 | cut`);
      }

      const files =
        input.files !== undefined
          ? Array.from(new Set(input.files.map((f) => toPosixRelPath(f, repoRoot)).filter(Boolean))).sort()
          : existingFiles;
      const deps =
        input.deps !== undefined
          ? Array.from(new Set(input.deps.map((d) => d.trim()).filter(Boolean))).sort()
          : existingDeps;

      const moduleName =
        input.module !== undefined && String(input.module).trim()
          ? String(input.module).trim()
          : existing?.module || inferModuleFromFiles(files);

      for (const d of deps) {
        if (d === id) throw new Error(`需求 ${id} 不能依赖自身`);
        const depRow = db.prepare('SELECT id FROM reqs WHERE id = ?').get(d);
        if (!depRow) throw new Error(`前置依赖 ${d} 不存在，请先创建 ${d}`);
      }
      assertNoCycle(db, id, deps);

      const req_hash = computeReqHash({ id, title, rule, deps, files, test_cmd });
      const ts = nowIso();

      if (existing) {
        db.prepare(
          'UPDATE reqs SET title = ?, module = ?, step = ?, tier = ?, rule = ?, files_json = ?, test_cmd = ?, req_hash = ?, updated_at = ? WHERE id = ?'
        ).run(title, moduleName, step, tier, rule, JSON.stringify(files), test_cmd, req_hash, ts, id);
      } else {
        db.prepare(
          'INSERT INTO reqs (id, title, module, step, tier, rule, files_json, test_cmd, req_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(id, title, moduleName, step, tier, rule, JSON.stringify(files), test_cmd, req_hash, ts, ts);
      }

      db.prepare('DELETE FROM req_deps WHERE req_id = ?').run(id);
      const insertDep = db.prepare('INSERT INTO req_deps (req_id, dep_id) VALUES (?, ?)');
      for (const d of deps) insertDep.run(id, d);

      return { id, title, module: moduleName, step, tier, rule, deps, files, test_cmd, req_hash, created: !existing };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeReq(repoRoot, id) {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM reqs WHERE id = ?').get(id);
      if (!existing) throw new Error(`需求 ${id} 不存在`);

      const dependents = db
        .prepare('SELECT req_id FROM req_deps WHERE dep_id = ? ORDER BY req_id')
        .all(id)
        .map((r) => r.req_id);
      if (dependents.length > 0) {
        throw new Error(`无法删除 ${id}：下游需求 [${dependents.join(', ')}] 仍依赖它，请先移除依赖或一并删除`);
      }

      db.prepare('DELETE FROM reqs WHERE id = ?').run(id);

      // Clean references in questions and flows
      const qs = db.prepare('SELECT id, blocks_json FROM questions').all();
      const updQ = db.prepare('UPDATE questions SET blocks_json = ? WHERE id = ?');
      for (const q of qs) {
        const blocks = JSON.parse(q.blocks_json);
        const filtered = blocks.filter((b) => b !== id);
        if (filtered.length !== blocks.length) updQ.run(JSON.stringify(filtered), q.id);
      }

      const fls = db.prepare('SELECT id, reqs_json FROM flows').all();
      const updF = db.prepare('UPDATE flows SET reqs_json = ? WHERE id = ?');
      for (const f of fls) {
        const rids = JSON.parse(f.reqs_json);
        const filtered = rids.filter((r) => r !== id);
        if (filtered.length !== rids.length) updF.run(JSON.stringify(filtered), f.id);
      }

      return { removed: id };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function upsertFlow(repoRoot, input) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('状态流转 id 不能为空');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT * FROM flows WHERE id = ?').get(id);
      const rawScene = input.scene !== undefined ? input.scene : input.entity;
      const entity =
        rawScene !== undefined && String(rawScene).trim()
          ? String(rawScene).trim()
          : existing?.entity || '主流程';
      const from_state = input.from_state !== undefined ? String(input.from_state).trim() : existing?.from_state;
      const to_state = input.to_state !== undefined ? String(input.to_state).trim() : existing?.to_state;
      if (!from_state || !to_state) {
        throw new Error(`状态流转 ${id} 必须提供 --from 与 --to`);
      }
      const trigger_event = input.trigger_event !== undefined ? String(input.trigger_event).trim() : (existing?.trigger_event ?? '');
      const reqs = input.reqs !== undefined
        ? Array.from(new Set(input.reqs.map((r) => r.trim()).filter(Boolean))).sort()
        : existing
          ? JSON.parse(existing.reqs_json)
          : [];

      for (const rid of reqs) {
        const exists = db.prepare('SELECT id FROM reqs WHERE id = ?').get(rid);
        if (!exists) throw new Error(`挂载的目标需求 ${rid} 不存在`);
      }

      const ts = nowIso();
      if (existing) {
        db.prepare(
          'UPDATE flows SET entity = ?, from_state = ?, to_state = ?, trigger_event = ?, reqs_json = ?, updated_at = ? WHERE id = ?'
        ).run(entity, from_state, to_state, trigger_event, JSON.stringify(reqs), ts, id);
      } else {
        db.prepare(
          'INSERT INTO flows (id, entity, from_state, to_state, trigger_event, reqs_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(id, entity, from_state, to_state, trigger_event, JSON.stringify(reqs), ts, ts);
      }

      return { id, scene: entity, entity, from_state, to_state, trigger_event, reqs, created: !existing };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeFlow(repoRoot, id) {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM flows WHERE id = ?').get(id);
      if (!existing) throw new Error(`状态流转 ${id} 不存在`);
      db.prepare('DELETE FROM flows WHERE id = ?').run(id);
      return { removed: id };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function addQuestion(repoRoot, { id, ask, blocks = [] }) {
  const qid = String(id || '').trim();
  const text = String(ask || '').trim();
  if (!qid) throw new Error('问题 id 不能为空');
  if (!text) throw new Error('问题内容 --ask 不能为空');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const cleanBlocks = Array.from(new Set(blocks.map((b) => b.trim()).filter(Boolean))).sort();
      for (const b of cleanBlocks) {
        if (b === '*') continue;
        const exists = db.prepare('SELECT id FROM reqs WHERE id = ?').get(b);
        if (!exists) throw new Error(`阻塞目标需求 ${b} 不存在`);
      }
      const ts = nowIso();
      const existing = db.prepare('SELECT id FROM questions WHERE id = ?').get(qid);
      if (existing) {
        db.prepare(
          'UPDATE questions SET ask = ?, blocks_json = ?, status = ?, answer = ?, resolved_at = NULL WHERE id = ?'
        ).run(text, JSON.stringify(cleanBlocks), 'open', '', qid);
      } else {
        db.prepare(
          'INSERT INTO questions (id, ask, blocks_json, status, answer, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, NULL)'
        ).run(qid, text, JSON.stringify(cleanBlocks), 'open', '', ts);
      }
      return { id: qid, ask: text, blocks: cleanBlocks, status: 'open' };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function resolveQuestion(repoRoot, id, answer = '') {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM questions WHERE id = ?').get(id);
      if (!existing) throw new Error(`问题 ${id} 不存在`);
      const ts = nowIso();
      db.prepare('UPDATE questions SET status = ?, answer = ?, resolved_at = ? WHERE id = ?').run(
        'resolved',
        String(answer || '').trim(),
        ts,
        id
      );
      return { id, status: 'resolved', answer: String(answer || '').trim(), resolved_at: ts };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function correlateGitAndDecisions(gitRaw, questions, allReqs = []) {
  const ascCommits = [...(gitRaw.commits || [])].sort((a, b) => a.index - b.index);
  const qById = new Map(questions.map((q) => [q.id, q]));
  const reqById = new Map(allReqs.map((r) => [r.id, r]));
  const assignedQ = new Set();
  const commitDecisionsMap = new Map(ascCommits.map((c) => [c.short_sha, []]));

  // Pass 1 (Decisions): Explicit Git trailer binding (Spec-Wave-Decisions: Q1, Q2)
  for (const c of ascCommits) {
    const list = commitDecisionsMap.get(c.short_sha);
    for (const qid of c.trailer_decisions || []) {
      if (qById.has(qid) && !assignedQ.has(qid)) {
        list.push(qid);
        assignedQ.add(qid);
      }
    }
  }

  // Pass 2 (Decisions): Chronological timestamp-window fallback ONLY for legacy/manual commits
  for (const q of questions) {
    if (assignedQ.has(q.id) || q.status !== 'resolved') continue;
    const resolvedSec = Math.floor((Date.parse(q.resolved_at || q.created_at) || 0) / 1000);
    for (const c of ascCommits) {
      if (c.has_wave_trailer) continue;
      const commitSec = Math.floor((Date.parse(c.committed_at) || 0) / 1000);
      if (commitSec >= resolvedSec) {
        commitDecisionsMap.get(c.short_sha).push(q.id);
        assignedQ.add(q.id);
        break;
      }
    }
  }

  // Pass 1 (Req Origins): Explicit Spec-Added-Reqs or chronological set-difference on trailer_reqs
  const assignedReqOrigin = new Map();
  const commitAddedMap = new Map(ascCommits.map((c) => [c.short_sha, []]));
  for (const c of ascCommits) {
    const addedBucket = commitAddedMap.get(c.short_sha);
    const candidates =
      c.trailer_added_reqs && c.trailer_added_reqs.length > 0
        ? c.trailer_added_reqs
        : c.trailer_reqs || [];
    for (const rid of candidates) {
      if (reqById.has(rid) && !assignedReqOrigin.has(rid)) {
        assignedReqOrigin.set(rid, { commit_index: c.index, commit_sha: c.short_sha });
        addedBucket.push(rid);
      }
    }
  }

  // Pass 2 (Req Origins): Timestamp fallback for legacy/manual commits (or cut reqs in pre-v0.3.2 commits)
  for (const r of allReqs) {
    if (assignedReqOrigin.has(r.id)) continue;
    const createdSec = Math.floor((Date.parse(r.created_at) || 0) / 1000);
    for (const c of ascCommits) {
      if (c.has_wave_trailer && c.trailer_added_reqs && c.trailer_added_reqs.length > 0) continue;
      if (c.has_wave_trailer && r.state !== 'cut') continue;
      const commitSec = Math.floor((Date.parse(c.committed_at) || 0) / 1000);
      if (commitSec >= createdSec) {
        assignedReqOrigin.set(r.id, { commit_index: c.index, commit_sha: c.short_sha });
        commitAddedMap.get(c.short_sha).push(r.id);
        break;
      }
    }
  }

  const latestCommitSec =
    ascCommits.length > 0
      ? Math.floor((Date.parse(ascCommits[ascCommits.length - 1].committed_at) || 0) / 1000)
      : 0;

  for (const r of allReqs) {
    const origin = assignedReqOrigin.get(r.id) || null;
    r.added_commit_index = origin ? origin.commit_index : null;
    r.added_commit_sha = origin ? origin.commit_sha : null;
    const updatedSec = Math.floor((Date.parse(r.updated_at) || 0) / 1000);
    r.in_current_wave =
      !gitRaw.enabled ||
      origin === null ||
      (r.state !== 'green' && r.state !== 'cut') ||
      (latestCommitSec > 0 && updatedSec > latestCommitSec);
  }

  const uncommittedReqIds = allReqs.filter((r) => r.in_current_wave).map((r) => r.id);

  const qCommitMeta = new Map();
  for (const c of ascCommits) {
    for (const qid of commitDecisionsMap.get(c.short_sha) || []) {
      qCommitMeta.set(qid, { commit_sha: c.short_sha, commit_index: c.index });
    }
  }

  const enrichedQuestions = questions.map((q) => {
    const meta = qCommitMeta.get(q.id);
    return {
      ...q,
      commit_sha: meta?.commit_sha || null,
      commit_index: meta?.commit_index || null,
    };
  });

  const enrichedCommits = (gitRaw.commits || []).map((c) => ({
    index: c.index,
    short_sha: c.short_sha,
    full_sha: c.full_sha,
    subject: c.subject,
    committed_at: c.committed_at,
    decision_ids: commitDecisionsMap.get(c.short_sha) || [],
    added_req_ids: commitAddedMap.get(c.short_sha) || [],
    req_ids: c.trailer_reqs || [],
  }));

  const uncommittedQuestionIds = enrichedQuestions
    .filter((q) => !q.commit_sha)
    .map((q) => q.id);

  return {
    questions: enrichedQuestions,
    git: {
      enabled: gitRaw.enabled,
      branch: gitRaw.branch,
      head_sha: gitRaw.head_sha,
      total_commits: gitRaw.total_commits,
      dirty_count: gitRaw.dirty_count,
      commits: enrichedCommits,
      uncommitted_question_ids: uncommittedQuestionIds,
      uncommitted_req_ids: uncommittedReqIds,
    },
  };
}

export function computeStatus(repoRoot, { focus = false, includeGit = true } = {}) {
  return withDb(
    repoRoot,
    (db) => {
      const reqRows = db.prepare('SELECT * FROM reqs ORDER BY created_at ASC, id ASC').all();
      const depRows = db.prepare('SELECT req_id, dep_id FROM req_deps ORDER BY dep_id ASC').all();
      const qRows = db.prepare('SELECT * FROM questions ORDER BY created_at ASC, id ASC').all();
      const vRows = db.prepare('SELECT * FROM verifications').all();
      const fRows = db.prepare('SELECT * FROM flows ORDER BY created_at ASC, id ASC').all();

      const depsMap = new Map();
      const revDepsMap = new Map();
      for (const r of reqRows) {
        depsMap.set(r.id, []);
        revDepsMap.set(r.id, []);
      }
      for (const d of depRows) {
        if (depsMap.has(d.req_id)) depsMap.get(d.req_id).push(d.dep_id);
        if (revDepsMap.has(d.dep_id)) revDepsMap.get(d.dep_id).push(d.req_id);
      }

      const verifyMap = new Map(vRows.map((v) => [v.req_id, v]));
      const questions = qRows.map((q) => ({
        id: q.id,
        ask: q.ask,
        blocks: JSON.parse(q.blocks_json),
        status: q.status,
        answer: q.answer,
        created_at: q.created_at,
        resolved_at: q.resolved_at,
      }));
      const openQuestions = questions.filter((q) => q.status === 'open');

      // Pass 1: Intrinsic state per requirement (cut / question / green / stale / failed / candidate_work)
      const byId = new Map();
      for (const row of reqRows) {
        const deps = depsMap.get(row.id) || [];
        const files = JSON.parse(row.files_json);
        const tier = VALID_TIERS.has(row.tier) ? row.tier : 'mvp';
        const moduleName = row.module || inferModuleFromFiles(files);
        const step = row.step || moduleName;
        const createdAtMs = Date.parse(row.created_at) || 0;

        const currentFileHashes = {};
        let anyFileTouchedSinceCreate = false;
        for (const f of files) {
          const info = inspectFileOnDisk(repoRoot, f);
          currentFileHashes[f] = info.hash;
          if (info.hash !== null && info.mtimeMs > createdAtMs + 5) {
            anyFileTouchedSinceCreate = true;
          }
        }

        const blockingQuestions = openQuestions
          .filter((q) => q.blocks.length === 0 || q.blocks.includes('*') || q.blocks.includes(row.id))
          .map((q) => q.id);

        const lastVerify = verifyMap.get(row.id) || null;
        const lastFileHashes = lastVerify ? JSON.parse(lastVerify.file_hashes_json) : null;

        let state = 'ready';
        let staleReason = '';

        if (tier === 'cut') {
          state = 'cut';
        } else if (blockingQuestions.length > 0) {
          state = 'question';
        } else if (lastVerify && lastVerify.passed === 1) {
          const sameReqHash = lastVerify.req_hash === row.req_hash;
          const sameFiles = mapsEqual(lastFileHashes, currentFileHashes);
          if (sameReqHash && sameFiles) {
            state = 'green';
          } else {
            state = 'stale';
            if (!sameReqHash && !sameFiles) staleReason = '需求规则与关联文件均已变化';
            else if (!sameReqHash) staleReason = '需求规则或依赖已更新';
            else staleReason = '关联源码文件已改动（需重跑防改崩）';
          }
        } else if (lastVerify && lastVerify.passed === 0) {
          const sameReqHash = lastVerify.req_hash === row.req_hash;
          const sameFiles = mapsEqual(lastFileHashes, currentFileHashes);
          state = sameReqHash && sameFiles ? 'failed' : 'building';
        } else {
          // Never verified yet: distinguish `ready` vs `building` (files touched since req creation)
          state = anyFileTouchedSinceCreate ? 'building' : 'ready';
        }

        byId.set(row.id, {
          id: row.id,
          title: row.title,
          module: moduleName,
          step,
          tier,
          rule: row.rule,
          deps,
          dependents: revDepsMap.get(row.id) || [],
          files,
          test_cmd: row.test_cmd,
          req_hash: row.req_hash,
          created_at: row.created_at,
          updated_at: row.updated_at,
          state,
          waiting_on: [],
          stale_reason: staleReason,
          blocking_questions: blockingQuestions,
          _touched_since_create: anyFileTouchedSinceCreate,
          last_verify: lastVerify
            ? {
                passed: lastVerify.passed === 1,
                exit_code: lastVerify.exit_code,
                duration_ms: lastVerify.duration_ms || 0,
                command: lastVerify.command,
                verified_at: lastVerify.verified_at,
                output_excerpt: stripAnsi(lastVerify.output_excerpt),
              }
            : null,
        });
      }

      // Pass 2: Propagate upstream non-green -> downstream `green` becomes `stale`
      let changed = true;
      while (changed) {
        changed = false;
        for (const r of byId.values()) {
          if (r.state === 'green') {
            const badDep = r.deps.find((d) => byId.get(d)?.state !== 'green');
            if (badDep) {
              r.state = 'stale';
              r.stale_reason = `上游依赖 ${badDep} 状态非绿`;
              changed = true;
            }
          }
        }
      }

      // Pass 3: Resolve `waiting` vs `ready` vs `building` based on upstream `deps`
      const brokenWarnings = [];
      for (const r of byId.values()) {
        if (r.state === 'cut') continue;
        const unmetDeps = r.deps.filter((d) => byId.get(d)?.state !== 'green');
        r.waiting_on = unmetDeps;

        // Check broken/inverted scope warnings (e.g. active req depends on cut req, or MVP depends on v2)
        for (const d of r.deps) {
          const depObj = byId.get(d);
          if (!depObj) continue;
          if (depObj.tier === 'cut') {
            brokenWarnings.push(`${r.id} 依赖已被延后砍掉的 ${d}`);
          } else if (TIER_RANK[r.tier] < TIER_RANK[depObj.tier]) {
            brokenWarnings.push(`${r.id}(${r.tier.toUpperCase()}) 依赖了更晚版本层的 ${d}(${depObj.tier.toUpperCase()})`);
          }
        }

        // If unverified (`ready` or `building`) and hasn't started touching files yet, wait if upstream isn't green
        if (r.state === 'ready' && unmetDeps.length > 0) {
          r.state = 'waiting';
        }
      }

      const depthMemo = new Map();
      function getWave(id) {
        if (depthMemo.has(id)) return depthMemo.get(id);
        const r = byId.get(id);
        if (!r || r.deps.length === 0) {
          depthMemo.set(id, 0);
          return 0;
        }
        const d = 1 + Math.max(...r.deps.map(getWave));
        depthMemo.set(id, d);
        return d;
      }

      const allReqs = Array.from(byId.values()).map(({ _touched_since_create, ...r }) => ({
        ...r,
        wave: getWave(r.id),
      }));

      // Focus set: active non-green (excluding cut) + 1-hop upstream anchors
      const activeIds = new Set(allReqs.filter((r) => r.state !== 'green' && r.state !== 'cut').map((r) => r.id));
      const focusIds = new Set(activeIds);
      for (const id of activeIds) {
        for (const d of byId.get(id).deps) focusIds.add(d);
      }
      for (const r of allReqs) {
        r.in_focus = activeIds.size === 0 ? r.state !== 'cut' : focusIds.has(r.id);
      }

      const visibleReqs = focus && activeIds.size > 0 ? allReqs.filter((r) => r.in_focus) : allReqs;

      const counts = {
        total: allReqs.length,
        active_total: allReqs.filter((r) => r.state !== 'cut').length,
        green: 0,
        question: 0,
        waiting: 0,
        ready: 0,
        building: 0,
        stale: 0,
        failed: 0,
        cut: 0,
      };
      for (const r of allReqs) counts[r.state]++;

      const nextReady = allReqs
        .filter(
          (r) =>
            (r.state === 'ready' || r.state === 'building' || r.state === 'stale' || r.state === 'failed') &&
            r.waiting_on.length === 0
        )
        .map((r) => r.id);

      const moduleMap = new Map();
      const fileMap = new Map();
      const stepSet = new Set();

      for (const r of allReqs) {
        stepSet.add(r.step);
        if (!moduleMap.has(r.module)) {
          moduleMap.set(r.module, { name: r.module, total: 0, green: 0, req_ids: [] });
        }
        const m = moduleMap.get(r.module);
        if (r.state !== 'cut') {
          m.total++;
          if (r.state === 'green') m.green++;
        }
        m.req_ids.push(r.id);

        if (r.state !== 'cut') {
          for (const f of r.files) {
            if (!fileMap.has(f)) fileMap.set(f, []);
            fileMap.get(f).push(r.id);
          }
        }
      }

      const modules = Array.from(moduleMap.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
      const steps = Array.from(stepSet).sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));

      const fileCoupling = Array.from(fileMap.entries())
        .map(([file, req_ids]) => ({
          file,
          module: inferModuleFromFiles([file]),
          req_ids,
          is_hotspot: req_ids.length >= 2,
        }))
        .sort((a, b) => b.req_ids.length - a.req_ids.length || a.file.localeCompare(b.file));

      const flows = fRows.map((f) => ({
        id: f.id,
        scene: f.entity,
        entity: f.entity,
        from_state: f.from_state,
        to_state: f.to_state,
        trigger_event: f.trigger_event,
        reqs: JSON.parse(f.reqs_json),
      }));

      const gitOverview = includeGit
        ? getGitOverview(repoRoot)
        : {
            enabled: false,
            branch: '',
            head_sha: '',
            total_commits: 0,
            dirty_count: 0,
            commits: [],
          };
      const correlated = correlateGitAndDecisions(gitOverview, questions, allReqs);

      const canCode = counts.active_total > 0 && openQuestions.length === 0;
      const codeBlockReason =
        counts.active_total === 0
          ? '尚未录入任何有效需求节点，请先拆解需求并执行 spec req set'
          : openQuestions.length > 0
            ? `存在 ${openQuestions.length} 个未决问题 [${openQuestions.map((q) => q.id).join(', ')}]，请先在对话中拍板`
            : '';

      const canCommit = canCode && counts.green === counts.active_total;

      return {
        repo_root: repoRoot,
        can_code: canCode,
        code_block_reason: codeBlockReason,
        can_commit: canCommit,
        broken_warnings: brokenWarnings,
        summary: counts,
        next_ready: nextReady,
        open_questions: openQuestions,
        questions: correlated.questions,
        reqs: visibleReqs,
        all_reqs_count: allReqs.length,
        modules,
        steps,
        file_coupling: fileCoupling,
        flows,
        git: correlated.git,
      };
    },
    { readonly: true }
  );
}

export function verifyReqs(repoRoot, { targetId = null, all = false } = {}) {
  const status = computeStatus(repoRoot);
  let targets = [];
  if (targetId) {
    const found = status.reqs.find((r) => r.id === targetId);
    if (!found) throw new Error(`需求 ${targetId} 不存在`);
    if (found.state === 'cut') throw new Error(`需求 ${targetId} 当前已设为延后(cut)，无需验证`);
    if (found.blocking_questions.length > 0) {
      throw new Error(`需求 ${targetId} 仍被未决问题 [${found.blocking_questions.join(', ')}] 阻塞，请先解决`);
    }
    targets = [found];
  } else if (all) {
    targets = status.reqs.filter((r) => r.state !== 'cut' && r.blocking_questions.length === 0);
  } else {
    targets = status.reqs.filter((r) => r.state !== 'green' && r.state !== 'cut' && r.blocking_questions.length === 0);
  }

  targets.sort((a, b) => a.wave - b.wave || a.id.localeCompare(b.id));

  const results = [];
  for (const r of targets) {
    if (!r.test_cmd) {
      throw new Error(`需求 ${r.id} 未设置 --test 验证命令，无法验证`);
    }
    const fileHashes = {};
    for (const f of r.files) {
      fileHashes[f] = inspectFileOnDisk(repoRoot, f).hash;
    }

    const t0 = Date.now();
    const run = spawnSync(r.test_cmd, {
      cwd: repoRoot,
      shell: true,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
    const durationMs = Date.now() - t0;

    const exitCode = typeof run.status === 'number' ? run.status : 1;
    const passed = exitCode === 0 ? 1 : 0;
    const combined = stripAnsi(`${run.stdout || ''}${run.stderr ? `\n${run.stderr}` : ''}`).trim();
    const excerpt = combined.length > 2000 ? combined.slice(-2000) : combined;
    const ts = nowIso();

    withDb(repoRoot, (db) => {
      db.prepare(
        `INSERT INTO verifications (req_id, req_hash, file_hashes_json, command, exit_code, passed, duration_ms, output_excerpt, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(req_id) DO UPDATE SET
           req_hash = excluded.req_hash,
           file_hashes_json = excluded.file_hashes_json,
           command = excluded.command,
           exit_code = excluded.exit_code,
           passed = excluded.passed,
           duration_ms = excluded.duration_ms,
           output_excerpt = excluded.output_excerpt,
           verified_at = excluded.verified_at`
      ).run(r.id, r.req_hash, JSON.stringify(fileHashes), r.test_cmd, exitCode, passed, durationMs, excerpt, ts);
    });

    results.push({
      id: r.id,
      title: r.title,
      command: r.test_cmd,
      exit_code: exitCode,
      duration_ms: durationMs,
      passed: passed === 1,
      output_excerpt: excerpt,
    });
  }

  writeSnapshot(repoRoot);
  const after = computeStatus(repoRoot);
  return {
    verified_count: results.length,
    all_passed: results.every((x) => x.passed),
    results,
    summary: after.summary,
    can_commit: after.can_commit,
  };
}

export function commitWave(repoRoot, { message = '' } = {}) {
  const st = computeStatus(repoRoot);
  if (st.open_questions.length > 0) {
    throw new Error(`禁止提交存档：仍有未决问题 [${st.open_questions.map((q) => q.id).join(', ')}]`);
  }
  if (st.summary.active_total === 0) {
    throw new Error('禁止提交存档：当前没有任何有效需求节点');
  }
  const notGreen = st.reqs.filter((r) => r.state !== 'green' && r.state !== 'cut');
  if (notGreen.length > 0) {
    throw new Error(
      `禁止提交存档：以下需求尚未落地跑绿 [${notGreen.map((r) => `${r.id}(${r.state})`).join(', ')}]，请先运行 spec verify`
    );
  }

  const activeIds = st.reqs.filter((r) => r.state === 'green').map((r) => r.id);
  const waveAddedIds = st.reqs.filter((r) => r.added_commit_index === null).map((r) => r.id);
  const waveDecisionIds = st.git?.uncommitted_question_ids || [];
  const cleanMsg = String(message || '').trim() || '完成需求验证存档';

  const trailers = [];
  if (waveAddedIds.length > 0) {
    trailers.push(`Spec-Added-Reqs: ${waveAddedIds.join(', ')}`);
  }
  if (waveDecisionIds.length > 0) {
    trailers.push(`Spec-Wave-Decisions: ${waveDecisionIds.join(', ')}`);
  }
  trailers.push(`Spec-Active-Reqs: ${activeIds.join(', ')}`);
  const fullCommitMsg = `${cleanMsg}\n\n${trailers.join('\n')}`;

  writeSnapshot(repoRoot);
  const gitRes = stageAndCommit(repoRoot, fullCommitMsg);

  return {
    committed: gitRes.committed,
    commit_sha: gitRes.short_sha,
    message: cleanMsg,
    added_reqs: waveAddedIds,
    wave_decisions: waveDecisionIds,
    active_reqs: activeIds,
    note: gitRes.note || '',
  };
}
