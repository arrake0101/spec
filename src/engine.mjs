import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  getPrdMarkdownPath,
  getPrototypesDir,
  getSnapshotPath,
  getTableColumns,
  getTokensCssPath,
  hashFeatureSpec,
  hasTable,
  inferModuleFromFiles,
  resolveSpecDirName,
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

const ANTI_SCHEMA_RULES = [
  {
    kind: 'sql_ddl',
    label: 'SQL DDL 表/字段定义',
    patterns: [
      /\b(?:CREATE|ALTER|DROP)\s+(?:(?:VIRTUAL|TEMP|TEMPORARY|UNLOGGED|IF\s+NOT\s+EXISTS|IF\s+EXISTS)\s+)*(?:TABLE|INDEX|VIEW|COLUMN|SCHEMA)\b/i,
      /\bFOREIGN\s+KEY\s*\(/i,
      /\bFOREIGN\s+KEY\b[^\n]{0,40}\bREFERENCES\b/i,
      /\bREFERENCES\s+[`"']?[a-zA-Z_][a-zA-Z0-9_]*[`"']?\s*\(\s*[a-zA-Z_][a-zA-Z0-9_,\s]*\s*\)/i,
      /\b(?:INTEGER|INT|BIGINT|SMALLINT|TEXT|BOOLEAN|UUID|SERIAL|BIGSERIAL|SMALLSERIAL)\s+PRIMARY\s+KEY\b/i,
      /\bPRIMARY\s+KEY\s*\(\s*[`"']?[a-zA-Z_][a-zA-Z0-9_]*[`"']?(?:\s*,\s*[`"']?[a-zA-Z_][a-zA-Z0-9_]*[`"']?)*\s*\)/i,
      /\b(?:VARCHAR|NVARCHAR|CHAR|DECIMAL|NUMERIC)\s*\(\s*\d+(?:\s*,\s*\d+)?\s*\)/i,
      /\bNOT\s+NULL\b[^\n]{0,40}\b(?:DEFAULT|UNIQUE|PRIMARY\s+KEY|REFERENCES)\b/i,
      /(?:表|table|entity|schema|模型)\s+[`"']?[a-zA-Z_][a-zA-Z0-9_]*[`"']?\s*\(\s*[`"']?[a-zA-Z_][a-zA-Z0-9_]*[`"']?\s+(?:INT|INTEGER|TEXT|UUID|BIGINT|SMALLINT|SERIAL|BIGSERIAL|VARCHAR|CHAR|BOOLEAN|BOOL|FLOAT|DOUBLE|DECIMAL|NUMERIC|TIMESTAMP|DATETIME|DATE|JSONB?|BLOB)\b/i,
    ],
  },
  {
    kind: 'orm_schema',
    label: 'ORM 数据表/实体列定义',
    patterns: [
      /\b(?:pgTable|sqliteTable|mysqlTable)\s*\(/,
      /\b(?:serial|varchar|integer|bigint|timestamp|boolean|uuid)\s*\(\s*['"][a-z0-9_]+['"]/i,
      /\bmodel\s+[A-Z][A-Za-z0-9_]*\s*\{[^}]*(?:@(?:id|unique|relation|default|map)\b|\b(?:String|Int|BigInt|Float|Decimal|Boolean|DateTime|Json|Bytes)\b)/s,
      /\b(?:db\.)?Column\s*\(\s*(?:['"][^'"]+['"]\s*,\s*)?(?:db\.)?(?:String|Integer|Int|BigInteger|SmallInteger|Float|Numeric|Boolean|DateTime|Date|Text|UUID|JSON|JSONB|Enum|ForeignKey)\b/i,
      /\bmapped_column\s*\(/,
      /\bmodels\.(?:Model|CharField|TextField|IntegerField|BigIntegerField|SmallIntegerField|FloatField|DecimalField|BooleanField|DateField|DateTimeField|UUIDField|JSONField|EmailField|SlugField|URLField|ForeignKey|OneToOneField|ManyToManyField)\b/,
      /@(?:Entity|Column|PrimaryGeneratedColumn)\s*\(/,
      /\b(?:interface|type)\s+[A-Z][A-Za-z0-9_]*\s*(?:=\s*)?\{[^}]{1,600}?\b[a-z_][A-Za-z0-9_]*\??\s*:\s*(?:string|number|boolean|Date|UUID)\b[^}]*(?:;|,|\r?\n)\s*[a-z_]/s,
    ],
  },
  {
    kind: 'markdown_field_table',
    label: 'Markdown 字段类型表',
    test(text) {
      const inlineMatch =
        /\|\s*(?:字段|字段名|字段名称|列名|columns?|fields?|field[\s_-]?names?)\s*\|\s*(?:类型|数据类型|字段类型|types?|data[\s_-]?types?)\s*\|/i.exec(
          text
        );
      if (inlineMatch) return inlineMatch[0].slice(0, 60);

      const lines = text.split(/\r?\n/);
      const strongCellRe =
        /^(?:fields?|field[\s_-]?names?|data[\s_-]?types?|nullable|is[\s_-]?null|not[\s_-]?null|pk|fk|primary[\s_-]?keys?|foreign[\s_-]?keys?|字段|字段名|字段名称|字段类型|列名|数据类型|可空|是否可空|非空|主键|外键)$/;
      const secondaryCellRe =
        /^(?:columns?|cols?|types?|defaults?|default[\s_-]?values?|constraints?|index(?:es)?|length|类型|默认值|约束|长度|索引)$/;
      const typeCellRe = /^(?:types?|data[\s_-]?types?|类型|数据类型|字段类型)$/;

      for (let i = 0; i < lines.length - 1; i++) {
        const hdr = lines[i];
        const sep = lines[i + 1];
        if (/\|[^\n]+\|/.test(hdr) && /^\s*\|?\s*:?-{2,}:?\s*\|/.test(sep)) {
          const cells = hdr
            .split('|')
            .map((c) => c.trim().toLowerCase())
            .filter(Boolean);
          let strongHits = 0;
          let secondaryHits = 0;
          let hasTypeCell = false;
          let firstMatch = null;
          for (const cell of cells) {
            if (typeCellRe.test(cell)) hasTypeCell = true;
            if (strongCellRe.test(cell)) {
              strongHits++;
              if (!firstMatch) firstMatch = cell;
            } else if (secondaryCellRe.test(cell)) {
              secondaryHits++;
              if (!firstMatch) firstMatch = cell;
            }
          }
          const totalHits = strongHits + secondaryHits;
          if ((strongHits >= 1 && totalHits >= 2) || (secondaryHits >= 2 && hasTypeCell)) {
            return firstMatch || hdr.slice(0, 60);
          }
        }
      }
      return null;
    },
  },
  {
    kind: 'json_schema_dump',
    label: 'JSON Schema / 字段清单倾倒',
    test(text) {
      const schemaHit =
        /["']\$schema["']\s*:/i.exec(text) ||
        /["']type["']\s*:\s*["']object["'][\s\S]{0,500}["']properties["']\s*:\s*\{/i.exec(text) ||
        /["']properties["']\s*:\s*\{[\s\S]{0,500}["']type["']\s*:\s*["'](?:string|number|integer|boolean|array|object)["']/i.exec(
          text
        ) ||
        /\{\s*["']?(?:fields|columns|schema|properties|tables|attrs|attributes)["']?\s*:\s*[\[{][\s\S]{0,600}?(?:["']?(?:type|attrs|attributes|columns|fields)["']?\s*:|["'][a-z_][a-z0-9_]{0,28}["']\s*:\s*["'](?:string|int|integer|bigint|float|decimal|boolean|bool|varchar|text|uuid|timestamp|datetime|jsonb?)["'])/i.exec(
          text
        );
      if (schemaHit) return schemaHit[0].slice(0, 80);

      const quotedPairs =
        text.match(
          /["'][a-z_][a-z0-9_]{1,28}["']\s*:\s*["'](?:string|int|integer|bigint|float|decimal|boolean|bool|varchar|text|uuid|timestamp|datetime|jsonb?)["']/gi
        ) || [];
      if (quotedPairs.length >= 3) {
        return quotedPairs.slice(0, 3).join(', ');
      }
      return null;
    },
  },
];

const CODE_PATH_DUMP_RE =
  /(?:^|[\s(`"',;])(?!(?:\.spec\/prototypes\/))([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|vue|svelte|sql|prisma|c|cc|cpp|h|cs|rb|php))\b/g;

export function assertCleanPrdText(fieldLabel, rawText, { maxChars = 0, maxCharsHint = '' } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return;

  for (const rule of ANTI_SCHEMA_RULES) {
    let hit = null;
    if (typeof rule.test === 'function') {
      hit = rule.test(text);
    } else if (Array.isArray(rule.patterns)) {
      for (const pat of rule.patterns) {
        const m = pat.exec(text);
        if (m) {
          hit = m[0].slice(0, 80);
          break;
        }
      }
    }
    if (hit) {
      throw new Error(
        `脱水 PRD 防膨胀拦截（${fieldLabel}）：禁止在产品图谱中写入 ${rule.label}（命中片段：${hit}）。数据库表结构与字段类型必须下沉至代码与迁移层固化`
      );
    }
  }

  CODE_PATH_DUMP_RE.lastIndex = 0;
  const codePaths = [];
  let pm;
  while ((pm = CODE_PATH_DUMP_RE.exec(text)) !== null) {
    codePaths.push(pm[1]);
  }
  if (codePaths.length >= 3) {
    throw new Error(
      `脱水 PRD 防膨胀拦截（${fieldLabel}）：禁止在产品规则中堆砌源码文件路径清单（检测到 ${codePaths.length} 处代码路径：${codePaths.slice(0, 3).join(', ')}）`
    );
  }

  if (maxChars > 0 && text.length > maxChars) {
    const guidance =
      maxCharsHint ||
      '请精炼为紧凑的结构化 Markdown 小文档（首行一句话摘要 + 设计思路 + 验收规则），勿堆砌冗长实现细节';
    throw new Error(
      `脱水 PRD 防膨胀拦截（${fieldLabel}）：内容过长（${text.length} 字符，上限 ${maxChars}），${guidance}`
    );
  }
}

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

export function normalizePrototypeRelPath(repoRoot, rawPath, { allowDir = false } = {}) {
  const rawStr = String(rawPath || '').trim();
  if (!rawStr) return '';

  const hasTrailingSlash = /[\\/]+$/.test(rawStr);
  const cleaned = rawStr
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!cleaned) return '';

  const specDirName = resolveSpecDirName(repoRoot);
  const protoDir = path.resolve(getPrototypesDir(repoRoot));
  let subRel = cleaned;
  if (subRel.startsWith(`${specDirName}/${PROTOTYPES_SUBDIR}/`)) {
    subRel = subRel.slice(`${specDirName}/${PROTOTYPES_SUBDIR}/`.length);
  } else if (subRel.startsWith(`${PROTOTYPES_SUBDIR}/`)) {
    subRel = subRel.slice(`${PROTOTYPES_SUBDIR}/`.length);
  }

  const candidateAbs = path.resolve(protoDir, subRel);
  const relBack = path.relative(protoDir, candidateAbs);
  if (!relBack || relBack.startsWith('..') || path.isAbsolute(relBack)) {
    throw new Error(`原型路径必须位于 ${specDirName}/${PROTOTYPES_SUBDIR}/ 目录内，禁止路径穿越`);
  }

  const ext = path.extname(candidateAbs).toLowerCase();
  const isExistingDir =
    fs.existsSync(candidateAbs) &&
    (() => {
      try {
        return fs.statSync(candidateAbs).isDirectory();
      } catch {
        return false;
      }
    })();

  if (allowDir && (hasTrailingSlash || isExistingDir || ext === '')) {
    return `${specDirName}/${PROTOTYPES_SUBDIR}/${relBack.replace(/\\/g, '/')}/`;
  }

  if (!ALLOWED_PROTO_EXTS.has(ext)) {
    throw new Error(
      `原型文件 "${rawStr}" 格式不支持（仅允许 .html / .htm / .svg 静态原型草图${allowDir ? '或多变体子目录' : ''}）`
    );
  }

  return `${specDirName}/${PROTOTYPES_SUBDIR}/${relBack.replace(/\\/g, '/')}`;
}

export function normalizeScreenPrototypeSpec(repoRoot, rawPath) {
  return normalizePrototypeRelPath(repoRoot, rawPath, { allowDir: true });
}

function normalizeFigmaUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (!/^https?:\/\/\S+$/i.test(s)) {
    throw new Error(`无效的 Figma 链接 "${s}"（需为 http:// 或 https:// 完整 URL）`);
  }
  return s;
}

function extractVariantStemAndTag(baseName) {
  const dotLetter = /^(.+)\.([a-z])$/i.exec(baseName);
  if (dotLetter) {
    return { stem: dotLetter[1], tag: dotLetter[2].toUpperCase() };
  }
  const versioned = /^(.+?)[._-](v\d+[a-z0-9_-]*|variant\d*[a-z0-9_-]*|alt\d*[a-z0-9_-]*)$/i.exec(
    baseName
  );
  if (versioned) {
    return { stem: versioned[1], tag: versioned[2] };
  }
  return { stem: baseName, tag: '' };
}

function formatVariantLabel(idOrTag, fallbackName = '') {
  const clean = String(idOrTag || fallbackName || '').trim();
  if (!clean) return 'Default';
  if (/^[a-z]$/i.test(clean)) return `Variant ${clean.toUpperCase()}`;
  if (/^v\d+$/i.test(clean)) return clean.toUpperCase();
  return clean;
}

function safeListProtoFilesInDir(protoRoot, dirAbs, specDirName = SPEC_DIR) {
  if (!fs.existsSync(dirAbs)) return [];
  try {
    const lstat = fs.lstatSync(dirAbs);
    if (lstat.isSymbolicLink() || !lstat.isDirectory()) return [];
    const realProto = fs.existsSync(protoRoot) ? fs.realpathSync(protoRoot) : protoRoot;
    const realDir = fs.realpathSync(dirAbs);
    const relCheck = path.relative(
      process.platform === 'win32' ? realProto.toLowerCase() : realProto,
      process.platform === 'win32' ? realDir.toLowerCase() : realDir
    );
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) return [];

    const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const out = [];
    for (const ent of entries) {
      if (ent.isSymbolicLink() || !ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ALLOWED_PROTO_EXTS.has(ext)) continue;
      const full = path.join(dirAbs, ent.name);
      const relToProto = path.relative(protoRoot, full).replace(/\\/g, '/');
      out.push({
        name: ent.name,
        base: path.basename(ent.name, ext),
        ext,
        abs: full,
        relPath: `${specDirName}/${PROTOTYPES_SUBDIR}/${relToProto}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function discoverScreenVariants(repoRoot, screenId, prototypeSpec = '') {
  const specDirName = resolveSpecDirName(repoRoot);
  const protoRoot = getPrototypesDir(repoRoot);
  const proto = String(prototypeSpec || '').trim().replace(/\\/g, '/');
  const variants = [];
  const seenPaths = new Set();

  function addVariant(id, label, relPath, exists) {
    if (seenPaths.has(relPath)) return;
    seenPaths.add(relPath);
    variants.push({ id, label, path: relPath, exists });
  }

  if (!proto) {
    // Check conventional `<specDir>/prototypes/<screen-id-lower>/` folder if present
    const convDir = path.join(protoRoot, String(screenId || '').toLowerCase());
    for (const f of safeListProtoFilesInDir(protoRoot, convDir, specDirName)) {
      addVariant(f.base, formatVariantLabel(f.base), f.relPath, true);
    }
    return variants;
  }

  const prefix = `${specDirName}/${PROTOTYPES_SUBDIR}/`;
  const subRel = proto.startsWith(prefix) ? proto.slice(prefix.length) : proto;
  const isDirSpec =
    proto.endsWith('/') ||
    (() => {
      const abs = path.resolve(repoRoot, proto);
      try {
        return fs.existsSync(abs) && fs.statSync(abs).isDirectory();
      } catch {
        return false;
      }
    })();

  if (isDirSpec) {
    const cleanSubDir = subRel.replace(/\/+$/, '');
    const dirAbs = path.resolve(protoRoot, cleanSubDir);
    const files = safeListProtoFilesInDir(protoRoot, dirAbs, specDirName);
    if (files.length > 0) {
      for (const f of files) {
        addVariant(f.base, formatVariantLabel(f.base), f.relPath, true);
      }
    } else {
      addVariant(
        'a',
        'Variant A',
        `${specDirName}/${PROTOTYPES_SUBDIR}/${cleanSubDir}/a.html`,
        false
      );
    }
    return variants;
  }

  // `prototype` is a file path (e.g. `.spec/prototypes/foo.html`, `.spec/prototypes/foo/a.html`, `.spec/prototypes/canvas-v1.html`)
  const primaryAbs = path.resolve(repoRoot, proto);
  const primaryExists =
    fs.existsSync(primaryAbs) &&
    (() => {
      try {
        const st = fs.lstatSync(primaryAbs);
        return !st.isSymbolicLink() && st.isFile();
      } catch {
        return false;
      }
    })();

  const ext = path.extname(subRel);
  const baseName = path.basename(subRel, ext);
  const parentSubDir = path.posix.dirname(subRel);
  const { stem, tag } = extractVariantStemAndTag(baseName);

  if (parentSubDir && parentSubDir !== '.') {
    // Inside a dedicated subfolder like `.spec/prototypes/triage/a.html` -> discover all sibling files in that subfolder
    const subDirAbs = path.resolve(protoRoot, parentSubDir);
    const subFiles = safeListProtoFilesInDir(protoRoot, subDirAbs, specDirName);
    if (!primaryExists) {
      addVariant(baseName, formatVariantLabel(tag || baseName), proto, false);
    }
    for (const f of subFiles) {
      const parsed = extractVariantStemAndTag(f.base);
      addVariant(f.base, formatVariantLabel(parsed.tag || f.base), f.relPath, true);
    }
    return variants;
  }

  // Top-level file inside `.spec/prototypes/`: check primary file + stem siblings (`foo.a.html`, `foo-v2.html`) + `.spec/prototypes/<stem>/` subfolder
  const topFiles = safeListProtoFilesInDir(protoRoot, protoRoot, specDirName);
  const matchingSiblings = topFiles.filter((f) => {
    if (f.relPath === proto) return true;
    const p = extractVariantStemAndTag(f.base);
    return p.stem.toLowerCase() === stem.toLowerCase() && (Boolean(p.tag) || f.base.toLowerCase() === stem.toLowerCase());
  });

  if (matchingSiblings.length > 0) {
    for (const f of matchingSiblings) {
      const p = extractVariantStemAndTag(f.base);
      const vId = p.tag ? p.tag.toLowerCase() : f.base;
      const vLabel = p.tag ? formatVariantLabel(p.tag) : matchingSiblings.length > 1 ? 'Base' : f.base;
      addVariant(vId, vLabel, f.relPath, true);
    }
  } else {
    addVariant(tag ? tag.toLowerCase() : baseName, formatVariantLabel(tag || baseName), proto, primaryExists);
  }

  // Also check if `.spec/prototypes/<stem>/` folder holds variants (e.g. `.spec/prototypes/foo/a.html`, `b.html`)
  const stemFolderAbs = path.join(protoRoot, stem);
  for (const f of safeListProtoFilesInDir(protoRoot, stemFolderAbs, specDirName)) {
    addVariant(f.base, formatVariantLabel(f.base), f.relPath, true);
  }

  return variants;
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
      const screenRows = hasTable(db, 'screens')
        ? db.prepare('SELECT * FROM screens ORDER BY created_at ASC, id ASC').all()
        : [];
      const screenFeatRows = hasTable(db, 'screen_features')
        ? db
            .prepare('SELECT screen_id, feat_id FROM screen_features ORDER BY feat_id ASC')
            .all()
        : [];
      const featRows = db.prepare('SELECT * FROM features ORDER BY created_at ASC, id ASC').all();
      const depRows = db
        .prepare('SELECT feat_id, dep_id FROM feature_deps ORDER BY dep_id ASC')
        .all();
      const qRows = db.prepare('SELECT * FROM questions ORDER BY created_at ASC, id ASC').all();
      const fRows = db.prepare('SELECT * FROM flows ORDER BY created_at ASC, id ASC').all();
      const cRows = hasTable(db, 'review_comments')
        ? db.prepare('SELECT * FROM review_comments ORDER BY created_at ASC, id ASC').all()
        : [];

      const depsByFeat = new Map();
      for (const d of depRows) {
        if (!depsByFeat.has(d.feat_id)) depsByFeat.set(d.feat_id, []);
        depsByFeat.get(d.feat_id).push(d.dep_id);
      }

      const featsByScreen = new Map();
      for (const sf of screenFeatRows) {
        if (!featsByScreen.has(sf.screen_id)) featsByScreen.set(sf.screen_id, new Set());
        featsByScreen.get(sf.screen_id).add(sf.feat_id);
      }
      for (const f of featRows) {
        if (screenRows.some((s) => s.id === f.parent_id)) {
          if (!featsByScreen.has(f.parent_id)) featsByScreen.set(f.parent_id, new Set());
          featsByScreen.get(f.parent_id).add(f.id);
        }
      }

      const screenById = new Map(screenRows.map((s) => [s.id, s]));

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
        modules: modRows.map((m) => {
          const mirroredScreen = m.kind === 'screen' ? screenById.get(m.id) : null;
          return {
            id: m.id,
            title: m.title,
            kind: m.kind,
            responsibility: m.responsibility,
            layout: m.layout,
            prototype: m.prototype,
            ...(mirroredScreen?.figma_url ? { figma_url: mirroredScreen.figma_url } : {}),
            created_at: m.created_at,
            updated_at: m.updated_at,
          };
        }),
        screens: screenRows.map((s) => ({
          id: s.id,
          title: s.title,
          responsibility: s.responsibility,
          layout: s.layout,
          prototype: s.prototype,
          figma_url: s.figma_url || '',
          features: Array.from(featsByScreen.get(s.id) || []).sort(),
          created_at: s.created_at,
          updated_at: s.updated_at,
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
        review_comments: cRows.map((c) => ({
          id: c.id,
          target_id: c.target_id || '',
          section_ref: c.section_ref || '',
          selection: c.selection || '',
          comment: c.comment,
          status: c.status,
          created_at: c.created_at,
          resolved_at: c.resolved_at,
        })),
      };
    },
    { readonly: true }
  );

  const snapPath = getSnapshotPath(repoRoot);
  if (!snapshot) return snapPath;
  fs.mkdirSync(path.dirname(snapPath), { recursive: true });
  fs.writeFileSync(snapPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  try {
    const prdPath = getPrdMarkdownPath(repoRoot);
    const prdMarkdown = compilePrdMarkdown(computeStatus(repoRoot, { includeGit: false }));
    fs.writeFileSync(prdPath, prdMarkdown, 'utf8');
  } catch {
    // Non-fatal if PRD reverse compilation is skipped on incomplete partial state
  }
  return snapPath;
}

function setCharterInTx(db, input = {}) {
  const existing = db.prepare('SELECT * FROM charter WHERE id = 1').get();
  const rawNote = input.form_note !== undefined ? input.form_note : input.note;
  const parsedForm = parseCharterFormAndNote(input.form, rawNote);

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

  assertCleanPrdText('Charter --goal', goal, { maxChars: 240 });
  assertCleanPrdText('Charter --note', form_note, { maxChars: 360 });
  for (const ng of non_goals) {
    assertCleanPrdText('Charter --non-goals', ng, { maxChars: 200 });
  }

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
}

export function setCharter(repoRoot, input = {}) {
  const res = withDb(repoRoot, (db) => withTx(db, () => setCharterInTx(db, input)));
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

function syncScreenFeatureLinksInTx(db, screenId, featureIds = []) {
  const cleanFeats = Array.from(
    new Set((featureIds || []).map((f) => String(f).trim()).filter(Boolean))
  ).sort();
  for (const fid of cleanFeats) {
    const exists = db.prepare('SELECT id FROM features WHERE id = ?').get(fid);
    if (!exists) {
      throw new Error(`界面 ${screenId} 关联的功能节点 "${fid}" 不存在，请先创建该功能节点`);
    }
  }

  // Preserve implicit links where features.parent_id === screenId while replacing explicit links
  const childFeats = new Set(
    db
      .prepare('SELECT id FROM features WHERE parent_id = ?')
      .all(screenId)
      .map((r) => r.id)
  );
  db.prepare('DELETE FROM screen_features WHERE screen_id = ?').run(screenId);
  const ins = db.prepare('INSERT OR IGNORE INTO screen_features (screen_id, feat_id) VALUES (?, ?)');
  for (const fid of childFeats) ins.run(screenId, fid);
  for (const fid of cleanFeats) ins.run(screenId, fid);

  return Array.from(new Set([...childFeats, ...cleanFeats])).sort();
}

function upsertModuleInTx(repoRoot, db, input = {}, { deferFeatureLinks = false } = {}) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('模块/界面 id 不能为空');
  if (id === '*') throw new Error('模块/界面 id 不能为 "*"');

  const featCollision = db.prepare('SELECT id FROM features WHERE id = ?').get(id);
  if (featCollision) {
    throw new Error(`ID 冲突："${id}" 已被用作二级功能节点（Feature），请更换一级模块 ID`);
  }

  const existing = db.prepare('SELECT * FROM modules WHERE id = ?').get(id);
  const existingScreen = hasTable(db, 'screens')
    ? db.prepare('SELECT * FROM screens WHERE id = ?').get(id)
    : null;

  if (existingScreen && !existing && input.kind === 'module') {
    throw new Error(`ID 冲突："${id}" 已被用作独立界面节点（Screen），请更换能力模块 ID`);
  }

  const title = input.title !== undefined ? String(input.title).trim() : existing?.title;
  if (!title) throw new Error(`新建一级模块/界面 ${id} 必须提供 --title`);

  const rawFigmaInput = input.figma_url !== undefined ? input.figma_url : input.figma;
  const hasExplicitScreenAttrs = Boolean(
    (input.layout !== undefined && String(input.layout).trim()) ||
      (input.prototype !== undefined && String(input.prototype).trim()) ||
      (rawFigmaInput !== undefined && String(rawFigmaInput).trim()) ||
      (Array.isArray(input.features) && input.features.length > 0)
  );

  const inferredKind =
    input.kind !== undefined
      ? String(input.kind).trim().toLowerCase()
      : hasExplicitScreenAttrs
        ? 'screen'
        : existing?.kind || (existingScreen ? 'screen' : 'module');

  if (!VALID_MODULE_KINDS.has(inferredKind)) {
    throw new Error(`无效的 --kind "${inferredKind}"，可选值：module | screen`);
  }

  if (inferredKind === 'module' && hasExplicitScreenAttrs) {
    throw new Error(
      `纯后台模块 ${id} (--kind module) 不支持 --layout 或 --prototype（及 --figma / --features）；若为界面节点请使用 spec screen set 或 --kind screen`
    );
  }

  const rawResp =
    input.responsibility !== undefined ? input.responsibility : input.resp;
  const responsibility =
    rawResp !== undefined ? String(rawResp).trim() : existing?.responsibility ?? '';

  const rawLayout =
    input.layout !== undefined ? String(input.layout).trim() : existing?.layout ?? '';
  const rawProtoInput = input.prototype !== undefined ? input.prototype : input.proto;
  const rawProto =
    rawProtoInput !== undefined
      ? normalizeScreenPrototypeSpec(repoRoot, rawProtoInput)
      : existing?.prototype ?? '';
  const figma_url =
    rawFigmaInput !== undefined
      ? normalizeFigmaUrl(rawFigmaInput)
      : existingScreen?.figma_url ?? '';

  const layout = inferredKind === 'screen' ? rawLayout : '';
  const prototype = inferredKind === 'screen' ? rawProto : '';

  assertCleanPrdText(`模块 ${id} --title`, title, { maxChars: 160 });
  assertCleanPrdText(`模块 ${id} --resp`, responsibility, { maxChars: 2400 });
  if (layout) assertCleanPrdText(`界面 ${id} --layout`, layout, { maxChars: 600 });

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

  let linkedFeatures = [];
  if (inferredKind === 'screen' && hasTable(db, 'screens')) {
    if (existingScreen) {
      db.prepare(
        `UPDATE screens
         SET title = ?, responsibility = ?, layout = ?, prototype = ?, figma_url = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, responsibility, layout, prototype, figma_url, ts, id);
    } else {
      db.prepare(
        `INSERT INTO screens (id, title, responsibility, layout, prototype, figma_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, title, responsibility, layout, prototype, figma_url, ts, ts);
    }

    if (!deferFeatureLinks && input.features !== undefined) {
      linkedFeatures = syncScreenFeatureLinksInTx(db, id, input.features);
    } else if (!deferFeatureLinks) {
      linkedFeatures = db
        .prepare('SELECT feat_id FROM screen_features WHERE screen_id = ? ORDER BY feat_id')
        .all(id)
        .map((r) => r.feat_id);
    }
  } else if (inferredKind === 'module' && existingScreen) {
    db.prepare('DELETE FROM screens WHERE id = ?').run(id);
  }

  return {
    id,
    title,
    kind: inferredKind,
    responsibility,
    layout,
    prototype,
    ...(inferredKind === 'screen' ? { figma_url, features: linkedFeatures } : {}),
    created: !existing,
  };
}

export function upsertModule(repoRoot, input = {}) {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => upsertModuleInTx(repoRoot, db, input))
  );
  writeSnapshot(repoRoot);
  return res;
}

function upsertScreenInTx(repoRoot, db, input = {}, { deferFeatureLinks = false } = {}) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('界面 id 不能为空');
  if (id === '*') throw new Error('界面 id 不能为 "*"');

  const featCollision = db.prepare('SELECT id FROM features WHERE id = ?').get(id);
  if (featCollision) {
    throw new Error(`ID 冲突："${id}" 已被用作二级功能节点（Feature），请更换界面 ID`);
  }

  const existingMod = db.prepare('SELECT * FROM modules WHERE id = ?').get(id);
  if (existingMod && existingMod.kind === 'module') {
    throw new Error(`ID 冲突："${id}" 已被用作一级能力模块（Module），请更换界面 ID`);
  }

  const existing = db.prepare('SELECT * FROM screens WHERE id = ?').get(id);
  const title =
    input.title !== undefined
      ? String(input.title).trim()
      : existing?.title || existingMod?.title;
  if (!title) throw new Error(`新建界面 ${id} 必须提供 --title`);

  const rawResp =
    input.responsibility !== undefined ? input.responsibility : input.resp;
  const responsibility =
    rawResp !== undefined
      ? String(rawResp).trim()
      : existing?.responsibility ?? existingMod?.responsibility ?? '';

  const layout =
    input.layout !== undefined
      ? String(input.layout).trim()
      : existing?.layout ?? existingMod?.layout ?? '';

  const rawProtoInput = input.prototype !== undefined ? input.prototype : input.proto;
  const prototype =
    rawProtoInput !== undefined
      ? normalizeScreenPrototypeSpec(repoRoot, rawProtoInput)
      : existing?.prototype ?? existingMod?.prototype ?? '';

  const rawFigmaInput = input.figma_url !== undefined ? input.figma_url : input.figma;
  const figma_url =
    rawFigmaInput !== undefined
      ? normalizeFigmaUrl(rawFigmaInput)
      : existing?.figma_url ?? '';

  assertCleanPrdText(`界面 ${id} --title`, title, { maxChars: 160 });
  assertCleanPrdText(`界面 ${id} --resp`, responsibility, { maxChars: 360 });
  assertCleanPrdText(`界面 ${id} --layout`, layout, { maxChars: 360 });

  const ts = nowIso();
  if (existing) {
    db.prepare(
      `UPDATE screens
       SET title = ?, responsibility = ?, layout = ?, prototype = ?, figma_url = ?, updated_at = ?
       WHERE id = ?`
    ).run(title, responsibility, layout, prototype, figma_url, ts, id);
  } else {
    db.prepare(
      `INSERT INTO screens (id, title, responsibility, layout, prototype, figma_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, title, responsibility, layout, prototype, figma_url, ts, ts);
  }

  // Keep mirrored legacy screen module in sync if one already exists in `modules`
  if (existingMod && existingMod.kind === 'screen') {
    db.prepare(
      `UPDATE modules
       SET title = ?, responsibility = ?, layout = ?, prototype = ?, updated_at = ?
       WHERE id = ?`
    ).run(title, responsibility, layout, prototype, ts, id);
  }

  let linkedFeatures = [];
  if (!deferFeatureLinks && input.features !== undefined) {
    linkedFeatures = syncScreenFeatureLinksInTx(db, id, input.features);
  } else if (!deferFeatureLinks) {
    linkedFeatures = db
      .prepare('SELECT feat_id FROM screen_features WHERE screen_id = ? ORDER BY feat_id')
      .all(id)
      .map((r) => r.feat_id);
  }

  return {
    id,
    title,
    responsibility,
    layout,
    prototype,
    figma_url,
    features: linkedFeatures,
    created: !existing,
  };
}

export function upsertScreen(repoRoot, input = {}) {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => upsertScreenInTx(repoRoot, db, input))
  );
  writeSnapshot(repoRoot);
  return res;
}

export function removeScreen(repoRoot, id, { force = false } = {}) {
  const cleanId = String(id || '').trim();
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existingScreen = db.prepare('SELECT id FROM screens WHERE id = ?').get(cleanId);
      const existingMod = db
        .prepare("SELECT id, kind FROM modules WHERE id = ? AND kind = 'screen'")
        .get(cleanId);
      if (!existingScreen && !existingMod) {
        throw new Error(`界面 ${cleanId} 不存在`);
      }

      let removedFeatures = [];
      if (existingMod) {
        const children = db
          .prepare('SELECT id FROM features WHERE parent_id = ? ORDER BY id ASC')
          .all(cleanId)
          .map((r) => r.id);

        if (children.length > 0 && !force) {
          throw new Error(
            `无法删除界面 ${cleanId}：其下仍直接挂载了 ${children.length} 个子功能 [${children.join(', ')}]，请先移除或加 --force 级联删除`
          );
        }

        if (children.length > 0) {
          const childSet = new Set(children);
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
              `无法级联删除界面 ${cleanId}：外部模块功能 [${extDependents.join(', ')}] 仍依赖其下属功能`
            );
          }

          db.prepare(`DELETE FROM feature_deps WHERE feat_id IN (${placeholders})`).run(
            ...children
          );
          db.prepare('DELETE FROM features WHERE parent_id = ?').run(cleanId);
          removedFeatures = children;
        }
        db.prepare('DELETE FROM modules WHERE id = ?').run(cleanId);
      }

      db.prepare('DELETE FROM screens WHERE id = ?').run(cleanId);

      const removeIds = new Set([cleanId, ...removedFeatures]);
      const qs = db.prepare('SELECT id, blocks_json FROM questions').all();
      const updQ = db.prepare('UPDATE questions SET blocks_json = ? WHERE id = ?');
      for (const q of qs) {
        const blocks = JSON.parse(q.blocks_json || '[]');
        const filtered = blocks.filter((b) => !removeIds.has(b));
        if (filtered.length !== blocks.length) updQ.run(JSON.stringify(filtered), q.id);
      }

      if (removedFeatures.length > 0) {
        const childSet = new Set(removedFeatures);
        const fls = db.prepare('SELECT id, features_json FROM flows').all();
        const updF = db.prepare('UPDATE flows SET features_json = ? WHERE id = ?');
        for (const fl of fls) {
          const fids = JSON.parse(fl.features_json || '[]');
          const filtered = fids.filter((fid) => !childSet.has(fid));
          if (filtered.length !== fids.length) updF.run(JSON.stringify(filtered), fl.id);
        }
      }

      return { removed: cleanId, removed_features: removedFeatures };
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
      if (hasTable(db, 'screens')) {
        db.prepare('DELETE FROM screens WHERE id = ?').run(cleanId);
      }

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

function resolveFeatureDocText(input = {}, fallback = '') {
  if (input.rule !== undefined && input.doc !== undefined) {
    const cleanRule = String(input.rule ?? '').trim();
    return cleanRule !== '' ? cleanRule : String(input.doc ?? '').trim();
  }
  if (input.rule !== undefined) {
    return String(input.rule ?? '').trim();
  }
  if (input.doc !== undefined) {
    return String(input.doc ?? '').trim();
  }
  return fallback;
}

function upsertFeatureInTx(db, input = {}) {
  if (input.files !== undefined) {
    throw new Error(
      'spec 1.0 已彻底移除手填 --files 源码路径绑定（源码物理路径与核心 Schema 交由代码层固化），请移除 --files 参数'
    );
  }

  const id = String(input.id || '').trim();
  if (!id) throw new Error('功能节点 id 不能为空');
  if (id === '*') throw new Error('功能节点 id 不能为 "*"');

  const modCollision = db.prepare('SELECT id FROM modules WHERE id = ?').get(id);
  const screenCollision = hasTable(db, 'screens')
    ? db.prepare('SELECT id FROM screens WHERE id = ?').get(id)
    : null;
  if (modCollision || screenCollision) {
    throw new Error(`ID 冲突："${id}" 已被用作一级模块或界面（Module/Screen），请更换功能节点 ID`);
  }

  const existing = db.prepare('SELECT * FROM features WHERE id = ?').get(id);
  const existingDeps = existing
    ? db
        .prepare('SELECT dep_id FROM feature_deps WHERE feat_id = ? ORDER BY dep_id')
        .all(id)
        .map((r) => r.dep_id)
    : [];

  const rawParent = input.parent_id !== undefined ? input.parent_id : input.parent;
  const parent_id = rawParent !== undefined ? String(rawParent).trim() : existing?.parent_id;
  if (!parent_id) {
    throw new Error(`功能节点 ${id} 必须通过 --parent <模块ID> 指定归属的一级模块`);
  }

  let parentMod = db.prepare('SELECT id, title FROM modules WHERE id = ?').get(parent_id);
  if (!parentMod && hasTable(db, 'screens')) {
    const parentScreen = db.prepare('SELECT * FROM screens WHERE id = ?').get(parent_id);
    if (parentScreen) {
      db.prepare(
        `INSERT OR IGNORE INTO modules (id, title, kind, responsibility, layout, prototype, created_at, updated_at)
         VALUES (?, ?, 'screen', ?, ?, ?, ?, ?)`
      ).run(
        parentScreen.id,
        parentScreen.title,
        parentScreen.responsibility || '',
        parentScreen.layout || '',
        parentScreen.prototype || '',
        parentScreen.created_at,
        parentScreen.updated_at
      );
      parentMod = { id: parentScreen.id, title: parentScreen.title };
    }
  }
  if (!parentMod) {
    throw new Error(
      `归属的一级模块/界面 "${parent_id}" 不存在，请先运行 spec mod set ${parent_id} --title "..." 创建一级节点`
    );
  }

  const title = input.title !== undefined ? String(input.title).trim() : existing?.title;
  if (!title) throw new Error(`新建功能节点 ${id} 必须提供 --title`);

  const rule = resolveFeatureDocText(input, existing?.rule ?? '');
  const ruleFieldLabel =
    input.doc !== undefined && (input.rule === undefined || String(input.rule ?? '').trim() === '')
      ? `功能 ${id} --doc`
      : `功能 ${id} --rule`;

  assertCleanPrdText(`功能 ${id} --title`, title, {
    maxChars: 180,
    maxCharsHint: '请浓缩为简短明确的功能标题',
  });
  assertCleanPrdText(ruleFieldLabel, rule, {
    maxChars: 8000,
    maxCharsHint:
      '请组织为清晰的结构化 Markdown 规格说明（首行一句话摘要 + 业务场景与交互流程 + 核心设计机制 + 确定性验收规则与异常边界），勿堆砌底层表结构或源码路径清单',
  });

  const plan =
    input.plan !== undefined
      ? String(input.plan).trim().toLowerCase()
      : existing?.plan || 'active';
  if (!VALID_PLANS.has(plan)) {
    throw new Error(`无效的 --plan "${plan}"，可选值：active | later | cut`);
  }

  const rawVerify = input.verify_cmd !== undefined ? input.verify_cmd : input.verify;
  const verify_cmd =
    rawVerify !== undefined ? String(rawVerify).trim() : existing?.verify_cmd ?? '';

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

  if (hasTable(db, 'screens')) {
    const parentIsScreen = db.prepare('SELECT id FROM screens WHERE id = ?').get(parent_id);
    if (existing && existing.parent_id !== parent_id) {
      db.prepare('DELETE FROM screen_features WHERE screen_id = ? AND feat_id = ?').run(
        existing.parent_id,
        id
      );
    }
    if (parentIsScreen) {
      db.prepare('INSERT OR IGNORE INTO screen_features (screen_id, feat_id) VALUES (?, ?)').run(
        parent_id,
        id
      );
    }
  }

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
}

export function upsertFeature(repoRoot, input = {}) {
  const res = withDb(repoRoot, (db) => withTx(db, () => upsertFeatureInTx(db, input)));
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

function upsertFlowInTx(db, input = {}) {
  const id = String(input.id || '').trim();
  if (!id) throw new Error('状态流转 id 不能为空');

  const existing = db.prepare('SELECT * FROM flows WHERE id = ?').get(id);
  const rawScene = input.scene !== undefined ? input.scene : input.entity;
  const scene =
    rawScene !== undefined && String(rawScene).trim()
      ? String(rawScene).trim()
      : existing?.scene || '主流程';

  const rawFrom = input.from_state !== undefined ? input.from_state : input.from;
  const rawTo = input.to_state !== undefined ? input.to_state : input.to;
  const from_state = rawFrom !== undefined ? String(rawFrom).trim() : existing?.from_state;
  const to_state = rawTo !== undefined ? String(rawTo).trim() : existing?.to_state;
  if (!from_state || !to_state) {
    throw new Error(`状态流转 ${id} 必须提供 --from 与 --to`);
  }

  const rawWhen = input.trigger_event !== undefined ? input.trigger_event : input.when;
  const trigger_event =
    rawWhen !== undefined ? String(rawWhen).trim() : existing?.trigger_event ?? '';

  assertCleanPrdText(`状态流转 ${id} --scene`, scene, { maxChars: 120 });
  assertCleanPrdText(`状态流转 ${id} --from`, from_state, { maxChars: 120 });
  assertCleanPrdText(`状态流转 ${id} --to`, to_state, { maxChars: 120 });
  assertCleanPrdText(`状态流转 ${id} --when`, trigger_event, { maxChars: 240 });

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

  const rawTerm =
    input.is_terminal !== undefined ? input.is_terminal : input.terminal;
  const is_terminal =
    rawTerm !== undefined ? (rawTerm ? 1 : 0) : existing ? existing.is_terminal : 0;

  const ts = nowIso();
  if (existing) {
    db.prepare(
      `UPDATE flows
       SET scene = ?, from_state = ?, to_state = ?, trigger_event = ?, features_json = ?, is_terminal = ?, updated_at = ?
       WHERE id = ?`
    ).run(scene, from_state, to_state, trigger_event, JSON.stringify(features), is_terminal, ts, id);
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
}

export function upsertFlow(repoRoot, input = {}) {
  const res = withDb(repoRoot, (db) => withTx(db, () => upsertFlowInTx(db, input)));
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

function addQuestionInTx(db, { id, ask, blocks = [] }) {
  const qid = String(id || '').trim();
  const text = String(ask || '').trim();
  if (!qid) throw new Error('问题 id 不能为空');
  if (!text) throw new Error('问题内容 --ask 不能为空');

  assertCleanPrdText(`问题 ${qid} --ask`, text, { maxChars: 500 });

  const cleanBlocks = Array.from(
    new Set((blocks || []).map((b) => String(b).trim()).filter(Boolean))
  ).sort();
  for (const b of cleanBlocks) {
    if (b === '*') continue;
    const modHit = db.prepare('SELECT id FROM modules WHERE id = ?').get(b);
    const screenHit = hasTable(db, 'screens')
      ? db.prepare('SELECT id FROM screens WHERE id = ?').get(b)
      : null;
    const featHit = db.prepare('SELECT id FROM features WHERE id = ?').get(b);
    if (!modHit && !screenHit && !featHit) {
      throw new Error(`阻塞目标模块、界面或功能 "${b}" 不存在`);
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
}

export function addQuestion(repoRoot, input) {
  const res = withDb(repoRoot, (db) => withTx(db, () => addQuestionInTx(db, input)));
  writeSnapshot(repoRoot);
  return res;
}

function resolveQuestionInTx(db, id, answer = '') {
  const cleanId = String(id || '').trim();
  const existing = db.prepare('SELECT id FROM questions WHERE id = ?').get(cleanId);
  if (!existing) throw new Error(`问题 ${cleanId} 不存在`);
  const ts = nowIso();
  const cleanAns = String(answer || '').trim();
  assertCleanPrdText(`问题 ${cleanId} --answer`, cleanAns, { maxChars: 500 });
  db.prepare('UPDATE questions SET status = ?, answer = ?, resolved_at = ? WHERE id = ?').run(
    'resolved',
    cleanAns,
    ts,
    cleanId
  );
  return { id: cleanId, status: 'resolved', answer: cleanAns, resolved_at: ts };
}

export function resolveQuestion(repoRoot, id, answer = '') {
  const res = withDb(repoRoot, (db) => withTx(db, () => resolveQuestionInTx(db, id, answer)));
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

function topoSortFeatureInputs(rawFeatures = []) {
  const list = rawFeatures.filter((f) => f && typeof f === 'object');
  const byId = new Map();
  for (const f of list) {
    const id = String(f.id || '').trim();
    if (id) byId.set(id, f);
  }

  const visited = new Set();
  const visiting = new Set();
  const ordered = [];

  function visit(id, trail) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      const idx = trail.indexOf(id);
      throw new Error(`功能依赖存在循环：${[...trail.slice(idx), id].join(' -> ')}`);
    }
    visiting.add(id);
    const item = byId.get(id);
    if (item && Array.isArray(item.deps)) {
      for (const dep of item.deps) {
        const depId = String(dep || '').trim();
        if (byId.has(depId)) {
          visit(depId, [...trail, depId]);
        }
      }
    }
    visiting.delete(id);
    visited.add(id);
    if (item) ordered.push(item);
  }

  for (const f of list) {
    const id = String(f.id || '').trim();
    if (id) visit(id, [id]);
    else ordered.push(f);
  }

  return ordered;
}

export function applySpecBatch(repoRoot, batch = {}) {
  if (!batch || typeof batch !== 'object' || Array.isArray(batch)) {
    throw new Error('spec apply 输入必须为 JSON 对象（包含 charter/modules/screens/features/flows/questions 等字段）');
  }

  const appliedCounts = {
    charter: false,
    modules: 0,
    screens: 0,
    features: 0,
    flows: 0,
    questions: 0,
    resolved_questions: 0,
  };

  withDb(repoRoot, (db) =>
    withTx(db, () => {
      if (batch.charter && typeof batch.charter === 'object') {
        setCharterInTx(db, batch.charter);
        appliedCounts.charter = true;
      }

      const deferredScreenLinks = [];

      if (Array.isArray(batch.modules)) {
        for (const m of batch.modules) {
          const res = upsertModuleInTx(repoRoot, db, m, { deferFeatureLinks: true });
          appliedCounts.modules++;
          if (res.kind === 'screen' && Array.isArray(m.features)) {
            deferredScreenLinks.push({ screenId: res.id, features: m.features });
          }
        }
      }

      if (Array.isArray(batch.screens)) {
        for (const s of batch.screens) {
          const res = upsertScreenInTx(repoRoot, db, s, { deferFeatureLinks: true });
          appliedCounts.screens++;
          if (Array.isArray(s.features)) {
            deferredScreenLinks.push({ screenId: res.id, features: s.features });
          }
        }
      }

      if (Array.isArray(batch.features)) {
        const sortedFeats = topoSortFeatureInputs(batch.features);
        for (const f of sortedFeats) {
          upsertFeatureInTx(db, f);
          appliedCounts.features++;
        }
      }

      for (const link of deferredScreenLinks) {
        syncScreenFeatureLinksInTx(db, link.screenId, link.features);
      }

      if (Array.isArray(batch.flows)) {
        for (const fl of batch.flows) {
          upsertFlowInTx(db, fl);
          appliedCounts.flows++;
        }
      }

      if (Array.isArray(batch.questions)) {
        for (const q of batch.questions) {
          addQuestionInTx(db, q);
          appliedCounts.questions++;
          const inlineAns =
            q.resolve && typeof q.resolve === 'object' && q.resolve.answer !== undefined
              ? q.resolve.answer
              : q.status === 'resolved' || (q.answer !== undefined && String(q.answer).trim() !== '')
                ? q.answer
                : undefined;
          if (inlineAns !== undefined) {
            resolveQuestionInTx(db, q.id, inlineAns);
            appliedCounts.resolved_questions++;
          }
        }
      }

      if (batch.resolve_questions) {
        if (Array.isArray(batch.resolve_questions)) {
          for (const rq of batch.resolve_questions) {
            resolveQuestionInTx(db, rq.id, rq.answer ?? '');
            appliedCounts.resolved_questions++;
          }
        } else if (typeof batch.resolve_questions === 'object') {
          for (const [qid, ans] of Object.entries(batch.resolve_questions)) {
            resolveQuestionInTx(db, qid, ans ?? '');
            appliedCounts.resolved_questions++;
          }
        }
      }
    })
  );

  writeSnapshot(repoRoot);
  const st = computeStatus(repoRoot);
  return {
    applied: true,
    applied_counts: appliedCounts,
    can_code: st.can_code,
    code_block_reason: st.code_block_reason,
    can_commit: st.can_commit,
    summary: st.summary,
    charter_warnings: st.charter_warnings,
    broken_warnings: st.broken_warnings,
    flow_warnings: st.flow_warnings,
  };
}

function computeTarjanSccs(states, dirAdj) {
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const sccs = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of dirAdj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      comp.reverse();
      sccs.push(comp);
    }
  }

  for (const st of states) {
    if (!indices.has(st)) {
      strongConnect(st);
    }
  }

  return sccs;
}

export function evaluateFlowWarnings(flows = [], featureById = new Map(), context = {}) {
  const warnings = [];
  const {
    isLegacy = false,
    charter = null,
    screenCount = 0,
    activeFeatureCount = 0,
  } = context && typeof context === 'object' ? context : {};

  if (flows.length === 0) {
    const form = String(charter?.form || '').trim().toLowerCase();
    const formNote = String(charter?.form_note || '');
    if (
      !isLegacy &&
      (form === 'web' || form === 'desktop') &&
      screenCount > 0 &&
      activeFeatureCount >= 2 &&
      !/stateless|无状态|纯静态/i.test(formNote)
    ) {
      warnings.push({
        kind: 'missing_stateful_flows',
        scene: '全局',
        message: `当前 ${form.toUpperCase()} 应用包含 ${screenCount} 个界面与 ${activeFeatureCount} 项本波必做功能，但未定义任何业务状态流转（spec flow set）；若确属无状态纯静态工具，请在总纲 --note 中注明 stateless / 无状态`,
      });
    }
    return warnings;
  }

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

  // Meta-constraint ①: Check dead-end non-terminal states, isolated islands, and sink trap cycles per scene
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
    const dirAdj = new Map();
    const undirAdj = new Map();

    function ensureState(st) {
      if (!nonSelfIn.has(st)) {
        states.push(st);
        nonSelfIn.set(st, 0);
        nonSelfOut.set(st, 0);
        selfLoops.set(st, 0);
        dirAdj.set(st, new Set());
        undirAdj.set(st, new Set());
      }
    }

    for (const fl of sceneFlows) {
      ensureState(fl.from_state);
      ensureState(fl.to_state);
      dirAdj.get(fl.from_state).add(fl.to_state);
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

    const terminalOrSinkStates = new Set();
    for (const st of states) {
      const inC = nonSelfIn.get(st) || 0;
      const outC = nonSelfOut.get(st) || 0;
      const loopC = selfLoops.get(st) || 0;
      const isTerm = explicitTerminals.has(st) || isImplicitTerminalState(st);

      if (isTerm || outC === 0) {
        terminalOrSinkStates.add(st);
      }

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

    // Tarjan SCC condensation DAG `sink_trap_cycle` detection:
    // Any cycle SCC that cannot reach a terminal-capable SCC AND has >= 1 incoming edge from a DIFFERENT SCC
    // (preserving 0 warnings on standalone resident toggle cycles like `unmuted <-> muted` or `light -> dark -> system -> light`!)
    const sccs = computeTarjanSccs(states, dirAdj);
    if (sccs.length > 1) {
      const sccIdByState = new Map();
      sccs.forEach((comp, idx) => {
        for (const st of comp) sccIdByState.set(st, idx);
      });

      const condIn = Array.from({ length: sccs.length }, () => new Set());
      const condRev = Array.from({ length: sccs.length }, () => new Set());
      for (const u of states) {
        const su = sccIdByState.get(u);
        for (const v of dirAdj.get(u) || []) {
          const sv = sccIdByState.get(v);
          if (su !== sv) {
            condIn[sv].add(su);
            condRev[sv].add(su);
          }
        }
      }

      const canReachTerminalScc = new Set();
      const revQueue = [];
      for (let k = 0; k < sccs.length; k++) {
        if (sccs[k].some((st) => terminalOrSinkStates.has(st))) {
          canReachTerminalScc.add(k);
          revQueue.push(k);
        }
      }

      while (revQueue.length > 0) {
        const cur = revQueue.shift();
        for (const prev of condRev[cur]) {
          if (!canReachTerminalScc.has(prev)) {
            canReachTerminalScc.add(prev);
            revQueue.push(prev);
          }
        }
      }

      for (let k = 0; k < sccs.length; k++) {
        const comp = sccs[k];
        const hasCycle = comp.length > 1 || (selfLoops.get(comp[0]) || 0) > 0;
        if (hasCycle && !canReachTerminalScc.has(k) && condIn[k].size > 0) {
          warnings.push({
            kind: 'sink_trap_cycle',
            scene,
            state: comp[0],
            states: comp,
            message: `场景「${scene}」存在有进无终态出口的死循环陷阱 [${comp.join(' <-> ')}]，上游状态一旦进入无法到达任何终态`,
          });
        }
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

export function correlateGitAndDecisions(
  gitRaw,
  questions,
  allModules = [],
  allFeatures = [],
  allScreens = []
) {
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

  for (const s of allScreens) {
    const modOrigin = assignedModOrigin.get(s.id) || null;
    s.added_commit_index = modOrigin ? modOrigin.commit_index : null;
    s.added_commit_sha = modOrigin ? modOrigin.commit_sha : null;
    s.in_current_wave =
      !gitRaw.enabled || modOrigin === null || isTouchedAfterBaseline(s.updated_at);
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

function loadNormalizedGraphFromDb(db) {
  if (hasTable(db, 'features')) {
    const charterRow = hasTable(db, 'charter')
      ? db.prepare('SELECT * FROM charter WHERE id = 1').get()
      : null;
    const modRows = db.prepare('SELECT * FROM modules ORDER BY created_at ASC, id ASC').all();
    const screenRows = hasTable(db, 'screens')
      ? db.prepare('SELECT * FROM screens ORDER BY created_at ASC, id ASC').all()
      : [];
    const screenFeatRows = hasTable(db, 'screen_features')
      ? db
          .prepare('SELECT screen_id, feat_id FROM screen_features ORDER BY feat_id ASC')
          .all()
      : [];
    const featRows = db.prepare('SELECT * FROM features ORDER BY created_at ASC, id ASC').all();
    const depRows = db
      .prepare('SELECT feat_id, dep_id FROM feature_deps ORDER BY dep_id ASC')
      .all();
    const qRows = db.prepare('SELECT * FROM questions ORDER BY created_at ASC, id ASC').all();
    const vRows = db.prepare('SELECT * FROM verifications').all();
    const fRows = db.prepare('SELECT * FROM flows ORDER BY created_at ASC, id ASC').all();
    const cRows = hasTable(db, 'review_comments')
      ? db.prepare('SELECT * FROM review_comments ORDER BY created_at ASC, id ASC').all()
      : [];

    return {
      isLegacy: false,
      charterRow,
      modRows,
      screenRows,
      screenFeatRows,
      featRows,
      depRows,
      qRows,
      vRows,
      fRows,
      cRows,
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
    screenRows: [],
    screenFeatRows: [],
    featRows,
    depRows: rawDeps,
    qRows,
    vRows,
    fRows,
    cRows: [],
  };
}

export function computeStatus(repoRoot, { focus = false, includeGit = true } = {}) {
  return withDb(
    repoRoot,
    (db) => {
      const {
        isLegacy,
        charterRow,
        modRows,
        screenRows,
        screenFeatRows,
        featRows,
        depRows,
        qRows,
        vRows,
        fRows,
        cRows = [],
      } = loadNormalizedGraphFromDb(db);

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

      const tokensCssExists = fs.existsSync(getTokensCssPath(repoRoot));

      // Merge orthogonal `screens` table + legacy `modules(kind='screen')`
      const rawScreenMap = new Map();
      for (const m of modRows) {
        if (m.kind === 'screen') {
          rawScreenMap.set(m.id, {
            id: m.id,
            title: m.title,
            responsibility: m.responsibility || '',
            layout: m.layout || '',
            prototype: m.prototype || '',
            figma_url: '',
            created_at: m.created_at,
            updated_at: m.updated_at,
          });
        }
      }
      for (const s of screenRows) {
        rawScreenMap.set(s.id, {
          id: s.id,
          title: s.title,
          responsibility: s.responsibility || '',
          layout: s.layout || '',
          prototype: s.prototype || '',
          figma_url: s.figma_url || '',
          created_at: s.created_at,
          updated_at: s.updated_at,
        });
      }

      // Build screen <-> feature bidirectional M:N maps (union of screen_features and parent_id === screen_id)
      const featIdsByScreen = new Map();
      const screenIdsByFeat = new Map();
      for (const sid of rawScreenMap.keys()) {
        featIdsByScreen.set(sid, new Set());
      }
      for (const f of featRows) {
        screenIdsByFeat.set(f.id, new Set());
        if (rawScreenMap.has(f.parent_id)) {
          featIdsByScreen.get(f.parent_id).add(f.id);
          screenIdsByFeat.get(f.id).add(f.parent_id);
        }
      }
      for (const sf of screenFeatRows) {
        if (featIdsByScreen.has(sf.screen_id) && screenIdsByFeat.has(sf.feat_id)) {
          featIdsByScreen.get(sf.screen_id).add(sf.feat_id);
          screenIdsByFeat.get(sf.feat_id).add(sf.screen_id);
        }
      }

      const screenMap = new Map();
      for (const s of rawScreenMap.values()) {
        const variants = discoverScreenVariants(repoRoot, s.id, s.prototype);
        const protoExists = s.prototype
          ? variants.some((v) => v.exists) ||
            (() => {
              const abs = path.resolve(repoRoot, s.prototype);
              try {
                return fs.existsSync(abs) && fs.statSync(abs).isFile();
              } catch {
                return false;
              }
            })()
          : variants.some((v) => v.exists);
        const scrBlockingQs = openQuestions
          .filter((q) => q.blocks.length === 0 || q.blocks.includes('*') || q.blocks.includes(s.id))
          .map((q) => q.id);

        screenMap.set(s.id, {
          id: s.id,
          title: s.title,
          responsibility: s.responsibility,
          layout: s.layout,
          prototype: s.prototype,
          prototype_exists: protoExists,
          figma_url: s.figma_url,
          variants,
          tokens_css_exists: tokensCssExists,
          created_at: s.created_at,
          updated_at: s.updated_at,
          feature_ids: [],
          active_count: 0,
          green_count: 0,
          later_count: 0,
          cut_count: 0,
          blocking_questions: scrBlockingQs,
          added_commit_index: null,
          added_commit_sha: null,
          in_current_wave: false,
        });
      }

      const modMap = new Map();
      for (const m of modRows) {
        const isScr = m.kind === 'screen';
        const scrObj = isScr ? screenMap.get(m.id) : null;
        const protoExists = scrObj
          ? scrObj.prototype_exists
          : m.prototype
            ? fs.existsSync(path.resolve(repoRoot, m.prototype))
            : false;
        const modBlockingQs = openQuestions
          .filter((q) => q.blocks.length === 0 || q.blocks.includes('*') || q.blocks.includes(m.id))
          .map((q) => q.id);
        modMap.set(m.id, {
          id: m.id,
          title: m.title,
          kind: isScr ? 'screen' : 'module',
          responsibility: m.responsibility || '',
          layout: m.layout || '',
          prototype: m.prototype || '',
          prototype_exists: protoExists,
          ...(isScr && scrObj
            ? {
                figma_url: scrObj.figma_url,
                variants: scrObj.variants,
                tokens_css_exists: scrObj.tokens_css_exists,
              }
            : {}),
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
        const linkedScreenIds = Array.from(screenIdsByFeat.get(row.id) || []).sort();

        const blockingQuestions = openQuestions
          .filter(
            (q) =>
              q.blocks.length === 0 ||
              q.blocks.includes('*') ||
              q.blocks.includes(row.id) ||
              q.blocks.includes(row.parent_id) ||
              linkedScreenIds.some((sid) => q.blocks.includes(sid))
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
          screen_ids: linkedScreenIds,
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
        if (m) {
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
      }

      // Populate screen M:N aggregates (including both explicit screen_features and parent_id === screen_id)
      for (const f of allFeatures) {
        for (const sid of f.screen_ids) {
          const scr = screenMap.get(sid);
          if (!scr) continue;
          scr.feature_ids.push(f.id);
          if (f.plan === 'active') {
            scr.active_count++;
            if (f.state === 'green') scr.green_count++;
          } else if (f.plan === 'later') {
            scr.later_count++;
          } else if (f.plan === 'cut') {
            scr.cut_count++;
          }
        }
      }

      // Sync M:N feature counts onto mirrored `modules(kind='screen')` entries as well
      for (const [sid, scr] of screenMap.entries()) {
        const m = modMap.get(sid);
        if (m && m.kind === 'screen') {
          m.feature_ids = [...scr.feature_ids];
          m.active_count = scr.active_count;
          m.green_count = scr.green_count;
          m.later_count = scr.later_count;
          m.cut_count = scr.cut_count;
        }
      }

      const allModules = Array.from(modMap.values());
      const allScreens = Array.from(screenMap.values());

      // Deterministic human-readable hierarchical outline numbering (`1` -> `1.1`, `S1`..`Sn`)
      allModules.forEach((m, idx) => {
        m.seq = String(idx + 1);
      });
      allScreens.forEach((s, idx) => {
        s.seq = `S${idx + 1}`;
      });

      const modSeqById = new Map(allModules.map((m) => [m.id, m.seq]));
      const childCounterByMod = new Map();
      for (const f of allFeatures) {
        const parentSeq = modSeqById.get(f.parent_id) || '0';
        const nextChildIdx = (childCounterByMod.get(f.parent_id) || 0) + 1;
        childCounterByMod.set(f.parent_id, nextChildIdx);
        f.parent_seq = parentSeq;
        f.seq = `${parentSeq}.${nextChildIdx}`;
      }
      const featSeqById = new Map(allFeatures.map((f) => [f.id, f.seq]));
      for (const f of allFeatures) {
        f.dep_seqs = f.deps.map((d) => featSeqById.get(d) || d);
        f.waiting_on_seqs = f.waiting_on.map((d) => featSeqById.get(d) || d);
      }

      const rtmTriplets = allScreens.map(
        (s) => `Screen ${s.id} (${s.title}) surfaces [${s.feature_ids.join(', ')}]`
      );

      const reviewComments = (cRows || []).map((c) => ({
        id: c.id,
        target_id: c.target_id || '',
        section_ref: c.section_ref || '',
        selection: c.selection || '',
        comment: c.comment,
        status: c.status,
        created_at: c.created_at,
        resolved_at: c.resolved_at,
      }));
      const openComments = reviewComments.filter((c) => c.status === 'open');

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
        screen_count: allScreens.length,
        open_comment_count: openComments.length,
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

      const flowWarnings = evaluateFlowWarnings(flows, featById, {
        isLegacy,
        charter,
        screenCount: counts.screen_count,
        activeFeatureCount: counts.active_total,
      });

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
        allFeatures,
        allScreens
      );

      const blockingFlowWarnings = flowWarnings.filter((w) => w.kind !== 'later_only_edge');
      const hasBlockingCharterWarnings = !isLegacy && charterWarnings.length > 0;
      const hasBrokenWarnings = brokenWarnings.length > 0;
      const hasBlockingFlowWarnings = !isLegacy && blockingFlowWarnings.length > 0;

      const canCode =
        counts.active_total > 0 &&
        openQuestions.length === 0 &&
        !hasBlockingCharterWarnings &&
        !hasBrokenWarnings &&
        !hasBlockingFlowWarnings;

      const codeBlockReason =
        openQuestions.length > 0
          ? `存在 ${openQuestions.length} 个未决问题 [${openQuestions.map((q) => q.id).join(', ')}]，请先在对话中拍板结清`
          : counts.active_total === 0
            ? '当前没有任何本波必做（plan=active）的功能节点，请先通过 spec mod set / spec feat set 录入功能树'
            : hasBlockingCharterWarnings
              ? charterWarnings[0]
              : hasBrokenWarnings
                ? `存在波次依赖倒挂告警：${brokenWarnings.join('；')}`
                : hasBlockingFlowWarnings
                  ? `存在业务状态闭环缺陷：${blockingFlowWarnings.map((w) => w.message).join('；')}`
                  : '';

      const canCommit =
        counts.active_total > 0 &&
        openQuestions.length === 0 &&
        counts.green === counts.active_total &&
        !hasBlockingCharterWarnings &&
        !hasBrokenWarnings &&
        !hasBlockingFlowWarnings;

      return {
        schema_version: isLegacy ? 3 : 4,
        is_legacy: isLegacy,
        repo_root: repoRoot,
        can_code: canCode,
        code_block_reason: codeBlockReason,
        can_commit: canCommit,
        tokens_css_exists: tokensCssExists,
        charter,
        charter_warnings: charterWarnings,
        flow_warnings: flowWarnings,
        broken_warnings: brokenWarnings,
        summary: counts,
        next_ready: nextReady,
        open_questions: openQuestions,
        questions: correlated.questions,
        open_comments: openComments,
        review_comments: reviewComments,
        modules: allModules,
        screens: allScreens,
        rtm_triplets: rtmTriplets,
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
    const foundScreen = status.screens.find((s) => s.id === cleanTarget);
    const foundMod = status.modules.find((m) => m.id === cleanTarget);
    if (foundScreen) {
      const linkedSet = new Set(foundScreen.feature_ids);
      targets = status.features.filter(
        (f) =>
          (linkedSet.has(f.id) || f.parent_id === cleanTarget) &&
          f.plan === 'active' &&
          f.blocking_questions.length === 0
      );
      if (targets.length === 0) {
        throw new Error(`界面 ${cleanTarget} 下没有可验证的无阻塞 active 功能节点`);
      }
    } else if (foundMod) {
      targets = status.features.filter(
        (f) =>
          f.parent_id === cleanTarget &&
          f.plan === 'active' &&
          f.blocking_questions.length === 0
      );
      if (targets.length === 0) {
        throw new Error(`模块 ${cleanTarget} 下没有可验证的无阻塞 active 功能节点`);
      }
    } else {
      const foundFeat = status.features.find((f) => f.id === cleanTarget);
      if (!foundFeat) throw new Error(`功能节点、模块或界面 ${cleanTarget} 不存在`);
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
      const rawOutput =
        `${run.stdout || ''}${run.stderr ? `\n${run.stderr}` : ''}` ||
        (run.error ? run.error.message : '');
      const combined = stripAnsi(rawOutput).trim();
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

export function commitWave(repoRoot, optsOrMsg = {}, maybeOpts = {}) {
  const opts =
    typeof optsOrMsg === 'string'
      ? { ...(maybeOpts || {}), message: optsOrMsg }
      : optsOrMsg || {};
  const message = opts.message || '';
  const allowWarnings = Boolean(opts.allowWarnings);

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

  const cleanMsg = String(message || '').trim() || '完成本波功能验证存档';
  const blockingWarnings = [];
  if (!st.is_legacy && st.charter_warnings.length > 0) {
    blockingWarnings.push(...st.charter_warnings);
  }
  if (st.broken_warnings.length > 0) {
    blockingWarnings.push(...st.broken_warnings);
  }
  if (!st.is_legacy) {
    for (const fw of st.flow_warnings) {
      if (fw.kind !== 'later_only_edge') {
        blockingWarnings.push(fw.message);
      }
    }
  }

  if (blockingWarnings.length > 0 && !allowWarnings) {
    return {
      committed: false,
      blocked_by_warnings: true,
      commit_sha: '',
      message: cleanMsg,
      added_modules: [],
      added_features: [],
      updated_features: [],
      wave_decisions: [],
      active_features: [],
      warnings: blockingWarnings,
      note: `禁止提交存档：存在 ${blockingWarnings.length} 项未解除的元约束告警（${blockingWarnings.join('；')}）。请修复后重试，或显式传入 --allow-warnings 强制归档`,
    };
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

export function exportSpecPack(
  repoRoot,
  { moduleIds = [], screenIds = [], outPath = '' } = {}
) {
  const st = computeStatus(repoRoot, { includeGit: false });
  const requestedMods = Array.from(
    new Set((moduleIds || []).map((m) => String(m).trim()).filter(Boolean))
  );
  const requestedScreens = Array.from(
    new Set((screenIds || []).map((s) => String(s).trim()).filter(Boolean))
  );

  const modById = new Map(st.modules.map((m) => [m.id, m]));
  const scrById = new Map(st.screens.map((s) => [s.id, s]));
  const featById = new Map(st.features.map((f) => [f.id, f]));

  // Allow orthogonal screen IDs passed via positional/`--module` to route cleanly if not in `st.modules`
  const effectiveMods = [];
  const effectiveScreens = [...requestedScreens];
  for (const mid of requestedMods) {
    if (modById.has(mid)) {
      effectiveMods.push(mid);
    } else if (scrById.has(mid)) {
      effectiveScreens.push(mid);
    } else {
      throw new Error(`导出失败：一级模块/界面 "${mid}" 不存在`);
    }
  }
  for (const sid of effectiveScreens) {
    if (!scrById.has(sid)) {
      throw new Error(`导出失败：界面 "${sid}" 不存在`);
    }
  }

  const isSubtree = effectiveMods.length > 0 || effectiveScreens.length > 0;

  let selectedMods = st.modules;
  let selectedFeatures = st.features;
  let selectedScreens = st.screens;

  if (isSubtree) {
    const selModSet = new Set(effectiveMods);
    const selScrSet = new Set(effectiveScreens);
    const selFeatSet = new Set();

    // 1. Features directly under requested modules
    for (const f of st.features) {
      if (selModSet.has(f.parent_id)) {
        selFeatSet.add(f.id);
      }
    }

    // 2. For explicitly requested `--screen <S-ID>`, include its bound features + transitive upstream deps closure
    if (selScrSet.size > 0) {
      const queue = [];
      for (const sid of selScrSet) {
        const scr = scrById.get(sid);
        for (const fid of scr?.feature_ids || []) {
          if (!selFeatSet.has(fid)) {
            selFeatSet.add(fid);
            queue.push(fid);
          }
        }
      }
      while (queue.length > 0) {
        const curId = queue.shift();
        const f = featById.get(curId);
        if (!f) continue;
        selModSet.add(f.parent_id);
        for (const depId of f.deps || []) {
          if (!selFeatSet.has(depId) && featById.has(depId)) {
            selFeatSet.add(depId);
            queue.push(depId);
          }
        }
      }
    }

    selectedMods = st.modules.filter((m) => selModSet.has(m.id));
    selectedFeatures = st.features.filter((f) => selFeatSet.has(f.id));
    selectedScreens = st.screens.filter(
      (s) =>
        selScrSet.has(s.id) ||
        selModSet.has(s.id) ||
        s.feature_ids.some((fid) => selFeatSet.has(fid))
    );
  }

  const selectedModSet = new Set(selectedMods.map((m) => m.id));
  const selectedScreenSet = new Set(selectedScreens.map((s) => s.id));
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
    ...(m.figma_url ? { figma_url: m.figma_url } : {}),
  }));

  const cleanScreens = selectedScreens.map((s) => ({
    id: s.id,
    title: s.title,
    responsibility: s.responsibility,
    layout: s.layout,
    prototype: s.prototype,
    figma_url: s.figma_url || '',
    features: s.feature_ids.filter((fid) => selectedFeatSet.has(fid)),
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

  const isTargetSelected = (b) =>
    selectedModSet.has(b) || selectedScreenSet.has(b) || selectedFeatSet.has(b);

  const cleanQuestions = st.questions
    .filter((q) => {
      if (!isSubtree) return true;
      return q.blocks.some((b) => isTargetSelected(b));
    })
    .map((q) => ({
      id: q.id,
      ask: q.ask,
      blocks: isSubtree ? q.blocks.filter((b) => isTargetSelected(b)) : [...q.blocks],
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
    screens: cleanScreens,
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
      screens: cleanScreens.length,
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
          ? normalizeScreenPrototypeSpec(repoRoot, m.prototype)
          : '',
      figma_url:
        kind === 'screen' && m.figma_url ? normalizeFigmaUrl(m.figma_url) : '',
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
      rule: resolveFeatureDocText(f, ''),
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

  // Merge pack.screens + any legacy screen modules in pack.modules
  const mappedScreenById = new Map();
  for (const m of mappedModules) {
    if (m.kind === 'screen') {
      mappedScreenById.set(m.id, {
        id: m.id,
        title: m.title,
        responsibility: m.responsibility,
        layout: m.layout,
        prototype: m.prototype,
        figma_url: m.figma_url || '',
        features: [],
      });
    }
  }
  for (const s of Array.isArray(pack.screens) ? pack.screens : []) {
    const rawScrId = String(s?.id || '').trim();
    if (!rawScrId || rawScrId === '*') {
      throw new Error('包内存在无效的界面 ID');
    }
    const newId = mapId(rawScrId);
    if (mappedFeatIds.has(newId)) {
      throw new Error(`包内节点 ID 冲突：界面与功能同为 "${newId}"`);
    }
    const collidingMod = mappedModules.find((m) => m.id === newId && m.kind === 'module');
    if (collidingMod) {
      throw new Error(`包内节点 ID 冲突：能力模块与独立界面同为 "${newId}"`);
    }
    idMap[rawScrId] = newId;
    const mappedScreenFeats = Array.from(
      new Set(
        (Array.isArray(s.features) ? s.features : [])
          .map((fid) => mapId(fid))
          .filter((fid) => mappedFeatIds.has(fid))
      )
    ).sort();
    mappedScreenById.set(newId, {
      id: newId,
      title: String(s.title || rawScrId).trim(),
      responsibility: String(s.responsibility || '').trim(),
      layout: String(s.layout || '').trim(),
      prototype: s.prototype ? normalizeScreenPrototypeSpec(repoRoot, s.prototype) : '',
      figma_url: s.figma_url ? normalizeFigmaUrl(s.figma_url) : '',
      features: mappedScreenFeats,
    });
  }
  const mappedScreens = Array.from(mappedScreenById.values());
  const mappedScreenIds = new Set(mappedScreens.map((s) => s.id));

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
          .filter(
            (b) =>
              b === '*' ||
              mappedModIds.has(b) ||
              mappedScreenIds.has(b) ||
              mappedFeatIds.has(b)
          )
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
      const existingScreens = new Set(
        hasTable(db, 'screens')
          ? db.prepare('SELECT id FROM screens').all().map((r) => r.id)
          : []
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
        if (existingMods.has(m.id) || existingScreens.has(m.id) || existingFeats.has(m.id)) {
          conflicts.push(`模块 ${m.id}`);
        }
      }
      for (const s of mappedScreens) {
        if (!mappedModIds.has(s.id) && (existingScreens.has(s.id) || existingMods.has(s.id) || existingFeats.has(s.id))) {
          conflicts.push(`界面 ${s.id}`);
        }
      }
      for (const f of mappedFeatures) {
        if (existingFeats.has(f.id) || existingMods.has(f.id) || existingScreens.has(f.id)) {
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

      const insScr = db.prepare(
        `INSERT INTO screens (id, title, responsibility, layout, prototype, figma_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of mappedScreens) {
        insScr.run(s.id, s.title, s.responsibility, s.layout, s.prototype, s.figma_url, ts, ts);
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

      const insScrFeat = db.prepare(
        'INSERT OR IGNORE INTO screen_features (screen_id, feat_id) VALUES (?, ?)'
      );
      for (const s of mappedScreens) {
        for (const fid of s.features) insScrFeat.run(s.id, fid);
      }
      for (const f of mappedFeatures) {
        if (mappedScreenIds.has(f.parent_id)) {
          insScrFeat.run(f.parent_id, f.id);
        }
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

      const allImportedContainers = new Set([...mappedModIds, ...mappedScreenIds]);
      const scopeGlobalToImportedMods =
        allImportedContainers.size > 0 &&
        (Boolean(String(prefix || '').trim()) || existingMods.size > 0 || existingScreens.size > 0);
      const sortedImportedModIds = [...allImportedContainers].sort();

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
        imported_screens: mappedScreens.map((s) => s.id),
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

const PRD_STATE_LABELS = {
  green: '已落地',
  question: '待拍板',
  waiting: '等前置',
  ready: '就绪',
  building: '进行中',
  stale: '需重验',
  failed: '验证失败',
  later: '后续波次',
  cut: '已裁减',
};

export function compilePrdMarkdown(repoRootOrStatus) {
  const st =
    typeof repoRootOrStatus === 'string'
      ? computeStatus(repoRootOrStatus, { includeGit: false })
      : repoRootOrStatus;

  const repoName = st?.repo_root
    ? path.basename(String(st.repo_root).replace(/[\\/]+$/, ''))
    : '项目';
  const docTitle = st?.charter?.goal || `${repoName} 产品需求与规格文档`;
  const featSeqById = new Map((st?.features || []).map((f) => [f.id, f.seq || f.id]));
  const lines = [];

  lines.push(`# ${docTitle}`);
  lines.push('');
  const metaParts = [];
  if (st?.charter?.form) {
    metaParts.push(
      `形态：\`${st.charter.form}\`${st.charter.form_note ? `（${st.charter.form_note}）` : ''}`
    );
  }
  if (st?.summary) {
    metaParts.push(`本波必做进度：\`${st.summary.green}/${st.summary.active_total}\` 已落地`);
  }
  metaParts.push('状态真源：`.spec/state.db`');
  lines.push(`> ${metaParts.join(' ｜ ')}`);
  lines.push('');

  lines.push('## 总纲 · 技术底座与不做边界');
  lines.push('');
  if (st?.charter?.goal) {
    lines.push(`- **核心目标**：${st.charter.goal}`);
  }
  if (st?.charter?.form_note) {
    lines.push(`- **技术底座与约束**：${st.charter.form_note}`);
  }
  if (Array.isArray(st?.charter?.non_goals) && st.charter.non_goals.length > 0) {
    lines.push('- **明确不做边界（Non-Goals）**：');
    for (const ng of st.charter.non_goals) {
      lines.push(`  - ${ng}`);
    }
  }
  lines.push('');

  const screens = Array.isArray(st?.screens) ? st.screens : [];
  if (screens.length > 0) {
    lines.push(`## 界面 · 界面空间契约（S1–S${screens.length}）`);
    lines.push('');
    for (let i = 0; i < screens.length; i++) {
      const s = screens[i];
      const seq = s.seq || `S${i + 1}`;
      const coveredSeqs = (s.feature_ids || []).map((fid) => featSeqById.get(fid) || fid);
      lines.push(`### ${seq} ${s.title} \`[${s.id}]\``);
      if (s.responsibility) lines.push(`- **界面职责**：${s.responsibility}`);
      if (s.layout) lines.push(`- **空间布局**：${s.layout}`);
      if (s.prototype) lines.push(`- **参考原型**：\`${s.prototype}\``);
      if (s.figma_url) lines.push(`- **Figma 稿件**：${s.figma_url}`);
      if (coveredSeqs.length > 0) {
        lines.push(`- **承载需求**：${coveredSeqs.join('、')}`);
      }
      lines.push('');
    }
  }

  const modules = Array.isArray(st?.modules) ? st.modules : [];
  const features = Array.isArray(st?.features) ? st.features : [];
  const featsByMod = new Map();
  for (const f of features) {
    if (!featsByMod.has(f.parent_id)) featsByMod.set(f.parent_id, []);
    featsByMod.get(f.parent_id).push(f);
  }

  lines.push('## 功能模块与详细规格');
  lines.push('');
  if (modules.length === 0) {
    lines.push('（尚未录入模块与功能规格）');
    lines.push('');
  } else {
    for (let i = 0; i < modules.length; i++) {
      const m = modules[i];
      const mSeq = m.seq || String(i + 1);
      lines.push(`### ${mSeq}. ${m.title} \`[${m.id}]\``);
      if (m.responsibility) {
        lines.push('');
        lines.push(m.responsibility);
      }
      lines.push('');

      const children = featsByMod.get(m.id) || [];
      if (children.length === 0) {
        lines.push('_（本章暂无下属需求条目）_');
        lines.push('');
        continue;
      }

      for (let j = 0; j < children.length; j++) {
        const f = children[j];
        const fSeq = f.seq || `${mSeq}.${j + 1}`;
        const stateLabel = PRD_STATE_LABELS[f.state] || f.state;
        const depSeqs =
          Array.isArray(f.dep_seqs) && f.dep_seqs.length > 0
            ? f.dep_seqs
            : (f.deps || []).map((d) => featSeqById.get(d) || d);
        lines.push(`#### ${fSeq} ${f.title}`);
        const itemMeta = [
          `状态：${stateLabel}`,
          `波次计划：\`${f.plan}\``,
          `前置依赖：${depSeqs.length > 0 ? depSeqs.join('、') : '无'}`,
        ];
        if (f.verify_cmd) itemMeta.push(`验收命令：\`${f.verify_cmd}\``);
        itemMeta.push(`ID：\`${f.id}\``);
        lines.push(`> ${itemMeta.join(' ｜ ')}`);
        lines.push('');
        if (String(f.rule || '').trim()) {
          lines.push(String(f.rule).trim());
        } else {
          lines.push('_（待补充详细规格说明）_');
        }
        lines.push('');
      }
    }
  }

  const flows = Array.isArray(st?.flows) ? st.flows : [];
  if (flows.length > 0) {
    lines.push('## 业务状态流转闭环');
    lines.push('');
    for (const fl of flows) {
      const flSeqs = (fl.features || []).map((fid) => featSeqById.get(fid) || fid);
      const whenStr = fl.trigger_event ? `（触发：${fl.trigger_event}）` : '';
      const termStr = fl.is_terminal ? ' `[终态]`' : '';
      const featStr = flSeqs.length > 0 ? ` — 关联需求：${flSeqs.join('、')}` : '';
      lines.push(
        `- **[${fl.scene}]** \`${fl.from_state}\` → \`${fl.to_state}\`${termStr}${whenStr}${featStr}`
      );
    }
    lines.push('');
  }

  const questions = Array.isArray(st?.questions) ? st.questions : [];
  if (questions.length > 0) {
    lines.push('## 拍板决策记录');
    lines.push('');
    for (const q of questions) {
      if (q.status === 'resolved') {
        lines.push(`- **[已拍板 · ${q.id}]** ${q.ask} → **结论**：${q.answer || '已确认'}`);
      } else {
        lines.push(`- **[待拍板 · ${q.id}]** ${q.ask}（阻塞：${(q.blocks || []).join(', ') || '全局'}）`);
      }
    }
    lines.push('');
  }

  const openComments = Array.isArray(st?.open_comments) ? st.open_comments : [];
  if (openComments.length > 0) {
    lines.push('## 待处理审阅批注');
    lines.push('');
    for (const c of openComments) {
      const refLabel = c.section_ref || c.target_id || '全局文档';
      const quoteStr = c.selection ? `（引用：「${c.selection}」）` : '';
      lines.push(`- **[${c.id} · ${refLabel}]**${quoteStr}：${c.comment}`);
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function exportPrdDocument(repoRoot, { outPath = '' } = {}) {
  const st = computeStatus(repoRoot, { includeGit: false });
  const markdown = compilePrdMarkdown(st);
  const defaultPrdPath = getPrdMarkdownPath(repoRoot);
  let writtenPath = null;
  if (outPath) {
    writtenPath = path.resolve(outPath);
    fs.mkdirSync(path.dirname(writtenPath), { recursive: true });
    fs.writeFileSync(writtenPath, markdown, 'utf8');
  } else if (fs.existsSync(path.dirname(defaultPrdPath))) {
    try {
      fs.writeFileSync(defaultPrdPath, markdown, 'utf8');
      writtenPath = defaultPrdPath;
    } catch {
      // ignore if read-only filesystem
    }
  }
  return {
    repo_root: repoRoot,
    prd_path: writtenPath || defaultPrdPath,
    char_count: markdown.length,
    module_count: st.modules.length,
    feature_count: st.features.length,
    open_comment_count: (st.open_comments || []).length,
    markdown,
  };
}

function nextReviewCommentId(db) {
  const rows = hasTable(db, 'review_comments')
    ? db.prepare('SELECT id FROM review_comments').all()
    : [];
  const used = new Set(rows.map((r) => r.id));
  let idx = rows.length + 1;
  while (used.has(`C${idx}`)) idx += 1;
  return `C${idx}`;
}

export function addReviewComment(
  repoRoot,
  { id = '', target_id = '', section_ref = '', selection = '', comment = '' } = {}
) {
  const cleanComment = String(comment || '').trim();
  if (!cleanComment) {
    throw new Error('批注内容不能为空');
  }
  if (cleanComment.length > 2000) {
    throw new Error(`批注内容过长（${cleanComment.length} 字符，上限 2000）`);
  }
  const cleanTarget = String(target_id || '').trim().slice(0, 120);
  const cleanSection = String(section_ref || '').trim().slice(0, 200);
  const cleanSelection = String(selection || '').trim().slice(0, 1200);

  const created = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const cid = String(id || '').trim() || nextReviewCommentId(db);
      const ts = nowIso();
      db.prepare(
        `INSERT INTO review_comments (id, target_id, section_ref, selection, comment, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?, NULL)
         ON CONFLICT(id) DO UPDATE SET
           target_id = excluded.target_id,
           section_ref = excluded.section_ref,
           selection = excluded.selection,
           comment = excluded.comment,
           status = 'open',
           resolved_at = NULL`
      ).run(cid, cleanTarget, cleanSection, cleanSelection, cleanComment, ts);
      return {
        id: cid,
        target_id: cleanTarget,
        section_ref: cleanSection,
        selection: cleanSelection,
        comment: cleanComment,
        status: 'open',
        created_at: ts,
        resolved_at: null,
      };
    })
  );

  writeSnapshot(repoRoot);
  return created;
}

export function listReviewComments(repoRoot, { includeResolved = false } = {}) {
  return withDb(
    repoRoot,
    (db) => {
      if (!hasTable(db, 'review_comments')) return [];
      const rows = db
        .prepare('SELECT * FROM review_comments ORDER BY created_at ASC, id ASC')
        .all();
      const mapped = rows.map((c) => ({
        id: c.id,
        target_id: c.target_id || '',
        section_ref: c.section_ref || '',
        selection: c.selection || '',
        comment: c.comment,
        status: c.status,
        created_at: c.created_at,
        resolved_at: c.resolved_at,
      }));
      return includeResolved ? mapped : mapped.filter((c) => c.status === 'open');
    },
    { readonly: true }
  );
}

export function resolveReviewComment(repoRoot, idOrAll = 'all') {
  const target = String(idOrAll || '').trim();
  if (!target) throw new Error('请指定要标记已处理的批注 ID（或传入 all）');

  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const ts = nowIso();
      if (target === 'all' || target === '*') {
        const info = db
          .prepare("UPDATE review_comments SET status = 'resolved', resolved_at = ? WHERE status = 'open'")
          .run(ts);
        return { resolved_all: true, count: Number(info.changes || 0), resolved_at: ts };
      }
      const existing = db.prepare('SELECT id FROM review_comments WHERE id = ?').get(target);
      if (!existing) throw new Error(`批注 ${target} 不存在`);
      db.prepare("UPDATE review_comments SET status = 'resolved', resolved_at = ? WHERE id = ?").run(
        ts,
        target
      );
      return { id: target, status: 'resolved', resolved_at: ts };
    })
  );

  writeSnapshot(repoRoot);
  return res;
}

export function removeReviewComment(repoRoot, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('请指定要删除的批注 ID');
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const existing = db.prepare('SELECT id FROM review_comments WHERE id = ?').get(cleanId);
      if (!existing) throw new Error(`批注 ${cleanId} 不存在`);
      db.prepare('DELETE FROM review_comments WHERE id = ?').run(cleanId);
      return { removed: cleanId };
    })
  );
  writeSnapshot(repoRoot);
  return res;
}

export function clearReviewComments(repoRoot, { onlyResolved = false } = {}) {
  const res = withDb(repoRoot, (db) =>
    withTx(db, () => {
      const info = onlyResolved
        ? db.prepare("DELETE FROM review_comments WHERE status = 'resolved'").run()
        : db.prepare('DELETE FROM review_comments').run();
      return { cleared: true, only_resolved: onlyResolved, removed_count: Number(info.changes || 0) };
    })
  );
  writeSnapshot(repoRoot);
  return res;
}
