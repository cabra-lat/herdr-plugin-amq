export function wireGlobals({ lightboxImg, lightboxTitle, lightboxDownloadLink, lightboxModal, lightboxCloseBtn, lightboxBackdrop }) {
  window.openImageLightbox = function (url, filename) {
    lightboxImg.src = url;
    lightboxTitle.textContent = filename || "Image Preview";
    lightboxDownloadLink.href = url;
    lightboxModal.classList.remove("hidden");
  };

  window.closeLightbox = function () {
    lightboxModal.classList.add("hidden");
    lightboxImg.src = "";
  };

  lightboxCloseBtn?.addEventListener("click", window.closeLightbox);
  lightboxBackdrop?.addEventListener("click", window.closeLightbox);

  window.copyCode = function (btn) {
    const pre = btn.closest(".code-block-wrapper").querySelector("pre code");
    if (!pre) return;
    navigator.clipboard.writeText(pre.innerText).then(() => {
      const original = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = original), 2000);
    });
  };
}

export function setupContextMenu(deps) {
  const { state, chatContextMenu, quickReplyTextEl, findMessageById, t, showToast, getActiveSender, attachTemplate, fetchData, statusWarningEl } = deps;
    if (!chatContextMenu) return;

    document.addEventListener("contextmenu", (e) => {
      const targetCard = e.target.closest(".thread-card, .mail-row");
      const targetPresence = e.target.closest(".presence-item");
      const inAppMain = e.target.closest(".app-main, .mail-detail-container, .mail-list-container, .app-sidebar");

      if (!targetCard && !targetPresence && !inAppMain) {
        chatContextMenu.classList.add("hidden");
        return;
      }

      e.preventDefault();

      const sel = window.getSelection();
      const selectedText = sel ? sel.toString().trim() : "";

      let targetMsgId = targetCard?.dataset?.msgId || state.selectedMessageId;
      let targetMsgFrom = targetCard?.dataset?.msgFrom;
      let targetHandle = targetPresence?.querySelector(".presence-name")?.textContent?.trim();

      if (targetCard && targetMsgId) {
        const found = findMessageById(targetMsgId);
        if (found) {
          targetMsgFrom = found.from;
        }
      }

      const activeAuthor = targetMsgFrom || targetHandle;

      state.contextTarget = {
        msgId: targetMsgId,
        msgFrom: activeAuthor,
        handle: targetHandle,
        selectedText,
      };

      if (targetPresence && targetHandle) {
        // Context: Specific Agent in Presence list
        ctxHeaderTitle.textContent = "Agent Swarm";
        ctxHeaderSub.textContent = `@${targetHandle}`;

        ctxReply.style.display = "flex";
        ctxReplyText.textContent = `Message @${targetHandle}`;

        ctxQuote.style.display = "none";

        ctxFilterSender.style.display = "flex";
        ctxFilterSenderText.textContent = `Filter messages from:${targetHandle}`;

        ctxCopyId.style.display = "flex";
        ctxCopyIdText.textContent = `Copy address (${targetHandle}@amq)`;

        ctxRegisterAgent.style.display = "flex";
        ctxRegisterText.textContent = `Configure profile for @${targetHandle}...`;
      } else if (targetCard && targetMsgId) {
        // Context: Specific Message Card or Mail Row
        ctxHeaderTitle.textContent = "Transmission";
        ctxHeaderSub.textContent = activeAuthor ? `@${activeAuthor} • ${targetMsgId}` : targetMsgId;

        ctxReply.style.display = "flex";
        ctxReplyText.textContent = activeAuthor ? `Reply to @${activeAuthor}` : "Reply to transmission";

        ctxQuote.style.display = (selectedText || targetMsgId) ? "flex" : "none";
        ctxQuoteText.textContent = selectedText
          ? `Quote: "${selectedText.slice(0, 24)}..."`
          : "Quote message in reply";

        ctxFilterSender.style.display = activeAuthor ? "flex" : "none";
        ctxFilterSenderText.textContent = `View all from @${activeAuthor}`;

        ctxCopyId.style.display = "flex";
        ctxCopyIdText.textContent = `Copy message ID (${targetMsgId})`;

        ctxRegisterAgent.style.display = "flex";
        ctxRegisterText.textContent = activeAuthor
          ? `Configure profile for @${activeAuthor}...`
          : "Register new agent profile...";
      } else {
        // Context: General Swarm Workspace
        ctxHeaderTitle.textContent = "AGmail Swarm";
        ctxHeaderSub.textContent = `Account: ${state.activeAccount} (${state.total} items)`;

        ctxReply.style.display = "flex";
        ctxReplyText.textContent = "Compose new transmission";

        ctxQuote.style.display = "none";
        ctxFilterSender.style.display = "none";
        ctxCopyId.style.display = "none";

        ctxRegisterAgent.style.display = "flex";
        ctxRegisterText.textContent = "Register new agent profile...";
      }

      const menuWidth = 240;
      const menuHeight = 220;
      let x = e.clientX;
      let y = e.clientY;
      if (x + menuWidth > window.innerWidth) x = window.innerWidth - menuWidth - 8;
      if (y + menuHeight > window.innerHeight) y = window.innerHeight - menuHeight - 8;

      chatContextMenu.style.left = `${Math.max(4, x)}px`;
      chatContextMenu.style.top = `${Math.max(4, y)}px`;
      chatContextMenu.classList.remove("hidden");
    });

    document.addEventListener("click", (e) => {
      if (!chatContextMenu.contains(e.target)) {
        chatContextMenu.classList.add("hidden");
      }
    });

    if (ctxReply) {
      ctxReply.addEventListener("click", () => {
        chatContextMenu.classList.add("hidden");
        const author = state.contextTarget?.msgFrom || state.contextTarget?.handle;
        if (state.contextTarget?.msgId && !mailDetailViewEl.classList.contains("hidden")) {
          state.selectedMessageId = state.contextTarget.msgId;
          quickReplyTextEl.focus();
          if (author && !quickReplyTextEl.value) {
            quickReplyTextEl.value = `@${author} `;
          }
        } else {
          // Open compose dialog pre-addressed to author
          composeModalEl.classList.remove("hidden");
          if (author && composeToEl) {
            composeToEl.value = author;
          }
          composeSubjectEl.focus();
        }
      });
    }

    if (ctxQuote) {
      ctxQuote.addEventListener("click", () => {
        chatContextMenu.classList.add("hidden");
        quickReplyTextEl.focus();
        const quoteText = state.contextTarget?.selectedText || "";
        if (quoteText) {
          const quoted = quoteText.split("\n").map((l) => `> ${l}`).join("\n");
          quickReplyTextEl.value = `${quoted}\n\n${quickReplyTextEl.value}`;
        } else if (state.contextTarget?.msgId) {
          const msg = findMessageById(state.contextTarget.msgId);
          if (msg?.body) {
            const snippet = msg.body.slice(0, 200).split("\n").map((l) => `> ${l}`).join("\n");
            quickReplyTextEl.value = `${snippet}\n\n${quickReplyTextEl.value}`;
          }
        }
      });
    }

    if (ctxFilterSender) {
      ctxFilterSender.addEventListener("click", () => {
        chatContextMenu.classList.add("hidden");
        const author = state.contextTarget?.msgFrom || state.contextTarget?.handle;
        if (author) {
          searchInputEl.value = `from:${author} `;
          state.searchQuery = `from:${author}`;
          state.page = 1;
          fetchData();
        }
      });
    }

    if (ctxCopyId) {
      ctxCopyId.addEventListener("click", () => {
        chatContextMenu.classList.add("hidden");
        const toCopy = state.contextTarget?.msgId || (state.contextTarget?.handle ? `${state.contextTarget.handle}@amq` : "");
        if (toCopy) {
          navigator.clipboard.writeText(toCopy).then(() => {
            showToast(`Copied: ${toCopy}`);
          }).catch(() => {});
        }
      });
    }

    if (ctxRegisterAgent) {
      ctxRegisterAgent.addEventListener("click", () => {
        chatContextMenu.classList.add("hidden");
        const author = state.contextTarget?.msgFrom || state.contextTarget?.handle;
        openRegisterAgentModal(author);
      });
    }
  }

  // ─── Agent Briefs & Profile Configuration ───────────────────────────────────

  async function fetchBriefs() {
    try {
      const res = await fetch("/api/agent-briefs");
      if (res.ok) {
        state.briefs = await res.json();
        renderBriefChips();
      }
    } catch {}
  }

  function renderBriefChips() {
    if (!briefChipsList) return;
    if (!state.briefs || state.briefs.length === 0) {
      briefChipsList.innerHTML = '<span class="brief-chips-loading">No brief files found in .opencode/agents, .agents, .pi</span>';
      return;
    }
    let html = "";
    for (const b of state.briefs) {
      html += `<button type="button" class="brief-chip" data-handle="${escapeHtml(b.handle)}" title="${escapeHtml(b.role || b.description || b.handle)}">${escapeHtml(b.handle)}</button>`;
    }
    briefChipsList.innerHTML = html;

    briefChipsList.querySelectorAll(".brief-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const handle = btn.dataset.handle;
        if (handle) {
          applyBriefByHandle(handle);
        }
      });
    });
  }

  async function applyBriefByHandle(handle) {
    if (!handle) return;
    const cleanHandle = handle.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    newAgentHandleInput.value = cleanHandle;

    // Check in-memory briefs first
    let brief = state.briefs?.find((b) => b.handle === cleanHandle);
    if (!brief) {
      try {
        const res = await fetch(`/api/agent-briefs?handle=${encodeURIComponent(cleanHandle)}`);
        if (res.ok) {
          const data = await res.json();
          brief = data.brief;
        }
      } catch {}
    }

    if (brief) {
      if (newAgentNameInput) {
        newAgentNameInput.value = brief.name || formatAgentTitle(cleanHandle);
      }
      if (newAgentRoleInput) {
        newAgentRoleInput.value = brief.role || brief.description || "";
      }
      if (newAgentModelInput && brief.model) {
        newAgentModelInput.value = brief.model;
      }
      if (newAgentPromptInput) {
        newAgentPromptInput.value = brief.prompt || "";
      }
      if (briefSourceBadge) {
        briefSourceBadge.textContent = brief.source ? `📄 ${brief.source}` : "📄 disk brief";
        briefSourceBadge.style.display = "inline-block";
      }
      showToast(`Pulled brief for @${cleanHandle}`);
    } else {
      // Check existing agent profile in state.agents
      const existing = state.agents.find((a) => a.handle === cleanHandle);
      if (existing?.profile) {
        if (newAgentNameInput) newAgentNameInput.value = existing.profile.name || "";
        if (newAgentRoleInput) newAgentRoleInput.value = existing.profile.role || "";
        if (newAgentModelInput) newAgentModelInput.value = existing.profile.model || "";
        if (newAgentPromptInput) newAgentPromptInput.value = existing.profile.prompt || "";
        if (briefSourceBadge) {
          briefSourceBadge.textContent = existing.profile.briefSource ? `📄 ${existing.profile.briefSource}` : "Saved profile";
          briefSourceBadge.style.display = "inline-block";
        }
      } else {
        if (briefSourceBadge) briefSourceBadge.style.display = "none";
      }
    }
  }

  function openRegisterAgentModal(prefillHandle) {
    if (!registerAgentBackdrop) return;
    registerAgentForm.reset();
    if (briefSourceBadge) {
      briefSourceBadge.style.display = "none";
      briefSourceBadge.textContent = "";
    }

    if (prefillHandle && typeof prefillHandle === "string") {
      if (agentModalTitle) agentModalTitle.textContent = `Configure Profile: @${prefillHandle}`;
      newAgentHandleInput.value = prefillHandle;
      applyBriefByHandle(prefillHandle);
    } else {
      if (agentModalTitle) agentModalTitle.textContent = "Configure Agent Profile";
    }

    fetchBriefs();
    registerAgentBackdrop.classList.remove("hidden");
    if (!prefillHandle) {
      newAgentHandleInput.focus();
    }
  }

  function closeRegisterAgentModal() {
    if (registerAgentBackdrop) registerAgentBackdrop.classList.add("hidden");
  }

}
