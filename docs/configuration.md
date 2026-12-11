# Piñata configuration

> **Scope:** where Piñata keeps state, which files it owns, the settings and environment variables it ships, and how to customize behaviour without forking the flake. Approval behavior has its own page: [Permission modes](permission-modes.md). Memory settings: [Memory](memory.md).

## Design in one paragraph

The Nix package is immutable. Everything writable lives in a state directory, and Piñata renders its defaults into that state directory on each launch. Extension code is symlinked from the store, while extension JSON configuration is seeded once and then preserved so extensions can migrate or rewrite it. Project-local `.pi/settings.json` loads on top of the agent directory, which is where lasting customization belongs.

## State directory

```text
${PINATA_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/pinata}
└── agent/                          # PI_CODING_AGENT_DIR
    ├── auth.json                   # credentials (linked from ~/.pi/agent when absent)
    ├── sessions/                   # Pi session JSONL (linked from ~/.pi/agent when absent)
    ├── trust.json                  # project trust decisions (linked likewise)
    ├── settings.json               # rendered from pi/settings.json.template on every launch
    ├── keybindings.json            # copied from pi/keybindings.json on every launch
    ├── models.json                 # copied from pi/models.json on every launch
    ├── mcp.json                    # rendered from pi/mcp.json.template on every launch
    ├── mcp-adapter.json            # copied from pi/mcp-adapter.json on every launch
    ├── pi-session-title.json       # copied from pi/pi-session-title.json on every launch
    ├── extensions/                 # code symlinked into the store, *.json config writable
    ├── peers -> <store>/pi/peers   # symlink to the packaged peer broker
    ├── themes -> <store>/themes    # symlink to the packaged themes
    ├── peers.sqlite                # peer broker database
    ├── peers.sqlite.token          # peer broker shared token
    └── mnemopi/                    # Mnemopi data: banks/<bank>/mnemopi.db
```

| Behaviour | Files |
|---|---|
| Rendered from a template on each launch | `settings.json`, `mcp.json` |
| Copied from the package default on each launch | `keybindings.json`, `models.json`, `mcp-adapter.json`, `pi-session-title.json` |
| Seeded once, then preserved | `extensions/*.json` (Guardrails, Permissions, model default) |
| Symlinked from the package | `extensions/*.ts`, `peers/`, `themes/` |
| User data, never touched | `auth.json`, `sessions/`, `trust.json`, `peers.sqlite`, `mnemopi/` |

Because the rendered and copied files are recreated on every start, edits to them are not durable. Pi loads project `.pi/settings.json` after the agent directory and project values win, so put lasting settings there.

### Environment variables

| Variable | Effect |
|---|---|
| `PINATA_STATE_DIR` | State root. Defaults to `${XDG_STATE_HOME:-$HOME/.local/state}/pinata`. |
| `PINATA_LEGACY_AGENT_DIR` | Legacy agent directory linked from on first launch. Defaults to `~/.pi/agent`. |
| `PI_WDIR_STATE_DIR`, `PI_WDIR_LEGACY_AGENT_DIR` | Older aliases of the two variables above. |
| `PINATA_MNEMOPI_DIR` | Mnemopi data directory. Defaults to `<agent-dir>/mnemopi`. |
| `PINATA_MNEMOPI_EMBEDDING_BASE_URL`, `_MODEL`, `_API_KEY` | OpenAI-compatible embeddings; see [Memory](memory.md#embeddings). |
| `PINATA_PEERS_DB` | Peer broker SQLite path. Defaults to `<agent-dir>/peers.sqlite`. |
| `PINATA_PEERS_PORT` | Peer broker port. Defaults to a hash of the database path in `7898`–`8409`. |
| `PINATA_PEERS_BROKER` | Broker script path. Defaults to the packaged `pi/peers/broker.mjs`. |
| `PINATA_PEERS_MAX_ATTEMPTS`, `PINATA_PEERS_BACKOFF_CAP` | Peer delivery retry budget. Defaults: 10 attempts, 60-second cap. |
| `PI_SKIP_VERSION_CHECK` | Set to `1` by the wrapper: no update checks. |
| `PI_TELEMETRY` | Set to `0` by the wrapper. |
| `MNEMOPI_NO_EMBEDDINGS` | Set to `1` by the wrapper; the bridge derives embeddings per call from the `PINATA_MNEMOPI_EMBEDDING_*` variables. |

The wrapper exports `PI_CODING_AGENT_DIR`, `PINATA_PEERS_DIR`, `PINATA_PEERS_BROKER`, and `PINATA_PEERS_DB` before `exec`-ing Pi, so child processes and extensions see the same paths.

## Settings

Piñata ships `pi/settings.json.template`, rendered on launch. Values that differ from Pi's own defaults:

| Setting | Piñata value | Why |
|---|---|---|
| `defaultProvider`, `defaultModel` | `opencode-free`, `big-pickle` | Free, reasoning-capable model that works out of the box; override in project settings. |
| `defaultThinkingLevel` | `medium` | |
| `theme` | `tomorrow-night` | Port of the pre-0.13 Pi default palette. |
| `themes` | `tomorrow-night.json`, `claude-code-dark.json` | Packaged via `PI_THEMES_DIR`. |
| `hideThinkingBlock` | `true` | Thinking appears through the Claude-style renderer instead. |
| `thinkingMode` | `off` | From `pi-claude-code-ui`; `/cc-tools` changes it. |
| `spinnerShowThinking` | `false` | From `pi-claude-code-ui`. |
| `spinnerShowTokens` | `true` | From `pi-claude-code-ui`. |
| `showHardwareCursor` | `true` | Lets tmux hide the cursor in inactive panes instead of leaving a stray block. |
| `terminalTheme` | `false` | Keeps the packaged palette instead of Pi's terminal-derived `system` theme. |
| `themeAdaptive` | `true` | Derives diff and spinner colors from the active theme. |
| `quietStartup` | `true` | Piñata prints its own startup notice and mascot header. |
| `collapseChangelog` | `true` | |
| `terminal.showTerminalProgress` | `false` | |
| `enableInstallTelemetry` | `false` | |
| `extensions` | `["-builtin:mcp"]` | The MCP adapter replaces Pi's built-in MCP extension. |
| `pinataFooter.sessionTitlePosition` | `"left"` | See [Footer](#footer). |
| `pinataMnemopi` | defaults for the memory extension | See [Memory](memory.md#settings). |

Everything else follows Pi's [settings reference](https://pi.dev/docs/settings). Set any of these keys in project `.pi/settings.json` to override; resource paths there resolve from the project `.pi` directory.

## Footer

The compact footer (`pi/extensions/compact-footer.ts`) replaces Pi's three-row footer with one line:

```text
2 peers • ⏵⏵ Full Auto • (main) • Session title        big-pickle · ctx 42% · memory ready · ↑12k ↓3k
└──────────────────────── left ────────────────────┘   └────────────── right ──────────────┘
```

- **Left:** extension statuses except `mnemopi` (peer count, then permission mode colored by mode), the Git branch, and the session title when its position is `left`.
- **Right:** model, context usage, memory status, token totals, and the session title when its position is `right`.
- Permission status colors: `Bypass Permissions` red, `Full Auto` yellow, `Accept Edits` blue.
- Narrow terminals drop the token totals first, then the left group, and finally the model name. Context usage survives longest.

Commands and settings:

```text
/compact-footer                                  # toggle compact footer off/on
/compact-footer title                            # interactive picker
/compact-footer title left|right|hidden
```

```json
{ "pinataFooter": { "sessionTitlePosition": "right" } }
```

Invalid values fall back to `left`. See [Session titles](session-titles.md#footer-placement).

## Model defaults

Pi keeps a model selection session-local, and Piñata re-renders `settings.json` from the template on every launch, so `Ctrl+S` in the `/model` picker does not outlive the session. The bundled `persist-model-default` extension closes that gap in its own state file.

| Piece | Value |
|---|---|
| Config | `<agent-dir>/extensions/model-default.json` |
| Shape | `{"enabled": true, "provider": null, "model": null}` |
| Written on | `/model` (`set`) and `Ctrl+P`/`Ctrl+Shift+P` cycles (`cycle`) |
| Applied on | `session_start` with reason `startup` only |

```text
/persist-model            # persistence state, session model, saved model, config path
/persist-model off        # stop recording and re-applying picks
/persist-model on         # resume, saving the current model
/persist-model reset      # forget the saved model; the template default wins
```

Precedence:

1. `--model`/`-m` on the command line wins for that launch; the extension neither overrides nor records it.
2. The saved pick from `model-default.json` is applied when the session starts, so it wins over both the template and project `.pi/settings.json`.
3. Without a saved pick, `defaultProvider`/`defaultModel` from the effective settings apply.

Notes:

- Resumed, forked, reloaded, and newly created sessions do not adopt the saved pick; they keep the model recorded in their own history.
- The pick is applied just after startup rather than at resolution time, so the session's first moments use the template model before switching.
- An unavailable or credential-less saved model produces a warning and leaves the session on the settings model.
- The file is user state, not a shipped default: it is seeded once and never overwritten by updates. Delete it or run `/persist-model reset` to clear it.

See the README's [Model defaults](../README.md#model-defaults) section for the short version.

## Themes

Two themes ship in `themes/` and are linked into `<agent-dir>/themes/`:

| Name | Description |
|---|---|
| `tomorrow-night` | Default. Port of the pre-0.13 Pi palette. |
| `claude-code-dark` | Claude Code-inspired palette: permission violet, Monokai syntax colors, Claude diff colors. |

```text
/theme                      # picker
/theme claude-code-dark     # apply by name
```

```bash
nix run .#pinata -- --use-theme claude-code-dark
```

`/theme` writes `theme` to the generated `settings.json`, which is recreated next launch. Persist a choice in project `.pi/settings.json`, pass `--use-theme`, or add your own theme file under `.pi/themes/`. `/cc-theme` from the bundled UI extension controls terminal-palette following (`terminalTheme`) separately.

## Keybindings

`pi/keybindings.json` is minimal:

```json
{
  "$schema": "https://pi.dev/schemas/keybindings.schema.json",
  "app.thinking.cycle": "alt+t"
}
```

Thinking-level cycling moves to `alt+t` so `shift+tab` can cycle permission modes, matching Claude Code. Everything else is Pi's default; run `/hotkeys` for the active list.

`keybindings.json` is copied over the agent directory on each launch and Pi has no project-level equivalent, so a durable change means editing `pi/keybindings.json` in a checkout or fork.

## MCP

Pi's built-in MCP extension is disabled (`extensions: ["-builtin:mcp"]`) in favor of `pi-mcp-adapter`, which exposes one small `mcp` proxy tool and starts servers lazily.

| File | Role |
|---|---|
| `<agent-dir>/mcp.json` | Rendered from `pi/mcp.json.template` (empty `mcpServers`) on every launch. |
| `<agent-dir>/mcp-adapter.json` | Adapter settings, recreated from `pi/mcp-adapter.json` on every launch. |
| `.pi/mcp.json`, `.mcp.json` | Project servers; preferred place to add your own. |
| `~/.config/mcp/mcp.json` | Servers for all projects, if you already use that convention. |

Add servers with `/mcp-adapter setup`, or give the agent an endpoint URL (`mcp({ action: "install", url })`). `/mcp` opens the same panel; `/mcp-auth <server>` handles OAuth. See the adapter's own documentation (`pi-mcp-adapter` package, `docs/`) for scripting, direct tools, and approval settings.

## Bundled extensions

| Source | Commands and tools | Notes |
|---|---|---|
| `pi/extensions/compact-footer.ts` | `/compact-footer` | Footer plus session-title placement. |
| `pi/extensions/mnemopi.ts` + `mnemopi/` | `/memory`, `/mnemopi`, eight `mnemopi_*` tools | Memory, see [Memory](memory.md). |
| `pi/extensions/peer-messaging.ts` | `/peers`, `list_peers`, `send_message`, `set_name`, `set_summary`, `check_messages` | See [Peer messaging](peer-messaging.md). |
| `pi/extensions/theme.ts` | `/theme` | Theme picker. |
| `pi/extensions/persist-model-default.ts` | `/persist-model` | Sticky model picks, see [Model defaults](#model-defaults). |
| `pi/extensions/pinata-icon.ts` | — | Crowned mascot header. |
| `pi/extensions/startup-message.ts` | — | Startup notice with model and directory. |
| `pi/extensions/ping.ts` | `/ping` | Extension-loading smoke check. |
| `pi/extensions/permissions.json`, `guardrails.json` | — | Approval policy, including the remembered mode, see [Permission modes](permission-modes.md). |
| `@aliou/pi-guardrails` | Confirmation prompts | Dangerous-command and path policy. |
| `@narumitw/pi-plan-mode` | `/plan` | Read-only planning; blocks mutations until a plan is approved. |
| `@tsubus/pi-superpowers` | `/skill:using-superpowers`, 14 more `/skill:` commands | Methodology skills with an always-on bootstrap, see [Superpowers](superpowers.md). |
| `@oipsanthony/pi-session-title` | `/session-title` | Automatic titles, see [Session titles](session-titles.md). |
| `pi-free` | `/free-providers`, `/free-startup`, `/pi-free-health`, `/free-telemetry`, `/toggle-free`, `/toggle-<provider>` | Registers free/trial providers and a free-model filter. |
| `pi-mcp-adapter` | `/mcp`, `/mcp-adapter`, `/mcp-auth` | MCP proxy, see [MCP](#mcp). |
| `pi-claude-code-ui` | `/cc-tools`, `/cc-theme`, `/cc-spinner` | Claude-style transcript rendering, tool cards, spinner. |

Approval behavior for third-party packages is described in [Permission modes](permission-modes.md); vendor-specific settings live in each package's README.

## Customizing packaged defaults

Anything under `pi/`, `themes/`, and `patches/` is part of the package, so changing it means working from a checkout:

```bash
nix develop
# edit pi/settings.json.template, pi/models.json, pi/keybindings.json, themes/*.json ...
nix flake check
nix run .
```

`pi/models.json` is the place for extra providers; it ships an `ollama` provider (two local models, `http://127.0.0.1:11434/v1`) and an `openrouter` provider (`$OPENROUTER_API_KEY`). It is copied into the agent directory on launch, so additions also need a checkout unless you keep them in a separate `PI_CODING_AGENT_DIR`.

## Troubleshooting

| Symptom | Check |
|---|---|
| A setting keeps reverting | It was written to the generated `settings.json` or another recreated file. Move it to project `.pi/settings.json`; for the model, use `/persist-model`. |
| `/theme` reports an unknown theme | `/theme` lists the themes Pi discovered; project themes belong in `.pi/themes/`. |
| Extensions do not load | Inside a session, `/ping` answers `pong!` (print mode does not render notifications). Then `/reload` → the startup listing. |
| Guardrails/Permissions config ignored | The writable copies live in `<agent-dir>/extensions/`; project overrides in `.pi/extensions/`. |
| Peer or memory status shows `offline` | See [Peer messaging](peer-messaging.md#troubleshooting) and [Memory](memory.md#troubleshooting). |
| MCP tools missing | `/mcp-adapter tools`; remember servers start lazily on first use. |

## See also

- [Permission modes](permission-modes.md)
- [Memory](memory.md)
- [Peer messaging](peer-messaging.md)
- [Session titles](session-titles.md)
- Pi documentation: [configuration](https://pi.dev/docs/configuration), [settings](https://pi.dev/docs/settings), [keybindings](https://pi.dev/docs/keybindings), [MCP](https://pi.dev/docs/mcp)
