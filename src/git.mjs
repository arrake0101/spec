import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function runGit(repoRoot, args) {
  const res = spawnSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return {
    ok: res.status === 0,
    code: res.status ?? 1,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

export function hasGitRepo(repoRoot) {
  return (
    fs.existsSync(path.join(repoRoot, '.git')) ||
    runGit(repoRoot, ['rev-parse', '--is-inside-work-tree']).ok
  );
}

export function ensureGitRepo(repoRoot) {
  const gitignorePath = path.join(repoRoot, '.gitignore');
  const requiredIgnores = [
    'node_modules/',
    'dist/',
    '.spec/*.db',
    '.spec/*.db-wal',
    '.spec/*.db-shm',
    '.specflow/*.db',
    '.specflow/*.db-wal',
    '.specflow/*.db-shm',
  ];

  let existingLines = [];
  if (fs.existsSync(gitignorePath)) {
    existingLines = fs.readFileSync(gitignorePath, 'utf8').split(/\r?\n/);
  }
  const existingSet = new Set(existingLines.map((l) => l.trim()));
  let appended = false;
  for (const item of requiredIgnores) {
    if (!existingSet.has(item)) {
      existingLines.push(item);
      appended = true;
    }
  }
  if (appended) {
    const content =
      existingLines.filter((l, idx, arr) => !(idx === arr.length - 1 && l === '')).join('\n') + '\n';
    fs.writeFileSync(gitignorePath, content, 'utf8');
  }

  let initialized = false;
  if (!hasGitRepo(repoRoot)) {
    const initRes = runGit(repoRoot, ['init']);
    if (initRes.ok) initialized = true;
  }

  if (hasGitRepo(repoRoot)) {
    if (!runGit(repoRoot, ['config', 'user.name']).stdout) {
      runGit(repoRoot, ['config', 'user.name', 'spec-user']);
    }
    if (!runGit(repoRoot, ['config', 'user.email']).stdout) {
      runGit(repoRoot, ['config', 'user.email', 'spec@local']);
    }
  }

  return { git_initialized: initialized, git_enabled: hasGitRepo(repoRoot) };
}

function parseCsvIds(raw = '') {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseCommitTrailersAndSubject(rawSubject = '', rawBody = '') {
  let cleanSubject = String(rawSubject || '').trim();
  let activeFeatureIds = [];

  while (true) {
    const inlineSpecMatch = cleanSubject.match(/\s*\[spec:\s*([^\]]+)\]\s*$/i);
    if (!inlineSpecMatch) break;
    if (activeFeatureIds.length === 0) {
      activeFeatureIds = parseCsvIds(inlineSpecMatch[1]);
    }
    cleanSubject = cleanSubject.slice(0, inlineSpecMatch.index).trim() || cleanSubject;
  }

  let decisionIds = [];
  let addedModuleIds = [];
  let addedFeatureIds = [];
  let updatedFeatureIds = [];
  let hasWaveTrailer = false;

  const bodyLines = String(rawBody || '').split(/\r?\n/);
  for (const line of bodyLines) {
    const decMatch = line.match(/^Spec-Wave-Decisions:\s*(.+)$/i);
    if (decMatch) {
      decisionIds = parseCsvIds(decMatch[1]);
      hasWaveTrailer = true;
    }
    const modMatch = line.match(/^Spec-Added-Modules:\s*(.+)$/i);
    if (modMatch) {
      addedModuleIds = parseCsvIds(modMatch[1]);
      hasWaveTrailer = true;
    }
    const addedFeatMatch = line.match(/^Spec-Added-(?:Features|Reqs):\s*(.+)$/i);
    if (addedFeatMatch) {
      addedFeatureIds = parseCsvIds(addedFeatMatch[1]);
      hasWaveTrailer = true;
    }
    const updFeatMatch = line.match(/^Spec-Updated-(?:Features|Reqs):\s*(.+)$/i);
    if (updFeatMatch) {
      updatedFeatureIds = parseCsvIds(updFeatMatch[1]);
      hasWaveTrailer = true;
    }
    const activeFeatMatch = line.match(/^Spec-Active-(?:Features|Reqs):\s*(.+)$/i);
    if (activeFeatMatch) {
      activeFeatureIds = parseCsvIds(activeFeatMatch[1]);
      hasWaveTrailer = true;
    }
  }

  return {
    subject: cleanSubject,
    has_wave_trailer: hasWaveTrailer,
    trailer_decisions: decisionIds,
    trailer_added_modules: addedModuleIds,
    trailer_added_features: addedFeatureIds,
    trailer_updated_features: updatedFeatureIds,
    trailer_active_features: activeFeatureIds,
  };
}

export function getGitOverview(repoRoot) {
  if (!hasGitRepo(repoRoot)) {
    return {
      enabled: false,
      branch: '',
      head_sha: '',
      total_commits: 0,
      dirty_count: 0,
      commits: [],
    };
  }

  const branchRes = runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']);
  const headRes = runGit(repoRoot, ['rev-parse', '--short', 'HEAD']);
  const countRes = runGit(repoRoot, ['rev-list', '--count', 'HEAD']);
  const totalCommits = countRes.ok ? Number.parseInt(countRes.stdout, 10) || 0 : 0;

  const statusRes = runGit(repoRoot, ['status', '--porcelain']);
  const dirtyCount = statusRes.stdout
    ? statusRes.stdout.split(/\r?\n/).filter(Boolean).length
    : 0;

  const logRes =
    totalCommits > 0
      ? runGit(repoRoot, ['log', '-n', '1000', '--pretty=format:%h%x1f%H%x1f%s%x1f%cI%x1f%b%x1e'])
      : { ok: false, stdout: '' };

  const commits =
    logRes.ok && logRes.stdout
      ? logRes.stdout
          .split('\x1e')
          .map((rec) => rec.trim())
          .filter(Boolean)
          .map((rec, idx) => {
            const [short_sha = '', full_sha = '', raw_subject = '', committed_at = '', raw_body = ''] =
              rec.split('\x1f');
            const parsed = parseCommitTrailersAndSubject(raw_subject, raw_body);
            return {
              index: Math.max(1, totalCommits - idx),
              short_sha: short_sha.trim(),
              full_sha: full_sha.trim(),
              subject: parsed.subject,
              committed_at: committed_at.trim(),
              has_wave_trailer: parsed.has_wave_trailer,
              trailer_decisions: parsed.trailer_decisions,
              trailer_added_modules: parsed.trailer_added_modules,
              trailer_added_features: parsed.trailer_added_features,
              trailer_updated_features: parsed.trailer_updated_features,
              trailer_active_features: parsed.trailer_active_features,
            };
          })
      : [];

  const headLogPath = path.join(repoRoot, '.git', 'logs', 'HEAD');
  const headLogMtimeMs = fs.existsSync(headLogPath) ? fs.statSync(headLogPath).mtimeMs : 0;

  return {
    enabled: true,
    branch: branchRes.stdout || 'HEAD',
    head_sha: headRes.stdout || '',
    total_commits: totalCommits,
    dirty_count: dirtyCount,
    head_mtime_ms: headLogMtimeMs,
    commits,
  };
}

export function stageAndCommit(repoRoot, message) {
  ensureGitRepo(repoRoot);
  const addRes = runGit(repoRoot, ['add', '-A']);
  if (!addRes.ok) {
    throw new Error(`git add 失败: ${addRes.stderr || addRes.stdout}`);
  }

  const statusRes = runGit(repoRoot, ['status', '--porcelain']);
  if (!statusRes.stdout) {
    const head = runGit(repoRoot, ['rev-parse', '--short', 'HEAD']);
    return {
      committed: false,
      short_sha: head.stdout || '',
      full_sha: runGit(repoRoot, ['rev-parse', 'HEAD']).stdout || '',
      note: '工作区没有新改动需要提交',
    };
  }

  const commitRes = runGit(repoRoot, ['commit', '-m', message]);
  if (!commitRes.ok) {
    throw new Error(`git commit 失败: ${commitRes.stderr || commitRes.stdout}`);
  }

  const shortSha = runGit(repoRoot, ['rev-parse', '--short', 'HEAD']).stdout;
  const fullSha = runGit(repoRoot, ['rev-parse', 'HEAD']).stdout;
  return {
    committed: true,
    short_sha: shortSha,
    full_sha: fullSha,
  };
}
