import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SPEC_DIR = '.spec';
export const LEGACY_SPEC_DIR = '.specflow';
export const DB_FILENAME = 'state.db';
export const SNAPSHOT_FILENAME = 'snapshot.json';
export const PRD_MD_FILENAME = 'PRD.md';
export const PROTOTYPES_SUBDIR = 'prototypes';
export const TOKENS_CSS_FILENAME = 'tokens.css';

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS charter (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  goal           TEXT NOT NULL DEFAULT '',
  form           TEXT NOT NULL DEFAULT '' CHECK (form IN ('', 'cli', 'web', 'desktop')),
  form_note      TEXT NOT NULL DEFAULT '',
  non_goals_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(non_goals_json)),
  updated_at     TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS modules (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  kind           TEXT NOT NULL DEFAULT 'module' CHECK (kind IN ('module', 'screen')),
  responsibility TEXT NOT NULL DEFAULT '',
  layout         TEXT NOT NULL DEFAULT '',
  prototype      TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS screens (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  responsibility TEXT NOT NULL DEFAULT '',
  layout         TEXT NOT NULL DEFAULT '',
  prototype      TEXT NOT NULL DEFAULT '',
  figma_url      TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS features (
  id         TEXT PRIMARY KEY,
  parent_id  TEXT NOT NULL REFERENCES modules(id) ON DELETE RESTRICT,
  title      TEXT NOT NULL,
  rule       TEXT NOT NULL DEFAULT '',
  plan       TEXT NOT NULL DEFAULT 'active' CHECK (plan IN ('active', 'later', 'cut')),
  verify_cmd TEXT NOT NULL DEFAULT '',
  feat_hash  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS feature_deps (
  feat_id TEXT NOT NULL REFERENCES features(id) ON DELETE CASCADE,
  dep_id  TEXT NOT NULL REFERENCES features(id) ON DELETE RESTRICT,
  PRIMARY KEY (feat_id, dep_id),
  CHECK (feat_id != dep_id)
) STRICT;

CREATE TABLE IF NOT EXISTS screen_features (
  screen_id TEXT NOT NULL REFERENCES screens(id) ON DELETE CASCADE,
  feat_id   TEXT NOT NULL REFERENCES features(id) ON DELETE CASCADE,
  PRIMARY KEY (screen_id, feat_id)
) STRICT;

CREATE TABLE IF NOT EXISTS questions (
  id          TEXT PRIMARY KEY,
  ask         TEXT NOT NULL,
  blocks_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(blocks_json)),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  answer      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  resolved_at TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS verifications (
  feat_id        TEXT PRIMARY KEY REFERENCES features(id) ON DELETE CASCADE,
  feat_hash      TEXT NOT NULL,
  command        TEXT NOT NULL,
  exit_code      INTEGER NOT NULL,
  passed         INTEGER NOT NULL CHECK (passed IN (0, 1)),
  duration_ms    INTEGER NOT NULL DEFAULT 0,
  output_excerpt TEXT NOT NULL DEFAULT '',
  verified_at    TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS flows (
  id            TEXT PRIMARY KEY,
  scene         TEXT NOT NULL DEFAULT '主流程',
  from_state    TEXT NOT NULL,
  to_state      TEXT NOT NULL,
  trigger_event TEXT NOT NULL DEFAULT '',
  features_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(features_json)),
  is_terminal   INTEGER NOT NULL DEFAULT 0 CHECK (is_terminal IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS review_comments (
  id           TEXT PRIMARY KEY,
  target_id    TEXT NOT NULL DEFAULT '',
  section_ref  TEXT NOT NULL DEFAULT '',
  selection    TEXT NOT NULL DEFAULT '',
  comment      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at   TEXT NOT NULL,
  resolved_at  TEXT
) STRICT;
`;

export function inferModuleFromFiles(files = []) {
  for (const raw of files) {
    const clean = String(raw || '').replace(/\\/g, '/').replace(/^\.\//, '');
    const parts = clean.split('/').filter(Boolean);
    if (
      parts.length >= 3 &&
      (parts[0] === 'src' || parts[0] === 'packages' || parts[0] === 'apps' || parts[0] === 'lib' || parts[0] === 'internal')
    ) {
      return parts[1];
    }
    if (parts.length >= 2 && parts[0] !== 'src' && parts[0] !== 'tests' && parts[0] !== 'test') {
      return parts[0];
    }
  }
  return 'core';
}

export function stripAnsi(text = '') {
  // eslint-disable-next-line no-control-regex
  return String(text).replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
}

export function hashFeatureSpec({ id, title, rule, deps = [], verify_cmd = '' }) {
  const payload = JSON.stringify({
    id,
    title,
    rule: rule || '',
    deps: [...deps].sort(),
    verify_cmd: verify_cmd || '',
  });
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
}

export function hasTable(db, tableName) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return Boolean(row);
}

export function getTableColumns(db, tableName) {
  if (!hasTable(db, tableName)) return new Set();
  return new Set(db.prepare(`PRAGMA table_info(${tableName})`).all().map((c) => c.name));
}

export function resolveSpecDirName(repoRoot) {
  if (
    fs.existsSync(path.join(repoRoot, SPEC_DIR, DB_FILENAME)) ||
    fs.existsSync(path.join(repoRoot, SPEC_DIR, SNAPSHOT_FILENAME))
  ) {
    return SPEC_DIR;
  }
  if (fs.existsSync(path.join(repoRoot, LEGACY_SPEC_DIR, DB_FILENAME))) {
    return LEGACY_SPEC_DIR;
  }
  return SPEC_DIR;
}

export function getDbPath(repoRoot) {
  const dirName = resolveSpecDirName(repoRoot);
  return path.join(repoRoot, dirName, DB_FILENAME);
}

export function getSnapshotPath(repoRoot) {
  const dirName = resolveSpecDirName(repoRoot);
  return path.join(repoRoot, dirName, SNAPSHOT_FILENAME);
}

export function getPrdMarkdownPath(repoRoot) {
  const dirName = resolveSpecDirName(repoRoot);
  return path.join(repoRoot, dirName, PRD_MD_FILENAME);
}

export function getPrototypesDir(repoRoot) {
  const dirName = resolveSpecDirName(repoRoot);
  return path.join(repoRoot, dirName, PROTOTYPES_SUBDIR);
}

export function getTokensCssPath(repoRoot) {
  const dirName = resolveSpecDirName(repoRoot);
  return path.join(repoRoot, dirName, TOKENS_CSS_FILENAME);
}

export function findRepoRoot(startDir = process.cwd()) {
  let dir = path.resolve(startDir);
  while (true) {
    if (
      fs.existsSync(path.join(dir, SPEC_DIR, DB_FILENAME)) ||
      fs.existsSync(path.join(dir, SPEC_DIR, SNAPSHOT_FILENAME)) ||
      fs.existsSync(path.join(dir, LEGACY_SPEC_DIR, DB_FILENAME))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function ensureColumn(db, tableName, colName, colDef) {
  const cols = getTableColumns(db, tableName);
  if (!cols.has(colName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`);
    return true;
  }
  return false;
}

function syncLegacyModuleScreensToScreensTable(db) {
  if (!hasTable(db, 'modules') || !hasTable(db, 'screens') || !hasTable(db, 'screen_features')) {
    return;
  }
  const modScreens = db
    .prepare("SELECT * FROM modules WHERE kind = 'screen' ORDER BY created_at ASC, id ASC")
    .all();
  if (modScreens.length > 0) {
    const insScreen = db.prepare(
      `INSERT OR IGNORE INTO screens (id, title, responsibility, layout, prototype, figma_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '', ?, ?)`
    );
    for (const m of modScreens) {
      insScreen.run(
        m.id,
        m.title,
        m.responsibility || '',
        m.layout || '',
        m.prototype || '',
        m.created_at,
        m.updated_at
      );
    }
  }
  if (hasTable(db, 'features')) {
    db.exec(`
      INSERT OR IGNORE INTO screen_features (screen_id, feat_id)
      SELECT f.parent_id, f.id
      FROM features f
      INNER JOIN screens s ON s.id = f.parent_id;
    `);
  }
}

export function migrateSchemaIfNeeded(db) {
  const hasLegacyReqs = hasTable(db, 'reqs');
  const hasNewFeatures = hasTable(db, 'features');

  if (!hasLegacyReqs && hasNewFeatures) {
    // Already v1.0+ schema; ensure newer orthogonal tables & incremental columns exist
    db.exec(SCHEMA_SQL);
    ensureColumn(db, 'flows', 'is_terminal', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn(db, 'screens', 'figma_url', "TEXT NOT NULL DEFAULT ''");
    syncLegacyModuleScreensToScreensTable(db);
    return;
  }

  if (!hasLegacyReqs && !hasNewFeatures) {
    // Fresh DB
    db.exec(SCHEMA_SQL);
    return;
  }

  // Upgrade legacy v0.1~v0.4 database (`reqs` -> `modules` + `features`)
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    const reqCols = getTableColumns(db, 'reqs');
    const reqRows = db.prepare('SELECT * FROM reqs ORDER BY created_at ASC, id ASC').all();
    const depRows = hasTable(db, 'req_deps')
      ? db.prepare('SELECT req_id, dep_id FROM req_deps').all()
      : [];
    const oldVerifications = hasTable(db, 'verifications')
      ? db.prepare('SELECT * FROM verifications').all()
      : [];
    const oldFlows = hasTable(db, 'flows') ? db.prepare('SELECT * FROM flows').all() : [];

    // Rebuild verifications and flows if they still use legacy columns (`req_id` / `reqs_json`)
    const verCols = getTableColumns(db, 'verifications');
    if (verCols.size > 0 && !verCols.has('feat_id')) {
      db.exec('DROP TABLE verifications;');
    }
    const flowCols = getTableColumns(db, 'flows');
    if (flowCols.size > 0 && !flowCols.has('features_json')) {
      db.exec('DROP TABLE flows;');
    }

    db.exec(SCHEMA_SQL);

    const reqIdsSet = new Set(reqRows.map((r) => r.id));
    const depsByReq = new Map();
    for (const d of depRows) {
      if (!depsByReq.has(d.req_id)) depsByReq.set(d.req_id, []);
      depsByReq.get(d.req_id).push(d.dep_id);
    }

    const modIdMap = new Map();
    const now = new Date().toISOString();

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
      if (!modIdMap.has(rawModName)) {
        const safeModId = reqIdsSet.has(rawModName) ? `mod_${rawModName}` : rawModName;
        modIdMap.set(rawModName, safeModId);
        db.prepare(
          `INSERT OR IGNORE INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
           VALUES (?, ?, 'module', ?, '', '', ?, ?)`
        ).run(
          safeModId,
          rawModName,
          reqCols.has('step') && r.step ? String(r.step) : `${rawModName} 模块`,
          r.created_at || now,
          r.updated_at || now
        );
      }
    }

    const newHashByFeatId = new Map();
    const oldHashByFeatId = new Map();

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
      const parentId = modIdMap.get(rawModName);
      const tier = reqCols.has('tier') && r.tier ? String(r.tier).toLowerCase() : 'mvp';
      const plan = tier === 'cut' ? 'cut' : 'active';
      const deps = depsByReq.get(r.id) || [];
      const verifyCmd = r.test_cmd || '';
      const featHash = hashFeatureSpec({
        id: r.id,
        title: r.title,
        rule: r.rule || '',
        deps,
        verify_cmd: verifyCmd,
      });
      newHashByFeatId.set(r.id, featHash);
      oldHashByFeatId.set(r.id, r.req_hash);

      db.prepare(
        `INSERT OR REPLACE INTO features (id, parent_id, title, rule, plan, verify_cmd, feat_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        r.id,
        parentId,
        r.title,
        r.rule || '',
        plan,
        verifyCmd,
        featHash,
        r.created_at || now,
        r.updated_at || now
      );
    }

    for (const d of depRows) {
      if (reqIdsSet.has(d.req_id) && reqIdsSet.has(d.dep_id) && d.req_id !== d.dep_id) {
        db.prepare('INSERT OR IGNORE INTO feature_deps (feat_id, dep_id) VALUES (?, ?)').run(
          d.req_id,
          d.dep_id
        );
      }
    }

    for (const v of oldVerifications) {
      const fid = v.feat_id || v.req_id;
      if (!fid || !reqIdsSet.has(fid)) continue;
      const oldReqHash = oldHashByFeatId.get(fid);
      const mappedHash =
        v.req_hash && v.req_hash === oldReqHash
          ? newHashByFeatId.get(fid)
          : v.feat_hash || v.req_hash || '';
      db.prepare(
        `INSERT OR REPLACE INTO verifications (feat_id, feat_hash, command, exit_code, passed, duration_ms, output_excerpt, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        fid,
        mappedHash,
        v.command || '',
        typeof v.exit_code === 'number' ? v.exit_code : 0,
        v.passed ? 1 : 0,
        v.duration_ms || 0,
        stripAnsi(v.output_excerpt || ''),
        v.verified_at || now
      );
    }

    for (const f of oldFlows) {
      let featIds = [];
      try {
        featIds = JSON.parse(f.features_json || f.reqs_json || '[]').filter((id) =>
          reqIdsSet.has(id)
        );
      } catch {
        featIds = [];
      }
      db.prepare(
        `INSERT OR REPLACE INTO flows (id, scene, from_state, to_state, trigger_event, features_json, is_terminal, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        f.id,
        f.scene || f.entity || '主流程',
        f.from_state,
        f.to_state,
        f.trigger_event || '',
        JSON.stringify(featIds),
        f.is_terminal ? 1 : 0,
        f.created_at || now,
        f.updated_at || now
      );
    }

    if (hasTable(db, 'req_deps')) db.exec('DROP TABLE req_deps;');
    if (hasTable(db, 'reqs')) db.exec('DROP TABLE reqs;');

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function populateDbFromSnapshotObject(db, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('无效的 snapshot.json 格式（必须为 JSON 对象）');
  }
  const now = new Date().toISOString();
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  db.exec('BEGIN IMMEDIATE;');
  try {
    if (raw.charter && typeof raw.charter === 'object') {
      const c = raw.charter;
      const validForm = ['cli', 'web', 'desktop'].includes(c.form) ? c.form : '';
      db.prepare(
        `INSERT OR REPLACE INTO charter (id, goal, form, form_note, non_goals_json, updated_at)
         VALUES (1, ?, ?, ?, ?, ?)`
      ).run(
        String(c.goal || ''),
        validForm,
        String(c.form_note || ''),
        JSON.stringify(Array.isArray(c.non_goals) ? c.non_goals : []),
        c.updated_at || now
      );
    }

    const featIdsSet = new Set();

    if (Array.isArray(raw.modules) || Array.isArray(raw.features) || Array.isArray(raw.screens)) {
      // v1.0+ (schema_version >= 4) snapshot
      const modIdsSet = new Set();
      for (const m of raw.modules || []) {
        if (!m || !m.id) continue;
        modIdsSet.add(m.id);
        const kind = m.kind === 'screen' ? 'screen' : 'module';
        db.prepare(
          `INSERT OR REPLACE INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          m.id,
          m.title || m.id,
          kind,
          m.responsibility || '',
          m.layout || '',
          m.prototype || '',
          m.created_at || now,
          m.updated_at || now
        );
        if (kind === 'screen') {
          db.prepare(
            `INSERT OR REPLACE INTO screens (id, title, responsibility, layout, prototype, figma_url, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            m.id,
            m.title || m.id,
            m.responsibility || '',
            m.layout || '',
            m.prototype || '',
            String(m.figma_url || ''),
            m.created_at || now,
            m.updated_at || now
          );
        }
      }

      const rawScreensById = new Map();
      for (const s of raw.screens || []) {
        if (!s || !s.id) continue;
        rawScreensById.set(s.id, s);
        db.prepare(
          `INSERT OR REPLACE INTO screens (id, title, responsibility, layout, prototype, figma_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          s.id,
          s.title || s.id,
          s.responsibility || '',
          s.layout || '',
          s.prototype || '',
          String(s.figma_url || ''),
          s.created_at || now,
          s.updated_at || now
        );
      }

      for (const f of raw.features || []) {
        if (!f || !f.id) continue;
        const parentId = f.parent_id || 'core';
        if (!modIdsSet.has(parentId)) {
          modIdsSet.add(parentId);
          const matchingScreen = rawScreensById.get(parentId);
          if (matchingScreen) {
            db.prepare(
              `INSERT OR IGNORE INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
               VALUES (?, ?, 'screen', ?, ?, ?, ?, ?)`
            ).run(
              parentId,
              matchingScreen.title || parentId,
              matchingScreen.responsibility || '',
              matchingScreen.layout || '',
              matchingScreen.prototype || '',
              matchingScreen.created_at || f.created_at || now,
              matchingScreen.updated_at || f.updated_at || now
            );
          } else {
            db.prepare(
              `INSERT OR IGNORE INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
               VALUES (?, ?, 'module', ?, '', '', ?, ?)`
            ).run(parentId, parentId, `${parentId} 模块`, f.created_at || now, f.updated_at || now);
          }
        }
        const deps = Array.isArray(f.deps) ? f.deps : [];
        const featHash =
          f.feat_hash ||
          hashFeatureSpec({
            id: f.id,
            title: f.title || f.id,
            rule: f.rule || '',
            deps,
            verify_cmd: f.verify_cmd || '',
          });
        featIdsSet.add(f.id);
        db.prepare(
          `INSERT OR REPLACE INTO features (id, parent_id, title, rule, plan, verify_cmd, feat_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          f.id,
          parentId,
          f.title || f.id,
          f.rule || '',
          ['active', 'later', 'cut'].includes(f.plan) ? f.plan : 'active',
          f.verify_cmd || '',
          featHash,
          f.created_at || now,
          f.updated_at || now
        );
      }

      for (const f of raw.features || []) {
        if (!f || !featIdsSet.has(f.id)) continue;
        for (const dep of f.deps || []) {
          if (featIdsSet.has(dep) && dep !== f.id) {
            db.prepare('INSERT OR IGNORE INTO feature_deps (feat_id, dep_id) VALUES (?, ?)').run(
              f.id,
              dep
            );
          }
        }
      }

      // Populate screen_features from both explicit screens[].features and parent_id === screen_id
      const insScreenFeat = db.prepare(
        'INSERT OR IGNORE INTO screen_features (screen_id, feat_id) VALUES (?, ?)'
      );
      for (const s of raw.screens || []) {
        if (!s || !s.id) continue;
        for (const fid of Array.isArray(s.features) ? s.features : []) {
          if (featIdsSet.has(fid)) {
            insScreenFeat.run(s.id, fid);
          }
        }
      }
      for (const m of raw.modules || []) {
        if (!m || !m.id || m.kind !== 'screen') continue;
        for (const fid of Array.isArray(m.features) ? m.features : []) {
          if (featIdsSet.has(fid)) {
            insScreenFeat.run(m.id, fid);
          }
        }
      }
      syncLegacyModuleScreensToScreensTable(db);
    } else if (Array.isArray(raw.reqs)) {
      // Legacy snapshot_version <= 3 fallback
      const reqIdsSet = new Set(raw.reqs.map((r) => r.id));
      const modMap = new Map();
      for (const r of raw.reqs) {
        const modName = r.module || inferModuleFromFiles(r.files || []);
        if (!modMap.has(modName)) {
          const safeModId = reqIdsSet.has(modName) ? `mod_${modName}` : modName;
          modMap.set(modName, safeModId);
          db.prepare(
            `INSERT OR IGNORE INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
             VALUES (?, ?, 'module', ?, '', '', ?, ?)`
          ).run(safeModId, modName, r.step || `${modName} 模块`, r.created_at || now, r.updated_at || now);
        }
      }
      for (const r of raw.reqs) {
        const modName = r.module || inferModuleFromFiles(r.files || []);
        const parentId = modMap.get(modName);
        const plan = r.tier === 'cut' ? 'cut' : 'active';
        const deps = Array.isArray(r.deps) ? r.deps : [];
        const featHash = hashFeatureSpec({
          id: r.id,
          title: r.title,
          rule: r.rule || '',
          deps,
          verify_cmd: r.test_cmd || '',
        });
        db.prepare(
          `INSERT OR REPLACE INTO features (id, parent_id, title, rule, plan, verify_cmd, feat_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          r.id,
          parentId,
          r.title,
          r.rule || '',
          plan,
          r.test_cmd || '',
          featHash,
          r.created_at || now,
          r.updated_at || now
        );
      }
      for (const r of raw.reqs) {
        for (const dep of r.deps || []) {
          if (reqIdsSet.has(dep) && dep !== r.id) {
            db.prepare('INSERT OR IGNORE INTO feature_deps (feat_id, dep_id) VALUES (?, ?)').run(
              r.id,
              dep
            );
          }
        }
      }
    }

    for (const q of raw.questions || []) {
      db.prepare(
        `INSERT OR REPLACE INTO questions (id, ask, blocks_json, status, answer, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        q.id,
        q.ask,
        JSON.stringify(q.blocks || []),
        q.status === 'resolved' ? 'resolved' : 'open',
        q.answer || '',
        q.created_at || now,
        q.resolved_at || null
      );
    }

    for (const fl of raw.flows || []) {
      const featList = Array.isArray(fl.features)
        ? fl.features
        : Array.isArray(fl.reqs)
          ? fl.reqs
          : [];
      db.prepare(
        `INSERT OR REPLACE INTO flows (id, scene, from_state, to_state, trigger_event, features_json, is_terminal, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        fl.id,
        fl.scene || fl.entity || '主流程',
        fl.from_state,
        fl.to_state,
        fl.trigger_event || '',
        JSON.stringify(featList),
        fl.is_terminal ? 1 : 0,
        fl.created_at || now,
        fl.updated_at || now
      );
    }

    for (const rc of raw.review_comments || []) {
      if (!rc || !rc.id || !rc.comment) continue;
      db.prepare(
        `INSERT OR REPLACE INTO review_comments (id, target_id, section_ref, selection, comment, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        String(rc.id),
        String(rc.target_id || ''),
        String(rc.section_ref || ''),
        String(rc.selection || ''),
        String(rc.comment),
        rc.status === 'resolved' ? 'resolved' : 'open',
        rc.created_at || now,
        rc.resolved_at || null
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  }
}

function unlinkDbFilesQuietly(basePath) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${basePath}${suffix}`, { force: true });
    } catch {
      // ignore
    }
  }
}

export function initDatabase(repoRoot) {
  const legacyDir = path.join(repoRoot, LEGACY_SPEC_DIR);
  const newDir = path.join(repoRoot, SPEC_DIR);
  if (fs.existsSync(legacyDir) && !fs.existsSync(newDir)) {
    fs.renameSync(legacyDir, newDir);
  }
  fs.mkdirSync(newDir, { recursive: true });
  const dbPath = path.join(newDir, DB_FILENAME);
  const existedBefore = fs.existsSync(dbPath);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    migrateSchemaIfNeeded(db);
  } catch (err) {
    try {
      db.close();
    } catch {
      // ignore
    }
    if (!existedBefore) {
      unlinkDbFilesQuietly(dbPath);
    }
    throw err;
  }
  db.close();
  return dbPath;
}

export function hydrateFromSnapshotIfMissingDb(repoRoot) {
  const dbPath = getDbPath(repoRoot);
  const snapPath = getSnapshotPath(repoRoot);
  if (fs.existsSync(dbPath) || !fs.existsSync(snapPath)) return;

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  } catch (err) {
    throw new Error(`snapshot.json 解析失败（${snapPath}）: ${err.message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`无效的 snapshot.json 格式（${snapPath}）：必须为 JSON 对象`);
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const tmpDbPath = path.join(
    path.dirname(dbPath),
    `${DB_FILENAME}.hydrating.${process.pid}.${Date.now()}`
  );

  try {
    const tmpDb = new DatabaseSync(tmpDbPath);
    try {
      tmpDb.exec('PRAGMA busy_timeout = 5000;');
      migrateSchemaIfNeeded(tmpDb);
      populateDbFromSnapshotObject(tmpDb, raw);
    } finally {
      tmpDb.close();
    }

    if (!fs.existsSync(dbPath)) {
      fs.renameSync(tmpDbPath, dbPath);
    }
    const finalDb = new DatabaseSync(dbPath);
    try {
      finalDb.exec('PRAGMA journal_mode = WAL;');
      finalDb.exec('PRAGMA busy_timeout = 5000;');
    } finally {
      finalDb.close();
    }
  } catch (err) {
    unlinkDbFilesQuietly(tmpDbPath);
    throw err;
  } finally {
    unlinkDbFilesQuietly(tmpDbPath);
  }
}

export function withDb(repoRoot, fn, { readonly = false } = {}) {
  const dbPath = getDbPath(repoRoot);
  const snapPath = getSnapshotPath(repoRoot);

  if (readonly) {
    // Strictly non-mutating read path: never alter historical repos on disk when browsing!
    if (fs.existsSync(dbPath)) {
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        db.exec('PRAGMA busy_timeout = 5000;');
        return fn(db);
      } finally {
        db.close();
      }
    }
    if (fs.existsSync(snapPath)) {
      const memDb = new DatabaseSync(':memory:');
      try {
        const raw = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
        populateDbFromSnapshotObject(memDb, raw);
        return fn(memDb);
      } finally {
        memDb.close();
      }
    }
    throw new Error('未找到 .spec/state.db，请先在项目根目录运行：spec init');
  }

  // Write path: hydrate from snapshot if needed and ensure schema is migrated to v1.0+
  hydrateFromSnapshotIfMissingDb(repoRoot);
  if (!fs.existsSync(dbPath)) {
    throw new Error('未找到 .spec/state.db，请先在项目根目录运行：spec init');
  }

  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    migrateSchemaIfNeeded(db);
    db.exec('PRAGMA foreign_keys = ON;');
    return fn(db);
  } finally {
    db.close();
  }
}

export function withTx(db, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  }
}

export function inspectDatabaseTables(repoRoot) {
  return withDb(
    repoRoot,
    (db) => {
      const preferredOrder = [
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
        'reqs',
        'req_deps',
      ];
      const existingRows = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all()
        .map((r) => r.name);
      const existingSet = new Set(existingRows);
      const tableNames = [
        ...preferredOrder.filter((t) => existingSet.has(t)),
        ...existingRows.filter((t) => !preferredOrder.includes(t)).sort(),
      ];

      const tables = tableNames.map((name) => {
        const columns = db
          .prepare(`PRAGMA table_info(${name})`)
          .all()
          .map((c) => ({
            name: c.name,
            type: c.type,
            notnull: c.notnull === 1,
            pk: c.pk > 0,
            default_value: c.dflt_value,
          }));
        const rows = db.prepare(`SELECT * FROM ${name}`).all();
        return {
          name,
          row_count: rows.length,
          columns,
          rows,
        };
      });
      return {
        db_path: getDbPath(repoRoot),
        tables,
      };
    },
    { readonly: true }
  );
}
