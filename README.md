# Piñata 🥧📦

**Claude Code’s workflow, your choice of model, and the batteries it never shipped.**

<p align="center">
  <img src="docs/images/pinata-thinking.png" alt="Piñata showing live thinking, tool progress, and compact footer" width="1000">
</p>

## What Piñata is

Piñata is a terminal coding agent that feels like Claude Code but runs on whatever model you want. It gives you the same interaction muscle memory — `Shift+Tab` for approval modes, grouped tool cards, diffs, live thinking, a one-line status footer — and then adds what Claude Code never shipped: memory that survives restarts, sessions that message each other, self-naming sessions, and a plan mode that actually blocks changes until you approve them.

Under the hood it is a ready-to-run distribution of [Pi](https://pi.dev): Pi’s agent loop, tools, session format, and SDK stay unmodified upstream, and Piñata pins exact versions and packages the experience around them. It installs as `pinata`, never as a replacement `pi`, keeps its own state directory, and links your existing credentials, sessions, and trust decisions on first launch. No account, no telemetry, no service between you and the model.

## What’s inside

**A Claude Code interface, not a lookalike theme.** Tool calls render as grouped cards with syntax-highlighted arguments and results, diffs render as diffs, and reasoning is hidden from the raw transcript in favor of Claude-style live thinking with `Thought for Ns` summaries. The footer collapses Pi’s three rows into one: permission mode, peers, branch, title, model, context, memory, tokens. `/cc-tools`, `/cc-spinner`, and `/cc-theme` control the presentation.

**Approvals that match how you work.** Four Claude-style modes — `default`, `acceptEdits`, `fullAuto` (the default), `bypassPermissions` — cycled with `Shift+Tab`, with an independent Guardrails layer that keeps catastrophic commands, shell tricks, and protected paths (`~/.ssh`, cloud credentials, shell profiles, Pi credentials) blocked in every mode. Recursive deletion beneath `/tmp` is disposable cleanup, not a prompt. Your choice sticks: the mode is written back to config, so the next launch starts where you left off.

**Plan before you build.** `/plan` gives you read-only exploration that blocks writes, edits, and unsafe shell forms until you approve a plan, then hands off to implementation.

**Memory that outlives the session.** Project memory runs locally on Mnemopi: relevant memories are recalled on the first turn, retained every four settled turns, re-injected so the prompt prefix stays stable, and flushed on exit. Local SQLite with full-text search, no cloud service, optional embeddings. `/memory view|stats|diagnose|queue|sync|clear`, plus eight `mnemopi_*` tools the model can call itself, across `project`, `global`, and `tagged` scopes.

**Sessions that can talk to each other.** Two Piñata sessions on the same machine find each other through a token-authenticated loopback broker and exchange messages — a planning session and an implementing one, or two worktrees of the same repo. Sessions get Docker-style names; `/peers` filters by `directory`, `repo`, `machine`, or `all`; delivery is at-least-once with backoff, dead-lettering, and pruning.

**Your last choice sticks.** Sessions name themselves after the first exchange and keep the terminal tab in sync. The model you pick with `/model` or `Ctrl+P` is restored next launch. `/theme` switches between `tomorrow-night` (default), `claude-code-dark`, and the packaged palettes.

**Any model, including free and local ones.** A bundled free-provider catalog (`/free-providers`, `/toggle-<provider>`), example OpenAI-compatible and local `ollama` providers, and an MCP proxy adapter with lazy server startup in place of Pi’s default MCP extension. Subscription, API key, local model, or free provider — the workflow is the same.

**Pinned, private, and portable.** Pi and every bundled extension are pinned to exact versions, telemetry and update checks are off, memory and broker state are local SQLite, and credentials are never copied into the repository or the Nix store.

Common tasks:

| Command | What it does |
|---|---|
| `/model` | Pick a model; it becomes your default |
| `/permissions` | Pick an approval mode (or `Shift+Tab`) |
| `/plan` | Read-only exploration, then implement |
| `/memory view` | See what this project remembers |
| `/peers` | List and message other sessions |
| `/session-title` | Regenerate this session’s title |
| `/theme` | Switch palette |

## Install

One prerequisite: Nix with flakes, on `x86_64-linux`, `aarch64-linux`, or `aarch64-darwin`. Node, Pi, extensions, and ripgrep come from the flake.

```bash
git clone <repo-url> pinata
cd pinata

nix run .                     # try it without installing anything
nix profile install .#pinata  # or install the `pinata` command for good
```

**Verify it works.** `pinata --version` prints `1.6.1`. Inside a session, `/ping` answers `pong!` — that proves the extensions loaded. (Print mode `-p` does not render notifications, so run `/ping` interactively.)

Once the repository is hosted, the same works from a flake URL: `nix profile install github:ORG/pinata`. To use it inside your own flake, the overlay exposes `pkgs.pinata`:

```nix
inputs.pinata = { url = "github:ORG/pinata"; inputs.nixpkgs.follows = "nixpkgs"; };

# overlays = [ pinata.overlays.default ];  →  packages = [ pkgs.pinata ];
```

**Uninstall.** The package is one profile entry; everything else is plain files.

```bash
nix profile remove pinata
rm -rf ~/.local/state/pinata   # optional: sessions, memory, peer state
```

Your `~/.pi/agent` credentials and sessions are untouched — Piñata only linked them.

## Documentation

- [Documentation index](docs/README.md) — how Piñata differs from upstream Pi, and where to read the details
- [Configuration](docs/configuration.md) — state layout, settings, environment variables, footer, themes, keybindings, MCP, bundled extensions
- [Permission modes](docs/permission-modes.md) — approval modes, Guardrails, safe `/tmp` cleanup, safety limits
- [Memory](docs/memory.md) — recall and retention, scopes, settings, storage, clearing
- [Peer messaging](docs/peer-messaging.md) — local broker, commands, delivery semantics, troubleshooting
- [Session titles](docs/session-titles.md) — generation, precedence, footer placement, terminal-title sync

Working from a checkout, everything lives in a few predictable places:

```text
pinata/
├── flake.nix            # packages, overlay, apps, checks
├── nix/
│   ├── packages/        # pinned Pi runtime, extensions, UI, permissions, Mnemopi
│   └── pi-wrapper.sh    # the `pinata` launcher: state setup, extension overlay
├── pi/
│   ├── extensions/      # bundled Piñata extensions (memory, peers, footer, theme)
│   ├── settings.json.template   # packaged defaults, rendered on each launch
│   └── extensions/*.json        # approval + guardrail policy, writable copies
├── patches/             # patches applied to pinned upstream packages
├── themes/              # tomorrow-night and claude-code-dark
├── checks/              # node:test suites behind `nix flake check`
└── docs/                # the documentation in this list
```

`nix develop` gives you the toolchain; `nix flake check` runs the smoke test plus the footer, session-title, peer, memory, theme, permission, and `/tmp` deletion checks.

**If something looks off:**

| Symptom | Fix |
|---|---|
| `pinata: command not found` | The profile entry is missing: `nix profile install .#pinata`, or use `nix run .` |
| Extensions do not load | Inside a session, `/ping` answers `pong!`; then `/reload` and check the startup listing |
| A setting keeps reverting | It was written to a packaged file that is recreated on launch; move it to project `.pi/settings.json` |
| Want a clean slate | `PINATA_STATE_DIR=/tmp/pinata-test pinata`, or remove `~/.local/state/pinata` |

## What Piñata is not

- **Not a fork.** Pi’s agent loop, tools, session format, `/resume`, `/fork`, skills, and SDK/RPC interfaces are upstream behavior.
- **Not a hosted service.** There is no Piñata endpoint, account, or telemetry; update checks and install telemetry are disabled.
- **Not a sandbox.** Approval modes and Guardrails are guardrails. For a hard boundary, use Landlock, Bubblewrap, a container, or a dedicated account — see [safety limitations](docs/permission-modes.md#safety-limitations).
