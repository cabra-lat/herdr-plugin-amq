import { escapeHtml } from './util.js?v=1';

export function renderThreadList(threads, deps) {
  const { state, formatTimestamp, highlightTerms, mailListEl, openThread, attachStarListeners } = deps;
  let html = "";
  for (const t of threads) {
    const isUnread = t.hasUnread;
    const isStarred = state.starredIds.has(t.threadId);
    const isSelected = state.selectedThreadId === t.threadId;
    const dateStr = formatTimestamp(t.latestCreated);

    const senders = t.participants.join(", ");
    const countSuffix = t.messageCount > 1 ? `<span class="thread-count-badge">(${t.messageCount})</span>` : "";

    let badgesHtml = "";
    if (isUnread) badgesHtml += `<span class="tag-badge tag-new">New</span>`;
    if (t.hasImage) badgesHtml += `<span title="Contains image artifacts">🖼️</span>`;
    if (t.hasAttachment) badgesHtml += `<span title="Contains file attachments">📎</span>`;
    if ((t.subject + " " + t.latestSnippet).includes("PASS")) badgesHtml += `<span class="tag-badge tag-gate">Gate</span>`;

    const subjectHighlighted = highlightTerms(escapeHtml(t.subject || "(no subject)"), state.searchQuery);
    const snippetHighlighted = highlightTerms(escapeHtml(t.latestSnippet || ""), state.searchQuery);
    const sendersHighlighted = highlightTerms(escapeHtml(senders), state.searchQuery);

    html += `
        <div class="mail-row ${isUnread ? "unread" : "read"} ${isSelected ? "selected" : ""}" data-thread-id="${t.threadId}" role="button" tabindex="0" aria-current="${isSelected ? "true" : "false"}">
          <div class="mail-row-actions">
            <button class="star-btn ${isStarred ? "starred" : ""}" data-star-id="${t.threadId}" title="Star thread">
              ${isStarred ? "★" : "☆"}
            </button>
          </div>
          <div class="mail-sender" title="${senders}">
            <span>${sendersHighlighted}</span> ${countSuffix}
          </div>
          <div class="mail-subject-wrap">
            <span class="mail-subject">${subjectHighlighted}</span>
            <span class="mail-snippet">: ${snippetHighlighted}</span>
            <div class="mail-badges">${badgesHtml}</div>
          </div>
          <div class="mail-date">${dateStr}</div>
        </div>
      `;
  }

  mailListEl.innerHTML = html;

  mailListEl.querySelectorAll(".mail-row").forEach((row) => {
    const activate = () => {
      const threadId = row.dataset.threadId;
      const thread = state.items.find((t) => t.threadId === threadId);
      if (thread) openThread(thread);
    };
    row.addEventListener("click", (e) => {
      if (!e.target.closest(".star-btn")) activate();
    });
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    });
  });

  attachStarListeners({ state, mailListEl, renderList });
}


export function attachStarListeners(deps) {
  const { state, mailListEl, renderList } = deps;
  mailListEl.querySelectorAll(".star-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.starId;
      if (state.starredIds.has(id)) state.starredIds.delete(id);
      else state.starredIds.add(id);
      localStorage.setItem("agmail_starred", JSON.stringify([...state.starredIds]));
      renderList();
    });
  });
}

export function syncSelectedMailRow(deps) {
  const { state, mailListEl } = deps;
  mailListEl.querySelectorAll(".mail-row").forEach((row) => {
    const selected = state.viewMode === "threads"
      ? row.dataset.threadId === state.selectedThreadId
      : row.dataset.msgId === state.selectedMessageId;
    row.classList.toggle("selected", selected);
    row.setAttribute("aria-current", selected ? "true" : "false");
  });
}
