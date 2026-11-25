import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  getPrototypesDir,
  getSnapshotPath,
  getTableColumns,
  hashFeatureSpec,
  hasTable,
  inferModuleFromFiles,
  SPEC_DIR,
  PROTOTYPES_SUBDIR,
  stripAnsi,
  withDb,
  withTx,
} from './db.mjs';
import { getGitOverview, stageAndCommit } from './git.mjs';

const VALID_FORMS = new Set(['cli', 'web', 'desktop']);
const VALID_MODULE_KINDS = new Set(['module', 'screen']);
const VALID_PLANS = new Set(['active', 'later', 'cut']);
const ALLOWED_PROTO_EXTS = new Set(['.html', '.htm', '.svg']);

const IMPLICIT_TERMINAL_NAMES = new Set([
  'done',
  'completed',
  'complete',
  'closed',
  'cancelled',
  'canceled',
  'finished',
  'terminated',
  'archived',
  'gameover',
  'game_over',
  'end',
  'ended',
  'exit',
  'exited',
  'succeeded',
  'aborted',
  '已完成',
  '已结束',
  '已关闭',
  '已取消',
  '已归档',
  '已结算',
  '已退款',
  '已销毁',
  '已终止',
  '终态',
  '终局',
]);

export function nowIso() {
  return new Date().toISOString();
}

export function hashString(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex').slice(0, 16);
}

export function computeFeatureHash({ id, title, rule, deps = [], verify_cmd = '' }) {
  return hashFeatureSpec({ id, title, rule, deps, verify_cmd });
}

export function isImplicitTerminalState(stateName = '') {
  const raw = String(stateName || '').trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  if (IMPLICIT_TERMINAL_NAMES.has(lower) || IMPLICIT_TERMINAL_NAMES.has(raw)) return true;
  if (/(\[终态\]|\(终态\)|（终态）|\[final\]|\(final\))$/i.test(raw)) return true;
  return false;
}

export function normalizePrototypeRelPath(repoRoot, rawPath) {
  const cleaned = String(rawPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  if (!cleaned) return '';

  const protoDir = path.resolve(repoRoot, SPEC_DIR, PROTOTYPES_SUBDIR);
  let subRel = cleaned;
  if (subRel.startsWith(`${SPEC_DIR}/${PROTOTYPES_SUBDIR}/`)) {
    subRel = subRel.slice(`${SPEC_DIR}/${PROTOTYPES_SUBDIR}/`.length);
  } else if (subRel.startsWith(`${PROTOTYPES_SUBDIR}/`)) {
    subRel = subRel.slice(`${PROTOTYPES_SUBDIR}/`.length);
  }

  const candidateAbs = path.resolve(protoDir, subRel);
  const relBack = path.relative(protoDir, candidateAbs);
  if (!relBack || relBack.startsWith('..') || path.isAbsolute(relBack)) {
    throw new Error('原型路径必须位于 .spec/prototypes/ 目录内，禁止路径穿越');
  }

  const ext = path.extname(candidateAbs).toLowerCase();
  if (!ALLOWED_PROTO_EXTS.has(ext)) {
    throw new Error(
      `原型文件 "${cleaned}" 格式不支持（仅允许 .html / .htm / .svg 静态原型草图）`
    );
  }

  return `${SPEC_DIR}/${PROTOTYPES_SUBDIR}/${relBack.replace(/\\/g, '/')}`;
}

function parseCharterFormAndNote(rawForm, rawNote) {
  if (rawForm === undefined) {
    return {
      form: undefined,
      form_note: rawNote !== undefined ? String(rawNote).trim() : undefined,
    };
  }
  const str = String(rawForm || '').trim();
  if (!str) {
    return {
      form: '',
      form_note: rawNote !== undefined ? String(rawNote).trim() : undefined,
    };
  }
  const match = str.match(/^(cli|web|desktop)(?:[\s:：\-—|]+(.*))?$/i);
  if (!match) {
    throw new Error(
      `无效的产品形态 --form "${str}"，可选值：cli | web | desktop（可配合 --note 填写窗口/视觉基调说明）`
    );
  }
  const form = match[1].toLowerCase();
  const inlineNote = (match[2] || '').trim();
  const finalNote =
    rawNote !== undefined ? String(rawNote).trim() : inlineNote ? inlineNote : undefined;
  return { form, form_note: finalNote };
}

function assertNoCycle(db, featId, newDeps, extraAdj = null) {
  const adj = new Map();
  if (extraAdj) {
    for (const [k, v] of extraAdj.entries()) {
      adj.set(k, [...v]);
    }
  } else {
    const rows = db.prepare('SELECT feat_id, dep_id FROM feature_deps').all();
    for (const r of rows) {
      if (r.feat_id === featId) continue;
      if (!adj.has(r.feat_id)) adj.set(r.feat_id, []);
      adj.get(r.feat_id).push(r.dep_id);
    }
  }
  if (featId) {
    adj.set(featId, [...newDeps]);
  }

  const visiting = new Set();
  const visited = new Set();

  function dfs(node, trail) {
    if (visiting.has(node)) {
      const idx = trail.indexOf(node);
      const cycle = [...trail.slice(idx), node].join(' -> ');
      throw new Error(`功能依赖存在循环：${cycle}`);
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
      if (!hasTable(db, 'features')) {
        return null;
      }
      const charterRow = hasTable(db, 'charter')
        ? db.prepare('SELECT * FROM charter WHERE id = 1').get()
        : null;
      const modRows = db.prepare('SELECT * FROM modules ORDER BY created_at ASC, id ASC').all();
      const featRows = db.prepare('SELECT * FROM features ORDER BY created_at ASC, id ASC').all();
      const depRows = db
        .prepare('SELECT feat_id, dep_id FROM feature_deps ORDER BY dep_id ASC')
        .all();
      const qRows = db.prepare('SELECT * FROM questions ORDER BY created_at ASC, id ASC').all();
      const fRows = db.prepare('SELECT * FROM flows ORDER BY created_at ASC, id ASC').all();

      const depsByFeat = new Map();
      for (const d of depRows) {
        if (!depsByFeat.has(d.feat_id)) depsByFeat.set(d.feat_id, []);
        depsByFeat.get(d.feat_id).push(d.dep_id);
      }

      return {
        schema_version: 4,
        charter: charterRow
          ? {
              goal: charterRow.goal,
              form: charterRow.form,
              form_note: charterRow.form_note,
              non_goals: JSON.parse(charterRow.non_goals_json || '[]'),
              updated_at: charterRow.updated_at,
            }
          : {
              goal: '',
              form: '',
              form_note: '',
              non_goals: [],
              updated_at: null,
            },
        modules: modRows.map((m) => ({
          id: m.id,
          title: m.title,
          kind: m.kind,
          responsibility: m.responsibility,
          layout: m.layout,
          prototype: m.prototype,
          created_at: m.created_at,
          updated_at: m.updated_at,
        })),
        features: featRows.map((f) => ({
          id: f.id,
          parent_id: f.parent_id,
          title: f.title,
          rule: f.rule,
          deps: depsByFeat.get(f.id) || [],
          plan: f.plan,
          verify_cmd: f.verify_cmd,
          feat_hash: f.feat_hash,
          created_at: f.created_at,
          updated_at: f.updated_at,
        })),
        flows: fRows.map((fl) => ({
          id: fl.id,
          scene: fl.scene,
          from_state: fl.from_state,
          to_state: fl.to_state,
          trigger_event: fl.trigger_event,
          features: JSON.parse(fl.features_json || '[]'),
          is_terminal: fl.is_terminal === 1,
          created_at: fl.created_at,
          updated_at: fl.updated_at,
        })),
        questions: qRows.map((q) => ({
          id: q.id,
          ask: q.ask,
          blocks: JSON.parse(q.blocks_json || '[]'),
          status: q.status,
          answer: q.answer,
          created_at: q.created_at,
          resolved_at: q.resolved_at,
        })),
      };
    },
    { readonly: true }
  );

  const snapPath = getSnapshotPath(repoRoot);
  if (!snapshot) return snapPath;
  fs.mkdirSync(path.dirname(snapPath), { recursive: true });
  fs.writeFileSync(snapPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  return snapPath;
}

export function setCharter(repoRoot, input = {}) {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT * FROM charter WHERE id = 1').get();
      const parsedForm = parseCharterFormAndNote(input.form, input.form_note);

      const goal =
        input.goal !== undefined ? String(input.goal).trim() : existing ? existing.goal : '';
      const form =
        parsedForm.form !== undefined ? parsedForm.form : existing ? existing.form : '';
      if (form && !VALID_FORMS.has(form)) {
        throw new Error(`无效的产品形态 "${form}"，可选值：cli | web | desktop`);
      }
      const form_note =
        parsedForm.form_note !== undefined
          ? parsedForm.form_note
          : existing
            ? existing.form_note
            : '';

      const existingNonGoals = existing ? JSON.parse(existing.non_goals_json || '[]') : [];
      const non_goals =
        input.non_goals !== undefined
          ? Array.from(
              new Set(
                input.non_goals
                  .map((s) => String(s || '').trim())
                  .filter(Boolean)
              )
            )
          : existingNonGoals;

      const ts = nowIso();
      db.prepare(
        `INSERT INTO charter (id, goal, form, form_note, non_goals_json, updated_at)
         VALUES (1, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           goal = excluded.goal,
           form = excluded.form,
           form_note = excluded.form_note,
           non_goals_json = excluded.non_goals_json,
           updated_at = excluded.updated_at`
      ).run(goal, form, form_note, JSON.stringify(non_goals), ts);

      return {
        goal,
        form,
        form_note,
        non_goals,
        is_locked: Boolean(goal && form && non_goals.length > 0),
        updated_at: ts,
      };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function clearCharter(repoRoot) {
  withDb(repoRoot, (db) =>
    withTx(db, () => {
      db.prepare('DELETE FROM charter WHERE id = 1').run();
    })
  );
  writeSnapshot(repoRoot);
  return { cleared: true };
}

export function upsertModule(repoRoot, input = {}) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('模块/界面 id 不能为空');
  if (id === '*') throw new Error('模块/界面 id 不能为 "*"');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const featCollision = db.prepare('SELECT id FROM features WHERE id = ?').get(id);
      if (featCollision) {
        throw new Error(`ID 冲突："${id}" 已被用作二级功能节点（Feature），请更换一级模块 ID`);
      }

      const existing = db.prepare('SELECT * FROM modules WHERE id = ?').get(id);
      const title = input.title !== undefined ? String(input.title).trim() : existing?.title;
      if (!title) throw new Error(`新建一级模块/界面 ${id} 必须提供 --title`);

      const hasExplicitScreenAttrs = Boolean(
        (input.layout !== undefined && String(input.layout).trim()) ||
          (input.prototype !== undefined && String(input.prototype).trim())
      );

      const inferredKind =
        input.kind !== undefined
          ? String(input.kind).trim().toLowerCase()
          : hasExplicitScreenAttrs
            ? 'screen'
            : existing?.kind || 'module';

      if (!VALID_MODULE_KINDS.has(inferredKind)) {
        throw new Error(`无效的 --kind "${inferredKind}"，可选值：module | screen`);
      }

      if (inferredKind === 'module' && hasExplicitScreenAttrs) {
        throw new Error(
          `纯后台模块 ${id} (--kind module) 不支持 --layout 或 --prototype；若为界面节点请使用 --kind screen`
        );
      }

      const responsibility =
        input.responsibility !== undefined
          ? String(input.responsibility).trim()
          : existing?.responsibility ?? '';

      const rawLayout =
        input.layout !== undefined ? String(input.layout).trim() : existing?.layout ?? '';
      const rawProto =
        input.prototype !== undefined
          ? normalizePrototypeRelPath(repoRoot, input.prototype)
          : existing?.prototype ?? '';

      const layout = inferredKind === 'screen' ? rawLayout : '';
      const prototype = inferredKind === 'screen' ? rawProto : '';

      const ts = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE modules
           SET title = ?, kind = ?, responsibility = ?, layout = ?, prototype = ?, updated_at = ?
           WHERE id = ?`
        ).run(title, inferredKind, responsibility, layout, prototype, ts, id);
      } else {
        db.prepare(
          `INSERT INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, title, inferredKind, responsibility, layout, prototype, ts, ts);
      }

      return {
        id,
        title,
        kind: inferredKind,
        responsibility,
        layout,
        prototype,
        created: !existing,
      };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeModule(repoRoot, id, { force = false } = {}) {
  const cleanId = String(id || '').trim();
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM modules WHERE id = ?').get(cleanId);
      if (!existing) throw new Error(`模块/界面 ${cleanId} 不存在`);

      const children = db
        .prepare('SELECT id FROM features WHERE parent_id = ? ORDER BY id ASC')
        .all(cleanId)
        .map((r) => r.id);

      if (children.length > 0 && !force) {
        throw new Error(
          `无法删除模块 ${cleanId}：其下仍挂载了 ${children.length} 个功能节点 [${children.join(', ')}]，请先移除下属功能或加 --force 级联删除`
        );
      }

      const childSet = new Set(children);
      if (children.length > 0) {
        // Ensure no feature outside this module depends on any child feature inside this module
        const placeholders = children.map(() => '?').join(',');
        const extDependents = db
          .prepare(
            `SELECT DISTINCT feat_id FROM feature_deps WHERE dep_id IN (${placeholders}) ORDER BY feat_id`
          )
          .all(...children)
          .map((r) => r.feat_id)
          .filter((fid) => !childSet.has(fid));

        if (extDependents.length > 0) {
          throw new Error(
            `无法级联删除模块 ${cleanId}：外部模块功能 [${extDependents.join(', ')}] 仍依赖其下属功能`
          );
        }

        // Remove internal feature_deps first so ON DELETE RESTRICT among siblings doesn't trip
        db.prepare(`DELETE FROM feature_deps WHERE feat_id IN (${placeholders})`).run(...children);
        db.prepare('DELETE FROM features WHERE parent_id = ?').run(cleanId);
      }

      db.prepare('DELETE FROM modules WHERE id = ?').run(cleanId);

      // Clean references in questions and flows
      const removeIds = new Set([cleanId, ...children]);
      const qs = db.prepare('SELECT id, blocks_json FROM questions').all();
      const updQ = db.prepare('UPDATE questions SET blocks_json = ? WHERE id = ?');
      for (const q of qs) {
        const blocks = JSON.parse(q.blocks_json || '[]');
        const filtered = blocks.filter((b) => !removeIds.has(b));
        if (filtered.length !== blocks.length) updQ.run(JSON.stringify(filtered), q.id);
      }

      if (children.length > 0) {
        const fls = db.prepare('SELECT id, features_json FROM flows').all();
        const updF = db.prepare('UPDATE flows SET features_json = ? WHERE id = ?');
        for (const fl of fls) {
          const fids = JSON.parse(fl.features_json || '[]');
          const filtered = fids.filter((fid) => !childSet.has(fid));
          if (filtered.length !== fids.length) updF.run(JSON.stringify(filtered), fl.id);
        }
      }

      return { removed: cleanId, removed_features: children };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function upsertFeature(repoRoot, input = {}) {
  if (input.files !== undefined) {
    throw new Error(
      'spec 1.0 已彻底移除手填 --files 源码路径绑定（源码物理路径与核心 Schema 交由代码层固化），请移除 --files 参数'
    );
  }

  const id = String(input.id || '').trim();
  if (!id) throw new Error('功能节点 id 不能为空');
  if (id === '*') throw new Error('功能节点 id 不能为 "*"');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const modCollision = db.prepare('SELECT id FROM modules WHERE id = ?').get(id);
      if (modCollision) {
        throw new Error(`ID 冲突："${id}" 已被用作一级模块/界面（Module/Screen），请更换功能节点 ID`);
      }

      const existing = db.prepare('SELECT * FROM features WHERE id = ?').get(id);
      const existingDeps = existing
        ? db
            .prepare('SELECT dep_id FROM feature_deps WHERE feat_id = ? ORDER BY dep_id')
            .all(id)
            .map((r) => r.dep_id)
        : [];

      const parent_id =
        input.parent_id !== undefined ? String(input.parent_id).trim() : existing?.parent_id;
      if (!parent_id) {
        throw new Error(`功能节点 ${id} 必须通过 --parent <模块ID> 指定归属的一级模块/界面`);
      }
      const parentMod = db.prepare('SELECT id, title FROM modules WHERE id = ?').get(parent_id);
      if (!parentMod) {
        throw new Error(
          `归属的一级模块/界面 "${parent_id}" 不存在，请先运行 spec mod set ${parent_id} --title "..." 创建一级节点`
        );
      }

      const title = input.title !== undefined ? String(input.title).trim() : existing?.title;
      if (!title) throw new Error(`新建功能节点 ${id} 必须提供 --title`);

      const rule = input.rule !== undefined ? String(input.rule).trim() : existing?.rule ?? '';
      const plan =
        input.plan !== undefined
          ? String(input.plan).trim().toLowerCase()
          : existing?.plan || 'active';
      if (!VALID_PLANS.has(plan)) {
        throw new Error(`无效的 --plan "${plan}"，可选值：active | later | cut`);
      }

      const verify_cmd =
        input.verify_cmd !== undefined
          ? String(input.verify_cmd).trim()
          : existing?.verify_cmd ?? '';

      if (plan === 'active' && !verify_cmd) {
        throw new Error(
          `本波必做功能 ${id} (plan=active) 必须提供客观可执行验收命令 --verify <命令>（若留到后续波次备忘请设 --plan later）`
        );
      }

      const deps =
        input.deps !== undefined
          ? Array.from(new Set(input.deps.map((d) => String(d).trim()).filter(Boolean))).sort()
          : existingDeps;

      for (const d of deps) {
        if (d === id) throw new Error(`功能节点 ${id} 不能依赖自身`);
        const depRow = db.prepare('SELECT id FROM features WHERE id = ?').get(d);
        if (!depRow) throw new Error(`前置依赖功能 ${d} 不存在，请先创建 ${d}`);
      }
      assertNoCycle(db, id, deps);

      const feat_hash = computeFeatureHash({ id, title, rule, deps, verify_cmd });
      const ts = nowIso();

      if (existing) {
        db.prepare(
          `UPDATE features
           SET parent_id = ?, title = ?, rule = ?, plan = ?, verify_cmd = ?, feat_hash = ?, updated_at = ?
           WHERE id = ?`
        ).run(parent_id, title, rule, plan, verify_cmd, feat_hash, ts, id);
      } else {
        db.prepare(
          `INSERT INTO features (id, parent_id, title, rule, plan, verify_cmd, feat_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, parent_id, title, rule, plan, verify_cmd, feat_hash, ts, ts);
      }

      db.prepare('DELETE FROM feature_deps WHERE feat_id = ?').run(id);
      const insertDep = db.prepare('INSERT INTO feature_deps (feat_id, dep_id) VALUES (?, ?)');
      for (const d of deps) insertDep.run(id, d);

      return {
        id,
        parent_id,
        title,
        rule,
        deps,
        plan,
        verify_cmd,
        feat_hash,
        created: !existing,
      };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeFeature(repoRoot, id) {
  const cleanId = String(id || '').trim();
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM features WHERE id = ?').get(cleanId);
      if (!existing) throw new Error(`功能节点 ${cleanId} 不存在`);

      const dependents = db
        .prepare('SELECT feat_id FROM feature_deps WHERE dep_id = ? ORDER BY feat_id')
        .all(cleanId)
        .map((r) => r.feat_id);
      if (dependents.length > 0) {
        throw new Error(
          `无法删除 ${cleanId}：下游功能 [${dependents.join(', ')}] 仍依赖它，请先解除依赖或一并删除`
        );
      }

      db.prepare('DELETE FROM features WHERE id = ?').run(cleanId);

      const qs = db.prepare('SELECT id, blocks_json FROM questions').all();
      const updQ = db.prepare('UPDATE questions SET blocks_json = ? WHERE id = ?');
      for (const q of qs) {
        const blocks = JSON.parse(q.blocks_json || '[]');
        const filtered = blocks.filter((b) => b !== cleanId);
        if (filtered.length !== blocks.length) updQ.run(JSON.stringify(filtered), q.id);
      }

      const fls = db.prepare('SELECT id, features_json FROM flows').all();
      const updF = db.prepare('UPDATE flows SET features_json = ? WHERE id = ?');
      for (const fl of fls) {
        const fids = JSON.parse(fl.features_json || '[]');
        const filtered = fids.filter((f) => f !== cleanId);
        if (filtered.length !== fids.length) updF.run(JSON.stringify(filtered), fl.id);
      }

      return { removed: cleanId };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function upsertFlow(repoRoot, input = {}) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('状态流转 id 不能为空');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT * FROM flows WHERE id = ?').get(id);
      const rawScene = input.scene !== undefined ? input.scene : input.entity;
      const scene =
        rawScene !== undefined && String(rawScene).trim()
          ? String(rawScene).trim()
          : existing?.scene || '主流程';

      const from_state =
        input.from_state !== undefined ? String(input.from_state).trim() : existing?.from_state;
      const to_state =
        input.to_state !== undefined ? String(input.to_state).trim() : existing?.to_state;
      if (!from_state || !to_state) {
        throw new Error(`状态流转 ${id} 必须提供 --from 与 --to`);
      }

      const trigger_event =
        input.trigger_event !== undefined
          ? String(input.trigger_event).trim()
          : existing?.trigger_event ?? '';

      const rawFeats = input.features !== undefined ? input.features : input.reqs;
      const features =
        rawFeats !== undefined
          ? Array.from(new Set(rawFeats.map((r) => String(r).trim()).filter(Boolean))).sort()
          : existing
            ? JSON.parse(existing.features_json || '[]')
            : [];

      for (const fid of features) {
        const exists = db.prepare('SELECT id FROM features WHERE id = ?').get(fid);
        if (!exists) throw new Error(`状态流转 ${id} 关联的功能节点 ${fid} 不存在`);
      }

      const is_terminal =
        input.is_terminal !== undefined
          ? input.is_terminal
            ? 1
            : 0
          : existing
            ? existing.is_terminal
            : 0;

      const ts = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE flows
           SET scene = ?, from_state = ?, to_state = ?, trigger_event = ?, features_json = ?, is_terminal = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          scene,
          from_state,
          to_state,
          trigger_event,
          JSON.stringify(features),
          is_terminal,
          ts,
          id
        );
      } else {
        db.prepare(
          `INSERT INTO flows (id, scene, from_state, to_state, trigger_event, features_json, is_terminal, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          scene,
          from_state,
          to_state,
          trigger_event,
          JSON.stringify(features),
          is_terminal,
          ts,
          ts
        );
      }

      return {
        id,
        scene,
        from_state,
        to_state,
        trigger_event,
        features,
        is_terminal: is_terminal === 1,
        created: !existing,
      };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeFlow(repoRoot, id) {
  const cleanId = String(id || '').trim();
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM flows WHERE id = ?').get(cleanId);
      if (!existing) throw new Error(`状态流转 ${cleanId} 不存在`);
      db.prepare('DELETE FROM flows WHERE id = ?').run(cleanId);
      return { removed: cleanId };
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
      const cleanBlocks = Array.from(
        new Set(blocks.map((b) => String(b).trim()).filter(Boolean))
      ).sort();
      for (const b of cleanBlocks) {
        if (b === '*') continue;
        const modHit = db.prepare('SELECT id FROM modules WHERE id = ?').get(b);
        const featHit = db.prepare('SELECT id FROM features WHERE id = ?').get(b);
        if (!modHit && !featHit) {
          throw new Error(`阻塞目标模块或功能 "${b}" 不存在`);
        }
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
  const cleanId = String(id || '').trim();
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM questions WHERE id = ?').get(cleanId);
      if (!existing) throw new Error(`问题 ${cleanId} 不存在`);
      const ts = nowIso();
      const cleanAns = String(answer || '').trim();
      db.prepare('UPDATE questions SET status = ?, answer = ?, resolved_at = ? WHERE id = ?').run(
        'resolved',
        cleanAns,
        ts,
        cleanId
      );
      return { id: cleanId, status: 'resolved', answer: cleanAns, resolved_at: ts };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeQuestion(repoRoot, id) {
  const cleanId = String(id || '').trim();
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM questions WHERE id = ?').get(cleanId);
      if (!existing) throw new Error(`问题 ${cleanId} 不存在`);
      db.prepare('DELETE FROM questions WHERE id = ?').run(cleanId);
      return { removed: cleanId };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function evaluateFlowWarnings(flows = [], featureById = new Map()) {
  const warnings = [];
  if (flows.length === 0) return warnings;

  // Meta-constraint ②: Every flow edge must bind >= 1 valid (non-cut) feature node
  for (const fl of flows) {
    const validFeats = fl.features
      .map((fid) => featureById.get(fid))
      .filter((ft) => ft && ft.plan !== 'cut');

    if (validFeats.length === 0) {
      const detail =
        fl.features.length === 0
          ? '未绑定任何功能节点'
          : `绑定的功能 [${fl.features.join(', ')}] 均已砍掉(cut)或不存在`;
      warnings.push({
        kind: 'unbacked_edge',
        scene: fl.scene,
        flow_id: fl.id,
        message: `流转边 ${fl.id}（${fl.scene}: ${fl.from_state} -> ${fl.to_state}）${detail}，无人承接实现`,
      });
    } else if (validFeats.every((ft) => ft.plan === 'later')) {
      warnings.push({
        kind: 'later_only_edge',
        scene: fl.scene,
        flow_id: fl.id,
        message: `流转边 ${fl.id}（${fl.scene}: ${fl.from_state} -> ${fl.to_state}）仅绑定了后续波次(later)功能 [${validFeats.map((f) => f.id).join(', ')}]`,
      });
    }
  }

  // Meta-constraint ①: Check dead-end non-terminal states & isolated islands per scene
  const byScene = new Map();
  for (const fl of flows) {
    const s = fl.scene || '主流程';
    if (!byScene.has(s)) byScene.set(s, []);
    byScene.get(s).push(fl);
  }

  for (const [scene, sceneFlows] of byScene.entries()) {
    const states = [];
    const nonSelfIn = new Map();
    const nonSelfOut = new Map();
    const selfLoops = new Map();
    const explicitTerminals = new Set();
    const undirAdj = new Map();

    function ensureState(st) {
      if (!nonSelfIn.has(st)) {
        states.push(st);
        nonSelfIn.set(st, 0);
        nonSelfOut.set(st, 0);
        selfLoops.set(st, 0);
        undirAdj.set(st, new Set());
      }
    }

    for (const fl of sceneFlows) {
      ensureState(fl.from_state);
      ensureState(fl.to_state);
      if (fl.is_terminal) {
        explicitTerminals.add(fl.to_state);
      }
      if (fl.from_state === fl.to_state) {
        selfLoops.set(fl.from_state, (selfLoops.get(fl.from_state) || 0) + 1);
      } else {
        nonSelfOut.set(fl.from_state, (nonSelfOut.get(fl.from_state) || 0) + 1);
        nonSelfIn.set(fl.to_state, (nonSelfIn.get(fl.to_state) || 0) + 1);
        undirAdj.get(fl.from_state).add(fl.to_state);
        undirAdj.get(fl.to_state).add(fl.from_state);
      }
    }

    for (const st of states) {
      const inC = nonSelfIn.get(st) || 0;
      const outC = nonSelfOut.get(st) || 0;
      const loopC = selfLoops.get(st) || 0;
      const isTerm = explicitTerminals.has(st) || isImplicitTerminalState(st);

      if (inC === 0 && outC === 0 && loopC > 0) {
        warnings.push({
          kind: 'island',
          scene,
          state: st,
          message: `场景「${scene}」状态「${st}」仅有自环且无进出变迁（孤岛死胡同）`,
        });
      } else if (inC > 0 && outC === 0 && !isTerm) {
        warnings.push({
          kind: 'dead_end',
          scene,
          state: st,
          message: `场景「${scene}」状态「${st}」有入无出且非终态（疑似死胡同；若确为终态可在入边加 --terminal）`,
        });
      }
    }

    // Connected components check when > 1 state exists
    if (states.length > 1) {
      const visited = new Set();
      let components = 0;
      for (const st of states) {
        if (visited.has(st)) continue;
        components++;
        const queue = [st];
        visited.add(st);
        while (queue.length > 0) {
          const cur = queue.shift();
          for (const nxt of undirAdj.get(cur) || []) {
            if (!visited.has(nxt)) {
              visited.add(nxt);
              queue.push(nxt);
            }
          }
        }
      }
      if (components > 1) {
        warnings.push({
          kind: 'island',
          scene,
          message: `场景「${scene}」内存在 ${components} 块互不连通的孤岛子流程，请核查状态名拼写或拆分为独立 --scene`,
        });
      }
    }
  }

  return warnings;
}

export function correlateGitAndDecisions(gitRaw, questions, allModules = [], allFeatures = []) {
  const ascCommits = [...(gitRaw.commits || [])].sort((a, b) => a.index - b.index);
  const qById = new Map(questions.map((q) => [q.id, q]));
  const modById = new Map(allModules.map((m) => [m.id, m]));
  const featById = new Map(allFeatures.map((f) => [f.id, f]));

  const assignedQ = new Set();
  const commitDecisionsMap = new Map(ascCommits.map((c) => [c.short_sha, []]));

  // Pass 1 (Decisions): Explicit Git trailer binding
  for (const c of ascCommits) {
    const list = commitDecisionsMap.get(c.short_sha);
    for (const qid of c.trailer_decisions || []) {
      if (qById.has(qid) && !assignedQ.has(qid)) {
        list.push(qid);
        assignedQ.add(qid);
      }
    }
  }

  // Pass 2 (Decisions): Timestamp fallback ONLY for manual/legacy commits without wave trailers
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

  // Module Origins
  const assignedModOrigin = new Map();
  const commitAddedModsMap = new Map(ascCommits.map((c) => [c.short_sha, []]));
  for (const c of ascCommits) {
    const bucket = commitAddedModsMap.get(c.short_sha);
    for (const mid of c.trailer_added_modules || []) {
      if (modById.has(mid) && !assignedModOrigin.has(mid)) {
        assignedModOrigin.set(mid, { commit_index: c.index, commit_sha: c.short_sha });
        bucket.push(mid);
      }
    }
  }
  for (const m of allModules) {
    if (assignedModOrigin.has(m.id)) continue;
    const createdSec = Math.floor((Date.parse(m.created_at) || 0) / 1000);
    for (const c of ascCommits) {
      if (c.has_wave_trailer && c.trailer_added_modules && c.trailer_added_modules.length > 0) {
        continue;
      }
      const commitSec = Math.floor((Date.parse(c.committed_at) || 0) / 1000);
      if (commitSec >= createdSec) {
        assignedModOrigin.set(m.id, { commit_index: c.index, commit_sha: c.short_sha });
        commitAddedModsMap.get(c.short_sha).push(m.id);
        break;
      }
    }
  }

  // Feature Origins
  const assignedFeatOrigin = new Map();
  const commitAddedFeatsMap = new Map(ascCommits.map((c) => [c.short_sha, []]));
  for (const c of ascCommits) {
    const addedBucket = commitAddedFeatsMap.get(c.short_sha);
    const candidates =
      c.trailer_added_features && c.trailer_added_features.length > 0
        ? c.trailer_added_features
        : c.trailer_active_features || [];
    for (const fid of candidates) {
      if (featById.has(fid) && !assignedFeatOrigin.has(fid)) {
        assignedFeatOrigin.set(fid, { commit_index: c.index, commit_sha: c.short_sha });
        addedBucket.push(fid);
      }
    }
  }

  for (const f of allFeatures) {
    if (assignedFeatOrigin.has(f.id)) continue;
    const createdSec = Math.floor((Date.parse(f.created_at) || 0) / 1000);
    for (const c of ascCommits) {
      if (c.has_wave_trailer && c.trailer_added_features && c.trailer_added_features.length > 0) {
        continue;
      }
      if (c.has_wave_trailer && f.plan === 'active') continue;
      const commitSec = Math.floor((Date.parse(c.committed_at) || 0) / 1000);
      if (commitSec >= createdSec) {
        assignedFeatOrigin.set(f.id, { commit_index: c.index, commit_sha: c.short_sha });
        commitAddedFeatsMap.get(c.short_sha).push(f.id);
        break;
      }
    }
  }

  const latestCommit = ascCommits.length > 0 ? ascCommits[ascCommits.length - 1] : null;
  const latestWaveCommit =
    [...ascCommits].reverse().find((c) => c.has_wave_trailer) || null;
  const baselineCommit = latestWaveCommit || latestCommit;
  const baselineCommitSec = baselineCommit
    ? Math.floor((Date.parse(baselineCommit.committed_at) || 0) / 1000)
    : 0;
  const baselineCommitMs =
    baselineCommit && baselineCommit === latestCommit
      ? Math.max(gitRaw.head_mtime_ms || 0, Date.parse(baselineCommit.committed_at) || 0)
      : baselineCommit
        ? Date.parse(baselineCommit.committed_at) || 0
        : 0;
  const latestActiveSet = new Set(latestWaveCommit?.trailer_active_features || []);

  function isTouchedAfterBaseline(updatedAtIso) {
    const updatedMs = Date.parse(updatedAtIso) || 0;
    if (!baselineCommit) return false;
    if (baselineCommit === latestCommit && baselineCommitMs > 0) {
      return updatedMs > baselineCommitMs;
    }
    return baselineCommitSec > 0 && Math.floor(updatedMs / 1000) > baselineCommitSec;
  }

  for (const m of allModules) {
    const origin = assignedModOrigin.get(m.id) || null;
    m.added_commit_index = origin ? origin.commit_index : null;
    m.added_commit_sha = origin ? origin.commit_sha : null;
    m.in_current_wave =
      !gitRaw.enabled || origin === null || isTouchedAfterBaseline(m.updated_at);
  }

  for (const f of allFeatures) {
    const origin = assignedFeatOrigin.get(f.id) || null;
    f.added_commit_index = origin ? origin.commit_index : null;
    f.added_commit_sha = origin ? origin.commit_sha : null;
    const promotedSinceLastWave =
      Boolean(latestWaveCommit) &&
      f.plan === 'active' &&
      !latestActiveSet.has(f.id);

    f.in_current_wave =
      !gitRaw.enabled ||
      origin === null ||
      promotedSinceLastWave ||
      (f.plan === 'active' && f.state !== 'green') ||
      isTouchedAfterBaseline(f.updated_at);
  }

  const uncommittedModuleIds = allModules.filter((m) => m.in_current_wave).map((m) => m.id);
  const uncommittedFeatureIds = allFeatures.filter((f) => f.in_current_wave).map((f) => f.id);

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

  const enrichedCommits = (gitRaw.commits || []).map((c) => {
    const addedFeats = commitAddedFeatsMap.get(c.short_sha) || [];
    return {
      index: c.index,
      short_sha: c.short_sha,
      full_sha: c.full_sha,
      subject: c.subject,
      committed_at: c.committed_at,
      decision_ids: commitDecisionsMap.get(c.short_sha) || [],
      added_module_ids: commitAddedModsMap.get(c.short_sha) || [],
      added_feature_ids: addedFeats,
      updated_feature_ids: c.trailer_updated_features || [],
      active_feature_ids: c.trailer_active_features || [],
    };
  });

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
      uncommitted_module_ids: uncommittedModuleIds,
      uncommitted_feature_ids: uncommittedFeatureIds,
    },
  };
}

function loadNormalizedGraphFromDb(db, repoRoot) {
  if (hasTable(db, 'features')) {
    const charterRow = hasTable(db, 'charter')
      ? db.prepare('SELECT * FROM charter WHERE id = 1').get()
      : null;
    const modRows = db.prepare('SELECT * FROM modules ORDER BY created_at ASC, id ASC').all();
    const featRows = db.prepare('SELECT * FROM features ORDER BY created_at ASC, id ASC').all();
    const depRows = db
      .prepare('SELECT feat_id, dep_id FROM feature_deps ORDER BY dep_id ASC')
      .all();
    const qRows = db.prepare('SELECT * FROM questions ORDER BY created_at ASC, id ASC').all();
    const vRows = db.prepare('SELECT * FROM verifications').all();
    const fRows = db.prepare('SELECT * FROM flows ORDER BY created_at ASC, id ASC').all();

    return {
      isLegacy: false,
      charterRow,
      modRows,
      featRows,
      depRows,
      qRows,
      vRows,
      fRows,
    };
  }

  // Read-only legacy adapter for v0.1~v0.4 `reqs` DBs (does NOT mutate historical DBs on disk!)
  const reqCols = getTableColumns(db, 'reqs');
  const reqRows = hasTable(db, 'reqs')
    ? db.prepare('SELECT * FROM reqs ORDER BY created_at ASC, id ASC').all()
    : [];
  const rawDeps = hasTable(db, 'req_deps')
    ? db.prepare('SELECT req_id AS feat_id, dep_id FROM req_deps ORDER BY dep_id ASC').all()
    : [];
  const qRows = hasTable(db, 'questions')
    ? db.prepare('SELECT * FROM questions ORDER BY created_at ASC, id ASC').all()
    : [];
  const rawVerifications = hasTable(db, 'verifications')
    ? db.prepare('SELECT * FROM verifications').all()
    : [];
  const rawFlows = hasTable(db, 'flows')
    ? db.prepare('SELECT * FROM flows ORDER BY created_at ASC, id ASC').all()
    : [];

  const reqIdsSet = new Set(reqRows.map((r) => r.id));
  const modRows = [];
  const modMap = new Map();
  const featRows = [];

  for (const r of reqRows) {
    let files = [];
    try {
      files = reqCols.has('files_json') ? JSON.parse(r.files_json || '[]') : [];
    } catch {
      files = [];
    }
    const rawModName =
      (reqCols.has('module') && r.module ? String(r.module).trim() : '') ||
      inferModuleFromFiles(files);
    if (!modMap.has(rawModName)) {
      const safeModId = reqIdsSet.has(rawModName) ? `mod_${rawModName}` : rawModName;
      modMap.set(rawModName, safeModId);
      modRows.push({
        id: safeModId,
        title: rawModName,
        kind: 'module',
        responsibility: reqCols.has('step') && r.step ? String(r.step) : `${rawModName} 模块`,
        layout: '',
        prototype: '',
        created_at: r.created_at,
        updated_at: r.updated_at,
      });
    }
    const tier = reqCols.has('tier') && r.tier ? String(r.tier).toLowerCase() : 'mvp';
    featRows.push({
      id: r.id,
      parent_id: modMap.get(rawModName),
      title: r.title,
      rule: r.rule || '',
      plan: tier === 'cut' ? 'cut' : 'active',
      verify_cmd: r.test_cmd || '',
      feat_hash: r.req_hash,
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
  }

  const vRows = rawVerifications.map((v) => ({
    feat_id: v.feat_id || v.req_id,
    feat_hash: v.feat_hash || v.req_hash,
    command: v.command || '',
    exit_code: v.exit_code ?? 0,
    passed: v.passed ? 1 : 0,
    duration_ms: v.duration_ms || 0,
    output_excerpt: stripAnsi(v.output_excerpt || ''),
    verified_at: v.verified_at,
  }));

  const fRows = rawFlows.map((fl) => ({
    id: fl.id,
    scene: fl.scene || fl.entity || '主流程',
    from_state: fl.from_state,
    to_state: fl.to_state,
    trigger_event: fl.trigger_event || '',
    features_json: fl.features_json || fl.reqs_json || '[]',
    is_terminal: fl.is_terminal ? 1 : 0,
    created_at: fl.created_at,
    updated_at: fl.updated_at,
  }));

  return {
    isLegacy: true,
    charterRow: null,
    modRows,
    featRows,
    depRows: rawDeps,
    qRows,
    vRows,
    fRows,
  };
}

export function computeStatus(repoRoot, { focus = false, includeGit = true } = {}) {
  return withDb(
    repoRoot,
    (db) => {
      const { isLegacy, charterRow, modRows, featRows, depRows, qRows, vRows, fRows } =
        loadNormalizedGraphFromDb(db, repoRoot);

      const charterNonGoals = charterRow ? JSON.parse(charterRow.non_goals_json || '[]') : [];
      const charter = {
        goal: charterRow?.goal || '',
        form: charterRow?.form || '',
        form_note: charterRow?.form_note || '',
        non_goals: charterNonGoals,
        is_locked: Boolean(
          charterRow?.goal && charterRow?.form && charterNonGoals.length > 0
        ),
        updated_at: charterRow?.updated_at || null,
      };

      const charterWarnings = [];
      if (!isLegacy) {
        if (!charter.goal && !charter.form && charter.non_goals.length === 0) {
          charterWarnings.push(
            '产品总纲（Charter）尚未填写，产品边界未锁定（新项目技术选型与 UI 底座请先参考 spec skill ref，再运行 spec charter set 设定 --goal、--form、--note 与 --non-goals）'
          );
        } else {
          const missing = [];
          if (!charter.goal) missing.push('一句话目标(--goal)');
          if (!charter.form) missing.push('产品形态(--form cli|web|desktop)');
          if (charter.non_goals.length === 0) missing.push('不做红线(--non-goals)');
          if (missing.length > 0) {
            charterWarnings.push(`产品总纲边界未完全锁定：缺少 ${missing.join('、')}`);
          }
        }
      }

      const questions = qRows.map((q) => ({
        id: q.id,
        ask: q.ask,
        blocks: JSON.parse(q.blocks_json || '[]'),
        status: q.status,
        answer: q.answer,
        created_at: q.created_at,
        resolved_at: q.resolved_at,
      }));
      const openQuestions = questions.filter((q) => q.status === 'open');

      const modMap = new Map();
      for (const m of modRows) {
        const protoExists = m.prototype
          ? fs.existsSync(path.resolve(repoRoot, m.prototype))
          : false;
        const modBlockingQs = openQuestions
          .filter((q) => q.blocks.length === 0 || q.blocks.includes('*') || q.blocks.includes(m.id))
          .map((q) => q.id);
        modMap.set(m.id, {
          id: m.id,
          title: m.title,
          kind: m.kind === 'screen' ? 'screen' : 'module',
          responsibility: m.responsibility || '',
          layout: m.layout || '',
          prototype: m.prototype || '',
          prototype_exists: protoExists,
          created_at: m.created_at,
          updated_at: m.updated_at,
          feature_ids: [],
          active_count: 0,
          green_count: 0,
          later_count: 0,
          cut_count: 0,
          blocking_questions: modBlockingQs,
          added_commit_index: null,
          added_commit_sha: null,
          in_current_wave: false,
        });
      }

      const depsMap = new Map();
      const revDepsMap = new Map();
      for (const f of featRows) {
        depsMap.set(f.id, []);
        revDepsMap.set(f.id, []);
      }
      for (const d of depRows) {
        if (depsMap.has(d.feat_id)) depsMap.get(d.feat_id).push(d.dep_id);
        if (revDepsMap.has(d.dep_id)) revDepsMap.get(d.dep_id).push(d.feat_id);
      }

      const verifyMap = new Map(vRows.map((v) => [v.feat_id, v]));

      // Pass 1: Intrinsic state per feature
      const featById = new Map();
      for (const row of featRows) {
        const deps = depsMap.get(row.id) || [];
        const plan = VALID_PLANS.has(row.plan) ? row.plan : 'active';
        const parentMod = modMap.get(row.parent_id);
        const parentTitle = parentMod ? parentMod.title : row.parent_id;
        const parentKind = parentMod ? parentMod.kind : 'module';

        const blockingQuestions = openQuestions
          .filter(
            (q) =>
              q.blocks.length === 0 ||
              q.blocks.includes('*') ||
              q.blocks.includes(row.id) ||
              q.blocks.includes(row.parent_id)
          )
          .map((q) => q.id);

        const lastVerify = verifyMap.get(row.id) || null;
        let state = 'ready';
        let staleReason = '';

        if (plan === 'cut') {
          state = 'cut';
        } else if (plan === 'later') {
          state = 'later';
        } else if (blockingQuestions.length > 0) {
          state = 'question';
        } else if (lastVerify && lastVerify.passed === 1) {
          if (lastVerify.feat_hash === row.feat_hash) {
            state = 'green';
          } else {
            state = 'stale';
            staleReason = '功能规则、前置依赖或验收命令已变更';
          }
        } else if (lastVerify && lastVerify.passed === 0) {
          state = lastVerify.feat_hash === row.feat_hash ? 'failed' : 'ready';
        } else {
          state = 'ready';
        }

        featById.set(row.id, {
          id: row.id,
          parent_id: row.parent_id,
          parent_title: parentTitle,
          parent_kind: parentKind,
          title: row.title,
          rule: row.rule || '',
          deps,
          dependents: revDepsMap.get(row.id) || [],
          plan,
          verify_cmd: row.verify_cmd || '',
          feat_hash: row.feat_hash,
          created_at: row.created_at,
          updated_at: row.updated_at,
          state,
          waiting_on: [],
          stale_reason: staleReason,
          blocking_questions: blockingQuestions,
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
        for (const f of featById.values()) {
          if (f.state === 'green') {
            const badDep = f.deps.find((d) => featById.get(d)?.state !== 'green');
            if (badDep) {
              f.state = 'stale';
              f.stale_reason = `前置依赖功能 ${badDep} 状态非绿`;
              changed = true;
            }
          }
        }
      }

      // Pass 3: Resolve `waiting` vs `ready` and detect inverted plan warnings (`active` -> `later`/`cut`)
      const brokenWarnings = [];
      for (const f of featById.values()) {
        if (f.plan === 'cut') continue;
        const unmetDeps = f.deps.filter((d) => featById.get(d)?.state !== 'green');
        f.waiting_on = f.plan === 'active' ? unmetDeps : [];

        for (const d of f.deps) {
          const depObj = featById.get(d);
          if (!depObj) continue;
          if (depObj.plan === 'cut') {
            brokenWarnings.push(`${f.id}(${f.plan}) 依赖了已砍掉的功能 ${d}(cut)`);
          } else if (f.plan === 'active' && depObj.plan === 'later') {
            brokenWarnings.push(
              `${f.id}(active 本波必做) 依赖了留待后续波次的功能 ${d}(later)`
            );
          }
        }

        if (f.state === 'ready' && unmetDeps.length > 0) {
          f.state = 'waiting';
        }
      }

      const depthMemo = new Map();
      function getWave(id, seen = new Set()) {
        if (depthMemo.has(id)) return depthMemo.get(id);
        if (seen.has(id)) return 0;
        const f = featById.get(id);
        if (!f || f.deps.length === 0) {
          depthMemo.set(id, 0);
          return 0;
        }
        const nextSeen = new Set(seen);
        nextSeen.add(id);
        const d = 1 + Math.max(...f.deps.map((dep) => getWave(dep, nextSeen)));
        depthMemo.set(id, d);
        return d;
      }

      const allFeatures = Array.from(featById.values()).map((f) => ({
        ...f,
        wave: getWave(f.id),
      }));

      // Populate module child aggregates
      for (const f of allFeatures) {
        const m = modMap.get(f.parent_id);
        if (!m) continue;
        m.feature_ids.push(f.id);
        if (f.plan === 'active') {
          m.active_count++;
          if (f.state === 'green') m.green_count++;
        } else if (f.plan === 'later') {
          m.later_count++;
        } else if (f.plan === 'cut') {
          m.cut_count++;
        }
      }

      const allModules = Array.from(modMap.values());

      // Focus set: active non-green + 1-hop upstream anchors
      const activeWorkIds = new Set(
        allFeatures
          .filter((f) => f.plan === 'active' && f.state !== 'green')
          .map((f) => f.id)
      );
      const focusIds = new Set(activeWorkIds);
      for (const id of activeWorkIds) {
        for (const d of featById.get(id).deps) focusIds.add(d);
      }
      for (const f of allFeatures) {
        f.in_focus = activeWorkIds.size === 0 ? f.plan === 'active' : focusIds.has(f.id);
      }

      const visibleFeatures =
        focus && activeWorkIds.size > 0 ? allFeatures.filter((f) => f.in_focus) : allFeatures;

      const counts = {
        total: allFeatures.length,
        active_total: allFeatures.filter((f) => f.plan === 'active').length,
        green: 0,
        question: 0,
        waiting: 0,
        ready: 0,
        building: 0,
        stale: 0,
        failed: 0,
        later: 0,
        cut: 0,
        module_count: allModules.filter((m) => m.kind === 'module').length,
        screen_count: allModules.filter((m) => m.kind === 'screen').length,
      };
      for (const f of allFeatures) {
        counts[f.state] = (counts[f.state] || 0) + 1;
      }

      const nextReady = allFeatures
        .filter(
          (f) =>
            f.plan === 'active' &&
            (f.state === 'ready' || f.state === 'building' || f.state === 'stale' || f.state === 'failed') &&
            f.waiting_on.length === 0
        )
        .map((f) => f.id);

      const flows = fRows.map((fl) => ({
        id: fl.id,
        scene: fl.scene || '主流程',
        from_state: fl.from_state,
        to_state: fl.to_state,
        trigger_event: fl.trigger_event || '',
        features: JSON.parse(fl.features_json || '[]'),
        is_terminal: fl.is_terminal === 1,
      }));

      const flowWarnings = evaluateFlowWarnings(flows, featById);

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
      const correlated = correlateGitAndDecisions(
        gitOverview,
        questions,
        allModules,
        allFeatures
      );

      const canCode = counts.active_total > 0 && openQuestions.length === 0;
      const codeBlockReason =
        openQuestions.length > 0
          ? `存在 ${openQuestions.length} 个未决问题 [${openQuestions.map((q) => q.id).join(', ')}]，请先在对话中拍板结清`
          : counts.active_total === 0
            ? '当前没有任何本波必做（plan=active）的功能节点，请先通过 spec mod set / spec feat set 录入功能树'
            : '';

      const canCommit = canCode && counts.green === counts.active_total;

      return {
        schema_version: isLegacy ? 3 : 4,
        is_legacy: isLegacy,
        repo_root: repoRoot,
        can_code: canCode,
        code_block_reason: codeBlockReason,
        can_commit: canCommit,
        charter,
        charter_warnings: charterWarnings,
        flow_warnings: flowWarnings,
        broken_warnings: brokenWarnings,
        summary: counts,
        next_ready: nextReady,
        open_questions: openQuestions,
        questions: correlated.questions,
        modules: allModules,
        features: visibleFeatures,
        all_features_count: allFeatures.length,
        flows,
        git: correlated.git,
      };
    },
    { readonly: true }
  );
}

export function verifyFeatures(repoRoot, { targetId = null, all = false } = {}) {
  // Ensure snapshot hydration / legacy v0.x -> v1.0 schema migration happens BEFORE reading feat_hash
  withDb(repoRoot, () => {});
  const status = computeStatus(repoRoot);
  let targets = [];

  if (targetId) {
    const cleanTarget = String(targetId).trim();
    const foundMod = status.modules.find((m) => m.id === cleanTarget);
    if (foundMod) {
      targets = status.features.filter(
        (f) =>
          f.parent_id === cleanTarget &&
          f.plan === 'active' &&
          f.blocking_questions.length === 0
      );
      if (targets.length === 0) {
        throw new Error(
          `模块 ${cleanTarget} 下没有可验证的无阻塞 active 功能节点`
        );
      }
    } else {
      const foundFeat = status.features.find((f) => f.id === cleanTarget);
      if (!foundFeat) throw new Error(`功能节点或模块 ${cleanTarget} 不存在`);
      if (foundFeat.plan !== 'active') {
        throw new Error(
          `功能节点 ${cleanTarget} 当前计划为 ${foundFeat.plan}（非本波 active），无需验证`
        );
      }
      if (foundFeat.blocking_questions.length > 0) {
        throw new Error(
          `功能节点 ${cleanTarget} 仍被未决问题 [${foundFeat.blocking_questions.join(', ')}] 阻塞，请先解决`
        );
      }
      targets = [foundFeat];
    }
  } else if (all) {
    targets = status.features.filter(
      (f) => f.plan === 'active' && f.blocking_questions.length === 0
    );
  } else {
    targets = status.features.filter(
      (f) =>
        f.plan === 'active' &&
        f.state !== 'green' &&
        f.blocking_questions.length === 0
    );
  }

  targets.sort((a, b) => a.wave - b.wave || a.id.localeCompare(b.id));

  for (const f of targets) {
    if (!String(f.verify_cmd || '').trim()) {
      throw new Error(`功能节点 ${f.id} 未设置 --verify 可执行验收命令，无法验证`);
    }
  }

  // Deduplicate identical verify_cmd executions within the same run!
  const cmdCache = new Map();
  const results = [];

  for (const f of targets) {
    const cmdKey = f.verify_cmd.trim();
    let execRecord = cmdCache.get(cmdKey);
    let deduplicated = false;
    let sharedWith = null;

    if (execRecord) {
      deduplicated = true;
      sharedWith = execRecord.firstId;
    } else {
      const t0 = Date.now();
      const run = spawnSync(cmdKey, {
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

      execRecord = {
        firstId: f.id,
        exitCode,
        passed,
        durationMs,
        excerpt,
        ts,
      };
      cmdCache.set(cmdKey, execRecord);
    }

    withDb(repoRoot, (db) => {
      const latestFeat = db.prepare('SELECT feat_hash FROM features WHERE id = ?').get(f.id);
      db.prepare(
        `INSERT INTO verifications (feat_id, feat_hash, command, exit_code, passed, duration_ms, output_excerpt, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(feat_id) DO UPDATE SET
           feat_hash = excluded.feat_hash,
           command = excluded.command,
           exit_code = excluded.exit_code,
           passed = excluded.passed,
           duration_ms = excluded.duration_ms,
           output_excerpt = excluded.output_excerpt,
           verified_at = excluded.verified_at`
      ).run(
        f.id,
        latestFeat?.feat_hash || f.feat_hash,
        cmdKey,
        execRecord.exitCode,
        execRecord.passed,
        execRecord.durationMs,
        execRecord.excerpt,
        execRecord.ts
      );
    });

    results.push({
      id: f.id,
      parent_id: f.parent_id,
      title: f.title,
      command: cmdKey,
      exit_code: execRecord.exitCode,
      duration_ms: execRecord.durationMs,
      passed: execRecord.passed === 1,
      deduplicated,
      shared_with: sharedWith,
      output_excerpt: execRecord.excerpt,
    });
  }

  writeSnapshot(repoRoot);
  const after = computeStatus(repoRoot);
  return {
    verified_count: results.length,
    unique_commands_run: cmdCache.size,
    deduplicated_count: results.filter((r) => r.deduplicated).length,
    all_passed: results.every((x) => x.passed),
    results,
    summary: after.summary,
    can_commit: after.can_commit,
  };
}

export const verifyReqs = verifyFeatures;

export function commitWave(repoRoot, { message = '' } = {}) {
  withDb(repoRoot, () => {});
  const st = computeStatus(repoRoot);
  if (st.open_questions.length > 0) {
    throw new Error(
      `禁止提交存档：仍有未决问题 [${st.open_questions.map((q) => q.id).join(', ')}]`
    );
  }
  if (st.summary.active_total === 0) {
    throw new Error('禁止提交存档：当前没有任何本波必做（plan=active）的功能节点');
  }
  const notGreen = st.features.filter((f) => f.plan === 'active' && f.state !== 'green');
  if (notGreen.length > 0) {
    throw new Error(
      `禁止提交存档：以下本波 active 功能尚未跑绿 [${notGreen.map((f) => `${f.id}(${f.state})`).join(', ')}]，请先运行 spec verify`
    );
  }

  const activeIds = st.features.filter((f) => f.plan === 'active').map((f) => f.id);
  const waveAddedModIds = st.modules
    .filter((m) => m.added_commit_index === null)
    .map((m) => m.id);
  const waveAddedFeatIds = st.features
    .filter((f) => f.added_commit_index === null)
    .map((f) => f.id);
  const waveUpdatedFeatIds = st.features
    .filter((f) => f.added_commit_index !== null && f.in_current_wave)
    .map((f) => f.id);
  const waveDecisionIds = st.git?.uncommitted_question_ids || [];
  const cleanMsg = String(message || '').trim() || '完成本波功能验证存档';

  const trailers = [];
  if (waveAddedModIds.length > 0) {
    trailers.push(`Spec-Added-Modules: ${waveAddedModIds.join(', ')}`);
  }
  if (waveAddedFeatIds.length > 0) {
    trailers.push(`Spec-Added-Features: ${waveAddedFeatIds.join(', ')}`);
  }
  if (waveUpdatedFeatIds.length > 0) {
    trailers.push(`Spec-Updated-Features: ${waveUpdatedFeatIds.join(', ')}`);
  }
  if (waveDecisionIds.length > 0) {
    trailers.push(`Spec-Wave-Decisions: ${waveDecisionIds.join(', ')}`);
  }
  trailers.push(`Spec-Active-Features: ${activeIds.join(', ')}`);
  const fullCommitMsg = `${cleanMsg}\n\n${trailers.join('\n')}`;

  writeSnapshot(repoRoot);
  const gitRes = stageAndCommit(repoRoot, fullCommitMsg);

  return {
    committed: gitRes.committed,
    commit_sha: gitRes.short_sha,
    message: cleanMsg,
    added_modules: waveAddedModIds,
    added_features: waveAddedFeatIds,
    updated_features: waveUpdatedFeatIds,
    wave_decisions: waveDecisionIds,
    active_features: activeIds,
    note: gitRes.note || '',
  };
}

export function exportSpecPack(repoRoot, { moduleIds = [], outPath = '' } = {}) {
  const st = computeStatus(repoRoot, { includeGit: false });
  const requestedMods = Array.from(
    new Set((moduleIds || []).map((m) => String(m).trim()).filter(Boolean))
  );
  const isSubtree = requestedMods.length > 0;

  let selectedMods = st.modules;
  if (isSubtree) {
    const modById = new Map(st.modules.map((m) => [m.id, m]));
    for (const mid of requestedMods) {
      if (!modById.has(mid)) {
        throw new Error(`导出失败：一级模块/界面 "${mid}" 不存在`);
      }
    }
    const selSet = new Set(requestedMods);
    selectedMods = st.modules.filter((m) => selSet.has(m.id));
  }

  const selectedModSet = new Set(selectedMods.map((m) => m.id));
  const selectedFeatures = st.features.filter((f) => selectedModSet.has(f.parent_id));
  const selectedFeatSet = new Set(selectedFeatures.map((f) => f.id));

  const droppedExternalDeps = [];
  const cleanFeatures = selectedFeatures.map((f) => {
    const internalDeps = [];
    for (const dep of f.deps) {
      if (selectedFeatSet.has(dep)) {
        internalDeps.push(dep);
      } else {
        droppedExternalDeps.push({ feature_id: f.id, dropped_dep_id: dep });
      }
    }
    return {
      id: f.id,
      parent_id: f.parent_id,
      title: f.title,
      rule: f.rule,
      deps: internalDeps,
      plan: f.plan,
      verify_cmd: f.verify_cmd,
    };
  });

  const cleanModules = selectedMods.map((m) => ({
    id: m.id,
    title: m.title,
    kind: m.kind,
    responsibility: m.responsibility,
    layout: m.layout,
    prototype: m.prototype,
  }));

  const cleanFlows = st.flows
    .filter((fl) => !isSubtree || fl.features.some((fid) => selectedFeatSet.has(fid)))
    .map((fl) => ({
      id: fl.id,
      scene: fl.scene,
      from_state: fl.from_state,
      to_state: fl.to_state,
      trigger_event: fl.trigger_event,
      features: fl.features.filter((fid) => selectedFeatSet.has(fid)),
      is_terminal: fl.is_terminal,
    }));

  const cleanQuestions = st.questions
    .filter((q) => {
      if (!isSubtree) return true;
      return q.blocks.some((b) => selectedModSet.has(b) || selectedFeatSet.has(b));
    })
    .map((q) => ({
      id: q.id,
      ask: q.ask,
      blocks: isSubtree
        ? q.blocks.filter((b) => selectedModSet.has(b) || selectedFeatSet.has(b))
        : [...q.blocks],
      prior_answer: q.answer || '',
    }));

  const hasCharterContent = Boolean(
    st.charter.goal || st.charter.form || st.charter.non_goals.length > 0
  );

  const pack = {
    pack_format: 'spec-pack/1.0',
    scope: isSubtree ? 'subtree' : 'full',
    charter:
      !isSubtree && hasCharterContent
        ? {
            goal: st.charter.goal,
            form: st.charter.form,
            form_note: st.charter.form_note,
            non_goals: st.charter.non_goals,
          }
        : null,
    modules: cleanModules,
    features: cleanFeatures,
    flows: cleanFlows,
    questions: cleanQuestions,
  };

  let resolvedOutPath = null;
  if (outPath) {
    resolvedOutPath = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolvedOutPath), { recursive: true });
    fs.writeFileSync(resolvedOutPath, JSON.stringify(pack, null, 2) + '\n', 'utf8');
  }

  return {
    out_path: resolvedOutPath,
    dropped_external_deps: droppedExternalDeps,
    summary: {
      scope: pack.scope,
      modules: cleanModules.length,
      features: cleanFeatures.length,
      flows: cleanFlows.length,
      questions: cleanQuestions.length,
    },
    pack,
  };
}

function formatPrefixedId(rawPrefix, id) {
  const p = String(rawPrefix || '').trim();
  if (!p) return id;
  if (/[-_:]$/.test(p)) return `${p}${id}`;
  return `${p}_${id}`;
}

export function importSpecPack(
  repoRoot,
  packOrPath,
  { prefix = '', keepAnswers = false, overwriteCharter = false } = {}
) {
  const pack =
    typeof packOrPath === 'string'
      ? JSON.parse(fs.readFileSync(path.resolve(packOrPath), 'utf8'))
      : packOrPath;

  if (!pack || pack.pack_format !== 'spec-pack/1.0' || !Array.isArray(pack.modules)) {
    throw new Error('无效的 .spec-pack.json 文件（需为 spec-pack/1.0 格式）');
  }

  const mapId = (id) => formatPrefixedId(prefix, String(id).trim());
  const idMap = {};

  const mappedModIds = new Set();
  const mappedModules = (pack.modules || []).map((m) => {
    const rawModId = String(m?.id || '').trim();
    if (!rawModId || rawModId === '*') {
      throw new Error('包内存在无效的一级模块 ID');
    }
    const newId = mapId(rawModId);
    if (mappedModIds.has(newId)) {
      throw new Error(`包内存在重复的一级模块 ID："${newId}"`);
    }
    mappedModIds.add(newId);
    idMap[rawModId] = newId;
    const kind = m.kind === 'screen' ? 'screen' : 'module';
    return {
      id: newId,
      title: String(m.title || rawModId).trim(),
      kind,
      responsibility: String(m.responsibility || '').trim(),
      layout: kind === 'screen' ? String(m.layout || '').trim() : '',
      prototype:
        kind === 'screen' && m.prototype
          ? normalizePrototypeRelPath(repoRoot, m.prototype)
          : '',
    };
  });

  const mappedFeatIds = new Set();
  const mappedFeatures = (pack.features || []).map((f) => {
    const rawFeatId = String(f?.id || '').trim();
    if (!rawFeatId || rawFeatId === '*') {
      throw new Error('包内存在无效的功能节点 ID');
    }
    const newId = mapId(rawFeatId);
    if (mappedFeatIds.has(newId)) {
      throw new Error(`包内存在重复的功能节点 ID："${newId}"`);
    }
    mappedFeatIds.add(newId);
    idMap[rawFeatId] = newId;
    const parentId = mapId(f.parent_id);
    if (!mappedModIds.has(parentId)) {
      throw new Error(`包内功能 "${rawFeatId}" 归属的一级模块 "${f.parent_id}" 不在导出包内`);
    }
    const plan = VALID_PLANS.has(f.plan) ? f.plan : 'active';
    const verify_cmd = String(f.verify_cmd || '').trim();
    if (plan === 'active' && !verify_cmd) {
      throw new Error(`包内本波必做功能 "${rawFeatId}" (active) 缺少 verify_cmd 验收命令`);
    }
    return {
      id: newId,
      parent_id: parentId,
      title: String(f.title || rawFeatId).trim(),
      rule: String(f.rule || '').trim(),
      deps: Array.from(new Set((f.deps || []).map((d) => mapId(d)).filter(Boolean))).sort(),
      plan,
      verify_cmd,
    };
  });

  // Validate internal dependencies and cycles inside the pack before touching DB
  const packAdj = new Map();
  for (const f of mappedFeatures) {
    if (mappedModIds.has(f.id)) {
      throw new Error(`包内节点 ID 冲突：模块与功能同为 "${f.id}"`);
    }
    for (const d of f.deps) {
      if (d === f.id) throw new Error(`包内功能 "${f.id}" 存在自依赖`);
      if (!mappedFeatIds.has(d)) {
        throw new Error(`包内功能 "${f.id}" 依赖的 "${d}" 不在包内`);
      }
    }
    packAdj.set(f.id, f.deps);
  }
  assertNoCycle(null, null, [], packAdj);

  const mappedFlowIds = new Set();
  const mappedFlows = (pack.flows || []).map((fl) => {
    const rawFlowId = String(fl?.id || '').trim();
    if (!rawFlowId) throw new Error('包内存在空的状态流转 ID');
    const newId = mapId(rawFlowId);
    if (mappedFlowIds.has(newId)) {
      throw new Error(`包内存在重复的状态流转 ID："${newId}"`);
    }
    mappedFlowIds.add(newId);
    if (!(rawFlowId in idMap)) idMap[rawFlowId] = newId;
    const from_state = String(fl.from_state || '').trim();
    const to_state = String(fl.to_state || '').trim();
    if (!from_state || !to_state) {
      throw new Error(`包内状态流转 "${rawFlowId}" 缺少 from_state 或 to_state`);
    }
    const feats = Array.from(
      new Set((fl.features || []).map((fid) => mapId(fid)).filter((fid) => mappedFeatIds.has(fid)))
    ).sort();
    return {
      id: newId,
      scene: String(fl.scene || '主流程').trim(),
      from_state,
      to_state,
      trigger_event: String(fl.trigger_event || '').trim(),
      features: feats,
      is_terminal: Boolean(fl.is_terminal),
    };
  });

  const mappedQIds = new Set();
  const mappedQuestions = (pack.questions || []).map((q) => {
    const rawQId = String(q?.id || '').trim();
    const ask = String(q?.ask || '').trim();
    if (!rawQId || !ask) {
      throw new Error(`包内问题模板 "${rawQId || '(未知)'}" 缺少 id 或 ask`);
    }
    const newId = mapId(rawQId);
    if (mappedQIds.has(newId)) {
      throw new Error(`包内存在重复的问题 ID："${newId}"`);
    }
    mappedQIds.add(newId);
    if (!(rawQId in idMap)) idMap[rawQId] = newId;
    const rawBlocks = Array.isArray(q.blocks) ? q.blocks : [];
    const wasPackGlobal = rawBlocks.length === 0 || rawBlocks.includes('*');
    const blocks = Array.from(
      new Set(
        rawBlocks
          .map((b) => (b === '*' ? '*' : mapId(b)))
          .filter((b) => b === '*' || mappedModIds.has(b) || mappedFeatIds.has(b))
      )
    ).sort();
    const priorAns = String(q.prior_answer || '').trim();
    const resolved = Boolean(keepAnswers && priorAns);
    return {
      id: newId,
      ask,
      blocks,
      wasPackGlobal,
      status: resolved ? 'resolved' : 'open',
      answer: resolved ? priorAns : '',
    };
  });

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existingMods = new Set(
        db.prepare('SELECT id FROM modules').all().map((r) => r.id)
      );
      const existingFeats = new Set(
        db.prepare('SELECT id FROM features').all().map((r) => r.id)
      );
      const existingFlows = new Set(
        db.prepare('SELECT id FROM flows').all().map((r) => r.id)
      );
      const existingQs = new Set(
        db.prepare('SELECT id FROM questions').all().map((r) => r.id)
      );

      const conflicts = [];
      for (const m of mappedModules) {
        if (existingMods.has(m.id) || existingFeats.has(m.id)) {
          conflicts.push(`模块 ${m.id}`);
        }
      }
      for (const f of mappedFeatures) {
        if (existingFeats.has(f.id) || existingMods.has(f.id)) {
          conflicts.push(`功能 ${f.id}`);
        }
      }
      for (const fl of mappedFlows) {
        if (existingFlows.has(fl.id)) {
          conflicts.push(`状态流 ${fl.id}`);
        }
      }
      for (const q of mappedQuestions) {
        if (existingQs.has(q.id)) {
          conflicts.push(`问题 ${q.id}`);
        }
      }

      if (conflicts.length > 0) {
        throw new Error(
          `导入冲突：以下节点 ID 在目标项目中已存在 [${conflicts.join(', ')}]。请添加 --prefix <前缀> 重映射 ID 防撞后再导入！`
        );
      }

      const ts = nowIso();
      let charterImported = false;
      if (pack.charter && typeof pack.charter === 'object') {
        const curCharter = db.prepare('SELECT * FROM charter WHERE id = 1').get();
        const curEmpty =
          !curCharter ||
          (!curCharter.goal &&
            !curCharter.form &&
            JSON.parse(curCharter.non_goals_json || '[]').length === 0);
        if (curEmpty || overwriteCharter) {
          const validForm = VALID_FORMS.has(pack.charter.form) ? pack.charter.form : '';
          db.prepare(
            `INSERT INTO charter (id, goal, form, form_note, non_goals_json, updated_at)
             VALUES (1, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               goal = excluded.goal,
               form = excluded.form,
               form_note = excluded.form_note,
               non_goals_json = excluded.non_goals_json,
               updated_at = excluded.updated_at`
          ).run(
            String(pack.charter.goal || ''),
            validForm,
            String(pack.charter.form_note || ''),
            JSON.stringify(Array.isArray(pack.charter.non_goals) ? pack.charter.non_goals : []),
            ts
          );
          charterImported = true;
        }
      }

      const insMod = db.prepare(
        `INSERT INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const m of mappedModules) {
        insMod.run(m.id, m.title, m.kind, m.responsibility, m.layout, m.prototype, ts, ts);
      }

      const insFeat = db.prepare(
        `INSERT INTO features (id, parent_id, title, rule, plan, verify_cmd, feat_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const f of mappedFeatures) {
        const fHash = computeFeatureHash({
          id: f.id,
          title: f.title,
          rule: f.rule,
          deps: f.deps,
          verify_cmd: f.verify_cmd,
        });
        insFeat.run(f.id, f.parent_id, f.title, f.rule, f.plan, f.verify_cmd, fHash, ts, ts);
      }

      const insDep = db.prepare('INSERT INTO feature_deps (feat_id, dep_id) VALUES (?, ?)');
      for (const f of mappedFeatures) {
        for (const d of f.deps) insDep.run(f.id, d);
      }

      const insFlow = db.prepare(
        `INSERT INTO flows (id, scene, from_state, to_state, trigger_event, features_json, is_terminal, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const fl of mappedFlows) {
        insFlow.run(
          fl.id,
          fl.scene,
          fl.from_state,
          fl.to_state,
          fl.trigger_event,
          JSON.stringify(fl.features),
          fl.is_terminal ? 1 : 0,
          ts,
          ts
        );
      }

      const scopeGlobalToImportedMods =
        mappedModIds.size > 0 && (Boolean(String(prefix || '').trim()) || existingMods.size > 0);
      const sortedImportedModIds = [...mappedModIds].sort();

      const insQ = db.prepare(
        `INSERT INTO questions (id, ask, blocks_json, status, answer, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const q of mappedQuestions) {
        const effectiveBlocks =
          q.wasPackGlobal && scopeGlobalToImportedMods
            ? Array.from(
                new Set([
                  ...sortedImportedModIds,
                  ...q.blocks.filter((b) => b !== '*'),
                ])
              ).sort()
            : q.blocks;
        insQ.run(
          q.id,
          q.ask,
          JSON.stringify(effectiveBlocks),
          q.status,
          q.answer,
          ts,
          q.status === 'resolved' ? ts : null
        );
      }

      return {
        imported: true,
        prefix: prefix || '',
        charter_imported: charterImported,
        imported_modules: mappedModules.map((m) => m.id),
        imported_features: mappedFeatures.map((f) => f.id),
        imported_flows: mappedFlows.map((fl) => fl.id),
        imported_questions: mappedQuestions.map((q) => q.id),
        id_map: idMap,
      };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}
