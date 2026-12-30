# <img src="docs/images/pinata-logo.png" alt="Piñata" width="44"> Piñata

**Claude Code’s workflow, your choice of model, and the batteries it never shipped.**

<p align="center">
  <img src="docs/images/pinata-transcript.png" alt="Piñata running a coding task: grouped tool cards, an edit diff, and the compact footer" width="1000">
</p>

## What is Piñata?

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

<p align="center">
  <img src="docs/images/pinata-summary.png" alt="Piñata showing a diff, grouped tool results, a concise summary, and the compact footer" width="1000">
</p>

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

## Additional Documentation

- [Documentation index](docs/README.md) — Piñata vs. upstream Pi, feature by feature
- [Configuration](docs/configuration.md) — state layout, settings, footer, themes, keybindings, MCP
- [Permission modes](docs/permission-modes.md) — modes, Guardrails, Claude Code/OMP comparison, limits
- [Memory](docs/memory.md) · [Peer messaging](docs/peer-messaging.md) · [Session titles](docs/session-titles.md) · [Sessions](docs/sessions.md)

`nix develop` for the toolchain, `nix flake check` for the smoke test and the per-feature suites.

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

## Piñata vs. Claude Code

Piñata is Claude Code's interaction model rebuilt on the open-source Pi runtime instead of Anthropic's closed one — with a few additions Claude Code doesn't have, and a few native Claude Code systems it only approximates.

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

