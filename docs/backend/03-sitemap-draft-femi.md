> **Status: superseded draft — kept for the record.** This is Femi's 12 Dec patch draft, written
> before the route shipped. It was never applied as written; the shipped route and what the live host
> actually is are documented in `docs/backend/03-sitemap.md`. Content below is unchanged.

# 03 — `/sitemap.xml` returns 404: the route does not exist

**Card:** Add the missing dynamic `/sitemap.xml` route
**Author:** Femi (backend) · **Date:** 2026-12-12 · **Status:** patch written, **not applied, not committed, not run.** Nothing was deployed and the live site was not touched.

---

## 0. What I could and could not do

| Thing | Result |
|---|---|
| Read repo files (`server.js`, `tests/`, `api/`, `vercel.json`, `public/robots.txt`) | **done** — the file tools see the full tree |
| Read `server.js` past ~line 400 (the routing block near line 1445) | **not done** — the file is 114 KB and `read_file` truncates; see §2.3 |
| `git status`, branch, `git add`, commit | **not done** — every `shell` call was approval-gated (queued on the project's *Needs you* list) |
| `node server.js`, `npm test`, `curl localhost:3000/sitemap.xml` | **not done** — no node, no shell |
| `curl https://chopdesk.propertypadi.com/sitemap.xml` | **not done** — live fetch approval-gated |

So: this is a patch for the owner to apply, plus a test the owner can run. **The live 404 is not confirmed fixed, and cannot be from here.**

---

## 1. Root cause — there is nothing to repair

`GET /sitemap.xml` 404s because **no route for it exists anywhere in the app**, and there is no `public/sitemap.xml` to be served statically. It is a missing feature, not a broken one.

Evidence, from files I read directly:

| Evidence | What it shows |
|---|---|
| `server.js` — no `sitemap` string in the readable portion; every route is registered by hand in one request handler | nothing serves the path |
| `vercel.json` rewrites: `/signup`, `/login`, `/pricing`, `/privacy`, `/terms`, `/superadmin`, `/r/:slug…`, `/qr` — **no `/sitemap.xml`** | on the Vercel path, the path falls through to the 404 |
| `api/[...path].js` = `import handler from "../server.js"; export default handler;` — Vercel sends **only `/api/*`** to the app | on the Vercel path the Node handler never sees `/sitemap.xml` |
| `public/` holds `pricing.html` and `robots.txt`; no `sitemap.xml` file | nothing static to serve either |
| `public/robots.txt` allows `/$`, `/signup`, `/login`, `/privacy`, `/terms`; disallows `/r/`, `/api/`, `/superadmin`, `/qr` — and has **no `Sitemap:` line** | the crawler has no pointer to a sitemap at all |

### 1.1 Why a static file is not the fix (and why `/pricing` 404'd)

`/pricing` 404'd live because the rewrite pointed at `pricing.html`, which did not exist yet (Ngozi's finding — correct). `/sitemap.xml` is not the same class of bug: even with a file in place it must list **tenants that change**, so it has to be generated per request. Hence a route, not a file.

### 1.2 The hardcoded allow-list near `server.js:1445` — my answer to card item 6

I **could not read that block** (§0, §2.3), so I will not guess at its shape. The patch in §2 is deliberately written so that **it does not depend on it**: the route is registered as the first statement of the request handler, i.e. *before* any page/static gate. Whether the allow-list then also needs a `/sitemap.xml` entry becomes moot — the request never reaches it.

If the owner prefers to add the route *inside* that block instead (next to whatever maps `/privacy` → `privacy.html`), then the same `sendSitemap(res)` call is all that block needs. Both are one line; §2.2 says which line it is.

---

## 2. The fix — three edits in `server.js`

### 2.1 Module-level: the generator (paste after `newRestaurant()`, ~line 60)

```js
/* --- Sitemap: built per request, so it always matches what is deployed --------------- */
// Absolute URLs on the canonical host, from config only — never req.headers.host, or a
// request through a preview domain would put that domain in the sitemap.
const SITEMAP_BASE = (() => {
  try { return new URL(process.env.PUBLIC_BASE_URL || "https://chopdesk.propertypadi.com").origin; }
  catch { return "https://chopdesk.propertypadi.com"; }
})();
// The public, indexable pages. Keep in step with public/robots.txt: a path robots.txt
// disallows must never appear here. `file` is what makes /pricing appear only once the
// page is actually deployed (it is not, in every environment).
const SITEMAP_PAGES = [
  { path: "/",        file: "index.html",   priority: "1.0" },
  { path: "/signup",  file: "signup.html",  priority: "0.8" },
  { path: "/pricing", file: "pricing.html", priority: "0.8" },
  { path: "/login",   file: "login.html",   priority: "0.5" },
  { path: "/terms",   file: "terms.html",   priority: "0.3" },
  { path: "/privacy", file: "privacy.html", priority: "0.3" },
];
// Restaurant pages (/r/<slug>) are deliberately absent: they are served noindex (a table key
// gates them, see README "noindex"), and a sitemap must not advertise a noindex URL.
// Flip to true ONLY if that header is removed — see §4.
const SITEMAP_INCLUDE_TENANTS = false;

async function sitemapLastmod(file) {
  try { return new Date((await stat(path.join(PUBLIC_DIR, file))).mtimeMs).toISOString().slice(0, 10); }
  catch { return ""; }
}
async function sitemapXml() {
  const urls = [];
  for (const p of SITEMAP_PAGES) {
    if (p.path !== "/" && !existsSync(path.join(PUBLIC_DIR, p.file))) continue; // page not deployed here
    const lastmod = await sitemapLastmod(p.file);
    urls.push(`  <url><loc>${SITEMAP_BASE}${p.path}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}` +
      `<priority>${p.priority}</priority></url>`);
  }
  if (SITEMAP_INCLUDE_TENANTS) {
    for (const rest of Object.values(store?.restaurants || {})) {
      if (!SLUG_RE.test(rest.slug || "")) continue;                 // a slug that is not URL-safe is not published
      urls.push(`  <url><loc>${SITEMAP_BASE}/r/${rest.slug}</loc></url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
async function sendSitemap(res) {
  let xml;
  try { xml = await sitemapXml(); }
  catch (e) { // a crawler never gets a 500: fall back to the one page that always exists
    console.error("sitemap build failed:", e.message);
    xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${SITEMAP_BASE}/</loc></url>\n</urlset>\n`;
  }
  const buf = Buffer.from(xml, "utf8");
  res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8", "Content-Length": String(buf.length),
    "Cache-Control": "public, max-age=600, s-maxage=3600" });     // 10 min: a new tenant shows up within ten minutes
  res.end(buf);
}
```

Everything it uses is already in scope in `server.js`: `PUBLIC_DIR`, `stat`, `existsSync`, `path`, `store`, `SLUG_RE` (verified by reading the top of the file). No new dependency, no schema change, no data change.

`store` may be `undefined` on the very first request of a serverless invocation; `store?.restaurants || {}` means the sitemap then contains just the static pages — never a crash. That is also the empty-database case (card item 5).

### 2.2 The route — first statement of the request handler

Find the callback passed to `http.createServer(` (it is the default export used by `api/[...path].js`). Insert as its **first statement**:

```js
  if (req.method === "GET" && req.url.split("?")[0] === "/sitemap.xml") return sendSitemap(res);
```

Written against `req.url` directly on purpose: it needs no knowledge of how that handler names its parsed path or URL object, so it cannot collide with a variable name. Placed first, it also runs before any static/page gate — see §1.2.

(GET only. `HEAD /sitemap.xml` keeps 404ing; no crawler needs it and answering it from the same code would send a body a HEAD must not have.)

### 2.3 Why I am not handing you a `git diff`

`server.js` is 114 KB and `read_file` truncates it around 40 KB, well before the handler. A unified diff needs the real context lines and line numbers around the insertion point; inventing them would give you a patch that silently fails to apply — worse than three lines you paste by hand. No shell means no `sed -n '1400,1500p'`, which is exactly what is queued on *Needs you*.

---

## 3. If the live host is Vercel, `server.js` alone is not enough

`api/[...path].js` proves that on Vercel **only `/api/*` reaches the app**; everything else is `public/` served statically. If `chopdesk.propertypadi.com` is a Vercel deployment, `/sitemap.xml` will keep 404ing after §2 and needs one more piece:

```json
// vercel.json, inside "rewrites" — note: this file is shared, so it is the owner's or the SEO card's edit, not mine
{ "source": "/sitemap.xml", "destination": "/api/sitemap" }
```

```js
// api/sitemap.js (new, 3 lines) — requires `export { sendSitemap };` at the end of server.js
import { sendSitemap } from "../server.js";
export default async function handler(req, res) { return sendSitemap(res); }
```

**Which host is it?** I could not check (live fetch gated). Three-second answer the owner can get:

```sh
curl -sI https://chopdesk.propertypadi.com/ | grep -iE '^(server|x-vercel-id|via):'
# `server: Vercel` / an `x-vercel-id` header  -> Vercel: apply §3 as well
# anything else (no such header)            -> a long-lived Node server (Dokploy/`node server.js`): §2 is complete
```

`server.js` itself only fails fast on `PUBLIC_BASE_URL`/`SESSION_SECRET` when `!process.env.VERCEL`, and its comments mention Traefik/nginx and `DATABASE_URL` on Dokploy — it is built for both, which is why this has to be answered rather than assumed.

---

## 4. Tenant URLs: excluded on purpose — owner decision

The card asks for DB-built URLs because "tenants change". I built the generator DB-aware (§2.1, one switch), but **shipped it with tenants off**, because the two requirements collide:

- README: *"Restaurant pages, staff screens and the API are marked noindex"*; `tests/hardening.test.mjs` asserts `X-Robots-Tag: noindex, nofollow` on `/r/<slug>/…`.
- A sitemap that lists a `noindex` URL is a contradiction: Search Console reports it as "Excluded by noindex tag" and it teaches the crawler nothing.

So the sitemap lists the six static public pages (five of them only when the file exists) and nothing else. The route is still generated per request, so the day tenant pages become indexable it is a one-word change (`SITEMAP_INCLUDE_TENANTS = true`) plus a test update — no new route, no new file.

**Decision for the owner:** do restaurant diner pages become indexable (nice for discovery: "jollof rice Lekki") or stay key-gated and noindex (they must, while a table key is required to see the menu — an indexed page that 404s without a key is cloaking)? I recommend staying noindex. This is a product/marketing call, not mine.

---

## 5. `robots.txt` needs one line — and it is not mine to add

`public/robots.txt` has no `Sitemap:` directive, so even a perfect sitemap is only found if someone links it. One line at the end:

```
Sitemap: https://chopdesk.propertypadi.com/sitemap.xml
```

I did **not** edit `public/robots.txt`: it is the SEO card's file and I cannot run `git status` to see whether that card has uncommitted work in the tree — the card's own rule ("two cards must never be uncommitted in the same tree") applies to me here. Handoff, not a patch from me.

---

## 6. Verification

### 6a. Before applying — reproduce (owner, on a local checkout)

```sh
cd /work/projects/p4abe178c1d && node server.js &          # or npm start
curl -s -o /dev/null -w '%{http_code}\n' localhost:3000/sitemap.xml    # expect 404: the bug
```

### 6b. After applying — the same command, plus the contract

```sh
B=http://localhost:3000
curl -sD- -o /tmp/s.xml $B/sitemap.xml | sed -n '1p;/[Cc]ontent-[Tt]ype/p;/[Cc]ache-[Cc]ontrol/p'
# expect: HTTP/1.1 200, content-type: application/xml; charset=utf-8, cache-control: public, max-age=600…
head -3 /tmp/s.xml; grep -c '<loc>' /tmp/s.xml
# expect: the <?xml…?> line, the <urlset xmlns=…> line, and 5 <loc> with pricing.html present / 4 without
grep -o '<loc>[^<]*</loc>' /tmp/s.xml | sed 's/<[^>]*>//g' | while read u; do
  case "$u" in https://chopdesk.propertypadi.com/*) ;; *) echo "BAD BASE: $u";; esac;        # absolute, https, canonical host
  p=${u#https://chopdesk.propertypadi.com}; curl -s -o /dev/null -w "  $u -> %{http_code}\n" "$B$p"
done
# every URL listed must answer 200 on the same host — a listed 404 is worse than no sitemap
```

PASS = 200 + `application/xml` + every `<loc>` absolute on `chopdesk.propertypadi.com` + every `<loc>` answering 200 + no `/r/`, `/api/`, `/qr`, `/superadmin` anywhere in the file.

XML well-formedness: `xmllint --noout /tmp/s.xml` if available; otherwise the test in §6c checks it structurally (declaration, namespace, balanced close, no unescaped `&`), which is what a crawler rejects.

### 6c. The acceptance test I wrote — `tests/sitemap.test.mjs`

Runs the real server through `tests/helpers.mjs`, so it fails before the patch and passes after it:

```sh
node --test tests/sitemap.test.mjs     # NOT in `npm test` yet — package.json lists each file by name
```

It asserts, against the running server: 200 + `application/xml` + a `max-age` cache header; `<?xml` declaration and the exact `<urlset>` namespace; every `<loc>` https and on `https://chopdesk.propertypadi.com`; `/`, `/signup`, `/login`, `/terms`, `/privacy` present; `/pricing` present **exactly when `public/pricing.html` exists**; **no `<loc>` under any path `robots.txt` disallows** (parsed from `public/robots.txt` at run time, so the two files cannot drift apart silently); no `/r/` URL while `SITEMAP_INCLUDE_TENANTS` is false; no unescaped `&`; `/sitemap.xml?utm=1` also 200; and a **second server booted on an empty `DATA_DIR` with no signup** returns a valid sitemap with `/` in it — the "empty database, never a 500" case.

Adding it to `npm test` is one word in `package.json` (`tests/sitemap.test.mjs` before `tests/ops.test.mjs`) — I have not edited that file, since the card says stage only `server.js`.

### 6d. After deploy — the only check that settles the card

```sh
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' https://chopdesk.propertypadi.com/sitemap.xml
# PASS = 200 application/xml; charset=utf-8
curl -s https://chopdesk.propertypadi.com/sitemap.xml | grep -c '<loc>'   # 5 with /pricing live, 4 without
```

**I could not run this** (live fetch approval-gated). Until it is run, "the 404 is fixed" stays unconfirmed.

---

## 7. What needs the owner

1. **Apply §2** (three spots in `server.js`: the block, the one-line route, nothing else). Or approve one shell call (`sed -n '1400,1500p' server.js`) and I will hand back an exact diff instead.
2. **Answer §3**: is `chopdesk.propertypadi.com` Vercel or a Node server? If Vercel, the rewrite + `api/sitemap.js` are also needed, and `api/sitemap.js` needs `export { sendSitemap };` added to `server.js`.
3. **§4 decision**: tenant pages in the sitemap (means making them indexable) or not (my recommendation: not).
4. **`robots.txt` `Sitemap:` line** — one line, SEO card's file, not mine to add.
5. **Commit** — I could not: no `git status`, no branch, no commit. Nothing of mine is staged or committed, and no file other than this doc and the test was created. When the shell is allowed: `git checkout -b fix/sitemap-route` (never main), `git add server.js tests/sitemap.test.mjs docs/backend/03-sitemap.md` (by path, never `-A`), `git config user.name "$(git log -1 --format=%an)"` + `git config user.email "$(git log -1 --format=%ae)"` if the author is unknown, then commit.
6. **Run §6a/6b/6c and, after deploy, §6d** — no node and no network here.
7. **Confirm the tree was clean before this card** — I could not look. My card runs after Ngozi's `/pricing` card on purpose; if her `server.js` allow-list edit is still uncommitted, apply §2 on top of it in one commit rather than two, or the two cards collide exactly as the card warned.

## 8. Files I wrote

- `docs/backend/03-sitemap.md` (this file)
- `tests/sitemap.test.mjs` — the acceptance test (§6c), not yet wired into `npm test`

No production change, no deploy, no message to any restaurant, no schema or data change, no secret in this file.
