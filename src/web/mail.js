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


export function showMessageDetail(deps) {
  const { state, contentSplitterEl, mailDetailViewEl, threadMessagesListEl, syncSelectedMailRow } = deps;
  state.detailOpen = true;
  contentSplitterEl.classList.add("detail-open");
  mailDetailViewEl.classList.remove("hidden");
  syncSelectedMailRow();
  mailDetailViewEl.scrollTop = 0;
  requestAnimationFrame(() => {
    const latestMessage = threadMessagesListEl.querySelector(".thread-card.expanded") || threadMessagesListEl.lastElementChild;
    if (latestMessage) {
      const detailTop = mailDetailViewEl.getBoundingClientRect().top;
      const headerHeight = mailDetailViewEl.querySelector(".detail-header")?.getBoundingClientRect().height || 0;
      const latestTop = latestMessage.getBoundingClientRect().top - detailTop;
      mailDetailViewEl.scrollTop = Math.max(0, latestTop - headerHeight - 12);
      if (state.readingLayout === "full" || window.matchMedia("(max-width: 768px)").matches) {
        latestMessage.tabIndex = -1;
        latestMessage.focus({ preventScroll: true });
      }
    } else if (state.readingLayout === "full" || window.matchMedia("(max-width: 768px)").matches) {
      mailDetailViewEl.focus({ preventScroll: true });
    }
  });
}

export function hideMessageDetail(deps, restoreFocus = false) {
  const { state, contentSplitterEl, mailDetailViewEl, mailListEl } = deps;
  state.detailOpen = false;
  contentSplitterEl.classList.remove("detail-open");
  mailDetailViewEl.classList.add("hidden");
  if (restoreFocus) {
    requestAnimationFrame(() => mailListEl.querySelector(".mail-row.selected")?.focus({ preventScroll: true }));
  }
}


export async function markMessageRead(message, deps) {
  const { state, renderList } = deps;
  if (state.activeAccount !== "user") return;
  if (!message?.isNew || state.activeAccount === "all") return;
  const account = message.targetAccount || state.activeAccount;
  if (!account || account === "all") return;
  try {
    const res = await fetch(`/api/messages/${encodeURIComponent(message.id)}/read?account=${encodeURIComponent(account)}`, { method: "POST" });
    if (!res.ok) return;
    message.isNew = false;
    const thread = state.items.find((item) => item.threadId === state.selectedThreadId);
    if (thread) thread.hasUnread = (thread.messages || []).some((item) => item.isNew);
    renderList();
  } catch {}
}

export function markThreadRead(messages, deps) {
  const { markMessageRead } = deps;
  return Promise.all((messages || []).filter((message) => message.isNew).map((message) => markMessageRead(message)));
}

export function openThread(thread, deps) {
  const { state, detailSubjectEl, detailThreadBadgeEl, threadMessagesListEl, quickReplyTextEl, smartRepliesChipsEl, escapeHtml, highlightTerms, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, getContextualSmartReplies, markThreadRead, showMessageDetail } = deps;
  state.selectedThreadId = thread.threadId;

  if (state.searchQuery) {
    detailSubjectEl.innerHTML = highlightTerms(escapeHtml(thread.subject || "(no subject)"), state.searchQuery);
  } else {
    detailSubjectEl.textContent = thread.subject || "(no subject)";
  }
  detailThreadBadgeEl.textContent = `#${thread.threadId} (${thread.messageCount})`;

  const msgs = thread.messages || [];
  let html = "";

  msgs.forEach((m, idx) => {
    const isLatest = idx === msgs.length - 1;
    const agentObj = state.agents.find((x) => x.handle === m.from);
    const prof = agentObj?.profile || { name: m.from, emoji: (m.from || "?").slice(0, 1).toUpperCase(), color: "#1a73e8", role: "Persona" };
    const dateStr = m.created ? new Date(m.created).toLocaleString() : "";
    const toStr = Array.isArray(m.to) ? m.to.join(", ") : (m.to || "all");
    const renderedBody = renderMarkdown(m.body);
    const highlightedBody = state.searchQuery ? highlightTerms(renderedBody, state.searchQuery) : renderedBody;
    const attachmentsHtml = renderAttachmentsSection(m.attachments);
    const sourceToolsHtml = renderMessageSourceTools(m);

    html += `
        <div class="thread-card ${isLatest ? "expanded" : "collapsed"}" data-card-idx="${idx}" data-msg-id="${m.id}" data-msg-from="${m.from}">
          <div class="thread-card-header">
            <div class="thread-card-header-left">
              <div class="thread-card-avatar" style="background:${prof.color};color:#fff;">${prof.emoji}</div>
              <strong class="thread-card-author">${prof.name}</strong>
              <span class="thread-card-snippet">${escapeHtml(m.snippet || "")}</span>
            </div>
            <div class="thread-card-date">${dateStr}</div>
          </div>
          <div class="thread-card-body">
            <div style="font-size:12px;color:#5f6368;margin-bottom:12px;">
              <span>from: <strong>${m.from}</strong> (${prof.role}) &lt;${m.from}@amq&gt;</span> •
              <span>to: ${toStr}</span> •
              <span>date: ${dateStr}</span>
            </div>
            <div class="md-content">${highlightedBody}</div>
            ${attachmentsHtml}
            ${sourceToolsHtml}
          </div>
        </div>
      `;
  });

  threadMessagesListEl.innerHTML = html;
  wireMessageSourceTools(threadMessagesListEl);

  threadMessagesListEl.querySelectorAll(".thread-card-header").forEach((header) => {
    header.addEventListener("click", () => {
      const card = header.closest(".thread-card");
      card.classList.toggle("collapsed");
      card.classList.toggle("expanded");
    });
  });

  const latestMsg = msgs[msgs.length - 1];
  state.selectedMessageId = latestMsg ? latestMsg.id : null;
  quickReplyTextEl.value = "";

  const replies = getContextualSmartReplies(latestMsg?.subject || "", latestMsg?.body || "", latestMsg?.kind || "");
  smartRepliesChipsEl.innerHTML = replies
    .map((r) => `<button class="chip" data-text="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
    .join("");

  void markThreadRead(msgs);
  showMessageDetail();
}

export function openSingleMessage(msg, deps) {
  const { state, detailSubjectEl, detailThreadBadgeEl, threadMessagesListEl, quickReplyTextEl, smartRepliesChipsEl, escapeHtml, highlightTerms, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, getContextualSmartReplies, markMessageRead, showMessageDetail } = deps;
  state.selectedMessageId = msg.id;

  if (state.searchQuery) {
    detailSubjectEl.innerHTML = highlightTerms(escapeHtml(msg.subject || "(no subject)"), state.searchQuery);
  } else {
    detailSubjectEl.textContent = msg.subject || "(no subject)";
  }
  detailThreadBadgeEl.textContent = msg.thread ? `#${msg.thread}` : "";

  const agentObj = state.agents.find((x) => x.handle === msg.from);
  const prof = agentObj?.profile || { name: msg.from, emoji: (msg.from || "?").slice(0, 1).toUpperCase(), color: "#1a73e8", role: "Persona" };
  const dateStr = msg.created ? new Date(msg.created).toLocaleString() : "";
  const toStr = Array.isArray(msg.to) ? msg.to.join(", ") : (msg.to || "all");
  const renderedBody = renderMarkdown(msg.body);
  const highlightedBody = state.searchQuery ? highlightTerms(renderedBody, state.searchQuery) : renderedBody;
  const attachmentsHtml = renderAttachmentsSection(msg.attachments);
  const sourceToolsHtml = renderMessageSourceTools(msg);

  threadMessagesListEl.innerHTML = `
      <div class="thread-card expanded" data-msg-id="${msg.id}" data-msg-from="${msg.from}">
        <div class="thread-card-header">
          <div class="thread-card-header-left">
            <div class="thread-card-avatar" style="background:${prof.color};color:#fff;">${prof.emoji}</div>
            <strong class="thread-card-author">${prof.name}</strong>
          </div>
          <div class="thread-card-date">${dateStr}</div>
        </div>
        <div class="thread-card-body">
          <div style="font-size:12px;color:#5f6368;margin-bottom:12px;">
            <span>from: <strong>${msg.from}</strong> (${prof.role}) &lt;${msg.from}@amq&gt;</span> •
            <span>to: ${toStr}</span> •
            <span>date: ${dateStr}</span>
          </div>
          <div class="md-content">${highlightedBody}</div>
          ${attachmentsHtml}
          ${sourceToolsHtml}
        </div>
      </div>
    `;

  wireMessageSourceTools(threadMessagesListEl);
  quickReplyTextEl.value = "";

  const replies = getContextualSmartReplies(msg.subject || "", msg.body || "", msg.kind || "");
  smartRepliesChipsEl.innerHTML = replies
    .map((r) => `<button class="chip" data-text="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
    .join("");

  void markMessageRead(msg);
  showMessageDetail();
}

export function renderFlatList(messages, deps) {
  const { state, formatTimestamp, highlightTerms, mailListEl, openSingleMessage, attachStarListeners } = deps;
  let html = "";
  for (const msg of messages) {
    const isStarred = state.starredIds.has(msg.id);
    const isUnread = msg.isNew;
    const isSelected = state.selectedMessageId === msg.id;
    const dateStr = formatTimestamp(msg.created);

    let badgesHtml = "";
    if (isUnread) badgesHtml += `<span class="tag-badge tag-new">New</span>`;
    if (msg.hasImage) badgesHtml += `<span title="Contains image artifacts">🖼️</span>`;
    if (msg.hasAttachment) badgesHtml += `<span title="Contains file attachments">📎</span>`;
    if ((msg.subject + " " + msg.body).includes("PASS")) badgesHtml += `<span class="tag-badge tag-gate">Gate</span>`;

    const subjectHighlighted = highlightTerms(escapeHtml(msg.subject || "(no subject)"), state.searchQuery);
    const snippetHighlighted = highlightTerms(escapeHtml(msg.snippet || ""), state.searchQuery);
    const senderHighlighted = highlightTerms(escapeHtml(msg.from || "unknown"), state.searchQuery);

    html += `
        <div class="mail-row ${isUnread ? "unread" : "read"} ${isSelected ? "selected" : ""}" data-msg-id="${msg.id}" role="button" tabindex="0" aria-current="${isSelected ? "true" : "false"}">
          <div class="mail-row-actions">
            <button class="star-btn ${isStarred ? "starred" : ""}" data-star-id="${msg.id}" title="Star message">
              ${isStarred ? "★" : "☆"}
            </button>
          </div>
          <div class="mail-sender" title="${msg.from || "unknown"}">
            ${senderHighlighted}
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
      const msgId = row.dataset.msgId;
      const msg = state.items.find((m) => m.id === msgId);
      if (msg) openSingleMessage(msg);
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

  attachStarListeners();
}

export function getContextualSmartReplies(subject = "", body = "", kind = "") {
  const text = (subject + " " + body).toLowerCase();
  if (text.includes("lock") || text.includes("contention") || text.includes("blocked")) {
    return ["Understood, clearing contention on my lane.","Lane clear, proceeding with coordination lock.","Checked, no conflicting process active."];
  }
  if (text.includes("test") || text.includes("verify") || text.includes("gate") || text.includes("pass")) {
    return ["Verification pass confirmed.","Investigating test results on my branch.","Evidence confirmed in logs."];
  }
  if (kind === "todo" || text.includes("todo") || text.includes("claim") || text.includes("task")) {
    return ["Ack, task claimed and starting work.","Acknowledged, on it.","Task noted, will report back with evidence."];
  }
  if (text.includes("question") || text.includes("?") || text.includes("consult")) {
    return ["Reviewing the question, investigating options.","Understood, checking requirements.","Will provide details shortly."];
  }
  return ["Ack, received and processing.","Understood, thank you.","Acknowledged, checking status."];
}
