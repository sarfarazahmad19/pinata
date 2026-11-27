# Dirty-tree review — 2026-11-27

Review of the uncommitted changes in `pinata-main` on top of `a324fa5` ("Persist the selected model as the default"). Covers the docs overhaul, the peer no-replay fix, and the session-title provider-stream patch.

## Scope

| Change | Files |
|---|---|
| Docs overhaul: new index + fanned-out reference pages, MR references removed, defaults refreshed | `README.md`, `docs/README.md` (new), `docs/configuration.md` (new), `docs/memory.md` (new), `docs/peer-messaging.md` (new), `docs/permission-modes.md`, `docs/session-titles.md` |
| Peer messaging: no-replay dedupe and idle ack flush | `pi/extensions/peer-messaging.ts`, `checks/peer-messaging.test.mts` |
| Session titles: provider-aware stream for custom provider APIs | `patches/pi-session-title-provider-stream.patch` (new), `nix/packages/pi-packages.nix`, `checks/session-title.test.mts` |

## Verification

| Check | Result |
|---|---|
| `nix flake check` | all checks passed (derivations already built for this tree, 0 rebuilt) |
| `nix build .#pinata --no-link` | `/nix/store/1kwljvmr2m81iy7dmnvacrknrqaij7mc-pinata-1.0.0` |
| `checks/session-title.test.mts` against the patched package | 3/3 pass |
| `checks/peer-messaging.test.mts` against the working extension | 6/6 pass |
| Patch applies in `postInstall` | confirmed: built `@oipsanthony/pi-session-title` contains the `streamSimple` path |

Reproduce the two targeted suites:

```bash
# session titles
PI_CORE_NODE_MODULES=$(
  nix build .#pi-core --no-link --print-out-paths
)/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules \
SESSION_TITLE_PACKAGE=$(
  nix build .#pi-extension-deps --no-link --print-out-paths
)/lib/node_modules/pinata-extensions/node_modules/@oipsanthony/pi-session-title \
node --experimental-strip-types --test checks/session-title.test.mts

# peers
PI_CORE_NODE_MODULES=$(
  nix build .#pi-core --no-link --print-out-paths
)/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules
TMP=$(mktemp -d)
cp pi/extensions/peer-messaging.ts "$TMP/"
ln -s "$PI_CORE_NODE_MODULES" "$TMP/node_modules"
PEER_EXTENSION="$TMP/peer-messaging.ts" \
PINATA_PEERS_BROKER="$PWD/pi/peers/broker.mjs" \
node --experimental-strip-types --test checks/peer-messaging.test.mts
rm -rf "$TMP"
```

## Findings

### Code

| # | Severity | Location | Finding | Suggested fix | Status |
|---|---|---|---|---|---|
| 1 | Low | `pi/extensions/peer-messaging.ts:308` | The idle ack flush can acknowledge a message whose turn has not started. `sessionIsIdle()` is `!agent_run_active && !compacting`; when `sendCustomMessage({triggerTurn:true})` hits Pi's `_isEmittingAgentSettled` branch, the send is deferred to `_deferredSettledActions` while the delivery is already recorded and the ack queued. The next 1 s poll can flush the ack before the deferred run starts, so a crash in that window loses the message (at-least-once becomes at-most-once). | Track injection timestamps and only idle-flush ids older than one poll interval; or flush only ids queued before the previous poll. | Open |
| 2 | Low | `pi/extensions/peer-messaging.ts:312-333` | Residual duplicate-injection race. The dedupe check happens before `await senderInfo(...)`, and `rememberDelivery()` happens after `api.sendMessage`. A concurrent `check_messages` (no `processing` guard, no awaits before its filter) can pass the same check and deliver the message on both paths. Narrowed by the dedupe, not closed. | Add an `inFlightIds` set checked before the await and cleared after injection; keep `rememberDelivery` after `sendMessage` so a send failure stays retryable. | Open |
| 3 | Very low | `pi/extensions/peer-messaging.ts:112-115` | `deliveredIds` is never reset. If `peers.sqlite` is replaced mid-session, AUTOINCREMENT restarts at 1 and recent ids still in the set would be acked and dropped without injection. | Clear `deliveredIds`/`deliveredOrder` when the broker fingerprint or database changes in `start()`. | Open |
| 4 | Nit | `checks/peer-messaging.test.mts:119` | Test still asserts "acks only after settle" but the harness pins `isIdle: () => true`, so it cannot express "no ack while busy". The new ack behavior is validated only through the no-settle replay test. | Make `isIdle` mutable in the harness; assert no ack while a turn is in flight, then settle and assert the ack. | Open |
| 5 | Info | `patches/pi-session-title-provider-stream.patch` | `streamSimple` exists on every real `ModelRegistry`, so the compat `complete()` branch is effectively test-only in production. No guard for a provider that lacks `streamSimple`; the surrounding try/catch degrades to "title failed", same as before. | Optional: fall back when `streamSimple(...)` does not return an object with `result`; otherwise accept. | Accepted |

### Docs (applied during review)

| Severity | Location | Was | Now |
|---|---|---|---|
| Medium | `docs/README.md` temp cleanup | "Recursive deletion beneath temp roots … does not prompt" | Scoped to `/tmp`; notes that `$TMPDIR` paths pass `pi-permissions` but still go through Guardrails |
| Medium | `docs/peer-messaging.md` delivery semantics | "**No replays.**" unconditionally | "**No replays within a session.**"; notes that a restart can produce one duplicate |
| Low | `docs/configuration.md` footer example | Mode before peer count | Peers before mode (status keys sort alphabetically); bullet reordered |
| Low | `README.md` memory section | "sidecar under `<data dir>`" | "sidecar with its data under `<data dir>`" |
| Low | `docs/session-titles.md` additions table | Provider-stream patch missing | Row added |
| Low | `docs/README.md` scope claim | "Anything **not** listed here behaves exactly like upstream Pi" | "Anything not listed here follows upstream Pi" |
| Nit | `README.md`, `docs/peer-messaging.md` message limit | "32 KB" | "32,000 characters" (broker uses `text.length > 32_000`) |
| Nit | `docs/configuration.md` env table | `MNEMOPI_NO_EMBEDDINGS` "recomputed per Mnemopi call" | Set to `1` by the wrapper; bridge derives embeddings per call |

## Suggested commit split

1. **docs: explain how Piñata diverges from Pi**
   `README.md`, `docs/README.md`, `docs/configuration.md`, `docs/memory.md`, `docs/peer-messaging.md`, `docs/permission-modes.md`, `docs/session-titles.md`
   Include all four previously untracked pages or `README.md` links break on a fresh clone.
2. **peers: do not replay a delivered message before its ack lands**
   `pi/extensions/peer-messaging.ts`, `checks/peer-messaging.test.mts`
3. **session-title: dispatch through the provider-aware stream**
   `patches/pi-session-title-provider-stream.patch`, `nix/packages/pi-packages.nix`, `checks/session-title.test.mts`, plus the matching paragraph/table row in `docs/session-titles.md` (split from commit 1 if keeping docs separate).

Note: `patches/pi-session-title-provider-stream.patch` is currently intent-to-add (`git add -N`); add it properly with its nix wiring.

## Follow-ups

- [ ] Decide on findings 1–3 (all small, none blocking).
- [ ] Strengthen the peer test harness with a mutable `isIdle` (finding 4).
- [ ] If the idle flush is reworked for finding 1, update `docs/peer-messaging.md` delivery semantics accordingly.
- [ ] Re-run `nix flake check` after any code change; docs-only edits need no rebuild.
