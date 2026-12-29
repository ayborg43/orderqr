/* Business modes. A restaurant record has `mode`: "restaurant" (tables, kitchen; also every record made before modes
   existed), "shop" (Share-a-menu: a public menu whose order opens in the seller's WhatsApp) or "events" (packages,
   enquiries, quotes and deposit records for planners and caterers). Pure helpers only; server.js does the I/O.
   No money passes through ChopCue in either new mode: totals, quotes and deposits are records for the seller. */
const MODES = ["restaurant", "shop", "events"];
const money = (n) => Math.round(n * 100) / 100;
const oneLine = (v, max) => String(v ?? "").replace(/[\r\n\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const modeOf = (rest) => (MODES.includes(rest?.mode) ? rest.mode : "restaurant");
const cleanWhatsapp = (v) => { const d = String(v ?? "").replace(/[\s()+.-]/g, ""); return /^\d{8,15}$/.test(d) ? d : null; };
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
  return { ok: true, lines, total, message: text, whatsappUrl: `https://wa.me/${wa}?text=${encodeURIComponent(text)}` };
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
  if ((next.depositAmount || 0) > (next.quoteAmount || 0) && next.quoteAmount) return { error: "The deposit can't be more than the quote.", field: "depositAmount" };
  if ((next.depositPaid || 0) + (next.balancePaid || 0) > (next.quoteAmount || 0) && next.quoteAmount) return { error: "Payments recorded are more than the quote.", field: "balancePaid" };
  return { value: v };
}
const owing = (e) => money(Math.max(0, (e.quoteAmount || 0) - (e.depositPaid || 0) - (e.balancePaid || 0)));

export { MODES, modeOf, cleanWhatsapp, buildShopOrder, cleanPackage, cleanEnquiry, cleanEnquiryUpdate, STATUSES, owing };
