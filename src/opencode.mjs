import { execFileSync } from "node:child_process";

export function getOpencodeBin() {
  return process.env.OPENCODE_BIN_PATH || "opencode";
}

export function runOpencodeApi(args, { exec = execFileSync, cwd, timeout = 15000 } = {}) {
  const bin = getOpencodeBin();
  const stdout = exec(bin, ["api", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout,
  });
  const text = String(stdout || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function listOpencodeSessions({ directory, limit, search, parentID } = {}, options = {}) {
  const args = ["get", "/api/session"];
  if (directory) args.push("--param", `directory=${directory}`);
  if (limit != null) args.push("--param", `limit=${String(limit)}`);
  if (search) args.push("--param", `search=${search}`);
  if (parentID) args.push("--param", `parentID=${parentID}`);
  return runOpencodeApi(args, options);
}

export function getOpencodeSession(sessionID, options = {}) {
  return runOpencodeApi(["get", `/api/session/${encodeURIComponent(sessionID)}`], options);
}

export function createOpencodeSession({ id, title, agent, model, directory, parentID, metadata, permissions } = {}, options = {}) {
  const body = {};
  if (id) body.id = id;
  if (title) body.title = title;
  if (agent) body.agent = agent;
  if (model) body.model = model;
  if (parentID) body.parentID = parentID;
  if (directory) body.location = { directory };
  if (metadata && typeof metadata === "object") body.metadata = metadata;
  if (permissions) body.permissions = permissions;
  return runOpencodeApi(["post", "/api/session", "--data", JSON.stringify(body)], options);
}

/**
 * Send a prompt to an existing OpenCode v2 session (one shared service).
 * Returns once queued (the agent runs asynchronously in the service).
 */
export function promptOpencodeSession(sessionID, text, { delivery, resume, metadata } = {}, options = {}) {
  const body = { text: String(text ?? "") };
  if (delivery) body.delivery = delivery;
  if (resume === false) body.resume = false;
  if (metadata && typeof metadata === "object") body.metadata = metadata;
  return runOpencodeApi([
    "post",
    `/api/session/${encodeURIComponent(sessionID)}/prompt`,
    "--data",
    JSON.stringify(body),
  ], options);
}

export function getActiveOpencodeSessions(options = {}) {
  return runOpencodeApi(["get", "/api/session/active"], options);
}

/**
 * Find an existing session for a handle (by title convention) or create one.
 * This is the "one service, many sessions" primitive: N agents = N sessions,
 * not N opencode processes.
 */
export function ensureOpencodeSessionForHandle(handle, {
  directory,
  agent,
  titlePrefix = "amq:",
  metadata,
  permissions,
} = {}, options = {}) {
  const title = `${titlePrefix}${handle}`;
  const listed = listOpencodeSessions({ directory, search: title, limit: 100 }, options);
  const items = Array.isArray(listed?.data) ? listed.data : Array.isArray(listed) ? listed : [];
  const found = items.find((s) => s?.title === title);
  if (found?.id) return { created: false, session: found };
  const created = createOpencodeSession({ title, agent, directory, metadata, permissions }, options);
  const session = created?.data || created;
  return { created: true, session };
}


/**
 * Bridge-compatible prompt function: deliver an AMQ doorbell into an OpenCode v2
 * session (one shared service, many sessions) instead of prompting a herdr pane.
 *
 * Returns true on success. Matches promptAgent(handle, text, dryRun) signature.
 */
export function promptAgentViaOpencodeSession(handle, text, dryRun = false, {
  directory,
  agent,
  sessionID,
  metadata,
  permissions,
  exec,
  cwd,
  timeout,
} = {}) {
  const bounded = String(text ?? "");
  const options = { exec, cwd, timeout };
  if (dryRun || process.env.HERDR_DISABLE_PROMPT === "1" || process.env.NODE_ENV === "test") {
    console.log(`[bridge] DRY: would prompt opencode session for ${handle}: ${bounded.slice(0, 60)}...`);
    return true;
  }
  try {
    let targetSessionID = sessionID;
    if (!targetSessionID) {
      const ensured = ensureOpencodeSessionForHandle(handle, { directory, agent, metadata, permissions }, options);
      targetSessionID = ensured?.session?.id;
    }
    if (!targetSessionID) throw new Error(`no opencode session for handle ${handle}`);
    promptOpencodeSession(targetSessionID, bounded, {}, options);
    return true;
  } catch (err) {
    console.warn(`[bridge] Warning: opencode prompt ${handle} failed: ${err.message}`);
    return false;
  }
}


/**
 * Status resolver for bridge: "running" if the handle's session is active,
 * "idle" if it exists but not active (or not created yet - doorbell will create),
 * "missing" if the opencode service can't be queried.
 */
export function getOpencodeSessionStatusForHandle(handle, { directory, titlePrefix = "amq:" } = {}, options = {}) {
  try {
    const title = `${titlePrefix}${handle}`;
    const listed = listOpencodeSessions({ directory, search: title, limit: 100 }, options);
    const items = Array.isArray(listed?.data) ? listed.data : Array.isArray(listed) ? listed : [];
    const found = items.find((s) => s?.title === title);
    if (!found?.id) return "idle"; // will be created on prompt
    const active = getActiveOpencodeSessions(options);
    const activeData = active?.data || active || {};
    const entry = activeData[found.id];
    if (entry && entry.type === "running") return "running";
    return "idle";
  } catch {
    return "missing";
  }
}


/**
 * Map<handle, activity> compatible with server/herdr status cache shape.
 * Lets AGmail show agent presence when using opencode-session backend.
 */
export function getOpencodeSessionStatusMap({ handles = [], directory, titlePrefix = "amq:" } = {}, options = {}) {
  const map = new Map();
  let activeData = {};
  let items = [];
  try {
    const active = getActiveOpencodeSessions(options);
    activeData = active?.data || active || {};
  } catch {}
  try {
    const listed = listOpencodeSessions({ directory, limit: 200 }, options);
    items = Array.isArray(listed?.data) ? listed.data : Array.isArray(listed) ? listed : [];
  } catch {
    return map;
  }
  const byTitle = new Map(items.filter(s => s && s.title).map(s => [s.title, s]));
  for (const handle of handles) {
    const found = byTitle.get(titlePrefix + handle);
    const running = found && found.id && activeData[found.id] && activeData[found.id].type === "running";
    map.set(handle, {
      herdrHandle: handle,
      herdrStatus: found ? (running ? "working" : "idle") : "idle",
      herdrPaneId: "",
      herdrWorkspaceId: "",
      terminalTitle: found ? ("opencode-session:" + found.id) : "",
      metadataTitle: "",
      runtimeModel: null,
      opencodeSessionId: found ? (found.id || null) : null,
      observedAt: new Date().toISOString(),
    });
  }
  return map;
}


export function listOpencodeSessionMessages(sessionID, { limit } = {}, options = {}) {
  const args = ["get", `/api/session/${encodeURIComponent(sessionID)}/message`];
  if (limit != null) args.push("--param", `limit=${String(limit)}`);
  return runOpencodeApi(args, options);
}

function asText(v) {
  if (typeof v === "string") return v;
  if (v == null) return "";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}

/**
 * Format session messages into a readable terminal-like transcript.
 * Defensive: handles unknown shapes.
 */
export function formatOpencodeMessages(messages, { maxChars = 6000 } = {}) {
  const items = Array.isArray(messages?.data) ? messages.data : Array.isArray(messages) ? messages : [];
  const lines = [];
  for (const msg of items) {
    const role = msg?.info?.role || msg?.role || msg?.type || "unknown";
    const parts = Array.isArray(msg?.parts) ? msg.parts : Array.isArray(msg?.content) ? msg.content : [];
    if (parts.length === 0 && (msg?.text || msg?.info?.text)) {
      lines.push(`[${role}] ${asText(msg.text || msg.info?.text)}`);
      continue;
    }
    for (const part of parts) {
      const type = part?.type || "text";
      if (type === "text") {
        const text = asText(part.text || part.content || "").trim();
        if (text) lines.push(`[${role}] ${text}`);
      } else if (type === "tool" || type === "tool-invocation" || type === "tool_call" || type === "tool_use") {
        const name = part.tool || part.name || part.toolName || "tool";
        const state = part.state?.status || part.status || "";
        const input = part.state?.input ?? part.input ?? part.args;
        let line = `[tool] ${name}${state ? " ("+state+")" : ""}`;
        if (input && typeof input === "object") {
          const summary = Object.entries(input).slice(0, 3).map(([k,v]) => `${k}=${asText(v).slice(0, 80)}`).join(" ");
          if (summary) line += " " + summary;
        } else if (typeof input === "string" && input) {
          line += " " + input.slice(0, 120);
        }
        lines.push(line);
        const out = part.state?.output ?? part.output ?? part.result;
        if (out) {
          const t = asText(out).replace(/\s+/g, " ").trim().slice(0, 240);
          if (t) lines.push(`  -> ${t}`);
        }
      } else if (type === "reasoning") {
        const t = asText(part.text || "").trim().slice(0, 200);
        if (t) lines.push(`[thinking] ${t}`);
      } else if (type === "step-start" || type === "step-finish") {
        // skip noise
      } else {
        const t = asText(part.text || part.content || "").trim().slice(0, 200);
        if (t) lines.push(`[${role}/${type}] ${t}`);
      }
    }
  }
  let out = lines.join("\n");
  if (out.length > maxChars) out = out.slice(out.length - maxChars);
  return out || "(no messages yet)";
}
