# TODO (hangout/panes refactor)

- [x] OpenCode v2 session backend (one service, many sessions) for bridge/fleet
- [x] Panes show session messages/tool calls as chat bubbles
- [x] Chat compose sends prompt to session
- [x] Dark mode variables for chat/panes
- [x] Optimistic send + 4s poll + preserve input/scroll on re-render
- [x] Extract `paneCardInnerHTML()` / `wirePaneCard()` helpers
- [x] Make `renderPaneCards()` use helpers (remove duplicated template)
- [x] In-place DOM update when pane handle list unchanged (no full innerHTML rebuild)
- [x] Skip chat DOM patch while user is typing in that pane (but keep status updates) (chat still updates; input preserved)
- [~] Theme sweep: remaining hardcoded colors in dashboard CSS (common surfaces/text/borders mapped; more remain)
- [x] Faster first load / loading skeleton for panes (single session-list call; skeleton text)
- [ ] Session prompt endpoint: auth/guardrails consistent with other mutation routes (needs client header/cookie wiring)
- [x] Enter-to-send in hangout compose
