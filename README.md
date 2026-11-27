# Piñata 🥧📦

**A Claude Code-inspired Pi distribution.**

Piñata is an opinionated Pi distribution with Claude Code’s look and feel—and extra batteries included. It pairs familiar visual language and interaction patterns with planning, permissions, tool use, memory, and session continuity—while keeping Pi itself open and extensible.

A ready-to-run Pi setup for coding, planning, and remembering context.

<p align="center">
  <img src="docs/images/pinata-thinking.png" alt="Piñata showing live thinking, tool progress, and compact footer" width="1000">
</p>

## What’s inside

- Claude-style dark theme with grouped tool cards, syntax-highlighted output, and diff rendering
- Tomorrow Night default theme ported from the pre-0.13 default palette, plus the Claude Code-inspired palette
- Compact footer with permission mode, peers, location, session title, model, context, token usage, and memory status
- Automatic session titles with configurable footer placement and terminal-title sync
- Live thinking display plus spinner and privacy controls
- Piñata startup notification and mascot header
- Shell guardrails, fullAuto permissions by default, and Shift+Tab mode switching
- Plan mode for read-only exploration before implementation
- Claude Code-style model defaults: the model you pick becomes the default for new sessions
- Mnemopi-powered project memory with automatic turn capture/recall, SQLite FTS5, and no cloud service
- Local peer discovery and messaging between Piñata sessions
- Bundled free-provider catalog, OpenAI-compatible/local providers, and an MCP adapter
- Custom keybindings, `/theme` selection, and lightweight diagnostics

## Documentation

- [Documentation index](docs/README.md) — how Piñata differs from upstream Pi, and where to read the details
- [Configuration](docs/configuration.md) — state layout, settings, environment variables, themes, keybindings, MCP, bundled extensions
- [Permission modes](docs/permission-modes.md) — approval modes, Guardrails, safe `/tmp` cleanup, safety limits
- [Memory](docs/memory.md) — Mnemopi recall/retention, scopes, settings, storage, clearing
- [Peer messaging](docs/peer-messaging.md) — local broker, commands, delivery semantics, troubleshooting
- [Session titles](docs/session-titles.md) — generation, precedence, footer placement, terminal-title sync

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

## Model defaults

Picking a model sticks, like Claude Code. `Enter` in `/model` (or cycling with `Ctrl+P`) records the pick in `extensions/model-default.json`, and the next launch re-applies it at session start — so you start with the model you last chose. An explicit `--model`/`-m` still wins for that launch.

```text
/persist-model            status: session model, saved default, config path
/persist-model off        stop recording and re-applying picks
/persist-model on         resume, saving the current model
/persist-model reset      forget the saved model; the template default wins
```

## Themes

The default theme is `tomorrow-night`, a port of the pre-0.13 Pi default palette. The Claude Code-inspired palette ships as `claude-code-dark`.

Run `/theme` to pick from the installed themes, or name one directly:

```text
/theme
/theme claude-code-dark
```

Launch with a theme for one session instead of writing it to settings:

```bash
nix run .#pinata -- --use-theme claude-code-dark
```

`/theme` writes the selection to the generated settings file, which Piñata recreates on the next launch. To keep a theme across launches, set it in project-local `.pi/settings.json` (`{"theme": "claude-code-dark"}`), or use `--use-theme`. See [Configuration](docs/configuration.md#themes).

## Session titles

Piñata automatically generates a concise session title after the first completed exchange using the active model. The title is saved as the Pi session name and synchronized to the terminal tab/window title. Manual `/name` values take precedence.

Use `/session-title` to regenerate it or `/session-title status` to inspect the current title and model.

Piñata ships defaults in `pi/pi-session-title.json` (installed as `${PI_CODING_AGENT_DIR}/pi-session-title.json`): `thinkingLevel: "minimal"` and `maxTokens: 1024`. The upstream 40-token default truncates reasoning models mid-thought, which yields no title at all. Piñata patches `@oipsanthony/pi-session-title` 0.3.5 to forward the Pi session id (`x-opencode-session`) and to route requests through Pi's provider-aware `ModelRegistry.streamSimple()`, so custom provider APIs such as `opencode-dynamic` work with the active model.

The compact footer shows the title on the left by default. Run `/compact-footer` with no arguments to toggle the compact footer off and back to Pi's default three-row footer. Change the title position for the current session:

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

Accepted values are `left`, `right`, and `hidden`. The footer also carries the peer count on the left and the memory status on the right; see [Configuration](docs/configuration.md#footer) for the full layout.

See [Session titles](docs/session-titles.md) for generation, precedence, configuration, terminal-title sync, Claude Code comparison, and limitations.

## Your data

Piñata keeps mutable state separate from the immutable package:

```text
${XDG_STATE_HOME:-$HOME/.local/state}/pinata/agent/
  auth.json              credentials
  sessions/              Pi session JSONL files
  trust.json             project trust decisions
  settings.json          rendered from the packaged template on every launch
  keybindings.json       copied from the packaged default on every launch
  models.json            copied from the packaged default on every launch
  mcp.json               rendered from the packaged template on every launch
  mcp-adapter.json       copied from the packaged default on every launch
  pi-session-title.json  copied from the packaged default on every launch
  extensions/            extension code symlinked into the Nix store;
                         extension *.json config is writable and preserved
  peers/                 symlink to the packaged peer broker
  themes/                symlink to the packaged themes
  peers.sqlite           peer broker database, plus peers.sqlite.token
  mnemopi/               Mnemopi memory databases
```

Choose another location when needed:

```bash
PINATA_STATE_DIR=/path/to/state nix run . --
```

On first launch, Piñata links existing credentials, sessions, and trust data from `~/.pi/agent` (override with `PINATA_LEGACY_AGENT_DIR`). Credentials are never copied into the repository or Nix store, and memory persists across launches and updates.

Because the files listed as rendered or copied above are recreated from the package on every start, lasting customization belongs in project-local `.pi/settings.json` (see [Configuration](docs/configuration.md#settings)), which Pi loads on top of the agent directory. Changes to packaged defaults such as `pi/models.json`, `pi/keybindings.json`, or `pi/settings.json.template` require a checkout or fork of the flake.

Mnemopi runs as a pinned Bun sidecar with its data under `~/.local/state/pinata/agent/mnemopi/`. Piñata recalls project memory on the first turn, persists that recall for resume/fork, re-injects the active memory block into each model call, retains captured turns every four completed turns, and flushes an unfinished tail on shutdown.

Use `/memory view|stats|diagnose|queue|sync|clear` (`/mnemopi` is an alias, `reset` is an alias for `clear`) or the `mnemopi_recall`, `mnemopi_remember`, `mnemopi_learn`, `mnemopi_read`, `mnemopi_edit`, `mnemopi_forget`, `mnemopi_reflect`, and `mnemopi_stats` tools.

Project-local configuration lives in `.pi/settings.json`:

```json
{
  "pinataMnemopi": {
    "enabled": true,
    "retainEveryTurns": 4,
    "recallLimit": 8,
    "maxCharacters": 12000,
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

`scope` accepts `project`, `global`, or `tagged` (project writes plus global recall). An empty `models` list uses the active Pi model; configured models are tried in order (at most three are kept), then the active model is used as a fallback. `relevance` accepts `off`, `auto`, or `on` and adds a model call that filters recalled memories. `retainEveryTurns`, `recallLimit`, and `maxCharacters` are clamped to at least 1, 1, and 1000. Set `enabled` to `false` to disable memory. Settings are read at session start, so restart after changing them.

Optional OpenAI-compatible embeddings are enabled by setting both a base URL and a model name:

```bash
export PINATA_MNEMOPI_EMBEDDING_BASE_URL=https://api.openai.com/v1
export PINATA_MNEMOPI_EMBEDDING_MODEL=text-embedding-3-small
export PINATA_MNEMOPI_EMBEDDING_API_KEY=...
```

Without `PINATA_MNEMOPI_EMBEDDING_BASE_URL` and `PINATA_MNEMOPI_EMBEDDING_MODEL`, memory stays FTS-only.

Memory is stored as plaintext SQLite under the state directory. Redaction removes private blocks and common token formats before anything is retained, but it is pattern-based, not a guarantee. Do not store secrets in memory.

Clear memory explicitly by scope:

```text
/memory clear            # current project only
/memory clear global     # shared bank used by every project
/memory clear all        # both, after a second confirmation
```

`/memory clear` never touches the global bank unless `global` or `all` is named. Each bank is a separate SQLite database, and clearing removes that bank's database file.

See [Memory](docs/memory.md) for retention cadence, scopes, tool reference, and troubleshooting.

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

The broker stores its SQLite database and private token beneath the Piñata state directory and uses Git's common directory so repository scope works across worktrees. The port is derived from the state path (`7898`–`8409`), so separate `PINATA_STATE_DIR` trees get separate brokers; override with `PINATA_PEERS_PORT`. `/peers status` shows the port in use, plus this session's id, name, summary, working directory, and repository key.

Delivery is **at-least-once**: inbound messages are acknowledged after the turn settles, so a crash between delivery and settlement can redeliver. Retries back off exponentially, capped at 60 seconds, and a message is dead-lettered after 10 attempts. A peer that stops heartbeating is dropped after 45 seconds. Messages are capped at 32,000 characters; delivered and dead messages are pruned after a day, undelivered ones after a week. `PINATA_PEERS_MAX_ATTEMPTS` and `PINATA_PEERS_BACKOFF_CAP` tune the retry budget.

The broker binds to loopback, requires a shared token, and gives every session a private secret for heartbeat, polling, acknowledgments, renames, and unregistering. Peer messages are stored as plaintext SQLite, and machine-scope discovery exposes each peer's working directory, repository path, and summary to other sessions of the same user.

Stop the broker with `/peers broker stop` (it asks for confirmation and reports how many sessions are affected); it restarts automatically when a session next needs it.

Peer messages are untrusted input. The broker is local-only and authenticated, but it is not an OS sandbox or permission relay.

See [Peer messaging](docs/peer-messaging.md) for the broker protocol, delivery guarantees, environment variables, and troubleshooting.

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

The overlay provides `pkgs.pinata` plus individual package outputs: `pinata-core` (the pinned Pi runtime), `pinata-extension-deps` (pinned npm extensions), `pinata-ui` (the Claude Code-style TUI), and `pinata-permissions`. Direct access is also available:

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

The smoke test launches `pinata` with an isolated home and verifies package resolution, generated configuration, extension loading, resource-symlink refreshes across updates, and the Mnemopi sidecar end to end. The remaining checks cover the compact footer, session titles, peer broker and messaging, Mnemopi core behavior, themes, startup message, and the `/tmp` deletion policies.
