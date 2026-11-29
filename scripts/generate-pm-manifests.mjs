#!/usr/bin/env node
/**
 * Generates Scoop manifest (`spec.json`) and Homebrew Formula (`spec.rb`)
 * from `SHA256SUMS.txt` for `arrake0101/scoop-bucket` and `arrake0101/homebrew-tap`.
 *
 * Usage:
 *   node scripts/generate-pm-manifests.mjs --version 1.2.3 --repo arrake0101/spec --shasums dist-release/SHA256SUMS.txt --out-dir dist-release/manifests
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const opts = {
    version: '',
    repo: process.env.GITHUB_REPOSITORY || 'arrake0101/spec',
    shasumsPath: 'dist-release/SHA256SUMS.txt',
    outDir: 'dist-release/manifests',
    allowPlaceholder: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--version' && argv[i + 1]) opts.version = argv[++i].trim().replace(/^v/, '');
    else if (a === '--repo' && argv[i + 1]) opts.repo = argv[++i].trim();
    else if (a === '--shasums' && argv[i + 1]) opts.shasumsPath = argv[++i].trim();
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = argv[++i].trim();
    else if (a === '--allow-placeholder') opts.allowPlaceholder = true;
  }
  if (!opts.version) {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    opts.version = String(pkg.version || '1.2.3').replace(/^v/, '');
  }
  return opts;
}

function readShaMap(shasumsPath) {
  const map = new Map();
  if (!fs.existsSync(shasumsPath)) return map;
  for (const line of fs.readFileSync(shasumsPath, 'utf8').split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const shaMap = readShaMap(opts.shasumsPath);
  const v = opts.version;
  const repo = opts.repo;

  const getHash = (file) => {
    const h = shaMap.get(file);
    if (h) return h;
    if (opts.allowPlaceholder) return '0'.repeat(64);
    throw new Error(`Missing SHA256 for "${file}" in ${opts.shasumsPath}`);
  };

  const hWinX64 = getHash(`spec_${v}_windows_x64.zip`);
  const hWinArm64 = getHash(`spec_${v}_windows_arm64.zip`);
  const hDarwinArm64 = getHash(`spec_${v}_darwin_arm64.tar.gz`);
  const hDarwinX64 = getHash(`spec_${v}_darwin_x64.tar.gz`);
  const hLinuxX64 = getHash(`spec_${v}_linux_x64.tar.gz`);
  const hLinuxArm64 = getHash(`spec_${v}_linux_arm64.tar.gz`);

  const scoopManifest = {
    version: v,
    description:
      'SQLite product specification graph & 5-view workbench for AI coding agents (Antigravity, Claude Code, Codex, pi)',
    homepage: `https://github.com/${repo}`,
    license: 'MIT',
    architecture: {
      '64bit': {
        url: `https://github.com/${repo}/releases/download/v${v}/spec_${v}_windows_x64.zip`,
        hash: hWinX64,
      },
      arm64: {
        url: `https://github.com/${repo}/releases/download/v${v}/spec_${v}_windows_arm64.zip`,
        hash: hWinArm64,
      },
    },
    bin: 'spec.cmd',
    checkver: {
      github: `https://github.com/${repo}`,
    },
    autoupdate: {
      architecture: {
        '64bit': {
          url: `https://github.com/${repo}/releases/download/v$version/spec_$version_windows_x64.zip`,
        },
        arm64: {
          url: `https://github.com/${repo}/releases/download/v$version/spec_$version_windows_arm64.zip`,
        },
      },
    },
  };

  const brewFormula = `class Spec < Formula
  desc "SQLite product specification graph and 5-view workbench for AI coding agents"
  homepage "https://github.com/${repo}"
  version "${v}"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/${repo}/releases/download/v#{version}/spec_#{version}_darwin_arm64.tar.gz"
      sha256 "${hDarwinArm64}"
    end
    on_intel do
      url "https://github.com/${repo}/releases/download/v#{version}/spec_#{version}_darwin_x64.tar.gz"
      sha256 "${hDarwinX64}"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/${repo}/releases/download/v#{version}/spec_#{version}_linux_arm64.tar.gz"
      sha256 "${hLinuxArm64}"
    end
    on_intel do
      url "https://github.com/${repo}/releases/download/v#{version}/spec_#{version}_linux_x64.tar.gz"
      sha256 "${hLinuxX64}"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"bin/spec"
  end

  def caveats
    <<~EOS
      To sync global skills and the Antigravity native Sidecar plugin, run:
        spec skill install --global all
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/spec --version")
  end
end
`;

  fs.mkdirSync(opts.outDir, { recursive: true });
  fs.writeFileSync(
    path.join(opts.outDir, 'spec.json'),
    JSON.stringify(scoopManifest, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(path.join(opts.outDir, 'spec.rb'), brewFormula, 'utf8');
  console.log(`[manifests] Generated Scoop spec.json & Homebrew spec.rb in ${opts.outDir}`);
}

main();
