import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Guard: the production image copies files by name, so a new root module that server.js imports
// but the Dockerfile does not COPY crashes the container at start (the 30 Dec outage: analytics.js).
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const docker = readFileSync(path.join(root, "Dockerfile"), "utf8");

// Every source path named on a COPY line (flags and the last token, the destination, dropped).
const copied = new Set();
for (const line of docker.split(/\r?\n/)) {
  const m = line.match(/^\s*COPY\s+(.*)$/i);
  if (!m) continue;
  const parts = m[1].split(/\s+/).filter((t) => t && !t.startsWith("--"));
  for (const src of parts.slice(0, -1)) copied.add(src.replace(/^\.\//, "").replace(/\/+$/, ""));
}

// Root .js files reachable from server.js through relative imports of other root files.
function rootImports() {
  const seen = new Set(), todo = ["server.js"];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = readFileSync(path.join(root, f), "utf8");
    for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)["']\.\/([\w.-]+\.js)["']/g)) todo.push(m[1]);
  }
  return [...seen];
}

test("every root .js file that server.js imports is COPYed in the Dockerfile", () => {
  const files = rootImports();
  assert.ok(files.includes("server.js") && files.length > 1, "import scan found the root modules");
  for (const f of files) {
    assert.ok(existsSync(path.join(root, f)), `${f} is imported but missing from the repo`);
    assert.ok(copied.has(f), `Dockerfile has no COPY line for ${f}, which server.js needs at start`);
  }
});

test("the Dockerfile copies the api, scripts and public directories and package files", () => {
  for (const d of ["api", "scripts", "public"]) {
    assert.ok(existsSync(path.join(root, d)), `${d}/ exists in the repo`);
    assert.ok(copied.has(d), `Dockerfile has no COPY for ${d}/`);
  }
  assert.ok(copied.has("package.json") && copied.has("package-lock.json"), "package files are copied");
});

test("every .js file the Dockerfile copies exists in the repo root", () => {
  const roots = readdirSync(root).filter((f) => f.endsWith(".js"));
  for (const c of copied) if (c.endsWith(".js")) assert.ok(roots.includes(c), `Dockerfile copies ${c}, which is not in the repo root`);
});
