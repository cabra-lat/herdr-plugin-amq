# TODO / Refactor plan

## Status (done)
- [x] OpenCode v2 backend: one shared service, many sessions (`amq:<handle>`), no per-agent opencode process.
- [x] Bridge delivery + busy status via opencode-session mode.
- [x] Fleet `--kind opencode-session` provisions sessions (no pane/process).
- [x] AGmail Panes: session messages/tool calls as chat bubbles + compose send.
- [x] Dark theme vars for chat/panes; broad hardcoded-color sweep started.
- [x] Hangout UX: optimistic send, Enter-to-send, 4s poll, preserve focus/scroll, in-place updates.
- [x] Refactor step 1 started: `app.js` is ES module; extracted `util.js`, `api.js`, `panes.js`, `board.js`, `metrics.js`, `mail.js` (partial).
- [x] Refactor step 2 started: `store.js` added; `panesStore` wired/subscribed; panes render reads from store.

## Batch A — finish panes/hangout (first migrated component)
- [x] A1. Make `panesStore` the single source of truth (remove `state.lastPanes/panesFocus/panesLines` mirrors).
- [x] A2. Split panes module into `panes/view.js` (render) + `panes/controller.js` (fetch/poll/actions).
- [x] A3. Keyed DOM patch for chat messages (skip rerender when unchanged key).
- [x] A4. Polling scheduler: pause when hidden, fast while focused, backoff on errors.
- [x] A5. Session prompt endpoint: same-origin done; add explicit UI error states/retry.
- [ ] A6. E2E: send message -> optimistic bubble -> refresh keeps focus -> new reply appears.

## Batch B — complete module split (step 1)
- [~] B1. Extract remaining mail functions to `mail.js` (list/detail/actions/render). (thread/flat/attachments/source/replies done; compose/send/actions remain)
- [x] B2. Extract metrics/settings handlers to `metrics.js`.
- [x] B3. Extract board actions/move/delete to `board.js`.
- [x] B4. Create `dom.js` (selectors) and `state.js` (initial state factory).
- [~] B5. Leave `app.js` as thin bootstrap/wiring only. (state factory wired; still large)

## Batch C — store-driven UI (steps 2-4)
- [ ] C1. `createStore` + selectors + subscribe(render) used by panes/mail/board/metrics.
- [x] C2. Generic keyed list patch helper (`patchList(container, items, key, renderItem, updateItem)`).
- [x] C3. Mail: preserve selection/scroll; no full list rebuild on poll. (thread+flat keyed)
- [x] C4. Board: preserve drag/scroll; patch cards. (keyed patch + delegated actions)
- [ ] C5. Metrics: render from store snapshots.

## Batch D — theme/UX cleanup
- [ ] D1. Replace remaining hardcoded colors with CSS vars (full sweep).
- [ ] D2. Dark-mode audit for mail/board/metrics/dialogs.
- [ ] D3. Loading skeletons + empty/error states consistent.
- [ ] D4. Mobile layout pass for panes chat.

## Batch E — hardening
- [ ] E1. Tests for panes store/controller and message-shape rendering.
- [ ] E2. E2E: panes chat dark mode + no-focus-loss + session prompt.
- [x] E3. Bridge/session mode docs in README (opencode-session quickstart).
- [ ] E4. Release after green checks.

## Working rules
- Small commits, `npm run check` green each batch item.
- No blind full rewrite; migrate one component at a time.
- Prefer DOM patching over `innerHTML = ...` for live-updating views.


## Long-term goals / milestones

### M1 — Reliable mobile dashboard (now)
- [x] Mobile layout hardening + screenshot journey script (`tools/ui-snap.sh`).
- [x] Fix board/panes/metrics mobile spacer (hide mail-view-section when not in mail).
- [ ] Verify on real phone (tunnel): inbox, open thread, reply, board, panes, metrics.
- [ ] Reduce initial payload/parse cost on slow tunnel (cache + smaller first page + lazy detail).

### M2 — Doorbell/notification refactor
- [ ] Define single doorbell contract: source (AMQ inbox/board/coordinator) -> policy (when to notify) -> delivery (opencode-session/herdr/none) -> UI signal.
- [ ] Separate "delivery" from "notification policy" (policy in AGENTS/project config; delivery in bridge backend).
- [ ] Make bridge state/health observable in dashboard (last scan, last delivery, last error, per-agent reason).
- [ ] Dedupe/throttle rules explicit + testable (no duplicate doorbells, no wake on self/no-op, blocked-agent escalation).
- [ ] Add tests for opencode-session doorbell path (busy/idle/offline, prompt payload, failure fallback).

### M3 — Dashboard architecture cleanup
- [ ] Finish app.js decomposition (B1/B5/C1/C3-C5): store-driven mail/board/metrics, thin bootstrap.
- [ ] E2E smoke: load inbox, open thread, send reply, switch board/panes/metrics, mobile viewport.
- [ ] Remove dead code paths/duplicate handlers left from refactor.

### M4 — Swarm operations
- [ ] Fleet up/status/health in one view (sessions, bridge, stale heartbeats, blocked tasks).
- [ ] Clear operator actions: wake agent, reassign, mark blocked, open thread/task.
- [ ] Persisted UI preferences + cached snapshots per account/view for fast reconnect.
