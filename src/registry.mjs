import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC_DIR, LEGACY_SPEC_DIR, DB_FILENAME, SNAPSHOT_FILENAME } from './db.mjs';

const REGISTRY_PATH = path.join(os.homedir(), '.gemini', 'spec-registry.json');
const MAX_RECENT = 25;

export function normalizeFsPath(rawPath = '') {
  const s = String(rawPath || '').trim();
  if (!s) return '';
  try {
    if (s.startsWith('file://')) {
      return path.resolve(fileURLToPath(s));
    }
    return path.resolve(s);
  } catch {
    return '';
  }
}

export function repoPathKey(rawPath = '') {
  const clean = normalizeFsPath(rawPath);
  if (!clean) return '';
  return process.platform === 'win32' ? clean.toLowerCase() : clean;
}

export function dedupeRepoPaths(paths = []) {
  const out = [];
  const seen = new Set();
  for (const p of paths) {
    const clean = normalizeFsPath(p);
    if (!clean) continue;
    const key = repoPathKey(clean);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function hasSpecProject(dirPath) {
  if (!dirPath) return false;
  try {
    const clean = normalizeFsPath(dirPath);
    if (!clean) return false;
    return (
      fs.existsSync(path.join(clean, SPEC_DIR, DB_FILENAME)) ||
      fs.existsSync(path.join(clean, SPEC_DIR, SNAPSHOT_FILENAME)) ||
      fs.existsSync(path.join(clean, LEGACY_SPEC_DIR, DB_FILENAME))
    );
  } catch {
    return false;
  }
}

function isEphemeralTempPath(dirPath) {
  const norm = path.resolve(dirPath).toLowerCase().replace(/\\/g, '/');
  const sysTmp = os.tmpdir().toLowerCase().replace(/\\/g, '/');
  if (sysTmp && norm.startsWith(sysTmp)) return true;
  if (/\/tmp\/spec-(v3|legacy|test)-/i.test(norm)) return true;
  if (/^[a-z]:\/tmp\/spec-/i.test(norm)) return true;
  return false;
}

export function readRegistry() {
  try {
    if (!fs.existsSync(REGISTRY_PATH)) {
      return { last_active_repo: '', by_conversation: {}, recent_repos: [], workspaces: [] };
    }
    const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
    return {
      last_active_repo: typeof raw.last_active_repo === 'string' ? raw.last_active_repo : '',
      by_conversation:
        raw.by_conversation && typeof raw.by_conversation === 'object' ? raw.by_conversation : {},
      recent_repos: Array.isArray(raw.recent_repos) ? raw.recent_repos : [],
      workspaces: Array.isArray(raw.workspaces) ? raw.workspaces : [],
    };
  } catch {
    return { last_active_repo: '', by_conversation: {}, recent_repos: [], workspaces: [] };
  }
}

function writeRegistry(data) {
  try {
    fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
    const tmp = `${REGISTRY_PATH}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, REGISTRY_PATH);
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

export function recordActiveRepo(repoRoot, { conversationId = '', workspacePaths = [] } = {}) {
  if (!repoRoot) return;
  const resolved = normalizeFsPath(repoRoot);
  if (!resolved || isEphemeralTempPath(resolved) || !hasSpecProject(resolved)) return;

  const resolvedKey = repoPathKey(resolved);
  const reg = readRegistry();
  reg.last_active_repo = resolved;

  const conv = String(conversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
  if (conv) {
    reg.by_conversation[conv] = resolved;
  }

  reg.recent_repos = [
    resolved,
    ...reg.recent_repos.filter((p) => repoPathKey(p) !== resolvedKey && hasSpecProject(p)),
  ].slice(0, MAX_RECENT);

  if (Array.isArray(workspacePaths) && workspacePaths.length > 0) {
    const cleanWs = workspacePaths
      .filter((w) => typeof w === 'string' && w.trim())
      .map((w) => normalizeFsPath(w))
      .filter(Boolean);
    reg.workspaces = dedupeRepoPaths([...cleanWs, ...reg.workspaces]).slice(0, 15);
  }

  writeRegistry(reg);
}

export function recordWorkspaceRoots(workspacePaths = [], conversationId = '') {
  const cleanWs = workspacePaths
    .filter((w) => typeof w === 'string' && w.trim())
    .map((w) => normalizeFsPath(w))
    .filter((w) => w && fs.existsSync(w));
  if (cleanWs.length === 0) return;

  const reg = readRegistry();
  reg.workspaces = dedupeRepoPaths([...cleanWs, ...reg.workspaces]).slice(0, 15);

  // If one of the workspaces directly holds a .spec project and conv isn't bound yet, bind it
  if (conversationId && !reg.by_conversation[conversationId]) {
    const directHit = cleanWs.find((w) => hasSpecProject(w));
    if (directHit) {
      reg.by_conversation[conversationId] = directHit;
      reg.last_active_repo = directHit;
    }
  }
  writeRegistry(reg);
}

export function discoverSpecRepos(extraRoots = []) {
  const reg = readRegistry();
  const found = [];
  const seen = new Set();

  function addCandidate(p) {
    const clean = normalizeFsPath(p);
    if (!clean) return;
    const key = repoPathKey(clean);
    if (seen.has(key) || isEphemeralTempPath(clean)) return;
    if (hasSpecProject(clean)) {
      seen.add(key);
      found.push(clean);
    }
  }

  if (reg.last_active_repo) addCandidate(reg.last_active_repo);
  for (const r of reg.recent_repos) addCandidate(r);

  // Scan up to depth 2 under registered workspaces + extraRoots (e.g. demo/demo05)
  const scanBases = dedupeRepoPaths([...extraRoots, ...reg.workspaces]);
  const skipDirs = new Set(['node_modules', '.git', 'dist', 'dist-ui', '.spec', '.specflow', '.pi', '.agents']);

  function scanDir(dir, depth) {
    if (depth > 2) return;
    addCandidate(dir);
    if (depth === 2) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    // Sort newest-named / reverse-alpha so demo05 comes before demo03 when scanning
    entries.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
    for (const ent of entries) {
      if (!ent.isDirectory() || skipDirs.has(ent.name) || ent.name.startsWith('.')) continue;
      scanDir(path.join(dir, ent.name), depth + 1);
    }
  }

  for (const base of scanBases) {
    if (base && fs.existsSync(base)) scanDir(base, 0);
  }

  return found;
}

export function resolveTargetRepo({ requestedRepo = '', conversationId = '', fallbackRoot = '' } = {}) {
  const cleanFallback = normalizeFsPath(fallbackRoot);
  const available = discoverSpecRepos(cleanFallback ? [cleanFallback] : []);
  const reg = readRegistry();

  function pickCanonical(candidate) {
    const clean = normalizeFsPath(candidate);
    const key = repoPathKey(clean);
    const existing = available.find((a) => repoPathKey(a) === key);
    const active = existing || clean;
    return { activeRepo: active, availableRepos: dedupeRepoPaths([active, ...available]) };
  }

  if (requestedRepo && hasSpecProject(requestedRepo)) {
    return pickCanonical(requestedRepo);
  }

  if (conversationId && reg.by_conversation[conversationId] && hasSpecProject(reg.by_conversation[conversationId])) {
    return pickCanonical(reg.by_conversation[conversationId]);
  }

  if (cleanFallback && hasSpecProject(cleanFallback)) {
    return pickCanonical(cleanFallback);
  }

  if (reg.last_active_repo && hasSpecProject(reg.last_active_repo)) {
    return pickCanonical(reg.last_active_repo);
  }

  return {
    activeRepo: available[0] || null,
    availableRepos: available,
  };
}
