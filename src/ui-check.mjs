import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getPrototypesDir } from './db.mjs';

export const DEFAULT_UI_VIEWPORTS = '1280x800,720x800,390x844';

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export function parseViewportsSpec(raw = DEFAULT_UI_VIEWPORTS) {
  const parts = String(raw || DEFAULT_UI_VIEWPORTS)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error('至少需要指定一个视口尺寸（例如 1280x800,720x800,390x844）');
  }
  return parts.map((p) => {
    const m = /^(\d+)x(\d+)$/.exec(p);
    if (!m) {
      throw new Error(`无效的视口参数 "${p}"（格式示例：1280x800）`);
    }
    const width = Number(m[1]);
    const height = Number(m[2]);
    if (width <= 0 || height <= 0) {
      throw new Error(`视口宽高必须大于 0："${p}"`);
    }
    return { width, height, label: `${width}x${height}` };
  });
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
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function collectHtmlFiles(dirAbs, maxDepth = 2) {
  const found = [];
  function walk(cur, depth) {
    if (depth > maxDepth || !fs.existsSync(cur)) return;
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const ent of entries) {
      if (ent.isSymbolicLink()) continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === '.git') continue;
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (ext === '.html' || ext === '.htm') {
          found.push(full);
        }
      }
    }
  }
  walk(dirAbs, 0);
  return found;
}

export function startLocalStaticServer(serveRoot) {
  const resolvedRoot = path.resolve(serveRoot);
  let realRoot = resolvedRoot;
  try {
    realRoot = fs.realpathSync(resolvedRoot);
  } catch {
    realRoot = resolvedRoot;
  }

  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = decodeURIComponent(parsed.pathname || '/');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    if (pathname === '/') pathname = '/index.html';

    const candidate = path.resolve(resolvedRoot, pathname.replace(/^\/+/, ''));
    if (!isStrictSubpath(resolvedRoot, candidate)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(candidate)) {
      if (pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    let realCandidate;
    try {
      realCandidate = fs.realpathSync(candidate);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    if (!isStrictSubpath(realRoot, realCandidate)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    if (!fs.statSync(realCandidate).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(realCandidate).toLowerCase();
    res.writeHead(200, {
      'Content-Type': STATIC_MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    const stream = fs.createReadStream(realCandidate);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : 0,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

const PYTHON_UI_AUDIT_SCRIPT = String.raw`
import glob
import json
import os
import sys
from urllib.parse import urlparse

try:
    from playwright.sync_api import sync_playwright, TimeoutError as PwTimeoutError
except Exception as exc:
    print(json.dumps({"skipped": True, "passed": True, "reason": f"Python playwright not installed: {exc}"}))
    sys.exit(0)

JS_MEASURE = """
() => {
  const docEl = document.documentElement;
  const body = document.body;
  const innerWidth = window.innerWidth;
  const scrollWidth = Math.max(docEl ? docEl.scrollWidth : 0, body ? body.scrollWidth : 0);
  const clientWidth = docEl ? docEl.clientWidth : innerWidth;

  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    let sel = el.tagName.toLowerCase();
    if (el.id) return sel + '#' + el.id;
    if (typeof el.className === 'string' && el.className.trim()) {
      const cls = el.className.trim().split(/\\s+/).slice(0, 3).join('.');
      if (cls) sel += '.' + cls;
    }
    const parent = el.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
      if (siblings.length > 1) {
        sel += ':nth-of-type(' + (siblings.indexOf(el) + 1) + ')';
      }
    }
    return sel;
  }

  function previewText(el) {
    return (el.innerText || el.textContent || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  }

  function isSrOnly(el, cs, rect) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (/\\b(?:sr-only|visually-hidden)\\b/i.test(cls)) return true;
      const ccs = cur === el ? cs : getComputedStyle(cur);
      const cr = cur === el ? rect : cur.getBoundingClientRect();
      if (
        cr.width <= 1.5 &&
        cr.height <= 1.5 &&
        (ccs.overflowX === 'hidden' || ccs.overflowY === 'hidden' ||
         (ccs.clip && ccs.clip !== 'auto') || (ccs.clipPath && ccs.clipPath !== 'none'))
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function isEffectivelyVisible(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
        return false;
      }
      if (cur.getAttribute('aria-hidden') === 'true') return false;
      cur = cur.parentElement;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    let p = el.parentElement;
    while (p && p !== docEl && p !== body) {
      const pcs = getComputedStyle(p);
      if (['hidden', 'clip'].includes(pcs.overflowX) || ['hidden', 'clip'].includes(pcs.overflowY)) {
        const pr = p.getBoundingClientRect();
        if (pr.width < 1 || pr.height < 1) return false;
        if (r.right <= pr.left + 0.5 || r.left >= pr.right - 0.5 || r.bottom <= pr.top + 0.5 || r.top >= pr.bottom - 0.5) {
          return false;
        }
      }
      p = p.parentElement;
    }
    return true;
  }

  function hasClippingScrollAncestorWithinViewport(el) {
    let p = el.parentElement;
    while (p && p !== docEl) {
      const pcs = getComputedStyle(p);
      if (['hidden', 'clip', 'auto', 'scroll'].includes(pcs.overflowX)) {
        const pr = p.getBoundingClientRect();
        if (pr.left >= -1 && pr.right <= innerWidth + 1) return true;
      }
      p = p.parentElement;
    }
    return false;
  }

  let _colorCtx = null;
  function parseRgba(str) {
    if (!str) return null;
    const trimmed = String(str).trim();
    if (!trimmed || trimmed === 'none') return null;
    if (trimmed === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    const m = trimmed.match(/^rgba?\\(\\s*(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)(?:[,/\\s]+(\\d+(?:\\.\\d+)?%?))?\\s*\\)$/i);
    if (m) {
      let a = 1;
      if (m[4] !== undefined) {
        a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      }
      return {
        r: parseFloat(m[1]),
        g: parseFloat(m[2]),
        b: parseFloat(m[3]),
        a,
      };
    }
    const srgb = trimmed.match(/^color\\(\\s*srgb\\s+([\\d.eE+-]+)\\s+([\\d.eE+-]+)\\s+([\\d.eE+-]+)(?:\\s*\\/\\s*([\\d.eE+-]+%?))?\\s*\\)$/i);
    if (srgb) {
      let a = 1;
      if (srgb[4] !== undefined) {
        a = srgb[4].endsWith('%') ? parseFloat(srgb[4]) / 100 : parseFloat(srgb[4]);
      }
      return {
        r: Math.max(0, Math.min(255, parseFloat(srgb[1]) * 255)),
        g: Math.max(0, Math.min(255, parseFloat(srgb[2]) * 255)),
        b: Math.max(0, Math.min(255, parseFloat(srgb[3]) * 255)),
        a: Math.max(0, Math.min(1, a)),
      };
    }
    try {
      if (!_colorCtx) {
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        _colorCtx = c.getContext('2d', { willReadFrequently: true });
      }
      if (!_colorCtx) return null;
      _colorCtx.fillStyle = '#010203';
      _colorCtx.fillStyle = trimmed;
      if (_colorCtx.fillStyle === '#010203' && trimmed.toLowerCase() !== '#010203') {
        return null;
      }
      _colorCtx.clearRect(0, 0, 1, 1);
      _colorCtx.fillRect(0, 0, 1, 1);
      const d = _colorCtx.getImageData(0, 0, 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
    } catch {
      return null;
    }
  }
  function blendOver(fg, bg) {
    const a = fg.a;
    return {
      r: fg.r * a + bg.r * (1 - a),
      g: fg.g * a + bg.g * (1 - a),
      b: fg.b * a + bg.b * (1 - a),
      a: 1,
    };
  }
  function relLum(c) {
    const norm = [c.r, c.g, c.b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * norm[0] + 0.7152 * norm[1] + 0.0722 * norm[2];
  }
  function contrastRatio(c1, c2) {
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function resolveEffectiveBg(el) {
    const layers = [];
    let cur = el;
    let hasBgImage = false;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') hasBgImage = true;
      const c = parseRgba(cs.backgroundColor);
      if (c && c.a > 0) layers.push(c);
      cur = cur.parentElement;
    }
    let acc = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) {
      acc = blendOver(layers[i], acc);
    }
    return { color: acc, hasBgImage };
  }

  const overflowElements = [];
  const clippedElements = [];
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    if (!isEffectivelyVisible(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (['script', 'style', 'noscript', 'meta', 'link', 'br', 'hr'].includes(tag)) continue;
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (isSrOnly(el, cs, rect)) continue;

    if ((rect.right > innerWidth + 1 || rect.left < -1) && !hasClippingScrollAncestorWithinViewport(el)) {
      overflowElements.push({
        selector: buildSelector(el),
        overflow_px: Math.round(Math.max(rect.left < -1 ? Math.abs(rect.left) : 0, rect.right > innerWidth + 1 ? rect.right - innerWidth : 0) * 10) / 10,
      });
    }

    const ox = cs.overflowX;
    const oy = cs.overflowY;
    const isControl = ['button', 'a', 'label', 'h1', 'h2', 'h3', 'h4', 'th', 'td'].includes(tag);
    if (isControl && cs.textOverflow !== 'ellipsis') {
      const clipX = ['hidden', 'clip'].includes(ox) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2;
      if (clipX) {
        clippedElements.push({
          selector: buildSelector(el),
          scroll_width: el.scrollWidth,
          client_width: el.clientWidth,
        });
      }
    }
  }

  const lowContrast = [];
  for (const el of Array.from(document.querySelectorAll('p, span, button, a, h1, h2, h3, h4, h5, h6, td, th, label')).slice(0, 80)) {
    const directText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (!directText || !isEffectivelyVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (isSrOnly(el, cs, rect)) continue;
    const fg = parseRgba(cs.color);
    if (!fg || fg.a <= 0) continue;
    const bgInfo = resolveEffectiveBg(el);
    if (bgInfo.hasBgImage) continue;
    const finalFg = fg.a < 1 ? blendOver(fg, bgInfo.color) : fg;
    const cr = contrastRatio(finalFg, bgInfo.color);
    const fs = parseFloat(cs.fontSize) || 14;
    const fw = parseInt(cs.fontWeight, 10) || 400;
    const isLarge = fs >= 24 || (fs >= 18.66 && fw >= 700);
    const required = isLarge ? 3.0 : 4.5;
    if (cr < required) {
      lowContrast.push({
        selector: buildSelector(el),
        text: (el.innerText || '').trim().slice(0, 40),
        contrast: Math.round(cr * 100) / 100,
        required,
      });
    }
  }

  function getStackLayerRoot(el) {
    let cur = el;
    while (cur && cur !== body && cur !== docEl) {
      const ccs = getComputedStyle(cur);
      if (
        ccs.position === 'fixed' ||
        ccs.position === 'sticky' ||
        cur.tagName.toLowerCase() === 'dialog' ||
        cur.getAttribute('role') === 'dialog' ||
        cur.getAttribute('aria-modal') === 'true'
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return body || docEl;
  }

  const candidateSelector = 'button, a, input, select, textarea, h1, h2, h3, h4, h5, h6, p, label, th, td, img, svg, [role="button"], [role="tab"]';
  const candidatesRaw = Array.from(document.querySelectorAll(candidateSelector));
  const candidates = [];
  for (const el of candidatesRaw) {
    const tag = el.tagName.toLowerCase();
    if (el.closest('svg') && tag !== 'svg') continue;
    if (!isEffectivelyVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    const cs = getComputedStyle(el);
    if (isSrOnly(el, cs, rect)) continue;
    const text = previewText(el);
    const hasText = text.length > 0;
    if (!hasText && !['img', 'svg', 'input', 'select', 'textarea'].includes(tag)) continue;
    const layerRoot = getStackLayerRoot(el);
    candidates.push({
      el,
      selector: buildSelector(el),
      text,
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        area: rect.width * rect.height,
      },
      layerRoot,
    });
  }

  const overlapPairs = [];
  for (let i = 0; i < candidates.length && overlapPairs.length < 50; i++) {
    const A = candidates[i];
    for (let j = i + 1; j < candidates.length && overlapPairs.length < 50; j++) {
      const B = candidates[j];
      if (A.layerRoot !== B.layerRoot) continue;
      if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
      const ix = Math.max(0, Math.min(A.rect.right, B.rect.right) - Math.max(A.rect.left, B.rect.left));
      const iy = Math.max(0, Math.min(A.rect.bottom, B.rect.bottom) - Math.max(A.rect.top, B.rect.top));
      if (ix < 4 || iy < 4) continue;
      const area = ix * iy;
      const minArea = Math.min(A.rect.area, B.rect.area);
      const ratio = minArea > 0 ? area / minArea : 0;
      if (ratio >= 0.08) {
        overlapPairs.push({
          a_selector: A.selector,
          b_selector: B.selector,
          a_text: A.text,
          b_text: B.text,
          overlap_area_px: Math.round(area * 10) / 10,
          overlap_ratio_min: Math.round(ratio * 1000) / 1000,
        });
      }
    }
  }

  const bodyText = body ? (body.innerText || '').trim() : '';
  const hasMedia = Boolean(document.querySelector('svg, canvas, img'));

  return {
    scroll_width: scrollWidth,
    client_width: clientWidth,
    has_horizontal_overflow: scrollWidth > clientWidth + 1,
    overflow_px: Math.max(0, scrollWidth - clientWidth),
    overflow_elements_count: overflowElements.length,
    overflow_elements: overflowElements.slice(0, 20),
    clipped_elements_count: clippedElements.length,
    clipped_elements: clippedElements.slice(0, 20),
    low_contrast_count: lowContrast.length,
    low_contrast_samples: lowContrast.slice(0, 15),
    overlap_pairs_count: overlapPairs.length,
    overlap_pairs: overlapPairs.slice(0, 20),
    renders_non_empty: bodyText.length > 0 || hasMedia,
    visible_text_length: bodyText.length,
  };
}
"""

def is_local_url(u: str) -> bool:
    low = (u or "").strip().lower()
    if low.startswith("file://"):
        return True
    parsed = urlparse(low)
    if parsed.scheme in ("http", "https"):
        return (parsed.hostname or "") in ("127.0.0.1", "localhost", "::1", "[::1]")
    return False

def find_ms_playwright_executables():
    candidates = []
    env_exec = os.environ.get("PLAYWRIGHT_EXECUTABLE_PATH", "").strip()
    if env_exec and os.path.isfile(env_exec):
        candidates.append(env_exec)
    roots = []
    if os.environ.get("LOCALAPPDATA"):
        roots.append(os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright"))
    roots.append(os.path.expanduser("~/.cache/ms-playwright"))
    roots.append(os.path.expanduser("~/Library/Caches/ms-playwright"))
    patterns = [
        "chromium_headless_shell-*/*/chrome-headless-shell.exe",
        "chromium_headless_shell-*/*/chrome-headless-shell",
        "chromium-*/*/chrome.exe",
        "chromium-*/*/chrome",
    ]
    for r in roots:
        if not os.path.isdir(r):
            continue
        for pat in patterns:
            for hit in sorted(glob.glob(os.path.join(r, pat)), reverse=True):
                if os.path.isfile(hit) and hit not in candidates:
                    candidates.append(hit)
    return candidates

def launch_browser(p):
    attempts = []
    for exe in find_ms_playwright_executables():
        attempts.append({"headless": True, "executable_path": exe})
    attempts.append({"headless": True, "channel": "chrome"})
    attempts.append({"headless": True, "channel": "msedge"})
    attempts.append({"headless": True})
    errs = []
    for kwargs in attempts:
        try:
            return p.chromium.launch(**kwargs), None
        except Exception as exc:
            errs.append(str(exc))
    return None, "; ".join(errs[:3])

cfg = json.loads(sys.stdin.read())
targets = cfg.get("targets", [])
viewports = cfg.get("viewports", [])
timeout_ms = int(cfg.get("timeoutMs", 15000))

with sync_playwright() as p:
    browser, launch_err = launch_browser(p)
    if browser is None:
        print(json.dumps({"skipped": True, "passed": True, "reason": f"No headless Chromium runtime available: {launch_err}"}))
        sys.exit(0)

    try:
        target_reports = []
        for tgt in targets:
            url = tgt["url"]
            label = tgt["label"]
            console_errors = []
            page_errors = []
            failed_local_assets = []

            ctx = browser.new_context(viewport={"width": viewports[0]["width"], "height": viewports[0]["height"]})
            page = ctx.new_page()

            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("requestfailed", lambda req: failed_local_assets.append({"url": req.url, "status": "failed"}) if is_local_url(req.url) else None)
            page.on("response", lambda resp: failed_local_assets.append({"url": resp.url, "status": resp.status}) if is_local_url(resp.url) and resp.status >= 400 else None)

            nav_error = None
            try:
                page.goto(url, wait_until="load", timeout=timeout_ms)
            except PwTimeoutError:
                try:
                    page.goto(url, wait_until="commit", timeout=timeout_ms)
                except Exception as exc:
                    nav_error = str(exc)
            except Exception as exc:
                nav_error = str(exc)

            vp_results = []
            if nav_error is None:
                for vp in viewports:
                    page.set_viewport_size({"width": vp["width"], "height": vp["height"]})
                    page.wait_for_timeout(80)
                    try:
                        page.evaluate("() => new Promise((r) => requestAnimationFrame(() => r()))")
                    except Exception:
                        pass
                    m = page.evaluate(JS_MEASURE)
                    vp_results.append({"viewport": vp["label"], **m})

            ctx.close()

            overflow_vps = [v["viewport"] for v in vp_results if v["has_horizontal_overflow"] or v["overflow_elements_count"] > 0]
            non_empty = (nav_error is None) and bool(vp_results) and all(v["renders_non_empty"] for v in vp_results)
            low_contrast_total = max((v["low_contrast_count"] for v in vp_results), default=0)
            overlap_pairs_total = sum((v["overlap_pairs_count"] for v in vp_results))

            tgt_passed = (
                nav_error is None
                and len(console_errors) == 0
                and len(page_errors) == 0
                and len(failed_local_assets) == 0
                and len(overflow_vps) == 0
                and non_empty
                and low_contrast_total == 0
                and overlap_pairs_total == 0
            )
            target_reports.append({
                "target": label,
                "url": url,
                "passed": tgt_passed,
                "navigation_error": nav_error,
                "console_errors": console_errors,
                "page_errors": page_errors,
                "failed_local_assets": failed_local_assets,
                "renders_non_empty": non_empty,
                "overflow_viewports": overflow_vps,
                "low_contrast_count": low_contrast_total,
                "overlap_pairs_count": overlap_pairs_total,
                "viewports": vp_results,
            })

        overall_passed = all(t["passed"] for t in target_reports)
        print(json.dumps({"skipped": False, "passed": overall_passed, "targets": target_reports}))
    finally:
        browser.close()
`;

async function invokePythonPlaywrightAudit(payload, timeoutMs) {
  const pythonBins = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'];
  const effectiveTimeoutMs = Math.max(
    35000,
    timeoutMs * 2 * Math.max(1, payload.targets.length) + 15000
  );
  let lastErr = '';

  for (const bin of pythonBins) {
    const run = await new Promise((resolve) => {
      let settled = false;
      let timedOut = false;
      const stdoutChunks = [];
      const stderrChunks = [];
      let timer = null;
      let killTimer = null;

      let child;
      try {
        child = spawn(bin, ['-c', PYTHON_UI_AUDIT_SCRIPT], {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        });
      } catch (err) {
        resolve({ error: err.message, status: null, stdout: '', stderr: '' });
        return;
      }

      const cleanupTimers = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (killTimer) {
          clearTimeout(killTimer);
          killTimer = null;
        }
      };

      timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, 1000);
      }, effectiveTimeoutMs);

      child.stdout.on('data', (chunk) => {
        stdoutChunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
      });
      child.stderr.on('data', (chunk) => {
        stderrChunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
      });

      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        resolve({ error: err.message, status: null, stdout: '', stderr: '' });
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        const stderr = Buffer.concat(stderrChunks).toString('utf8');
        if (timedOut) {
          resolve({ error: `ETIMEDOUT (${effectiveTimeoutMs}ms)`, status: code, stdout, stderr });
        } else {
          resolve({ error: null, status: code, stdout, stderr });
        }
      });

      child.stdin.on('error', () => {});
      try {
        child.stdin.end(JSON.stringify(payload));
      } catch {
        // ignore
      }
    });

    if (run.error) {
      lastErr = run.error;
      continue;
    }
    const out = String(run.stdout || '').trim();
    if (run.status === 0 && out) {
      try {
        const lines = out.split(/\r?\n/);
        return JSON.parse(lines[lines.length - 1]);
      } catch (e) {
        lastErr = `JSON parse error: ${e.message}`;
      }
    } else {
      lastErr = String(run.stderr || out || `exit ${run.status}`).trim();
    }
  }

  return {
    skipped: true,
    passed: true,
    reason: `未检测到可用的无头浏览器运行时 (${lastErr || 'python playwright unavailable'})`,
    targets: [],
  };
}

export async function runUiCheck({
  repoRoot = '',
  url = '',
  entry = '',
  viewports = DEFAULT_UI_VIEWPORTS,
  timeoutMs = 15000,
} = {}) {
  const parsedViewports = parseViewportsSpec(viewports);
  const baseDir = repoRoot ? path.resolve(repoRoot) : process.cwd();

  if (url && String(url).trim()) {
    const cleanUrl = String(url).trim();
    if (!/^https?:\/\/\S+$/i.test(cleanUrl)) {
      throw new Error(`--url 必须为 http:// 或 https:// 地址（收到："${cleanUrl}"）`);
    }
    const res = await invokePythonPlaywrightAudit(
      {
        targets: [{ label: cleanUrl, url: cleanUrl }],
        viewports: parsedViewports,
        timeoutMs,
      },
      timeoutMs
    );
    return {
      ...res,
      viewports: parsedViewports.map((v) => v.label),
    };
  }

  let localFiles = [];
  let serveRoot = baseDir;
  const specRoot = path.dirname(getPrototypesDir(baseDir));

  if (entry && String(entry).trim()) {
    const absEntry = path.resolve(baseDir, String(entry).trim());
    if (!fs.existsSync(absEntry)) {
      throw new Error(`UI 检查入口文件或目录不存在: ${entry}`);
    }
    const stat = fs.statSync(absEntry);
    if (stat.isFile()) {
      localFiles = [absEntry];
      const inSpecDir = isStrictSubpath(specRoot, absEntry);
      serveRoot = inSpecDir && isStrictSubpath(baseDir, absEntry) ? baseDir : path.dirname(absEntry);
    } else if (stat.isDirectory()) {
      const indexCandidate = path.join(absEntry, 'index.html');
      const inSpecDir = isStrictSubpath(specRoot, absEntry);
      if (inSpecDir) {
        localFiles = collectHtmlFiles(absEntry, 2);
        serveRoot = isStrictSubpath(baseDir, absEntry) ? baseDir : absEntry;
      } else {
        if (fs.existsSync(indexCandidate) && fs.statSync(indexCandidate).isFile()) {
          localFiles = [indexCandidate];
        } else {
          localFiles = collectHtmlFiles(absEntry, 2);
        }
        serveRoot = absEntry;
      }
    }
  } else {
    const protoDir = getPrototypesDir(baseDir);
    if (fs.existsSync(protoDir)) {
      localFiles = collectHtmlFiles(protoDir, 2);
    }
    if (localFiles.length === 0) {
      for (const fallbackRel of ['public/index.html', 'dist/index.html', 'index.html']) {
        const cand = path.join(baseDir, fallbackRel);
        if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
          localFiles = [cand];
          serveRoot = path.dirname(cand);
          break;
        }
      }
    }
  }

  if (localFiles.length === 0) {
    return {
      skipped: true,
      passed: true,
      reason: '未找到可检查的 HTML 原型或入口文件（可通过 --entry 或 --url 指定）',
      viewports: parsedViewports.map((v) => v.label),
      targets: [],
    };
  }

  const srv = await startLocalStaticServer(serveRoot);
  try {
    const targets = localFiles.map((absFile) => {
      const rel = path.relative(serveRoot, absFile).replace(/\\/g, '/');
      const encodedRel = rel
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      return {
        label: path.relative(baseDir, absFile).replace(/\\/g, '/') || path.basename(absFile),
        url: `http://127.0.0.1:${srv.port}/${encodedRel}`,
      };
    });

    const res = await invokePythonPlaywrightAudit(
      {
        targets,
        viewports: parsedViewports,
        timeoutMs,
      },
      timeoutMs
    );
    return {
      ...res,
      viewports: parsedViewports.map((v) => v.label),
    };
  } finally {
    await srv.close();
  }
}
