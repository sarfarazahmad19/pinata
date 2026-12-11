# Piñata sessions

> **Scope:** how Piñata lists, searches, and resumes sessions beyond upstream Pi's per-directory picker — the packaged `pinata sessions` CLI and the in-TUI `/sessions` command, how "live" vs "completed" is decided, and how it compares with Claude Code.

## Executive summary

Pi already stores sessions as JSONL files and ships a good per-project picker (`pinata -r`, `/resume`, `pinata -c`). What Pi lacks — and Claude Code has — is a scriptable, cross-project view of recent sessions with a clear live-vs-finished distinction. Piñata adds that as a thin layer, without forking Pi:

- **`pinata sessions ls`** — list sessions across all projects (or one project), newest first, optionally as JSON.
- **`pinata sessions last`** — print the resume command for the most recent *completed* session.
- **`pinata sessions open <query>`** — fuzzy-match a session by name, id, or message text and resume it.
- **`/sessions`** in the TUI — the same listing interactively; picking a row switches to that session in place via Pi's `ctx.switchSession()` (same lifecycle as `/resume`).

Switching itself stays with Pi: `pinata --session <path|id>`, the `/resume` picker, `/fork`, and `/tree` are upstream behavior. `/sessions` complements the picker (cross-project, live state, copy-pasteable command) rather than replacing it.

## Commands

### CLI: `pinata sessions`

Handled by the packaged `pinata-sessions` binary (`nix/packages/sessions.nix`), dispatched from `nix/pi-wrapper.sh` before Pi starts — listing never boots the agent loop.

```text
pinata sessions ls [--project [dir] | --all] [--named] [-n N] [--json] [query]
pinata sessions last [--json]
pinata sessions open <name|id|text>
pinata sessions --help
```

| Option | Effect |
|---|---|
| `--all` (default) | Sessions from every project directory |
| `--project [dir]` | Only sessions whose header cwd is `dir` (default: current directory) |
| `--named` | Only sessions with a name or generated title |
| `-n`, `--limit N` | Maximum rows shown (default: 20) |
| `--json` | `{"count": N, "sessions": [...]}` with id, title, state, cwd, path, message count, timestamps, and the resume command per row |
| trailing text | Free-text filter over name, first message, and full message text |

Example output:

```text
●    15m ago  Refactor auth module  ~/git/pinata-main  142 msgs  01a25f6b
      1h ago  Fix FreePi catalog    ~/git              38 msgs   01a25e5c
      3h ago  (untitled) — check…   ~/git/learn-rust   12 msgs   01a25eda

Resume one with: pinata --session <path>   •   or: pinata sessions open <name|id>
```

- `pinata sessions last` prints a single line, e.g. `pinata --session '/home/…/01a25e5c-….jsonl'` — ready to paste or capture in a script. With `--json` it prints the one-row JSON shape.
- `pinata sessions open auth` ranks matches (exact id → id prefix → title match → message text), picks the best, and execs `pinata --session <path>`.

### In-app: `/sessions`

| Command | Action |
|---|---|
| `/sessions` | Recent sessions across projects; pick one to get its resume command |
| `/sessions project` | Only sessions started in the current directory |
| `/sessions named` | Only named/titled sessions |
| `/sessions last` | Switch to the newest completed session (never the current one) |
| `/sessions <text>` | Filter by name, id, or message text |

`/sessions` is implemented in `pi/extensions/sessions.ts` over the shared core in `pi/extensions/sessions/core.ts` (the same core the CLI uses). Picking a row calls `ctx.switchSession(path)` — Pi's own session-replacement lifecycle: `session_before_switch` handlers can cancel (the command then warns `Switch cancelled.`), extensions reload/rebind for the new session, and cwd trust is re-resolved when the target lives in another project. `/resume` remains the place for rename/delete; `/sessions` adds cross-project listing and live/completed state on top of the same switch.

## Live vs completed

A session is **live** when the peers broker (`peers.sqlite`) has a registration for it that is still heartbeating:

- The peer extension records Pi's session id (`session_id`, added alongside this feature) when it registers with the broker.
- A peer counts as live when its pid is running and its last heartbeat is fresh (default window: 180 s; heartbeats arrive every 10 s).
- The current session is shown as `(current)` and never counts as "completed."
- Everything else is **completed**. `pinata sessions last` and `/sessions last` return the newest completed session.

Registrations from older Piñata versions have no `session_id` and are ignored for live detection; their sessions simply show as completed. The broker schema change is additive (`session_id` column, migrated on startup) and the column is exposed on the existing token-authenticated local peer API only.

## How listing works

Pi's `SessionManager.listAll(dir)` treats `dir` as a *single project directory*, and its no-argument form only knows the default root (`~/.pi/agent/sessions`). For a custom Piñata root, Piñata enumerates `<agent-dir>/sessions/*/` project subdirectories (`sessionProjectDirs` in the shared core) and lists each one, then annotates and sorts. Project scope is a filter on each session's header `cwd`, which is encoding-proof (no reliance on Pi's directory-name encoding).

Session metadata (name, message count, first message, timestamps) comes from Pi's own `SessionInfo` parsing — Piñata does not reimplement the JSONL format. The auto-generated title is the session name written by `@oipsanthony/pi-session-title`, so it shows up here exactly as in `/resume`.

The sessions root and peers database resolve from the environment the wrapper exports: `PINATA_CODING_AGENT_SESSION_DIR` (else `$PINATA_CODING_AGENT_DIR/sessions`) and `PINATA_PEERS_DB` (else `<agent-dir>/peers.sqlite`). Running the packaged `pinata-sessions` binary directly with those set works the same way.

## Comparison with Claude Code

| Behavior | Claude Code | Piñata |
|---|---|---|
| Continue most recent in this directory | `claude -c` | `pinata -c` (upstream Pi) |
| Interactive resume picker | `claude -r`, `/resume` | `pinata -r`, `/resume` (upstream Pi) |
| List recent sessions across projects | Resume/search surfaces | `pinata sessions ls`, `/sessions` |
| Scriptable listing | Limited | `pinata sessions ls --json`, `sessions last` |
| Resume by name/id/text from shell | `claude -r <id>` | `pinata sessions open <query>` |
| Automatic session title | Yes | Yes (`pi-session-title`, see [Session titles](session-titles.md)) |
| Live vs finished distinction | Not shown | `●` live marker from the peers broker; `last` skips live/current |

## Limitations

- **Read-only.** Renaming/deleting stays in Pi's `/resume` picker (`Ctrl+R`/`Ctrl+D`); `/sessions` and the CLI never modify session files.
- **Switch cancellation.** Another extension can veto a `/sessions` switch via `session_before_switch`; the command reports the cancellation and stays put. This is Pi's lifecycle, shared with `/resume`.
- **Live detection needs the peer extension.** Sessions from bare Pi (no broker registration) always read as completed.
- **Cost.** Listing parses session headers for every project under the root; with many/large sessions this is slower than the per-directory picker. `--project` bounds it to one directory's filter set, though rows are still read before filtering.
- **Privacy.** Titles/first messages shown in listings are the same strings Pi's picker shows; `--json` includes absolute session paths. Nothing leaves the machine.

## Tests and validation

- `checks/sessions-core.test.mts` — title/age/cwd formatting, live/completed annotation, filtering, search ranking, argument parsing, project-dir enumeration, and live-id lookup against a fixture peers database.
- `checks/sessions.test.mts` — the `/sessions` extension against real fixture JSONL session files through Pi's `SessionManager` (`last`/pick switching in place, cancelled-switch warning, no-match warning).
- `checks/peer-broker.test.mts`, `checks/peer-messaging.test.mts` — cover the `session_id` registration field end to end.
- Smoke (`flake.nix`): asserts `pinata sessions --help` and `pinata sessions ls --json` (empty-state `count: 0`) run through the packaged wrapper, and that `/sessions last` loads in print mode.

## Non-goals

- Forking or patching Pi core's resume picker (e.g. a cross-project toggle) — Piñata stays a distribution, not a fork. If upstream adds root-wide listing, this layer should shrink to match.
- Session renaming/deletion outside Pi's picker.
- Syncing or sharing sessions between machines.

## References

- Pi session storage and picker: upstream Pi `docs/sessions.md`, `docs/session-format.md` (`SessionManager.list/listAll`, `SessionInfo`)
- Session titles: [Session titles](session-titles.md)
- Peer broker registrations: [Peer messaging](peer-messaging.md)
- State layout: [Configuration](configuration.md#state-directory)
