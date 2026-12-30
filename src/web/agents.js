export function setupRegisterAgentModal(deps) {
  const { registerAgentBtn, registerAgentModal, cancelRegisterAgentBtn, registerAgentForm, agentDisplayNameInput, agentHandleInput, agentBranchInput, fetchAgents, fetchWorktrees } = deps;

    if (openRegisterAgentBtn) {
      openRegisterAgentBtn.addEventListener("click", () => openRegisterAgentModal());
    }
    if (closeRegisterAgentBtn) {
      closeRegisterAgentBtn.addEventListener("click", closeRegisterAgentModal);
    }
    if (cancelRegisterAgentBtn) {
      cancelRegisterAgentBtn.addEventListener("click", closeRegisterAgentModal);
    }

    if (pullDiskBriefBtn) {
      pullDiskBriefBtn.addEventListener("click", () => {
        const handle = newAgentHandleInput.value.trim();
        if (handle) {
          applyBriefByHandle(handle);
        } else {
          showToast("Enter an agent handle first");
        }
      });
    }

    let handleDebounce;
    if (newAgentHandleInput) {
      newAgentHandleInput.addEventListener("input", () => {
        clearTimeout(handleDebounce);
        handleDebounce = setTimeout(() => {
          const val = newAgentHandleInput.value.trim().toLowerCase();
          const match = state.briefs?.find((b) => b.handle === val);
          if (match) {
            applyBriefByHandle(val);
          }
        }, 400);
      });
    }

    if (registerAgentForm) {
      registerAgentForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const handle = newAgentHandleInput.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        if (!handle) return;

        const payload = {
          handle,
          name: newAgentNameInput.value.trim() || undefined,
          role: newAgentRoleInput.value.trim() || undefined,
          model: (newAgentModelInput?.value || "").trim() || null,
          prompt: newAgentPromptInput ? newAgentPromptInput.value.trim() || undefined : undefined,
        };

        try {
          const res = await fetch("/api/agents", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (data.ok) {
            closeRegisterAgentModal();
            await fetchAgents();
            await fetchBriefs();
            showToast(`Agent @${handle} saved successfully!`);
          } else {
            alert(`Failed to save agent: ${data.error || "Unknown error"}`);
          }
        } catch (err) {
        hideMailLoading();
          alert(`Error: ${err.message}`);
        }
      });
    }
  }

  // A bare sample count is a silent window: "350" on a history that dropped 150 older
  // samples reads identically to "350" on one that never had them. When anything was
  // dropped, say so and name the span, so the number can be interpreted.
  function formatHistoryWindow(history) {
    const samples = history?.samples?.length ?? 0;
    const retention = history?.retention || {};
    if (retention.mode !== "window" || !retention.droppedOld) return String(samples);
    return t("metrics.historyWindowed")
      .replace("{shown}", String(samples))
      .replace("{total}", String(retention.total ?? samples))
      .replace("{window}", formatMetricDuration(retention.windowMs));
  }

  // ─── Swarm Coordination Kanban Board ───────────────────────────────────────

  async function fetchBoard() { return fetchBoardView({ state, agentActivityDialog, renderAgentActivity, renderCoordinatorMetrics, renderPaneCards, renderBoard, renderTaskOwnerTip, boardTotalCountEl, taskModalBackdrop, boardStore }); }

  let panesPollMs = 4000;
  let panesPollTimer = null;
  function stopPanesPoll() { if (panesPollTimer) { clearTimeout(panesPollTimer); panesPollTimer = null; } }
  function schedulePanesPoll() {
    stopPanesPoll();
    panesPollTimer = setTimeout(async () => {
      if (state.currentView === 'panes' && !document.hidden) await fetchPanes();
      if (state.currentView === 'panes') schedulePanesPoll();
    }, panesPollMs);
  }
  function startPanesPoll() { panesPollMs = 4000; schedulePanesPoll(); }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.currentView === 'panes') { panesPollMs = 4000; fetchPanes(); schedulePanesPoll(); }
  });

  function switchView(viewName) {
    state.currentView = viewName;
    // mobile: always close drawer when navigating
    if (window.innerWidth <= 768) {
      document.body.classList.remove("sidebar-open");
      const backdrop = document.getElementById("sidebar-backdrop");
      if (backdrop) backdrop.classList.add("hidden");
    }

    navViewMail?.classList.toggle("active", viewName === "mail");
    navViewBoard?.classList.toggle("active", viewName === "board");
    navViewPanes?.classList.toggle("active", viewName === "panes");
    navViewMetrics?.classList.toggle("active", viewName === "metrics");
    mailViewSection?.classList.toggle("hidden", viewName !== "mail");
    boardViewSection?.classList.toggle("hidden", viewName !== "board");
    panesViewSection?.classList.toggle("hidden", viewName !== "panes");
    metricsViewSection?.classList.toggle("hidden", viewName !== "metrics");
    if (viewName === "board" || viewName === "metrics") {
      fetchBoard();
      if (viewName === "metrics") fetchCoordinatorDoorbellSettings();
    } else if (viewName === "panes") {
      fetchBoard();
      fetchPanes();
      startPanesPoll();
    } else {
      stopPanesPoll();
    }
  }


  async function fetchCoordinatorDoorbellSettings() {
    if (!coordinatorDoorbellEnabled) return;
    try {
      const res = await fetch("/api/coordinator-doorbell");
      const data = await res.json();
      if (!data.ok) return;
      coordinatorDoorbellEnabled.checked = Boolean(data.config?.enabled);
      const cooldown = formatMetricDuration(data.config?.cooldownMs);
      if (coordinatorDoorbellStatus) coordinatorDoorbellStatus.textContent = data.config?.enabled ? t("metrics.doorbellEnabled") : t("metrics.doorbellDisabled");
      if (coordinatorDoorbellCooldown) coordinatorDoorbellCooldown.textContent = `${t("metrics.cooldown")}: ${cooldown}`;
      if (coordinatorDoorbellLog) coordinatorDoorbellLog.textContent = data.log?.length ? data.log.join("\n") : t("metrics.noDoorbells");
    } catch (err) {
      if (coordinatorDoorbellStatus) coordinatorDoorbellStatus.textContent = `Unavailable: ${err.message}`;
    }
  }

}
