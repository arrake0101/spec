import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  addReviewComment,
  clearReviewComments,
  compilePrdMarkdown,
  computeStatus,
  discoverScreenVariants,
  exportPrdDocument,
  exportSpecPack,
  listReviewComments,
  normalizePrototypeRelPath,
  removeReviewComment,
  resolveReviewComment,
} from './engine.mjs';
import {
  getPrdMarkdownPath,
  getPrototypesDir,
  getTokensCssPath,
  inspectDatabaseTables,
} from './db.mjs';
import { dedupeRepoPaths, resolveTargetRepo } from './registry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DIST_UI_DIR = path.resolve(__dirname, '..', 'dist-ui');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const INLINE_ASSET_MIMES = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function isStrictSubpath(parentDir, childPath) {
  const p =
    process.platform === 'win32'
      ? path.resolve(parentDir).toLowerCase()
      : path.resolve(parentDir);
  const c =
    process.platform === 'win32'
      ? path.resolve(childPath).toLowerCase()
      : path.resolve(childPath);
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

function resolveSafeTokensOrProtoCss(repoRoot, protoDir, baseDir, rawRef) {
  const s = String(rawRef || '').trim().split(/[?#]/)[0];
  if (!s || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s)) return null;

  // Allow direct or relative reference to `<repoRoot>/.spec/tokens.css`
  const tokensCssAbs = getTokensCssPath(repoRoot);
  const normalizedSlash = s.replace(/\\/g, '/');
  const candidateFromBase = s.startsWith('/')
    ? path.resolve(repoRoot, s.replace(/^\/+/, ''))
    : path.resolve(baseDir, s);

  const samePath = (a, b) =>
    (process.platform === 'win32' ? a.toLowerCase() : a) ===
    (process.platform === 'win32' ? b.toLowerCase() : b);

  if (
    samePath(candidateFromBase, tokensCssAbs) ||
    normalizedSlash === '.spec/tokens.css' ||
    normalizedSlash === '/.spec/tokens.css' ||
    (normalizedSlash === './tokens.css' &&
      !fs.existsSync(path.resolve(baseDir, 'tokens.css')) &&
      fs.existsSync(tokensCssAbs))
  ) {
    try {
      if (!fs.existsSync(tokensCssAbs)) return null;
      const lst = fs.lstatSync(tokensCssAbs);
      if (lst.isSymbolicLink() || !lst.isFile()) return null;
      const realSpecDir = fs.realpathSync(path.dirname(tokensCssAbs));
      const realTokens = fs.realpathSync(tokensCssAbs);
      if (!isStrictSubpath(realSpecDir, realTokens)) return null;
      return tokensCssAbs;
    } catch {
      return null;
    }
  }

  const protoCss = resolveSafeSiblingAsset(protoDir, baseDir, s);
  if (protoCss && path.extname(protoCss).toLowerCase() === '.css') {
    return protoCss;
  }
  return null;
}

function inlineCssImportsAndUrls(repoRoot, protoDir, cssBaseDir, cssText, visited = new Set()) {
  if (!cssText) return '';

  // 1. Recursively inline local @import "..." / @import url(...) including .spec/tokens.css
  let out = cssText.replace(
    /@import\s+(?:url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)|"([^"]+)"|'([^']+)')\s*([^;]*);/gi,
    (full, u1, u2, u3, s1, s2, mediaTail) => {
      const rawImport = (u1 ?? u2 ?? u3 ?? s1 ?? s2 ?? '').trim();
      const targetCss = resolveSafeTokensOrProtoCss(repoRoot, protoDir, cssBaseDir, rawImport);
      if (!targetCss) return full;
      const visitKey = process.platform === 'win32' ? targetCss.toLowerCase() : targetCss;
      if (visited.has(visitKey)) return `/* circular @import skipped: ${rawImport} */`;
      try {
        const nextVisited = new Set(visited);
        nextVisited.add(visitKey);
        const importedRaw = fs.readFileSync(targetCss, 'utf8');
        const inlined = inlineCssImportsAndUrls(
          repoRoot,
          protoDir,
          path.dirname(targetCss),
          importedRaw,
          nextVisited
        );
        const media = String(mediaTail || '').trim();
        return media ? `@media ${media} {\n${inlined}\n}` : inlined;
      } catch {
        return full;
      }
    }
  );

  // 2. Inline relative CSS url(...) assets inside .spec/prototypes/** as data: URIs
  out = out.replace(
    /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)/gi,
    (full, dq, sq, bare) => {
      const rawUrl = (dq ?? sq ?? bare ?? '').trim();
      if (!isRelativeAssetRef(rawUrl)) return full;
      const assetFile = resolveSafeSiblingAsset(protoDir, cssBaseDir, rawUrl);
      if (!assetFile) return full;
      const ext = path.extname(assetFile).toLowerCase();
      const mime = INLINE_ASSET_MIMES[ext];
      if (!mime) return full;
      try {
        const stat = fs.statSync(assetFile);
        if (stat.size > 2 * 1024 * 1024) return full;
        const b64 = fs.readFileSync(assetFile).toString('base64');
        return `url("data:${mime};base64,${b64}")`;
      } catch {
        return full;
      }
    }
  );

  return out;
}

function resolveSafeProtoModule(protoDir, baseDir, rawSpec) {
  if (!isRelativeAssetRef(rawSpec)) return null;
  const cleanSpec = String(rawSpec).trim().split(/[?#]/)[0];
  const candidates = [cleanSpec];
  if (!path.extname(cleanSpec)) {
    candidates.push(`${cleanSpec}.js`, `${cleanSpec}.mjs`);
  }
  for (const cand of candidates) {
    const resolved = resolveSafeSiblingAsset(protoDir, baseDir, cand);
    if (resolved) {
      const ext = path.extname(resolved).toLowerCase();
      if (ext === '.js' || ext === '.mjs') return resolved;
    }
  }
  return null;
}

function rewriteAndCollectEsmSource(protoDir, curBaseDir, jsSource, moduleMap) {
  function replaceSpec(full, prefix, quote, spec, suffix = '') {
    const depAbs = resolveSafeProtoModule(protoDir, curBaseDir, spec);
    if (!depAbs) return full;
    const relKey = path.relative(protoDir, depAbs).replace(/\\/g, '/');
    const virtualSpec = `spec-proto:///${relKey}`;
    if (!moduleMap.has(virtualSpec)) {
      moduleMap.set(virtualSpec, ''); // placeholder to guard cycles
      try {
        const depRaw = fs.readFileSync(depAbs, 'utf8');
        const rewrittenDep = rewriteAndCollectEsmSource(
          protoDir,
          path.dirname(depAbs),
          depRaw,
          moduleMap
        );
        moduleMap.set(virtualSpec, rewrittenDep);
      } catch {
        moduleMap.delete(virtualSpec);
        return full;
      }
    }
    return `${prefix}${quote}${virtualSpec}${quote}${suffix}`;
  }

  let out = jsSource;
  // Static `import ... from './x.js'` and `export ... from './x.js'`
  out = out.replace(
    /(\b(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?)(['"])(\.\.?\/[^'"]+)\2/g,
    (full, prefix, quote, spec) => replaceSpec(full, prefix, quote, spec)
  );
  // Dynamic `import('./x.js')`
  out = out.replace(
    /(\bimport\s*\(\s*)(['"])(\.\.?\/[^'"]+)\2(\s*\))/g,
    (full, prefix, quote, spec, suffix) => replaceSpec(full, prefix, quote, spec, suffix)
  );
  return out;
}

function escapeHtmlAttr(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildRenderedPrototypeHtml(repoRoot, protoDir, absPath, ext, rawContent) {
  if (ext === '.svg') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:12px;min-height:100%;display:flex;align-items:center;justify-content:center;background:transparent;color:inherit;box-sizing:border-box}svg{max-width:100%;height:auto}</style></head><body>${rawContent}</body></html>`;
  }
  if (ext !== '.html' && ext !== '.htm') {
    return rawContent;
  }

  const baseDir = path.dirname(absPath);
  let html = rawContent;

  // 1. Inline local <link rel="stylesheet" href="./sub.css" | "../tokens.css">
  html = html.replace(/<link\b((?:[^>"']|"[^"]*"|'[^']*')*?)\/?>/gi, (full, attrs) => {
    if (!/\brel\s*=\s*["']?stylesheet["']?/i.test(attrs)) return full;
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const rawHref = hrefMatch ? hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] : '';
    const cssFile = resolveSafeTokensOrProtoCss(repoRoot, protoDir, baseDir, rawHref);
    if (!cssFile) return full;
    try {
      const visitKey = process.platform === 'win32' ? cssFile.toLowerCase() : cssFile;
      const rawCss = fs.readFileSync(cssFile, 'utf8');
      const cssText = inlineCssImportsAndUrls(
        repoRoot,
        protoDir,
        path.dirname(cssFile),
        rawCss,
        new Set([visitKey])
      ).replace(/<\/style/gi, '<\\/style');
      return `<style data-prototype-inline="${escapeHtmlAttr(rawHref)}">\n${cssText}\n</style>`;
    } catch {
      return full;
    }
  });

  // 2. Inline @import (including .spec/tokens.css) and relative url(...) inside existing <style> blocks
  html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (full, attrs, body) => {
    if (/\bdata-prototype-inline=/i.test(attrs)) return full;
    const inlined = inlineCssImportsAndUrls(repoRoot, protoDir, baseDir, body, new Set()).replace(
      /<\/style/gi,
      '<\\/style'
    );
    return `<style${attrs}>${inlined}</style>`;
  });

  // 3. Handle <script> tags: classic external scripts vs `<script type="module">` with relative ESM imports
  const moduleMap = new Map();
  const esmEntries = [];

  html = html.replace(
    /<script\b((?:[^>"']|"[^"]*"|'[^']*')*?)>([\s\S]*?)<\/script>/gi,
    (full, attrs, inlineBody) => {
    const isModule = /\btype\s*=\s*["']?module["']?\b/i.test(attrs);
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const rawSrc = srcMatch ? srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] : '';

    if (!isModule) {
      if (!rawSrc || inlineBody.trim()) return full;
      const jsFile = resolveSafeSiblingAsset(protoDir, baseDir, rawSrc);
      if (!jsFile || path.extname(jsFile).toLowerCase() !== '.js') return full;
      try {
        const jsText = fs.readFileSync(jsFile, 'utf8').replace(/<\/script/gi, '<\\/script');
        return `<script data-prototype-inline="${escapeHtmlAttr(rawSrc)}">\n${jsText}\n</script>`;
      } catch {
        return full;
      }
    }

    // `<script type="module">` handling
    if (rawSrc) {
      const entryFile = resolveSafeProtoModule(protoDir, baseDir, rawSrc);
      if (!entryFile) return full;
      try {
        const entryRaw = fs.readFileSync(entryFile, 'utf8');
        const rewrittenEntry = rewriteAndCollectEsmSource(
          protoDir,
          path.dirname(entryFile),
          entryRaw,
          moduleMap
        );
        const idx = esmEntries.length;
        esmEntries.push({ label: rawSrc, code: rewrittenEntry });
        return `<script data-prototype-esm-entry="${idx}"></script>`;
      } catch {
        return full;
      }
    }

    // Inline `<script type="module">...</script>`
    if (!/(?:\bfrom\s*|\bimport\s*\(?)\s*['"]\.\.?\//.test(inlineBody)) {
      return full;
    }
    const rewrittenInline = rewriteAndCollectEsmSource(protoDir, baseDir, inlineBody, moduleMap);
    const idx = esmEntries.length;
    esmEntries.push({ label: `inline-${idx}`, code: rewrittenInline });
    return `<script data-prototype-esm-entry="${idx}"></script>`;
  });

  if (esmEntries.length > 0) {
    const safeJson = (obj) => JSON.stringify(obj).replace(/<\/script/gi, '<\\/script');
    const modObj = Object.fromEntries(moduleMap.entries());
    const loaderScript = `<script data-prototype-esm-bootstrapper="1">
(function(){
  const mods = ${safeJson(modObj)};
  const entries = ${safeJson(esmEntries)};
  const imports = {};
  for (const [k, code] of Object.entries(mods)) {
    imports[k] = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  }
  if (Object.keys(imports).length > 0) {
    const im = document.createElement('script');
    im.type = 'importmap';
    im.textContent = JSON.stringify({ imports });
    (document.head || document.documentElement).appendChild(im);
  }
  const boot = () => {
    for (let i = 0; i < entries.length; i++) {
      const anchor = document.querySelector('script[data-prototype-esm-entry="' + i + '"]');
      const s = document.createElement('script');
      s.type = 'module';
      s.src = URL.createObjectURL(new Blob([entries[i].code], { type: 'text/javascript' }));
      if (anchor && anchor.parentNode) anchor.parentNode.replaceChild(s, anchor);
      else (document.body || document.documentElement).appendChild(s);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
</script>`;
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `${loaderScript}\n</head>`);
    } else {
      html = `${loaderScript}\n${html}`;
    }
  }

  // 4. Inline local <img src="./diagram.svg|png|..."> inside .spec/prototypes/** as data: URIs
  html = html.replace(
    /(<img\b[^>]*?\bsrc\s*=\s*)(?:"([^"]+)"|'([^']+)')/gi,
    (full, prefixPart, dqRef, sqRef) => {
      const rawSrc = dqRef ?? sqRef ?? '';
      const imgFile = resolveSafeSiblingAsset(protoDir, baseDir, rawSrc);
      if (!imgFile) return full;
      const imgExt = path.extname(imgFile).toLowerCase();
      const mime = INLINE_ASSET_MIMES[imgExt];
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
    normRel = normalizePrototypeRelPath(repoRoot, rawRelPath, { allowDir: true });
  } catch (e) {
    const err = new Error(e.message);
    err.statusCode = 403;
    throw err;
  }

  // If caller requested a variant directory (e.g. `.spec/prototypes/foo/`), resolve its first existing variant
  if (normRel.endsWith('/')) {
    const variants = discoverScreenVariants(repoRoot, '', normRel);
    const firstExisting = variants.find((v) => v.exists) || variants[0];
    if (!firstExisting) {
      return {
        exists: false,
        repo_root: repoRoot,
        path: normRel,
        content: '',
        rendered_content: '',
        size: 0,
        mime_type: 'text/html; charset=utf-8',
        updated_at: null,
      };
    }
    normRel = firstExisting.path;
  }

  const protoDir = getPrototypesDir(repoRoot);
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
  const renderedContent = buildRenderedPrototypeHtml(repoRoot, protoDir, absPath, ext, content);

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
  const protoDir = getPrototypesDir(repoRoot);
  const out = [];
  const tokensCss = getTokensCssPath(repoRoot);
  if (fs.existsSync(tokensCss)) {
    try {
      const ts = fs.statSync(tokensCss);
      out.push(['../tokens.css', ts.size, ts.mtimeMs]);
    } catch {
      // ignore
    }
  }
  if (!fs.existsSync(protoDir)) return out;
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
          screens: (st.screens || []).map((s) => [
            s.id,
            s.title,
            s.responsibility,
            s.layout,
            s.prototype,
            s.figma_url,
            s.feature_ids,
            s.updated_at,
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
          review_comments: st.review_comments || [],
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
  extraRoots = [],
  clientEtag = '',
} = {}) {
  const { activeRepo, availableRepos } = resolveTargetRepo({
    requestedRepo,
    conversationId,
    fallbackRoot,
    extraRoots,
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

function toPackSlug(rawId) {
  const s = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'subtree';
}

export function buildExportPackPayload(repoRoot, { moduleId = '', screenId = '' } = {}) {
  if (!repoRoot || !String(repoRoot).trim()) {
    const err = new Error('未指定有效的 Spec 项目目录');
    err.statusCode = 400;
    throw err;
  }

  const cleanMod = String(moduleId || '').trim();
  const cleanScr = String(screenId || '').trim();
  const moduleIds = cleanMod
    ? cleanMod
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const screenIds = cleanScr
    ? cleanScr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  let res;
  try {
    res = exportSpecPack(repoRoot, {
      moduleIds,
      screenIds,
    });
  } catch (e) {
    const err = new Error(e.message);
    err.statusCode = /不存在|未找到/.test(e.message) ? 404 : e.statusCode || 400;
    throw err;
  }

  const targetId = [cleanMod, cleanScr].filter(Boolean).join(',');
  const slug = targetId ? toPackSlug(targetId) : 'full';
  const suggestedFilename = `${slug}.spec-pack.json`;
  const cliExportCmd =
    cleanMod && cleanScr
      ? `spec export --module ${cleanMod} --screen ${cleanScr} -o ${suggestedFilename}`
      : cleanMod
        ? `spec export --module ${cleanMod} -o ${suggestedFilename}`
        : cleanScr
          ? `spec export --screen ${cleanScr} -o ${suggestedFilename}`
          : `spec export -o ${suggestedFilename}`;

  return {
    repo_root: repoRoot,
    target_id: targetId,
    suggested_filename: suggestedFilename,
    cli_export_cmd: cliExportCmd,
    summary: res.summary,
    dropped_external_deps: res.dropped_external_deps,
    pack: res.pack,
  };
}

export function buildDocPayload(repoRoot, { materialize = false } = {}) {
  if (!repoRoot || !String(repoRoot).trim()) {
    const err = new Error('未指定有效的 Spec 项目目录');
    err.statusCode = 400;
    throw err;
  }
  if (materialize) {
    const res = exportPrdDocument(repoRoot);
    return {
      repo_root: repoRoot,
      prd_path: res.prd_path,
      markdown: res.markdown,
    };
  }
  const st = computeStatus(repoRoot, { includeGit: false });
  return {
    repo_root: repoRoot,
    prd_path: getPrdMarkdownPath(repoRoot),
    markdown: compilePrdMarkdown(st),
  };
}

export function mutateCommentsPayload(repoRoot, data = {}) {
  if (!repoRoot || !String(repoRoot).trim()) {
    const err = new Error('未指定有效的 Spec 项目目录');
    err.statusCode = 400;
    throw err;
  }
  const action = String(data.action || (data.comment ? 'add' : 'list')).trim().toLowerCase();
  if (action === 'list' || action === 'ls') {
    const includeResolved = data.all === true || data.all === '1' || data.all === 'true';
    return {
      repo_root: repoRoot,
      comments: listReviewComments(repoRoot, { includeResolved }),
    };
  }
  if (action === 'add') {
    const item = addReviewComment(repoRoot, {
      id: data.id || '',
      target_id: data.target_id || data.targetId || '',
      section_ref: data.section_ref || data.sectionRef || '',
      selection: data.selection || data.quote || '',
      comment: data.comment || data.text || '',
    });
    return {
      ok: true,
      item,
      comments: listReviewComments(repoRoot, { includeResolved: true }),
    };
  }
  if (action === 'resolve') {
    const res = resolveReviewComment(repoRoot, data.id || 'all');
    return {
      ok: true,
      ...res,
      comments: listReviewComments(repoRoot, { includeResolved: true }),
    };
  }
  if (action === 'remove' || action === 'rm' || action === 'delete') {
    const res = removeReviewComment(repoRoot, data.id || '');
    return {
      ok: true,
      ...res,
      comments: listReviewComments(repoRoot, { includeResolved: true }),
    };
  }
  if (action === 'clear') {
    const onlyResolved = Boolean(data.only_resolved || data.onlyResolved);
    const res = clearReviewComments(repoRoot, { onlyResolved });
    return {
      ok: true,
      ...res,
      comments: listReviewComments(repoRoot, { includeResolved: true }),
    };
  }
  const err = new Error(`不支持的批注操作 "${action}"`);
  err.statusCode = 400;
  throw err;
}

function readJsonRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      total += buf.length;
      if (total > 256 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('无效的 JSON 请求体'));
      }
    });
    req.on('error', reject);
  });
}

function computeSseClientDigest(client, serverRepoRoot, memo = new Map()) {
  const getDigest = (r) => {
    if (!r) return '';
    if (memo.has(r)) return memo.get(r);
    const d = computeRepoDigest(r);
    memo.set(r, d);
    return d;
  };

  const { activeRepo, availableRepos } = resolveTargetRepo({
    requestedRepo: client.requestedRepo,
    conversationId: client.conversationId,
    fallbackRoot: client.workspace || serverRepoRoot,
    extraRoots: serverRepoRoot ? [serverRepoRoot] : [],
  });

  const watched = client.requestedRepo
    ? activeRepo
      ? [activeRepo]
      : []
    : dedupeRepoPaths([activeRepo, ...availableRepos].filter(Boolean)).slice(0, 15);

  if (watched.length === 0) return 'empty';
  return `${activeRepo || ''}|` + watched.map((r) => `${r}:${getDigest(r)}`).join(';');
}

export function startUiServer(repoRoot, port = 4310) {
  const clients = new Set();

  const timer = setInterval(() => {
    if (clients.size === 0) return;
    const tickMemo = new Map();
    for (const client of clients) {
      const next = computeSseClientDigest(client, repoRoot, tickMemo);
      if (next && next !== client.lastDigest) {
        client.lastDigest = next;
        try {
          client.res.write('data: update\n\n');
        } catch {
          clients.delete(client);
        }
      }
    }
  }, 600);

  const server = http.createServer((req, res) => {
    let parsed;
    let pathname;
    try {
      parsed = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = decodeURIComponent(parsed.pathname || '/');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end('/* standalone spec ui stub */');
      return;
    }

    if (pathname === '/api/state') {
      try {
        const workspace = parsed.searchParams.get('workspace') || '';
        const payload = buildStatePayload({
          requestedRepo: parsed.searchParams.get('repo') || '',
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: workspace || repoRoot || '',
          extraRoots: repoRoot ? [repoRoot] : [],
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
        const workspace = parsed.searchParams.get('workspace') || '';
        const { activeRepo } = resolveTargetRepo({
          requestedRepo: parsed.searchParams.get('repo') || '',
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: workspace || repoRoot || '',
          extraRoots: repoRoot ? [repoRoot] : [],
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

    if (pathname === '/api/export-pack') {
      try {
        const workspace = parsed.searchParams.get('workspace') || '';
        const { activeRepo } = resolveTargetRepo({
          requestedRepo: parsed.searchParams.get('repo') || '',
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: workspace || repoRoot || '',
          extraRoots: repoRoot ? [repoRoot] : [],
        });
        const moduleId =
          parsed.searchParams.get('module') || parsed.searchParams.get('moduleId') || '';
        const screenId =
          parsed.searchParams.get('screen') || parsed.searchParams.get('screenId') || '';
        const payload = buildExportPackPayload(activeRepo || repoRoot, {
          moduleId,
          screenId,
        });
        sendJson(res, 200, payload);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
      }
      return;
    }

    if (pathname === '/api/db') {
      try {
        const workspace = parsed.searchParams.get('workspace') || '';
        const { activeRepo } = resolveTargetRepo({
          requestedRepo: parsed.searchParams.get('repo') || '',
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: workspace || repoRoot || '',
          extraRoots: repoRoot ? [repoRoot] : [],
        });
        sendJson(res, 200, inspectDatabaseTables(activeRepo || repoRoot));
      } catch (err) {
        sendJson(res, 500, { error: err.message });
      }
      return;
    }

    if (pathname === '/api/doc') {
      try {
        const workspace = parsed.searchParams.get('workspace') || '';
        const { activeRepo } = resolveTargetRepo({
          requestedRepo: parsed.searchParams.get('repo') || '',
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: workspace || repoRoot || '',
          extraRoots: repoRoot ? [repoRoot] : [],
        });
        const materialize =
          parsed.searchParams.get('materialize') === '1' ||
          parsed.searchParams.get('materialize') === 'true';
        sendJson(res, 200, buildDocPayload(activeRepo || repoRoot, { materialize }));
      } catch (err) {
        sendJson(res, err.statusCode || 500, { error: err.message });
      }
      return;
    }

    if (pathname === '/api/comments') {
      if (req.method === 'POST') {
        readJsonRequestBody(req)
          .then((body) => {
            const workspace = body.workspace || parsed.searchParams.get('workspace') || '';
            const { activeRepo } = resolveTargetRepo({
              requestedRepo: body.repo || parsed.searchParams.get('repo') || '',
              conversationId:
                body.conversationId || parsed.searchParams.get('conversationId') || '',
              fallbackRoot: workspace || repoRoot || '',
              extraRoots: repoRoot ? [repoRoot] : [],
            });
            sendJson(res, 200, mutateCommentsPayload(activeRepo || repoRoot, body));
          })
          .catch((err) => {
            sendJson(res, err.statusCode || 400, { error: err.message });
          });
        return;
      }

      try {
        const workspace = parsed.searchParams.get('workspace') || '';
        const { activeRepo } = resolveTargetRepo({
          requestedRepo: parsed.searchParams.get('repo') || '',
          conversationId: parsed.searchParams.get('conversationId') || '',
          fallbackRoot: workspace || repoRoot || '',
          extraRoots: repoRoot ? [repoRoot] : [],
        });
        const all = parsed.searchParams.get('all') || '1';
        sendJson(res, 200, mutateCommentsPayload(activeRepo || repoRoot, { action: 'list', all }));
      } catch (err) {
        sendJson(res, err.statusCode || 500, { error: err.message });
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
      const clientRecord = {
        res,
        requestedRepo: parsed.searchParams.get('repo') || '',
        conversationId: parsed.searchParams.get('conversationId') || '',
        workspace: parsed.searchParams.get('workspace') || '',
        lastDigest: '',
      };
      clientRecord.lastDigest = computeSseClientDigest(clientRecord, repoRoot);
      clients.add(clientRecord);
      req.on('close', () => clients.delete(clientRecord));
      res.on('close', () => clients.delete(clientRecord));
      return;
    }

    if (!fs.existsSync(path.join(DIST_UI_DIR, 'index.html'))) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('UI 静态资源尚未构建，请在 spec 仓库根目录运行: npm run build:ui');
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '') || 'index.html';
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
    const stream = fs.createReadStream(targetFile);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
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
                c.res.end();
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
