import { test } from "node:test";
import assert from "node:assert/strict";

import {
  runOpencodeApi,
  listOpencodeSessions,
  createOpencodeSession,
  promptOpencodeSession,
  ensureOpencodeSessionForHandle,
  promptAgentViaOpencodeSession,
} from "../src/opencode.mjs";
import { promptAgent } from "../src/bridge.mjs";

test("runOpencodeApi builds opencode api args and parses JSON", () => {
  const calls = [];
  const exec = (bin, args) => {
    calls.push({ bin, args });
    return JSON.stringify({ ok: true, args });
  };
  const result = runOpencodeApi(["get", "/api/session"], { exec });
  assert.deepEqual(calls[0].args.slice(0, 3), ["api", "get", "/api/session"]);
  assert.equal(result.ok, true);
});

test("listOpencodeSessions passes directory/search/limit params", () => {
  const calls = [];
  const exec = (bin, args) => {
    calls.push(args);
    return JSON.stringify({ data: [] });
  };
  listOpencodeSessions({ directory: "/repo", search: "amq:qa", limit: 10 }, { exec });
  assert.ok(calls[0].includes("--param"));
  assert.ok(calls[0].includes("directory=/repo"));
  assert.ok(calls[0].includes("search=amq:qa"));
  assert.ok(calls[0].includes("limit=10"));
});

test("createOpencodeSession posts session body", () => {
  const calls = [];
  const exec = (bin, args) => {
    calls.push(args);
    return JSON.stringify({ data: { id: "ses_1", title: "amq:qa" } });
  };
  const res = createOpencodeSession({ title: "amq:qa", agent: "qa", directory: "/repo" }, { exec });
  assert.equal(res.data.id, "ses_1");
  const body = JSON.parse(calls[0][calls[0].indexOf("--data") + 1]);
  assert.equal(body.title, "amq:qa");
  assert.equal(body.agent, "qa");
  assert.deepEqual(body.location, { directory: "/repo" });
});

test("promptOpencodeSession posts prompt text", () => {
  const calls = [];
  const exec = (bin, args) => {
    calls.push(args);
    return JSON.stringify({ data: { id: "msg_1" } });
  };
  promptOpencodeSession("ses_1", "hello", {}, { exec });
  assert.ok(calls[0].includes("/api/session/ses_1/prompt"));
  const body = JSON.parse(calls[0][calls[0].indexOf("--data") + 1]);
  assert.equal(body.text, "hello");
});

test("ensureOpencodeSessionForHandle reuses exact title match", () => {
  const calls = [];
  const exec = (bin, args) => {
    calls.push(args);
    if (args.includes("/api/session") && args.includes("get")) {
      return JSON.stringify({ data: [{ id: "ses_old", title: "amq:qa" }, { id: "ses_other", title: "amq:qa2" }] });
    }
    throw new Error("should not create");
  };
  const res = ensureOpencodeSessionForHandle("qa", { directory: "/repo" }, { exec });
  assert.equal(res.created, false);
  assert.equal(res.session.id, "ses_old");
  assert.equal(calls.length, 1);
});

test("ensureOpencodeSessionForHandle creates when missing", () => {
  const calls = [];
  const exec = (bin, args) => {
    calls.push(args);
    if (args.includes("get") && args.includes("/api/session")) {
      return JSON.stringify({ data: [] });
    }
    if (args.includes("post") && args.includes("/api/session")) {
      return JSON.stringify({ data: { id: "ses_new", title: "amq:qa" } });
    }
    throw new Error(`unexpected ${args.join(" ")}`);
  };
  const res = ensureOpencodeSessionForHandle("qa", { directory: "/repo", agent: "qa" }, { exec });
  assert.equal(res.created, true);
  assert.equal(res.session.id, "ses_new");
  const post = calls.find((a) => a.includes("post"));
  const body = JSON.parse(post[post.indexOf("--data") + 1]);
  assert.equal(body.agent, "qa");
});

test("promptAgentViaOpencodeSession is dry-run when requested", () => {
  const calls = [];
  const exec = (bin, args) => { calls.push(args); return "{}"; };
  const ok = promptAgentViaOpencodeSession("qa", "hello", true, { exec, directory: "/repo" });
  assert.equal(ok, true);
  assert.equal(calls.length, 0);
});

test("promptAgentViaOpencodeSession ensures session then prompts", () => {
  const prev = process.env.NODE_ENV;
  const prevDisable = process.env.HERDR_DISABLE_PROMPT;
  process.env.NODE_ENV = 'production';
  delete process.env.HERDR_DISABLE_PROMPT;
  try {
    const calls = [];
    const exec = (bin, args) => {
      calls.push(args);
      if (args.includes('get') && args.includes('/api/session')) return JSON.stringify({ data: [{ id: 'ses_qa', title: 'amq:qa' }] });
      if (args.includes('post') && args.some(a => String(a).includes('/prompt'))) return JSON.stringify({ data: { id: 'msg_1' } });
      throw new Error('unexpected ' + args.join(' '));
    };
    const ok = promptAgentViaOpencodeSession("qa", "hello", false, { exec, directory: "/repo" });
    assert.equal(ok, true);
    const promptCall = calls.find(a => a.some(x => String(x).includes('/api/session/ses_qa/prompt')));
    assert.ok(promptCall);
    const body = JSON.parse(promptCall[promptCall.indexOf('--data') + 1]);
    assert.equal(body.text, 'hello');
  } finally {
    if (prev === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prev;
    if (prevDisable === undefined) delete process.env.HERDR_DISABLE_PROMPT; else process.env.HERDR_DISABLE_PROMPT = prevDisable;
  }
});


test("promptAgent routes to opencode-session backend via env (dry-run)", () => {
  const prev = process.env.AMQ_DOORBELL_BACKEND;
  process.env.AMQ_DOORBELL_BACKEND = "opencode-session";
  try {
    const ok = promptAgent("qa", "hello", true);
    assert.equal(ok, true);
  } finally {
    if (prev === undefined) delete process.env.AMQ_DOORBELL_BACKEND; else process.env.AMQ_DOORBELL_BACKEND = prev;
  }
});

test("promptAgent default herdr backend is dry-run safe in tests", () => {
  const prev = process.env.AMQ_DOORBELL_BACKEND;
  const prevD = process.env.AMQ_DELIVERY;
  delete process.env.AMQ_DOORBELL_BACKEND;
  delete process.env.AMQ_DELIVERY;
  try {
    const ok = promptAgent("qa", "hello", true);
    assert.equal(ok, true);
  } finally {
    if (prev === undefined) delete process.env.AMQ_DOORBELL_BACKEND; else process.env.AMQ_DOORBELL_BACKEND = prev;
    if (prevD === undefined) delete process.env.AMQ_DELIVERY; else process.env.AMQ_DELIVERY = prevD;
  }
});
