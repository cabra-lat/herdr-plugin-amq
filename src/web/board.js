import { patchList } from './patch.js?v=1';

export function renderBoard(deps) {
    const { state, t, escapeHtml, statTotalEl, statProgressEl, statBlockedEl, statDoneEl, colCountBacklog, colCountInProgress, colCountBlocked, colCountDone, boardAgentFilterBar, cardsBacklogEl, cardsInProgressEl, cardsBlockedEl, cardsDoneEl, fetchBoard, moveTaskCard, deleteTaskCard, openTaskSheet } = deps;
    if (!state.board || !state.board.columns) return;
    const { columns, stats, owners } = state.board;

    // Update Stats Pills
    if (statTotalEl) statTotalEl.textContent = stats.total || 0;
    if (statProgressEl) statProgressEl.textContent = stats.in_progress || 0;
    if (statBlockedEl) statBlockedEl.textContent = stats.blocked || 0;
    if (statDoneEl) statDoneEl.textContent = stats.done || 0;

    if (colCountBacklog) colCountBacklog.textContent = columns.backlog.length;
    if (colCountInProgress) colCountInProgress.textContent = columns.in_progress.length;
    if (colCountBlocked) colCountBlocked.textContent = columns.blocked.length;
    // Show the TRUE total, not what was returned. A header reading "25" on a board with
    // 325 completed cards would be a lie told by a lazy load.
    const doneMeta = state.board?.columnsMeta?.done;
    if (colCountDone) colCountDone.textContent = doneMeta?.total ?? columns.done.length;

    // Render Agent Filter Chips
    if (boardAgentFilterBar) {
      const filterOwners = ["all", ...(owners || [])];
      let chipsHtml = "";
      for (const o of filterOwners) {
        const isActive = state.boardFilterAgent === o;
        const agentObj = state.agents.find((a) => a.handle === o);
        const name = o === "all" ? t("board.allAgents") : (agentObj?.profile?.name || o);
        const emoji = o === "all" ? "👥" : (agentObj?.profile?.emoji || "🤖");
        chipsHtml += `
          <button class="board-filter-chip ${isActive ? "active" : ""}" data-agent="${escapeHtml(o)}">
            <span>${emoji}</span>
            <span>${escapeHtml(name)}</span>
          </button>
        `;
      }
      boardAgentFilterBar.innerHTML = chipsHtml;

      boardAgentFilterBar.querySelectorAll(".board-filter-chip").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.boardFilterAgent = btn.dataset.agent;
          renderBoard(deps);
        });
      });
    }

    const query = (state.boardSearchQuery || "").toLowerCase();

    function filterCards(cardList) {
      return (cardList || []).filter((c) => {
        if (state.boardFilterAgent !== "all" && c.owner !== state.boardFilterAgent) {
          return false;
        }
        if (query) {
          const matchText = `${c.title} ${c.owner} ${c.description || ""}`.toLowerCase();
          if (!matchText.includes(query)) return false;
        }
        return true;
      });
    }

    const colContainers = {
      backlog: cardsBacklogEl,
      in_progress: cardsInProgressEl,
      blocked: cardsBlockedEl,
      done: cardsDoneEl,
    };

    const emptyMessages = {
      backlog: t("board.backlogEmpty"),
      in_progress: t("board.progressEmpty"),
      blocked: t("board.blockedEmpty"),
      done: t("board.doneEmpty"),
    };

    for (const [colName, containerEl] of Object.entries(colContainers)) {
      if (!containerEl) continue;
      const filtered = filterCards(columns[colName]);
      if (colName === "done") {
        // Newest-completed first. Cards only carry created/updated (updated
        // bumps on every stage move), so updated desc approximates
        // "date the card entered this column".
        filtered.sort((a, b) => (b.updated || b.created || "").localeCompare(a.updated || a.created || ""));
      }

      const empty = containerEl.querySelector('.kanban-empty');
      if (!filtered.length) {
        containerEl.innerHTML = `<div class="kanban-empty">${emptyMessages[colName]}</div>`;
        continue;
      }
      if (empty) empty.remove();
      const existingLoadMore = containerEl.querySelector('[data-load-more-done]');
      if (existingLoadMore) existingLoadMore.remove();
      patchList(containerEl, filtered, {
        key: (card) => card.id,
        create: () => { const el = document.createElement('div'); el.className='kanban-card'; el.draggable=true; el._bound=false; return el; },
        update: (el, card) => {
          const agentObj = state.agents.find((a) => a.handle === card.owner);
          const prof = agentObj?.profile || { name: card.owner, emoji: (card.owner || "?").slice(0, 1).toUpperCase(), color: "#1a73e8" };
          const isEmVoo = card.source === "status_em_voo";
          const isCustom = card.source === "custom";
          const sourceBadge = isEmVoo ? `<span class="kanban-source-badge badge-em-voo">Em Voo</span>` : isCustom ? `<span class="kanban-source-badge">Custom</span>` : "";
          let actionsHtml = "";
          if (colName === "backlog") actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="in_progress" title="Move to Em Voo">Start ➡️</button>`;
          else if (colName === "in_progress") { actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="backlog" title="Back to backlog">⬅️</button>`; actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="blocked" title="Mark Blocked">🛑</button>`; actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="done" title="Mark Done">✅</button>`; }
          else if (colName === "blocked") { actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="in_progress" title="Unblock: resume work in Em Voo">🚀 Resume</button>`; actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="done" title="Mark Done: close with proof">✅ Done</button>`; }
          else if (colName === "done") actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="in_progress" title="Reopen to Em Voo">↩️</button>`;
          if (isCustom) actionsHtml += `<button class="kanban-move-btn" data-delete-id="${card.id}" title="Delete custom task">🗑️</button>`;
          const sig = [card.id, card.owner, card.title, card.description||'', card.source||'', colName, prof.emoji, prof.color, prof.name, actionsHtml].join('|');
          el.id = `kcard-${card.id}`;
          el.dataset.taskId = card.id;
          el.dataset.col = colName;
          if (el.dataset.sig !== sig) {
            el.innerHTML = `
            <div class="kanban-card-header">
              <div class="kanban-card-title">${escapeHtml(card.title)}</div>
              ${sourceBadge}
            </div>
            ${card.description ? `<div class="kanban-card-desc">${escapeHtml(card.description)}</div>` : ""}
            <div class="kanban-card-footer">
              <div class="kanban-owner-badge" title="Owner: ${escapeHtml(card.owner)}">
                <div class="kanban-owner-avatar" style="background:${prof.color};">${prof.emoji}</div>
                <span>${escapeHtml(prof.name)}</span>
              </div>
              <div class="kanban-card-actions">${actionsHtml}</div>
            </div>`;
            el.dataset.sig = sig;
          }
          if (!el._bound) {
            let isDragging = false;
            el.addEventListener('dragstart', (e) => { isDragging = true; e.dataTransfer.setData('text/plain', card.id); e.dataTransfer.effectAllowed='move'; el.classList.add('is-dragging'); });
            el.addEventListener('dragend', () => { el.classList.remove('is-dragging'); setTimeout(()=>{ isDragging=false; },80); });
            el.addEventListener('click', (e) => { if (isDragging) return; if (e.target.closest('.kanban-move-btn')) return; openTaskSheet(card.id); });
            el._bound = true;
          }
        }
      });
      const doneMeta = state.board?.columnsMeta?.done;
      if (colName === "done" && doneMeta?.truncated) {
        const hidden = doneMeta.total - doneMeta.returned;
        const btn = document.createElement('button');
        btn.type='button'; btn.className='kanban-load-more'; btn.dataset.loadMoreDone='1';
        btn.textContent = t("board.loadMoreDone").replace("{n}", String(hidden));
        containerEl.appendChild(btn);
      }
    }

    attachKanbanListeners();
    const loadMoreBtn = document.querySelector("[data-load-more-done]");
    if (loadMoreBtn && !loadMoreBtn._bound) {
      loadMoreBtn._bound = true;
      loadMoreBtn.addEventListener("click", async () => {
        loadMoreBtn.disabled = true;
        state.doneLimit = (state.doneLimit ?? 25) + 100;
        await fetchBoard();
      });
    }
  }

  let _kanbanBound = false;
  function attachKanbanListeners() {
    if (_kanbanBound) return;
    _kanbanBound = true;
    document.addEventListener("click", (e) => {
      const btn = e.target.closest(".kanban-move-btn");
      if (!btn) return;
      e.stopPropagation();
      const deleteId = btn.dataset.deleteId;
      if (deleteId) { if (confirm("Delete this custom task?")) deleteTaskCard(deleteId); return; }
      const taskId = btn.dataset.moveId;
      const targetCol = btn.dataset.targetCol;
      if (taskId && targetCol) moveTaskCard(taskId, targetCol);
    });
    document.querySelectorAll(".kanban-cards-list").forEach((list) => {
      list.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; list.classList.add("drag-over"); });
      list.addEventListener("dragleave", () => { list.classList.remove("drag-over"); });
      list.addEventListener("drop", (e) => {
        e.preventDefault(); list.classList.remove("drag-over");
        const taskId = e.dataTransfer.getData("text/plain");
        const targetCol = list.dataset.col;
        if (taskId && targetCol) moveTaskCard(taskId, targetCol);
      });
    });
  }


export async function moveTaskCard(taskId, targetCol, deps) {
  const { state, renderBoard, fetchBoard, getActiveSender, showToast, sheetStageButtons } = deps;
  if (!state.board || !state.board.columns) return;
  let movedTask = null;
  for (const [colName, list] of Object.entries(state.board.columns)) {
    const idx = list.findIndex((t) => t.id === taskId);
    if (idx >= 0) { movedTask = list.splice(idx, 1)[0]; break; }
  }
  if (movedTask) {
    movedTask.status = targetCol;
    state.board.columns[targetCol].unshift(movedTask);
    renderBoard();
  }
  if (state.selectedTaskId === taskId && sheetStageButtons) {
    sheetStageButtons.querySelectorAll(".sheet-stage-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.stage === targetCol);
    });
  }
  try {
    await fetch(`/api/board/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: targetCol, from: getActiveSender(), notify: true }),
    });
    showToast(`Task moved to ${targetCol} (AMQ alert sent)`);
  } catch (err) {
    console.warn("[board] Move task failed:", err.message);
    fetchBoard();
  }
}

export async function deleteTaskCard(taskId, deps) {
  const { state, closeTaskSheet, fetchBoard } = deps;
  if (state.selectedTaskId === taskId) closeTaskSheet();
  try {
    await fetch(`/api/board/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
    fetchBoard();
  } catch (err) {
    alert("Delete failed: " + err.message);
  }
}

export function closeTaskSheet(deps) {
  const { state, taskSheetDrawer, taskSheetBackdrop, sheetWideIcon, sheetWideText } = deps;
  if (taskSheetDrawer) {
    taskSheetDrawer.classList.add("hidden");
    taskSheetDrawer.classList.remove("drawer-wide");
    taskSheetDrawer.removeAttribute("data-tab");
    if (sheetWideIcon) sheetWideIcon.textContent = "↔️";
    if (sheetWideText) sheetWideText.textContent = "Expandir Ficha";
  }
  taskSheetBackdrop?.classList.add("hidden");
  state.selectedTaskId = null;
}

export async function renderSheetTransmissions(task, deps) {
  const { state, sheetThreadList, sheetThreadBadge, sheetTabBadge, fetchTaskTransmissions, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, escapeHtml, refs } = deps;
  if (!task || !sheetThreadList) return;
  const myGen = ++refs.sheetThreadGen;
  const firstPaint = refs.sheetThreadTaskId !== task.id || !sheetThreadList.querySelector(".sheet-msg-card");
  refs.sheetThreadTaskId = task.id;
  if (firstPaint) {
    sheetThreadList.innerHTML = `<div class="sheet-msg-empty"><span>Carregando transmissões...</span></div>`;
  }

  const msgs = await fetchTaskTransmissions(task);
  if (myGen !== refs.sheetThreadGen || state.selectedTaskId !== task.id) return;
  if (sheetThreadBadge) sheetThreadBadge.textContent = msgs.length;
  if (sheetTabBadge) sheetTabBadge.textContent = msgs.length;

  if (!msgs.length) {
    sheetThreadList.innerHTML = `
      <div class="sheet-msg-empty">
        <span>📬 Nenhuma transmissão registrada ainda nesta ficha.</span><br>
        <span style="font-size:11.5px;color:var(--text-muted);margin-top:4px;display:inline-block;">Use o campo abaixo para enviar a primeira ordem ou atualização diretamente pelo AMQ.</span>
      </div>
    `;
    return;
  }

  let html = "";
  msgs.forEach((m, idx) => {
    const isLatest = idx === msgs.length - 1;
    const agentObj = state.agents.find((x) => x.handle === m.from);
    const prof = agentObj?.profile || { name: m.from, emoji: (m.from || "?").slice(0, 1).toUpperCase(), color: "#1a73e8", role: "Persona" };
    const dateStr = m.created ? new Date(m.created).toLocaleString() : "";
    const toStr = Array.isArray(m.to) ? m.to.join(", ") : (m.to || "all");
    const renderedBody = renderMarkdown(m.body || "");
    const attachmentsHtml = renderAttachmentsSection(m.attachments);
    const sourceToolsHtml = renderMessageSourceTools(m);

    html += `
      <div class="sheet-msg-card ${isLatest ? "expanded" : "collapsed"}" data-msg-id="${escapeHtml(m.id)}">
        <div class="sheet-msg-header">
          <div class="sheet-msg-header-left">
            <div class="sheet-msg-avatar" style="background:${prof.color};">${prof.emoji}</div>
            <strong class="sheet-msg-author">${escapeHtml(prof.name)}</strong>
            <span class="sheet-msg-snippet">${escapeHtml(m.snippet || "")}</span>
          </div>
          <div class="sheet-msg-date">${dateStr}</div>
        </div>
        <div class="sheet-msg-body" style="display:${isLatest ? "block" : "none"};">
          <div style="font-size:11.5px;color:#5f6368;margin-bottom:8px;">
            <span>De: <strong>${escapeHtml(m.from || "")}</strong> (${escapeHtml(prof.role)}) &lt;${escapeHtml(m.from || "")}@amq&gt;</span> •
            <span>Para: ${escapeHtml(toStr)}</span> •
            <span>${dateStr}</span>
          </div>
          <div class="md-content">${renderedBody}</div>
          ${attachmentsHtml}
          ${sourceToolsHtml}
        </div>
      </div>
    `;
  });

  sheetThreadList.innerHTML = html;
  wireMessageSourceTools(sheetThreadList);

  sheetThreadList.querySelectorAll(".sheet-msg-header").forEach((hdr) => {
    hdr.addEventListener("click", () => {
      const card = hdr.closest(".sheet-msg-card");
      const body = card.querySelector(".sheet-msg-body");
      if (body.style.display === "none") {
        body.style.display = "block";
        card.classList.remove("collapsed");
        card.classList.add("expanded");
      } else {
        body.style.display = "none";
        card.classList.remove("expanded");
        card.classList.add("collapsed");
      }
    });
  });
}

export function openTaskSheet(taskId, deps) {
  const { state, t, escapeHtml, renderTaskOwnerTip, renderSheetTransmissions, taskSheetBackdrop, taskSheetDrawer, sheetTabsBar, sheetStageButtons, sheetTaskIdPill, sheetTaskTitle, sheetTaskDesc, sheetTaskOwnerBadge, sheetTaskCreated, sheetTaskUpdated, sheetDescExpandText, sheetDescExpandIcon, sheetDispatchFrom, sheetDispatchTo, sheetDispatchBody, getActiveSender, switchSheetTab } = deps;
    if (!taskId) return;
    const foundTask = findTaskById(taskId);
    if (!foundTask) return;

    state.selectedTaskId = taskId;

    // Header info
    if (sheetTaskId) sheetTaskId.textContent = `#${foundTask.id}`;
    if (sheetTaskSource) {
      const isEmVoo = foundTask.source === "status_em_voo";
      const isCustom = foundTask.source === "custom";
      sheetTaskSource.textContent = isEmVoo ? "Em Voo (STATUS.md)" : isCustom ? "Custom AMQ" : "STATUS.md";
      sheetTaskSource.className = `kanban-source-badge ${isEmVoo ? "badge-em-voo" : ""}`;
    }
    if (sheetTaskTitle) sheetTaskTitle.textContent = foundTask.title;

    // Stage buttons
    if (sheetStageButtons) {
      sheetStageButtons.querySelectorAll(".sheet-stage-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.stage === foundTask.status);
      });
    }

    // Populate Owner Select & Avatar
    if (sheetOwnerSelect) {
      let ownerOptions = "";
      const handles = state.agents.map((a) => a.handle);
      if (!handles.includes("coordinator")) handles.unshift("coordinator");

      for (const h of handles) {
        const agentObj = state.agents.find((a) => a.handle === h);
        const name = agentObj?.profile?.name || h;
        const sel = h === foundTask.owner ? "selected" : "";
        optionsHtml = `<option value="${escapeHtml(h)}" ${sel}>@${escapeHtml(h)} (${escapeHtml(name)})</option>`;
        ownerOptions += optionsHtml;
      }
      sheetOwnerSelect.innerHTML = ownerOptions;
      sheetOwnerSelect.value = foundTask.owner || "coordinator";
    }

    if (sheetOwnerAvatar) {
      const currentOwnerObj = state.agents.find((a) => a.handle === foundTask.owner);
      const prof = currentOwnerObj?.profile || {
        name: foundTask.owner,
        emoji: (foundTask.owner || "?").slice(0, 1).toUpperCase(),
        color: "#1a73e8",
      };
      sheetOwnerAvatar.textContent = prof.emoji;
      sheetOwnerAvatar.style.backgroundColor = prof.color;
    }

    // Thread ID
    const threadKey = `agboard/${foundTask.id}`;
    if (sheetThreadId) sheetThreadId.textContent = threadKey;
    if (sheetDispatchThreadPreview) sheetDispatchThreadPreview.textContent = threadKey;

    // Description / Context
    if (sheetTaskDesc) {
      sheetTaskDesc.classList.remove("is-compact-scroll");
      if (sheetDescExpandIcon) sheetDescExpandIcon.textContent = "📖";
      if (sheetDescExpandText) sheetDescExpandText.textContent = "Foco na Descrição";
      sheetTaskDesc.scrollTop = 0;

      const rawDesc = foundTask.description || "";
      if (rawDesc.trim()) {
        sheetTaskDesc.innerHTML = renderMarkdown(rawDesc);
      } else {
        sheetTaskDesc.innerHTML = `<em style="color:var(--text-muted);font-size:13px;">Nenhuma descrição adicional informada para esta tarefa.</em>`;
      }
    }

    // Populate Dispatch From & To
    const handles = state.agents.map((a) => a.handle);
    if (!handles.includes("coordinator")) handles.unshift("coordinator");

    if (sheetDispatchFrom) {
      let fromOptions = "";
      const currentPersona = getActiveSender();
      for (const h of handles) {
        const sel = h === currentPersona ? "selected" : "";
        fromOptions += `<option value="${escapeHtml(h)}" ${sel}>${escapeHtml(h)}</option>`;
      }
      if (!handles.includes("user")) {
        fromOptions += `<option value="user" ${currentPersona === "user" ? "selected" : ""}>user (Human operator)</option>`;
      }
      sheetDispatchFrom.innerHTML = fromOptions;
    }

    if (sheetDispatchTo) {
      let toOptions = "";
      for (const h of handles) {
        const sel = h === foundTask.owner ? "selected" : "";
        toOptions += `<option value="${escapeHtml(h)}" ${sel}>${escapeHtml(h)}</option>`;
      }
      sheetDispatchTo.innerHTML = toOptions;
      sheetDispatchTo.value = foundTask.owner || "coordinator";
    }

    if (sheetDispatchBody) sheetDispatchBody.value = "";

    // Reset view tab to integrated view
    switchSheetTab("all");

    // Render linked transmissions
    renderSheetTransmissions(foundTask);

    // Show drawer
    taskSheetBackdrop?.classList.remove("hidden");
    taskSheetDrawer?.classList.remove("hidden");
  }

  function switchSheetTab(tabName) {
    if (!taskSheetDrawer) return;
    taskSheetDrawer.setAttribute("data-tab", tabName);
    if (sheetTabsBar) {
      sheetTabsBar.querySelectorAll(".sheet-tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
      });
    }
    if (sheetDescBackBtn) {
      sheetDescBackBtn.style.display = tabName === "desc" ? "inline-flex" : "none";
    }
    if (sheetDescExpandIcon && sheetDescExpandText) {
      if (tabName === "desc") {
        sheetDescExpandIcon.textContent = "📜";
        sheetDescExpandText.textContent = "Visão Integrada";
      } else {
        sheetDescExpandIcon.textContent = "📖";
        sheetDescExpandText.textContent = "Foco na Descrição";
      }
    }
  }



export async function fetchBoard(deps) {
  const { state, agentActivityDialog, renderAgentActivity, renderCoordinatorMetrics, renderPaneCards, renderBoard, renderTaskOwnerTip, boardTotalCountEl, taskModalBackdrop, boardStore } = deps;
  try {
    const limit = state.doneLimit ?? 25;
    const res = await fetch(`/api/board?doneLimit=${encodeURIComponent(limit)}`);
    const data = await res.json();
    if (data.ok) {
      state.board = data;
      boardStore?.setState({ board: data });
      if (agentActivityDialog?.open) renderAgentActivity();
      renderCoordinatorMetrics();
      if (state.currentView === "panes") renderPaneCards();
      if (boardTotalCountEl) boardTotalCountEl.textContent = data.stats?.total || 0;
      if (state.currentView === "board") renderBoard();
      if (taskModalBackdrop && !taskModalBackdrop.classList.contains("hidden")) renderTaskOwnerTip();
    }
  } catch (err) {
    console.warn("[board] Failed to fetch board:", err.message);
  }
}

export function setupKanbanBoard(deps) {
  const { state, navViewMail, navViewBoard, navViewPanes, openPanesFocus, switchView, refreshBoardBtn, boardAgentFilter, boardSearch, createTaskBtn, taskModalBackdrop, closeTaskModalBtn, cancelTaskBtn, taskForm, sheetDispatchBtn, getActiveSender, showToast, fetchBoard, findTaskById, renderSheetTransmissions, renderTaskOwnerTip, taskOwnerSelect, closeTaskSheet, taskSheetBackdrop, closeSheetBtn, sheetStageButtons, sheetWideBtn, taskSheetDrawer, sheetWideIcon, sheetWideText, sheetDescExpandBtn, sheetTaskDesc, sheetDescExpandIcon, sheetDescExpandText, sheetTabsBar, switchSheetTab } = deps;
    // Navigation view switching
    navViewMail?.addEventListener("click", () => switchView("mail"));
    navViewBoard?.addEventListener("click", () => switchView("board"));
    navViewPanes?.addEventListener("click", () => openPanesFocus(null));
    navViewMetrics?.addEventListener("click", () => switchView("metrics"));
    refreshPanesBtn?.addEventListener("click", () => fetchPanes());
    panesLinesSelect?.addEventListener("change", () => {
      const lines = parseInt(panesLinesSelect.value, 10) || 40;
      panesStore.setState({ lines });
      fetchPanes();
    });
    clearPanesFocusBtn?.addEventListener("click", () => openPanesFocus(null));

    // Board search filter
    boardSearchInput?.addEventListener("input", (e) => {
      state.boardSearchQuery = e.target.value.trim();
      renderBoard();
    });

    // Refresh & sync button
    refreshBoardBtn?.addEventListener("click", () => {
      fetchBoard();
    });

    // New task modal triggers
    openNewTaskBtn?.addEventListener("click", openNewTaskModal);
    closeTaskModalBtn?.addEventListener("click", closeNewTaskModal);
    cancelTaskBtn?.addEventListener("click", closeNewTaskModal);
    newTaskForm?.addEventListener("submit", submitNewTask);
    taskOwnerSelect?.addEventListener("change", renderTaskOwnerTip);

    taskModalBackdrop?.addEventListener("click", (e) => {
      if (e.target === taskModalBackdrop) closeNewTaskModal();
    });

    // Task Sheet triggers
    closeTaskSheetBtn?.addEventListener("click", closeTaskSheet);
    sheetBackBtn?.addEventListener("click", closeTaskSheet);
    sheetDescBackBtn?.addEventListener("click", () => switchSheetTab("all"));
    taskSheetBackdrop?.addEventListener("click", closeTaskSheet);

    sheetTabsBar?.addEventListener("click", (e) => {
      const btn = e.target.closest(".sheet-tab-btn");
      if (!btn) return;
      const tab = btn.dataset.tab;
      if (tab) switchSheetTab(tab);
    });

    sheetDescExpandBtn?.addEventListener("click", () => {
      const currentTab = taskSheetDrawer?.getAttribute("data-tab") || "all";
      switchSheetTab(currentTab === "desc" ? "all" : "desc");
    });

    sheetWideBtn?.addEventListener("click", () => {
      if (!taskSheetDrawer) return;
      const isWide = taskSheetDrawer.classList.toggle("drawer-wide");
      if (sheetWideIcon) sheetWideIcon.textContent = isWide ? "><" : "↔️";
      if (sheetWideText) sheetWideText.textContent = isWide ? "Recolher Ficha" : "Expandir Ficha";
    });

    sheetCopyIdBtn?.addEventListener("click", () => {
      if (state.selectedTaskId) {
        navigator.clipboard.writeText(state.selectedTaskId).then(() => {
          showToast(`ID copiado: ${state.selectedTaskId}`);
        }).catch(() => {});
      }
    });

    sheetRefreshThreadBtn?.addEventListener("click", () => {
      if (state.selectedTaskId) {
        const task = findTaskById(state.selectedTaskId);
        if (task) renderSheetTransmissions(task);
      }
    });

    sheetStageButtons?.addEventListener("click", async (e) => {
      const btn = e.target.closest(".sheet-stage-btn");
      if (!btn) return;
      const targetStage = btn.dataset.stage;
      if (state.selectedTaskId && targetStage) {
        await moveTaskCard(state.selectedTaskId, targetStage);
        sheetStageButtons.querySelectorAll(".sheet-stage-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.stage === targetStage);
        });
        setTimeout(async () => {
          const task = findTaskById(state.selectedTaskId);
          if (task) renderSheetTransmissions(task);
        }, 350);
      }
    });

    sheetOwnerSelect?.addEventListener("change", async () => {
      const newOwner = sheetOwnerSelect.value;
      if (state.selectedTaskId && newOwner) {
        try {
          await fetch(`/api/board/tasks/${encodeURIComponent(state.selectedTaskId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              owner: newOwner,
              from: getActiveSender(),
              notify: true,
            }),
          });
          showToast(`Responsável alterado para @${newOwner} (notificação enviada)`);
          await fetchBoard();
          openTaskSheet(state.selectedTaskId);
        } catch (err) {
          alert("Erro ao alterar responsável: " + err.message);
        }
      }
    });

    sheetDispatchChips?.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      const tpl = chip.dataset.tpl;
      const task = findTaskById(state.selectedTaskId);
      const title = task?.title || "tarefa";

      if (tpl === "status") {
        sheetDispatchBody.value = `Status update requested for task: ${title}\n\nPlease report current verification gates and blockers.`;
      } else if (tpl === "block") {
        sheetDispatchBody.value = `⚠️ Task blocked: ${title}\n\nBlocker reason: [Descreva o bloqueio]\nAssistance needed from: [coordinator/outro agente]`;
      } else if (tpl === "done") {
        sheetDispatchBody.value = `✅ Task completed: ${title}\n\nEvidence / proof:\n- Verification command: bash tools/verify-all.sh --quick\n- Result: PASS`;
      } else if (tpl === "ack") {
        sheetDispatchBody.value = `ACK. Order received for task: ${title}. Work in progress.`;
      }
      sheetDispatchBody.focus();
    });

    sheetDispatchSendBtn?.addEventListener("click", async () => {
      if (!state.selectedTaskId) return;
      const bodyVal = sheetDispatchBody?.value.trim();
      if (!bodyVal) {
        alert("Digite uma mensagem para transmitir.");
        sheetDispatchBody?.focus();
        return;
      }

      const fromVal = getActiveSender(sheetDispatchFrom?.value || "");
      const toVal = sheetDispatchTo?.value || "coordinator";
      const task = findTaskById(state.selectedTaskId);

      sheetDispatchSendBtn.disabled = true;
      sheetDispatchSendBtn.innerHTML = `<span>Enviando...</span>`;

      try {
        const res = await fetch("/api/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            from: fromVal,
            to: [toVal],
            subject: `[AGboard] ${task ? task.title.slice(0, 50) : "Task update"}`,
            body: bodyVal,
            thread: `agboard/${state.selectedTaskId}`,
            kind: "task",
          }),
        });

        const data = await res.json();
        if (data.ok) {
          if (sheetDispatchBody) sheetDispatchBody.value = "";
          showToast(`Transmissão AMQ enviada para @${toVal}!`);
          await fetchData();
          const updatedTask = findTaskById(state.selectedTaskId);
          if (updatedTask) renderSheetTransmissions(updatedTask);
        } else {
          alert("Falha ao enviar transmissão: " + (data.error || "desconhecido"));
        }
      } catch (err) {
        alert("Erro: " + err.message);
      } finally {
        sheetDispatchSendBtn.disabled = false;
        sheetDispatchSendBtn.innerHTML = `
          <svg viewBox="0 0 24 24"><path fill="currentColor" d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
          <span>Enviar Transmissão (AMQ)</span>
        `;
      }
    });

    // Close on Escape key
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (taskSheetDrawer && !taskSheetDrawer.classList.contains("hidden")) {
          closeTaskSheet();
        }
      }
    });
  }

  // ─── Mobile Responsiveness & Drawer Setup ───────────────────────────────────

  function setupMobileLayout() {
    if (toggleSidebarBtn && sidebarBackdrop) {
      const isMobile = () => window.matchMedia("(max-width: 768px)").matches;
      toggleSidebarBtn.addEventListener("click", () => {
        if (isMobile()) {
          document.body.classList.toggle("sidebar-open");
          sidebarBackdrop.classList.toggle("hidden", !document.body.classList.contains("sidebar-open"));
        } else {
          // Desktop uses an in-flow collapse; it must not show the mobile
          // full-screen backdrop or dim the application.
          document.body.classList.toggle("sidebar-collapsed");
        }
      });

      sidebarBackdrop.addEventListener("click", () => {
        document.body.classList.remove("sidebar-open");
        sidebarBackdrop.classList.add("hidden");
      });

      window.addEventListener("resize", () => {
        if (!isMobile()) {
          document.body.classList.remove("sidebar-open");
          sidebarBackdrop.classList.add("hidden");
        }
      });

      // On mobile, clicking any nav folder item closes drawer
      document.querySelectorAll(".folder-list .nav-item, .sidebar-views-nav .view-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (window.innerWidth <= 768) {
            document.body.classList.remove("sidebar-open");
            sidebarBackdrop.classList.add("hidden");
          }
        });
      });
    }
  }

  // ─── Pull / Scroll Down to Reload ──────────────────────────────────────────

  function setupPullToRefresh() {
    const ptrEl = document.getElementById("pull-to-refresh");
    const ptrLabel = document.getElementById("ptr-label");
    if (!ptrEl) return;

    let startY = 0;
    let currentY = 0;
    let isPulling = false;
    let isRefreshing = false;
    const threshold = 50;

    function getActiveScrollableContainer() {
      if (state.currentView === "board") {
        return document.querySelector(".kanban-grid") || boardViewSection;
      }
      if (state.detailOpen && !mailDetailViewEl.classList.contains("hidden")) {
        return mailDetailViewEl;
      }
      return mailListViewEl;
    }

    function isAtTop() {
      const container = getActiveScrollableContainer();
      if (!container) return window.scrollY <= 0;
      return container.scrollTop <= 1 && window.scrollY <= 0;
    }

    async function triggerReload() {
      if (isRefreshing) return;
      isRefreshing = true;
      ptrEl.classList.remove("pulling", "ready");
      ptrEl.classList.add("refreshing");
      if (ptrLabel) ptrLabel.textContent = "Atualizando dados...";

      try {
        await Promise.allSettled([
          fetchStatus(),
          fetchAgents(),
          fetchBriefs(),
          fetchWorktrees(),
          fetchData(),
          fetchBoard(),
        ]);
        if (ptrLabel) ptrLabel.textContent = "Atualizado!";
      } catch {
        if (ptrLabel) ptrLabel.textContent = "Erro ao atualizar";
      } finally {
        setTimeout(() => {
          ptrEl.classList.remove("refreshing");
          ptrEl.style.height = "0px";
          ptrEl.style.maxHeight = "0px";
          if (ptrLabel) ptrLabel.textContent = "Puxe para atualizar";
          isRefreshing = false;
        }, 400);
      }
    }

    // Touch events for mobile pull-to-refresh
    document.addEventListener("touchstart", (e) => {
      if (isRefreshing) return;
      if (isAtTop() && e.touches.length === 1) {
        startY = e.touches[0].clientY;
        currentY = startY;
        isPulling = true;
      }
    }, { passive: true });

    document.addEventListener("touchmove", (e) => {
      if (!isPulling || isRefreshing) return;
      currentY = e.touches[0].clientY;
      const diff = currentY - startY;

      if (diff > 0 && isAtTop()) {
        const pullDist = Math.min(70, diff * 0.45);
        ptrEl.classList.add("pulling");
        ptrEl.style.height = `${pullDist}px`;
        ptrEl.style.maxHeight = `${pullDist}px`;

        if (pullDist >= threshold) {
          ptrEl.classList.add("ready");
          if (ptrLabel) ptrLabel.textContent = "Solte para atualizar";
        } else {
          ptrEl.classList.remove("ready");
          if (ptrLabel) ptrLabel.textContent = "Puxe para atualizar";
        }
      } else {
        ptrEl.classList.remove("pulling", "ready");
        ptrEl.style.height = "0px";
        ptrEl.style.maxHeight = "0px";
      }
    }, { passive: true });

    document.addEventListener("touchend", () => {
      if (!isPulling || isRefreshing) return;
      isPulling = false;
      const diff = currentY - startY;
      const pullDist = Math.min(70, diff * 0.45);

      if (pullDist >= threshold && isAtTop()) {
        triggerReload();
      } else {
        ptrEl.classList.remove("pulling", "ready");
        ptrEl.style.height = "0px";
        ptrEl.style.maxHeight = "0px";
      }
    });

    // Click on indicator also triggers reload
    ptrEl.addEventListener("click", () => {
      triggerReload();
    });
  }

