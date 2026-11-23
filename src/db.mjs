import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SPEC_DIR = '.spec';
export const LEGACY_SPEC_DIR = '.specflow';
export const DB_FILENAME = 'state.db';
export const SNAPSHOT_FILENAME = 'snapshot.json';

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS reqs (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  module     TEXT NOT NULL DEFAULT 'core',
  step       TEXT NOT NULL DEFAULT '',
  tier       TEXT NOT NULL DEFAULT 'mvp' CHECK (tier IN ('mvp', 'v1', 'v2', 'cut')),
  rule       TEXT NOT NULL DEFAULT '',
  files_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(files_json)),
  test_cmd   TEXT NOT NULL DEFAULT '',
  req_hash   TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS req_deps (
  req_id TEXT NOT NULL REFERENCES reqs(id) ON DELETE CASCADE,
  dep_id TEXT NOT NULL REFERENCES reqs(id) ON DELETE RESTRICT,
  PRIMARY KEY (req_id, dep_id),
  CHECK (req_id != dep_id)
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
  req_id           TEXT PRIMARY KEY REFERENCES reqs(id) ON DELETE CASCADE,
  req_hash         TEXT NOT NULL,
  file_hashes_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(file_hashes_json)),
  command          TEXT NOT NULL,
  exit_code        INTEGER NOT NULL,
  passed           INTEGER NOT NULL CHECK (passed IN (0, 1)),
  duration_ms      INTEGER NOT NULL DEFAULT 0,
  output_excerpt   TEXT NOT NULL DEFAULT '',
  verified_at      TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS flows (
  id            TEXT PRIMARY KEY,
  entity        TEXT NOT NULL DEFAULT '主流程',
  from_state    TEXT NOT NULL,
  to_state      TEXT NOT NULL,
  trigger_event TEXT NOT NULL DEFAULT '',
  reqs_json     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(reqs_json)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
) STRICT;
`;

export function inferModuleFromFiles(files = []) {
  for (const raw of files) {
    const clean = String(raw || '').replace(/\\/g, '/').replace(/^\.\//, '');
    const parts = clean.split('/').filter(Boolean);
    if (parts.length >= 3 && (parts[0] === 'src' || parts[0] === 'packages' || parts[0] === 'apps' || parts[0] === 'lib')) {
      return parts[1];
    }
    if (parts.length >= 2 && parts[0] !== 'src' && parts[0] !== 'tests' && parts[0] !== 'test') {
      return parts[0];
    }
  }
  return 'app';
}

export function stripAnsi(text = '') {
  // eslint-disable-next-line no-control-regex
  return String(text).replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
}

export function resolveSpecDirName(repoRoot) {
  if (fs.existsSync(path.join(repoRoot, SPEC_DIR, DB_FILENAME)) || fs.existsSync(path.join(repoRoot, SPEC_DIR, SNAPSHOT_FILENAME))) {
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
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!cols.some((c) => c.name === colName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`);
    return true;
  }
  return false;
}

export function migrateSchemaIfNeeded(db) {
  db.exec(SCHEMA_SQL);
  const addedModule = ensureColumn(db, 'reqs', 'module', "TEXT NOT NULL DEFAULT 'core'");
  ensureColumn(db, 'reqs', 'step', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'reqs', 'tier', "TEXT NOT NULL DEFAULT 'mvp'");
  ensureColumn(db, 'verifications', 'duration_ms', 'INTEGER NOT NULL DEFAULT 0');

  if (addedModule) {
    const rows = db.prepare('SELECT id, files_json FROM reqs').all();
    const upd = db.prepare('UPDATE reqs SET module = ? WHERE id = ?');
    for (const r of rows) {
      try {
        const files = JSON.parse(r.files_json);
        upd.run(inferModuleFromFiles(files), r.id);
      } catch {
        // ignore
      }
    }
  }

  const vRows = db.prepare('SELECT req_id, output_excerpt FROM verifications').all();
  const updV = db.prepare('UPDATE verifications SET output_excerpt = ? WHERE req_id = ?');
  for (const v of vRows) {
    if (v.output_excerpt && v.output_excerpt.includes('\u001b[')) {
      updV.run(stripAnsi(v.output_excerpt), v.req_id);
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
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    migrateSchemaIfNeeded(db);
  } finally {
    db.close();
  }
  return dbPath;
}

export function hydrateFromSnapshotIfMissingDb(repoRoot) {
  const dbPath = getDbPath(repoRoot);
  const snapPath = getSnapshotPath(repoRoot);
  if (fs.existsSync(dbPath) || !fs.existsSync(snapPath)) return;

  initDatabase(repoRoot);
  const raw = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  const db = new DatabaseSync(getDbPath(repoRoot));
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('BEGIN IMMEDIATE;');
    for (const r of raw.reqs || []) {
      db.prepare(
        `INSERT OR REPLACE INTO reqs (id, title, module, step, tier, rule, files_json, test_cmd, req_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        r.id,
        r.title,
        r.module || inferModuleFromFiles(r.files || []),
        r.step || '',
        r.tier || 'mvp',
        r.rule || '',
        JSON.stringify(r.files || []),
        r.test_cmd || '',
        r.req_hash,
        r.created_at || new Date().toISOString(),
        r.updated_at || new Date().toISOString()
      );
    }
    for (const r of raw.reqs || []) {
      for (const dep of r.deps || []) {
        db.prepare('INSERT OR IGNORE INTO req_deps (req_id, dep_id) VALUES (?, ?)').run(r.id, dep);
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
        q.status || 'open',
        q.answer || '',
        q.created_at || new Date().toISOString(),
        q.resolved_at || null
      );
    }
    for (const f of raw.flows || []) {
      db.prepare(
        `INSERT OR REPLACE INTO flows (id, entity, from_state, to_state, trigger_event, reqs_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        f.id,
        f.entity || '主流程',
        f.from_state,
        f.to_state,
        f.trigger_event || '',
        JSON.stringify(f.reqs || []),
        f.created_at || new Date().toISOString(),
        f.updated_at || new Date().toISOString()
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
  } finally {
    db.close();
  }
}

export function withDb(repoRoot, fn, { readonly = false } = {}) {
  hydrateFromSnapshotIfMissingDb(repoRoot);
  const dbPath = getDbPath(repoRoot);
  if (!fs.existsSync(dbPath)) {
    throw new Error('未找到 .spec/state.db，请先在项目根目录运行：spec init');
  }

  const rwCheck = new DatabaseSync(dbPath);
  try {
    rwCheck.exec('PRAGMA busy_timeout = 5000;');
    migrateSchemaIfNeeded(rwCheck);
  } finally {
    rwCheck.close();
  }

  const db = readonly ? new DatabaseSync(dbPath, { readOnly: true }) : new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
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
      const tableNames = ['reqs', 'req_deps', 'questions', 'verifications', 'flows'];
      const tables = tableNames.map((name) => {
        const columns = db.prepare(`PRAGMA table_info(${name})`).all().map((c) => ({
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
