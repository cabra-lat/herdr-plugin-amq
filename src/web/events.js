export function initSSE(deps) {
  const { state, fetchStatus, fetchAgents, fetchData, fetchPanes, fetchBoard, renderPaneCards, renderPresenceList, renderAgentActivity, findTaskById, renderSheetTransmissions, sheetStageButtons, agentActivityDialog } = deps;
  try {
    const evtSource = new EventSource("/api/events");
    evtSource.onmessage = (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload.type === "mail_update" || payload.type === "presence_update") {
          fetchStatus(); fetchAgents(); fetchData();
          if (state.currentView === "panes") fetchPanes();
          if (state.selectedTaskId) {
            const currentTask = findTaskById(state.selectedTaskId);
            if (currentTask) renderSheetTransmissions(currentTask);
          }
        } else if (payload.type === "board_update") {
          fetchBoard().then(() => {
            if (state.selectedTaskId) {
              const currentTask = findTaskById(state.selectedTaskId);
              if (currentTask) {
                renderSheetTransmissions(currentTask);
                if (sheetStageButtons) {
                  sheetStageButtons.querySelectorAll(".sheet-stage-btn").forEach((btn) => {
                    btn.classList.toggle("active", btn.dataset.stage === currentTask.status);
                  });
                }
              }
            }
          });
        } else if (payload.type === "herdr_agents_refresh") {
          fetchAgents();
        } else if (payload.type === "herdr_agent_update") {
          const { handle, herdrStatus, stateLabels, title, at } = payload;
          const agent = state.agents.find((item) => item.handle === handle);
          if (agent && herdrStatus) {
            agent.status = herdrStatus !== "unknown" ? herdrStatus : agent.status;
            agent.herdrStatus = herdrStatus;
            agent.herdrObservedAt = at || agent.herdrObservedAt;
            if (agent.herdrActivity) {
              agent.herdrActivity.status = herdrStatus;
              agent.herdrActivity.observedAt = at || agent.herdrActivity.observedAt;
              if (stateLabels) agent.herdrActivity.stateLabels = stateLabels;
              if (title) agent.herdrActivity.title = title;
            }
            renderPresenceList(state.agents);
            if (state.currentView === "panes") { renderPaneCards(); fetchBoard(); }
            if (agentActivityDialog?.dataset.agentHandle === handle) renderAgentActivity();
          }
        }
      } catch {}
    };
    evtSource.onerror = () => { setTimeout(() => initSSE(deps), 5000); };
  } catch {}
}
