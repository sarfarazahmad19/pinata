# Piñata session titles

> **Scope:** how Piñata names sessions, how titles are generated and stored, how they appear in the footer and terminal title, and how the behavior compares with Claude Code.

## Executive summary

Pi 1.9.0 supports a manual session name through `/name` (also `Ctrl+R` in the session picker) but has no automatic titles and no `/rename` command. Piñata closes that gap with the pinned `@oipsanthony/pi-session-title` extension:

- A concise title is generated after the first completed user/assistant exchange.
- The title is stored as the Pi session name, so it appears in `/resume`, the session selector, and anywhere Pi shows the session name.
- The terminal tab/window title is synchronized.
- Manual `/name` values always win over generated titles.
- The compact footer shows the title on the left, right, or not at all.

This mirrors Claude Code’s behavior: a session gets an automatically generated AI title, but a user-given name takes precedence.

## What Piñata adds

| Change | Where |
|---|---|
| Pin `@oipsanthony/pi-session-title` 0.3.5 in the flake | `nix/npm/extensions/package.json`, `package-lock.json` |
| Patch the extension to forward the Pi session id | `patches/pi-session-title-session-id.patch`, `nix/packages/pi-packages.nix` |
| Route title requests through the provider-aware stream for custom APIs | `patches/pi-session-title-provider-stream.patch`, `nix/packages/pi-packages.nix` |
| Surface underlying completion errors in failure warnings | `patches/pi-session-title-error-surface.patch`, `nix/packages/pi-packages.nix` |
| Retry empty/invalid title responses once with higher budget and thinking off | `patches/pi-session-title-empty-retry.patch`, `nix/packages/pi-packages.nix` |
| Ship title defaults that survive reasoning models | `pi/pi-session-title.json` |
| Load the extension as a Pi package | `pi/settings.json.template` |
| Footer session-title placement (`left`/`right`/`hidden`) | `pi/extensions/compact-footer.ts` |
| `/compact-footer title [left\|right\|hidden]` with picker | `pi/extensions/compact-footer.ts` |
| Re-render the footer when the session name changes | `session_info_changed` handler |
| Tests for placement, picker, hidden mode, validation, re-render | `checks/compact-footer.test.mts` |
| Smoke assertions for the package and default placement | `flake.nix` |

The extension itself is upstream; Piñata only pins it, configures it, and integrates it with the custom footer.

## How a title is produced

```text
user prompt
  └─ assistant reply completes
       └─ agent_settled
            └─ first completed exchange? ── no ──▶ wait for the next one
                 └─ yes
                      └─ model call (active model or configured memory model)
                           └─ clean to one line, ≤48 characters
                                └─ pi.setSessionName(title)
                                     └─ footer + terminal title update
```

Details:

- Only interactive TUI sessions generate titles. Print and RPC modes do not.
- The first eligible exchange is the first user message that is not a slash command or bang command, paired with its assistant reply.
- Generated titles are cleaned: one line, no Markdown, no surrounding quotes, no trailing punctuation, limited to 48 Unicode code points.
- Title state is persisted as a custom session entry (`pi-session-title-state`), so resuming a session does not regenerate or overwrite an existing title.
- `refreshTurns` (default `4`) re-evaluates the title after every four completed user turns. The model may answer `KEEP` to leave the title unchanged.
- The default terminal title template is `π {title} ({cwd})`.

## Precedence

| Source | Wins over | Notes |
|---|---|---|
| `/name` or `--name` | generated title | Once a manual name exists, automatic naming stops touching it |
| Generated title | no name | Refreshed every four turns by default |
| No title | — | Session appears with Pi’s default identifier |

This matches Claude Code’s order of manual name → AI title → summary → first prompt.

## Footer placement

The footer renders peers, permission mode, and location on the left, with the session title, model, context usage, memory status, and token totals on the right. The title position is configurable because terminals differ and long titles crowd the right-hand status group.

| Value | Behavior |
|---|---|
| `left` (default) | Renders with permission mode and location, before the model group |
| `right` | Renders after model, context, and token usage |
| `hidden` | Not rendered; the session name still exists and still appears in `/resume` |

Change it for the current session:

```text
/compact-footer title left
/compact-footer title right
/compact-footer title hidden
/compact-footer title          # interactive picker
```

Persist it for a project in `.pi/settings.json`:

```json
{
  "pinataFooter": {
    "sessionTitlePosition": "right"
  }
}
```

Invalid values fall back to `left`. On narrow terminals the footer truncates the left group first and preserves context usage; the session title is dropped before model or context information. `/compact-footer` with no arguments toggles the compact footer off and restores Pi's default footer. The full layout is documented in [Configuration](configuration.md#footer).

## Piñata patch and defaults

Upstream 0.3.5 calls pi-ai's compat `complete()` with auth headers only. It never passes `sessionId`, so the OpenCode gateway answers `400 MissingSessionID` because `x-opencode-session` is missing. Upstream reports only `Automatic session title generation failed.`; Pinata's error-surface patch includes the underlying error detail.

`patches/pi-session-title-session-id.patch` adds `sessionId` to `TitleCompletionContext`, forwards it to the completion options, and passes `ctx.sessionManager.getSessionId()` from the evaluation path. The patch is applied in `postInstall` of `nix/packages/pi-packages.nix`, so it survives npm pins and does not fork Pi.

Title generation also has to work with providers that register custom API ids. `pi-free` re-registers the OpenCode catalog under `opencode-dynamic`; compat `complete()` only knows pi-ai's built-in APIs and throws `No API provider registered for api: opencode-dynamic`. `patches/pi-session-title-provider-stream.patch` makes the extension prefer Pi's provider-aware `ModelRegistry.streamSimple()` when available, so title requests dispatch through the same provider stream as the active session and resolve auth at request time. Compat `complete()` remains the fallback for hosts without a registry.

Generic failures used to hide the root cause. `patches/pi-session-title-error-surface.patch` captures the last completion/validation error and includes it in the `Automatic session title generation failed.` warning. `patches/pi-session-title-empty-retry.patch` retries once on empty/invalid title responses with `maxTokens >= 2048` and `thinkingLevel: "off"` to handle reasoning-budget exhaustion.

The upstream default `maxTokens: 40` is also too small for reasoning models: the model spends the whole budget on thinking and returns no text, which registers as a failed title. `pi/pi-session-title.json` raises it to 1024 and keeps `thinkingLevel: "minimal"`.

These defects are covered by `checks/session-title.test.mts`, which asserts that the session id reaches the completion call, that provider-specific APIs use the registered provider stream instead of compat `complete()`, that failures surface the underlying error, that empty/length responses retry once with higher budget and thinking off, and that titles are produced.

## Configuration

The extension reads `${PI_CODING_AGENT_DIR}/pi-session-title.json` (in Piñata: `~/.local/state/pinata/agent/pi-session-title.json`). Changes require restarting Piñata or running `/reload`.

| Key | Default | Description |
|---|---|---|
| `enabled` | `true` | Turn automatic titles on or off |
| `model` | active model | `provider/model` reference or a `@role` from `pi-model-roles` |
| `thinkingLevel` | `minimal` | Thinking level for the title call |
| `timeoutMs` | `30000` | Per-request timeout |
| `maxTokens` | `40` | Response budget |
| `maxLength` | `48` | Maximum title length |
| `refreshTurns` | `4` | Re-evaluate every N completed turns; `0` disables refresh |
| `terminalTitle.enabled` | `true` | Synchronize the terminal tab/window title |
| `terminalTitle.template` | `π {title} ({cwd})` | Supports `{title}` and `{cwd}` |
| `herdr.enabled` | `true` | Sync Herdr pane metadata when running inside Herdr |

```json
{
  "enabled": true,
  "model": "opencode-free/big-pickle",
  "refreshTurns": 8,
  "terminalTitle": {
    "enabled": true,
    "template": "pinata · {title}"
  },
  "herdr": { "enabled": false }
}
```

If a configured model is unavailable, the extension warns once and falls back to the active session model.

## Commands

| Command | Action |
|---|---|
| `/session-title` | Regenerate the title from the current conversation |
| `/session-title status` | Show enabled state, current name, requested and resolved model, thinking level, and fallback status |
| `/name <name>` | Set a manual name; disables further automatic naming |
| `/compact-footer title …` | Move or hide the footer title |

Regenerating while a manual name is set asks for confirmation before taking ownership back.

## Comparison with Claude Code

| Behavior | Claude Code | Piñata |
|---|---|---|
| Automatic title | Yes (`ai-title`) | Yes, from the first completed exchange |
| Manual name | `/rename`, `--name` | `/name`, `--name` |
| Manual name precedence | Yes (`custom-title`) | Yes |
| Title refresh | Not guaranteed after the initial turn | Every four completed turns by default |
| Prompt box title | Yes | Footer, not the prompt box |
| Terminal title | Yes | Yes, configurable template |
| Title in resume picker | Yes | Yes, via the Pi session name |

Pi has no native “custom title”/“AI title” split. Piñata uses a single session name plus the extension’s persisted state entry to distinguish generated names from manual ones.

## Limitations

- **Cost:** every title generation and refresh is an extra model call. Set `refreshTurns: 0` or a cheap `model` on metered providers.
- **Initial intent:** the initial title describes the opening task. Long sessions may drift before a refresh; `/session-title` regenerates on demand.
- **TTY only:** print, RPC, and non-interactive runs never rename sessions.
- **Manual ownership:** after `/name`, automatic titles stay off for that session even if the name is later cleared.
- **Terminal interplay:** tmux, Herdr, and terminal emulators may override tab titles. Disable `terminalTitle` if another tool owns the title.
- **Not a task tracker:** the title is a label, not a status indicator. Use the footer permission/status segments for state.
- **Privacy:** the first exchange (up to 4000 characters) is sent to the configured model provider for naming. Title state is written to the session JSONL file, like any other session entry.

## Tests and validation

- `checks/compact-footer.test.mts`: placement, interactive picker, hidden mode, invalid values, and re-render on session-name change.
- `checks/session-title.test.mts`: session-id forwarding and title production against the patched package.
- `flake.nix` smoke: asserts `tomorrow-night` remains the default, `pinataFooter.sessionTitlePosition` defaults to `left`, the pinned package is present in generated settings, and `pi-session-title.json` ships `maxTokens >= 512`.
- `nix flake check` builds the package and runs the smoke test.

## Non-goals

Piñata keeps this behavior in the extension and does not fork Pi. Remaining parity work lives in the extension or upstream:

- A native Pi command for renaming (Pi already has `/name`; the extension adds `/session-title`).
- A prompt-box title, which would require Pi core or a fork.
- Provider-configurable title prompts and cost controls, upstream in `pi-session-title`.

## References

- Pi extension API: `docs/extensions.md` (`setSessionName`, `session_info_changed`, `appendEntry`)
- Pi session naming: `/name`, `Ctrl+R` rename in the session picker
- Claude Code session names and AI titles
