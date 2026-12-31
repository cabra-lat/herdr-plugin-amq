import { paneCardInnerHTML, wirePaneCard, renderPaneChat } from './panes.js?v=1';
import { renderBoard as renderBoardView, moveTaskCard as moveTaskCardView, deleteTaskCard as deleteTaskCardView, closeTaskSheet as closeTaskSheetView, renderSheetTransmissions as renderSheetTransmissionsView, openTaskSheet as openTaskSheetView, fetchBoard as fetchBoardView, setupKanbanBoard } from './board.js?v=1';
import { renderCoordinatorMetrics as renderCoordinatorMetricsView, wireMetricsHandlers } from './metrics.js?v=1';
import { renderThreadList as renderThreadListView, attachStarListeners as attachStarListenersView, syncSelectedMailRow as syncSelectedMailRowView, showMessageDetail as showMessageDetailView, hideMessageDetail as hideMessageDetailView, markMessageRead as markMessageReadView, markThreadRead as markThreadReadView, openThread as openThreadView, openSingleMessage as openSingleMessageView, renderFlatList as renderFlatListView, getContextualSmartReplies as getContextualSmartRepliesView, renderMessageSourceTools as renderMessageSourceToolsView, wireMessageSourceTools as wireMessageSourceToolsView, renderAttachmentsSection as renderAttachmentsSectionView, wireComposeSend } from './mail.js?v=1';
import { escapeHtml, formatMetricDuration, renderMarkdown, formatTimestamp, levenshtein, highlightTerms, formatHistoryWindow as formatHistoryWindowUtil, showToast } from './util.js?v=1';
import { getJSON, postJSON } from './api.js?v=1';
import { createStore } from './store.js?v=1';
import { createInitialState } from './state.js?v=1';
// AGmail Client Application
(function () {
  const i18n = window.agmailI18n;
  const t = i18n?.t || ((key) => key);
  const setLocale = i18n?.setLocale || (() => false);
  const applyTranslations = i18n?.applyTranslations || (() => {});
  const panesStore = createStore({ panes: [], focus: null, lines: 40 });
  panesStore.subscribe(() => { if (state.currentView === 'panes') renderPaneCards(); });
  const boardStore = createStore({ board: null });
  boardStore.subscribe(() => { if (state.currentView === 'board') renderBoard(); renderCoordinatorMetrics(); });
  const state = createInitialState();

  function getActiveSender(selected = "") { return getActiveSenderView(state, selected); }

  // DOM Elements
  const mailListEl = document.getElementById("mail-list");
  const mailLoadingBar = document.getElementById("mail-loading-bar");
  const mailLoadingWrap = document.getElementById("mail-loading-wrap");
  const mailLoadingLabel = document.getElementById("mail-loading-label");
  let mailLoadingTimer = null;
  let mailLoadingStage = 'Loading…';
  function showMailLoading(stage) {
    if (stage) mailLoadingStage = stage;
    mailLoadingWrap?.classList.remove('hidden');
    if (!mailLoadingTimer) {
      const started = Date.now();
      const tick = () => { if (mailLoadingLabel) mailLoadingLabel.textContent = `${mailLoadingStage} (${Math.floor((Date.now()-started)/1000)}s)`; };
      tick();
      mailLoadingTimer = setInterval(tick, 1000);
    } else if (mailLoadingLabel) {
      // keep timer running, stage will be picked up on next tick
    }
  }
  function setMailLoadingStage(stage) { mailLoadingStage = stage; }
  function hideMailLoading() {
    clearInterval(mailLoadingTimer); mailLoadingTimer = null; mailLoadingStage = 'Loading…';
    mailLoadingWrap?.classList.add('hidden');
  }
  function hideMailLoading() {
    clearInterval(mailLoadingTimer); mailLoadingTimer = null;
    mailLoadingWrap?.classList.add('hidden');
  }
  const mailListViewEl = document.getElementById("mail-list-view");
  const mailDetailViewEl = document.getElementById("mail-detail-view");
  const contentSplitterEl = document.getElementById("splitter-view");
  const searchInputEl = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search");
  const headerSearchContainer = document.getElementById("header-search-container");
  const searchBarEl = document.getElementById("search-bar");
  const searchAutocompleteDropdownEl = document.getElementById("search-autocomplete-dropdown");
  const searchSuggestionsListEl = document.getElementById("search-suggestions-list");
  const bridgeStatusPill = document.getElementById("bridge-status-pill");
  const bridgeStatusText = document.getElementById("bridge-status-text");
  const refreshBtn = document.getElementById("refresh-btn");
  const presenceListEl = document.getElementById("presence-list");
  const inboxUnreadCountEl = document.getElementById("inbox-unread-count");
  const pageInfoEl = document.getElementById("page-info");
  const prevPageBtn = document.getElementById("prev-page-btn");
  const nextPageBtn = document.getElementById("next-page-btn");
  const filterInfoEl = document.getElementById("filter-info");
  const backToListBtn = document.getElementById("back-to-list-btn");
  const storageUsedEl = document.getElementById("storage-used-text");
  const storageFillEl = document.getElementById("storage-bar-fill");
  const toggleSidebarBtn = document.getElementById("toggle-sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarEl = document.getElementById("sidebar");

  const openSettingsBtn = document.getElementById("open-settings-btn");
  const settingsBackdrop = document.getElementById("settings-backdrop");
  const settingsForm = document.getElementById("settings-form");
  const closeSettingsBtn = document.getElementById("close-settings-btn");
  const cancelSettingsBtn = document.getElementById("cancel-settings-btn");
  const readingLayoutInputs = [...document.querySelectorAll('input[name="reading-layout"]')];
  const themeInputs = [...document.querySelectorAll('input[name="theme"]')];
  const languageSelect = document.getElementById("language-select");

  // Account Menu Elements
  const userProfileBtn = document.getElementById("user-profile-btn");
  const accountDropdown = document.getElementById("account-dropdown");
  const accountDropdownList = document.getElementById("account-dropdown-list");
  const headerAccountLabel = document.getElementById("header-account-label");
  const currentUserAvatar = document.getElementById("current-user-avatar");
  const dropdownLargeAvatar = document.getElementById("dropdown-large-avatar");
  const dropdownUserTitle = document.getElementById("dropdown-user-title");
  const dropdownUserRole = document.getElementById("dropdown-user-role");
  const dropdownUserEmail = document.getElementById("dropdown-user-email");

  const agentActivityDialog = document.getElementById("agent-activity-dialog");
  const closeAgentActivityBtn = document.getElementById("close-agent-activity-btn");
  const agentActivityAvatar = document.getElementById("agent-activity-avatar");
  const agentActivityName = document.getElementById("agent-activity-name");
  const agentActivityHandle = document.getElementById("agent-activity-handle");
  const agentActivityRole = document.getElementById("agent-activity-role");
  const agentActivityStatus = document.getElementById("agent-activity-status");
  const agentActivityHeadline = document.getElementById("agent-activity-headline");
  const agentActivityTask = document.getElementById("agent-activity-task");
  const agentActivityTaskStatus = document.getElementById("agent-activity-task-status");
  const agentActivityModel = document.getElementById("agent-activity-model");
  const agentActivityUnread = document.getElementById("agent-activity-unread");
  const agentActivityPane = document.getElementById("agent-activity-pane");
  const agentActivityObserved = document.getElementById("agent-activity-observed");
  const agentPaneOutput = document.getElementById("agent-activity-pane-output");
  const refreshAgentPaneBtn = document.getElementById("refresh-agent-pane-btn");
  const viewAgentInboxBtn = document.getElementById("view-agent-inbox-btn");
  const viewAgentTaskBtn = document.getElementById("view-agent-task-btn");

  // Context Menu Elements
  const chatContextMenu = document.getElementById("chat-context-menu");
  const ctxHeader = document.getElementById("ctx-header");
  const ctxHeaderTitle = document.getElementById("ctx-header-title");
  const ctxHeaderSub = document.getElementById("ctx-header-sub");
  const ctxReply = document.getElementById("ctx-reply");
  const ctxReplyText = document.getElementById("ctx-reply-text");
  const ctxQuote = document.getElementById("ctx-quote");
  const ctxQuoteText = document.getElementById("ctx-quote-text");
  const ctxFilterSender = document.getElementById("ctx-filter-sender");
  const ctxFilterSenderText = document.getElementById("ctx-filter-sender-text");
  const ctxCopyId = document.getElementById("ctx-copy-id");
  const ctxCopyIdText = document.getElementById("ctx-copy-id-text");
  const ctxRegisterAgent = document.getElementById("ctx-register-agent");
  const ctxRegisterText = document.getElementById("ctx-register-text");

  // Register Agent Modal Elements
  const registerAgentBackdrop = document.getElementById("register-agent-backdrop");
  const agentModalTitle = document.getElementById("agent-modal-title");
  const openRegisterAgentBtn = document.getElementById("open-register-agent-btn");
  const closeRegisterAgentBtn = document.getElementById("close-register-agent-btn");
  const cancelRegisterAgentBtn = document.getElementById("cancel-register-agent-btn");
  const registerAgentForm = document.getElementById("register-agent-form");
  const briefChipsList = document.getElementById("brief-chips-list");
  const pullDiskBriefBtn = document.getElementById("pull-disk-brief-btn");
  const newAgentHandleInput = document.getElementById("new-agent-handle");
  const newAgentNameInput = document.getElementById("new-agent-name");
  const newAgentRoleInput = document.getElementById("new-agent-role");
  const newAgentModelInput = document.getElementById("new-agent-model");
  const modelSuggestionsDatalist = document.getElementById("model-suggestions");
  const newAgentPromptInput = document.getElementById("new-agent-prompt");
  const briefSourceBadge = document.getElementById("brief-source-badge");

  // View Mode Elements
  const viewModeThreadsBtn = document.getElementById("view-mode-threads");
  const viewModeFlatBtn = document.getElementById("view-mode-flat");

  // Detail View Elements
  const detailSubjectEl = document.getElementById("detail-subject");
  const detailThreadBadgeEl = document.getElementById("detail-thread-badge");
  const threadMessagesListEl = document.getElementById("thread-messages-list");
  const expandCollapseBtn = document.getElementById("expand-collapse-btn");
  const replyAsUserEl = document.getElementById("reply-as-user");
  const quickReplyTextEl = document.getElementById("quick-reply-text");
  const sendQuickReplyBtn = document.getElementById("send-quick-reply-btn");
  const smartRepliesChipsEl = document.getElementById("smart-replies-chips");

  // Compose Elements
  const composeModalEl = document.getElementById("compose-modal");
  const openComposeBtn = document.getElementById("open-compose-btn");
  const closeComposeBtn = document.getElementById("close-compose-btn");
  const composeFormEl = document.getElementById("compose-form");
  const composeTemplateEl = document.getElementById("compose-template");
  const composeFromEl = document.getElementById("compose-from");
  const composeToEl = document.getElementById("compose-to");
  const composeSubjectEl = document.getElementById("compose-subject");
  const composeThreadEl = document.getElementById("compose-thread");
  const composeBodyEl = document.getElementById("compose-body");

  // Lightbox Elements
  const lightboxModal = document.getElementById("lightbox-modal");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxTitle = document.getElementById("lightbox-title");
  const lightboxDownloadLink = document.getElementById("lightbox-download-link");
  const lightboxCloseBtn = document.getElementById("lightbox-close-btn");
  const lightboxBackdrop = document.getElementById("lightbox-backdrop");

  // Kanban Board Elements
  const navViewMail = document.getElementById("nav-view-mail");
  const navViewBoard = document.getElementById("nav-view-board");
  const mailViewSection = document.getElementById("mail-view-section");
  const boardViewSection = document.getElementById("board-view-section");
  const navViewPanes = document.getElementById("nav-view-panes");
  const navViewMetrics = document.getElementById("nav-view-metrics");
  const panesViewSection = document.getElementById("panes-view-section");
  const metricsViewSection = document.getElementById("metrics-view-section");
  const panesGridEl = document.getElementById("panes-grid");
  const panesLoadingBar = document.getElementById("panes-loading-bar");
  const panesLoadingWrap = document.getElementById("panes-loading-wrap");
  const panesLoadingLabel = document.getElementById("panes-loading-label");
  const panesUpdatedAtEl = document.getElementById("panes-updated-at");
  const refreshPanesBtn = document.getElementById("refresh-panes-btn");
  const panesLinesSelect = document.getElementById("panes-lines-select");
  const panesFocusBanner = document.getElementById("panes-focus-banner");
  const panesFocusName = document.getElementById("panes-focus-name");
  const clearPanesFocusBtn = document.getElementById("clear-panes-focus-btn");
  const coordinatorMetricsGrid = document.getElementById("coordinator-metrics-grid");
  const coordinatorAlerts = document.getElementById("coordinator-alerts");
  const coordinatorMetricsUpdated = document.getElementById("coordinator-metrics-updated");
  const coordinatorDoorbellEnabled = document.getElementById("coordinator-doorbell-enabled");
  const coordinatorDoorbellStatus = document.getElementById("coordinator-doorbell-status");
  const coordinatorDoorbellCooldown = document.getElementById("coordinator-doorbell-cooldown");
  const coordinatorDoorbellManual = document.getElementById("coordinator-doorbell-manual");
  const coordinatorDoorbellLog = document.getElementById("coordinator-doorbell-log");
  const boardTotalCountEl = document.getElementById("board-total-count");
  const boardSearchInput = document.getElementById("board-search-input");
  const refreshBoardBtn = document.getElementById("refresh-board-btn");
  const openNewTaskBtn = document.getElementById("open-new-task-btn");
  const boardAgentFilterBar = document.getElementById("board-agent-filter-bar");
  const statTotalEl = document.getElementById("stat-total");
  const statProgressEl = document.getElementById("stat-progress");
  const statBlockedEl = document.getElementById("stat-blocked");
  const statDoneEl = document.getElementById("stat-done");
  const cardsBacklogEl = document.getElementById("cards-backlog");
  const cardsInProgressEl = document.getElementById("cards-in_progress");
  const cardsBlockedEl = document.getElementById("cards-blocked");
  const cardsDoneEl = document.getElementById("cards-done");
  const colCountBacklog = document.getElementById("col-count-backlog");
  const colCountInProgress = document.getElementById("col-count-in_progress");
  const colCountBlocked = document.getElementById("col-count-blocked");
  const colCountDone = document.getElementById("col-count-done");

  // Task Modal Elements
  const taskModalBackdrop = document.getElementById("task-modal-backdrop");
  const closeTaskModalBtn = document.getElementById("close-task-modal-btn");
  const cancelTaskBtn = document.getElementById("cancel-task-btn");
  const newTaskForm = document.getElementById("new-task-form");
  const taskTitleInput = document.getElementById("task-title-input");
  const taskOwnerSelect = document.getElementById("task-owner-select");
  const taskOwnerTip = document.getElementById("task-owner-tip");
  const taskStatusSelect = document.getElementById("task-status-select");
  const taskDescInput = document.getElementById("task-desc-input");

  // Task Sheet (Ficha do Card) Elements
  const taskSheetBackdrop = document.getElementById("task-sheet-backdrop");
  const taskSheetDrawer = document.getElementById("task-sheet-drawer");
  const closeTaskSheetBtn = document.getElementById("close-task-sheet-btn");
  const sheetBackBtn = document.getElementById("sheet-back-btn");
  const sheetTaskId = document.getElementById("sheet-task-id");
  const sheetTaskSource = document.getElementById("sheet-task-source");
  const sheetCopyIdBtn = document.getElementById("sheet-copy-id-btn");
  const sheetTaskTitle = document.getElementById("sheet-task-title");
  const sheetStageButtons = document.getElementById("sheet-stage-buttons");
  const sheetOwnerAvatar = document.getElementById("sheet-owner-avatar");
  const sheetOwnerSelect = document.getElementById("sheet-owner-select");
  const sheetThreadId = document.getElementById("sheet-thread-id");
  const sheetTaskDesc = document.getElementById("sheet-task-desc");
  const sheetDescBackBtn = document.getElementById("sheet-desc-back-btn");
  const sheetDescExpandBtn = document.getElementById("sheet-desc-expand-btn");
  const sheetDescExpandIcon = document.getElementById("sheet-desc-expand-icon");
  const sheetDescExpandText = document.getElementById("sheet-desc-expand-text");
  const sheetWideBtn = document.getElementById("sheet-wide-btn");
  const sheetWideIcon = document.getElementById("sheet-wide-icon");
  const sheetWideText = document.getElementById("sheet-wide-text");
  const sheetTabsBar = document.getElementById("sheet-tabs-bar");
  const sheetTabBadge = document.getElementById("sheet-tab-badge");
  const sheetThreadBadge = document.getElementById("sheet-thread-badge");
  const sheetRefreshThreadBtn = document.getElementById("sheet-refresh-thread-btn");
  const sheetThreadList = document.getElementById("sheet-thread-list");
  const sheetDispatchFrom = document.getElementById("sheet-dispatch-from");
  const sheetDispatchTo = document.getElementById("sheet-dispatch-to");
  const sheetDispatchChips = document.getElementById("sheet-dispatch-chips");
  const sheetDispatchBody = document.getElementById("sheet-dispatch-body");
  const sheetDispatchThreadPreview = document.getElementById("sheet-dispatch-thread-preview");
  const sheetDispatchSendBtn = document.getElementById("sheet-dispatch-send-btn");

  const systemThemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  let settingsReturnFocus = null;

  function persistPreference(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }

  function resolveTheme(preference) {
    return preference === "dark" || (preference === "system" && systemThemeMedia.matches) ? "dark" : "light";
  }

  function applyThemePreference(preference, persist = true) {
    const normalized = ["system", "light", "dark"].includes(preference) ? preference : "system";
    state.themePreference = normalized;
    document.documentElement.dataset.themePreference = normalized;
    document.documentElement.dataset.theme = resolveTheme(normalized);
    if (persist) persistPreference("agmail_theme", normalized);
  }

  function applyReadingLayout(layout, persist = true) {
    const normalized = layout === "full" ? "full" : "split";
    state.readingLayout = normalized;
    document.documentElement.dataset.readingLayout = normalized;
    contentSplitterEl.dataset.readingLayout = normalized;
    if (persist) persistPreference("agmail_reading_layout", normalized);
  }

  function syncSettingsForm() {
    readingLayoutInputs.forEach((input) => {
      input.checked = input.value === state.readingLayout;
    });
    themeInputs.forEach((input) => {
      input.checked = input.value === state.themePreference;
    });
    if (languageSelect) languageSelect.value = state.locale;
  }

  function openSettings() {
    settingsReturnFocus = document.activeElement;
    syncSettingsForm();
    settingsBackdrop.classList.remove("hidden");
    requestAnimationFrame(() => closeSettingsBtn.focus());
  }

  function closeSettings() {
    if (settingsBackdrop.classList.contains("hidden")) return;
    settingsBackdrop.classList.add("hidden");
    if (settingsReturnFocus && settingsReturnFocus.isConnected) settingsReturnFocus.focus();
    settingsReturnFocus = null;
  }

  openSettingsBtn.addEventListener("click", openSettings);
  closeSettingsBtn.addEventListener("click", closeSettings);
  cancelSettingsBtn.addEventListener("click", closeSettings);
  settingsBackdrop.addEventListener("click", (event) => {
    if (event.target === settingsBackdrop) closeSettings();
  });
  // ─── Doorbell template editor ────────────────────────────────────────────
  // The vocabulary comes from the SERVER, not from a copy here. This is the whole reason the GET
  // returns it: a list written into this file would be a claim about templates.mjs that nothing
  // checks, and it would go stale the first time someone added a variable. Asking means the
  // editor can only ever offer placeholders that actually work, and the answer is the contract.
  const templateName = "doorbell";
  const templateStatusEl = document.getElementById("template-status");
  const templateVocabularyEl = document.getElementById("template-vocabulary");
  const templateTextEl = document.getElementById("doorbell-template");
  const templateResetBtn = document.getElementById("template-reset-btn");
  const templateSaveStateEl = document.getElementById("template-save-state");
  let templateVocabulary = [];

  function showTemplateStatus(message, tone) {
    if (!templateStatusEl) return;
    templateStatusEl.textContent = message;
    templateStatusEl.hidden = !message;
    templateStatusEl.className = "template-editor-status" + (tone ? " is-" + tone : "");
  }

  function setTemplateSaveState(message) {
    if (templateSaveStateEl) templateSaveStateEl.textContent = message || "";
  }

  function renderTemplateVocabulary() {
    if (!templateVocabularyEl) return;
    templateVocabularyEl.replaceChildren();
    for (const name of templateVocabulary) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "template-variable-chip";
      chip.textContent = "{{" + name + "}}";
      chip.title = "Insert " + name;
      chip.addEventListener("click", () => {
        if (!templateTextEl) return;
        const token = "{{" + name + "}}";
        const start = templateTextEl.selectionStart ?? templateTextEl.value.length;
        const end = templateTextEl.selectionEnd ?? start;
        templateTextEl.value = templateTextEl.value.slice(0, start) + token + templateTextEl.value.slice(end);
        templateTextEl.focus();
        templateTextEl.selectionStart = templateTextEl.selectionEnd = start + token.length;
        showTemplateStatus("", "");
        setTemplateSaveState("");
      });
      templateVocabularyEl.appendChild(chip);
    }
  }

  async function loadTemplate() {
    if (!templateTextEl) return;
    try {
      const res = await fetch("/api/templates/" + encodeURIComponent(templateName));
      if (!res.ok) throw new Error("HTTP " + res.status);
      const body = await res.json();
      templateVocabulary = Array.isArray(body.variables) ? body.variables : [];
      renderTemplateVocabulary();
      templateTextEl.value = body.source || "";
      showTemplateStatus(
        body.exists
          ? "A custom doorbell is in use. Every agent gets it."
          : "Using the built-in doorbell.",
        body.exists ? "info" : "",
      );
    } catch (e) {
      // A settings panel that silently shows an empty box for a mailbox-wide setting is worse
      // than one that says it could not read it, because an empty box reads as "use the default"
      // and the truth might be "this mailbox is unreachable".
      showTemplateStatus("Could not read the current template: " + e.message, "error");
    }
  }

  async function saveTemplate(source) {
    setTemplateSaveState("Saving…");
    try {
      const res = await fetch("/api/templates/" + encodeURIComponent(templateName), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        const problems = (body.problems || []).map((p) => p.message).join("; ");
        showTemplateStatus("Not saved: " + (problems || body.error || "unknown problem"), "error");
        setTemplateSaveState("");
        return false;
      }
      showTemplateStatus(
        body.written
          ? "Saved. Every agent's next doorbell uses this."
          : "Back to the built-in doorbell.",
        "ok",
      );
      setTemplateSaveState("Saved");
      return true;
    } catch (e) {
      showTemplateStatus("Could not save: " + e.message, "error");
      setTemplateSaveState("");
      return false;
    }
  }

  if (templateTextEl) {
    // Save on blur rather than on the modal's Save button. The rest of this form is a set of
    // radios that apply on submit; this is a document, and a long template is not something
    // anyone edits in one sitting and then submits once.
    templateTextEl.addEventListener("change", () => saveTemplate(templateTextEl.value));
    templateResetBtn?.addEventListener("click", () => {
      templateTextEl.value = "";
      saveTemplate("");
    });
    // Load when the modal opens, so the editor never shows stale content from a previous visit.
    document.getElementById("open-settings-btn")?.addEventListener("click", loadTemplate, { once: false });
  }

  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const readingLayout = readingLayoutInputs.find((input) => input.checked)?.value || "split";
    const theme = themeInputs.find((input) => input.checked)?.value || "system";
    if (languageSelect && setLocale(languageSelect.value)) state.locale = languageSelect.value;
    applyReadingLayout(readingLayout);
    applyThemePreference(theme);
    closeSettings();
  });
  languageSelect?.addEventListener("change", () => {
    if (setLocale(languageSelect.value)) state.locale = languageSelect.value;
  });
  window.addEventListener("agmail-locale-changed", (event) => {
    state.locale = event.detail?.locale || i18n?.locale || state.locale;
    applyTranslations();
    // Static labels are updated by applyTranslations; refresh already-rendered
    // data surfaces too, without fetching or changing the user's selection.
    renderAccountDropdown(state.agents);
    renderPresenceList(state.agents);
    renderList();
    // These projections may be hidden but already loaded; refresh them too so
    // switching locale never leaves stale English markup in a cached view.
    renderBoard();
    renderCoordinatorMetrics();
    if (state.currentView === "panes" || panesStore.getState().panes.length) renderPaneCards();
    // Doorbell status/cooldown/log are cached metrics data too; refresh them
    // even when Metrics is hidden so a locale switch cannot leave stale text.
    fetchCoordinatorDoorbellSettings();
    if (state.activeAgentHandle && agentActivityDialog?.open) renderAgentActivity();
    fetchStatus();
  });
  settingsBackdrop.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...settingsBackdrop.querySelectorAll('button:not([disabled]), input:not([disabled])')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  systemThemeMedia.addEventListener("change", () => {
    if (state.themePreference === "system") applyThemePreference("system", false);
  });


  // ─── Data Fetching ──────────────────────────────────────────────────────────

  async function fetchStatus() {
    try {
      const res = await fetch("/api/status");
      const data = await res.json();
      state.status = data;

      if (data.daemonRunning) {
        bridgeStatusPill.className = "status-pill status-running";
        bridgeStatusText.textContent = `${t("bridge.running")} (${data.pid})`;
      } else {
        bridgeStatusPill.className = "status-pill status-stopped";
        bridgeStatusText.textContent = t("bridge.stopped");
      }

      inboxUnreadCountEl.textContent = data.totalUnread || 0;

      if (data.storage && storageUsedEl && storageFillEl) {
        storageUsedEl.textContent = data.storage.display;
        const pct = Math.min(100, Math.round((data.storage.mb / 100) * 100));
        storageFillEl.style.width = `${Math.max(3, pct)}%`;
      }
    } catch {
      bridgeStatusText.textContent = t("bridge.offline");
    }
  }

  async function fetchAgents() {
    try {
      const res = await fetch("/api/agents");
      const list = await res.json();
      state.agents = list;
       renderAccountDropdown(list);
       renderPresenceList(list);
       if (state.currentView === "panes") renderPaneCards();
       populateComposeDropdowns(list);
    } catch {}
  }

  async function fetchWorktrees() {
    try {
      const res = await fetch("/api/worktrees");
      const list = await res.json();
       state.worktrees = Array.isArray(list) ? list : [];
       renderPresenceList(state.agents);
       if (state.currentView === "panes") renderPaneCards();
    } catch {}
  }

  async function fetchModels() {
    try {
      const res = await fetch("/api/models");
      const list = await res.json();
      if (Array.isArray(list) && modelSuggestionsDatalist) {
        modelSuggestionsDatalist.innerHTML = list
          .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name || m.id)}</option>`)
          .join("");
      }
    } catch {}
  }

  // COALESCE THE REFETCH. This is the actual cost of the owner report, and it is not the
  // scroll jump I fixed first.
  //
  // Measured on the live dashboard: /api/threads?account=all takes 27-34 SECONDS, because
  // loadThreads calls loadAllMessages with account "all", scans every agent maildir, and
  // groups every message in JS with paginate disabled. A single concrete account is 3.8-4.1s.
  const fetchData = createFetchData({ state, getActiveSender, renderList, showMailLoading, setMailLoadingStage, hideMailLoading });

  // ─── Google Account Dropdown ────────────────────────────────────────────────

  function renderAccountDropdown(agents) {
    const allActive = state.activeAccount === "all";
    let html = `
      <button class="account-item-btn ${allActive ? "active" : ""}" data-handle="all" aria-current="${allActive ? "true" : "false"}">
        <span class="account-item-left">
          <span class="item-avatar" style="background:var(--primary-blue);color:#fff;">👑</span>
          <span class="account-item-copy">
            <strong class="account-item-name">${escapeHtml(t("account.godMode"))}</strong>
            <span class="account-item-role">${escapeHtml(t("account.allAccounts"))}</span>
            <span class="account-item-address">amq://all-agents</span>
          </span>
        </span>
      </button>
    `;

    for (const agent of sortAgentsForPresence(agents)) {
      const active = state.activeAccount === agent.handle;
      const profile = agent.profile || {};
      const name = profile.name || agent.handle;
      const role = profile.role || "Swarm Agent";
      const emoji = profile.emoji || agent.handle.slice(0, 1).toUpperCase();
      const color = safeCssColor(profile.color, "#1a73e8");
      const unreadBadge = agent.unreadCount > 0 ? `<span class="badge">${agent.unreadCount} ${escapeHtml(t("account.new"))}</span>` : "";

      html += `
        <button class="account-item-btn ${active ? "active" : ""}" data-handle="${escapeHtml(agent.handle)}" aria-current="${active ? "true" : "false"}" aria-label="${escapeHtml(`${t("account.switchTo")} ${name}`)}">
          <span class="account-item-left">
            <span class="item-avatar" style="background:${escapeHtml(color)};color:#fff;">${escapeHtml(emoji)}</span>
            <span class="account-item-copy">
              <strong class="account-item-name">${escapeHtml(name)}</strong>
              <span class="account-item-role">${escapeHtml(role)}</span>
              <span class="account-item-address">${escapeHtml(agent.handle)}@amq</span>
            </span>
          </span>
          ${unreadBadge}
        </button>
      `;
    }

    accountDropdownList.innerHTML = html;

    accountDropdownList.querySelectorAll(".account-item-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchActiveAccount(btn.dataset.handle);
        accountDropdown.classList.add("hidden");
        userProfileBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  function switchActiveAccount(handle) {
    state.activeAccount = handle;
    state.activePersona = handle === "all" ? "user" : handle;
    localStorage.setItem("agmail_persona", state.activePersona);

    const currentPersona = getActiveSender();

    if (handle === "all") {
      headerAccountLabel.textContent = "👑 God Mode";
      currentUserAvatar.textContent = "👑";
      currentUserAvatar.style.backgroundColor = "var(--primary-blue)";
      dropdownLargeAvatar.textContent = "👑";
      dropdownLargeAvatar.style.backgroundColor = "var(--primary-blue)";
      dropdownUserTitle.textContent = "God Mode";
      dropdownUserRole.textContent = "All transmissions · sending as user";
      dropdownUserEmail.textContent = "amq://all-agents";
    } else {
      const agentObj = state.agents.find((x) => x.handle === handle);
      const prof = agentObj?.profile || { name: handle, emoji: handle.slice(0, 1).toUpperCase(), color: "#1a73e8", role: "Persona" };
      headerAccountLabel.textContent = prof.name;
      currentUserAvatar.textContent = prof.emoji;
      currentUserAvatar.style.backgroundColor = prof.color;
      dropdownLargeAvatar.textContent = prof.emoji;
      dropdownLargeAvatar.style.backgroundColor = prof.color;
      dropdownUserTitle.textContent = prof.name;
      dropdownUserRole.textContent = prof.role || "Swarm Agent";
      dropdownUserEmail.textContent = `${handle}@amq`;
    }

    replyAsUserEl.textContent = currentPersona;
    renderAccountDropdown(state.agents);
    renderPresenceList(state.agents);
    fetchData();
  }

  // Toggle account dropdown on user profile click
  userProfileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = accountDropdown.classList.contains("hidden");
    accountDropdown.classList.toggle("hidden");
    userProfileBtn.setAttribute("aria-expanded", String(opening));
  });

  // Close dropdown on outside click
  document.addEventListener("click", (e) => {
    if (!accountDropdown.contains(e.target) && !userProfileBtn.contains(e.target)) {
      accountDropdown.classList.add("hidden");
      userProfileBtn.setAttribute("aria-expanded", "false");
    }
  });

  // ─── Swarm Presence List ────────────────────────────────────────────────────

  function safeCssColor(value, fallback = "#1a73e8") {
    const color = String(value || "").trim();
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : fallback;
  }

  function agentStatusView(agent) {
    const raw = String(agent?.herdrStatus && agent.herdrStatus !== "unknown" ? agent.herdrStatus : agent?.status || "offline").toLowerCase();
    const status = raw === "online" || raw === "active" ? "idle" : raw;
    // Stale snapshot detection: the server re-polls Herdr on a safety timer,
    // but if the observed-at timestamp lags, the pill may show a dead state.
    // Flag it via data-stale (CSS only — label text stays stable for tests).
    const live = ["working", "idle", "done", "blocked"].includes(status);
    const observedMs = agent?.herdrObservedAt ? Date.parse(agent.herdrObservedAt) : NaN;
    const stale = live && Number.isFinite(observedMs) && Date.now() - observedMs > 120000;
    const views = {
      working: { label: t("status.working"), description: t("status.activeTurn"), tone: "working" },
      idle: { label: t("status.idle"), description: t("status.turnEnded"), tone: "idle" },
      done: { label: t("status.done"), description: t("status.turnCompleted"), tone: "done" },
      blocked: { label: t("status.blocked"), description: t("status.waitingIntervention"), tone: "blocked" },
      error: { label: t("status.needsAttention"), description: t("status.stateError"), tone: "blocked" },
      offline: { label: t("status.offline"), description: t("status.noLiveState"), tone: "offline" },
    };
    return { status, stale, ...(views[status] || views.offline) };
  }

  function getAgentTask(handle) {
    if (!handle || !state.board?.columns) return null;
    const rank = { in_progress: 0, blocked: 1, backlog: 2, done: 3 };
    return Object.values(state.board.columns)
      .flat()
      .filter((task) => task.owner === handle)
      .sort((left, right) => {
        const rankDelta = (rank[left.status] ?? 9) - (rank[right.status] ?? 9);
        if (rankDelta !== 0) return rankDelta;
        return String(right.updated || right.created || "").localeCompare(String(left.updated || left.created || ""));
      })[0] || null;
  }

  function agentActivityText(agent, task) {
    const activity = agent?.herdrActivity || {};
    const statusView = agentStatusView(agent);
    const stateLabel = activity.stateLabels?.[statusView.status] || activity.stateLabels?.[agent?.herdrStatus] || "";
    const token = Array.isArray(activity.tokens) ? activity.tokens.find((value) => typeof value === "string" && value.trim()) : "";
    const title = [activity.title, activity.terminalTitle, agent?.herdrTitle]
      .find((value) => {
        const text = String(value || "").trim();
        return text && !/^(opencode|codex|claude code|agent|herdr)$/i.test(text);
      }) || "";
    if (stateLabel) return stateLabel;
    if (token) return token;
    if (title) return title;
    if (task?.title) return task.title;
    if (agent?.herdrStatus && agent.herdrStatus !== "unknown") return statusView.description;
    return "No live Herdr activity signal";
  }

  function agentDisplayName(agent) {
    return String(agent?.profile?.name || agent?.handle || "").trim();
  }

  function compareAgentNames(left, right) {
    const nameDelta = agentDisplayName(left).localeCompare(agentDisplayName(right), "en", { sensitivity: "base" });
    if (nameDelta !== 0) return nameDelta;
    return String(left?.handle || "").localeCompare(String(right?.handle || ""), "en", { sensitivity: "base" });
  }

  function activePresenceHandle() {
    return state.activeAccount && state.activeAccount !== "all" ? state.activeAccount : "";
  }

  function sortAgentsForPresence(agents) {
    const activeHandle = activePresenceHandle();
    return [...agents].sort((left, right) => {
      const activeDelta = Number(left?.handle !== activeHandle) - Number(right?.handle !== activeHandle);
      return activeDelta || compareAgentNames(left, right);
    });
  }

  function renderPresenceList(agents) {
    const sorted = sortAgentsForPresence(agents);
    let html = "";
    for (const agent of sorted) {
      const profile = agent.profile || {};
      const name = profile.name || agent.handle;
      const role = profile.role || "Swarm Agent";
      const emoji = profile.emoji || agent.handle.slice(0, 1).toUpperCase();
      const color = safeCssColor(profile.color);
      const statusView = agentStatusView(agent);
      const live = Boolean(agent.herdrStatus && agent.herdrStatus !== "unknown");
      const current = state.activeAccount === agent.handle;
      const task = getAgentTask(agent.handle);
      const activity = agentActivityText(agent, task);

      html += `
        <button type="button" class="presence-item${live ? " presence-live" : ""}${current ? " presence-current" : ""}" data-agent-handle="${escapeHtml(agent.handle)}" aria-current="${current ? "true" : "false"}" aria-haspopup="dialog" aria-label="View activity for ${escapeHtml(name)}, ${escapeHtml(statusView.description)}" title="${escapeHtml(activity)}">
          <span class="presence-avatar-wrap">
            <span class="mini-avatar" style="background:${escapeHtml(color)};color:#fff;">${escapeHtml(emoji)}</span>
            <span class="presence-dot ${statusView.tone}"></span>
          </span>
          <span class="presence-details">
            <span class="presence-name-row">
              <span class="presence-name">${escapeHtml(agent.handle)}</span>
              <span class="presence-status-pill ${statusView.tone}"${statusView.stale ? ' data-stale="true"' : ""} title="${escapeHtml(statusView.description)}${statusView.stale ? " · snapshot may be stale" : ""}">${statusView.label}</span>
            </span>
            <span class="presence-role">${escapeHtml(role)}</span>
          </span>
          <span class="presence-chevron" aria-hidden="true">›</span>
        </button>
      `;
    }
    // PRESERVE SCROLL ACROSS THE REBUILD. The owner reported "when I scroll down in the side
    // bar it triggers the reload", and there is NO scroll listener anywhere in this app, so the
    // cause cannot be what it looks like. It is this: the SSE channel at :2223 calls
    // renderPresenceList on every event, unconditionally, and the next line replaces the whole
    // subtree. Replacing a scroll container contents resets its scrollTop to zero, so a live
    // board - which emits constantly - throws the reader back to the top whenever they have
    // scrolled down. The page never reloads; the sidebar is rebuilt under their thumb, and it
    // reads as a reload because what they were reading vanishes.
    //
    // The fix restores the scroll rather than stopping the re-render: this list is the live
    // agent roster, and going stale is a worse defect than a jump. Scroll position is the
    // reader state exactly as the open thread is, and a rebuild must silently discard neither.
    const presenceScroll = presenceListEl.scrollTop;
    presenceListEl.innerHTML = html;
    if (presenceScroll > 0) presenceListEl.scrollTop = presenceScroll;
    presenceListEl.querySelectorAll(".presence-item").forEach((button) => {
      button.addEventListener("click", () => openPanesFocus(button.dataset.agentHandle));
    });
    if (agentActivityDialog?.open) renderAgentActivity();
  }

  function renderAgentActivity() {
    const handle = state.activeAgentHandle;
    const agent = state.agents.find((item) => item.handle === handle);
    if (!agent || !agentActivityDialog) return false;
    const profile = agent.profile || {};
    const statusView = agentStatusView(agent);
    const task = getAgentTask(handle);
    const activity = agent.herdrActivity || {};
    const title = String(activity.title || activity.terminalTitle || agent.herdrTitle || "").trim();
    const observedAt = activity.observedAt || agent.herdrObservedAt;
    const taskStatus = task ? task.status.replaceAll("_", " ") : t("panes.noTask");
    const taskTone = { in_progress: "working", blocked: "blocked", done: "done", backlog: "idle" }[task?.status] || "offline";

    agentActivityAvatar.textContent = profile.emoji || handle.slice(0, 1).toUpperCase();
    agentActivityAvatar.style.backgroundColor = safeCssColor(profile.color);
    agentActivityName.textContent = profile.name || handle;
    agentActivityHandle.textContent = `${handle}@amq`;
    agentActivityRole.textContent = profile.role || "Swarm Agent";
    agentActivityStatus.textContent = statusView.label;
    agentActivityStatus.title = statusView.description;
    agentActivityStatus.className = `agent-activity-status ${statusView.tone}`;
    agentActivityHeadline.textContent = agentActivityText(agent, task);
    agentActivityTask.textContent = task?.title || t("activity.noTask");
    agentActivityTaskStatus.textContent = taskStatus;
    agentActivityTaskStatus.className = `agent-task-status ${taskTone}`;
    const liveModel = agent.runtimeModel || activity.model || "";
    const modelSource = agent.modelSource || activity.modelSource || "";
    agentActivityModel.textContent = liveModel || profile.model || "Not configured";
    agentActivityModel.title = liveModel
      ? `Live harness model${modelSource ? ` · ${modelSource}` : ""}`
      : profile.model
        ? "Configured profile model"
        : "No model reported by the harness or profile";
    agentActivityUnread.textContent = String(agent.unreadCount || 0);
    agentActivityPane.textContent = agent.herdrPaneId || "Not tracked";
    agentActivityObserved.textContent = observedAt ? new Date(observedAt).toLocaleString() : "No live snapshot";
    viewAgentTaskBtn.hidden = !task;
    agentActivityDialog.dataset.agentHandle = handle;
    fetchAgentPane(handle);
    return true;
  }

  // Live pane tail appended to the activity card (messenger-style detail).
  // Fire-and-forget with a generation guard: slow reads never overwrite a
  // newer agent selection, and refreshes never blank existing content.
  let agentPaneGen = 0;
  async function fetchAgentPane(handle) {
    if (!agentPaneOutput || !handle) return;
    const myGen = ++agentPaneGen;
    const firstPaint = !agentPaneOutput.dataset.loadedFor;
    if (firstPaint || agentPaneOutput.dataset.loadedFor !== handle) {
      agentPaneOutput.textContent = "Reading live pane…";
    }
    if (refreshAgentPaneBtn) refreshAgentPaneBtn.disabled = true;
    try {
      const res = await fetch(`/api/panes?handle=${encodeURIComponent(handle)}&lines=40`);
      const panes = await res.json();
      if (myGen !== agentPaneGen) return;
      const pane = Array.isArray(panes) ? panes[0] : null;
      if (!pane) {
        agentPaneOutput.textContent = "No live pane tracked for this agent.";
      } else if (pane.ok) {
        agentPaneOutput.textContent = pane.output || "(pane produced no output)";
      } else {
        agentPaneOutput.textContent = "Pane unavailable (Herdr not connected).";
      }
      agentPaneOutput.dataset.loadedFor = handle;
      requestAnimationFrame(() => fitPaneOutput(agentPaneOutput));
    } catch {
      if (myGen !== agentPaneGen) return;
      agentPaneOutput.textContent = "Unable to read the live pane.";
    } finally {
      if (refreshAgentPaneBtn) refreshAgentPaneBtn.disabled = false;
    }
  }

  function openAgentActivity(handle) {
    state.activeAgentHandle = handle;
    if (!renderAgentActivity()) {
      state.activeAgentHandle = null;
      return;
    }
    if (agentActivityDialog.open) return;
    if (typeof agentActivityDialog.showModal === "function") agentActivityDialog.showModal();
    else agentActivityDialog.setAttribute("open", "");
    requestAnimationFrame(() => closeAgentActivityBtn?.focus());
  }

  function closeAgentActivity() {
    if (typeof agentActivityDialog.close === "function") agentActivityDialog.close();
    else agentActivityDialog.removeAttribute("open");
  }

  closeAgentActivityBtn?.addEventListener("click", closeAgentActivity);
  refreshAgentPaneBtn?.addEventListener("click", () => {
    if (state.activeAgentHandle) fetchAgentPane(state.activeAgentHandle);
  });
  agentActivityDialog?.addEventListener("click", (event) => {
    if (event.target !== agentActivityDialog) return;
    const bounds = agentActivityDialog.getBoundingClientRect();
    const outside = event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
    if (outside) closeAgentActivity();
  });
  agentActivityDialog?.addEventListener("close", () => {
    state.activeAgentHandle = null;
  });
  viewAgentInboxBtn?.addEventListener("click", () => {
    const handle = state.activeAgentHandle;
    closeAgentActivity();
    if (!handle) return;
    switchActiveAccount(handle);
    switchView("mail");
    if (window.innerWidth <= 768) {
      document.body.classList.remove("sidebar-open");
      sidebarBackdrop.classList.add("hidden");
    }
  });
  viewAgentTaskBtn?.addEventListener("click", () => {
    const task = getAgentTask(state.activeAgentHandle);
    closeAgentActivity();
    if (!task) return;
    switchView("board");
    requestAnimationFrame(() => openTaskSheet(task.id));
  });


  function hangoutTimestamp(value) {
    if (!value) return "No timestamp";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "No timestamp" : date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  // Latest *report* per agent: prefer messages authored by the agent itself
  // (their own status reports), ignore anything older than 7 days so a
  // stale thread can't masquerade as current activity.
  const HANGOUT_RECENCY_MS = 7 * 24 * 60 * 60 * 1000;
  function latestHangoutMessage(agent) {
    let own = null;
    let ownTime = -1;
    let mention = null;
    let mentionTime = -1;
    const cutoff = Date.now() - HANGOUT_RECENCY_MS;
    for (const thread of state.hangoutThreads) {
      for (const message of thread.messages || []) {
        const time = message.created ? new Date(message.created).getTime() : 0;
        if (!Number.isFinite(time) || time < cutoff) continue;
        if (message.from === agent.handle) {
          if (time >= ownTime) {
            own = message;
            ownTime = time;
          }
          continue;
        }
        const recipients = Array.isArray(message.to) ? message.to : [message.to].filter(Boolean);
        const relevant = message.targetAccount === agent.handle || recipients.includes(agent.handle);
        if (!relevant) continue;
        if (time >= mentionTime) {
          mention = message;
          mentionTime = time;
        }
      }
    }
    return own || mention;
  }

  // Latest-report threads backing the Panes view (unified "what agents are
  // doing" screen; the old Hangouts dialog was removed as redundant).
  async function fetchPaneReports() {
    try {
      const response = await fetch("/api/threads?account=all&folder=all&pageSize=100&paginate=true");
      const data = await response.json();
      state.hangoutThreads = Array.isArray(data) ? data : (data.items || []);
      if (state.currentView === "panes") renderPaneCards();
    } catch {}
  }

  function openComposeForAgent(agent) {
    openComposeBtn.click();
    composeToEl.value = agent.handle;
    composeThreadEl.value = `hangout/${agent.handle}`;
    composeSubjectEl.value = `Status check: ${agent.profile?.name || agent.handle}`;
    composeBodyEl.value = `Checking in on ${agent.profile?.name || agent.handle}.\n\nCurrent activity: ${agentActivityText(agent, getAgentTask(agent.handle))}\n\n`;
  }

  function getContextualSmartReplies(subject = "", body = "", kind = "") { return getContextualSmartRepliesView(subject, body, kind); }

  // ─── Mail List & Thread Rendering ──────────────────────────────────────────

  function renderList() { return renderListView({ state, t, escapeHtml, mailListEl, pageInfoEl, prevPageBtn, nextPageBtn, filterInfoEl, getActiveSender, renderThreadList, renderFlatList }); }

  function renderThreadList(threads) {
    return renderThreadListView(threads, { state, formatTimestamp, highlightTerms, mailListEl, openThread, attachStarListeners, renderList });
  }

  function renderFlatList(messages) {
    return renderFlatListView(messages, { state, formatTimestamp, highlightTerms, mailListEl, openSingleMessage, attachStarListeners, renderList });
  }

  function attachStarListeners() { return attachStarListenersView({ state, mailListEl, renderList }); }

  function syncSelectedMailRow() { return syncSelectedMailRowView({ state, mailListEl }); }

  function showMessageDetail() { return showMessageDetailView({ state, contentSplitterEl, mailDetailViewEl, threadMessagesListEl, syncSelectedMailRow }); }

  function hideMessageDetail(restoreFocus = false) { return hideMessageDetailView({ state, contentSplitterEl, mailDetailViewEl, mailListEl }, restoreFocus); }

  async function markMessageRead(message) { return markMessageReadView(message, { state, renderList }); }

  function markThreadRead(messages) { return markThreadReadView(messages, { markMessageRead }); }

  function mailDeps() {
    return { state, detailSubjectEl, detailThreadBadgeEl, threadMessagesListEl, quickReplyTextEl, smartRepliesChipsEl, escapeHtml, highlightTerms, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, getContextualSmartReplies, markThreadRead, showMessageDetail, markMessageRead };
  }

  function openThread(thread) { return openThreadView(thread, mailDeps()); }

  function openSingleMessage(msg) { return openSingleMessageView(msg, mailDeps()); }

  // Expand / collapse all cards in thread
  let allExpanded = false;
  expandCollapseBtn.addEventListener("click", () => {
    allExpanded = !allExpanded;
    threadMessagesListEl.querySelectorAll(".thread-card").forEach((card) => {
      if (allExpanded) {
        card.classList.remove("collapsed");
        card.classList.add("expanded");
      } else {
        card.classList.add("collapsed");
        card.classList.remove("expanded");
      }
    });
  });

  // ─── Markdown Renderer ──────────────────────────────────────────────────────

  function renderMessageSourceTools(message) { return renderMessageSourceToolsView(message, { t, getActiveSender }); }
  function wireMessageSourceTools(container) { return wireMessageSourceToolsView(container, { t, getActiveSender }); }
  function renderAttachmentsSection(attachments) { return renderAttachmentsSectionView(attachments); }

  function updateSearchState() {
    const val = searchInputEl.value.trim();
    if (val.length > 0) {
      headerSearchContainer.classList.add("has-query");
      clearSearchBtn.classList.remove("hidden");
    } else {
      headerSearchContainer.classList.remove("has-query");
      clearSearchBtn.classList.add("hidden");
    }
  }

  function getSearchSuggestions(inputVal) { return getSearchSuggestionsView(inputVal, { state, getActiveSender }); }

  function renderList() { return renderListView({ state, t, escapeHtml, mailListEl, pageInfoEl, prevPageBtn, nextPageBtn, filterInfoEl, getActiveSender, renderThreadList, renderFlatList }); }

  function renderThreadList(threads) {
    return renderThreadListView(threads, { state, formatTimestamp, highlightTerms, mailListEl, openThread, attachStarListeners, renderList });
  }

  function renderFlatList(messages) {
    return renderFlatListView(messages, { state, formatTimestamp, highlightTerms, mailListEl, openSingleMessage, attachStarListeners, renderList });
  }

  function attachStarListeners() { return attachStarListenersView({ state, mailListEl, renderList }); }

  function syncSelectedMailRow() { return syncSelectedMailRowView({ state, mailListEl }); }

  function showMessageDetail() { return showMessageDetailView({ state, contentSplitterEl, mailDetailViewEl, threadMessagesListEl, syncSelectedMailRow }); }

  function hideMessageDetail(restoreFocus = false) { return hideMessageDetailView({ state, contentSplitterEl, mailDetailViewEl, mailListEl }, restoreFocus); }

  async function markMessageRead(message) { return markMessageReadView(message, { state, renderList }); }

  function markThreadRead(messages) { return markThreadReadView(messages, { markMessageRead }); }

  function mailDeps() {
    return { state, detailSubjectEl, detailThreadBadgeEl, threadMessagesListEl, quickReplyTextEl, smartRepliesChipsEl, escapeHtml, highlightTerms, renderMarkdown, renderAttachmentsSection, renderMessageSourceTools, wireMessageSourceTools, getContextualSmartReplies, markThreadRead, showMessageDetail, markMessageRead };
  }

  function openThread(thread) { return openThreadView(thread, mailDeps()); }

  function openSingleMessage(msg) { return openSingleMessageView(msg, mailDeps()); }


  // ─── Markdown Renderer ──────────────────────────────────────────────────────

  function renderMessageSourceTools(message) { return renderMessageSourceToolsView(message, { t, getActiveSender }); }
  function wireMessageSourceTools(container) { return wireMessageSourceToolsView(container, { t, getActiveSender }); }
  function renderAttachmentsSection(attachments) { return renderAttachmentsSectionView(attachments); }

  function updateSearchState() {
    const val = searchInputEl.value.trim();
    if (val.length > 0) {
      headerSearchContainer.classList.add("has-query");
      clearSearchBtn.classList.remove("hidden");
    } else {
      headerSearchContainer.classList.remove("has-query");
      clearSearchBtn.classList.add("hidden");
    }
  }

  function getSearchSuggestions(inputVal) {
    const isTrailingSpace = (inputVal || "").endsWith(" ");
    const parts = (inputVal || "").split(/\s+/).filter(Boolean);
    const existingTokens = new Set(parts.map((p) => p.toLowerCase()));
    const activeToken = isTrailingSpace ? "" : (parts[parts.length - 1] || "").toLowerCase();

    const currentPersona = getActiveSender();
    const personaObj = Array.isArray(state.agents) ? state.agents.find((x) => x.handle === currentPersona) : null;
    const personaTitle = personaObj?.profile?.name || currentPersona;
    const personaAvatar = personaObj?.profile?.emoji || "👤";

    // Standard filter operators
    const baseItems = [
      { token: "from:me", icon: personaAvatar, desc: `Sent by me (${personaTitle})` },
      { token: "to:me", icon: "📥", desc: `Received by me (${personaTitle})` },
      { token: "is:unread", icon: "📬", desc: "Unread transmissions" },
      { token: "is:starred", icon: "⭐", desc: "Starred transmissions" },
      { token: "is:read", icon: "✉️", desc: "Read transmissions" },
      { token: "has:attachment", icon: "📎", desc: "Transmissions with attachments" },
      { token: "has:image", icon: "🖼️", desc: "Transmissions with images" },
    ];

    // Dynamic agent filters derived from state.agents (never hardcoded)
    const agentItems = [];
    if (Array.isArray(state.agents)) {
      for (const agent of state.agents) {
        const handle = agent.name;
        const title = agent.title || "Agent";
        const avatar = agent.avatar || "🤖";
        agentItems.push({
          token: `from:${handle}`,
          icon: avatar,
          desc: `Transmissions sent by ${handle} (${title})`,
        });
        agentItems.push({
          token: `to:${handle}`,
          icon: "📨",
          desc: `Transmissions addressed to ${handle}`,
        });
      }
    }

    const allCandidates = [...baseItems, ...agentItems];

    // Exclude tokens that are already completely typed into the search bar
    const available = allCandidates.filter((item) => {
      const lower = item.token.toLowerCase();
      if (lower === activeToken) return false;
      if (existingTokens.has(lower) && activeToken !== lower) return false;
      return true;
    });

    if (!activeToken) {
      // When input is blank or after a space, show quick filter suggestions
      return available.slice(0, 10);
    }

    // Score and filter by active typing token
    const scored = [];
    for (const item of available) {
      const lowerTok = item.token.toLowerCase();
      const lowerDesc = item.desc.toLowerCase();

      if (lowerTok.startsWith(activeToken)) {
        scored.push({ item, score: 100 });
      } else if (lowerTok.includes(activeToken)) {
        scored.push({ item, score: 70 });
      } else if (lowerDesc.includes(activeToken)) {
        scored.push({ item, score: 40 });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.item).slice(0, 10);
  }

  const searchController = wireSearch({ state, searchInputEl, searchAutocompleteDropdownEl, searchBarEl, searchSuggestionsListEl, getSearchSuggestions, escapeHtml, updateSearchState, fetchData, headerSearchContainer });
  const { renderSuggestions, hideSearchSuggestions, updateSuggestionSelection, applySuggestion } = searchController;

  setupPagination();
  setupContextMenu();
  setupRegisterAgentModal();
  setupKanbanBoard();
  setupMobileLayout();
  setupPullToRefresh();
})();

