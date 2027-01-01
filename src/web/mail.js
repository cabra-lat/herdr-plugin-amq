export function getActiveSender(state, selected = "") {
  if (state.activeAccount === "all") return "user";
  return selected || state.activeAccount || state.activePersona || "user";
}

import { escapeHtml } from './util.js?v=1';
import { patchList } from './patch.js?v=1';

export function renderThreadList(threads, deps) {
  const { state, formatTimestamp, highlightTerms, mailListEl, openThread, attachStarListeners } = deps;
  patchList(mailListEl, threads, {
    key: (t) => t.threadId,
    create: () => { const el = document.createElement('div'); el.className = 'mail-row'; el.setAttribute('role','button'); el.tabIndex=0; el._bound=false; return el; },
    update: (el, t) => {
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
      el.className = `mail-row ${isUnread ? "unread" : "read"} ${isSelected ? "selected" : ""}`;
      el.dataset.threadId = t.threadId;
      el.setAttribute('aria-current', isSelected ? 'true' : 'false');
      const sig = [isUnread,isStarred,isSelected,dateStr,senders,countSuffix,badgesHtml,subjectHighlighted,snippetHighlighted,sendersHighlighted].join('|');
      if (el.dataset.sig !== sig) {
        el.innerHTML = `
          <div class="mail-row-actions">
            <button class="star-btn ${isStarred ? "starred" : ""}" data-star-id="${t.threadId}" title="Star thread">${isStarred ? "★" : "☆"}</button>
          </div>
          <div class="mail-sender" title="${escapeHtml(senders)}"><span>${sendersHighlighted}</span> ${countSuffix}</div>
          <div class="mail-subject-wrap">
            <span class="mail-subject">${subjectHighlighted}</span>
            <span class="mail-snippet">: ${snippetHighlighted}</span>
            <div class="mail-badges">${badgesHtml}</div>
          </div>
          <div class="mail-date">${dateStr}</div>`;
        el.dataset.sig = sig;
      }
      if (!el._bound) {
        const activate = () => { const thread = state.items.find((x) => x.threadId === el.dataset.threadId); if (thread) openThread(thread); };
        el.addEventListener('click', (e) => { if (!e.target.closest('.star-btn')) activate(); });
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
        el._bound = true;
      }
    }
  });
  attachStarListeners({ state, mailListEl, renderList: deps.renderList });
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
  const { state, detailSubjectEl, detailThreadBadgeEl, threadMessagesListEl, quickReplyTextEl, smartRepliesChipsEl, escapeHtml, highlightTerms, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, getContextualSmartReplies, markThreadRead, showMessageDetail, t, getActiveSender } = deps;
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
    const sourceToolsHtml = renderMessageSourceTools(m, { t, getActiveSender: () => (typeof getActiveSender === 'function' ? getActiveSender(state?.activePersona) : 'user') });

    html += `
        <div class="thread-card ${isLatest ? "expanded" : "collapsed"}" data-card-idx="${idx}" data-msg-id="${escapeHtml(m.id || "")}" data-msg-from="${escapeHtml(m.from || "")}">
          <div class="thread-card-header">
            <div class="thread-card-header-left">
              <div class="thread-card-avatar" style="background:${escapeHtml(prof.color || "#1a73e8")};color:#fff;">${escapeHtml(prof.emoji || "?")}</div>
              <strong class="thread-card-author">${escapeHtml(prof.name || m.from || "")}</strong>
              <span class="thread-card-snippet">${escapeHtml(m.snippet || "")}</span>
            </div>
            <div class="thread-card-date">${escapeHtml(dateStr)}</div>
          </div>
          <div class="thread-card-body">
            <div style="font-size:12px;color:var(--text-secondary);margin-bottom:12px;">
              <span>from: <strong>${escapeHtml(m.from || "")}</strong> (${escapeHtml(prof.role || "")}) &lt;${escapeHtml(m.from || "")}@amq&gt;</span> •
              <span>to: ${escapeHtml(toStr)}</span> •
              <span>date: ${escapeHtml(dateStr)}</span>
            </div>
            <div class="md-content">${highlightedBody}</div>
            ${attachmentsHtml}
            ${sourceToolsHtml}
          </div>
        </div>
      `;
  });

  threadMessagesListEl.innerHTML = html;
  wireMessageSourceTools(threadMessagesListEl, { t, getActiveSender: () => (typeof getActiveSender === 'function' ? getActiveSender(state?.activePersona) : 'user') });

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
  const { state, detailSubjectEl, detailThreadBadgeEl, threadMessagesListEl, quickReplyTextEl, smartRepliesChipsEl, escapeHtml, highlightTerms, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, getContextualSmartReplies, markMessageRead, showMessageDetail, t, getActiveSender } = deps;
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
  const sourceToolsHtml = renderMessageSourceTools(msg, { t, getActiveSender: () => (typeof getActiveSender === 'function' ? getActiveSender(state?.activePersona) : 'user') });

  threadMessagesListEl.innerHTML = `
      <div class="thread-card expanded" data-msg-id="${escapeHtml(msg.id || "")}" data-msg-from="${escapeHtml(msg.from || "")}">
        <div class="thread-card-header">
          <div class="thread-card-header-left">
            <div class="thread-card-avatar" style="background:${escapeHtml(prof.color || "#1a73e8")};color:#fff;">${escapeHtml(prof.emoji || "?")}</div>
            <strong class="thread-card-author">${escapeHtml(prof.name || msg.from || "")}</strong>
          </div>
          <div class="thread-card-date">${escapeHtml(dateStr)}</div>
        </div>
        <div class="thread-card-body">
          <div style="font-size:12px;color:var(--text-secondary);margin-bottom:12px;">
            <span>from: <strong>${escapeHtml(msg.from || "")}</strong> (${escapeHtml(prof.role || "")}) &lt;${escapeHtml(msg.from || "")}@amq&gt;</span> •
            <span>to: ${escapeHtml(toStr)}</span> •
            <span>date: ${escapeHtml(dateStr)}</span>
          </div>
          <div class="md-content">${highlightedBody}</div>
          ${attachmentsHtml}
          ${sourceToolsHtml}
        </div>
      </div>
    `;

  wireMessageSourceTools(threadMessagesListEl, { t, getActiveSender: () => (typeof getActiveSender === 'function' ? getActiveSender(state?.activePersona) : 'user') });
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
  patchList(mailListEl, messages, {
    key: (m) => m.id,
    create: () => { const el = document.createElement('div'); el.className = 'mail-row'; el.setAttribute('role','button'); el.tabIndex=0; el._bound=false; return el; },
    update: (el, msg) => {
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
      el.className = `mail-row ${isUnread ? "unread" : "read"} ${isSelected ? "selected" : ""}`;
      el.dataset.msgId = msg.id;
      el.setAttribute('aria-current', isSelected ? 'true' : 'false');
      const sig = [isStarred,isUnread,isSelected,dateStr,subjectHighlighted,snippetHighlighted,senderHighlighted,badgesHtml].join('|');
      if (el.dataset.sig !== sig) {
        el.innerHTML = `
          <div class="mail-row-actions">
            <button class="star-btn ${isStarred ? "starred" : ""}" data-star-id="${msg.id}" title="Star message">${isStarred ? "★" : "☆"}</button>
          </div>
          <div class="mail-sender" title="${escapeHtml(msg.from || "unknown")}">${senderHighlighted}</div>
          <div class="mail-subject-wrap">
            <span class="mail-subject">${subjectHighlighted}</span>
            <span class="mail-snippet">: ${snippetHighlighted}</span>
            <div class="mail-badges">${badgesHtml}</div>
          </div>
          <div class="mail-date">${dateStr}</div>`;
        el.dataset.sig = sig;
      }
      if (!el._bound) {
        const activate = () => { const m = state.items.find((x) => x.id === el.dataset.msgId); if (m) openSingleMessage(m); };
        el.addEventListener('click', (e) => { if (!e.target.closest('.star-btn')) activate(); });
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
        el._bound = true;
      }
    }
  });
  attachStarListeners({ state, mailListEl, renderList: deps.renderList });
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

export function renderMessageSourceTools(message, deps = {}) {
    const t = deps.t || ((k) => k);
    const getActiveSender = deps.getActiveSender || (() => 'user');
    if (!message || !message.id) return "";
    const account = encodeURIComponent(getActiveSender());
    const id = encodeURIComponent(message.id);
    const url = `/api/messages/${id}/raw?account=${account}`;
    return `
      <div class="message-source-tools">
        <a class="msg-raw-link" href="${url}" target="_blank" rel="noopener"
           title="${escapeHtml(t("mail.seeRaw"))}">${escapeHtml(t("mail.seeRaw"))}</a>
        <button type="button" class="msg-raw-copy" data-msg-id="${escapeHtml(message.id)}"
           title="${escapeHtml(t("mail.copyRaw"))}">${escapeHtml(t("mail.copyRaw"))}</button>
      </div>
    `;
  }

  // Delegated, because the message list is re-rendered wholesale on every fetch and a
  // per-button listener would be lost each time. One listener on the container, resolved by
  // data-msg-id at click time.
export function wireMessageSourceTools(container, deps = {}) {
    const t = deps.t || ((k) => k);
    const getActiveSender = deps.getActiveSender || (() => 'user');
    if (!container) return;
    container.querySelectorAll(".attachment-lightbox-trigger").forEach((el) => {
      const open = () => { if (typeof openImageLightbox === 'function') openImageLightbox(el.dataset.lightboxUrl || '', el.dataset.lightboxName || ''); };
      el.addEventListener("click", open);
      el.addEventListener("keydown", (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
    });
    container.querySelectorAll(".msg-raw-copy").forEach((btn) => {
      btn.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = encodeURIComponent(btn.getAttribute("data-msg-id") || "");
        const account = encodeURIComponent(getActiveSender());
        const original = btn.textContent;
        try {
          const res = await fetch(`/api/messages/${id}/raw?account=${account}&format=json`);
          if (!res.ok) throw new Error(`raw read failed: ${res.status}`);
          const data = await res.json();
          await navigator.clipboard.writeText(data.raw ?? "");
          btn.textContent = t("mail.copiedRaw");
        } catch {
          // Say so. A copy button that silently does nothing is indistinguishable from a
          // message whose source is unavailable, which is the confusion this surface exists
          // to remove.
          btn.textContent = t("mail.rawFailed");
        }
        setTimeout(() => { btn.textContent = original; }, 1500);
      });
    });
  }

export function renderAttachmentsSection(attachments) {
    if (!attachments || !attachments.length) return "";

    const images = attachments.filter((a) => a.isImage);
    const videos = attachments.filter((a) => !a.isImage && a.isVideo);
    const otherFiles = attachments.filter((a) => !a.isImage && !a.isVideo);

    // EVERY row carries its size, not only the file rows. The size is already computed and
    // already on the wire; it was rendered for files and dropped for images and video, which
    // is precisely where a reader cannot otherwise tell a 42-byte deliberate probe from an
    // upload that arrived nearly empty. Presentation only, no new server work.
    const sizeTag = (a) => (a.sizeDisplay ? `<span class="attachment-size">(${escapeHtml(a.sizeDisplay)})</span>` : "");

    let html = `<div class="attachments-container">`;
    html += `<div class="attachments-header"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5a2.5 2.5 0 0 1 5 0v10.5c0 .83-.67 1.5-1.5 1.5s-1.5-.67-1.5-1.5V6H9v9.5a3 3 0 0 0 6 0V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z"/></svg> <span>Attachments & Visual Artifacts (${attachments.length})</span></div>`;

    if (images.length) {
      html += `<div class="attachment-gallery">`;
      for (const img of images) {
        if (!img.exists) {
          html += `
            <div class="attachment-image-card missing" title="Image referenced in transmission but not found on disk: ${escapeHtml(img.originalRef || img.path)}">
              <div class="attachment-thumb-wrap missing-thumb">
                <span class="missing-thumb-icon">⚠️</span>
                <span class="missing-thumb-text">Image not found on disk</span>
              </div>
              <span class="attachment-filename">${escapeHtml(img.name)}</span>
            </div>
          `;
        } else {
          const fileUrl = img.url || `/api/file?path=${encodeURIComponent(img.path)}`;
          html += `
            <div class="attachment-image-card attachment-lightbox-trigger" data-lightbox-url="${escapeHtml(fileUrl)}" data-lightbox-name="${escapeHtml(img.name)}" role="button" tabindex="0">
              <div class="attachment-thumb-wrap">
                <img src="${fileUrl}" alt="${escapeHtml(img.name)}" loading="lazy" onerror="this.onerror=null;this.parentElement.innerHTML='<div class=\\'broken-img\\'>🖼️ ${escapeHtml(img.name)}</div>'">
              </div>
              <span class="attachment-filename">${escapeHtml(img.name)} ${sizeTag(img)}</span>
            </div>
          `;
        }
      }
      html += `</div>`;
    }

    if (videos.length) {
      html += `<div class="attachment-gallery attachment-video-gallery">`;
      for (const vid of videos) {
        if (!vid.exists) {
          html += `
            <div class="attachment-image-card missing" title="Video referenced in transmission but not found on disk: ${escapeHtml(vid.originalRef || vid.path)}">
              <div class="attachment-thumb-wrap missing-thumb">
                <span class="missing-thumb-icon">⚠️</span>
                <span class="missing-thumb-text">Video not found on disk</span>
              </div>
              <span class="attachment-filename">${escapeHtml(vid.name)}</span>
            </div>
          `;
        } else {
          // Same-origin blob/file stream: allowed by media-src 'self'.
          // No Range/206 support yet, so seeking is unavailable — short
          // pilot clips play progressively (use faststart MP4s).
          const fileUrl = vid.url || `/api/file?path=${encodeURIComponent(vid.path)}`;
          html += `
            <div class="attachment-image-card attachment-video-card">
              <div class="attachment-thumb-wrap">
                <video controls preload="metadata" src="${fileUrl}" style="max-width:100%;max-height:320px;"></video>
              </div>
              <span class="attachment-filename">${escapeHtml(vid.name)} ${sizeTag(vid)}</span>
            </div>
          `;
        }
      }
      html += `</div>`;
    }

    if (otherFiles.length) {
      html += `<div class="attachment-files-list">`;
      for (const f of otherFiles) {
        if (!f.exists) {
          html += `
            <div class="attachment-file-chip missing" title="File referenced in transmission but not found on disk: ${escapeHtml(f.originalRef || f.path)}">
              <span class="file-icon">⚠️</span>
              <span class="file-name">${escapeHtml(f.name)}</span>
              <span class="file-missing-badge">missing</span>
            </div>
          `;
        } else {
          const fileUrl = f.url || `/api/file?path=${encodeURIComponent(f.path)}`;
          const icon = f.isLog ? "📄" : "📎";

          html += `
            <a href="${fileUrl}" target="_blank" class="attachment-file-chip" title="${escapeHtml(f.path)}">
              <span class="file-icon">${icon}</span>
              <span class="file-name">${escapeHtml(f.name)}</span>
              ${sizeTag(f)}
              <span class="file-action">↗</span>
            </a>
          `;
        }
      }
      html += `</div>`;
    }

    html += `</div>`;
    return html;
  }


export function wireMailToolbar(deps) {
  const { viewModeThreadsBtn, viewModeFlatBtn, state, fetchData, hideMessageDetail, switchView, renderList } = deps;
  viewModeThreadsBtn?.addEventListener("click", () => {
    viewModeThreadsBtn.classList.add("active");
    viewModeFlatBtn.classList.remove("active");
    state.viewMode = "threads";
    state.page = 1;
    fetchData();
  });
  viewModeFlatBtn?.addEventListener("click", () => {
    viewModeFlatBtn.classList.add("active");
    viewModeThreadsBtn.classList.remove("active");
    state.viewMode = "flat";
    state.page = 1;
    fetchData();
  });
  document.querySelectorAll(".folder-list .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".folder-list .nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.activeFolder = btn.dataset.folder;
      state.page = 1;
      if (state.detailOpen) hideMessageDetail();
      if (state.currentView !== "mail") { switchView("mail"); } else { fetchData(); }
    });
  });
  document.querySelectorAll(".category-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".category-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.activeCategory = btn.dataset.category;
      state.page = 1;
      if (state.detailOpen) hideMessageDetail();
      if (state.currentView !== "mail") { switchView("mail"); } else { renderList(); }
    });
  });
}

export function wireComposeSend(deps) {
  const { openComposeBtn, closeComposeBtn, composeFormEl, composeFromEl, composeToEl, composeSubjectEl, composeThreadEl, composeBodyEl, composeTemplateEl, composeModalEl, getActiveSender, fetchData, state } = deps;
  openComposeBtn?.addEventListener("click", () => {
    composeModalEl.classList.remove("hidden");
    const currentPersona = getActiveSender();
    composeFromEl.value = currentPersona;
    composeFromEl.disabled = state.activeAccount === "all";
    composeSubjectEl.focus();
  });
  composeTemplateEl?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val === "task") { composeSubjectEl.value = "todo: [summary]"; composeBodyEl.value = "Task request (reply needed / ack):\n\nContext:\n[Brief context]\n\nWhat needs to be done:\n- [Action item 1]\n- [Action item 2]\n"; composeToEl.value = "coordinator"; }
    else if (val === "verify") { composeSubjectEl.value = "verify-all: PASS"; composeBodyEl.value = "Verification Report (5 parts):\n1. What was asked: \n2. What was done + files touched: \n3. Evidence (numbers, logs): `bash tools/verify-all.sh --quick`\n4. Blockers / dependencies: none\n5. Board status: updated in STATUS.md\n"; composeToEl.value = "coordinator"; }
    else if (val === "question") { composeSubjectEl.value = "question: [topic]"; composeBodyEl.value = "Question:\n\nContext and alternatives evaluated:\n"; }
    else if (val === "lock") { composeSubjectEl.value = "notice: godot lock coordination"; composeBodyEl.value = "Lock notice:\nLane clear. Using tools/godot-lock.sh only.\npgrep check: clean.\n"; }
  });
  closeComposeBtn?.addEventListener("click", () => { composeModalEl.classList.add("hidden"); });
  composeFormEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const from = getActiveSender(composeFromEl.value);
    const to = composeToEl.value;
    const subject = composeSubjectEl.value;
    const thread = composeThreadEl.value;
    const body = composeBodyEl.value;
    const submitBtn = document.getElementById("compose-submit-btn");
    submitBtn.disabled = true;
    submitBtn.textContent = "Sending...";
    try {
      const res = await fetch("/api/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, to, subject, thread, body }) });
      const data = await res.json();
      if (data.ok) {
        composeModalEl.classList.add("hidden");
        composeSubjectEl.value = "";
        composeBodyEl.value = "";
        composeThreadEl.value = "";
        fetchData();
      } else {
        alert("Send failed: " + (data.error || "unknown"));
      }
    } catch (err) {
      alert("Error: " + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Send";
    }
  });
}

export function wireQuickReply(deps) {
  const { state, quickReplyTextEl, smartRepliesChipsEl, sendQuickReplyBtn, getActiveSender, fetchData } = deps;
  smartRepliesChipsEl.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    quickReplyTextEl.value = chip.dataset.text;
    quickReplyTextEl.focus();
  });
  sendQuickReplyBtn.addEventListener("click", async () => {
    const text = quickReplyTextEl.value.trim();
    if (!text || !state.selectedMessageId) return;
    sendQuickReplyBtn.disabled = true;
    sendQuickReplyBtn.textContent = "Sending...";
    try {
      const currentPersona = getActiveSender();
      const res = await fetch("/api/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: currentPersona, replyToId: state.selectedMessageId, body: text }) });
      const data = await res.json();
      if (data.ok) { quickReplyTextEl.value = ""; fetchData(); }
      else { alert("Error sending reply: " + (data.error || "unknown")); }
    } catch (e) { alert("Error: " + e.message); }
    finally {
      sendQuickReplyBtn.disabled = false;
      sendQuickReplyBtn.innerHTML = `<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg><span>Send Reply (amq)</span>`;
    }
  });
}

export function openComposeForAgent(agent, deps) {
  const { openComposeBtn, composeToEl } = deps;
  openComposeBtn.click();
  if (composeToEl) composeToEl.value = agent.handle;
}

export function wirePagination(deps) {
  const { state, prevPageBtn, nextPageBtn, fetchData } = deps;
  prevPageBtn?.addEventListener("click", () => { if (state.page > 1) { state.page--; fetchData(); } });
  nextPageBtn?.addEventListener("click", () => { if (state.page < state.totalPages) { state.page++; fetchData(); } });
}

export function renderList(deps) {
  const { state, t, escapeHtml, mailListEl, pageInfoEl, prevPageBtn, nextPageBtn, filterInfoEl, getActiveSender, renderThreadList, renderFlatList } = deps;
  if (state.mailError) { mailListEl.innerHTML = `<div class="empty-state">${escapeHtml(`${t("mail.error")}: ${state.mailError}`)}</div>`; return; }
  let filtered = [...state.items];
  if (state.activeCategory === "gate") {
    filtered = filtered.filter((item) => { const text = (item.subject + " " + (item.latestSnippet || item.snippet || "")).toLowerCase(); return text.includes("gate") || text.includes("verify") || text.includes("pass") || text.includes("lock"); });
  } else if (state.activeCategory === "brainstorm") {
    filtered = filtered.filter((item) => { const text = (item.subject + " " + (item.latestSnippet || item.snippet || "")).toLowerCase(); return text.includes("brainstorm") || text.includes("survey") || text.includes("design"); });
  }
  if (state.activeFolder === "starred") {
    filtered = filtered.filter((item) => state.starredIds.has(state.viewMode === "threads" ? item.threadId : item.id));
    state.total = filtered.length; state.totalPages = 1; state.page = 1;
  }
  const countLabel = state.viewMode === "threads" ? t("mail.threads") : t("mail.messages");
  const start = state.total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const end = Math.min(state.page * state.pageSize, state.total);
  pageInfoEl.textContent = state.total > 0 ? `${start}-${end} of ${state.total.toLocaleString()} ${countLabel}` : `0 ${countLabel}`;
  if (prevPageBtn) prevPageBtn.disabled = state.page <= 1;
  if (nextPageBtn) nextPageBtn.disabled = state.page >= state.totalPages;
  const currentPersona = getActiveSender();
  filterInfoEl.textContent = `${t("mail.account")}: ${state.activeAccount} • ${t("mail.persona")}: ${currentPersona} • ${t("mail.mode")}: ${state.viewMode}`;
  if (!filtered.length) { mailListEl.innerHTML = `<div class="empty-state">${escapeHtml(t("mail.empty"))}</div>`; return; }
  if (state.viewMode === "threads") renderThreadList(filtered);
  else renderFlatList(filtered);
}



export function findMessageById(state, id) {
  if (!id) return null;
  if (state.viewMode === "flat") return state.items.find((m) => m.id === id);
  for (const thread of state.items) {
    if (thread.messages) {
      const found = thread.messages.find((m) => m.id === id);
      if (found) return found;
    }
  }
  return null;
}

export function createFetchData(deps) {
  const { state, getActiveSender, renderList, showMailLoading, setMailLoadingStage, hideMailLoading } = deps;
  let fetchInFlight = false;
  let fetchTrailing = false;
  async function fetchData() {
    if (fetchInFlight) { fetchTrailing = true; return; }
    fetchInFlight = true;
    try {
      showMailLoading('Loading… requesting');
      const endpoint = state.viewMode === "threads" ? "/api/threads" : "/api/messages";
      const currentPersona = getActiveSender();
      const params = new URLSearchParams({
        account: state.activeAccount,
        persona: currentPersona,
        folder: state.searchQuery ? "all" : (state.activeFolder === "starred" ? "all" : state.activeFolder),
        query: state.searchQuery,
        page: String(state.page),
        pageSize: String(state.pageSize),
        paginate: "true",
      });
      if (state.activeFolder === "starred") {
        const ids = [...state.starredIds].slice(0, 500);
        if (ids.length) params.set("ids", ids.join(","));
        else { state.items = []; state.total = 0; state.page = 1; state.totalPages = 1; renderList(); hideMailLoading(); return; }
      }
      const res = await fetch(`${endpoint}?${params}`);
      setMailLoadingStage('Loading… received response');
      const data = await res.json();
      if (data && typeof data === "object" && "items" in data) {
        state.mailError = null;
        state.items = data.items || [];
        state.total = data.total || 0;
        state.page = data.page || 1;
        state.totalPages = data.totalPages || 1;
      } else {
        state.items = Array.isArray(data) ? data : [];
        state.total = state.items.length;
        state.page = 1;
        state.totalPages = 1;
      }
      setMailLoadingStage(`Loading… rendering ${(state.items||[]).length} items`);
      renderList();
      hideMailLoading();
    } catch (e) {
      state.mailError = e.message || "unknown error";
      renderList();
      hideMailLoading();
    } finally {
      fetchInFlight = false;
      if (fetchTrailing) { fetchTrailing = false; fetchData(); }
    }
  }
  return fetchData;
}

export function wireSearch(deps) {
  const { state, searchInputEl, searchAutocompleteDropdownEl, searchBarEl, searchSuggestionsListEl, getSearchSuggestions, escapeHtml, updateSearchState, fetchData, headerSearchContainer } = deps;
  let currentSuggestions = [];
  let selectedSuggestionIndex = -1;
  function highlightMatch(text, query) {
    if (!text || !query) return escapeHtml(text);
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx < 0) return escapeHtml(text);
    const before = escapeHtml(text.slice(0, idx));
    const match = escapeHtml(text.slice(idx, idx + query.length));
    const after = escapeHtml(text.slice(idx + query.length));
    return `${before}<strong>${match}</strong>${after}`;
  }
  function renderSuggestions(query) {
    currentSuggestions = getSearchSuggestions(query);
    selectedSuggestionIndex = -1;
    if (!currentSuggestions.length) { searchAutocompleteDropdownEl.classList.add("hidden"); searchBarEl.classList.remove("dropdown-open"); return; }
    const tokens = (query || "").split(/\s+/).filter(Boolean);
    const isTrailingSpace = (query || "").endsWith(" ");
    const activeToken = isTrailingSpace ? "" : (tokens[tokens.length - 1] || "");
    let html = "";
    currentSuggestions.forEach((item, idx) => {
      html += `<div class="suggestion-item" data-token="${escapeHtml(item.token)}" data-index="${idx}"><span class="suggestion-icon">${item.icon}</span><div class="suggestion-content"><span class="suggestion-token">${highlightMatch(item.token, activeToken)}</span><span class="suggestion-desc">${escapeHtml(item.desc)}</span></div></div>`;
    });
    searchSuggestionsListEl.innerHTML = html;
    searchAutocompleteDropdownEl.classList.remove("hidden");
    searchBarEl.classList.add("dropdown-open");
  }
  function hideSearchSuggestions() { searchAutocompleteDropdownEl.classList.add("hidden"); searchBarEl.classList.remove("dropdown-open"); selectedSuggestionIndex = -1; }
  function updateSuggestionSelection() {
    const items = searchSuggestionsListEl.querySelectorAll(".suggestion-item");
    items.forEach((item, idx) => { const isSel = idx === selectedSuggestionIndex; item.classList.toggle("selected", isSel); if (isSel) item.scrollIntoView({ block: "nearest" }); });
  }
  function applySuggestion(token) {
    let val = searchInputEl.value;
    const parts = val.split(/\s+/).filter(Boolean);
    if (parts.length > 0 && !val.endsWith(" ")) {
      const last = parts[parts.length - 1].toLowerCase();
      if (token.toLowerCase().startsWith(last) || (last.includes(":") && token.toLowerCase().startsWith(last.split(":")[0] + ":")) || token.toLowerCase().includes(last)) { parts[parts.length - 1] = token; val = parts.join(" ") + " "; }
      else { val = parts.join(" ") + " " + token + " "; }
    } else { val = (val.trim() ? val.trim() + " " : "") + token + " "; }
    const unique = []; for (const p of val.split(/\s+/).filter(Boolean)) if (!unique.includes(p)) unique.push(p);
    const nextVal = unique.join(" ") + " "; searchInputEl.value = nextVal; state.searchQuery = nextVal.trim(); updateSearchState(); fetchData(); renderSuggestions(nextVal); searchInputEl.focus();
  }
  searchAutocompleteDropdownEl.addEventListener("mousedown", (e) => { e.preventDefault(); });
  searchSuggestionsListEl.addEventListener("click", (e) => { const row = e.target.closest(".suggestion-item"); if (!row) return; const token = row.dataset.token; if (token) applySuggestion(token); });
  searchInputEl.addEventListener("focus", () => { headerSearchContainer.classList.add("search-focused"); renderSuggestions(searchInputEl.value); });
  searchInputEl.addEventListener("blur", () => { setTimeout(() => { headerSearchContainer.classList.remove("search-focused"); hideSearchSuggestions(); }, 150); });
  let searchTimer = null;
  searchInputEl.addEventListener("input", (e) => { clearTimeout(searchTimer); const val = e.target.value; updateSearchState(); renderSuggestions(val); searchTimer = setTimeout(() => { state.searchQuery = val.trim(); fetchData(); }, 200); });
  searchInputEl.addEventListener("keydown", (e) => {
    const isOpen = !searchAutocompleteDropdownEl.classList.contains("hidden");
    if (e.key === "ArrowDown") { if (!isOpen) { renderSuggestions(searchInputEl.value); return; } e.preventDefault(); if (currentSuggestions.length > 0) { selectedSuggestionIndex = (selectedSuggestionIndex + 1) % currentSuggestions.length; updateSuggestionSelection(); } }
    else if (e.key === "ArrowUp") { if (!isOpen) return; e.preventDefault(); if (currentSuggestions.length > 0) { selectedSuggestionIndex = (selectedSuggestionIndex - 1 + currentSuggestions.length) % currentSuggestions.length; updateSuggestionSelection(); } }
    else if (e.key === "Enter") { if (isOpen && selectedSuggestionIndex >= 0 && currentSuggestions[selectedSuggestionIndex]) { e.preventDefault(); applySuggestion(currentSuggestions[selectedSuggestionIndex].token); } else { hideSearchSuggestions(); state.searchQuery = searchInputEl.value.trim(); fetchData(); } }
    else if (e.key === "Escape") { if (isOpen) { e.preventDefault(); hideSearchSuggestions(); } }
  });
  return { hideSearchSuggestions, renderSuggestions };
}

export function updateSearchState(deps) {
  const { searchInputEl, headerSearchContainer, clearSearchBtn } = deps;
  const val = searchInputEl.value.trim();
  if (val.length > 0) { headerSearchContainer.classList.add("has-query"); clearSearchBtn.classList.remove("hidden"); }
  else { headerSearchContainer.classList.remove("has-query"); clearSearchBtn.classList.add("hidden"); }
}
