# Piñata 🥧📦

**A Claude Code-inspired Pi distribution.**

Piñata is an opinionated Pi distribution with Claude Code’s look and feel—and extra batteries included. It pairs familiar visual language and interaction patterns with planning, permissions, tool use, memory, and session continuity—while keeping Pi itself open and extensible.

A ready-to-run Pi setup for coding, planning, and remembering context.

<p align="center">
  <img src="docs/images/pinata-thinking.png" alt="Piñata showing live thinking, tool progress, and compact footer" width="1000">
</p>

## What’s inside

- Claude-style dark theme with grouped tool cards, syntax-highlighted output, and diff rendering
- Tomorrow Night theme ported from the pre-0.13 default palette
- Compact footer with permission mode, location, session title, model, context, and token usage
- Automatic session titles with configurable footer placement and terminal-title sync
- Live thinking display plus spinner and privacy controls
- Piñata startup notification and mascot header
- Shell guardrails, fullAuto permissions by default, and Shift+Tab mode switching
- Plan mode for read-only exploration before implementation
- Mnemopi-powered project memory with automatic turn capture/recall, SQLite FTS5, and no cloud service
- Local peer discovery and messaging between Piñata sessions
- Superpowers methodology skills for brainstorming, TDD, debugging, planning, and review
- Flexible provider routing, OpenAI-compatible/local providers, and MCP support
- Custom keybindings, `/theme` selection, and lightweight diagnostics

## Quick start

```bash
nix develop
nix run .
```

Check the bundled Pi version:

```bash
nix run . -- --version
```

Launch a specific package explicitly:

```bash
nix run .#pinata
```

Or install the dedicated command without shadowing your existing `pi`:

```bash
nix profile install .#pinata
pinata --version
```

Piñata installs a `pinata` executable, not a replacement `pi` executable.

Permissions default to `fullAuto`: file edits and normal Bash commands run without prompting, while dangerous commands still require confirmation. Recursive deletion beneath `/tmp` is treated as disposable temporary cleanup; deleting `/tmp` itself, system paths, home directories, or paths escaping through `..` remains protected.

See [Permission modes](docs/permission-modes.md) for the full mode breakdown, Claude Code/OMP comparison, configuration, and safety limitations.

## Themes

The default theme is `tomorrow-night`. The Claude Code-inspired palette remains available as `claude-code-dark`.

Switch to the Claude Code-inspired theme:

```text
/theme claude-code-dark
```

Or launch with a theme for one session:

```bash
nix run .#pinata -- --use-theme claude-code-dark
```

## Session titles

Piñata automatically generates a concise session title after the first completed exchange using the active model. The title is saved as the Pi session name and synchronized to the terminal tab/window title. Manual `/name` values take precedence.

Use `/session-title` to regenerate it or `/session-title status` to inspect the current title and model.

Piñata ships defaults in `pi/pi-session-title.json` (installed as `${PI_CODING_AGENT_DIR}/pi-session-title.json`): `thinkingLevel: "minimal"` and `maxTokens: 1024`. The upstream 40-token default truncates reasoning models mid-thought, which yields no title at all. Piñata also patches `@oipsanthony/pi-session-title` 0.3.5 to forward the Pi session id, because OpenCode-compatible providers reject title requests without `x-opencode-session` (`400 MissingSessionID`).

The compact footer shows the title on the left by default. Change it for the current session:

```text
/compact-footer title right
/compact-footer title hidden
/compact-footer title left
```

Run `/compact-footer title` to choose interactively. To make the position persistent, set it in project-local `.pi/settings.json`:

```json
{
  "pinataFooter": {
    "sessionTitlePosition": "right"
  }
}
```

Accepted values are `left`, `right`, and `hidden`.

See [Session titles](docs/session-titles.md) for generation, precedence, configuration, terminal-title sync, Claude Code comparison, and limitations.

## Superpowers

Piñata pins [obra/superpowers](https://github.com/obra/superpowers) via the `@tsubus/pi-superpowers` npm release and loads it as a Pi package. Its bootstrap is injected automatically at session startup and after compaction, and its skills are discovered through Pi's native skill system.

Use `/skill:using-superpowers` to inspect the bootstrap, or invoke other skills such as `/skill:brainstorming`, `/skill:test-driven-development`, `/skill:systematic-debugging`, and `/skill:writing-plans`.

Superpowers' subagent and task-list workflows require companion tools; Piñata does not bundle those tools.

## Your data

Piñata keeps mutable state separate from the immutable package:

```text
${XDG_STATE_HOME:-$HOME/.local/state}/pinata/agent/
```

Choose another location when needed:

```bash
PINATA_STATE_DIR=/path/to/state nix run . --
```

On first launch, Piñata can link existing credentials, sessions, and trust data from `~/.pi/agent`. Credentials are never copied into the repository or Nix store, and memory persists across launches and updates.

Mnemopi runs as a pinned Bun sidecar under `~/.local/state/pinata/agent/mnemopi/`. Piñata recalls project memory on the first turn, persists that recall for resume/fork, re-injects the active memory block into each model call, retains captured turns every four completed turns, and flushes an unfinished tail on shutdown.

Use `/memory view|stats|diagnose|queue|sync|clear` or the `mnemopi_recall`, `mnemopi_remember`, `mnemopi_learn`, `mnemopi_read`, `mnemopi_edit`, `mnemopi_forget`, `mnemopi_reflect`, and `mnemopi_stats` tools.

Project-local configuration lives in `.pi/settings.json`:

```json
{
  "pinataMnemopi": {
    "enabled": true,
    "retainEveryTurns": 4,
    "scope": "project",
    "models": ["opencode-go/hungerg-free"],
    "extract": true,
    "relevance": "off",
    "polyphonicRecall": false,
    "enhancedRecall": false,
    "proactiveLinking": false
  }
}
```

`scope` accepts `project`, `global`, or `tagged` (project writes plus global recall). An empty `models` list uses the active Pi model; configured models are tried in order, then the active model is used as a fallback. Set `enabled` to `false` to disable memory. Settings are read at session start, so restart after changing them.

Optional OpenAI-compatible embeddings can be enabled through environment variables:

```bash
export PINATA_MNEMOPI_EMBEDDING_BASE_URL=https://api.openai.com/v1
export PINATA_MNEMOPI_EMBEDDING_MODEL=text-embedding-3-small
export PINATA_MNEMOPI_EMBEDDING_API_KEY=...
```

Without those variables, memory stays FTS-only.

Memory is stored as plaintext SQLite under the state directory. Redaction removes private blocks and common token formats before anything is retained, but it is pattern-based, not a guarantee. Do not store secrets in memory.

Clear memory explicitly by scope:

```text
/memory clear            # current project only
/memory clear global     # shared bank used by every project
/memory clear all        # both, after a second confirmation
```

`/memory clear` never touches the global bank unless `global` or `all` is named.

## Peer messaging

Piñata sessions on the same machine can discover each other and exchange messages through a localhost broker. Start two Piñata sessions in different terminals, then use:

```text
/peers
/peers all
/peers machine
/peers directory
/peers repo
/peers status
/peers send <name-or-id> <message>
/peers name <name>
/peers summary <text>
/peers broker stop
```

The model can also use `list_peers`, `send_message`, `set_name`, `set_summary`, and `check_messages`. Peers receive Docker-style names such as `pinata-pts6`; rename one with `/peers name poker-engine`, then send with `/peers send poker-engine "status?"`. `/peers` excludes the current session; `/peers all` includes it. Inbound messages are delivered into the active session and acknowledged only after delivery.

The broker stores its SQLite database and private token beneath the Piñata state directory and uses Git's common directory so repository scope works across worktrees. The port is derived from that state path (base `7898`), so separate `PINATA_STATE_DIR` trees get separate brokers; override with `PINATA_PEERS_PORT`. `/peers status` shows the port in use.

Delivery is **at-least-once**: inbound messages are acknowledged after the turn settles, so a crash between delivery and settlement can redeliver. Retries back off and are dead-lettered after repeated failures.

The broker binds to loopback, requires a shared token, and gives every session a private secret for heartbeat, polling, acknowledgments, renames, and unregistering. Peer messages are stored as plaintext SQLite, and machine-scope discovery exposes each peer's working directory, repository path, and summary to other sessions of the same user.

Stop the broker with `/peers broker stop` (it asks for confirmation and reports how many sessions are affected); it restarts automatically when a session next needs it.

Peer messages are untrusted input. The broker is local-only and authenticated, but it is not an OS sandbox or permission relay.

## Use Piñata in your own flake

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    pinata = {
      url = "github:YOUR_ORG/pinata";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { nixpkgs, pinata, ... }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs {
        inherit system;
        overlays = [ pinata.overlays.default ];
      };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.pinata ];
      };
    };
}
```

The overlay provides `pkgs.pinata` plus individual package outputs. Direct access is also available:

```nix
pinata.packages.${system}.pinata
pinata.apps.${system}.default
```

## Requirements

- Nix with the `nix-command` and `flakes` experimental features enabled
- One of:
  - `x86_64-linux`
  - `aarch64-linux`
  - `aarch64-darwin`

Node, Pi, extensions, ripgrep, and runtime dependencies are supplied by the flake.

## Development

```bash
nix flake check
nix develop
```

The smoke test launches `pinata` with an isolated home and verifies package resolution, generated configuration, extension loading, and resource-symlink refreshes across updates.
