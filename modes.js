/* Business modes. A restaurant record has `mode`: "restaurant" (tables, kitchen; also every record made before modes
   existed), "shop" (Share-a-menu: a public menu whose order opens in the seller's WhatsApp) or "events" (packages,
   enquiries, quotes and deposit records for planners and caterers). Pure helpers only; server.js does the I/O.
   No money passes through ChopCue in either new mode: totals, quotes and deposits are records for the seller. */
const MODES = ["restaurant", "shop", "events"];
const money = (n) => Math.round(n * 100) / 100;
const oneLine = (v, max) => String(v ?? "").replace(/[\r\n\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const modeOf = (rest) => (MODES.includes(rest?.mode) ? rest.mode : "restaurant");
/* WhatsApp links need the country code and no leading 0. Nigerian local numbers become 234 format:
   08012345678, 8012345678, 2340801..., 00234801... all give 2348012345678. Other country codes pass through. */
const cleanWhatsapp = (v) => {
  let d = String(v ?? "").replace(/[\s()+.-]/g, "");
  if (!/^\d+$/.test(d)) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("2340") && d.length === 14) d = "234" + d.slice(4);
  else if (d.startsWith("0")) { if (d.length !== 11) return null; d = "234" + d.slice(1); } // a local number must be 0 + 10 digits
  else if (d.length === 10 && /^[789]/.test(d)) d = "234" + d;
  if (d.startsWith("234") && d.length !== 13) return null;
  return /^\d{8,15}$/.test(d) ? d : null;
};
const naira = (n) => `₦${Number(n).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

/* Share-a-menu: check the basket against the live menu (prices come from the menu, never from the customer) and
   write the message the seller will receive. */
function buildShopOrder(rest, b) {
  const wa = cleanWhatsapp(rest.settings?.whatsapp);
  if (!wa) return { error: "This seller has not set up WhatsApp yet.", status: 409, code: "NO_WHATSAPP" };
  if (!Array.isArray(b?.items) || !b.items.length || b.items.length > 40) return { error: "Pick at least one item (up to 40 different items).", status: 400, field: "items" };
  const lines = []; let total = 0;
  for (const it of b.items) {
    const m = rest.menu.find((x) => x.id === String(it?.id ?? ""));
    const qty = Number(it?.qty);
    if (!m) return { error: "One of those items is no longer on the menu.", status: 400, field: "items" };
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { error: "Quantity must be a whole number from 1 to 99.", status: 400, field: "items" };
    if (!m.available) return { error: `Sold out: ${m.name}`, status: 409, soldOut: m.id };
    if (lines.some((l) => l.id === m.id)) return { error: "Each item can only appear once. Change its quantity instead.", status: 400, field: "items" };
    const lineTotal = money(m.price * qty); total = money(total + lineTotal);
    lines.push({ id: m.id, name: m.name, qty, unitPrice: m.price, lineTotal });
  }
  const name = oneLine(b.name, 60), note = oneLine(b.note, 300), phone = oneLine(b.phone, 30);
  const text = [`New order for ${rest.name}`, ...lines.map((l) => `${l.qty} x ${l.name} - ${naira(l.lineTotal)}`), `Total: ${naira(total)}`,
    name && `Name: ${name}`, phone && `Phone: ${phone}`, note && `Note: ${note}`].filter(Boolean).join("\n");
  return { ok: true, lines, total, name, phone, note, message: text, whatsappUrl: `https://wa.me/${wa}?text=${encodeURIComponent(text)}` };
}

/* Events: packages the caterer sells. */
function cleanPackage(b, partial = false) {
  const v = {};
  if (!partial || b.name !== undefined) { v.name = oneLine(b.name, 80); if (v.name.length < 2) return { error: "Package name must be 2–80 characters.", field: "name" }; }
  if (!partial || b.description !== undefined) v.description = oneLine(b.description, 600);
  if (!partial || b.pricePerHead !== undefined) { const n = Number(b.pricePerHead); if (!Number.isFinite(n) || n < 0 || n > 1e7) return { error: "Price per guest must be a number from 0 to 10,000,000.", field: "pricePerHead" }; v.pricePerHead = money(n); }
  for (const k of ["minGuests", "maxGuests"]) if (!partial || b[k] !== undefined) {
    if (b[k] === undefined || b[k] === null || b[k] === "") { v[k] = k === "minGuests" ? 1 : 5000; continue; }
    const n = Number(b[k]); if (!Number.isInteger(n) || n < 1 || n > 100000) return { error: "Guest numbers must be whole numbers from 1 to 100,000.", field: k }; v[k] = n;
  }
  if (!partial || b.includes !== undefined) {
    const arr = Array.isArray(b.includes) ? b.includes : [];
    if (arr.length > 30) return { error: "A package can list up to 30 things.", field: "includes" };
    v.includes = arr.map((x) => oneLine(x, 80)).filter(Boolean);
  }
  if (b.active !== undefined) { if (typeof b.active !== "boolean") return { error: "Active must be true or false.", field: "active" }; v.active = b.active; }
  return { value: v };
}
const STATUSES = ["new", "quoted", "confirmed", "declined", "done"];
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s);

/* Events: an enquiry from a customer (public). */
function cleanEnquiry(rest, b, todayIso) {
  const name = oneLine(b.name, 80), phone = oneLine(b.phone, 30), email = oneLine(b.email, 120), place = oneLine(b.place, 160), message = oneLine(b.message, 800);
  if (name.length < 2) return { error: "Enter your name.", field: "name" };
  if (!/^[+\d][\d\s().-]{6,}$/.test(phone)) return { error: "Enter a phone number we can call or WhatsApp.", field: "phone" };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That email address does not look right.", field: "email" };
  const date = String(b.date ?? "");
  if (!validDate(date)) return { error: "Choose the event date.", field: "date" };
  if (date < todayIso) return { error: "The event date can't be in the past.", field: "date" };
  const guests = Number(b.guests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 100000) return { error: "Enter the number of guests (a whole number).", field: "guests" };
  let budget = null;
  if (b.budget !== undefined && b.budget !== null && b.budget !== "") { budget = Number(b.budget); if (!Number.isFinite(budget) || budget < 0 || budget > 1e9) return { error: "Budget must be a number.", field: "budget" }; budget = money(budget); }
  let packageId = null;
  if (b.packageId) { const p = (rest.packages || []).find((x) => x.id === String(b.packageId) && x.active !== false); if (!p) return { error: "That package is not available.", field: "packageId" }; packageId = p.id; }
  return { value: { name, phone, email, date, place, guests, budget, packageId, message } };
}

/* Events: what the caterer records against an enquiry (manager). */
function cleanEnquiryUpdate(e, b) {
  const v = {};
  if (b.status !== undefined) { if (!STATUSES.includes(b.status)) return { error: `Status must be one of: ${STATUSES.join(", ")}.`, field: "status" }; v.status = b.status; }
  for (const k of ["quoteAmount", "depositAmount", "depositPaid", "balancePaid"]) if (b[k] !== undefined) {
    if (b[k] === null || b[k] === "") { v[k] = 0; continue; }
    const n = Number(b[k]); if (!Number.isFinite(n) || n < 0 || n > 1e9) return { error: "Amounts must be numbers from 0 up.", field: k }; v[k] = money(n);
  }
  if (b.note !== undefined) v.note = oneLine(b.note, 600);
  const next = { ...e, ...v };
  if (!next.quoteAmount && ["quoteAmount", "depositAmount", "depositPaid", "balancePaid"].some((x) => x in v)) { // only when money fields are being edited
    if (["depositAmount", "depositPaid", "balancePaid"].some((x) => next[x] > 0)) return { error: "Add the quote first. A deposit or payment can only be recorded once the event has a quote.", field: "quoteAmount", code: "QUOTE_REQUIRED" };
  }
  if ((next.depositAmount || 0) > (next.quoteAmount || 0) && next.quoteAmount) return { error: "The deposit can't be more than the quote.", field: "depositAmount" };
  if ((next.depositPaid || 0) + (next.balancePaid || 0) > (next.quoteAmount || 0) && next.quoteAmount) return { error: "Payments recorded are more than the quote.", field: "balancePaid" };
  return { value: v };
}
const owing = (e) => money(Math.max(0, (e.quoteAmount || 0) - (e.depositPaid || 0) - (e.balancePaid || 0)));

/* ---------- Inventory (all modes): a dish may carry a stock count; null means "not tracked" ---------- */
const whole = (v, lo, hi) => { const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v; return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
/* stock and lowStockAt: whole numbers 0..1,000,000, or null to stop tracking. Returns { value } holding only keys that were sent. */
function cleanStockFields(b) {
  const out = {}, has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  for (const k of ["stock", "lowStockAt"]) {
    if (!has(k)) continue;
    if (b[k] === null || b[k] === "") { out[k] = null; continue; }
    const n = whole(b[k], 0, 1e6);
    if (n === null) return { error: `${k === "stock" ? "Stock" : "Low-stock level"} must be a whole number from 0 to 1,000,000.`, field: k };
    out[k] = n;
  }
  return { value: out };
}
/* Ingredients per ONE portion of a dish, used for the shopping list: [{ name, qty, unit }]. */
function cleanIngredients(v) {
  if (!Array.isArray(v) || v.length > 40) return { error: "Ingredients must be a list of up to 40 items.", field: "ingredients" };
  const out = [];
  for (const x of v) {
    const name = oneLine(x?.name, 60), unit = oneLine(x?.unit, 20), qty = Number(x?.qty);
    if (!name) return { error: "Each ingredient needs a name.", field: "ingredients" };
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6) return { error: `Ingredient "${name}" needs an amount above 0.`, field: "ingredients" };
    out.push({ name, qty: Math.round(qty * 1000) / 1000, unit });
  }
  return { value: out };
}
const isTracked = (item) => Number.isInteger(item.stock);
const isLow = (item) => isTracked(item) && Number.isInteger(item.lowStockAt) && item.stock <= item.lowStockAt;
/* Out of stock marks the dish sold out by itself; stock coming back clears only a sold-out that WE set. */
function syncSoldOut(item) {
  if (!isTracked(item)) return;
  if (item.stock <= 0) { if (item.available !== false) { item.available = false; item.autoSoldOut = true; } }
  else if (item.autoSoldOut) { item.available = true; delete item.autoSoldOut; }
}
const STOCK_TYPES = ["add", "remove", "waste", "set"];
function logStock(rest, entry) {
  const log = (rest.stockLog ||= []);
  log.push({ at: new Date().toISOString(), ...entry });
  if (log.length > 500) log.splice(0, log.length - 500);
}
/* Add, remove, waste or set a count, with a log line. Returns { ok, item } or { error, status, ... }. */
function adjustStock(rest, item, b, by) {
  const type = String(b?.type ?? "");
  if (!STOCK_TYPES.includes(type)) return { error: `Type must be one of: ${STOCK_TYPES.join(", ")}.`, status: 400, field: "type" };
  const qty = whole(b?.qty, type === "set" ? 0 : 1, 1e6);
  if (qty === null) return { error: type === "set" ? "Enter the count as a whole number from 0 to 1,000,000." : "Enter a whole number from 1 to 1,000,000.", status: 400, field: "qty" };
  const before = isTracked(item) ? item.stock : null;
  if ((type === "remove" || type === "waste") && (before === null || qty > before))
    return { error: before === null ? "Stock is not counted for this item yet. Set a count first." : `Only ${before} in stock.`, status: 409, code: "NOT_ENOUGH_STOCK", field: "qty" };
  item.stock = type === "set" ? qty : type === "add" ? (before ?? 0) + qty : before - qty;
  if (item.stock > 1e6) { item.stock = before; return { error: "That is more than the largest count (1,000,000).", status: 400, field: "qty" }; }
  syncSoldOut(item);
  logStock(rest, { itemId: item.id, name: item.name, type, qty, before, after: item.stock, by: by || "", note: oneLine(b?.note, 200) });
  return { ok: true, item };
}
const sumLines = (lines) => { const m = new Map(); for (const l of lines) { const id = l.menuItemId ?? l.id; m.set(id, (m.get(id) || 0) + l.qty); } return m; };
/* Before an order is accepted: is there enough of every counted dish? */
function checkStock(rest, lines) {
  for (const [id, qty] of sumLines(lines)) {
    const m = rest.menu.find((x) => x.id === id);
    if (m && isTracked(m) && qty > m.stock) return { error: m.stock > 0 ? `Only ${m.stock} left of ${m.name}` : `Sold out: ${m.name}`, status: 409, soldOut: m.id, code: "OUT_OF_STOCK", left: m.stock };
  }
  return null;
}
/* An order was placed: take it off the shelf. Returns the dishes that changed. */
function takeStock(rest, lines, ref) {
  const changed = [];
  for (const [id, qty] of sumLines(lines)) {
    const m = rest.menu.find((x) => x.id === id);
    if (!m || !isTracked(m)) continue;
    const before = m.stock; m.stock = Math.max(0, before - qty); syncSoldOut(m);
    logStock(rest, { itemId: m.id, name: m.name, type: "order", qty, before, after: m.stock, by: "", note: ref || "" });
    changed.push(m);
  }
  return changed;
}
/* An order was cancelled: put its dishes back on the shelf (only counted dishes). Returns the dishes that changed. */
function returnStock(rest, lines, ref) {
  const changed = [];
  for (const [id, qty] of sumLines(lines)) {
    const m = rest.menu.find((x) => x.id === id);
    if (!m || !isTracked(m)) continue;
    const before = m.stock; m.stock = Math.min(1e6, before + qty); syncSoldOut(m);
    logStock(rest, { itemId: m.id, name: m.name, type: "return", qty, before, after: m.stock, by: "", note: ref || "" });
    changed.push(m);
  }
  return changed;
}
/* What guests may see: counts stay private. */
const publicItem = (m) => { const { stock, lowStockAt, autoSoldOut, ingredients, ...rest } = m; return rest; };
const inventoryView = (rest) => rest.menu.filter(isTracked).map((m) => ({ id: m.id, name: m.name, category: m.category, stock: m.stock, lowStockAt: Number.isInteger(m.lowStockAt) ? m.lowStockAt : null, low: isLow(m), out: m.stock <= 0, available: m.available !== false }));

/* ---------- Events: contacts, checklist, menu choices, calendar, shopping list ---------- */
const CONTACT_KINDS = ["staff", "supplier"];
function cleanContact(b, partial = false) {
  const out = {}, has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (!partial || has("kind")) { if (!CONTACT_KINDS.includes(b.kind)) return { error: `Kind must be one of: ${CONTACT_KINDS.join(", ")}.`, field: "kind" }; out.kind = b.kind; }
  if (!partial || has("name")) { const v = oneLine(b.name, 80); if (v.length < 2) return { error: "Enter a name (2 to 80 characters).", field: "name" }; out.name = v; }
  if (has("phone")) { const v = oneLine(b.phone, 30); if (v && !/^[0-9+()\-.\s]{6,30}$/.test(v)) return { error: "Enter a valid phone number or leave it empty.", field: "phone" }; out.phone = v; }
  else if (!partial) out.phone = "";
  if (has("role")) out.role = oneLine(b.role, 60); else if (!partial) out.role = "";
  if (has("note")) out.note = oneLine(b.note, 300); else if (!partial) out.note = "";
  return { value: out };
}
function cleanChecklistItem(b, partial = false) {
  const out = {}, has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (!partial || has("text")) { const v = oneLine(b.text, 120); if (!v) return { error: "Write the task (up to 120 characters).", field: "text" }; out.text = v; }
  if (has("done")) { if (typeof b.done !== "boolean") return { error: "done must be true or false.", field: "done" }; out.done = b.done; }
  if (has("due")) { if (b.due === null || b.due === "") out.due = null; else if (typeof b.due === "string" && validDate(b.due)) out.due = b.due; else return { error: "Due date must look like 2026-12-31.", field: "due" }; }
  return { value: out };
}
/* Which dishes, and how many portions of each, an event will serve. qty defaults to the guest count. */
function cleanEventMenu(rest, e, b) {
  if (!Array.isArray(b?.items) || b.items.length > 60) return { error: "Send a list of up to 60 dishes.", field: "items" };
  const out = [];
  for (const it of b.items) {
    const m = rest.menu.find((x) => x.id === String(it?.itemId ?? ""));
    if (!m) return { error: "One of those dishes is not on your menu.", field: "items" };
    if (out.some((x) => x.itemId === m.id)) return { error: "Each dish can only appear once.", field: "items" };
    const qty = it.qty === undefined || it.qty === null ? e.guests : whole(it.qty, 1, 100000);
    if (qty === null) return { error: "Portions must be a whole number from 1 to 100,000.", field: "items" };
    out.push({ itemId: m.id, name: m.name, qty });
  }
  return { value: out };
}
function cleanTeam(rest, b) {
  if (!Array.isArray(b?.contactIds) || b.contactIds.length > 50) return { error: "Send contactIds as a list of up to 50.", field: "contactIds" };
  const ids = [...new Set(b.contactIds.map(String))];
  for (const id of ids) if (!(rest.contacts || []).some((c) => c.id === id)) return { error: "One of those people is not in your staff and supplier list.", field: "contactIds" };
  return { value: ids };
}
/* Ingredients needed for an event: every chosen dish's recipe times its portions, same ingredient and unit added up. */
function shoppingList(rest, e) {
  const sums = new Map(), without = [];
  for (const ch of e.menu || []) {
    const m = rest.menu.find((x) => x.id === ch.itemId);
    if (!m || !m.ingredients?.length) { without.push(ch.name || ch.itemId); continue; }
    for (const ing of m.ingredients) {
      const key = `${ing.name.toLowerCase()}|${(ing.unit || "").toLowerCase()}`, cur = sums.get(key);
      const add = ing.qty * ch.qty;
      if (cur) cur.qty += add; else sums.set(key, { name: ing.name, unit: ing.unit || "", qty: add });
    }
  }
  const list = [...sums.values()].map((x) => ({ ...x, qty: Math.round(x.qty * 1000) / 1000 })).sort((a, b) => a.name.localeCompare(b.name));
  return { items: list, dishesWithoutIngredients: without };
}
/* Events on the calendar for one month ("YYYY-MM"): everything except declined. */
function calendar(rest, ym) {
  const events = (rest.enquiries || []).filter((e) => e.status !== "declined" && String(e.date).startsWith(ym))
    .sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at))
    .map((e) => ({ id: e.id, date: e.date, name: e.name, guests: e.guests, status: e.status, packageId: e.packageId || null, checklistOpen: (e.checklist || []).filter((c) => !c.done).length }));
  const perDay = {}; for (const e of events) if (e.status === "confirmed") perDay[e.date] = (perDay[e.date] || 0) + 1;
  return { month: ym, events, busyDays: Object.keys(perDay).filter((d) => perDay[d] > 1) };
}

export { MODES, modeOf, cleanWhatsapp, buildShopOrder, cleanPackage, cleanEnquiry, cleanEnquiryUpdate, STATUSES, owing,
  cleanStockFields, cleanIngredients, isTracked, isLow, syncSoldOut, adjustStock, checkStock, takeStock, returnStock, publicItem, inventoryView, STOCK_TYPES,
  cleanContact, cleanChecklistItem, cleanEventMenu, cleanTeam, shoppingList, calendar, CONTACT_KINDS };
