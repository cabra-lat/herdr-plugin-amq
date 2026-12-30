# TODO

## Hangout / OpenCode v2 (done / in progress)
- [x] OpenCode v2 session backend (one service, many sessions) for bridge/fleet
- [x] Panes show session messages/tool calls as chat bubbles
- [x] Chat compose sends prompt to session
- [x] Dark mode variables for chat/panes
- [x] Optimistic send + 4s poll + preserve input/scroll on re-render
- [x] Extract `paneCardInnerHTML()` / `wirePaneCard()` helpers
- [x] In-place DOM update when pane handle list unchanged (no full innerHTML rebuild)
- [x] Enter-to-send in hangout compose
- [x] Faster panes fetch (1 session-list call; skeleton text)
- [x] Session prompt endpoint: same-origin guard (local UI)
- [~] Theme sweep: remaining hardcoded colors in dashboard CSS (common surfaces/text/borders mapped; more remain)

## Big refactor (poor man's component app, no framework)
Goal: make the 4.2k-line `src/web/app.js` maintainable and make UI updates state-driven (no full innerHTML nukes).

- [~] 1. Split web JS into ES modules (`src/web/app.js` entry + `state.js`, `api.js`, `dom.js`, `panes.js`, `board.js`, `mail.js`, `metrics.js`) — panes/util/api/board/metrics/mail(partial) extracted; more mail left
- [~] 2. Introduce tiny store (`createStore(initial, reducer/patch)` + `subscribe(render)`) for shared state (panesStore wired + subscribed)
- [ ] 3. Component helpers: `html`/`render`/`patch` (morph-lite: update text/attrs/children by key, not full innerHTML)
- [~] 4. Panes/Hangout as first migrated component (keeps input focus, appends messages, no flicker) — store-backed render in place
- [ ] 5. Mail list/detail as components (preserve selection/scroll)
- [ ] 6. Board as component (preserve drag/scroll)
- [ ] 7. Metrics/status as component
- [ ] 8. Centralize polling (single scheduler, per-view intervals, pause when hidden)
- [ ] 9. Theme tokens only (no hardcoded colors); dark/light via CSS vars
- [ ] 10. Smoke e2e for panes chat send + refresh-no-focus-loss
