#!/usr/bin/env node
/**
 * Cross-platform standalone release bundler for `spec`.
 *
 * Targets supported:
 *   - windows-x64     -> spec_<ver>_windows_x64.zip       (bundles official Node v22 LTS win-x64)
 *   - windows-arm64   -> spec_<ver>_windows_arm64.zip     (bundles official Node v22 LTS win-arm64)
 *   - darwin-arm64    -> spec_<ver>_darwin_arm64.tar.gz   (bundles official Node v22 LTS darwin-arm64)
 *   - darwin-x64      -> spec_<ver>_darwin_x64.tar.gz     (bundles official Node v22 LTS darwin-x64)
 *   - linux-x64       -> spec_<ver>_linux_x64.tar.gz      (bundles official Node v22 LTS linux-x64)
 *   - linux-arm64     -> spec_<ver>_linux_arm64.tar.gz    (bundles official Node v22 LTS linux-arm64)
 *   - universal       -> spec_<ver>_universal.tar.gz      (lightweight bundle using system Node >= 22.5)
 *
 * Usage:
 *   node scripts/package-release.mjs --target windows-x64 [--version 1.2.3] [--node-version 22.15.0] [--out-dir dist-release]
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const TARGET_SPECS = {
  'windows-x64': {
    os: 'windows',
    arch: 'x64',
    nodeDist: 'win-x64',
    nodeArchiveExt: 'zip',
    archiveExt: 'zip',
  },
  'windows-arm64': {
    os: 'windows',
    arch: 'arm64',
    nodeDist: 'win-arm64',
    nodeArchiveExt: 'zip',
    archiveExt: 'zip',
  },
  'darwin-arm64': {
    os: 'darwin',
    arch: 'arm64',
    nodeDist: 'darwin-arm64',
    nodeArchiveExt: 'tar.gz',
    archiveExt: 'tar.gz',
  },
  'darwin-x64': {
    os: 'darwin',
    arch: 'x64',
    nodeDist: 'darwin-x64',
    nodeArchiveExt: 'tar.gz',
    archiveExt: 'tar.gz',
  },
  'linux-x64': {
    os: 'linux',
    arch: 'x64',
    nodeDist: 'linux-x64',
    nodeArchiveExt: 'tar.gz',
    archiveExt: 'tar.gz',
  },
  'linux-arm64': {
    os: 'linux',
    arch: 'arm64',
    nodeDist: 'linux-arm64',
    nodeArchiveExt: 'tar.gz',
    archiveExt: 'tar.gz',
  },
  universal: {
    os: 'universal',
    arch: 'any',
    nodeDist: null,
    nodeArchiveExt: null,
    archiveExt: 'tar.gz',
  },
};

function parseArgs(argv) {
  const opts = {
    targets: [],
    version: '',
    nodeVersion: process.env.SPEC_BUNDLE_NODE_VERSION || '22.15.0',
    outDir: path.join(REPO_ROOT, 'dist-release'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--target' && argv[i + 1]) {
      opts.targets.push(...argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    } else if (arg === '--version' && argv[i + 1]) {
      opts.version = argv[++i].trim().replace(/^v/, '');
    } else if (arg === '--node-version' && argv[i + 1]) {
      opts.nodeVersion = argv[++i].trim().replace(/^v/, '');
    } else if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    }
  }
  if (!opts.version) {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    opts.version = String(pkg.version || '1.0.0').replace(/^v/, '');
  }
  if (opts.targets.length === 0) {
    opts.targets.push('universal');
  }
  return opts;
}

function copyTree(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const ent of fs.readdirSync(src)) {
      copyTree(path.join(src, ent), path.join(dest, ent));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function downloadFile(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
}

function createLaunchers(stageRoot, targetSpec) {
  const cmdScript = [
    '@echo off',
    'setlocal',
    'set "BASE_DIR=%~dp0"',
    'if exist "%BASE_DIR%runtime\\node.exe" (',
    '  "%BASE_DIR%runtime\\node.exe" --no-warnings=ExperimentalWarning "%BASE_DIR%app\\bin\\spec.mjs" %*',
    ') else (',
    '  node --no-warnings=ExperimentalWarning "%BASE_DIR%app\\bin\\spec.mjs" %*',
    ')',
    'exit /b %ERRORLEVEL%',
    '',
  ].join('\r\n');

  const ps1Script = [
    '$ErrorActionPreference = "Stop"',
    '$BaseDir = Split-Path -Parent $MyInvocation.MyCommand.Path',
    '$BundledNode = Join-Path $BaseDir "runtime\\node.exe"',
    '$Entry = Join-Path $BaseDir "app\\bin\\spec.mjs"',
    'if (Test-Path $BundledNode) {',
    '  & $BundledNode --no-warnings=ExperimentalWarning $Entry @args',
    '} else {',
    '  & node --no-warnings=ExperimentalWarning $Entry @args',
    '}',
    'exit $LASTEXITCODE',
    '',
  ].join('\r\n');

  const posixScript = [
    '#!/usr/bin/env sh',
    'set -e',
    'SOURCE="$0"',
    'while [ -h "$SOURCE" ]; do',
    '  DIR="$(cd -P "$(dirname "$SOURCE")" && pwd)"',
    '  LINK="$(readlink "$SOURCE")"',
    '  case "$LINK" in',
    '    /*) SOURCE="$LINK" ;;',
    '    *) SOURCE="$DIR/$LINK" ;;',
    '  esac',
    'done',
    'BIN_DIR="$(cd -P "$(dirname "$SOURCE")" && pwd)"',
    'ROOT_DIR="$(cd -P "$BIN_DIR/.." && pwd)"',
    'if [ -x "$ROOT_DIR/runtime/bin/node" ]; then',
    '  exec "$ROOT_DIR/runtime/bin/node" --no-warnings=ExperimentalWarning "$ROOT_DIR/app/bin/spec.mjs" "$@"',
    'else',
    '  exec node --no-warnings=ExperimentalWarning "$ROOT_DIR/app/bin/spec.mjs" "$@"',
    'fi',
    '',
  ].join('\n');

  if (targetSpec.os === 'windows' || targetSpec.os === 'universal') {
    fs.writeFileSync(path.join(stageRoot, 'spec.cmd'), cmdScript, 'utf8');
    fs.writeFileSync(path.join(stageRoot, 'spec.ps1'), ps1Script, 'utf8');
  }

  if (targetSpec.os !== 'windows') {
    const binDir = path.join(stageRoot, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const shPath = path.join(binDir, 'spec');
    fs.writeFileSync(shPath, posixScript, 'utf8');
    try {
      fs.chmodSync(shPath, 0o755);
    } catch {
      // ignore chmod on Windows host
    }
  }
}

async function bundleNodeRuntime(stageRoot, targetSpec, nodeVersion, cacheDir) {
  if (!targetSpec.nodeDist) return;

  const folderName = `node-v${nodeVersion}-${targetSpec.nodeDist}`;
  const fileName = `${folderName}.${targetSpec.nodeArchiveExt}`;
  const baseUrl = `https://nodejs.org/dist/v${nodeVersion}`;
  const cachedArchive = path.join(cacheDir, fileName);
  const cachedShasums = path.join(cacheDir, `SHASUMS256-v${nodeVersion}.txt`);

  if (!fs.existsSync(cachedShasums)) {
    await downloadFile(`${baseUrl}/SHASUMS256.txt`, cachedShasums);
  }
  if (!fs.existsSync(cachedArchive)) {
    console.log(`[package] Downloading official Node runtime: ${fileName}...`);
    await downloadFile(`${baseUrl}/${fileName}`, cachedArchive);
  }

  // Verify official Node.js SHA256 checksum
  const shasumsText = fs.readFileSync(cachedShasums, 'utf8');
  const expectedLine = shasumsText
    .split(/\r?\n/)
    .find((line) => line.trim().endsWith(`  ${fileName}`));
  if (!expectedLine) {
    throw new Error(`Could not find checksum for ${fileName} in SHASUMS256.txt`);
  }
  const expectedHash = expectedLine.trim().split(/\s+/)[0].toLowerCase();
  const actualHash = sha256File(cachedArchive).toLowerCase();
  if (expectedHash !== actualHash) {
    fs.unlinkSync(cachedArchive);
    throw new Error(
      `Node runtime SHA256 mismatch for ${fileName}: expected ${expectedHash}, got ${actualHash}`
    );
  }

  const extractTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-node-rt-'));
  try {
    if (targetSpec.nodeArchiveExt === 'zip') {
      if (process.platform === 'win32') {
        execFileSync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `Expand-Archive -LiteralPath '${cachedArchive.replace(/'/g, "''")}' -DestinationPath '${extractTmp.replace(/'/g, "''")}' -Force`,
          ],
          { stdio: 'inherit' }
        );
      } else {
        execFileSync('unzip', ['-q', cachedArchive, '-d', extractTmp], { stdio: 'inherit' });
      }
      const runtimeDir = path.join(stageRoot, 'runtime');
      fs.mkdirSync(runtimeDir, { recursive: true });
      fs.copyFileSync(
        path.join(extractTmp, folderName, 'node.exe'),
        path.join(runtimeDir, 'node.exe')
      );
      const nodeLicense = path.join(extractTmp, folderName, 'LICENSE');
      if (fs.existsSync(nodeLicense)) {
        fs.copyFileSync(nodeLicense, path.join(runtimeDir, 'LICENSE.node'));
      }
    } else {
      execFileSync('tar', ['-xzf', cachedArchive, '-C', extractTmp], { stdio: 'inherit' });
      const runtimeBinDir = path.join(stageRoot, 'runtime', 'bin');
      fs.mkdirSync(runtimeBinDir, { recursive: true });
      const dstNode = path.join(runtimeBinDir, 'node');
      fs.copyFileSync(path.join(extractTmp, folderName, 'bin', 'node'), dstNode);
      try {
        fs.chmodSync(dstNode, 0o755);
      } catch {
        // ignore chmod on Windows host
      }
      const nodeLicense = path.join(extractTmp, folderName, 'LICENSE');
      if (fs.existsSync(nodeLicense)) {
        fs.copyFileSync(nodeLicense, path.join(stageRoot, 'runtime', 'LICENSE.node'));
      }
    }
  } finally {
    fs.rmSync(extractTmp, { recursive: true, force: true });
  }
}

function stageAppTree(stageRoot, version) {
  const appRoot = path.join(stageRoot, 'app');
  fs.mkdirSync(appRoot, { recursive: true });

  const distUiIndex = path.join(REPO_ROOT, 'dist-ui', 'index.html');
  if (!fs.existsSync(distUiIndex)) {
    throw new Error('dist-ui/index.html is missing. Run `npm run build:ui` before packaging.');
  }

  for (const dirName of ['bin', 'src', 'dist-ui', 'references', 'plugins']) {
    copyTree(path.join(REPO_ROOT, dirName), path.join(appRoot, dirName));
  }

  // Stamp release version into staged package.json & cli.mjs
  const rawPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const runtimePkg = {
    name: rawPkg.name,
    version,
    description: rawPkg.description,
    license: rawPkg.license || 'MIT',
    type: 'module',
    bin: rawPkg.bin,
    engines: rawPkg.engines,
  };
  fs.writeFileSync(
    path.join(appRoot, 'package.json'),
    JSON.stringify(runtimePkg, null, 2) + '\n',
    'utf8'
  );

  const cliPath = path.join(appRoot, 'src', 'cli.mjs');
  const cliSrc = fs
    .readFileSync(cliPath, 'utf8')
    .replace(/export const VERSION = '[^']+';/, `export const VERSION = '${version}';`);
  fs.writeFileSync(cliPath, cliSrc, 'utf8');

  for (const docFile of ['LICENSE', 'README.md', 'README.zh-CN.md']) {
    const srcDoc = path.join(REPO_ROOT, docFile);
    if (fs.existsSync(srcDoc)) {
      fs.copyFileSync(srcDoc, path.join(stageRoot, docFile));
    }
  }
}

function createArchive(stageRoot, outFile, archiveExt) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  if (fs.existsSync(outFile)) fs.unlinkSync(outFile);

  if (archiveExt === 'zip') {
    if (process.platform === 'win32') {
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Compress-Archive -Path '${path.join(stageRoot, '*').replace(/'/g, "''")}' -DestinationPath '${outFile.replace(/'/g, "''")}' -Force`,
        ],
        { stdio: 'inherit' }
      );
    } else {
      execFileSync('zip', ['-rq', outFile, '.'], { cwd: stageRoot, stdio: 'inherit' });
    }
  } else {
    execFileSync('tar', ['-czf', outFile, '.'], { cwd: stageRoot, stdio: 'inherit' });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cacheDir = path.join(os.tmpdir(), 'spec-release-node-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(opts.outDir, { recursive: true });

  const built = [];
  for (const targetName of opts.targets) {
    const spec = TARGET_SPECS[targetName];
    if (!spec) {
      throw new Error(
        `Unknown target "${targetName}". Supported: ${Object.keys(TARGET_SPECS).join(', ')}`
      );
    }

    const artifactSuffix =
      targetName === 'universal' ? 'universal' : `${spec.os}_${spec.arch}`;
    const archiveName = `spec_${opts.version}_${artifactSuffix}.${spec.archiveExt}`;
    const outFile = path.join(opts.outDir, archiveName);

    const tmpStage = fs.mkdtempSync(path.join(os.tmpdir(), `spec-pkg-${targetName}-`));
    try {
      stageAppTree(tmpStage, opts.version);
      createLaunchers(tmpStage, spec);
      await bundleNodeRuntime(tmpStage, spec, opts.nodeVersion, cacheDir);
      createArchive(tmpStage, outFile, spec.archiveExt);
    } finally {
      fs.rmSync(tmpStage, { recursive: true, force: true });
    }

    const digest = sha256File(outFile);
    built.push({ target: targetName, file: archiveName, path: outFile, sha256: digest });
    console.log(`[package] Built ${archiveName} (sha256=${digest})`);
  }

  // Write/merge SHA256SUMS.txt in outDir
  const sumsPath = path.join(opts.outDir, 'SHA256SUMS.txt');
  const existingMap = new Map();
  if (fs.existsSync(sumsPath)) {
    for (const line of fs.readFileSync(sumsPath, 'utf8').split(/\r?\n/)) {
      const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
      if (m) existingMap.set(m[2].trim(), m[1].toLowerCase());
    }
  }
  for (const item of built) {
    existingMap.set(item.file, item.sha256.toLowerCase());
  }
  const sortedLines = [...existingMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([fname, hash]) => `${hash}  ${fname}`);
  fs.writeFileSync(sumsPath, sortedLines.join('\n') + '\n', 'utf8');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
