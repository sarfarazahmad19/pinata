# Piñata permission modes

> **Scope:** Piñata’s approval behavior, its relationship to Claude Code and Oh My Pi (OMP), configuration, and the remaining safety limitations. For where configuration files live, see [Configuration](configuration.md).

## Executive summary

Pi itself does not ask for approval before every tool call. Piñata adds approval behavior through two independent extensions:

- `pi-permissions` controls `default`, `acceptEdits`, `fullAuto`, and `bypassPermissions`.
- `@aliou/pi-guardrails` adds dangerous-command, protected-path, and path-access policies.

Piñata now defaults to `bypassPermissions`, matching OMP’s default `yolo` posture:

- File writes, edits, and Bash commands are auto-approved by `pi-permissions`.
- Catastrophic commands and protected paths remain blocked by `pi-permissions`.
- Guardrails remains independent and may still prompt or block dangerous commands, shell tricks, or protected-path access.

This is a permissive default. Use `fullAuto`, `acceptEdits`, or `default` if you want more approval prompts, and prefer an OS sandbox for a hard security boundary.

## Why Pi needs permission extensions

Upstream Pi is deliberately minimal. Enabled tools run with the operating-system permissions of the Pi process, and Pi core does not provide Claude Code’s native approval engine.

Piñata therefore composes several layers:

```text
Pi core
  └─ pi-permissions
       └─ mode-based approval policy
       └─ catastrophic-command checks
       └─ protected-path checks
       └─ session approvals

  └─ Guardrails
       └─ dangerous-command analysis
       └─ auto-deny rules
       └─ path-access policy
       └─ independent confirmation prompts
```

These layers are independent. A decision in one layer does not automatically change the policy in another.

This is why `bypassPermissions` can still produce Guardrails prompts: it bypasses `pi-permissions`, not every safety extension.

## Piñata modes

| Mode | Writes/edits | Normal Bash | Dangerous Bash | Shell tricks | Catastrophic/protected |
|---|---:|---:|---:|---:|---:|
| `default` | Prompt | Prompt | Prompt | Prompt every time | Blocked |
| `acceptEdits` | Auto | Prompt | Prompt | Prompt every time | Blocked |
| `fullAuto` | Auto | Auto | Prompt | Prompt every time | Blocked |
| `bypassPermissions` | Auto | Auto | Allowed by `pi-permissions` | Allowed by `pi-permissions` | Blocked |

### `default`

Confirms every write, edit, and Bash command.

This is the most conservative Piñata mode, but it creates substantial prompt fatigue during ordinary development.

Closest Claude Code equivalent:

```text
Manual (`default`)
```

### `acceptEdits`

Auto-approves file writes and edits, but confirms all Bash commands.

Closest Claude Code equivalent:

```text
Accept Edits (`acceptEdits`)
```

Closest OMP equivalent:

```text
write
```

### `fullAuto`

Auto-approves file writes, edits, and non-dangerous Bash commands.

Commands classified as dangerous still prompt, including configured patterns and recursive deletion outside the project or approved temporary roots.

Closest Claude Code equivalent:

```text
Between Accept Edits and Bypass Permissions
```

OMP has no exact equivalent:

- `write` prompts for all Bash.
- `yolo` auto-approves all Bash.

### `bypassPermissions`

Skips `pi-permissions` approval prompts.

Catastrophic-command and protected-path checks still run inside `pi-permissions`. Guardrails remains independent and may still prompt or block.

Closest Claude Code equivalent:

```text
Bypass Permissions (`bypassPermissions`)
```

Closest OMP equivalent:

```text
yolo
```

This mode should be limited to explicitly trusted sessions and workspaces.

## Claude Code mapping

Claude Code labels its internal `default` permission mode as **Manual** in the mode indicator.

| Claude UI label | Claude mode | Piñata equivalent | OMP equivalent |
|---|---|---|---|
| Manual | `default` | `default` | `always-ask` |
| Accept Edits | `acceptEdits` | `acceptEdits` | `write` |
| Plan | `plan` | Separate `/plan` extension | Plan/goal workflow |
| Bypass Permissions | `bypassPermissions` | `bypassPermissions` | `yolo` |

Newer Claude Code versions also expose Auto and Don’t Ask behaviors. Those do not map cleanly to Piñata or OMP because their rule evaluation and permission classifiers differ.

Piñata’s `fullAuto` and OMP’s `always-ask-cached` are useful additions, but they are not direct Claude Code modes.

## OMP behavior

OMP has native approval tiers:

```text
read
write
exec
```

Bash, `eval`, browser actions, and task/subagent launches are `exec` tools.

| OMP mode | Behavior |
|---|---|
| `always-ask` | Auto-approve read; prompt for write and exec |
| `always-ask-cached` | Prompt, then remember per-file/folder/tier grants |
| `write` | Auto-approve read and write; prompt for exec |
| `yolo` | Auto-approve read, write, and exec unless user policy overrides it |

OMP’s normal settings-schema default is `yolo`. A standard OMP session is therefore aggressive by default, not inherently safer about destructive commands.

A low-level tool execution with no settings context fails closed as `always-ask`, but normal CLI sessions inherit the schema default.

OMP also provides:

- Per-tool `allow`, `prompt`, and `deny` policies
- Structural Bash/Zsh AST analysis
- `bash.patterns` command rules
- Restricted folders that force approval regardless of mode or remembered grants
- Persistent and session-scoped approval grants

Piñata currently approximates these features with `pi-permissions` and Guardrails.

## Why prompts still happen

Even in `bypassPermissions`, a command can still prompt or be blocked because:

1. It matches a dangerous pattern.
2. It performs recursive deletion outside the project or approved temporary roots.
3. It uses a shell trick such as `eval`, `exec`, command substitution, or `bash -c`.
4. Guardrails independently classifies it as dangerous.
5. It targets a protected path.
6. The active mode is `default` or `acceptEdits`.
7. A previous “Allow for session” decision does not cover the new command.

Session approvals can also make repeated commands feel automatic after an initial approval. Piñata can remember an exact Bash command or an entire write/edit tool for the session, depending on the selected option.

## Safe temporary-directory cleanup

Recursive deletion beneath `/tmp` is allowed without prompting in `fullAuto`:

```bash
rm -rf /tmp/build
rm -rf /tmp/pinata-cache
rm -rf -- /tmp/build /tmp/cache
```

The following remain protected:

```bash
rm -rf /tmp
rm -rf /tmp/../etc
rm -rf /tmp/build/../home
rm -rf /home/user/something
rm -rf /
```

The policy has two parts:

1. `pi-permissions` resolves deletion targets and treats paths beneath the system/user temporary roots (`/tmp` and `$TMPDIR`, defaulting to `/tmp`) as disposable, while refusing the temporary root itself.
2. Guardrails allows only narrow `rm` forms targeting `/tmp/...`, rejects parent-directory segments, and does not allow chained commands.

This reduces prompt fatigue for ordinary temporary cleanup without broadly allowing deletion outside the workspace.

## Commands

Inspect or change the current mode:

```text
/permissions
/permissions default
/permissions acceptEdits
/permissions fullAuto
/permissions bypassPermissions
/permissions:status
```

`Shift+Tab` cycles through Piñata’s permission modes. Pi’s own thinking-level cycling is normally bound to `Shift+Tab`, so Piñata moves it to `Alt+T` in `pi/keybindings.json`; see [Keybindings](configuration.md#keybindings).

Changing the mode with `/permissions` or `Shift+Tab` is remembered: the extension writes the new mode back to the config file that owns the effective value, so the next launch starts in the same mode. See [Persisting a mode](#persisting-a-mode).

CLI flags are also available:

```bash
pinata --permission-mode fullAuto
pinata --dangerously-skip-permissions
```

The latter selects `bypassPermissions`. Unlike `/permissions` and `Shift+Tab`, an explicit flag describes one run, so it never rewrites the saved default.

## Configuration

Piñata’s default policy is stored in:

```text
pi/extensions/permissions.json
pi/extensions/guardrails.json
```

The extension loads configuration from:

```text
<agent-dir>/extensions/permissions.json
<cwd>/.pi/extensions/permissions.json
```

Project-local configuration overrides global configuration. Both files are seeded from the package once and stay writable, so runtime migrations and your edits survive launches; see [Configuration](configuration.md#state-directory).

Important fields:

| Field | Purpose |
|---|---|
| `mode` | Default Piñata permission mode |
| `persistMode` | Remember `/permissions` and `Shift+Tab` changes in the config file (default `true`) |
| `dangerousPatterns` | Commands requiring confirmation in `fullAuto` |
| `catastrophicPatterns` | Commands blocked in every mode |
| `protectedPaths` | Paths where writes/edits are always blocked |

Guardrails configuration is stored in:

```text
pi/extensions/guardrails.json
```

Its `permissionGate.allowedPatterns` entries support substring matching or full regular expressions. Piñata ships one allowance: recursive `rm` of paths beneath `/tmp` that contain no `..` segments and no chained commands.

Plan mode is separate from these modes: the bundled `@narumitw/pi-plan-mode` package provides `/plan`, which blocks mutations and unsafe shell forms during exploration and hands off to implementation after you approve a plan.

### Persisting a mode

`pi-permissions` keeps the active mode in memory, so a change would otherwise last only for the current session. Piñata patches the extension so a change through `/permissions` or `Shift+Tab` is written back to the config file that owns the effective mode:

- The project-local file (`.pi/extensions/permissions.json`) is updated when it defines `mode`, because its value wins.
- Otherwise the global file (`<agent-dir>/extensions/permissions.json`) is updated.

The write is atomic, keeps other keys (`protectedPaths`, patterns) intact, and leaves the file with `0600` permissions. `/permissions:status` prints which file holds the saved default.

Set `"persistMode": false` to keep mode changes session-scoped. `--permission-mode` and `--dangerously-skip-permissions` leave the saved default alone for that run. Note that persisting survives every mode, including `bypassPermissions`; use the CLI flag when you want a bypassed run without making it the default.

## Safety limitations

Piñata’s permission system is a guardrail, not an operating-system sandbox.

Important limitations include:

- Pattern matching can miss command variants.
- A script written by the `write` tool can contain destructive commands that are not visible when the script is executed.
- Arbitrary Python, Node, shell, or native code can bypass textual command rules.
- Symlinks and filesystem races can change the effective target of an operation.
- Guardrails and `pi-permissions` have different policy models and can produce overlapping prompts.
- `bypassPermissions` does not disable Guardrails.
- Removing `pi-permissions` removes its catastrophic and protected-path checks; it does not create a safer yolo mode.

For a hard security boundary, use an OS-level sandbox such as Landlock, Bubblewrap, containers, or a dedicated unprivileged account.

## Recommendations

1. Keep `bypassPermissions` as the default when you want OMP-like low-friction behavior.
2. Use `fullAuto` or `acceptEdits` if you want approval prompts for dangerous Bash or all Bash commands.
3. Keep `pi-permissions` and Guardrails loaded; `bypassPermissions` does not disable Guardrails.
4. Treat `/tmp` cleanup as a narrow exception, not a general outside-workspace allowance.
5. Add OMP-style structural command analysis and cached approvals where practical.
6. Consider restricted-folder support for sensitive projects.
7. Use an OS sandbox when the threat model requires real containment.

## Future alignment opportunities

Piñata can move closer to OMP and Claude Code by adding:

- Native tool capability tiers
- `always-ask-cached` behavior with per-file/folder grants
- Structural Bash/Zsh policy analysis
- Restricted folders that override every mode
- Clearer separation between approval prompts and destructive-command denial
- A single coordinated policy UI instead of multiple independent extension prompts

These are harness-level improvements. Themes and renderer changes cannot provide them.

## References

- Pi security model: <https://docs.pi.dev/latest/security>
- Pi extension API: <https://docs.pi.dev/latest/extensions>
- OMP approval modes: <https://github.com/can1357/oh-my-pi/blob/main/docs/approval-mode.md>
- OMP approval resolver: <https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/tools/approval.ts>
- OMP Bash approval policy: <https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/tools/bash-approval-policy.ts>
- Claude Code permission modes: <https://code.claude.com/docs/en/permission-modes>
- Claude Code interactive mode: <https://code.claude.com/docs/en/interactive-mode>
