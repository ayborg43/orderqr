/* Page analytics for the super admin: visits and time spent on every page.
   First-party and privacy-light: no cookies, no IP address, no user agent and no query string is stored. A visitor is a random
   id the browser keeps in its own storage; a session is a random id kept for one tab. Only the page path, the referrer's host
   (or utm_source), the device class and the engaged time are kept. Postgres when DATABASE_URL is set, otherwise a small JSON
   file beside the other data. Rows older than RETENTION_DAYS are removed. */
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

export const RETENTION_DAYS = 400;
export const MAX_MS_PER_VIEW = 30 * 60 * 1000; // one page view counts at most 30 minutes of engaged time
const MAX_ROWS_FILE = 200_000;
const TZ = "Africa/Lagos";
const ID_RE = /^[a-z0-9]{8,40}$/;
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime|monitor|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python-requests|go-http|axios|okhttp/i;

export const deviceOf = (ua) => { ua = String(ua || ""); return /ipad|tablet|kindle|silk|(android(?!.*mobile))/i.test(ua) ? "tablet" : /mobi|iphone|ipod|android/i.test(ua) ? "mobile" : "desktop"; };
export const isBot = (ua) => !ua || BOT_RE.test(String(ua));

/* Reduce what the browser says to one clean path, or null when it should not be counted. `known(path)` says whether the
   address is a real page here, so junk addresses cannot fill the table. */
export function cleanPath(raw, known) {
  let p = String(raw ?? "").split(/[?#]/)[0].trim().toLowerCase();
  if (!p.startsWith("/") || p.length > 120 || !/^\/[a-z0-9._\-/]*$/.test(p)) return null;
  p = p.replace(/\/{2,}/g, "/").replace(/\/index\.html$/, "/").replace(/\.html$/, "");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  if (p === "/superadmin" || p.startsWith("/superadmin/") || p.startsWith("/api/")) return null;
  return !known || known(p) ? p : null;
}
function cleanRef(raw, src, ownHosts) {
  const s = String(src || "").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 30);
  if (s) return `utm:${s}`;
  try {
    const h = new URL(String(raw || "")).hostname.toLowerCase().replace(/^www\./, "").slice(0, 60);
    return !h || ownHosts.has(h) ? "" : h;
  } catch { return ""; }
}

export function createAnalytics({ pool, dataDir, known, ownHosts = new Set(), now = () => Date.now() }) {
  const file = path.join(dataDir, "analytics.json");
  let rows = []; // file mode only: { pid, vid, sid, path, ref, dev, ts, seen, ms }
  const byPid = new Map();
  let dirty = false, timer = null, tail = Promise.resolve();

  async function init() {
    if (pool) {
      await pool.query(`CREATE TABLE IF NOT EXISTS page_views (
        pid TEXT PRIMARY KEY, vid TEXT NOT NULL, sid TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '',
        dev TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(), seen TIMESTAMPTZ NOT NULL DEFAULT now(), ms INTEGER NOT NULL DEFAULT 0)`);
      await pool.query("CREATE INDEX IF NOT EXISTS page_views_ts ON page_views (ts)");
      await pool.query("CREATE INDEX IF NOT EXISTS page_views_path_ts ON page_views (path, ts)");
      await prune();
      timer = setInterval(() => prune().catch(() => {}), 6 * 3600e3); timer.unref();
    } else {
      try { rows = JSON.parse(await readFile(file, "utf8")); if (!Array.isArray(rows)) rows = []; } catch { rows = []; }
      for (const r of rows) byPid.set(r.pid, r);
      await prune();
      timer = setInterval(() => { prune(); flush().catch(() => {}); }, 30e3); timer.unref();
    }
  }
  async function prune() {
    const cut = now() - RETENTION_DAYS * 864e5;
    if (pool) { await pool.query("DELETE FROM page_views WHERE ts < $1", [new Date(cut)]); return; }
    const keep = rows.filter((r) => r.ts >= cut).slice(-MAX_ROWS_FILE);
    if (keep.length !== rows.length) { rows = keep; byPid.clear(); for (const r of rows) byPid.set(r.pid, r); dirty = true; }
  }
  function flush() {
    if (pool || !dirty) return tail;
    dirty = false;
    const data = JSON.stringify(rows);
    tail = tail.then(async () => { await writeFile(file + ".tmp", data); await rename(file + ".tmp", file); }).catch((e) => { dirty = true; console.error("analytics write failed:", e.message); });
    return tail;
  }

  /* One beacon from the page. t="v": a page was opened (ms = 0). t="p": still there or leaving, ms = engaged time so far. */
  async function record(b, ua) {
    if (isBot(ua)) return false;
    const pid = String(b.pid || ""), vid = String(b.vid || ""), sid = String(b.sid || "");
    if (!ID_RE.test(pid) || !ID_RE.test(vid) || !ID_RE.test(sid)) return false;
    const ms = Math.max(0, Math.min(MAX_MS_PER_VIEW, Math.round(Number(b.ms) || 0)));
    const t = now();
    if (b.t === "p") {
      if (pool) { await pool.query("UPDATE page_views SET ms = GREATEST(ms, $2), seen = now() WHERE pid = $1", [pid, ms]); return true; }
      const r = byPid.get(pid); if (!r) return false;
      r.ms = Math.max(r.ms, ms); r.seen = t; dirty = true; return true;
    }
    const p = cleanPath(b.path, known); if (!p) return false;
    const ref = cleanRef(b.ref, b.src, ownHosts), dev = deviceOf(ua);
    if (pool) {
      await pool.query("INSERT INTO page_views (pid, vid, sid, path, ref, dev, ms) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (pid) DO NOTHING", [pid, vid, sid, p, ref, dev, ms]);
      return true;
    }
    if (byPid.has(pid)) return true;
    const r = { pid, vid, sid, path: p, ref, dev, ts: t, seen: t, ms }; rows.push(r); byPid.set(pid, r); dirty = true;
    if (rows.length > MAX_ROWS_FILE) { const old = rows.shift(); byPid.delete(old.pid); }
    return true;
  }

  const dayOf = (ts) => new Date(ts).toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD in Lagos
  const slugOf = (p) => (p.match(/^\/r\/([a-z0-9-]+)/) || [])[1] || null;
  const fin = (x) => ({ ...x, avgMs: x.views ? Math.round(x.timeMs / x.views) : 0 });

  /* Everything the dashboard shows for the last `days` days (1 to 365), optionally for one page. */
  async function report({ days = 30, page = "" } = {}) {
    days = Math.max(1, Math.min(365, parseInt(days, 10) || 30));
    const from = new Date(now() - days * 864e5), pg = page ? cleanPath(page) : null;
    const out = { days, from: from.toISOString(), to: new Date(now()).toISOString(), page: pg, retentionDays: RETENTION_DAYS };
    if (pool) {
      const P = pg ? [from, pg] : [from], W = pg ? "ts >= $1 AND path = $2" : "ts >= $1";
      const q = async (sql, params = P) => (await pool.query(sql, params)).rows;
      const [tot, daily, pages, rests, refs, devs, live, hours] = await Promise.all([
        q(`SELECT COUNT(*)::int AS views, COUNT(DISTINCT vid)::int AS visitors, COUNT(DISTINCT sid)::int AS sessions, COALESCE(SUM(ms),0)::bigint AS "timeMs" FROM page_views WHERE ${W}`),
        q(`SELECT to_char(ts AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS "day", COUNT(*)::int AS views, COUNT(DISTINCT vid)::int AS visitors, COALESCE(SUM(ms),0)::bigint AS "timeMs" FROM page_views WHERE ${W} GROUP BY 1 ORDER BY 1`),
        q(`SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT vid)::int AS visitors, COALESCE(SUM(ms),0)::bigint AS "timeMs" FROM page_views WHERE ts >= $1 GROUP BY path ORDER BY views DESC, path LIMIT 1000`, [from]),
        q(`SELECT substring(path from '^/r/([a-z0-9-]+)') AS slug, COUNT(*)::int AS views, COUNT(DISTINCT vid)::int AS visitors, COALESCE(SUM(ms),0)::bigint AS "timeMs" FROM page_views WHERE ${W} AND path ~ '^/r/[a-z0-9-]+' GROUP BY 1 ORDER BY views DESC LIMIT 200`),
        q(`SELECT CASE WHEN ref = '' THEN 'Direct' ELSE ref END AS ref, COUNT(*)::int AS views, COUNT(DISTINCT vid)::int AS visitors FROM page_views WHERE ${W} GROUP BY 1 ORDER BY views DESC LIMIT 25`),
        q(`SELECT dev AS device, COUNT(*)::int AS views, COUNT(DISTINCT vid)::int AS visitors FROM page_views WHERE ${W} GROUP BY 1 ORDER BY views DESC`),
        q(`SELECT COUNT(DISTINCT vid)::int AS n FROM page_views WHERE seen >= now() - interval '5 minutes'${pg ? " AND path = $1" : ""}`, pg ? [pg] : []),
        q(`SELECT EXTRACT(HOUR FROM ts AT TIME ZONE '${TZ}')::int AS "hour", COUNT(*)::int AS views FROM page_views WHERE ${W} GROUP BY 1 ORDER BY 1`),
      ]);
      const n = (r) => ({ ...r, timeMs: Number(r.timeMs) });
      Object.assign(out, { totals: fin(n(tot[0])), daily: daily.map(n).map(fin), pages: pages.map(n).map(fin), restaurants: rests.map(n).map(fin), referrers: refs, devices: devs, hours, liveVisitors: live[0].n });
    } else {
      const cut = from.getTime(), all = rows.filter((r) => r.ts >= cut), sel = pg ? all.filter((r) => r.path === pg) : all;
      const agg = (list, keyf) => {
        const m = new Map();
        for (const r of list) { const k = keyf(r); if (k == null) continue; let a = m.get(k); if (!a) m.set(k, a = { views: 0, timeMs: 0, v: new Set() }); a.views++; a.timeMs += r.ms; a.v.add(r.vid); }
        return [...m].map(([k, a]) => ({ k, views: a.views, visitors: a.v.size, timeMs: a.timeMs }));
      };
      const tot = agg(sel, () => "x")[0] || { views: 0, visitors: 0, timeMs: 0 };
      out.totals = fin({ views: tot.views, visitors: tot.visitors, sessions: new Set(sel.map((r) => r.sid)).size, timeMs: tot.timeMs });
      out.daily = agg(sel, (r) => dayOf(r.ts)).map(({ k, ...x }) => fin({ day: k, ...x })).sort((a, b) => a.day.localeCompare(b.day));
      out.pages = agg(all, (r) => r.path).map(({ k, ...x }) => fin({ path: k, ...x })).sort((a, b) => b.views - a.views || a.path.localeCompare(b.path)).slice(0, 1000);
      out.restaurants = agg(sel, (r) => slugOf(r.path)).map(({ k, ...x }) => fin({ slug: k, ...x })).sort((a, b) => b.views - a.views).slice(0, 200);
      out.referrers = agg(sel, (r) => r.ref || "Direct").map(({ k, views, visitors }) => ({ ref: k, views, visitors })).sort((a, b) => b.views - a.views).slice(0, 25);
      out.devices = agg(sel, (r) => r.dev).map(({ k, views, visitors }) => ({ device: k, views, visitors })).sort((a, b) => b.views - a.views);
      out.hours = agg(sel, (r) => Number(new Date(r.ts).toLocaleString("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false })) % 24).map(({ k, views }) => ({ hour: k, views })).sort((a, b) => a.hour - b.hour);
      out.liveVisitors = new Set(rows.filter((r) => r.seen >= now() - 5 * 60e3 && (!pg || r.path === pg)).map((r) => r.vid)).size;
    }
    return out;
  }

  const stop = async () => { if (timer) clearInterval(timer); await flush(); };
  return { init, record, report, flush, stop };
}
