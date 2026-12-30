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

      if (!filtered.length) {
        containerEl.innerHTML = `<div class="kanban-empty">${emptyMessages[colName]}</div>`;
        continue;
      }
      let cardsHtml = "";
      for (const card of filtered) {
        const agentObj = state.agents.find((a) => a.handle === card.owner);
        const prof = agentObj?.profile || {
          name: card.owner,
          emoji: (card.owner || "?").slice(0, 1).toUpperCase(),
          color: "#1a73e8",
        };

        const isEmVoo = card.source === "status_em_voo";
        const isCustom = card.source === "custom";
        const sourceBadge = isEmVoo
          ? `<span class="kanban-source-badge badge-em-voo">Em Voo</span>`
          : isCustom
          ? `<span class="kanban-source-badge">Custom</span>`
          : "";

        // Navigation move buttons
        let actionsHtml = "";
        if (colName === "backlog") {
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="in_progress" title="Move to Em Voo">Start ➡️</button>`;
        } else if (colName === "in_progress") {
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="backlog" title="Back to backlog">⬅️</button>`;
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="blocked" title="Mark Blocked">🛑</button>`;
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="done" title="Mark Done">✅</button>`;
        } else if (colName === "blocked") {
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="in_progress" title="Unblock: resume work in Em Voo">🚀 Resume</button>`;
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="done" title="Mark Done: close with proof">✅ Done</button>`;
        } else if (colName === "done") {
          actionsHtml += `<button class="kanban-move-btn" data-move-id="${card.id}" data-target-col="in_progress" title="Reopen to Em Voo">↩️</button>`;
        }

        if (isCustom) {
          actionsHtml += `<button class="kanban-move-btn" data-delete-id="${card.id}" title="Delete custom task">🗑️</button>`;
        }

        cardsHtml += `
          <div class="kanban-card" id="kcard-${escapeHtml(card.id)}" data-task-id="${escapeHtml(card.id)}" data-col="${colName}" draggable="true">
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
              <div class="kanban-card-actions">
                ${actionsHtml}
              </div>
            </div>
          </div>
        `;
      }

      // The archive is bounded; without this the older completed cards are simply
      // unreachable, and a lazy load that hides data behind no affordance is a bug
      // wearing a performance costume.
      const doneMeta = state.board?.columnsMeta?.done;
      if (colName === "done" && doneMeta?.truncated) {
        const hidden = doneMeta.total - doneMeta.returned;
        cardsHtml += `<button type="button" class="kanban-load-more" data-load-more-done>
          ${t("board.loadMoreDone").replace("{n}", String(hidden))}
        </button>`;
      }

      const sig = JSON.stringify(filtered.map(c => [c.id,c.status,c.owner,c.title,c.updated,c.description,c.source]));
      if (containerEl.dataset.sig !== sig) {
        containerEl.innerHTML = cardsHtml;
        containerEl.dataset.sig = sig;
      }
    }

    attachKanbanListeners();
    const loadMoreBtn = document.querySelector("[data-load-more-done]");
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener("click", async () => {
        loadMoreBtn.disabled = true;
        state.doneLimit = (state.doneLimit ?? 25) + 100;
        await fetchBoard();
      });
    }
  }

  function attachKanbanListeners() {
    // 1. Action move buttons
    document.querySelectorAll(".kanban-move-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const deleteId = btn.dataset.deleteId;
        if (deleteId) {
          if (confirm("Delete this custom task?")) {
            deleteTaskCard(deleteId);
          }
          return;
        }

        const taskId = btn.dataset.moveId;
        const targetCol = btn.dataset.targetCol;
        if (taskId && targetCol) {
          moveTaskCard(taskId, targetCol);
        }
      });
    });

    // 2. Drag and drop + card click opening for Task Sheet
    let isDragging = false;
    document.querySelectorAll(".kanban-card").forEach((card) => {
      card.addEventListener("dragstart", (e) => {
        isDragging = true;
        const taskId = card.dataset.taskId;
        e.dataTransfer.setData("text/plain", taskId);
        e.dataTransfer.effectAllowed = "move";
        card.classList.add("is-dragging");
      });

      card.addEventListener("dragend", () => {
        card.classList.remove("is-dragging");
        setTimeout(() => {
          isDragging = false;
        }, 80);
      });

      // Click card to open Ficha (Task Sheet)
      card.addEventListener("click", (e) => {
        if (isDragging) return;
        if (e.target.closest(".kanban-move-btn")) return;
        const taskId = card.dataset.taskId;
        if (taskId) {
          openTaskSheet(taskId);
        }
      });
    });

    // 3. Drop zones on each column list
    document.querySelectorAll(".kanban-cards-list").forEach((list) => {
      list.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        list.classList.add("drag-over");
      });

      list.addEventListener("dragleave", () => {
        list.classList.remove("drag-over");
      });

      list.addEventListener("drop", (e) => {
        e.preventDefault();
        list.classList.remove("drag-over");
        const taskId = e.dataTransfer.getData("text/plain");
        const targetCol = list.dataset.col;
        if (taskId && targetCol) {
          moveTaskCard(taskId, targetCol);
        }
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
