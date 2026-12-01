# Piñata 🥧📦

```
                /\
               /  \
          /\  /    \  /\
         /  \/------\/  \
         \  /\      /\  /
          \/  \    /  \/
               \  /
                \/
                 |
                 *
```

**Claude Code’s workflow, your choice of model, and the batteries it never shipped.**

<p align="center">
  <img src="docs/images/pinata-thinking.png" alt="Piñata showing live thinking, tool progress, and compact footer" width="1000">
</p>

## What Piñata is

A terminal coding agent that feels like Claude Code but runs on any model. It is a pinned distribution of [Pi](https://pi.dev): upstream Pi’s agent loop and tools, wrapped in Claude Code’s interaction model, plus memory and peer sessions that Claude Code doesn’t have.

It installs as `pinata`, not `pi`, keeps its own state directory, links your existing `~/.pi/agent` credentials on first launch, and has no account, telemetry, or service in the path.

## What’s inside

Design references are **Claude Code** (interaction model) and **Oh My Pi** (approval ergonomics, memory engine). Every item names the upstream it comes from — little here is invented; the glue around it is.

### Interface

| What you get | Where it comes from |
|---|---|
| Grouped tool cards, syntax-highlighted args, real diffs, live thinking with `Thought for Ns` | `pi-claude-code-ui` (pi-cc-tools), Claude Code’s transcript |
| One-line footer: mode, peers, branch, title, model, context, memory, tokens — `/compact-footer` | Claude Code’s status line, `compact-footer.ts` |
| `tomorrow-night` (default) and `claude-code-dark` — `/theme` | Pi’s pre-0.13 palette; Claude Code’s palette |

### Approvals and safety

| What you get | Where it comes from |
|---|---|
| `Shift+Tab` modes: `default`, `acceptEdits`, `fullAuto`, `bypassPermissions`, saved between launches | Claude Code’s modes via `pi-permissions`, defaulting to `bypassPermissions` (OMP-style yolo) |
| Catastrophic commands, shell tricks, and protected paths blocked in every mode | `@aliou/pi-guardrails` |
| `/plan` — read-only exploration until you approve | `@narumitw/pi-plan-mode`, Claude Code’s Plan mode |

Not copied from Oh My Pi: its AST-level Bash analysis and cached per-directory grants. Piñata approximates them with pattern rules and session approvals.

### Sessions and models

| What you get | Where it comes from |
|---|---|
| Sessions title themselves and sync the terminal tab | `@oipsanthony/pi-session-title`, like Claude Code |
| Your model pick survives restarts — `/model`, `Ctrl+P` | Claude Code behavior, `persist-model-default.ts` |

### Memory and peers

| What you get | Where it comes from |
|---|---|
| Project memory: recall, retention every 4 turns, 8 `mnemopi_*` tools, local SQLite — `/memory` | `@oh-my-pi/pi-mnemopi` engine, wired up by our bridge and retention hooks |
| Sessions on one machine discover and message each other — `/peers` | `claude-peers`, ported to Pi |

### Providers and MCP

| What you get | Where it comes from |
|---|---|
| Free-provider catalog, local/OpenAI-compatible providers, lazy MCP proxy | `pi-free`, `pi-mcp-adapter` |

## Install

Needs Nix with flakes (`x86_64-linux`, `aarch64-linux`, `aarch64-darwin`).

```bash
git clone <repo-url> pinata && cd pinata
nix run .                     # try it
nix profile install .#pinata  # install the `pinata` command
```

Verify: `pinata --version` prints `1.6.1`; `/ping` in a session answers `pong!`. Inside your own flake, use `overlays.default` → `pkgs.pinata`.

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
- [Memory](docs/memory.md) · [Peer messaging](docs/peer-messaging.md) · [Session titles](docs/session-titles.md)

`nix develop` for the toolchain, `nix flake check` for the smoke test and the per-feature suites.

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
