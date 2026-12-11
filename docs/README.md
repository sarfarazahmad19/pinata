# Piñata documentation

> **Scope:** how Piñata relates to upstream Pi, the functional differences between the two, and where each is documented. Packaging and source layout are deliberately out of scope.

Piñata is a distribution of Pi, not a fork. It runs the upstream Pi runtime, then layers curated packages, packaged defaults, and Pi extensions on top to get Claude Code's look and feel plus the batteries Pi leaves out: approval modes, automatic session titles, persistent model choice, project memory, and peer messaging.

This page is the map: first what Piñata changes relative to upstream Pi, then where to read the details. Anything not listed here follows upstream Pi.

## Relationship to Pi

- **Unmodified core.** Pi's agent loop, built-in tools, session format, `/resume`, SDK, and RPC interfaces are upstream behavior. Piñata does not fork Pi core; it configures it and adds extensions.
- **Separate executable.** Piñata installs `pinata`, never a replacement `pi`. Both can coexist and neither command shadows the other.
- **Separate state.** Piñata keeps its own agent directory under `${XDG_STATE_HOME:-~/.local/state}/pinata/agent`. On first launch it *links* (never copies) an existing `~/.pi/agent` `auth.json`, `sessions/`, and `trust.json`, so credentials, history, and trust decisions carry over. Later `pi` and `pinata` sessions share that directory if it was linked, otherwise they live side by side.
- **Reproducible pinning.** Pi itself and every bundled extension are pinned to exact versions, so an update is a deliberate, reviewable change rather than whatever npm resolves today.
- **Local and telemetry-free.** No Piñata service sits between you and the model, update checks and install telemetry are disabled, and memory is stored locally in SQLite. Memory extraction and relevance filtering use a model you configure; embeddings are optional.

## At a glance

| Area | Upstream Pi | Piñata |
|---|---|---|
| Approvals | No built-in approval prompts; tools run with the process's OS permissions | Four Claude-style modes (`default`, `acceptEdits`, `fullAuto`, `bypassPermissions`), defaulting to `bypassPermissions` (OMP-style yolo), plus independent Guardrails and `/plan` |
| Thinking display | Pi's thinking block and spinner | Raw block hidden; Claude-style live thinking and `Thought for Ns` summaries, with `/cc-tools` privacy controls |
| Footer | Pi's three-row footer | One compact row: mode, peers, branch, title, model, context, memory, tokens |
| Session titles | Manual `/name` only | Automatic AI title after the first exchange, refreshed periodically, synced to the terminal title |
| Model choice | Session-local; a pick is lost on restart | The picked model is saved and re-applied on the next startup |
| Memory | None | Automatic project memory with recall, retention, commands, and eight tools |
| Multiple sessions | Independent | Local peer discovery and direct messaging between Piñata sessions |
| Session listing | Per-directory picker only (`-r`, `/resume`) | Cross-project `pinata sessions ls/last/open` and `/sessions`, with live-vs-completed markers |
| MCP | Pi's built-in MCP extension | Built-in MCP disabled; a proxy adapter with lazy server startup instead |
| Skills | Supported, none bundled | Superpowers: 15 methodology skills plus an always-on bootstrap |
| Defaults | Pi's shipped defaults | Different default model/provider, theme, thinking level, and startup behavior |
| Themes | Pi's default palette (or terminal-derived) | `tomorrow-night` default, `claude-code-dark`, themed diffs/spinners, terminal palette following off |
| Keybindings | `shift+tab` cycles thinking level | `shift+tab` cycles permission modes; thinking moves to `alt+t` |
| Providers | Whatever you configure | A bundled free/trial-provider catalog plus OpenAI-compatible/local provider examples |
| Startup | Pi's changelog/startup output | Quiet startup with Piñata's own notice and mascot header |

## Approvals and safety

Pi runs tools without asking; Piñata adds the approval layer Pi lacks.

- **Modes.** `default` confirms every write, edit, and Bash command; `acceptEdits` auto-approves writes and edits; `fullAuto` also auto-approves non-dangerous Bash but still prompts on dangerous commands and shell tricks; `bypassPermissions` (the default, matching OMP's `yolo`) skips pi-permissions approval prompts. Mode changes made with `/permissions` or `Shift+Tab` are written back to `extensions/permissions.json`, so the next launch starts in the last mode you chose; CLI flags stay scoped to a single run.
- **Modes are not absolute.** `bypassPermissions` bypasses approvals, not Guardrails: dangerous-command analysis and protected paths can still block or prompt. Catastrophic commands and protected paths (SSH keys, cloud credentials, shell profiles, Pi/Piñata credentials) stay blocked in every mode.
- **Two layers, one UI.** Approval modes and Guardrails are independent policies; a decision in one does not change the other.
- **Temporary cleanup.** Recursive deletion beneath `/tmp` is treated as disposable when the paths contain no `..` segments and no chained commands. Deleting `/tmp` itself, system paths, home directories, or paths escaping through `..` remains protected. Paths under a custom `$TMPDIR` pass the approval layer but still go through Guardrails.
- **Plan mode.** `/plan` provides read-only exploration and blocks mutations until a plan is approved.

See [Permission modes](permission-modes.md).

## Transcript and UI

The Claude Code-style presentation is a functional change, not just paint: it decides what reasoning you see, how tool calls are grouped, and how output is rendered.

- Tool calls appear as grouped cards with syntax-highlighted arguments and results, and diffs render as diffs.
- Reasoning is hidden from the raw transcript by default and surfaced instead through the Claude-style live thinking display and per-step duration summaries. `/cc-tools thinking off|live|full|latest` chooses how finished thinking is shown; `/cc-spinner thinking on|off` and `/cc-spinner tokens on|off` control the spinner's status and streaming token counter.
- `/cc-theme` controls whether Pi follows the terminal palette; Piñata ships with that off so the packaged palettes are stable.
- The footer is a single compact row with permission mode, peer count, Git branch, session title, model, context usage, memory status, and token totals. It drops information as the terminal narrows rather than wrapping. `/compact-footer` toggles back to Pi's three-row footer.

See [Configuration](configuration.md#footer) and [Session titles](session-titles.md#footer-placement).

## Session titles

Pi only has manual session names. Piñata generates one:

- A concise title is produced after the first completed user/assistant exchange, stored as the Pi session name, and shown in `/resume` and the session selector.
- The terminal tab/window title is kept in sync (`π {title} ({cwd})`).
- A manual `/name` or `--name` always wins and stops automatic renaming.
- Titles refresh every four completed user turns by default; the model may answer `KEEP`.
- Titles survive resume. Only interactive TUI sessions generate them.
- Title requests are sized for reasoning models, so a model that thinks before answering still produces a title instead of spending its whole budget on reasoning.
- The footer shows the title on the left by default; `/compact-footer title left|right|hidden` moves it, and `pinataFooter.sessionTitlePosition` makes it stick per project.

See [Session titles](session-titles.md).

## Sessions

Pi's picker (`pinata -r`, `/resume`) is per-directory. Piñata adds a cross-project, scriptable view on top:

- `pinata sessions ls [--project|--all] [--named] [-n N] [--json]` lists recent sessions across projects, newest first.
- `pinata sessions last` prints the resume command for the newest *completed* session; `pinata sessions open <query>` resumes the best name/id/text match.
- `/sessions` brings the same listing into the TUI; picking a row shows its `pinata --session <path>` command.
- Live sessions are marked `●` from the peers broker registration, so `last` never hands you a session still running elsewhere. Switching, renaming, and deleting stay with Pi's `/resume` picker.

See [Sessions](sessions.md).

## Model choice

Pi keeps a model pick for the session only, and Piñata regenerates its default settings on every launch, so `/model` would otherwise reset each time. Piñata saves the pick and re-applies it:

- `/model` selections and `Ctrl+P` cycles are recorded in an extension-owned config file.
- The saved model is applied at startup for new sessions only; resumed, forked, and reloaded sessions keep their own model.
- An explicit `--model`/`-m` wins for that launch and is not recorded.
- `/persist-model status|on|off|reset` inspects and controls it; an unavailable or credential-less saved model warns and falls back to settings.

See [Configuration](configuration.md#model-defaults).

## Memory

Pi has no memory. Piñata adds automatic, local project memory using the [Mnemopi](https://www.npmjs.com/package/@oh-my-pi/pi-mnemopi) engine from Oh My Pi:

- **Automatic capture and recall.** On the first user turn of a session, relevant memories are recalled and appended as background context; every model call re-injects the active block so the prompt prefix stays stable. Resume and fork reuse the stored block and flag memories that changed since.
- **Retention.** Completed exchanges are redacted and retained every four settled turns by default, with optional model extraction. Aborted turns are skipped.
- **Shutdown flush.** An unfinished tail is written on exit without a model call, so quitting is never delayed by extraction.
- **Scopes.** `project` (default), `global`, and `tagged` (write project, read project + global). Project banks are keyed by working directory.
- **Control.** `/memory view|stats|diagnose|queue|sync|clear` and the `mnemopi_*` tools; `/memory clear` never touches the global bank unless you name it.
- **Local and plaintext.** SQLite with full-text search under the state directory; embeddings are optional and off unless configured. Redaction is pattern-based, not a guarantee.

See [Memory](memory.md).

## Peer messaging

Pi sessions cannot talk to each other. Piñata sessions on the same machine can, porting the `claude-peers` idea to Pi:

- `/peers` lists other sessions on the machine, with `directory`, `repo`, `machine`, and `all` scopes; `/peers status`, `name`, `summary`, `send`, and `broker stop` manage the connection.
- The model can use `list_peers`, `send_message`, `set_name`, `set_summary`, and `check_messages`.
- Sessions get Docker-style names and can be renamed for stable addressing.
- Delivery is at-least-once: messages are acknowledged after the turn settles, retried with backoff, dead-lettered after ten attempts by default, and pruned by age. Idle recipients start a turn; busy recipients get the message steered into the running turn.
- The broker is loopback-only, token-authenticated, and local. Peer messages are untrusted input, not a trusted instruction channel.

See [Peer messaging](peer-messaging.md).

## Defaults, themes, and providers

Piñata ships defaults that differ from Pi's own:

| Setting | Piñata default | Effect |
|---|---|---|
| Default model | `opencode-free/big-pickle` | Free reasoning model that works out of the box; override in project settings |
| Thinking level | `medium` | |
| Theme | `tomorrow-night` | Port of the pre-0.13 Pi palette; `claude-code-dark` is also available |
| Terminal palette following | Off | Packaged palettes stay stable instead of following the terminal |
| Thinking block | Hidden | Thinking is shown through the Claude-style renderer instead |
| Startup output | Quiet, with Piñata's own banner | Mascot header plus a startup notice naming model and directory |
| Terminal progress | Off | No OSC progress updates |
| Hardware cursor | Shown | Lets tmux hide it in inactive panes |
| Changelog | Collapsed | |
| MCP | Built-in extension disabled | The proxy adapter replaces it |
| Thinking keybinding | `alt+t` | Frees `shift+tab` for permission modes |

The bundled provider catalog adds free/trial providers (`/free-providers`, `/free-startup`, `/toggle-<provider>`) and ships example OpenAI-compatible and local `ollama` providers; add your own in project settings or a checkout.

See [Configuration](configuration.md#settings), [Themes](configuration.md#themes), and [Keybindings](configuration.md#keybindings).

## State and persistence

Piñata writes to its own state directory, not `~/.pi/agent`:

- Settings, MCP config, keybindings, models, title defaults, and theme are provided by the package and recreated on each launch; project `.pi/settings.json` layers on top and wins.
- Credentials, sessions, and trust decisions are user data and are never overwritten. Memory databases and the peer broker database also live there.
- Project-local `.pi/` files are where lasting customization belongs. Editing the generated files is temporary by design.

See [Configuration](configuration.md#state-directory).

## What Piñata does not change

Worth stating explicitly, because the differences above are easy to over-generalize:

- Tool semantics and tool names for Pi's built-in tools.
- Session storage format, `/resume`, `/fork`, undo/snapshot behavior, and RPC/SDK interfaces.
- Skills, prompt templates, and project-level extension loading.
- Print mode and non-interactive runs, except that memory recall still applies and session titles are not generated.
- Any setting not listed above.

## Documentation index

- [Configuration](configuration.md) — state layout, settings, environment variables, footer, themes, keybindings, MCP, bundled extensions
- [Permission modes](permission-modes.md) — approval modes, Guardrails, `/tmp` cleanup, safety limits
- [Memory](memory.md) — recall and retention, scopes, settings, storage, clearing
- [Peer messaging](peer-messaging.md) — broker, commands, delivery guarantees, troubleshooting
- [Session titles](session-titles.md) — generation, precedence, footer placement, terminal-title sync
- [Sessions](sessions.md) — `pinata sessions` CLI and `/sessions`: cross-project listing, live-vs-completed, resume commands
- [Superpowers](superpowers.md) — methodology skills, bootstrap injection, token cost, selecting a subset

Upstream references: [Pi documentation](https://pi.dev/docs), [settings](https://pi.dev/docs/settings), [keybindings](https://pi.dev/docs/keybindings), [MCP](https://pi.dev/docs/mcp).
