import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { freePort } from "./helpers.mjs";

// Operational behaviour: request logging and request ids. Runs its own server so it can read stdout.
// The first argument is ignored (a free port is chosen); "{PORT}" in an env value becomes that port.
async function boot(_ignored, env) {
  const port = await freePort();
  env = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v).replaceAll("{PORT}", port)]));
  const dir = mkdtempSync(path.join(tmpdir(), "orderqr-ops-"));
  const proc = spawn("node", ["server.js"], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  proc.stdout.on("data", (d) => { out += d; });
  proc.stderr.on("data", (d) => { out += d; });
  const base = `http://localhost:${port}`;
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(`${base}/health`)).ok; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  if (!up) { proc.kill(); throw new Error("server did not start"); }
  return { base, proc, logs: () => out, stop: () => proc.kill() };
}
const lines = (s) => s.split("\n").filter((l) => l.startsWith("{")).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const settle = () => new Promise((r) => setTimeout(r, 300));

test("every response carries a request id", async () => {
  const s = await boot(3251, {});
  try {
    const a = await fetch(`${s.base}/health`), b = await fetch(`${s.base}/health`);
    assert.match(a.headers.get("x-request-id"), /^[0-9a-f]{12}$/);
    assert.notEqual(a.headers.get("x-request-id"), b.headers.get("x-request-id"));
  } finally { s.stop(); }
});

test("request logging is one JSON line per request, without query strings or health checks", async () => {
  const s = await boot(3252, { LOG_REQUESTS: "1" });
  try {
    await fetch(`${s.base}/health`);
    const res = await fetch(`${s.base}/api/r/nowhere/menu?k=SECRET-TABLE-KEY&t=SECRET-TOKEN`);
    await settle();
    const all = s.logs();
    assert.ok(!all.includes("SECRET-TABLE-KEY") && !all.includes("SECRET-TOKEN"), "query string must never be logged");
    const reqs = lines(all).filter((l) => l.msg === "request");
    assert.equal(reqs.length, 1, "health checks are not logged");
    assert.equal(reqs[0].method, "GET");
    assert.equal(reqs[0].path, "/api/r/nowhere/menu");
    assert.equal(reqs[0].status, res.status);
    assert.equal(reqs[0].slug, "nowhere");
    assert.equal(reqs[0].id, res.headers.get("x-request-id"));
    assert.equal(typeof reqs[0].ms, "number");
  } finally { s.stop(); }
});

test("request logging is off by default outside production and can be forced off in production", async () => {
  const quiet = await boot(3253, {});
  try {
    await fetch(`${quiet.base}/api/r/nowhere/menu`); await settle();
    assert.equal(lines(quiet.logs()).filter((l) => l.msg === "request").length, 0);
  } finally { quiet.stop(); }
  const prodOff = await boot(3254, { NODE_ENV: "production", SESSION_SECRET: "x".repeat(40), PUBLIC_BASE_URL: "http://localhost:{PORT}", LOG_REQUESTS: "0" });
  try {
    await fetch(`${prodOff.base}/api/r/nowhere/menu`); await settle();
    assert.equal(lines(prodOff.logs()).filter((l) => l.msg === "request").length, 0);
  } finally { prodOff.stop(); }
});

test("production logs requests by default", async () => {
  const s = await boot(3255, { NODE_ENV: "production", SESSION_SECRET: "x".repeat(40), PUBLIC_BASE_URL: "http://localhost:{PORT}" });
  try {
    await fetch(`${s.base}/api/r/nowhere/menu`); await settle();
    assert.equal(lines(s.logs()).filter((l) => l.msg === "request").length, 1);
  } finally { s.stop(); }
});
