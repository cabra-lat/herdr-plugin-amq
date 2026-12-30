import { escapeHtml } from './util.js?v=1';
import { postJSON } from './api.js?v=1';

export function renderPaneChat(messages) {
  const items = (Array.isArray(messages) ? messages : []).slice().sort((a,b) => (a?.time?.created||0) - (b?.time?.created||0));
  if (!items.length) return '<div class="pane-chat-empty">(no messages yet)</div>';
  const out = [];
  for (const msg of items) {
    const role = (msg?.info?.role || msg?.role || msg?.type || "unknown");
    const parts = Array.isArray(msg?.parts) ? msg.parts : (Array.isArray(msg?.content) ? msg.content : []);
    let text = "";
    const tools = [];
    if (!parts.length && (msg?.text || msg?.info?.text)) {
      text = String(msg.text || msg.info?.text || "").trim();
    }
    for (const part of parts) {
      const type = part?.type || "text";
      if (type === "text") {
        const t = String(part.text || part.content || "").trim();
        if (t) text += (text ? "\n" : "") + t;
      } else if (type === "tool" || type === "tool-invocation" || type === "tool_call" || type === "tool_use") {
        const name = part.tool || part.name || part.toolName || "tool";
        const state = part.state?.status || part.status || "";
        const input = part.state?.input ?? part.input ?? part.args;
        let summary = "";
        if (input && typeof input === "object") {
          summary = Object.entries(input).slice(0, 2).map(([k,v]) => k + "=" + String(typeof v === "string" ? v : JSON.stringify(v)).slice(0, 60)).join(" ");
        } else if (typeof input === "string" && input) {
          summary = input.slice(0, 120);
        }
        tools.push({ name, state, summary, output: part.state?.output ?? part.output ?? part.result });
      } else if (type === "reasoning") {
        const t = String(part.text || "").trim();
        if (t) text += (text ? "\n" : "") + "💭 " + t.slice(0, 300);
      }
    }
    if (!text && tools.length === 0) continue;
    const side = role === "user" ? "user" : (role === "assistant" ? "assistant" : "system");
    const toolHtml = tools.map(t => `<div class="pane-tool-call"><span class="pane-tool-name">🔧 ${escapeHtml(t.name)}</span>${t.state ? ` <span class="pane-tool-state">${escapeHtml(t.state)}</span>` : ""}${t.summary ? `<div class="pane-tool-summary">${escapeHtml(t.summary)}</div>` : ""}${t.output ? `<div class="pane-tool-out">${escapeHtml(String(t.output).replace(/\s+/g," ").slice(0,220))}</div>` : ""}</div>`).join("");
    out.push(`<div class="pane-chat-msg pane-chat-${side}"><div class="pane-chat-role">${escapeHtml(role)}</div>${text ? `<div class="pane-chat-text">${escapeHtml(text).slice(0,4000)}</div>` : ""}${toolHtml}</div>`);
  }
  return out.length ? out.join("") : '<div class="pane-chat-empty">(no visible messages)</div>';
}

export function paneCardInnerHTML(p, deps) {
  const { state, t, agentStatusView, getAgentTask, agentActivityText, latestHangoutMessage, hangoutTimestamp } = deps;
  const agent = state.agents.find((a) => a.handle === p.handle);
  const statusView = agentStatusView(agent || { handle: p.handle, status: "offline" });
  const task = getAgentTask(p.handle);
  const activity = agent ? agentActivityText(agent, task) : t("panes.noActivity");
  const message = latestHangoutMessage({ handle: p.handle });
  const messageText = message ? message.snippet || message.body || t("panes.noReport") : t("panes.noReport");
  const chat = (p.kind === "opencode-session" && Array.isArray(p.messages))
    ? `<div class="pane-card-output pane-chat">${renderPaneChat(p.messages)}</div>`
    : `<pre class="pane-card-output">${p.ok ? escapeHtml(p.output || "(empty)") : escapeHtml(t("panes.unavailableCard"))}</pre>`;
  return `
          <div class="pane-card-header">
            <strong class="pane-card-name">${escapeHtml(p.handle)}</strong>
            <span class="presence-status-pill ${statusView.tone}"${statusView.stale ? ' data-stale="true"' : ""}>${statusView.label}</span>
            <span class="pane-card-time">${escapeHtml(hangoutTimestamp(p.at))}</span>
          </div>
          <div class="pane-card-sub"><span class="hangout-card-label">${escapeHtml(t("panes.activity"))}</span><strong>${escapeHtml(activity)}</strong></div>
          <div class="pane-card-sub"><span class="hangout-card-label">${escapeHtml(t("panes.task"))}</span><span>${escapeHtml(task ? task.title : t("panes.noTask"))}</span></div>
          <div class="pane-card-sub"><span class="hangout-card-label">${escapeHtml(t("panes.latestReport"))}</span><span class="hangout-message">${escapeHtml(messageText)}</span></div>
              ${chat}
          ${p.kind === "opencode-session" ? `
          <div class="pane-chat-compose">
            <input class="pane-chat-input" data-pane-chat-input="${escapeHtml(p.handle)}" placeholder="Message ${escapeHtml(p.handle)}..." />
            <button type="button" class="btn btn-primary" data-pane-action="chat-send" data-pane-handle="${escapeHtml(p.handle)}">Send</button>
          </div>` : ""}
          <div class="pane-card-actions">
            <button type="button" class="btn btn-secondary" data-pane-action="activity" data-pane-handle="${escapeHtml(p.handle)}">${escapeHtml(t("panes.activityAction"))}</button>
            <button type="button" class="btn btn-primary" data-pane-action="message" data-pane-handle="${escapeHtml(p.handle)}">${escapeHtml(t("panes.messageAction"))}</button>
          </div>`;
}

export function wirePaneCard(card, deps) {
  const { state, fetchPanes, openAgentActivity, openComposeForAgent, showToast } = deps;
  const inputs = card.querySelectorAll('[data-pane-chat-input]');
  inputs.forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const btn = card.querySelector('[data-pane-action="chat-send"]');
        if (btn) btn.click();
      }
    });
  });
  card.querySelectorAll("[data-pane-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const handle = button.dataset.paneHandle;
      if (button.dataset.paneAction === "chat-send") {
        const input = card.querySelector('[data-pane-chat-input="' + CSS.escape(handle) + '"]');
        const text = input ? input.value.trim() : "";
        if (!text) return;
        button.disabled = true;
        const pane = (state.lastPanes || []).find(p => p.handle === handle);
        if (pane) {
          pane.messages = Array.isArray(pane.messages) ? pane.messages : [];
          pane.messages.push({ type: "user", text, time: { created: Date.now() }, optimistic: true });
          const chatEl = card.querySelector('.pane-chat');
          if (chatEl) { chatEl.innerHTML = renderPaneChat(pane.messages); chatEl.scrollTop = chatEl.scrollHeight; }
          if (input) { input.value = ""; input.focus(); }
        } else if (input) { input.value = ""; }
        try {
          const data = await postJSON("/api/session-prompt", { handle, text });
          if (data && data.ok) { setTimeout(() => fetchPanes(), 1200); setTimeout(() => fetchPanes(), 4000); }
          else { showToast((data && data.error) || "Failed to send"); fetchPanes(); }
        } catch (e) { showToast("Failed to send"); }
        finally { button.disabled = false; }
        return;
      }
      const agent = state.agents.find((item) => item.handle === handle);
      if (!agent) return;
      if (button.dataset.paneAction === "activity") {
        openAgentActivity(agent.handle);
      } else {
        openComposeForAgent(agent);
      }
    });
  });
}
