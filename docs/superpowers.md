# Piñata Superpowers

> **Scope:** what the Superpowers package adds, how its bootstrap is injected, the workflow it enforces, its token cost, and its prerequisites. For the skills primitive itself, see Pi's [skills](https://pi.dev/docs/skills) and [packages](https://pi.dev/docs/packages) documentation.

## Executive summary

Piñata pins [obra/superpowers](https://github.com/obra/superpowers) through the npm release [`@tsubus/pi-superpowers`](https://www.npmjs.com/package/@tsubus/pi-superpowers) at version `7.0.2` and loads it as a native Pi package. It is not a library or a service: it is a software-development methodology delivered as 15 markdown skills plus a bootstrap that makes the agent consult those skills before acting.

The npm package vendors upstream Superpowers. At `7.0.2` all 82 vendored files are byte-identical to the upstream tree; Piñata pins the npm version and integrity hash instead of republishing the skills.

The bootstrap is **always on by design**. Upstream describes the workflows as mandatory, not advisory, and expects them to trigger from the first prompt without any user command. Piñata keeps that behavior unchanged.

## How it is loaded

```text
npm dependency @tsubus/pi-superpowers@7.0.2
  └─ node_modules/@tsubus/pi-superpowers in the extensions package
       └─ listed in settings.json packages
            └─ Pi package manifest
                 ├─ vendor/superpowers/.pi/extensions/superpowers.ts
                 └─ vendor/superpowers/skills/            (15 skills)
```

Pi reads the package's `package.json` manifest, loads the extension, and registers each skill by name and description in the system prompt. Full skill bodies are not loaded until a skill is used.

## The bootstrap

The extension registers a `context` handler that inserts a user-role message before the conversation, after any compaction summaries:

```text
<EXTREMELY_IMPORTANT>
superpowers:using-superpowers bootstrap for pi
...
</EXTREMELY_IMPORTANT>
```

Key properties:

- It is injected on **every provider request**. `context` handler messages are never written to session history, so the bootstrap would disappear on the next turn if it were injected only once.
- It is re-armed on `session_start` and `session_compact`.
- It is skipped if a message already contains the marker.
- It includes a Pi-specific tool mapping (native skills, lowercase tools, no `Task`/`TodoWrite`).

This is upstream's design. It is why the methodology triggers without explicit commands, and why the content is visible to the model but not to the user.

## The workflow it enforces

1. **brainstorming** — draw out intent, play it back, write a spec (`docs/superpowers/specs/`).
2. **using-git-worktrees** — isolated branch/worktree and a clean test baseline.
3. **writing-plans** — 2–5 minute tasks with exact paths, code, and verification (`docs/superpowers/plans/`).
4. **subagent-driven-development** or **executing-plans** — per-task subagents with review, or inline execution with one final review.
5. **test-driven-development** — RED → GREEN → REFACTOR; code written before tests is removed.
6. **requesting-code-review** — review against the plan; critical findings block progress.
7. **finishing-a-development-branch** — verify tests, choose merge/PR/keep/discard, clean up.

Scratch state (brainstorm sessions, SDD progress) goes to `.superpowers/`.

## Skills

| Area | Skills |
|---|---|
| Testing | `test-driven-development`, `verification-before-completion` |
| Debugging | `systematic-debugging`, `diagnosing-superpowers` |
| Collaboration | `brainstorming`, `writing-plans`, `executing-plans`, `dispatching-parallel-agents`, `subagent-driven-development`, `requesting-code-review`, `receiving-code-review`, `using-git-worktrees`, `finishing-a-development-branch` |
| Meta | `writing-skills`, `using-superpowers` |

Invoke one explicitly with `/skill:<name>` when automatic selection misses.

## Selecting a subset

The package loads everything by default. To keep only some skills, or to drop the always-on bootstrap, replace the string entry in `pi/settings.json.template` (or in project `.pi/settings.json`) with the object form. Filters narrow the package manifest; they cannot expose files the package does not declare.

```json
{
  "packages": [
    {
      "source": "@PI_PACKAGES_DIR@/@tsubus/pi-superpowers",
      "extensions": [],
      "skills": [
        "vendor/superpowers/skills/systematic-debugging/SKILL.md",
        "vendor/superpowers/skills/test-driven-development/SKILL.md",
        "vendor/superpowers/skills/receiving-code-review/SKILL.md",
        "vendor/superpowers/skills/verification-before-completion/SKILL.md"
      ]
    }
  ]
}
```

`"extensions": []` disables the bootstrap; the skills still load on demand. Without the bootstrap, automatic selection relies on each skill's description, so use `/skill:<name>` when the model misses. The four skills above have no subagent dependencies.

## Token cost

| Item | Size | Approx. tokens |
|---|---:|---:|
| Bootstrap, injected every request | 3.2 KB | ~800 |
| 15 skill descriptions in the system prompt | 2.5 KB | ~650 |
| Individual skill body when opened | 3–20 KB | ~0.8–4.9k |

The always-on overhead is roughly 1,450 tokens of context. With prefix caching the injected block is stable and mostly free after the first request; providers without caching charge it on every turn. Skill bodies add cost only when used, and remain in context until compaction. The subset above cuts the always-on cost to the skill descriptions only.

## Prerequisites

- **Subagents:** the thorough path (`subagent-driven-development`, `dispatching-parallel-agents`) needs a subagent tool. Piñata does not bundle one. The bootstrap instructs the model to fall back to inline work instead of inventing `Task` calls.
- **Task tracking:** task-list skills expect a todo/task tool. Without one, the mapping falls back to plan files or `TODO.md`.
- **Git:** worktree and branch workflows assume a Git repository.
- **Tests:** TDD and verification steps assume a runnable test command.

## Trust and safety

Superpowers is third-party content. The extension executes no network calls and spawns no processes; it only reads `skills/using-superpowers/SKILL.md` and injects it. The skills themselves can instruct the agent to run shell commands, which still pass through Piñata's permission and guardrail layers.

The bootstrap is behavior-changing by intent. It is not visible in the transcript, so "why is the agent following a methodology?" is answered here rather than by session history.

## Language

The package and its skills contain no Chinese instructions; they are English. Spontaneous Chinese output is a model-side language-switch defect observed in some Chinese-origin models (DeepSeek V4 Flash and its aliases), not something Superpowers injects. See [models and providers](https://pi.dev/docs/models).

## Provenance and updating

The npm package is a republisher, not upstream itself, so treat version bumps as a dependency update:

1. Bump the version in `nix/npm/extensions/package.json`.
2. Refresh the lockfile and dependency hash:

   ```bash
   cd nix/npm/extensions && npm install --package-lock-only --ignore-scripts
   nix build .#pinata --no-link   # reports the new npmDepsHash on mismatch
   ```

3. Verify the vendored tree still matches upstream at the corresponding tag before committing. At 7.0.2 every vendored file matched `obra/superpowers` byte for byte.
4. Review changes to `vendor/superpowers/.pi/extensions/superpowers.ts` and the skills, since the bootstrap and tool mapping are part of the package.
5. Run `nix flake check`; the smoke check asserts the package loads and registers 15 `skill:` commands.

The package has no install scripts and only a peer dependency on the Pi coding agent.

## Validation

- `nix flake check` builds Piñata and runs the smoke check.
- Smoke: the package appears in `pinata list`, generated settings include `@tsubus/pi-superpowers`, and RPC `get_commands` reports all 15 `skill:` commands, including `skill:using-superpowers`.

## References

- Upstream: <https://github.com/obra/superpowers>
- Pi skills and packages: <https://pi.dev/docs/skills>, <https://pi.dev/docs/packages>
- Pi `context` handler semantics: <https://pi.dev/docs/extensions>
