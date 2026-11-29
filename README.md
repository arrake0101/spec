<div align="center">
  <img src="./plugins/antigravity/assets/logo.svg" alt="spec logo" width="84" height="84" />
  <h1>spec</h1>
  <p><strong>Executable Spec Workflow, CLI &amp; Visual Workbench for AI Coding Agents</strong></p>
  <p>
    Define scope, UI prototypes &amp; acceptance rules · Gate premature coding · Verify every feature · Built for Antigravity, Claude Code, Codex &amp; pi
  </p>
  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb.svg" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-0d9488" alt="Cross-Platform" />
    <a href="https://github.com/arrake0101/scoop-bucket"><img src="https://img.shields.io/badge/Scoop-arrake%2Fspec-475569" alt="Scoop" /></a>
    <a href="https://github.com/arrake0101/homebrew-tap"><img src="https://img.shields.io/badge/Homebrew-arrake0101%2Ftap%2Fspec-d97706" alt="Homebrew" /></a>
  </p>
  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
  </p>
</div>

---

`spec` is a lightweight CLI and local visual workbench designed **to be operated by your AI coding agent** while you stay in control of product decisions. Instead of maintaining sprawling Markdown PRDs that drift out of sync, you talk to your agent in natural language while `spec` enforces **scope & prototype alignment before coding**, **live visual tracking**, and **automated verification before commit**.

## Table of Contents

- [Installation](#installation)
  - [Windows via Scoop (Recommended)](#windows-via-scoop-recommended)
  - [macOS and Linux via Homebrew Tap (Recommended)](#macos-and-linux-via-homebrew-tap-recommended)
  - [Prebuilt Standalone Archives](#prebuilt-standalone-archives)
  - [Build from Source](#build-from-source)
- [Quick Start: Connect and Use with Your AI Agent](#quick-start-connect-and-use-with-your-ai-agent)
  - [1. Wire Up Your AI Coding Agent](#1-wire-up-your-ai-coding-agent)
  - [2. Prompt Your Agent in Natural Language](#2-prompt-your-agent-in-natural-language)
  - [3. Review and Steer in the Visual Workbench](#3-review-and-steer-in-the-visual-workbench)
- [Workbench Visual Tour](#workbench-visual-tour)
  - [1. Kanban Board and Click-for-Detail Specification Modal](#1-kanban-board-and-click-for-detail-specification-modal)
  - [2. Reverse-Compiled Borderless PRD Document](#2-reverse-compiled-borderless-prd-document)
  - [3. Auto-Layered Dependency DAG and Outline Tree](#3-auto-layered-dependency-dag-and-outline-tree)
  - [4. Multi-Variant UI Prototype Sandbox and Stateful Flows](#4-multi-variant-ui-prototype-sandbox-and-stateful-flows)
  - [5. Iteration History and Architectural Decisions](#5-iteration-history-and-architectural-decisions)
- [How It Works](#how-it-works)
- [Agent CLI and Schema Reference](#agent-cli-and-schema-reference)
- [Repository Layout and Release Automation](#repository-layout-and-release-automation)
- [License](#license)

---

## Installation

`spec` ships **self-contained cross-platform archives bundling the official Node 22 LTS runtime**, requiring zero pre-installed Node.js or native C++ toolchains.

### Windows via Scoop (Recommended)

```powershell
# 1. Add the bucket
scoop bucket add arrake https://github.com/arrake0101/scoop-bucket

# 2. Install spec (auto-selects x64 or ARM64)
scoop install arrake/spec

# Upgrade anytime
scoop update spec
```

### macOS and Linux via Homebrew Tap (Recommended)

```bash
# 1. Tap the repository
brew tap arrake0101/tap

# 2. Install spec (supports macOS Apple Silicon / Intel & Linux x64 / ARM64)
brew install arrake0101/tap/spec

# Upgrade anytime
brew upgrade spec
```

### Prebuilt Standalone Archives

Download the archive for your platform from [GitHub Releases](../../releases) (verified via `SHA256SUMS.txt`), extract it, and add it to your `PATH`:

| Platform & Arch | Release Asset | Notes |
| :--- | :--- | :--- |
| Windows x64 | `spec_<version>_windows_x64.zip` | Self-contained (`spec.cmd`, `spec.ps1` + bundled Node 22 runtime) |
| Windows ARM64 | `spec_<version>_windows_arm64.zip` | Self-contained (Windows on ARM) |
| macOS Apple Silicon | `spec_<version>_darwin_arm64.tar.gz` | Self-contained (M1–M4) |
| macOS Intel | `spec_<version>_darwin_x64.tar.gz` | Self-contained (x86_64) |
| Linux x64 | `spec_<version>_linux_x64.tar.gz` | Self-contained (x86_64) |
| Linux ARM64 | `spec_<version>_linux_arm64.tar.gz` | Self-contained (aarch64) |
| Universal (Node >= 22.5) | `spec_<version>_universal.tar.gz` | Lightweight bundle using existing system Node >= 22.5 |

### Build from Source

Requires Node.js `>= 22.5.0`:

```bash
git clone https://github.com/arrake0101/spec.git
cd spec
npm install
npm run build:ui
npm link
```

---

## Quick Start: Connect and Use with Your AI Agent

You do **not** need to hand-write `spec` CLI commands yourself — once connected, your AI agent drives `spec` automatically while you review prototypes, answer open design questions, and inspect progress.

### 1. Wire Up Your AI Coding Agent

Run one command after installation to register the `spec` skill, tech/UI stack reference guides, and native plugin across your agents:

```bash
# Install globally for Antigravity, Claude Code, Codex, and pi at once:
spec skill install --global all
```

| Agent Host | Global Install Target | What Gets Enabled |
| :--- | :--- | :--- |
| **Antigravity Desktop** | `spec skill install --global agy` | `/spec` skill + **Native Auxiliary Pane Workbench** (`sidecar://spec/spec_board/`) + **Gatekeeper Hooks** (blocks premature coding until open questions are resolved, and reminds the agent to re-verify `stale` features before stopping) |
| **Claude Code** | `spec skill install --global claude` | Global `~/.claude/skills/spec/SKILL.md` + stack/UI guides |
| **Codex CLI** | `spec skill install --global codex` | Global `~/.codex/skills/spec/SKILL.md` + stack/UI guides |
| **pi Coding Agent** | `spec skill install --global pi` | Global `~/.pi/agent/skills/spec/SKILL.md` + stack/UI guides |

> **Per-repository setup (optional)**: Inside any repo, running `spec init --claude`, `spec init --pi`, or `spec init --agents` initializes `.spec/` and writes repo-local skill instructions + `AGENTS.md` so teammates' agents automatically follow the workflow too. Non-Spec repositories remain 100% untouched.

### 2. Prompt Your Agent in Natural Language

Open your AI agent in any new or existing workspace and describe what you want to build:

**Start a new project:**
```text
/spec Build a multi-cluster alert storm triage console (web app). Align on scope, UI layout, and prototypes first, and open the Spec workbench.
```
*(In terminal agents such as Claude Code, Codex, or pi, simply say: `"Use the spec skill to plan and build a multi-cluster alert triage web console..."`)*

**What your agent automatically does behind the scenes:**
1. **Models the spec in one shot**: Initializes `.spec/state.db` and runs `spec apply` to record the **Charter** (goal, tech stack, non-goals), **Modules**, **Screens**, **Feature specs** (with scenarios, Core Design, and Acceptance Rules), and any open **Questions**;
2. **Aligns on UI prototypes before coding**: Generates local `.spec/tokens.css` and offline `.spec/prototypes/*.html` sketches for preview, and asks you to decide key product/UI trade-offs in a single round while coding gates hold back premature production edits;
3. **Implements & verifies deterministically**: Once you confirm, resolves the blocking questions, writes the application code, runs `spec ui-check` (multi-viewport overflow/contrast check) and `spec verify` (deduplicated test execution), and commits the milestone via `spec commit`.

**Iterate on existing projects or reuse modules:**
```text
# Evolve requirements (automatically marks affected downstream features as stale for re-verification):
/spec Add P1 5-minute SLA auto-escalation to the triage module and re-verify affected features.

# Reuse a battle-tested screen or module in another repo:
/spec Export the S_TRIAGE screen spec pack and fork it into ../ops-portal with prefix OPS_.
```

### 3. Review and Steer in the Visual Workbench

- **Inside Antigravity Desktop**: Click the **`[Spec Workbench](sidecar://spec/spec_board/)`** pill returned by the agent to open the live right-hand panel:
  - Click any card on **Kanban Board** to inspect its full specification;
  - Switch to **PRD Document** and click **Native Document View** to open `.spec/PRD.md` in Antigravity's native reader, where you can highlight any sentence to quote and comment directly into chat;
  - Preview **A/B HTML prototypes**, inspect **DAG dependencies**, and review **Iteration History**.
- **In Any Browser (Claude Code / Codex / pi)**: Launch the standalone live SSE workbench alongside your terminal agent:
  ```bash
  spec ui --port 4310
  ```

---

## Workbench Visual Tour

### 1. Kanban Board and Click-for-Detail Specification Modal

Board cards stay scannable with **outline number + title + 1-line summary**; clicking any card opens its full multi-section Markdown specification, clickable upstream/downstream dependency chips, and verification command.

![Kanban Board](./docs/screenshots/01-board.png)

![Feature Detail Modal](./docs/screenshots/02-feature-detail.png)

### 2. Reverse-Compiled Borderless PRD Document

Every mutation automatically syncs `.spec/PRD.md` from SQLite. Browse via the sticky table of contents, expand sections on demand, or open `.spec/PRD.md` in Antigravity's native document reader to highlight and quote sections back to the agent.

![Borderless PRD Document](./docs/screenshots/03-prd-doc.png)

### 3. Auto-Layered Dependency DAG and Outline Tree

Powered by Dagre + ReactFlow, visualizing `1.1 -> 2.1 -> 3.2` execution order, blocking dependencies, downstream `stale` propagation, and one-click module subtree Forking.

![Dependency Topology DAG](./docs/screenshots/04-topology-dag.png)

### 4. Multi-Variant UI Prototype Sandbox and Stateful Flows

Preview offline `.spec/tokens.css` HTML prototypes across A/B variants and Desktop / Narrow / Mobile viewports alongside the `Screen × Feature` RTM matrix and flow graph.

![Screens and Flows](./docs/screenshots/05-screens-flows.png)

### 5. Iteration History and Architectural Decisions

A clean borderless timeline correlating resolved architectural/UI decisions with Git milestone commits and collapsible feature badges.

![Iteration History](./docs/screenshots/06-history-timeline.png)

---

## How It Works

```mermaid
flowchart LR
  USER["Developer\n(Natural Language + Prototype Sign-Off)"] <--> AGENT["AI Coding Agent\n(Antigravity / Claude / Codex / pi)"]
  AGENT --> CLI["spec CLI\n(apply / ui-check / verify / commit)"]
  CLI --> DB[(".spec/state.db\nSQLite State Store")]
  DB --> PRD[".spec/PRD.md +\nsnapshot.json"]
  DB --> UI["Visual Workbench\n(Sidecar / spec ui)"]
  UI --> USER
```

- **Focused 4-Part Contract (`Charter`, `Modules × Screens → Features`, `Flows`, `Questions`)**: Strips brittle source-file lists and SQL DDL dumps out of specs so requirements never rot as code refactors. Deterministic `1 -> 1.1` and `S1` outline numbers are derived automatically.
- **Prototype-First UI Cascade**: Guides agents through `Mobbin + Figma -> Mobbin + HTML -> Offline HTML` using local `.spec/tokens.css` (zero remote CDNs) and headless `spec ui-check` audits (`1280x800`, `720x800`, `390x844`) before writing production UI code.
- **Deduplicated Verification & `stale` Guard**: Identical `verify_cmd` strings run once per batch; updating an upstream feature's spec or dependencies automatically marks downstream features `stale` until re-verified.

---

## Agent CLI and Schema Reference

Under the hood, agents interact with `spec` via deterministic single-shot JSON batches and CLI subcommands:

<details>
<summary><strong>Example: Single-Transaction <code>spec apply -f -</code> Payload Used by Agents</strong></summary>

```bash
spec apply -f - <<'EOF'
{
  "charter": {
    "goal": "Multi-cluster alert storm deduplication and on-call triage console",
    "form": "web",
    "form_note": "React 19 + TS + Vite + Tailwind v4 + Coss UI; 3-pane zero horizontal overflow",
    "non_goals": ["No custom time-series storage engine", "No native mobile apps"]
  },
  "modules": [
    { "id": "M_AUTH", "title": "On-Call Auth & Audit Bus", "resp": "Role verification and immutable audit trail" }
  ],
  "screens": [
    {
      "id": "S_TRIAGE",
      "title": "Incident Triage Console",
      "layout": "Left queue sidebar + center alert table + right runbook inspector",
      "prototype": ".spec/prototypes/triage/",
      "features": ["F_ROLE_GUARD"]
    }
  ],
  "features": [
    {
      "id": "F_ROLE_GUARD",
      "parent": "M_AUTH",
      "title": "Duty-Lead Role Guard and Transactional Audit",
      "doc": "Only operators with the duty-lead role can trigger global mutes.\n\n### Core Design\n- State transitions and audit records commit atomically in one transaction.\n\n### Acceptance Rules\n1. `duty_lead` mute requests return `200` and persist actor audit logs\n2. Read-only viewers receive `403` with zero state mutation",
      "plan": "active",
      "verify": "npm test"
    }
  ],
  "flows": [
    { "id": "FL1", "scene": "Alert Triage", "from": "Pending", "to": "Muted", "when": "Role verified", "features": ["F_ROLE_GUARD"], "terminal": true }
  ],
  "questions": [
    { "id": "Q1", "ask": "Desktop layout density -> Coss UI 3-pane locked-viewport layout (Recommended)", "blocks": ["S_TRIAGE"] }
  ]
}
EOF
```

</details>

| Command | Description |
| :--- | :--- |
| `spec skill install --global <target>` | Install global skills/plugins for `agy`, `claude`, `codex`, `pi`, `agents`, or `all` |
| `spec skill ref [tech\|ui\|all]` | Output built-in tech-stack and UI-stack decision guides for agent context |
| `spec init [--pi\|--claude\|--agents]` | Initialize `.spec/state.db`, Git repo (optional `--no-git`), and repo-local agent skills |
| `spec status [--focus] [--json]` | Inspect project health, `1 -> 1.1` outline numbers, blockers, and ready queue |
| `spec apply [-f <file.json\|->]` | Atomically upsert Charter, Modules, Screens, Features, Flows, and Questions |
| `spec charter / mod / screen / feat / flow` | Granular CRUD subcommands for each contract section (`--doc` up to 8000 chars) |
| `spec q add / resolve / rm / ls` | Manage blocking design questions and unlock coding gates (`can_code`) |
| `spec ui-check [--entry <path> \| --url <url>]` | Headless multi-viewport check for horizontal overflow, broken assets, contrast, and overlaps |
| `spec verify [<id>] [--all]` | Run deduplicated verification commands and update `green / failed / stale` states |
| `spec commit [-m <msg>]` | Commit verified milestones with structured Git trailers (`later / cut` non-blocking) |
| `spec doc [-o <path>]` | Reverse-compile structured Markdown PRD directly from `.spec/state.db` |
| `spec export / import / fork` | Export clean `.spec-pack.json` subtrees and fork across repositories with `--prefix` |
| `spec ui [--port 4310]` | Launch the standalone live HTTP + SSE visual workbench |

---

## Repository Layout and Release Automation

```text
.
├── bin/spec.mjs                     # CLI entry point
├── src/                             # SQLite state engine, reverse PRD compiler, HTTP/SSE server & ui-check
├── ui/                              # React 19 + TypeScript + Tailwind v4 + Coss UI workbench frontend
├── plugins/antigravity/             # Antigravity native plugin bundle (Sidecar, Gatekeeper Hooks & Rules)
├── references/                      # Built-in tech-stack-guide.md & ui-stack-guide.md for AI agents
├── scripts/
│   ├── package-release.mjs          # Cross-platform standalone archive builder (bundles Node 22 LTS)
│   └── generate-pm-manifests.mjs    # Scoop & Homebrew Tap manifest generator
├── packaging/                       # Scoop & Homebrew templates + zero-secret pull-sync workflow
├── .github/workflows/
│   ├── ci.yml                       # Cross-OS CI matrix (Ubuntu, Windows, macOS)
│   └── release.yml                  # Automated GitHub Release builder + Scoop Bucket & Homebrew Tap sync
└── tests/spec.test.mjs              # End-to-end unit & integration test suite
```

Development and packaging commands:

```bash
npm run typecheck                                    # TypeScript strict check
npm run build:ui                                     # Build production UI bundle into dist-ui/
npm test                                             # Run full node:test suite
npm run package:release -- --target windows-x64      # Build standalone release archive
```

> **Automated Releases & Package Managers**: Pushing a `v*` tag (e.g. `git tag v1.2.3 && git push origin v1.2.3`) triggers `.github/workflows/release.yml` to build all 7 platform archives, publish the GitHub Release with `SHA256SUMS.txt`, and automatically push updated manifests to [arrake0101/scoop-bucket](https://github.com/arrake0101/scoop-bucket) (`bucket/spec.json`) and [arrake0101/homebrew-tap](https://github.com/arrake0101/homebrew-tap) (`Formula/spec.rb`) when `PACKAGE_MANAGER_TOKEN` is set (or sync via `Excavator` / `packaging/homebrew/sync-spec.yml` without cross-repo secrets).

---

## License

Released under the [MIT License](./LICENSE).
