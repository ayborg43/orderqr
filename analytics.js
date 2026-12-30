/* First-party visit analytics for the super admin: page views, visitors and time spent, per page and per day.

   Privacy by design: no cookies, no IP addresses and no user agents are stored. The browser keeps a random id in
   localStorage; the server stores only a salted hash of it (to count distinct visitors) and counters. Do Not Track and
   Global Privacy Control are honoured by the tracking script. Query strings are never recorded, except a short
   utm_source label so campaigns (a flyer QR, an Instagram link) can be told apart.

   Shape in memory and on disk (one JSON document, saved by server.js):
   { v: 1, days: { "YYYY-MM-DD": { paths: { "/pricing": { v: views, s: seconds, u: [visitor hashes] | n: count } },
                                   refs: { source: views }, dev: { mobile, desktop, tablet }, vis: [hashes] | visN } } }
   Days are Africa/Lagos days (UTC+1, no daylight saving). Visitor lists are kept for RECENT_DAYS, then reduced to counts. */
import crypto from "node:crypto";

const TZ_OFFSET_MS = 3600e3;
const RECENT_DAYS = 90, KEEP_DAYS = 800, MAX_PATHS_PER_DAY = 400, MAX_REFS_PER_DAY = 150, MAX_VISITORS_PER_DAY = 50_000;
const MAX_HEARTBEAT_SECS = 60, ACTIVE_WINDOW_MS = 90e3;
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|httpclient|node-fetch|go-http|axios/i;

export const dayOf = (ms) => new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (day, n) => dayOf(Date.parse(day + "T00:00:00Z") + n * 86400e3 - TZ_OFFSET_MS + 12 * 3600e3);

export function deviceOf(ua) {
  const s = String(ua || "");
  if (/ipad|tablet|(android(?!.*mobile))/i.test(s)) return "tablet";
  if (/mobi|iphone|ipod|android/i.test(s)) return "mobile";
  return "desktop";
}
export const isBot = (ua) => !ua || BOT_RE.test(String(ua));

// A source label: the utm_source if given, else the referring site's host, else "direct".
export function sourceOf(utm, refHost, ownHosts = []) {
  const u = String(utm || "").toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 32);
  if (u) return "utm:" + u;
  const h = String(refHost || "").toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9.-]/g, "").slice(0, 60);
  if (!h || ownHosts.includes(h)) return "direct";
  return h;
}

export function createAnalytics({ secret, now = Date.now, load, save }) {
  let data = { v: 1, days: {} };
  const sets = new Map(); // day -> { vis: Set, paths: Map<path, Set> }, rebuilt from lists on load
  const active = new Map(); // visitor hash -> { at, path }, in memory only (the "right now" figure)
  let changed = false, saving = null;

  const hashVisitor = (vid) => crypto.createHmac("sha256", secret).update("analytics|" + vid).digest("base64url").slice(0, 12);
  const dayRec = (day) => {
    let d = data.days[day];
    if (!d) d = data.days[day] = { paths: {}, refs: {}, dev: { mobile: 0, desktop: 0, tablet: 0 } };
    return d;
  };
  const setsOf = (day) => {
    let s = sets.get(day);
    if (!s) {
      const d = data.days[day] || {};
      s = { vis: new Set(Array.isArray(d.vis) ? d.vis : []), paths: new Map() };
      for (const [p, r] of Object.entries(d.paths || {})) if (Array.isArray(r.u)) s.paths.set(p, new Set(r.u));
      sets.set(day, s);
    }
    return s;
  };

  // Shrink old days to counts and drop very old ones, so the saved document stays small.
  function compact() {
    const today = dayOf(now()), recentFrom = addDays(today, -RECENT_DAYS), keepFrom = addDays(today, -KEEP_DAYS);
    for (const day of Object.keys(data.days)) {
      if (day < keepFrom) { delete data.days[day]; sets.delete(day); continue; }
      if (day < recentFrom) {
        const d = data.days[day];
        if (Array.isArray(d.vis)) { d.visN = d.vis.length; delete d.vis; }
        for (const r of Object.values(d.paths)) if (Array.isArray(r.u)) { r.n = r.u.length; delete r.u; }
        sets.delete(day);
      }
    }
  }
  const serialise = () => {
    for (const [day, s] of sets) {
      const d = data.days[day]; if (!d) continue;
      d.vis = [...s.vis];
      for (const [p, set] of s.paths) if (d.paths[p]) d.paths[p].u = [...set];
    }
    return data;
  };

  return {
    async init() {
      const o = await load();
      if (o && typeof o === "object" && o.days && typeof o.days === "object") data = { v: 1, days: o.days };
      compact();
    },
    // One view of `path` by visitor `vid`. Returns false when it was not counted.
    view({ path, vid, source, device, ua }) {
      if (isBot(ua) || !path || !vid) return false;
      const t = now(), day = dayOf(t), d = dayRec(day), s = setsOf(day), h = hashVisitor(vid);
      if (!d.paths[path] && Object.keys(d.paths).length >= MAX_PATHS_PER_DAY) return false;
      const r = d.paths[path] ||= { v: 0, s: 0 };
      r.v += 1;
      if (s.vis.size < MAX_VISITORS_PER_DAY) {
        s.vis.add(h);
        let ps = s.paths.get(path); if (!ps) { ps = new Set(); s.paths.set(path, ps); }
        ps.add(h);
      }
      const src = d.refs[source] !== undefined || Object.keys(d.refs).length < MAX_REFS_PER_DAY ? source : "other";
      d.refs[src] = (d.refs[src] || 0) + 1;
      d.dev[device] = (d.dev[device] || 0) + 1;
      active.set(h, { at: t, path });
      changed = true;
      return true;
    },
    // `secs` of attention spent on `path` (a heartbeat or the final part).
    time({ path, vid, secs, ua }) {
      if (isBot(ua) || !path || !vid) return false;
      const n = Math.min(MAX_HEARTBEAT_SECS, Math.round(Number(secs)));
      if (!(n > 0)) return false;
      const t = now(), d = dayRec(dayOf(t));
      if (!d.paths[path]) return false; // time without a counted view (day rolled over, or the view was refused)
      d.paths[path].s += n;
      active.set(hashVisitor(vid), { at: t, path });
      changed = true;
      return true;
    },
    // Everything the super admin screen shows for the last `days` days (1 = today only), optionally for one path.
    report(days = 30, onlyPath = "") {
      const t = now(), today = dayOf(t);
      days = Math.min(Math.max(parseInt(days, 10) || 30, 1), KEEP_DAYS);
      const from = addDays(today, -(days - 1));
      const series = [], pages = new Map(), refs = {}, dev = { mobile: 0, desktop: 0, tablet: 0 };
      const rangeVis = new Set(), rangePathVis = new Map();
      let views = 0, secs = 0, visitorsApprox = 0, exact = true;
      for (let day = from; day <= today; day = addDays(day, 1)) {
        const d = data.days[day];
        let dv = 0, ds = 0, dvis = 0;
        if (d) {
          const s = sets.get(day) || setsOf(day);
          for (const [p, r] of Object.entries(d.paths)) {
            if (onlyPath && p !== onlyPath) continue;
            dv += r.v; ds += r.s;
            const pg = pages.get(p) || { path: p, views: 0, secs: 0, visitors: 0 };
            pg.views += r.v; pg.secs += r.s;
            const set = s.paths.get(p);
            if (set) { let ps = rangePathVis.get(p); if (!ps) { ps = new Set(); rangePathVis.set(p, ps); } for (const h of set) ps.add(h); }
            else if (r.n) pg.visitors += r.n; // old day: counts only
            pages.set(p, pg);
          }
          if (!onlyPath) {
            for (const [k, n] of Object.entries(d.refs)) refs[k] = (refs[k] || 0) + n;
            for (const k of Object.keys(dev)) dev[k] += d.dev[k] || 0;
            if (s.vis.size || Array.isArray(d.vis)) for (const h of s.vis) rangeVis.add(h);
            else if (d.visN) { visitorsApprox += d.visN; exact = false; }
          }
          dvis = onlyPath ? (s.paths.get(onlyPath)?.size || d.paths[onlyPath]?.n || 0) : (s.vis.size || d.visN || 0);
        }
        views += dv; secs += ds;
        series.push({ day, views: dv, visitors: dvis, secs: ds, avgSecs: dv ? Math.round(ds / dv) : 0 });
      }
      for (const [p, set] of rangePathVis) pages.get(p).visitors += set.size;
      const pageList = [...pages.values()].map((p) => ({ ...p, avgSecs: p.views ? Math.round(p.secs / p.views) : 0 })).sort((a, b) => b.views - a.views);
      const visitors = onlyPath ? pageList.reduce((n, p) => n + p.visitors, 0) : rangeVis.size + visitorsApprox;
      let nowCount = 0;
      for (const [h, a] of active) { if (t - a.at > ACTIVE_WINDOW_MS) active.delete(h); else if (!onlyPath || a.path === onlyPath) nowCount++; }
      return {
        range: { days, from, to: today, path: onlyPath || null },
        totals: { views, visitors, visitorsExact: exact, secs, avgSecs: views ? Math.round(secs / views) : 0, viewsPerVisitor: visitors ? Math.round((views / visitors) * 10) / 10 : 0, activeNow: nowCount },
        series, pages: pageList,
        sources: Object.entries(refs).map(([source, views]) => ({ source, views })).sort((a, b) => b.views - a.views).slice(0, 30),
        devices: dev,
      };
    },
    // Save when something changed. Concurrent calls share one write; a failed write stays pending.
    async flush() {
      if (saving) return saving;
      if (!changed) return;
      saving = (async () => {
        try {
          compact();
          changed = false;
          await save(JSON.stringify(serialise()));
        } catch (e) { changed = true; console.error("analytics write failed:", e.message); }
        finally { saving = null; }
      })();
      return saving;
    },
    get dirty() { return changed; },
  };
}
