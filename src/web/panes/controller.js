import { renderPaneChat } from './view.js';
import { postJSON } from '../api.js?v=1';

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
          else { showToast((data && data.error) || "Failed to send — retry"); const inp = card.querySelector('[data-pane-chat-input="' + CSS.escape(handle) + '"]'); if (inp && !inp.value) inp.value = text; fetchPanes(); }
        } catch (e) { showToast("Failed to send — retry"); const inp = card.querySelector('[data-pane-chat-input="' + CSS.escape(handle) + '"]'); if (inp && !inp.value) inp.value = text; }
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
