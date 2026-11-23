import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { computeStatus } from './engine.mjs';
import { inspectDatabaseTables } from './db.mjs';
import { resolveTargetRepo } from './registry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DIST_UI_DIR = path.resolve(__dirname, '..', 'dist-ui');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

export function computeRepoDigest(repoRoot) {
  try {
    const st = computeStatus(repoRoot, { includeGit: false });
    const gitLogPath = path.join(repoRoot, '.git', 'logs', 'HEAD');
    const gitStat = fs.existsSync(gitLogPath) ? fs.statSync(gitLogPath) : null;
    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          repo: repoRoot,
          summary: st.summary,
          reqs: st.reqs.map((r) => [
            r.id,
            r.state,
            r.step,
            r.tier,
            r.req_hash,
            r.updated_at,
            r.last_verify?.verified_at,
          ]),
          questions: st.questions,
          flows: st.flows,
          git_log: gitStat ? [gitStat.size, gitStat.mtimeMs] : null,
        })
      )
      .digest('hex')
      .slice(0, 20);
  } catch {
    return '';
  }
}

export function buildStatePayload({
  requestedRepo = '',
  conversationId = '',
  fallbackRoot = '',
  clientEtag = '',
} = {}) {
  const { activeRepo, availableRepos } = resolveTargetRepo({
    requestedRepo,
    conversationId,
    fallbackRoot,
  });

  if (!activeRepo) {
    const emptyEtag = `empty:${availableRepos.length}`;
    if (clientEtag && clientEtag === emptyEtag) {
      return { unchanged: true, etag: emptyEtag, empty: true, available_repos: availableRepos };
    }
    return {
      empty: true,
      etag: emptyEtag,
      available_repos: availableRepos,
    };
  }

  const repoDigest = computeRepoDigest(activeRepo);
  const fullEtag = `${activeRepo}|${availableRepos.length}|${repoDigest}`;
  if (clientEtag && repoDigest && clientEtag === fullEtag) {
    return {
      unchanged: true,
      etag: fullEtag,
      repo_root: activeRepo,
      available_repos: availableRepos,
    };
  }

  const state = computeStatus(activeRepo);
  return {
    ...state,
    etag: fullEtag,
    available_repos: availableRepos,
  };
}

export function startUiServer(repoRoot, port = 4310) {
  const clients = new Set();
  let lastDigest = computeRepoDigest(repoRoot);

  const timer = setInterval(() => {
    if (clients.size === 0) return;
    const next = computeRepoDigest(repoRoot);
    if (next && next !== lastDigest) {
      lastDigest = next;
      for (const res of clients) {
        res.write('data: update\n\n');
      }
    }
  }, 600);

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsed.pathname;

    if (pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end('/* standalone spec ui stub */');
      return;
    }

    if (pathname === '/api/state') {
      try {
        const payload = buildStatePayload({
          requestedRepo: parsed.searchParams.get('repo') || repoRoot,
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: repoRoot,
          clientEtag: parsed.searchParams.get('etag') || '',
        });
        sendJson(res, 200, payload);
      } catch (err) {
        sendJson(res, 500, { error: err.message });
      }
      return;
    }

    if (pathname === '/api/db') {
      try {
        const target = parsed.searchParams.get('repo') || repoRoot;
        sendJson(res, 200, inspectDatabaseTables(target));
      } catch (err) {
        sendJson(res, 500, { error: err.message });
      }
      return;
    }

    if (pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(':\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (!fs.existsSync(path.join(DIST_UI_DIR, 'index.html'))) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('UI 静态资源尚未构建，请在 spec 仓库根目录运行: npm run build:ui');
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.resolve(DIST_UI_DIR, relPath);
    if (!safePath.startsWith(DIST_UI_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const targetFile =
      fs.existsSync(safePath) && fs.statSync(safePath).isFile()
        ? safePath
        : path.join(DIST_UI_DIR, 'index.html');

    const ext = path.extname(targetFile).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(targetFile).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on('error', (err) => {
      clearInterval(timer);
      reject(err);
    });
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: typeof addr === 'object' && addr ? addr.port : port,
        close: () =>
          new Promise((done) => {
            clearInterval(timer);
            for (const c of clients) {
              try {
                c.end();
              } catch {
                // ignore
              }
            }
            clients.clear();
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}
