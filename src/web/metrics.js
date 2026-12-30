export function renderCoordinatorMetrics(deps) {
  const { state, t, escapeHtml, formatMetricDuration, formatHistoryWindow, coordinatorMetricsGrid, coordinatorAlerts, coordinatorMetricsUpdated } = deps;
    if (!coordinatorMetricsGrid || !coordinatorAlerts) return;
    const metrics = state.board?.coordinator;
    if (!metrics) {
      coordinatorMetricsGrid.innerHTML = `<div class="kanban-empty">${escapeHtml(t("common.unavailable"))}</div>`;
      coordinatorAlerts.innerHTML = "";
      return;
    }
    const byStatus = metrics.agents?.byStatus || {};
    const stages = metrics.cards?.byStage || {};
    const cards = [
      [t("metrics.workingAgents"), byStatus.working ?? 0],
      [t("metrics.blockedAgents"), byStatus.blocked ?? 0],
      [t("metrics.stoppedAgents"), byStatus.stopped ?? 0],
      [t("metrics.idleAgents"), byStatus.idle ?? 0],
      [t("metrics.backlogCards"), stages.backlog ?? 0],
      [t("metrics.doingCards"), stages.doing ?? 0],
      [t("metrics.reviewCards"), stages.review ?? 0],
      [t("metrics.blockedCards"), stages.blocked ?? 0],
      [t("metrics.oldestQueue"), formatMetricDuration(metrics.queue?.oldestAgeMs)],
      [t("metrics.retries"), metrics.retries?.count ?? 0],
      [t("metrics.jobsQueued"), metrics.jobs?.queueDepth ?? 0],
      [t("metrics.jobsActive"), metrics.jobs?.active ?? 0],
      [t("metrics.jobOutcomes"), `S${metrics.jobs?.outcomes?.succeeded ?? 0} / F${metrics.jobs?.outcomes?.failed ?? 0} / C${metrics.jobs?.outcomes?.cancelled ?? 0}`],
      [t("metrics.jobConcurrency"), `${metrics.jobs?.concurrency?.current ?? 0} / ${metrics.jobs?.concurrency?.max ?? 0}`],
      [t("metrics.history"), formatHistoryWindow(state.board?.coordinatorHistory)],
    ];
    coordinatorMetricsGrid.innerHTML = cards.map(([label, value]) =>
      `<div class="coordinator-metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`
    ).join("");
    const alerts = Array.isArray(metrics.alerts) ? metrics.alerts : [];
    coordinatorAlerts.innerHTML = alerts.length
      ? alerts.map((alert) => `<div class="coordinator-alert severity-${escapeHtml(alert.severity || "warning")}"><strong>${escapeHtml(alert.id)}</strong><span>${escapeHtml(alert.message)}</span><small>Next: ${escapeHtml(alert.recommendedAction || "Inspect coordinator dashboard.")}</small></div>`).join("")
      : `<div class="coordinator-alert coordinator-alert-clear"><strong>Clear</strong><span>No current threshold alerts.</span></div>`;
    if (coordinatorMetricsUpdated) coordinatorMetricsUpdated.textContent = `${t("common.updated")} ${new Date(metrics.generatedAt || Date.now()).toLocaleTimeString(state.locale)}`;
  }


export function wireMetricsHandlers(deps) {
  const { coordinatorDoorbellManual, coordinatorDoorbellEnabled, coordinatorDoorbellStatus, coordinatorDoorbellLog, coordinatorDoorbellCooldown, t, formatMetricDuration } = deps;
  coordinatorDoorbellManual?.addEventListener("click", async () => {
    coordinatorDoorbellManual.disabled = true;
    try {
      const res = await fetch("/api/coordinator-doorbell/ping", { method: "POST", headers: { "X-AGmail-Doorbell": "1" } });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Manual doorbell failed");
      if (coordinatorDoorbellStatus) coordinatorDoorbellStatus.textContent = t("metrics.manualSent");
      if (coordinatorDoorbellLog) coordinatorDoorbellLog.textContent = data.log?.length ? data.log.join("\n") : t("metrics.noDoorbells");
    } catch (err) {
      if (coordinatorDoorbellStatus) coordinatorDoorbellStatus.textContent = `Manual doorbell failed: ${err.message}`;
    } finally {
      coordinatorDoorbellManual.disabled = false;
    }
  });

  coordinatorDoorbellEnabled?.addEventListener("change", async () => {
    try {
      const res = await fetch("/api/coordinator-doorbell", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: coordinatorDoorbellEnabled.checked }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Unable to save setting");
      const cooldown = formatMetricDuration(data.config?.cooldownMs);
      if (coordinatorDoorbellStatus) coordinatorDoorbellStatus.textContent = data.config.enabled ? t("metrics.doorbellEnabled") : t("metrics.doorbellDisabled");
      if (coordinatorDoorbellCooldown) coordinatorDoorbellCooldown.textContent = `${t("metrics.cooldown")}: ${cooldown}`;
      if (coordinatorDoorbellLog) coordinatorDoorbellLog.textContent = data.log?.length ? data.log.join("\n") : t("metrics.noDoorbells");
    } catch (err) {
      if (coordinatorDoorbellStatus) coordinatorDoorbellStatus.textContent = `Save failed: ${err.message}`;
    }
  });
}
