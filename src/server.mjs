import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { computeStatus, normalizePrototypeRelPath } from './engine.mjs';
import { inspectDatabaseTables } from './db.mjs';
import { resolveTargetRepo } from './registry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DIST_UI_DIR = path.resolve(__dirname, '..', 'dist-ui');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const INLINE_IMAGE_MIMES = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function isStrictSubpath(parentDir, childPath) {
  const p = process.platform === 'win32' ? path.resolve(parentDir).toLowerCase() : path.resolve(parentDir);
  const c = process.platform === 'win32' ? path.resolve(childPath).toLowerCase() : path.resolve(childPath);
  const rel = path.relative(p, c);
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function assertSafePrototypeRealFile(protoDir, targetAbs) {
  if (!isStrictSubpath(protoDir, targetAbs)) {
    const err = new Error('原型路径必须位于 .spec/prototypes/ 目录内，禁止路径穿越');
    err.statusCode = 403;
    throw err;
  }
  const protoLstat = fs.lstatSync(protoDir);
  if (protoLstat.isSymbolicLink() || !protoLstat.isDirectory()) {
    const err = new Error('安全拦截：禁止将 .spec/prototypes 设置为符号链接');
    err.statusCode = 403;
    throw err;
  }
  const leafStat = fs.lstatSync(targetAbs);
  if (leafStat.isSymbolicLink() || !leafStat.isFile()) {
    const err = new Error('安全拦截：禁止通过符号链接或目录读取原型草图');
    err.statusCode = 403;
    throw err;
  }
  const realProtoDir = fs.realpathSync(protoDir);
  const realTarget = fs.realpathSync(targetAbs);
  if (!isStrictSubpath(realProtoDir, realTarget)) {
    const err = new Error('安全拦截：禁止通过子目录符号链接或联接点越界读取文件');
    err.statusCode = 403;
    throw err;
  }
  return leafStat;
}

function isRelativeAssetRef(ref = '') {
  const s = String(ref || '').trim();
  if (!s || s.startsWith('#')) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s)) return false;
  return true;
}

function resolveSafeSiblingAsset(protoDir, baseDir, rawRef) {
  if (!isRelativeAssetRef(rawRef)) return null;
  const cleanRef = String(rawRef).trim().split(/[?#]/)[0];
  if (!cleanRef) return null;
  const candidate = path.resolve(baseDir, cleanRef);
  if (!fs.existsSync(candidate)) return null;
  try {
    assertSafePrototypeRealFile(protoDir, candidate);
    return candidate;
  } catch {
    return null;
  }
}

function buildRenderedPrototypeHtml(protoDir, absPath, ext, rawContent) {
  if (ext === '.svg') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:12px;min-height:100%;display:flex;align-items:center;justify-content:center;background:#ffffff;box-sizing:border-box}svg{max-width:100%;height:auto}</style></head><body>${rawContent}</body></html>`;
  }
  if (ext !== '.html' && ext !== '.htm') {
    return rawContent;
  }

  const baseDir = path.dirname(absPath);
  let html = rawContent;

  // Inline local <link rel="stylesheet" href="./sub.css"> inside .spec/prototypes/
  html = html.replace(/<link\b([^>]*?)\/?>/gi, (full, attrs) => {
    if (!/\brel\s*=\s*["']?stylesheet["']?/i.test(attrs)) return full;
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const rawHref = hrefMatch ? hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] : '';
    const cssFile = resolveSafeSiblingAsset(protoDir, baseDir, rawHref);
    if (!cssFile || path.extname(cssFile).toLowerCase() !== '.css') return full;
    try {
      const cssText = fs.readFileSync(cssFile, 'utf8').replace(/<\/style/gi, '<\\/style');
      return `<style data-prototype-inline="${rawHref}">\n${cssText}\n</style>`;
    } catch {
      return full;
    }
  });

  // Inline local <script src="./sub.js"></script> inside .spec/prototypes/
  html = html.replace(/<script\b([^>]*?)>\s*<\/script>/gi, (full, attrs) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const rawSrc = srcMatch ? srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] : '';
    const jsFile = resolveSafeSiblingAsset(protoDir, baseDir, rawSrc);
    if (!jsFile || path.extname(jsFile).toLowerCase() !== '.js') return full;
    try {
      const jsText = fs.readFileSync(jsFile, 'utf8').replace(/<\/script/gi, '<\\/script');
      return `<script data-prototype-inline="${rawSrc}">\n${jsText}\n</script>`;
    } catch {
      return full;
    }
  });

  // Inline local <img src="./diagram.svg|png|..."> inside .spec/prototypes/ as data: URIs
  html = html.replace(
    /(<img\b[^>]*?\bsrc\s*=\s*)(?:"([^"]+)"|'([^']+)')/gi,
    (full, prefixPart, dqRef, sqRef) => {
      const rawSrc = dqRef ?? sqRef ?? '';
      const imgFile = resolveSafeSiblingAsset(protoDir, baseDir, rawSrc);
      if (!imgFile) return full;
      const imgExt = path.extname(imgFile).toLowerCase();
      const mime = INLINE_IMAGE_MIMES[imgExt];
      if (!mime) return full;
      try {
        const stat = fs.statSync(imgFile);
        if (stat.size > 2 * 1024 * 1024) return full;
        const b64 = fs.readFileSync(imgFile).toString('base64');
        const quote = dqRef !== undefined ? '"' : "'";
        return `${prefixPart}${quote}data:${mime};base64,${b64}${quote}`;
      } catch {
        return full;
      }
    }
  );

  return html;
}

export function readPrototypePayload(repoRoot, rawRelPath) {
  if (!repoRoot) {
    const err = new Error('未指定有效的 Spec 项目目录');
    err.statusCode = 400;
    throw err;
  }
  if (!rawRelPath || !String(rawRelPath).trim()) {
    const err = new Error('缺少原型路径参数 path');
    err.statusCode = 400;
    throw err;
  }

  let normRel = '';
  try {
    normRel = normalizePrototypeRelPath(repoRoot, rawRelPath);
  } catch (e) {
    const err = new Error(e.message);
    err.statusCode = 403;
    throw err;
  }

  const protoDir = path.resolve(repoRoot, '.spec', 'prototypes');
  const absPath = path.resolve(repoRoot, normRel);
  const ext = path.extname(absPath).toLowerCase();
  const mimeType = MIME_TYPES[ext] || 'text/html; charset=utf-8';

  if (!fs.existsSync(absPath)) {
    return {
      exists: false,
      repo_root: repoRoot,
      path: normRel,
      content: '',
      rendered_content: '',
      size: 0,
      mime_type: mimeType,
      updated_at: null,
    };
  }

  const stat = assertSafePrototypeRealFile(protoDir, absPath);
  const content = fs.readFileSync(absPath, 'utf8');
  const renderedContent = buildRenderedPrototypeHtml(protoDir, absPath, ext, content);

  return {
    exists: true,
    repo_root: repoRoot,
    path: normRel,
    content,
    rendered_content: renderedContent,
    size: stat.size,
    mime_type: mimeType,
    updated_at: new Date(stat.mtimeMs).toISOString(),
  };
}

function collectProtoDirStats(repoRoot) {
  const protoDir = path.resolve(repoRoot, '.spec', 'prototypes');
  if (!fs.existsSync(protoDir)) return [];
  const out = [];
  function walk(dir, depth) {
    if (depth > 3 || out.length >= 60) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (out.length >= 60) break;
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        try {
          const s = fs.statSync(full);
          out.push([path.relative(protoDir, full).replace(/\\/g, '/'), s.size, s.mtimeMs]);
        } catch {
          // ignore
        }
      }
    }
  }
  walk(protoDir, 0);
  return out;
}

export function computeRepoDigest(repoRoot) {
  try {
    const st = computeStatus(repoRoot, { includeGit: false });
    const gitLogPath = path.join(repoRoot, '.git', 'logs', 'HEAD');
    const gitStat = fs.existsSync(gitLogPath) ? fs.statSync(gitLogPath) : null;
    const protoStats = collectProtoDirStats(repoRoot);

    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          repo: repoRoot,
          charter: st.charter,
          summary: st.summary,
          modules: st.modules.map((m) => [
            m.id,
            m.title,
            m.kind,
            m.responsibility,
            m.layout,
            m.prototype,
            m.updated_at,
          ]),
          proto_stats: protoStats,
          features: st.features.map((f) => [
            f.id,
            f.parent_id,
            f.state,
            f.plan,
            f.feat_hash,
            f.updated_at,
            f.last_verify?.verified_at,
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

    if (pathname === '/api/prototype') {
      try {
        const { activeRepo } = resolveTargetRepo({
          requestedRepo: parsed.searchParams.get('repo') || repoRoot,
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: repoRoot,
        });
        const protoPath = parsed.searchParams.get('path') || '';
        const payload = readPrototypePayload(activeRepo || repoRoot, protoPath);
        const wantRaw =
          parsed.searchParams.get('raw') === '1' || parsed.searchParams.get('raw') === 'true';

        if (wantRaw) {
          if (!payload.exists) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`原型草图尚未生成: ${payload.path}`);
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "sandbox allow-scripts allow-forms; default-src 'unsafe-inline' 'unsafe-eval' https: data: blob:; connect-src 'none';",
          });
          res.end(payload.rendered_content || payload.content);
          return;
        }

        sendJson(res, 200, payload);
      } catch (err) {
        sendJson(res, err.statusCode || 500, { error: err.message });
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
    if (!isStrictSubpath(DIST_UI_DIR, safePath)) {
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
