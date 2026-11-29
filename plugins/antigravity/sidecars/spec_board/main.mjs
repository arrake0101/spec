import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAMPED_ROOT = '__SPECFLOW_ROOT__';
const SPECFLOW_ROOT =
  process.env.SPECFLOW_ROOT ||
  (!STAMPED_ROOT.startsWith('__')
    ? STAMPED_ROOT
    : path.resolve(__dirname, '..', '..', '..', '..'));

const {
  buildStatePayload,
  readPrototypePayload,
  buildExportPackPayload,
  buildDocPayload,
  DIST_UI_DIR,
} = await import(pathToFileURL(path.join(SPECFLOW_ROOT, 'src', 'server.mjs')).href);
const { inspectDatabaseTables } = await import(
  pathToFileURL(path.join(SPECFLOW_ROOT, 'src', 'db.mjs')).href
);
const { resolveTargetRepo } = await import(
  pathToFileURL(path.join(SPECFLOW_ROOT, 'src', 'registry.mjs')).href
);

const app = new SidecarApp();

app.page('/', () => fs.readFileSync(path.join(DIST_UI_DIR, 'index.html'), 'utf8'));

function serveAsset(fileRel, contentType) {
  return () =>
    new Response(fs.readFileSync(path.join(DIST_UI_DIR, fileRel), 'utf8'), {
      contentType,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
}

app.api('/app.js', serveAsset('assets/app.js', 'application/javascript; charset=utf-8'), 'GET');
app.api('/assets/app.js', serveAsset('assets/app.js', 'application/javascript; charset=utf-8'), 'GET');
app.api(
  '/assets/app.css',
  () => {
    const cssPath = path.join(DIST_UI_DIR, 'assets/app.css');
    const cssBody = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';
    return new Response(cssBody, {
      contentType: 'text/css; charset=utf-8',
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
  },
  'GET'
);

app.api(
  '/api/state',
  (data = {}) => {
    const conv = String(data.conversationId || app.config?.conversationId || '').trim();
    const repo = typeof data.repo === 'string' ? data.repo : '';
    const workspace = typeof data.workspace === 'string' ? data.workspace : '';
    const etag = typeof data.etag === 'string' ? data.etag : '';
    return buildStatePayload({
      requestedRepo: repo,
      conversationId: conv,
      fallbackRoot: workspace,
      clientEtag: etag,
    });
  },
  'GET'
);

app.api(
  '/api/prototype',
  (data = {}) => {
    const conv = String(data.conversationId || app.config?.conversationId || '').trim();
    const repo = typeof data.repo === 'string' ? data.repo : '';
    const workspace = typeof data.workspace === 'string' ? data.workspace : '';
    const protoPath = typeof data.path === 'string' ? data.path : '';
    const wantRaw = data.raw === '1' || data.raw === 'true';

    const { activeRepo } = resolveTargetRepo({
      requestedRepo: repo,
      conversationId: conv,
      fallbackRoot: workspace,
    });
    if (!activeRepo) {
      return new Response(JSON.stringify({ error: '当前没有活跃的 Spec 项目' }), {
        status: 404,
        contentType: 'application/json; charset=utf-8',
      });
    }

    try {
      const payload = readPrototypePayload(activeRepo, protoPath);
      if (wantRaw) {
        if (!payload.exists) {
          return new Response(`原型草图尚未生成: ${payload.path}`, {
            status: 404,
            contentType: 'text/plain; charset=utf-8',
          });
        }
        return new Response(payload.rendered_content || payload.content, {
          status: 200,
          contentType: 'text/html; charset=utf-8',
          headers: {
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "sandbox allow-scripts allow-forms; default-src 'unsafe-inline' 'unsafe-eval' https: data: blob:; connect-src 'none';",
          },
        });
      }
      return payload;
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: err.statusCode || 403,
        contentType: 'application/json; charset=utf-8',
      });
    }
  },
  'GET'
);

app.api(
  '/api/export-pack',
  (data = {}) => {
    const conv = String(data.conversationId || app.config?.conversationId || '').trim();
    const repo = typeof data.repo === 'string' ? data.repo : '';
    const workspace = typeof data.workspace === 'string' ? data.workspace : '';
    const moduleId =
      typeof data.module === 'string'
        ? data.module
        : typeof data.moduleId === 'string'
          ? data.moduleId
          : '';
    const screenId =
      typeof data.screen === 'string'
        ? data.screen
        : typeof data.screenId === 'string'
          ? data.screenId
          : '';

    const { activeRepo } = resolveTargetRepo({
      requestedRepo: repo,
      conversationId: conv,
      fallbackRoot: workspace,
    });
    if (!activeRepo) {
      return new Response(JSON.stringify({ error: '当前没有活跃的 Spec 项目' }), {
        status: 404,
        contentType: 'application/json; charset=utf-8',
      });
    }

    try {
      return buildExportPackPayload(activeRepo, { moduleId, screenId });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: err.statusCode || 400,
        contentType: 'application/json; charset=utf-8',
      });
    }
  },
  'GET'
);

app.api(
  '/api/db',
  (data = {}) => {
    const conv = String(data.conversationId || app.config?.conversationId || '').trim();
    const repo = typeof data.repo === 'string' ? data.repo : '';
    const workspace = typeof data.workspace === 'string' ? data.workspace : '';
    const { activeRepo } = resolveTargetRepo({
      requestedRepo: repo,
      conversationId: conv,
      fallbackRoot: workspace,
    });
    if (!activeRepo) return { db_path: '', tables: [] };
    return inspectDatabaseTables(activeRepo);
  },
  'GET'
);

app.api(
  '/api/doc',
  (data = {}) => {
    const conv = String(data.conversationId || app.config?.conversationId || '').trim();
    const repo = typeof data.repo === 'string' ? data.repo : '';
    const workspace = typeof data.workspace === 'string' ? data.workspace : '';
    const { activeRepo } = resolveTargetRepo({
      requestedRepo: repo,
      conversationId: conv,
      fallbackRoot: workspace,
    });
    if (!activeRepo) {
      return new Response(JSON.stringify({ error: '当前没有活跃的 Spec 项目' }), {
        status: 404,
        contentType: 'application/json; charset=utf-8',
      });
    }
    try {
      const materialize =
        data.materialize === '1' || data.materialize === 'true' || data.materialize === true;
      return buildDocPayload(activeRepo, { materialize });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: err.statusCode || 400,
        contentType: 'application/json; charset=utf-8',
      });
    }
  },
  'GET'
);

app.run();
