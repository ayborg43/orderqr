# /sitemap.xml — route, robots.txt, tests

Status: **shipped** in the PR that carries this file (branch `seo/sitemap-route`). Written up by the CTO
13 Dec 2026 after verifying the live host, because the earlier draft of this doc (Femi, 12 Dec) assumed
a Vercel deployment and that assumption is wrong.

## What the live host actually is

```
curl -sI https://chopdesk.propertypadi.com/     -> HTTP/2 200
                                                   x-request-id: ac7b1935e182   (set by server.js)
                                                   no `server:` header, no `x-vercel-id`, no `via`
curl -s -o /dev/null -w '%{http_code}' .../sitemap.xml   -> 404
curl -s -o /dev/null -w '%{http_code}' .../manifest.json -> 200
```

`x-request-id` and the CSP `default-src 'self'` come from `securityHeaders()` in `server.js`, so the live
site is the long-running Node server, not Vercel's static output. Consequences:

- **`api/sitemap.js` is not needed** and was not added. The Vercel function `api/[...path].js` only
  forwards `/api/*`, so a static-file deploy would still 404 on `/sitemap.xml` even if `vercel.json` had a
  rewrite — and `Dockerfile` does not copy `vercel.json` at all, so such a rewrite is dead in production.
- `server.js` is the single place the route belongs.

## What shipped

| Piece | Where |
|---|---|
| `SITEMAP_BASE`, `SITEMAP_PAGES`, `sitemapXml()`, `sendSitemap()` | `server.js`, immediately above `appHandler()` |
| the route | first statement of `appHandler()` after `X-Request-Id`, before the page/static gate |
| `Sitemap:` line + `Allow: /pricing` | `public/robots.txt` |
| acceptance test, wired into `npm test` | `tests/sitemap.test.mjs` |
| stale comment fixed (omitted `/pricing`) | `server.js:1444` |

### Design points

- **Absolute URLs never come from `req.headers.host`** — a request through a preview host or an IP address
  would otherwise be published in the sitemap. Base is `PUBLIC_BASE_URL` (env) else
  `https://chopdesk.propertypadi.com`.
- **A page is listed only if its file is deployed** (`existsSync(public/<file>)`), so the sitemap cannot
  advertise a 404. `/` is always listed.
- **`/r/<slug>` is deliberately out** while the diner pages carry `X-Robots-Tag: noindex`
  (`server.js` security headers + `tests/hardening.test.mjs`). Listing them would contradict the header.
  Flip `SITEMAP_INCLUDE_TENANTS` only together with that header.
- **The route is matched on the path**, so `/sitemap.xml?utm_source=x` behaves the same.
- **Never a 500 to a crawler**: if building the XML throws, it falls back to the one URL that always exists.
- `Cache-Control: public, max-age=600, s-maxage=3600` — a new page appears within ten minutes.

### Agreement with robots.txt

`tests/sitemap.test.mjs` parses the `Disallow:` entries out of `public/robots.txt` at run time and fails if
the sitemap lists any of them, so the two files cannot drift apart silently. If a path is added to either
file, run the test.

## Owner decision left open

Whether `/r/<slug>` restaurant pages should ever be indexable. Today they are not (by design: the table key
gates the page). Nothing is blocked on this.
