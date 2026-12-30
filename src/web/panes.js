import { escapeHtml } from './util.js?v=1';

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
