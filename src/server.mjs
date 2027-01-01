import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findAmqRoot, getAgentHandles, getHerdrBin, getCoordinatorDoorbellConfig, saveCoordinatorDoorbellConfig } from "./config.mjs";
import { readLocalTemplate, removeLocalTemplate, saveLocalTemplate } from "./templates.mjs";
import { markMaildirMessageRead, readRawMaildirMessage } from "./protocol.mjs";
import {
  loadAllMessages,
  loadThreads,
  loadAgentDirectory,
  loadTransportIdentities,
  sendAmqMessage,
  replyAmqMessage,
  resolveAttachmentPath,
  getStorageUsage,
  isPathSafe,
  registerAgent,
  invalidateMessageCache,
} from "./store.mjs";
import {
  listWorktrees,
  createWorktree,
  removeWorktree,
  ensureAgentWorktree,
  ensureAllWorktrees,
} from "./worktrees.mjs";
import {
  scanAgentBriefs,
  getAgentBrief,
  saveAgentBrief,
} from "./briefs.mjs";
import { getOpencodeSessionStatusMap, ensureOpencodeSessionForHandle, listOpencodeSessionMessages, formatOpencodeMessages, promptOpencodeSession, listOpencodeSessions } from "./opencode.mjs";
import {
  isDaemonRunning,
  startDaemonBackground,
  stopDaemon,
  getPidFile,
  getLockFile,
  listInbox,
  getCoordinatorDoorbellLog,
  runManualCoordinatorDoorbell,
} from "./bridge.mjs";
import {
  getHerdrAgents,
  getHerdrStatusMap,
  normalizeHerdrStatus,
  subscribeHerdrEvents,
  isHerdrAvailable,
  getSocketPath,
} from "./herdr.mjs";
import {
  findStatusFile,
  loadBoard,
  getBoardTask,
  addBoardTask,
  updateBoardTask,
  deleteBoardTask,
} from "./board.mjs";
import {
  getBlob,
  readGitRef,
  storeBlob,
} from "./blobs.mjs";
import { buildCoordinatorMetricsWithWorkAge } from "./metrics.mjs";
import { getJobQueue } from "./job-queue.mjs";
import { loadMetricsHistory, recordMetricsSample, applyHistoryWindow, DEFAULT_HISTORY_WINDOW_MS } from "./metrics-history.mjs";
import { describeCaller, recordStopAttempt, readStopLog } from "./stop-attribution.mjs";



const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.join(__dirname, "web");
const HERDR_STATUS_EVENT_TYPES = new Set(["pane_agent_status_changed", "pane.agent_status_changed", "pane.updated", "agent.state_changed", "agent.updated"]);
const HERDR_REFRESH_EVENT_TYPES = new Set(["pane_agent_detected", "pane.created", "pane.closed", "workspace.created", "workspace.closed", "agent.created", "agent.closed"]);

// Strict CSP for the local dashboard. media-src 'self' covers same-origin
// <video> attachments streamed from /api/blob/* and /api/file.
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; frame-ancestors 'none';";

export function isHerdrStatusEvent(type) {
  return HERDR_STATUS_EVENT_TYPES.has(String(type || ""));
}

export function isHerdrRefreshEvent(type) {
  return HERDR_REFRESH_EVENT_TYPES.has(String(type || ""));
}

export function findHerdrEventHandle(cache, event) {
  if (!cache || !event) return null;
  const directHandle = String(event.name || event.handle || "").trim();
  if (directHandle && cache.has(directHandle)) return directHandle;
  const paneId = String(event.pane_id || "").trim();
  if (!paneId) return null;
  for (const [handle, activity] of cache.entries()) {
    if (activity?.herdrPaneId === paneId) return handle;
  }
  return null;
}

export function mergeHerdrStatusEvent(cache, event, observedAt = new Date().toISOString()) {
  const handle = findHerdrEventHandle(cache, event);
  if (!handle || !event?.agent_status) return null;
  const current = cache.get(handle) || {};
  const nextSeq = Number(event.state_change_seq);
  const currentSeq = Number(current.herdrStateChangeSeq);
  if (Number.isFinite(nextSeq) && Number.isFinite(currentSeq) && nextSeq < currentSeq) return null;

  const next = {
    ...current,
    herdrStatus: normalizeHerdrStatus(event.agent_status),
    herdrObservedAt: observedAt,
  };
  if (Number.isFinite(nextSeq)) next.herdrStateChangeSeq = nextSeq;
  if (event.state_labels && typeof event.state_labels === "object" && !Array.isArray(event.state_labels)) {
    next.herdrStateLabels = { ...event.state_labels };
  }
  if (typeof event.title === "string" && event.title.trim()) next.herdrTitle = event.title.trim();
  cache.set(handle, next);
  return { handle, activity: next };
}

// A missing pane and a dead herdr are DIFFERENT failures and must never share a code.
//
// Herdr answers an unknown handle with a structured `agent_not_found` payload, and a
// dead/unreachable binary with a spawn error. Both used to render as the single string
// "herdr-unavailable", which made a total outage and two benign mailbox rows look
// identical. That is exactly backwards: the outage is the condition that needs a human,
// and it was the one being hidden. `user` and `worker` have AMQ mailboxes but no agent
// pane, so a fleet with a perfectly healthy herdr reported two red errors a reader would
// (correctly) dismiss as noise - and then a real outage later looked like that same
// familiar noise.
//
// Exported so it can be tested directly: this classifier is the only thing standing
// between a dead herdr and an unreadable dashboard.
export function classifyPaneRead({ err, stdout, stderr } = {}) {
  // Herdr writes its JSON error envelope to STDERR, not stdout (observed on 0.7.5:
  // `agent read user` -> exit 1, empty stdout, envelope on stderr). Reading only
  // stdout is why the first version of this fix passed every unit test and still
  // reported a live outage in production: the test fixture used a payload herdr
  // never emits on that path. Both streams are parsed.
  let code = null;
  for (const stream of [stdout, stderr]) {
    const text = String(stream || "").trim();
    if (!text.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(text);
      if (parsed && parsed.error && parsed.error.code) {
        code = parsed.error.code;
        break;
      }
    } catch {
      // Not herdr's JSON envelope (a normal pane read is raw terminal text).
    }
  }
  // agent_not_found is a FACT ABOUT THE HANDLE, so it is checked before `err`:
  // it arrives WITH a non-zero exit, so trusting the exit code alone would classify
  // every missing pane as a herdr outage.
  if (code === "agent_not_found") {
    return { ok: false, error: "no-pane" };
  }
  if (err) return { ok: false, error: "herdr-unavailable" };
  return { ok: true, error: null };
}

// The board grows without bound and nothing was trimming it: `done` had reached 325
// cards, so every poll of /api/board shipped 853 KB of archive to render a column most
// people scroll past once. The cost was not hypothetical - it is paid on every refresh,
// every SSE-triggered re-render, and every second browser tab.
//
// The archive is bounded by default, but the TOTAL is always reported, so the UI can
// say "325 done, showing 25" instead of silently pretending the board has 25.
// Active columns are never trimmed: a card you can act on must never be the one hidden.
//
// doneLimit:
//   absent  -> defaultDoneLimit (25)
//   0       -> no done cards at all
//   n       -> the n most recently updated
//   -1/"all" -> everything (the escape hatch, and the old behaviour)
export function applyColumnLimits(columns, params, { defaultDoneLimit = 25 } = {}) {
  const source = columns || {};
  const done = Array.isArray(source.done) ? source.done : [];
  const raw = params && typeof params.get === "function" ? params.get("doneLimit") : null;

  let limit = defaultDoneLimit;
  if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
    const text = String(raw).trim().toLowerCase();
    if (text === "all") {
      limit = Infinity;
    } else {
      const n = Number(text);
      // An unparseable value must not become NaN and silently yield an empty column,
      // which would read as "the board is empty" rather than "you typed nonsense".
      if (!Number.isFinite(n)) {
        limit = defaultDoneLimit;
      } else {
        limit = n < 0 ? Infinity : Math.floor(n);
      }
    }
  }

  // Sort explicitly instead of inheriting loadBoard's incidental order: "most recent N"
  // has to mean most recent, not "whichever 25 happened to be in this order".
  const byRecency = (a, b) =>
    String(b.updated || b.created || "").localeCompare(String(a.updated || a.created || ""));
  const sorted = [...done].sort(byRecency);
  const kept = limit === Infinity ? sorted : sorted.slice(0, limit);

  return {
    columns: { ...source, done: kept },
    columnsMeta: {
      done: {
        total: done.length,
        returned: kept.length,
        truncated: kept.length < done.length,
        limit: limit === Infinity ? "all" : limit,
      },
    },
  };
}

// Is the running daemon supervised by something that will bring it back?
//
// The dashboard's stop button used to call stopDaemon() unconditionally. Under systemd
// that is not a stop, it is a brief outage: the unit has Restart=always, so the daemon
// returns seconds later and the button reports success for an effect that does not
// last. Worse, it is one of only two code paths that send SIGTERM to the bridge, and
// the bridge was observed being terminated every ~60-100s for no reason either of us
// could attribute - so a button that fires SIGTERM on a supervised daemon is both a
// lie and a suspect.
//
// Detection is by parentage, not by asking systemd: the daemon is exec'd under `flock`,
// so a supervised daemon's parent is a flock process holding the lock file. An
// unsupervised one (launched by a CLI or by this dashboard) has a different parent.
export function isBridgeSupervised(pid) {
  const target = pid || (() => {
    try {
      const raw = fs.readFileSync(getPidFile(), "utf8").trim();
      return Number(raw) || null;
    } catch {
      return null;
    }
  })();
  if (!target) return { supervised: false, reason: "no-pid" };
  let stat;
  try {
    stat = fs.readFileSync(`/proc/${target}/stat`, "utf8");
  } catch {
    return { supervised: false, reason: "no-proc" };
  }
  // comm may contain spaces/parens; ppid is the field after the final ')'.
  const after = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const ppid = Number(after[1]);
  if (!ppid) return { supervised: false, reason: "no-ppid" };
  let cmd = "";
  try {
    cmd = fs.readFileSync(`/proc/${ppid}/cmdline`, "utf8").replace(/\0/g, " ");
  } catch {
    return { supervised: false, reason: "no-parent" };
  }
  const supervised = /flock/.test(cmd) && cmd.includes(getLockFile());
  return {
    supervised,
    reason: supervised ? "flock-parent" : "standalone-parent",
    pid: target,
    ppid,
  };
}

// historyWindow=<ms> | "all". Default is the 6h window. "all" restores the previous
// unbounded-by-time behaviour for anyone who needs the full span.
function resolveHistoryWindow(params) {
  const raw = params && typeof params.get === "function" ? params.get("historyWindow") : null;
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { windowMs: DEFAULT_HISTORY_WINDOW_MS };
  }
  const text = String(raw).trim().toLowerCase();
  if (text === "all") return { windowMs: Infinity };
  const n = Number(text);
  // Unparseable falls back to the default rather than emptying the history.
  if (!Number.isFinite(n) || n <= 0) return { windowMs: DEFAULT_HISTORY_WINDOW_MS };
  return { windowMs: Math.floor(n) };
}


async function resolveStatusMap(amqRoot) {
  const deliveryMode = process.env.AMQ_DOORBELL_BACKEND || process.env.AMQ_DELIVERY || "herdr";
  if (deliveryMode === "opencode-session" || deliveryMode === "opencode-v2") {
    return getOpencodeSessionStatusMap({
      handles: getAgentHandles(amqRoot) || [],
      directory: path.resolve(path.dirname(amqRoot)),
    });
  }
  return getHerdrStatusMap({ amqRoot });
}
export function startWebServer({
  port = 8505,
  host = process.env.AGMAIL_HOST || "127.0.0.1",
  amqRoot = findAmqRoot(),
  jobTokenOverride,
  doorbellTokenOverride,
} = {}) {
  if (!amqRoot) {
    console.error("❌ Cannot start web server: No .agent-mail directory found.");
    process.exit(1);
  }

  // Durable executable queue is separate from the one-heavy-job Godot lock.
  const jobQueue = getJobQueue({ amqRoot });
  const metricsHistoryFile = path.join(amqRoot, "coordinator-metrics-history.json");
  const jobToken = String(jobTokenOverride ?? process.env.AGMAIL_JOB_TOKEN ?? "");
  const doorbellToken = String(doorbellTokenOverride ?? process.env.AGMAIL_DOORBELL_TOKEN ?? "");
  const doorbellCookie = `agmail_doorbell_${crypto.randomBytes(24).toString("hex")}`;

  function authorizeJobMutation(req, res) {
    if (!jobToken) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "job mutations disabled until AGMAIL_JOB_TOKEN is configured" }));
      return false;
    }
    if (req.headers["x-agmail-job-token"] !== jobToken) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "job mutation authorization failed" }));
      return false;
    }
    return true;
  }

  function authorizeManualDoorbell(req, res) {
    if (jobToken && req.headers["x-agmail-job-token"] === jobToken) return true;
    if (doorbellToken && req.headers["x-agmail-doorbell-token"] === doorbellToken) return true;
    const origin = String(req.headers.origin || "");
    const expectedOrigin = `http://${req.headers.host}`;
    const cookie = String(req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${doorbellCookie}=`));
    if (origin !== expectedOrigin || req.headers["x-agmail-doorbell"] !== "1" || cookie !== `${doorbellCookie}=1`) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "manual doorbell requires same-origin dashboard authorization" }));
      return false;
    }
    return true;
  }

  // Active SSE clients
  const sseClients = new Set();

  // ─── Herdr live agent status cache ─────────────────────────────────────────
  // Map<handle, { herdrStatus, herdrPaneId, herdrWorkspaceId, ... }>
  let herdrStatusCache = new Map();
  let herdrSubscription = null;
  let herdrRefreshDebounce = null;
  let herdrStatusFlushTimer = null;
  const pendingHerdrStatusEvents = new Map();

  function broadcastSSE(payload) {
    const msg = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try { client.write(msg); } catch {}
    }
  }

  async function refreshHerdrCache() {
    try {
      herdrStatusCache = await resolveStatusMap(amqRoot);
    } catch {}
  }

  function scheduleHerdrRefresh(reason = "event") {
    if (isClosing) return;
    clearTimeout(herdrRefreshDebounce);
    herdrRefreshDebounce = setTimeout(async () => {
      await refreshHerdrCache();
      broadcastSSE({ type: "herdr_agents_refresh", reason, at: new Date().toISOString() });
    }, 80);
  }

  function queueHerdrStatusEvent(event) {
    const handle = findHerdrEventHandle(herdrStatusCache, event);
    if (!handle || !event?.agent_status) {
      scheduleHerdrRefresh("status");
      return;
    }
    const current = herdrStatusCache.get(handle);
    const nextStatus = normalizeHerdrStatus(event.agent_status);
    if (current?.herdrStatus === nextStatus && !event.state_labels && !event.title) return;
    pendingHerdrStatusEvents.set(handle, event);
    if (herdrStatusFlushTimer) return;
    herdrStatusFlushTimer = setTimeout(() => {
      herdrStatusFlushTimer = null;
      const pending = new Map(pendingHerdrStatusEvents);
      pendingHerdrStatusEvents.clear();
      for (const [pendingHandle, pendingEvent] of pending) {
        const merged = mergeHerdrStatusEvent(herdrStatusCache, pendingEvent);
        if (!merged || merged.handle !== pendingHandle) continue;
        broadcastSSE({
          type: "herdr_agent_update",
          handle: merged.handle,
          herdrStatus: merged.activity.herdrStatus,
          stateLabels: merged.activity.herdrStateLabels || {},
          title: merged.activity.herdrTitle || null,
          at: merged.activity.herdrObservedAt,
        });
      }
    }, 250);
  }

  let isClosing = false;
  let herdrReconnectTimeout = null;

  function startHerdrSubscription() {
    if (isClosing) return;
    if (herdrSubscription) {
      try { herdrSubscription.close(); } catch {}
    }
    herdrSubscription = subscribeHerdrEvents({
      onConnect: () => {
        scheduleHerdrRefresh("connected");
      },
      onEvent: (event) => {
        const type = String(event?.type || "");
        if (isHerdrStatusEvent(type)) {
          queueHerdrStatusEvent(event);
        } else if (isHerdrRefreshEvent(type)) {
          scheduleHerdrRefresh(type);
        }
      },
      onDisconnect: () => {
        herdrStatusCache = new Map();
        pendingHerdrStatusEvents.clear();
        if (herdrStatusFlushTimer) clearTimeout(herdrStatusFlushTimer);
        herdrStatusFlushTimer = null;
        broadcastSSE({ type: "herdr_agents_refresh", reason: "disconnected", at: new Date().toISOString() });
        if (!isClosing) {
          herdrReconnectTimeout = setTimeout(startHerdrSubscription, 5000);
        }
      },
    });
  }

  // Start Herdr integration (non-fatal if Herdr not running)
  refreshHerdrCache().then(() => startHerdrSubscription()).catch(() => {});

  // Safety poll: socket events alone left the cache 28+ minutes stale when
  // status transitions arrived under an unsubscribed type. Re-poll on a
  // timer and broadcast only when the status signature actually changed.
  const HERDR_SAFETY_POLL_MS = parseInt(process.env.HERDR_SAFETY_POLL_MS || "20000", 10);
  const herdrCacheSignature = () =>
    [...herdrStatusCache].map(([h, v]) => `${h}:${v?.herdrStatus || "?"}`).sort().join("|");
  let lastHerdrSignature = herdrCacheSignature();
  const herdrSafetyTimer = setInterval(async () => {
    if (isClosing) return;
    try {
      await refreshHerdrCache();
      const sig = herdrCacheSignature();
      if (sig !== lastHerdrSignature) {
        lastHerdrSignature = sig;
        broadcastSSE({ type: "herdr_agents_refresh", reason: "safety-poll", at: new Date().toISOString() });
      }
    } catch {}
  }, HERDR_SAFETY_POLL_MS);
  if (herdrSafetyTimer.unref) herdrSafetyTimer.unref();

  let watchDebounce = null;
  let watcher = null;
  try {
    watcher = fs.watch(amqRoot, { recursive: true }, (eventType, filename) => {
      if (!filename || filename.includes(".git") || filename.includes(".tmp")) return;

      invalidateMessageCache();

      clearTimeout(watchDebounce);
      watchDebounce = setTimeout(() => {
        broadcastSSE({ type: "mail_update", at: new Date().toISOString() });
      }, 200);
    });
  } catch (err) {
    console.warn(`[web] Warning: could not setup fs.watch on ${amqRoot}: ${err.message}`);
  }

  // Watch .opencode/bus/STATUS.md for real-time board updates
  const repoRoot = path.resolve(path.dirname(amqRoot));
  const statusFile = findStatusFile(repoRoot);
  let statusWatcher = null;
  let statusDebounce = null;
  if (statusFile && fs.existsSync(statusFile)) {
    try {
      statusWatcher = fs.watch(statusFile, () => {
        clearTimeout(statusDebounce);
        statusDebounce = setTimeout(() => {
          broadcastSSE({ type: "board_update", at: new Date().toISOString() });
        }, 150);
      });
    } catch {}
  }



  const requestHandler = async (req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-AGmail-Doorbell, X-AGmail-Doorbell-Token, X-AGmail-Job-Token");
    }
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

    // ─── Compliance: Strict Security Headers ───────────────────────────────
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      CONTENT_SECURITY_POLICY
    );
    res.setHeader("Referrer-Policy", "no-referrer");

    // ─── Compliance: Host Header & DNS Rebinding Protection ───────────────
    const rawHost = (req.headers.host || "").toLowerCase().trim();
    let hostHeader = rawHost;
    if (hostHeader.startsWith("[")) {
      const closeBracket = hostHeader.indexOf("]");
      hostHeader = closeBracket !== -1 ? hostHeader.slice(1, closeBracket) : hostHeader;
    } else {
      hostHeader = hostHeader.split(":")[0];
    }

    const isLocalHost =
      hostHeader === "localhost" ||
      hostHeader === "127.0.0.1" ||
      hostHeader === "::1" ||
      !rawHost; // In-memory or direct tests without host header

    if (!isLocalHost) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          error: "Forbidden: Invalid Host header (DNS rebinding protection). AGmail is strictly local-only.",
          rejectedHost: rawHost,
        })
      );
      return;
    }

    // ─── Compliance: Null-byte injection check ──────────────────────────────
    if (req.url && (req.url.includes("\0") || req.url.includes("%00"))) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Forbidden: Null-byte injection detected" }));
      return;
    }

    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    // ─── API Routes ──────────────────────────────────────────────────────────

    if (pathname === "/api/status" && req.method === "GET") {
      const pid = isDaemonRunning();
      const handles = getAgentHandles(amqRoot);
      let totalUnread = 0;
      for (const h of handles) {
        totalUnread += listInbox(amqRoot, h).length;
      }

      const doorbellBackend = (process.env.AMQ_DOORBELL_BACKEND || process.env.AMQ_DELIVERY || "herdr").toLowerCase();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          amqRoot,
          daemonRunning: Boolean(pid),
          pid: pid || null,
          totalUnread,
          agentCount: handles.length,
          storage: getStorageUsage(amqRoot),
          doorbellBackend,
        })
      );
      return;
    }

    if (pathname === "/api/models" && req.method === "GET") {
      // Suggestion models list for flexible combo input (not hardcoded restricted)
      const models = [
        { id: "claude-3-7-sonnet", name: "Claude 3.7 Sonnet (Thinking & Code)" },
        { id: "claude-3-5-sonnet", name: "Claude 3.5 Sonnet" },
        { id: "claude-3-5-haiku", name: "Claude 3.5 Haiku" },
        { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
        { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
        { id: "gpt-4o", name: "GPT-4o" },
        { id: "o3-mini", name: "o3-mini" },
        { id: "deepseek-r1", name: "DeepSeek R1" },
        { id: "deepseek-chat", name: "DeepSeek V3" },
        { id: "ollama/qwen2.5-coder", name: "Qwen 2.5 Coder (Local Ollama)" },
        { id: "ollama/llama3.3", name: "Llama 3.3 (Local Ollama)" },
      ];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(models));
      return;
    }

    if (pathname === "/api/agents" && req.method === "GET") {
      const agents = loadAgentDirectory(amqRoot);
      // Merge live Herdr status into each agent record
      const enriched = agents.map((a) => {
        const h = herdrStatusCache.get(a.handle);
        if (!h) return a;
        return {
          ...a,
          herdrStatus: h.herdrStatus,
          herdrPaneId: h.herdrPaneId,
          herdrWorkspaceId: h.herdrWorkspaceId,
          herdrTabId: h.herdrTabId,
          herdrTitle: h.herdrTitle,
          herdrObservedAt: h.herdrObservedAt,
           interactiveReady: h.interactiveReady,
           agentType: h.agentType,
           runtimeModel: h.herdrModel || null,
           modelSource: h.herdrModelSource || null,
           herdrActivity: {
            status: h.herdrStatus,
            title: h.herdrMetadataTitle || h.herdrTitle,
            terminalTitle: h.herdrTerminalTitle,
            metadataTitle: h.herdrMetadataTitle,
            stateLabels: h.herdrStateLabels || {},
            tokens: h.herdrTokens || [],
            stateChangeSeq: h.herdrStateChangeSeq,
            observedAt: h.herdrObservedAt,
             focused: h.herdrFocused,
             launchPending: h.herdrLaunchPending,
             model: h.herdrModel || null,
             modelSource: h.herdrModelSource || null,
           },
          status: h.herdrStatus !== "unknown" ? h.herdrStatus : (a.status || "offline"),
        };
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      // The array shape is unchanged, and stays unchanged on purpose: this endpoint is consumed
      // as a bare array in more than one place, and a client handed an object where it expects
      // a list reads an empty fleet rather than a broken response. Transport identities, which
      // are mailboxes rather than teammates, have their own endpoint below.
      res.end(JSON.stringify(enriched));
      return;
    }

    if (pathname === "/api/transport-identities" && req.method === "GET") {
      // Mailboxes that exist because mail was sent to or from them: `board`, which sends the
      // board's own notifications, and anything a probe ever addressed. They are addressable
      // and they are not teammates, and a client that shows a message from one without being
      // able to say what it is leaves the reader guessing.
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(loadTransportIdentities(amqRoot)));
      return;
    }

    if (pathname === "/api/session-prompt" && req.method === "POST") {
      // local UI mutation: same-origin only
      const origin = String(req.headers.origin || "");
      const host = String(req.headers.host || "");
      // local-only dashboard; tunnel/proxy origins may differ
      const body = await parseJsonBody(req);
      const handle = String(body?.handle || "").trim();
      const text = String(body?.text || "").trim();
      if (!handle || !text) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "handle and text required" }));
        return;
      }
      try {
        const directory = path.resolve(path.dirname(amqRoot));
        const ensured = ensureOpencodeSessionForHandle(handle, { directory, agent: handle });
        const sessionId = ensured?.session?.id;
        if (!sessionId) throw new Error("no session");
        promptOpencodeSession(sessionId, text, {}, {});
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, sessionId, handle }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
      }
      return;
    }

    if (pathname === "/api/herdr-agents" && req.method === "GET") {
      // Raw Herdr agent snapshot — all panes, not just named ones
      const agents = await getHerdrAgents();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(agents));
      return;
    }

    if (pathname === "/api/panes" && req.method === "GET") {
      // Live view per lane. OpenCode-session mode: real session messages/tool calls
      // (one shared service, many sessions). Default: herdr terminal tails.
      const rawLines = parseInt(url.searchParams.get("lines") || "40", 10);
      const lineCount = Number.isFinite(rawLines) ? Math.min(200, Math.max(5, rawLines)) : 40;
      const only = (url.searchParams.get("handle") || "").trim();
      const agents = loadAgentDirectory(amqRoot).filter((a) => !only || a.handle === only);
      const deliveryMode = process.env.AMQ_DOORBELL_BACKEND || process.env.AMQ_DELIVERY || "herdr";
      const useOpencodeSession = deliveryMode === "opencode-session" || deliveryMode === "opencode-v2";

      if (useOpencodeSession) {
        const directory = path.resolve(path.dirname(amqRoot));
        // one list call for all sessions (avoid N ensure calls)
        let byTitle = new Map();
        try {
          const listed = listOpencodeSessions({ directory, limit: 200 }, {});
          const items = Array.isArray(listed?.data) ? listed.data : Array.isArray(listed) ? listed : [];
          byTitle = new Map(items.filter(s => s && s.title).map(s => [s.title, s]));
        } catch {}
        const panes = await Promise.all(agents.map(async (a) => {
          try {
            const found = byTitle.get("amq:" + a.handle);
            const sessionId = found?.id || null;
            if (!sessionId) {
              return { handle: a.handle, ok: true, kind: "opencode-session", sessionId: null, output: "(no session yet)", messages: [], at: new Date().toISOString() };
            }
            const msgs = listOpencodeSessionMessages(sessionId, { limit: lineCount }, {});
            const output = formatOpencodeMessages(msgs, { maxChars: 6000 });
            const raw = Array.isArray(msgs?.data) ? msgs.data : Array.isArray(msgs) ? msgs : [];
            return { handle: a.handle, ok: true, kind: "opencode-session", sessionId, output, messages: raw.slice(-40), at: new Date().toISOString() };
          } catch (err) {
            return { handle: a.handle, ok: false, kind: "opencode-session", error: "opencode-unavailable", output: "OpenCode session unavailable.", at: new Date().toISOString() };
          }
        }));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(panes));
        return;
      }

      // Bounded: clamped line count, per-pane timeout, truncated output.
      const panes = await Promise.all(
        agents.map(
          (a) =>
            new Promise((resolve) => {
              execFile(
                getHerdrBin(),
                ["agent", "read", a.handle, "--lines", String(lineCount), "--format", "text"],
                { timeout: 8000, maxBuffer: 1024 * 1024 },
                (err, stdout, stderr) => {
                  const clean = String(stdout || "")
                    // eslint-disable-next-line no-control-regex
                    .replace(/\u001b\[[0-9;]*m/g, "")
                    .replace(/\r/g, "");
                  // Stable error code only: raw spawn errors leak tmp paths
                  // and binary locations into the UI (and API responses).
                  resolve({
                    handle: a.handle,
                    ...classifyPaneRead({ err, stdout, stderr }),
                    output: clean.slice(-6000),
                    at: new Date().toISOString(),
                  });
                }
              );
            })
        )
      );
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(panes));
      return;
    }

    if (pathname === "/api/agents" && req.method === "POST") {
      const body = await parseJsonBody(req);
      if (body.__error) {
        res.writeHead(413, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: body.__error }));
        return;
      }
      const repoRoot = path.resolve(path.dirname(amqRoot));
      // Workspaces are the default under the hood: automatically isolate agent in .worktrees/<handle>
      const worktreeResult = ensureAgentWorktree(repoRoot, body.handle, body.branch);
      const result = registerAgent(amqRoot, {
        ...body,
        worktree: worktreeResult?.ok ? worktreeResult.path : body.worktree,
      });
      // Refresh Herdr cache after registration
      scheduleHerdrRefresh("agent_registered");
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...result, worktreeResult }));
      return;
    }


    if (pathname === "/api/agent-briefs" && req.method === "GET") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const handle = url.searchParams.get("handle");
      if (handle) {
        const brief = getAgentBrief(repoRoot, handle);
        if (brief) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, brief }));
        } else {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: `Brief not found for ${handle}` }));
        }
        return;
      }
      const briefsMap = scanAgentBriefs(repoRoot);
      const list = Array.from(briefsMap.values());
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(list));
      return;
    }

    if (pathname.startsWith("/api/agent-briefs/") && req.method === "GET") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const handle = decodeURIComponent(pathname.slice("/api/agent-briefs/".length));
      const brief = getAgentBrief(repoRoot, handle);
      if (brief) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, brief }));
      } else {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: `Brief not found for ${handle}` }));
      }
      return;
    }

    // ─── Templates ──────────────────────────────────────────────────────────────────
    // The loader in templates.mjs has always been able to READ a doorbell template; nothing
    // could WRITE one, which is why the dashboard has nothing to show. These two routes are the
    // whole of that gap, and both refuse rather than half-apply: a validation problem returns
    // 400 with the problems, and an unsafe location returns 400 without touching disk.
    //
    // The name is checked against ALLOWED_TEMPLATES inside the writer rather than here, so this
    // route cannot become a second and laxer gate. A route that validated on its own is exactly
    // how a UI ends up reporting a save the loader will then refuse.
    if (pathname.startsWith("/api/templates/")) {
      const name = decodeURIComponent(pathname.slice("/api/templates/".length));
      if (req.method === "GET") {
        const current = readLocalTemplate(amqRoot, name);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, ...current }));
        return;
      }
      if (req.method === "PUT" || req.method === "POST") {
        const body = await parseJsonBody(req);
        const source = typeof body?.source === "string" ? body.source : null;
        if (source === null) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, written: false, problems: [{ kind: "no_source", message: "a `source` string is required" }] }));
          return;
        }
        // An empty body means REMOVE the template, not "save an empty one". There is a real
        // difference between a doorbell using the built-in text and a doorbell that is broken,
        // and removal has to be expressible or an operator who dislikes their template has no
        // way back to the default.
        if (!source.trim()) {
          const removed = removeLocalTemplate(amqRoot, name);
          res.writeHead(removed.ok ? 200 : 400, { "Content-Type": "application/json" });
          res.end(JSON.stringify(removed));
          return;
        }
        const saved = saveLocalTemplate(amqRoot, name, source);
        res.writeHead(saved.ok ? 200 : 400, { "Content-Type": "application/json" });
        res.end(JSON.stringify(saved));
        return;
      }
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "use GET to read or PUT to write" }));
      return;
    }

    if (pathname === "/api/agent-briefs" && req.method === "POST") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const body = await parseJsonBody(req);
      const result = saveAgentBrief(repoRoot, body.handle, body);
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === "/api/worktrees" && req.method === "GET") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const worktrees = listWorktrees(repoRoot);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(worktrees));
      return;
    }

    if (pathname === "/api/worktrees" && req.method === "POST") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const body = await parseJsonBody(req);
      const result = createWorktree(repoRoot, body);
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === "/api/worktrees/ensure" && req.method === "POST") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const body = await parseJsonBody(req);
      const result = ensureAgentWorktree(repoRoot, body.handle, body.branch);
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === "/api/worktrees/ensure-all" && req.method === "POST") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const handles = getAgentHandles(amqRoot);
      const results = ensureAllWorktrees(repoRoot, handles);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, results }));
      return;
    }

    if (pathname === "/api/worktrees" && req.method === "DELETE") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const body = await parseJsonBody(req);
      const targetPath = body.targetPath || url.searchParams.get("path");
      const force = body.force ?? (url.searchParams.get("force") === "true");
      const result = removeWorktree(repoRoot, { targetPath, force });
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    // ─── Coordinator doorbell controls ───────────────────────────────────────

    if (pathname === "/api/coordinator-doorbell" && req.method === "GET") {
      res.setHeader("Set-Cookie", `${doorbellCookie}=1; HttpOnly; SameSite=Strict; Path=/`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, config: getCoordinatorDoorbellConfig(), log: getCoordinatorDoorbellLog(20) }));
      return;
    }

    if (pathname === "/api/coordinator-doorbell/ping" && req.method === "POST") {
      if (!authorizeManualDoorbell(req, res)) return;
      const result = runManualCoordinatorDoorbell({ amqRoot });
      broadcastSSE({ type: "coordinator_doorbell_manual", at: new Date().toISOString() });
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...result, config: getCoordinatorDoorbellConfig(), log: getCoordinatorDoorbellLog(20) }));
      return;
    }

    if (pathname === "/api/coordinator-doorbell" && req.method === "POST") {
      const body = await parseJsonBody(req);
      const config = saveCoordinatorDoorbellConfig({ enabled: body.enabled });
      broadcastSSE({ type: "coordinator_doorbell_update", at: new Date().toISOString() });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, config, log: getCoordinatorDoorbellLog(20) }));
      return;
    }

    // ─── Durable executable job queue ───────────────────────────────────────

    if (pathname === "/api/coordinator/history" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, ...loadMetricsHistory(metricsHistoryFile) }));
      return;
    }

    if (pathname === "/api/jobs" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(jobQueue.snapshot()));
      return;
    }

    if (pathname === "/api/jobs" && req.method === "POST") {
      if (!authorizeJobMutation(req, res)) return;
      try {
        const body = await parseJsonBody(req);
        const job = jobQueue.enqueue(body);
        broadcastSSE({ type: "job_update", action: "enqueued", jobId: job.id, at: new Date().toISOString() });
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, job }));
      } catch (error) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: error.message }));
      }
      return;
    }

    if (pathname === "/api/jobs/run" && req.method === "POST") {
      if (!authorizeJobMutation(req, res)) return;
      try {
        const body = await parseJsonBody(req);
        const results = await jobQueue.drain({ concurrency: body.concurrency });
        broadcastSSE({ type: "job_update", action: "drained", count: results.length, at: new Date().toISOString() });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, results, metrics: jobQueue.metrics() }));
      } catch (error) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: error.message }));
      }
      return;
    }

    if (pathname.startsWith("/api/jobs/") && req.method === "GET") {
      const jobId = decodeURIComponent(pathname.slice("/api/jobs/".length));
      const job = jobQueue.get(jobId);
      res.writeHead(job ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(job ? { ok: true, job } : { ok: false, error: "job not found" }));
      return;
    }

    if (pathname.startsWith("/api/jobs/") && req.method === "PATCH") {
      if (!authorizeJobMutation(req, res)) return;
      const jobId = decodeURIComponent(pathname.slice("/api/jobs/".length));
      try {
        const body = await parseJsonBody(req);
        let job;
        if (body.action === "cancel") job = jobQueue.cancel(jobId);
        else if (body.action === "heartbeat") job = jobQueue.heartbeat(jobId, body.workerId);
        else throw new Error("action must be cancel or heartbeat");
        broadcastSSE({ type: "job_update", action: body.action, jobId, at: new Date().toISOString() });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, job }));
      } catch (error) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: error.message }));
      }
      return;
    }

    // ─── Kanban Board Routes ─────────────────────────────────────────────────

    // Standalone coordinator metrics and alerts.
    //
    // WHY THESE EXIST: alerts were only observable through /api/board, which is a
    // ~387 KB payload. So "did the alert fire?" and, far worse, "did the alert STAY
    // quiet?" could not be answered without fetching the whole board - and a negative
    // claim needs an instrument that could have contained the event. This is the same
    // defect as citing a request log that does not record requests: the silence was
    // unreadable, not absent.
    if ((pathname === "/api/metrics" || pathname === "/api/alerts") && req.method === "GET") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const board = loadBoard(repoRoot, amqRoot);
      const statusMap = await resolveStatusMap(amqRoot);
      const { metrics: coordinator } = await buildCoordinatorMetricsWithWorkAge({
        handles: getAgentHandles(amqRoot),
        agentStatuses: Object.fromEntries(statusMap),
        board,
        jobQueue,
        repos: [repoRoot, path.join(repoRoot, "..", "herdr-plugin-amq")],
      });
      if (pathname === "/api/alerts") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ alerts: coordinator.alerts || [], at: new Date().toISOString() }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(coordinator));
      return;
    }

    if (pathname === "/api/health" && req.method === "GET") {
      // Cheap liveness that does NOT depend on herdr. /api/status reporting 200 while
      // panes say herdr-unavailable is the failure shape that cost us an evening: a
      // healthy endpoint over a degraded system.
      const bridgePid = isDaemonRunning();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        ok: true,
        at: new Date().toISOString(),
        amqRoot,
        bridge: { running: Boolean(bridgePid), pid: bridgePid || null },
        herdr: { bin: getHerdrBin(), available: await isHerdrAvailable() },
      }));
      return;
    }

    if (pathname === "/api/board" && req.method === "GET") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const board = loadBoard(repoRoot, amqRoot);
      const statusMap = await resolveStatusMap(amqRoot);
      // The async wrapper resolves cited-commit dates with git, then delegates to the
      // sync builder. Work-age is report-only and degrades to "undated" on any failure,
      // so it can never take /api/board down.
      const { metrics: coordinator } = await buildCoordinatorMetricsWithWorkAge({
        handles: getAgentHandles(amqRoot),
        agentStatuses: Object.fromEntries(statusMap),
        board,
        jobQueue,
        repos: [repoRoot, path.join(repoRoot, "..", "herdr-plugin-amq")],
      });
      const history = applyHistoryWindow(
        recordMetricsSample(metricsHistoryFile, coordinator),
        resolveHistoryWindow(url.searchParams)
      );
      const { columns, columnsMeta } = applyColumnLimits(board.columns, url.searchParams);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ ok: true, ...board, columns, columnsMeta, coordinator, coordinatorHistory: history })
      );
      return;
    }

    if (pathname === "/api/board/tasks" && req.method === "POST") {
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const body = await parseJsonBody(req);
      const result = addBoardTask(repoRoot, amqRoot, body);
      if (result.ok) {
        broadcastSSE({ type: "board_update", at: new Date().toISOString() });
      }
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    // The read half of the task resource. PATCH and DELETE existed without it, which
    // is the half-wired shape: a caller could mutate a card it had no way to read
    // back, and "Not Found" for a card that demonstrably exists is indistinguishable
    // from "Not Found" for one that does not.
    if (pathname.startsWith("/api/board/tasks/") && req.method === "GET") {
      const taskId = decodeURIComponent(pathname.slice("/api/board/tasks/".length));
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const located = getBoardTask(repoRoot, amqRoot, taskId);
      if (!located?.task) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, taskId, task: located.task, stage: located.stage }));
      return;
    }

    if (pathname.startsWith("/api/board/tasks/") && req.method === "PATCH") {
      const taskId = decodeURIComponent(pathname.slice("/api/board/tasks/".length));
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const body = await parseJsonBody(req);
      // An actor is optional but must never be guessed. Without one the notification
      // records "not recorded" rather than crediting the card owner with a change they
      // did not make. Callers may pass `from` in the body or X-AGmail-Actor.
      const actor = String(
        (body && typeof body.from === "string" && body.from) ||
        (req.headers["x-agmail-actor"] || "") ||
        "",
      ).trim();
      const result = updateBoardTask(repoRoot, amqRoot, taskId, body, actor ? { from: actor } : {});
      if (result.ok) {
        broadcastSSE({ type: "board_update", at: new Date().toISOString() });
      }
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname.startsWith("/api/board/tasks/") && req.method === "DELETE") {
      const taskId = decodeURIComponent(pathname.slice("/api/board/tasks/".length));
      const repoRoot = path.resolve(path.dirname(amqRoot));
      const result = deleteBoardTask(repoRoot, amqRoot, taskId);
      if (result.ok) {
        broadcastSSE({ type: "board_update", at: new Date().toISOString() });
      }
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }


    // The raw markdown a sender actually wrote, byte for byte.
    //
    // A rendered message and its source are two different things, and a reader who cannot
    // see the source cannot tell which one they are looking at. That confusion is not
    // hypothetical: a 42-byte probe attachment was read as a broken deliverable because
    // nothing on the surface let the reader open the file and see it was deliberate.
    //
    // Served as text/plain so a browser renders the bytes rather than re-interpreting them,
    // and as a JSON envelope with the same text when `?format=json` is asked for, so the
    // client can offer a copy action without scraping HTML.
    if (pathname.startsWith("/api/messages/") && pathname.endsWith("/raw") && req.method === "GET") {
      const messageId = decodeURIComponent(pathname.slice("/api/messages/".length, -"/raw".length));
      const account = url.searchParams.get("account") || "user";
      if (account === "all" || !/^[A-Za-z0-9_-]{1,128}$/.test(account)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "A concrete mailbox account is required" }));
        return;
      }
      const found = readRawMaildirMessage(amqRoot, account, messageId);
      if (!found.ok) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: found.error || "not found" }));
        return;
      }
      if (url.searchParams.get("format") === "json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, id: found.id, from: found.from, to: found.to, subject: found.subject, raw: found.raw }));
        return;
      }
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `inline; filename="${messageId.replace(/[^A-Za-z0-9_.-]/g, "_")}.md"`,
        "X-Content-Type-Options": "nosniff",
      });
      res.end(found.raw);
      return;
    }

    if (pathname.startsWith("/api/messages/") && pathname.endsWith("/read") && req.method === "POST") {
      const messageId = decodeURIComponent(pathname.slice("/api/messages/".length, -"/read".length));
      const account = url.searchParams.get("account") || "user";
      if (account === "all" || !/^[A-Za-z0-9_-]{1,128}$/.test(account)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "A concrete mailbox account is required" }));
        return;
      }
      const result = markMaildirMessageRead(amqRoot, account, messageId);
      if (result.ok) {
        invalidateMessageCache();
        broadcastSSE({ type: "mail_update", reason: "message_read", account, messageId, at: new Date().toISOString() });
      }
      res.writeHead(result.ok ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === "/api/messages" && req.method === "GET") {
      const account = url.searchParams.get("account") || "all";
      const folder = url.searchParams.get("folder") || "inbox";
      const query = url.searchParams.get("query") || "";
      const persona = url.searchParams.get("persona") || "";
      const page = url.searchParams.get("page") ? parseInt(url.searchParams.get("page"), 10) : undefined;
      const pageSize = url.searchParams.get("pageSize") ? parseInt(url.searchParams.get("pageSize"), 10) : 50;
      const paginate = url.searchParams.get("paginate") === "true" || page !== undefined;
      const stream = url.searchParams.get("stream") === "true";
      const ids = (url.searchParams.get("ids") || "").split(",").map(x=>x.trim()).filter(Boolean);
      const msgs = loadAllMessages(amqRoot, { account, folder, query, persona, page, pageSize, paginate, ids });
      if (stream && msgs && Array.isArray(msgs.items)) {
        res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
        res.write(JSON.stringify({ type: "meta", total: msgs.total, page: msgs.page, totalPages: msgs.totalPages }) + "\n");
        for (const item of msgs.items) res.write(JSON.stringify({ type: "item", item }) + "\n");
        res.end(JSON.stringify({ type: "done" }) + "\n");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(msgs));
      return;
    }

    if (pathname === "/api/threads" && req.method === "GET") {
      const account = url.searchParams.get("account") || "all";
      const folder = url.searchParams.get("folder") || "inbox";
      const query = url.searchParams.get("query") || "";
      const persona = url.searchParams.get("persona") || "";
      const page = url.searchParams.get("page") ? parseInt(url.searchParams.get("page"), 10) : undefined;
      const pageSize = url.searchParams.get("pageSize") ? parseInt(url.searchParams.get("pageSize"), 10) : 50;
      const paginate = url.searchParams.get("paginate") === "true" || page !== undefined;
      const stream = url.searchParams.get("stream") === "true";
      const ids = (url.searchParams.get("ids") || "").split(",").map(x=>x.trim()).filter(Boolean);
      const threads = loadThreads(amqRoot, { account, folder, query, persona, page, pageSize, paginate, ids });
      if (stream && threads && Array.isArray(threads.items)) {
        res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
        res.write(JSON.stringify({ type: "meta", total: threads.total, page: threads.page, totalPages: threads.totalPages }) + "\n");
        for (const item of threads.items) res.write(JSON.stringify({ type: "item", item }) + "\n");
        res.end(JSON.stringify({ type: "done" }) + "\n");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(threads));
      return;
    }

    if (pathname === "/api/send" && req.method === "POST") {
      const body = await parseJsonBody(req);
      const result = sendAmqMessage(amqRoot, body);
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === "/api/reply" && req.method === "POST") {
      const body = await parseJsonBody(req);
      const result = replyAmqMessage(amqRoot, body);
      res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === "/api/bridge/toggle" && req.method === "POST") {
      const pid = isDaemonRunning();
      let result;
      if (pid) {
        // Refuse to fire SIGTERM at a daemon something else owns. Reporting the truth
        // here matters more than making the button do something: a button that cannot
        // deliver what it claims is worse than a button that explains itself.
        const owner = isBridgeSupervised(pid);
        if (owner.supervised) {
          // A refused attempt is still an attempt. Recording it means that if something
          // is polling this endpoint, the log names the caller instead of the refusals
          // looking identical to "nobody called".
          recordStopAttempt({
            ...describeCaller({
              source: "http:toggle",
              remoteAddress: req.socket?.remoteAddress || null,
              origin: req.headers?.origin || null,
            }),
            outcome: "refused-supervised",
            target: pid,
          });
          result = {
            ok: false,
            supervised: true,
            pid,
            message:
              "The bridge daemon is supervised (systemd) and will be restarted automatically. " +
              "It cannot be stopped from here - use `systemctl --user stop herdr-amq-bridge.service`.",
          };
        } else {
          recordStopAttempt({
            ...describeCaller({
              source: "http:toggle",
              remoteAddress: req.socket?.remoteAddress || null,
              origin: req.headers?.origin || null,
            }),
            outcome: "requested",
            target: pid,
          });
          result = stopDaemon();
        }
      } else {
        // The START branch is attributed too. A spurious start is how a rival daemon
        // appeared during the earlier outage, and "it started one instead of stopping
        // one" is a caller worth naming just as much as a stop.
        recordStopAttempt({
          ...describeCaller({
            source: "http:toggle",
            remoteAddress: req.socket?.remoteAddress || null,
            origin: req.headers?.origin || null,
          }),
          outcome: "start-requested",
          target: null,
        });
        result = startDaemonBackground();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return;
    }

    // ─── Option A: Content-Addressed Blobstore Endpoint ───────────────────
    if ((pathname.startsWith("/api/blob/") || pathname.startsWith("/api/blobs/")) && (req.method === "GET" || req.method === "HEAD")) {
      const parts = pathname.split("/");
      const hashPart = parts[3] || parts[2] || "";
      const cleanHash = hashPart.split(".")[0];

      const blob = getBlob(cleanHash, amqRoot);
      if (!blob || !fs.existsSync(blob.filePath)) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Blob not found in store", sha256: cleanHash }));
        return;
      }

      res.writeHead(200, {
        "Content-Type": blob.mime,
        "Content-Length": blob.sizeBytes,
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const stream = fs.createReadStream(blob.filePath);
      stream.pipe(res);
      return;
    }

    if (pathname === "/api/blobs" && req.method === "POST") {
      let bodyBuffers = [];
      req.on("data", (chunk) => bodyBuffers.push(chunk));
      req.on("end", () => {
        try {
          const totalBuffer = Buffer.concat(bodyBuffers);
          if (!totalBuffer.length) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Empty upload content" }));
            return;
          }
          const filename = url.searchParams.get("name") || "artifact";
          const blobDesc = storeBlob(totalBuffer, amqRoot, filename);
          res.writeHead(201, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, blob: blobDesc }));
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: err.message }));
        }
      });
      return;
    }

    // ─── Option B: Git Commit & Object Pinning Endpoint ────────────────────
    if (pathname === "/api/git-file" && (req.method === "GET" || req.method === "HEAD")) {
      const commit = url.searchParams.get("commit");
      const gitPath = url.searchParams.get("path");
      if (!commit || !gitPath) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Missing required commit or path parameter" }));
        return;
      }

      const repoRoot = path.resolve(path.dirname(amqRoot));
      const gitRef = readGitRef(repoRoot, commit, gitPath);
      if (!gitRef) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Git object not found at commit", commit, path: gitPath }));
        return;
      }

      res.writeHead(200, {
        "Content-Type": gitRef.mime,
        "Content-Length": gitRef.sizeBytes,
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      res.end(gitRef.buffer);
      return;
    }

    if (pathname === "/api/file" && (req.method === "GET" || req.method === "HEAD")) {
      const targetPath = url.searchParams.get("path");
      if (!targetPath) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Missing path parameter");
        return;
      }

      const repoRoot = path.resolve(path.dirname(amqRoot));

      // Security check: reject forbidden path tokens
      const lowerReq = targetPath.toLowerCase();
      const forbiddenTokens = [
        ".ssh",
        ".env",
        ".git",
        "/etc",
        "/proc",
        "/sys",
        "/root",
        "id_rsa",
        "id_ed25519",
        "credentials",
        ".pem",
        ".key",
        ".bash_history",
      ];
      if (forbiddenTokens.some((token) => lowerReq.includes(token))) {
        res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Access denied: path contains forbidden patterns", requested: targetPath }));
        return;
      }

      // If absolute path was requested, verify it is strictly within allowed roots
      if (path.isAbsolute(targetPath) && !isPathSafe(targetPath, repoRoot, amqRoot)) {
        res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Access denied: absolute path outside allowed roots", requested: targetPath }));
        return;
      }

      const resolved = resolveAttachmentPath(targetPath, amqRoot);
      if (!resolved || !isPathSafe(resolved, repoRoot, amqRoot) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "File not found or access denied", requested: targetPath }));
        return;
      }

      const ext = path.extname(resolved).toLowerCase();
      const mimeTypes = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
        ".bmp": "image/bmp",
        ".log": "text/plain; charset=utf-8",
        ".txt": "text/plain; charset=utf-8",
        ".csv": "text/plain; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".gd": "text/plain; charset=utf-8",
        ".tscn": "text/plain; charset=utf-8",
        ".tres": "text/plain; charset=utf-8",
        ".md": "text/markdown; charset=utf-8",
        ".sh": "text/plain; charset=utf-8",
        ".diff": "text/plain; charset=utf-8",
        ".patch": "text/plain; charset=utf-8",
      };

      const contentType = mimeTypes[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": contentType });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(resolved).pipe(res);
      return;
    }

    if (pathname === "/api/events" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(": ok\n\n");

      sseClients.add(res);

      req.on("close", () => {
        sseClients.delete(res);
      });
      return;
    }

    // ─── Static Files ────────────────────────────────────────────────────────

    let rel = pathname === "/" ? "/index.html" : pathname;
    // prevent traversal; only serve files under WEB_ROOT
    const safe = path.normalize(rel).replace(/^([\/])+/, "");
    let filePath = path.join(WEB_ROOT, safe);
    const root = path.resolve(WEB_ROOT);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(root + path.sep) && resolved !== root) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      filePath = path.join(resolved, "index.html");
    } else {
      filePath = resolved;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const mime =
        ext === ".html" ? "text/html; charset=utf-8" :
        ext === ".css" ? "text/css; charset=utf-8" :
        ext === ".js" || ext === ".mjs" ? "application/javascript; charset=utf-8" :
        ext === ".json" ? "application/json; charset=utf-8" :
        ext === ".svg" ? "image/svg+xml" :
        ext === ".png" ? "image/png" :
        ext === ".ico" ? "image/x-icon" :
        "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store, max-age=0" });
      fs.createReadStream(filePath).pipe(res);
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    }
  };

  const server = http.createServer(requestHandler);
  let server6 = null;

  server.listen(port, host, () => {
    const boundPort = server.address()?.port || port;
    console.log(`\x1b[32m● AGmail Webmail Server running at:\x1b[0m \x1b[1mhttp://${host}:${boundPort}\x1b[0m (local only)`);
    console.log(`  Queue Root: \x1b[36m${amqRoot}\x1b[0m`);
    if (host !== "127.0.0.1" && host !== "localhost") {
      console.warn(`\x1b[33m⚠️  SECURITY WARNING: Server is listening on '${host}'. AGmail contains sensitive agent data and should strictly be local-only!\x1b[0m`);
    }

    // If host is loopback, also listen on ::1 so browser 'localhost' connects seamlessly in IPv6-first browsers (Firefox/Chrome)
    if (host === "127.0.0.1" || host === "localhost") {
      try {
        server6 = http.createServer(requestHandler);
        server6.listen(boundPort, "::1", () => {});
        server6.on("error", () => {
          // Graceful fallback if system does not support IPv6 loopback
          server6 = null;
        });
      } catch {}
    }

    // Workspaces are the default: automatically isolate agents in worktrees in background
    setImmediate(() => {
      try {
        const repoRoot = getRepoRootFromAmq(amqRoot);
        const handles = getAgentHandles(amqRoot);
        ensureAllWorktrees(repoRoot, handles);
      } catch {}
    });
  });

  const originalCloseAll = server.closeAllConnections?.bind(server);
  server.closeAllConnections = function () {
    if (originalCloseAll) originalCloseAll();
    if (server6 && typeof server6.closeAllConnections === "function") {
      try { server6.closeAllConnections(); } catch {}
    }
  };

  server.on("close", () => {
    isClosing = true;
    if (server6) {
      try {
        if (typeof server6.closeAllConnections === "function") {
          server6.closeAllConnections();
        }
        server6.close();
      } catch {}
      server6 = null;
    }
    if (herdrReconnectTimeout) clearTimeout(herdrReconnectTimeout);
    if (herdrRefreshDebounce) clearTimeout(herdrRefreshDebounce);
    if (herdrStatusFlushTimer) clearTimeout(herdrStatusFlushTimer);
    if (herdrSafetyTimer) clearInterval(herdrSafetyTimer);
    pendingHerdrStatusEvents.clear();
    if (watchDebounce) clearTimeout(watchDebounce);
    if (herdrSubscription) {
      try { herdrSubscription.close(); } catch {}
    }
    if (watcher) {
      try { watcher.close(); } catch {}
    }
    if (statusWatcher) {
      try { statusWatcher.close(); } catch {}
    }
    for (const client of sseClients) {
      try { client.end(); } catch {}
    }
    sseClients.clear();
  });

  return server;
}

function parseJsonBody(req) {
  return new Promise((resolve) => {
    let acc = "";
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return;
      acc += chunk;
      if (Buffer.byteLength(acc) > 1024 * 1024) {
        acc = "";
        tooLarge = true;
      }
    });
    req.on("end", () => {
      if (tooLarge) {
        resolve({ __error: "request body too large" });
        return;
      }
      try {
        resolve(JSON.parse(acc));
      } catch {
        resolve({});
      }
    });
  });
}
