# <img src="docs/images/pinata-logo.png" alt="Piñata" width="44"> Piñata

**Pi, with Claude Code’s interface and batteries included.**

<p align="center">
  <img src="docs/images/pinata-transcript.png" alt="Piñata running a coding task: grouped tool cards, an edit diff, and the compact footer" width="1000">
</p>

## What is Piñata?

Piñata is a distribution of [Pi](https://pi.dev) that makes Pi feel like Claude Code: Claude-style tool cards, diffs, footer, and permission modes, plus project memory and session-to-session messaging. It installs as `pinata`, not `pi`, and leaves `~/.pi/agent` untouched — credentials are linked on first launch, with no account, telemetry, or service in the path.

**Batteries included** (numbered as in the screenshot below):

1. **Bundled methodology skills** — Superpowers skills load automatically; `pi-lens` diagnostics run on every edit.
2. **Grouped tool cards** — Claude Code-style transcript with live thinking and a one-line footer.
3. **Inline edit diffs** — syntax-highlighted diffs right in the transcript.
4. **Automatic session titles** — cross-project sessions via `pinata sessions` and `/sessions`.
5. **Permission modes** — `Shift+Tab` modes, Guardrails, and `/plan`.
6. **Local project memory** — SQLite-backed Mnemopi memory via `/memory`.
7. **Peer messaging** — sessions message each other via `/peers`.

Also included: sticky model selection (`/model`, `Ctrl+P`) and free-provider catalog; lazy MCP proxy; `tomorrow-night` and `claude-code-dark` themes.

<p align="center">
  <img src="docs/images/pinata-batteries.png" alt="Annotated Piñata screenshot highlighting bundled skills, grouped tool cards, inline diffs, session titles, permission modes, project memory, and peer messaging" width="1000">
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

> **Note:** Piñata is not a fork — Pi’s tools, session format, `/resume`, `/fork`, skills, and SDK are upstream. It is not a hosted service (no endpoint, account, or telemetry) and not a sandbox — modes and Guardrails are guardrails; see [safety limitations](docs/permission-modes.md#safety-limitations).

