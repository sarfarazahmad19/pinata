# <img src="docs/images/pinata-logo.png" alt="Piñata" width="44"> Piñata

**Claude Code’s workflow, your choice of model, and the batteries it never shipped.**

<p align="center">
  <img src="docs/images/pinata-transcript.png" alt="Piñata running a coding task: grouped tool cards, an edit diff, and the compact footer" width="1000">
</p>

## What Piñata is

Piñata is a distribution of [Pi](https://pi.dev) that makes Pi feel like Claude Code: Claude-style tool cards, diffs, footer, and permission modes, plus project memory and session-to-session messaging. It installs as `pinata`, not `pi`, and leaves `~/.pi/agent` untouched — credentials are linked on first launch, with no account, telemetry, or service in the path.

**Batteries included:**

- Claude Code-style transcript: grouped tool cards, diffs, live thinking, one-line footer
- `Shift+Tab` permission modes, Guardrails, and `/plan`
- Cross-project sessions (`pinata sessions`, `/sessions`) with automatic titles
- Sticky model selection (`/model`, `Ctrl+P`) and free-provider catalog
- Local SQLite project memory (`/memory`)
- Peer messaging between sessions on the same machine (`/peers`)
- Lazy MCP proxy, bundled Superpowers skills, and `pi-lens` diagnostics
- `tomorrow-night` and `claude-code-dark` themes

## What’s inside

Design references are **Claude Code** (interaction model) and **Oh My Pi** (approval ergonomics, memory engine). Upstream components are credited under [Credits](#credits).

### Interface

- Grouped tool cards, syntax-highlighted args, real diffs, live thinking with `Thought for Ns`
- One-line footer: mode, peers, branch, title, model, context, memory, tokens — `/compact-footer`
- `tomorrow-night` (default) and `claude-code-dark` — `/theme`

<p align="center">
  <img src="docs/images/pinata-summary.png" alt="Piñata showing a diff, grouped tool results, a concise summary, and the compact footer" width="1000">
</p>

### Approvals and safety

- `Shift+Tab` modes: `default`, `acceptEdits`, `fullAuto`, `bypassPermissions`, saved between launches — defaults to `bypassPermissions` (OMP-style yolo)
- Catastrophic commands, shell tricks, and protected paths blocked in every mode
- `/plan` — read-only exploration until you approve

Not copied from Oh My Pi: its AST-level Bash analysis and cached per-directory grants. Piñata approximates them with pattern rules and session approvals.

### Sessions and models

- Sessions title themselves and sync the terminal tab
- `pinata sessions ls/last/open` + `/sessions` — cross-project listing with live/completed markers
- Your model pick survives restarts — `/model`, `Ctrl+P`

### Memory and peers

- Project memory: recall, retention every 4 turns, 8 `mnemopi_*` tools, local SQLite — `/memory`
- Sessions on one machine discover and message each other — `/peers`

### Providers and MCP

- Free-provider catalog, local/OpenAI-compatible providers, lazy MCP proxy

## Install

Needs Nix with flakes (`x86_64-linux`, `aarch64-linux`, `aarch64-darwin`).

```bash
git clone <repo-url> pinata && cd pinata
nix run .                     # try it
nix profile install .#pinata  # install the `pinata` command
```

Verify: `pinata --version` prints `1.9.0`; `/ping` in a session answers `pong!`. Inside your own flake, use `overlays.default` → `pkgs.pinata`.

**Uninstall:**

```bash
nix profile remove pinata
rm -rf ~/.local/state/pinata   # optional: sessions, memory, peers
```

`~/.pi/agent` is never touched — only linked.

## Documentation

- [Documentation index](docs/README.md) — Piñata vs. upstream Pi, feature by feature
- [Configuration](docs/configuration.md) — state layout, settings, footer, themes, keybindings, MCP
- [Permission modes](docs/permission-modes.md) — modes, Guardrails, Claude Code/OMP comparison, limits
- [Memory](docs/memory.md) · [Peer messaging](docs/peer-messaging.md) · [Session titles](docs/session-titles.md) · [Sessions](docs/sessions.md)

`nix develop` for the toolchain, `nix flake check` for the smoke test and the per-feature suites.

## Piñata vs. Claude Code

Piñata is Claude Code's interaction model rebuilt on the open-source Pi runtime instead of Anthropic's closed one — with a few additions Claude Code doesn't have, and a few native Claude Code systems it only approximates.

| Area | Claude Code | Piñata | Difference |
|---|---|---|---|
| Runtime & models | Proprietary Anthropic product; Claude models via subscription/API, account required | A pinned Nix distribution wrapping upstream Pi (not a fork); any model/provider — free catalog, OpenRouter, local Ollama, OpenAI-compatible | No account, no service or telemetry in the path; model quality is your choice, not Anthropic's |
| Distribution | Vendor binary, auto-updates | Reproducible Nix flake; Pi + every extension pinned to exact versions, updates are deliberate, reviewable changes (`nix flake check`) | Piñata can be frozen and audited; Claude Code moves under you |
| Transcript UI | Grouped tool cards, diffs, live thinking, status line | Borrowed via `pi-claude-code-ui`: grouped cards, themed diffs, `Thought for Ns`, one-line footer (mode/peers/branch/title/model/context/memory/tokens) | Near-identical feel — this is the point of the project |
| Permission modes | Manual / Accept Edits / Plan / Bypass (+ newer Auto, Don't Ask), native rule engine + classifiers | `default`, `acceptEdits`, `fullAuto` (Piñata-only), `bypassPermissions` — but defaults to bypass/yolo (OMP-style), Shift+Tab cycles modes | Same labels, opposite default posture; no Auto/Don't Ask equivalents — see [permission modes](docs/permission-modes.md) |
| Safety | Native permissions, sandboxing options | `pi-permissions` modes + `@aliou/pi-guardrails` pattern rules; blocks catastrophic commands and protected paths in every mode | Explicitly not a sandbox: pattern matching can miss variants, and scripts/code can bypass textual rules |
| Planning | Plan mode | `/plan` extension — read-only exploration until you approve | Equivalent concept, separate extension not core |
| Sessions | `--resume`/`--continue`, per-project | Upstream Pi resume/fork, auto-AI titles synced to the terminal tab, plus cross-project `pinata sessions ls/last/open` and `/sessions` with live-session markers | Piñata adds cross-project, scriptable session management |
| Memory | `CLAUDE.md` files (+ auto-memory) — plain, editable markdown | Automatic local SQLite project memory (Mnemopi engine from Oh My Pi): recall on first turn, retention every 4 turns, scopes project/global/tagged, 8 `mnemopi_*` tools | Machine-managed database vs. human-editable files; more automatic, less transparent |
| Peers | No built-in session-to-session messaging | Peer messaging (`/peers`, loopback broker): sessions on one machine discover and message each other | Piñata-only feature, ported from `claude-peers` |
| Diagnostics | LSP diagnostics fed to the model; no diagnostics widget in the chrome | `pi-lens` runs LSP/linters/formatters on every edit and injects findings to the agent; its widget and footer status are patched hidden by default | Similar invisibility, but Piñata's engine is heavier (structural rules, autofix, navigation tools) |
| MCP | Native MCP client | Pi's built-in MCP extension disabled; lazy proxy adapter (`pi-mcp-adapter`) starts servers on demand | Same capability, lazier startup |
| Skills / extensibility | Skills, hooks, plugins, subagents in `.claude/` | Pi skills + bundled Superpowers (15 methodology skills), TypeScript extensions, project settings in `.pi/` | Analogous ecosystems, different file layout and extension API |

The essential differences: an open, any-model stack instead of a closed vendor product; a yolo default posture instead of Manual; extension-layer pattern guardrails instead of a native permission engine (use an OS sandbox for a real boundary); and extras Claude Code lacks — peer messaging, cross-project sessions, automatic SQLite memory, and the `pi-lens` diagnostics engine. Everything else — agent loop, tools, session format, SDK — is upstream Pi, unchanged.

## Similar projects

| Project | What it is | How it differs from Piñata |
|---|---|---|
| [Oh My Pi](https://github.com/can1357/oh-my-pi) | Large Pi fork/runtime (`omp`) with IDE/LSP/MCP/memory features | Forks Pi and rebrands the runtime; Piñata wraps upstream Pi as a Nix distribution. |
| [monopi](https://github.com/ifiokjr/monopi) | One-click setup for pi-coding-agent (extensions, themes, prompts, skills) | Curated setup bundle, but not a Nix-flake, reproducible distro with the same runtime isolation. |
| [Raffo/pi-coding-agent-nix](https://github.com/Raffo/pi-coding-agent-nix), [rrvsh/pi-coding-agent-nix](https://github.com/rrvsh/pi-coding-agent-nix) | Nix flakes packaging pi-coding-agent | Package Pi; Piñata adds curated UX, safety, memory, peers, and config wiring. |

## What Piñata is not

- **Not a fork.** Pi’s tools, session format, `/resume`, `/fork`, skills, and SDK are upstream.
- **Not a hosted service.** No endpoint, account, or telemetry.
- **Not a sandbox.** Modes and Guardrails are guardrails — see [safety limitations](docs/permission-modes.md#safety-limitations).

## Credits

- [`pi-claude-code-ui`](https://github.com/FammasMaz/pi-cc-tools) — Claude Code-style transcript: grouped tool cards, diffs, live thinking
- [`pi-permissions`](https://github.com/rHedBull/pi-permissions) — Claude Code’s `Shift+Tab` permission modes
- `@aliou/pi-guardrails` — catastrophic-command analysis and protected paths
- `@narumitw/pi-plan-mode` — `/plan` read-only exploration
- `@oipsanthony/pi-session-title` — automatic session titles and terminal tab sync
- `@oh-my-pi/pi-mnemopi` — local SQLite project memory engine
- `claude-peers` — peer messaging model, ported to Pi
- `pi-free` — free-provider catalog
- `pi-mcp-adapter` — lazy MCP proxy
- **Claude Code** — interaction model and status-line reference
- **Oh My Pi** — approval ergonomics and memory-engine reference
- **Pi** — upstream agent loop, tools, session format, palette, and SDK
