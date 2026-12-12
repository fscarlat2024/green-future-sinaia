// API rezervari directe Green Future Sinaia. Restul site-ului e static (_site).
// Auth panou: parola PBKDF2 + token Bearer (merge si in site, si in viitoarea aplicatie mobila).
// Disponibilitatea e verificata in aceeasi instructiune SQL cu rezervarea, ca doi oaspeti
// sa nu poata prinde aceeasi perioada.
import { OWNER_HELP } from "./help.js";
import { DEFAULT_HOUSE_RULES } from "./house-rules.js";
import { cleanIban, cleanRevolut, ibanPretty, ownerPayment } from "./payment.js";
import { mailSpa, mailSpaStaff, mailOwnerNew, mailGuest, mailConflict, mailOrder, mailGuestReset, mailVerifyCode, mailAdminCode, mailChat, mailInquiry, mailReview, mailCheckinReminder, mailGuestInfo, brevoKeepAlive, bookingCheckinToken } from "./mail.js";
import restaurant from "../src/_data/restaurant.json";
import passesDefault from "../src/_data/passes.json";
import { parseIcal, buildIcal } from "./ical.js";
import { pushEnabled, validPushToken, pushTo, pushToStaff, pushToBistro, guestBookingMessage, guestOrderMessage } from "./push.js";

const enc = new TextEncoder();
const SESSION_DAYS = 30;
const GUEST_SESSION_DAYS = 180;
const MAX_NIGHTS = 60;
const MAX_ADVANCE_DAYS = 400;
const PENDING_HOURS = 24;
const ICAL_MAX_AGE_MS = 30 * 60000;
const ICAL_BOOKING_AGE_MS = 2 * 60000; // inainte de o rezervare sau confirmare, calendarul trebuie sa fie aproape la zi
const ICAL_WAIT_MS = 3000;
const ACTIVE = "('pending','confirmed')";
// Green Future Club: un sejur incheiat conteaza 1, iar 5 comenzi livrate la bistro conteaza cat un sejur.
const LEVELS = [{ key: "gold", min: 5, pct: 10 }, { key: "silver", min: 2, pct: 5 }, { key: "member", min: 0, pct: 0 }];
const ORDERS_PER_STAY = 5;

class Fail extends Error {
  constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; }
}
const fail = (status, code, extra) => { throw new Fail(status, code, extra); };

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
  "access-control-max-age": "86400",
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS },
});
const readJson = (req) => req.json().catch(() => fail(400, "bad_json"));

// ---------- date ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s) => typeof s === "string" && DATE_RE.test(s) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const addDays = (s, n) => new Date(Date.parse(s + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());

// ---------- criptografie ----------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function hashPassword(pw, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return b64(bits);
}
async function verifyPassword(pw, stored) {
  const [, , salt, hash] = stored.split("$");
  const again = await hashPassword(pw, unb64(salt));
  if (again.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= again.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
async function makePassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$100000$${b64(salt)}$${await hashPassword(pw, salt)}`;
}
const randomHex = (n = 32) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function bookingCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return "GF-" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => abc[b % abc.length]).join("");
}

// ---------- limitari ----------
async function rateLimit(env, key, max, windowMs) {
  const now = Date.now();
  const r = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
     RETURNING count`).bind(key, now, now - windowMs).first();
  if (r.count > max) fail(429, "too_many_requests");
}
const clientIp = (req) => req.headers.get("cf-connecting-ip") || "local";

// ---------- apartamente, preturi, disponibilitate ----------
const getProperty = (env, slug) => env.DB.prepare("SELECT * FROM properties WHERE slug = ?").bind(slug).first();
// un apartament adaugat din panou se poate rezerva doar dupa aprobare
// Rezervarile directe sunt deschise doar aici, pana se leaga calendarele Airbnb/Booking (decizia lui Florin, 7 dec 2026).
// Celelalte apartamente arata calendarul si trimit mesaj proprietarului. Lista goala = deschis pentru toate.
const BOOKING_OPEN_ONLY = new Set(["studio-dandelion"]);
const isBookable = (p) => p && p.status === "published" && p.active === 1 && p.base_price > 0
  && (!BOOKING_OPEN_ONLY.size || BOOKING_OPEN_ONLY.has(p.slug));
async function bookableProperty(env, slug) {
  const p = await getProperty(env, slug);
  if (!isBookable(p)) fail(404, "not_bookable");
  return p;
}
// pretul pe noapte include primele included_guests persoane; fiecare persoana in plus costa extra_guest_fee pe noapte
// (lei, sau procent din pretul noptii daca extra_guest_mode = 'pct'); copiii peste varsta gratuita pot avea pretul lor (child_fee)
const extraFeeOn = (p) => !!(p.included_guests && (p.extra_guest_fee > 0 || p.child_fee > 0) && p.included_guests < p.capacity);
const extraFeesOf = (p) => { try { const a = JSON.parse(p.extra_fees || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
const childFreeAge = (p) => p.child_free_age || 2;
const publicProperty = (p) => ({
  slug: p.slug, name: p.name, capacity: p.capacity, basePrice: p.base_price, cleaningFee: p.cleaning_fee,
  weekendPrice: p.weekend_price > 0 ? p.weekend_price : null,
  includedGuests: extraFeeOn(p) ? p.included_guests : null, extraGuestFee: extraFeeOn(p) ? p.extra_guest_fee : 0,
  extraGuestMode: p.extra_guest_mode === "pct" ? "pct" : "lei", childFee: extraFeeOn(p) && p.child_fee > 0 ? p.child_fee : null,
  childFreeAge: childFreeAge(p), extraFees: extraFeesOf(p),
  minNights: p.min_nights, instantBook: !!p.instant_book, freeCancelDays: p.free_cancel_days,
  checkinTime: p.checkin_time, checkoutTime: p.checkout_time, currency: "lei", loyalty: !!p.loyalty_enabled,
  stripeEnabled: !!p.stripe_enabled,
});

async function loadRates(env, slug, from, to) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM rates WHERE property_slug = ? AND date_from < ? AND date_to > ? ORDER BY id"
  ).bind(slug, to, from).all();
  return results;
}
// perioada adaugata ultima are prioritate daca se suprapun
const rateFor = (rates, day) => {
  for (let i = rates.length - 1; i >= 0; i--) if (rates[i].date_from <= day && day < rates[i].date_to) return rates[i];
  return null;
};

// noaptea de vineri si de sambata e weekend; o perioada cu pret setat are prioritate
const isWeekendNight = (day) => { const w = new Date(`${day}T00:00:00Z`).getUTCDay(); return w === 5 || w === 6; };
const nightPrice = (p, rates, day) => rateFor(rates, day)?.price ?? (p.weekend_price > 0 && isWeekendNight(day) ? p.weekend_price : p.base_price);

async function isFree(env, slug, checkin, checkout) {
  const r = await env.DB.prepare(
    `SELECT
       EXISTS(SELECT 1 FROM bookings WHERE property_slug = ?1 AND status IN ${ACTIVE} AND checkin < ?3 AND checkout > ?2) AS booked,
       EXISTS(SELECT 1 FROM blocks WHERE property_slug = ?1 AND date_from < ?3 AND date_to > ?2) AS blocked`
  ).bind(slug, checkin, checkout).first();
  return !r.booked && !r.blocked;
}

// Toate regulile de pret si sejur; aceeasi functie e folosita la afisare si la rezervare.
// opts: { adults, ages: varstele copiilor (0 = sub 2 ani), extras: indicii taxelor alese }; fara opts, toti oaspetii sunt adulti
async function quote(env, p, checkin, checkout, guests, deal, opts = {}) {
  if (!isDate(checkin) || !isDate(checkout)) fail(400, "invalid_dates");
  const nights = diffDays(checkin, checkout);
  if (nights < 1 || nights > MAX_NIGHTS) fail(400, "invalid_dates");
  const now = today();
  if (checkin < now || diffDays(now, checkin) > MAX_ADVANCE_DAYS) fail(400, "invalid_dates");
  if (guests < 1 || guests > p.capacity) fail(400, "too_many_guests", { capacity: p.capacity });

  const rates = await loadRates(env, p.slug, checkin, checkout);
  const minNights = rateFor(rates, checkin)?.min_nights || p.min_nights;
  if (nights < minNights) fail(400, "min_nights", { minNights });

  // cine plateste: adultii, apoi copiii peste varsta gratuita; locurile incluse in pret se dau intai adultilor
  const ages = Array.isArray(opts.ages) ? opts.ages : [];
  const adults = Number.isInteger(opts.adults) ? opts.adults : guests;
  const payingKids = ages.filter((a) => a >= childFreeAge(p)).length;
  let extraAdults = 0, extraKids = 0;
  if (extraFeeOn(p)) {
    extraAdults = Math.max(0, adults - p.included_guests);
    extraKids = Math.max(0, payingKids - Math.max(0, p.included_guests - adults));
  }
  const pctMode = p.extra_guest_mode === "pct";
  const adultFee = (night) => (pctMode ? Math.round(night * (p.extra_guest_fee || 0) / 100) : (p.extra_guest_fee || 0));
  const kidFee = (night) => (p.child_fee > 0 ? p.child_fee : adultFee(night));
  const nightly = [];
  let extraTotal = 0;
  for (let i = 0; i < nights; i++) {
    const d = addDays(checkin, i);
    const base = nightPrice(p, rates, d);
    const extra = extraAdults * adultFee(base) + extraKids * kidFee(base);
    extraTotal += extra;
    nightly.push({ date: d, price: base + extra });
  }
  const extraGuests = extraAdults + extraKids;
  const subtotal = nightly.reduce((sum, n) => sum + n.price, 0);
  // taxe alese de oaspete (pe sejur sau pe noapte); nu intra la reducere
  const fees = extraFeesOf(p);
  let chosen = [...new Set((Array.isArray(opts.extras) ? opts.extras : []).map(Number))].filter((i) => Number.isInteger(i) && fees[i]);
  // mesele simple (mic dejun, cina) se pot lua impreuna; un pachet (demipensiune, pensiune completa) le exclude pe celelalte
  const isPkg = (x) => x.per === "person_night" && /pensiune|all.?inclusive/i.test(x.name);
  const pkgs = chosen.filter((i) => isPkg(fees[i]));
  if (pkgs.length) chosen = chosen.filter((i) => fees[i].per !== "person_night" || i === pkgs[pkgs.length - 1]);
  // la mese platesc toti oaspetii, mai putin copiii sub 2 ani
  const eaters = adults + ages.filter((a) => a >= 2).length + Math.max(0, guests - adults - ages.length);
  const feeAmount = (x) => (x.per === "night" ? x.amount * nights : x.per === "person_night" ? x.amount * nights * eaters : x.amount);
  const extras = chosen.map((i) => ({ i, name: fees[i].name, amount: feeAmount(fees[i]), per: fees[i].per }));
  const extrasTotal = extras.reduce((sum, x) => sum + x.amount, 0);
  // reducerea se aplica pe nopti, nu si pe curatenie, si doar daca proprietarul participa
  const pct = p.loyalty_enabled && deal ? deal.pct : 0;
  const discount = Math.round(subtotal * pct / 100);
  return {
    checkin, checkout, nights, guests, nightly, subtotal, extraGuests, extraAdults, extraKids, extraTotal, discount, discountPct: pct, level: discount ? deal.key : undefined,
    offerId: discount ? deal.offerId : undefined, offerTitle: discount ? deal.title : undefined,
    extras, extrasTotal, cleaningFee: p.cleaning_fee, total: subtotal - discount + p.cleaning_fee + extrasTotal, currency: "lei",
    available: await isFree(env, p.slug, checkin, checkout),
  };
}

async function calendar(env, p) {
  const from = today();
  const to = addDays(from, MAX_ADVANCE_DAYS);
  const [rates, booked, blocked] = await Promise.all([
    loadRates(env, p.slug, from, to),
    env.DB.prepare(`SELECT checkin AS a, checkout AS b FROM bookings WHERE property_slug = ? AND status IN ${ACTIVE} AND checkout > ?`).bind(p.slug, from).all(),
    env.DB.prepare("SELECT date_from AS a, date_to AS b FROM blocks WHERE property_slug = ? AND date_to > ?").bind(p.slug, from).all(),
  ]);
  const taken = new Set();
  for (const r of [...booked.results, ...blocked.results]) {
    for (let d = r.a < from ? from : r.a; d < r.b && d < to; d = addDays(d, 1)) taken.add(d);
  }
  const days = [];
  for (let d = from; d < to; d = addDays(d, 1)) {
    const rate = rateFor(rates, d);
    days.push({ d, p: nightPrice(p, rates, d), m: rate?.min_nights || p.min_nights, a: taken.has(d) ? 0 : 1 });
  }
  return { property: publicProperty(p), days };
}

// ---------- rezervari ----------
function cleanGuest(b) {
  const name = String(b.name || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const phone = String(b.phone || "").trim();
  const note = String(b.note || "").trim().slice(0, 1000);
  if (name.length < 2 || name.length > 100) fail(400, "invalid_name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) fail(400, "invalid_email");
  if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) fail(400, "invalid_phone");
  return { name, email, phone, note };
}
const publicBooking = (b, p) => ({
  code: b.code, property: b.property_slug, propertyName: p?.name, checkin: b.checkin, checkout: b.checkout,
  nights: diffDays(b.checkin, b.checkout), adults: b.adults, children: b.children, childrenAges: b.children_ages || "", guestName: b.guest_name,
  subtotal: b.subtotal, discount: b.discount, cleaningFee: b.cleaning_fee, extras: b.extras || "", extrasTotal: b.extras_total || 0, total: b.total, currency: "lei", status: b.status, lang: b.lang,
  checkinTime: p?.checkin_time, checkoutTime: p?.checkout_time, freeCancelDays: p?.free_cancel_days,
  ownerPhone: b.status === "confirmed" ? p?.owner_phone : undefined,
  canCancel: guestCanCancel(b, p), paid: b.payment_status === "paid",
});
function guestCanCancel(b, p) {
  if (b.status === "pending") return true;
  return b.status === "confirmed" && !!p && diffDays(today(), b.checkin) >= p.free_cancel_days;
}

async function createBooking(req, env, ctx) {
  const b = await readJson(req);
  if (b.website) return json({ code: "GF-000000", status: "pending" }, 201); // capcana pentru boti
  if (b.accept !== true) fail(400, "accept_required");
  const p = await bookableProperty(env, String(b.slug || ""));
  const adults = Math.trunc(Number(b.adults)) || 0;
  const children = Math.trunc(Number(b.children)) || 0;
  if (adults < 1 || children < 0) fail(400, "invalid_guests");
  // varstele copiilor (2-14 ani), cate una pentru fiecare copil
  const ages = Array.isArray(b.childrenAges) ? b.childrenAges.map((a) => Math.trunc(Number(a))) : [];
  if (children && (ages.length !== children || ages.some((a) => !(a === 0 || (a >= 2 && a <= 14))))) fail(400, "invalid_ages");
  const infants = ages.filter((a) => a === 0).length; // sub 2 ani: gratuit, nu intra in capacitate
  const guest = cleanGuest(b);
  await freshen(env, ctx, p, ICAL_BOOKING_AGE_MS);
  const account = await optionalGuest(req, env);
  const q = await quote(env, p, b.checkin, b.checkout, adults + children - infants, await guestDeal(env, account, "stay"), { adults, ages, extras: b.extras });
  if (b.test !== true && !q.available) fail(409, "unavailable");
  // dupa validari, ca o greseala de tastare sa nu consume din limita
  await rateLimit(env, `book:${clientIp(req)}`, 5, 3600000);

  const code = bookingCode();
  const token = randomHex();
  // Rezervari de TEST (green-future, sistem inca neactiv): status 'test' -> nu intra in disponibilitate (ACTIVE) si nici in iCal (confirmed),
  // deci NU afecteaza site-ul real Dandelion. Nu se plateste online, nu se anunta proprietarul, doar email de test catre oaspete (banner rosu).
  const isTest = b.test === true;
  // apartamentul ofera plata online daca stripe_enabled=1, DAR oaspetele decide daca plateste acum (payNow:true) sau la cazare (false).
  const wantsPayNow = !isTest && b.payNow === true && !!p.stripe_enabled;
  const needsPayment = wantsPayNow;
  const status = isTest ? "test" : (needsPayment ? "pending" : (p.instant_book ? "confirmed" : "pending"));
  const now = Date.now();
  const lang = b.lang === "en" ? "en" : "ro";
  const vals = [code, await sha256(token), p.slug, q.checkin, q.checkout, adults, children, guest.name, guest.email,
    guest.phone, guest.note, lang, q.subtotal, q.cleaningFee, q.total, status, now, validPushToken(b.pushToken), account ? account.id : null, q.discount, q.offerId || null];
  const COLS = `(code, token_hash, property_slug, checkin, checkout, adults, children, guest_name,
       guest_email, guest_phone, note, lang, subtotal, cleaning_fee, total, status, created_at, updated_at, push_token, guest_id, discount, offer_id)`;
  if (isTest) {
    // rezervarea de test se insereaza direct (nu are nevoie de perioada libera si nu blocheaza datele reale)
    await env.DB.prepare(
      `INSERT INTO bookings ${COLS}
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17,?18,?19,?20,?21)`
    ).bind(...vals).run();
  } else {
    const res = await env.DB.prepare(
      `INSERT INTO bookings ${COLS}
       SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17,?18,?19,?20,?21
       WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE property_slug = ?3 AND status IN ${ACTIVE} AND checkin < ?5 AND checkout > ?4)
         AND NOT EXISTS (SELECT 1 FROM blocks WHERE property_slug = ?3 AND date_from < ?5 AND date_to > ?4)`
    ).bind(...vals).run();
    if (!res.meta.changes) fail(409, "unavailable");
  }
  if (children) await env.DB.prepare("UPDATE bookings SET children_ages = ? WHERE code = ?").bind(ages.join(","), code).run();
  if (q.extras.length) await env.DB.prepare("UPDATE bookings SET extras = ?, extras_total = ? WHERE code = ?")
    .bind(q.extras.map((x) => `${x.name}: ${x.amount} lei`).join("; "), q.extrasTotal, code).run();

  const booking = await env.DB.prepare("SELECT * FROM bookings WHERE code = ?").bind(code).first();
  if (isTest) {
    ctx.waitUntil(mailGuest(env, p, booking, "confirmed", token)); // email de test (banner rosu), fara proprietar/push
  } else if (!needsPayment) {
    // daca cere plata online, NU trimit confirmare de rezervare acum. Email + push se vor trimite la webhook (plata reusita).
    ctx.waitUntil(Promise.allSettled([
      mailOwnerNew(env, p, booking),
      mailGuest(env, p, booking, status === "confirmed" ? "confirmed" : "received", token),
      pushToStaff(env, p.slug, staffBookingMessage(p, booking, status === "confirmed" ? "Rezervare nouă confirmată" : "Rezervare nouă de confirmat")),
    ]));
  }
  return json({
    ...publicBooking(booking, p),
    token,
    test: isTest,
    emailSent: (isTest || !needsPayment) && !!env.BREVO_API_KEY,
    requiresPayment: needsPayment,
    stripeEnabled: !isTest && !!p.stripe_enabled,
  }, 201);
}

const staffBookingMessage = (p, b, title) => ({ title, body: `${p.name}: ${b.guest_name}, ${b.checkin} - ${b.checkout}, ${b.total} lei`, url: "/admin/" });

async function guestBooking(env, code, token) {
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE code = ?").bind(code).first();
  if (!b || !token) fail(404, "not_found");
  if (b.token_hash === await sha256(token)) return b;
  // linkul din emailurile de confirmare/plata: token derivat din cheia apartamentului
  const p = await getProperty(env, b.property_slug);
  if (token !== await bookingCheckinToken(p, b.code, "manage")) fail(404, "not_found");
  return b;
}

async function setStatus(env, b, status) {
  await env.DB.prepare("UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?").bind(status, Date.now(), b.id).run();
  return { ...b, status };
}

// ---------- panou proprietari ----------
async function adminAuth(req, env) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer ([a-f0-9]{64})$/);
  if (!m) fail(401, "unauthorized");
  const a = await env.DB.prepare(
    `SELECT a.id, a.email, a.role FROM admin_sessions s JOIN admins a ON a.id = s.admin_id
     WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await sha256(m[1]), Date.now()).first();
  if (!a) fail(401, "unauthorized");
  a.tokenHash = await sha256(m[1]);
  return a;
}
async function adminSlugs(env, a) {
  const q = a.role === "admin"
    ? env.DB.prepare("SELECT slug FROM properties ORDER BY name")
    : env.DB.prepare("SELECT property_slug AS slug FROM admin_properties WHERE admin_id = ? ORDER BY property_slug").bind(a.id);
  return (await q.all()).results.map((r) => r.slug);
}
async function ownedProperty(env, a, slug) {
  if (!(await adminSlugs(env, a)).includes(slug)) fail(403, "forbidden");
  const p = await getProperty(env, slug);
  if (!p) fail(404, "not_found");
  return p;
}

// ---------- autentificare in doi pasi (cod pe email) ----------
const TRUST_DAYS = 30;
async function adminSessionToken(env, adminId) {
  const token = randomHex();
  await env.DB.prepare("INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES (?,?,?)")
    .bind(await sha256(token), adminId, Date.now() + SESSION_DAYS * 86400000).run();
  return token;
}
const maskEmail = (e) => String(e).replace(/^(.)(.*)(.@.*)$/, (_, a, mid, b) => a + "*".repeat(Math.min(mid.length, 6)) + b);
// dupa parola corecta: dispozitivul de incredere intra direct, altfel trimitem un cod pe email
async function adminSecondStep(env, a, b) {
  const dev = String(b.device || "");
  if (/^[a-f0-9]{64}$/.test(dev)) {
    const t = await env.DB.prepare("SELECT 1 FROM admin_trusted_devices WHERE token_hash = ? AND admin_id = ? AND expires_at > ?")
      .bind(await sha256(dev), a.id, Date.now()).first();
    if (t) return { token: await adminSessionToken(env, a.id) };
  }
  await rateLimit(env, `2fa-send:${a.id}`, 6, 3600000);
  const id = randomHex();
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM admin_login_codes WHERE admin_id = ? OR expires_at < ?").bind(a.id, Date.now()),
    env.DB.prepare("INSERT INTO admin_login_codes (id_hash, admin_id, code_hash, expires_at) VALUES (?,?,?,?)")
      .bind(await sha256(id), a.id, await sha256(`${id}:${code}`), Date.now() + 10 * 60000),
  ]);
  const sent = await mailAdminCode(env, a.email, code, b.lang === "en" ? "en" : "ro");
  if (!sent) fail(502, "mail_failed");
  return { needCode: true, challenge: id, sentTo: maskEmail(a.email) };
}
// al doilea pas: codul primit pe email; la "tine minte" primeste si un jeton de dispozitiv
async function adminVerifyCode(env, b) {
  const id = String(b.challenge || "");
  if (!/^[a-f0-9]{64}$/.test(id)) fail(400, "code_invalid");
  const row = await env.DB.prepare("SELECT * FROM admin_login_codes WHERE id_hash = ?").bind(await sha256(id)).first();
  if (!row || row.expires_at < Date.now() || row.attempts >= 5) fail(401, "code_expired");
  const code = String(b.code || "").replace(/\D/g, "");
  if ((await sha256(`${id}:${code}`)) !== row.code_hash) {
    await env.DB.prepare("UPDATE admin_login_codes SET attempts = attempts + 1 WHERE id_hash = ?").bind(row.id_hash).run();
    fail(401, row.attempts + 1 >= 5 ? "code_expired" : "code_invalid");
  }
  await env.DB.prepare("DELETE FROM admin_login_codes WHERE id_hash = ?").bind(row.id_hash).run();
  const out = { token: await adminSessionToken(env, row.admin_id) };
  if (b.remember) {
    const device = randomHex();
    await env.DB.prepare("INSERT INTO admin_trusted_devices (token_hash, admin_id, expires_at) VALUES (?,?,?)")
      .bind(await sha256(device), row.admin_id, Date.now() + TRUST_DAYS * 86400000).run();
    out.device = device;
  }
  const a = await env.DB.prepare("SELECT email, role FROM admins WHERE id = ?").bind(row.admin_id).first();
  return { ...out, email: a?.email, role: a?.role };
}

async function login(req, env) {
  const b = await readJson(req);
  if (b.challenge) return json(await adminVerifyCode(env, b));
  const email = String(b.email || "").trim().toLowerCase();
  const lock = await env.DB.prepare("SELECT until FROM login_fails WHERE email = ?").bind(email).first();
  if (lock && lock.until > Date.now()) fail(429, "too_many_requests");
  const a = await env.DB.prepare("SELECT * FROM admins WHERE email = ?").bind(email).first();
  if (!a || !(await verifyPassword(String(b.password || ""), a.pass_hash))) {
    await env.DB.prepare(
      `INSERT INTO login_fails (email, count, until) VALUES (?1, 1, 0)
       ON CONFLICT(email) DO UPDATE SET count = count + 1, until = CASE WHEN count + 1 >= 8 THEN ?2 ELSE 0 END`
    ).bind(email, Date.now() + 15 * 60000).run();
    fail(401, "bad_login");
  }
  await env.DB.prepare("DELETE FROM login_fails WHERE email = ?").bind(email).run();
  const r = await adminSecondStep(env, a, b);
  return json(r.token ? { ...r, email: a.email, role: a.role } : r);
}

const adminProperty = (p, env) => ({
  ...publicProperty(p), includedGuests: p.included_guests, extraGuestFee: p.extra_guest_fee || 0, childFee: p.child_fee || null, active: !!p.active, basePrice: p.base_price, ownerEmail: p.owner_email, ownerPhone: p.owner_phone,
  bookingUrl: p.booking_url, bookingScore: p.booking_score, bookingCount: p.booking_count,
  houseRules: p.house_rules || "", houseRulesDefault: DEFAULT_HOUSE_RULES.ro, guestInfo: p.guest_info || "", checkinUrl: p.checkin_key ? checkinUrl(env, p, p.checkin_key) : null,
  icalImportUrl: p.ical_import_url, icalExportUrl: `${env.SITE_URL}/ical/${p.ical_token}.ics`,
  icalSyncedAt: p.ical_synced_at, icalError: p.ical_error, icalPaused: !!p.ical_paused,
  dynamic: !!p.dynamic, status: p.status, roomType: p.room_type, tagline: p.tagline, description: p.description, story: p.story, amenities: JSON.parse(p.amenities || "[]"),
});

async function updateProperty(env, p, b) {
  const int = (v, min, max) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) fail(400, "invalid_value");
    return n;
  };
  const icalUrl = String(b.icalImportUrl || "").trim();
  if (icalUrl && !/^https:\/\//i.test(icalUrl)) fail(400, "invalid_ical_url");
  const time = (v) => { if (!/^\d{2}:\d{2}$/.test(v)) fail(400, "invalid_value"); return v; };
  const basePrice = b.basePrice === null || b.basePrice === "" ? null : int(b.basePrice, 1, 100000);
  if (b.active && !basePrice) fail(400, "price_required");
  const capacity = int(b.capacity, 1, 30);
  const included = b.includedGuests === null || b.includedGuests === undefined || b.includedGuests === "" ? null : int(b.includedGuests, 1, capacity);
  const pctMode = b.extraGuestMode === "pct";
  const extraFee = included ? int(b.extraGuestFee || 0, 0, pctMode ? 100 : 10000) : 0;
  const childFee = included && b.childFee !== null && b.childFee !== undefined && b.childFee !== "" ? int(b.childFee, 0, 10000) : null;
  const freeAge = int(b.childFreeAge ?? 2, 2, 15);
  const rawFees = Array.isArray(b.extraFees) ? b.extraFees : [];
  if (rawFees.length > 6) fail(400, "invalid_value");
  const extraFees = rawFees.map((x) => ({ name: String(x.name || "").trim().slice(0, 60), amount: int(x.amount, 1, 100000), per: x.per === "night" || x.per === "person_night" ? x.per : "stay" }));
  if (extraFees.some((x) => !x.name)) fail(400, "invalid_value");
  const weekendPrice = b.weekendPrice === null || b.weekendPrice === undefined || b.weekendPrice === "" ? null : int(b.weekendPrice, 1, 100000);
  await env.DB.prepare(
    `UPDATE properties SET active=?, capacity=?, base_price=?, cleaning_fee=?, min_nights=?, instant_book=?,
       free_cancel_days=?, checkin_time=?, checkout_time=?, owner_email=?, owner_phone=?, ical_import_url=?, loyalty_enabled=?, ical_paused=?,
       included_guests=?, extra_guest_fee=?, weekend_price=?, extra_guest_mode=?, child_fee=?, child_free_age=?, extra_fees=? WHERE slug=?`
  ).bind(b.active ? 1 : 0, capacity, basePrice, int(b.cleaningFee || 0, 0, 100000), int(b.minNights, 1, 30),
    b.instantBook ? 1 : 0, int(b.freeCancelDays, 0, 60), time(b.checkinTime), time(b.checkoutTime),
    String(b.ownerEmail || "").trim() || null, String(b.ownerPhone || "").trim() || null, icalUrl || null, b.loyalty ? 1 : 0, b.icalPaused ? 1 : 0,
    included, extraFee, weekendPrice, pctMode ? "pct" : "lei", childFee, freeAge, extraFees.length ? JSON.stringify(extraFees) : null, p.slug).run();
}

// scoate intervalul [from, to) din perioadele cu pret ("rates") sau din inchiderile manuale ("blocks"),
// pastrand bucatile din afara lui (o perioada care trece peste interval se rupe in doua)
async function cutRange(env, table, slug, from, to) {
  const manual = table === "blocks" ? " AND source = 'manual'" : "";
  const { results } = await env.DB.prepare(`SELECT * FROM ${table} WHERE property_slug = ? AND date_from < ? AND date_to > ?${manual}`).bind(slug, to, from).all();
  for (const r of results) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(r.id).run();
    for (const [a, b] of [[r.date_from, from], [to, r.date_to]]) {
      if (a >= b) continue;
      if (table === "rates") {
        await env.DB.prepare("INSERT INTO rates (property_slug, date_from, date_to, price, min_nights, label) VALUES (?,?,?,?,?,?)").bind(slug, a, b, r.price, r.min_nights, r.label).run();
      } else {
        await env.DB.prepare("INSERT INTO blocks (property_slug, date_from, date_to, source, note) VALUES (?,?,?, 'manual', ?)").bind(slug, a, b, r.note).run();
      }
    }
  }
}

// ---------- notificari de la proprietari: publicul, trimiterea, programarea ----------
async function ownerPushAudience(env, slugs) {
  if (!slugs.length) return [];
  const q = slugs.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT d.token, d.lang FROM push_devices d
     WHERE d.admin_id IS NULL AND (
       d.token IN (SELECT push_token FROM bookings WHERE property_slug IN (${q}) AND status = 'confirmed' AND push_token IS NOT NULL)
       OR d.guest_id IN (SELECT guest_id FROM bookings WHERE property_slug IN (${q}) AND status = 'confirmed' AND guest_id IS NOT NULL))
     LIMIT 200`
  ).bind(...slugs, ...slugs).all();
  return results;
}
async function ownerPushSend(env, adminId, slug, title, body) {
  const list = await ownerPushAudience(env, [slug]);
  let sent = 0, failed = 0;
  for (const lang of ["ro", "en"]) {
    const tokens = list.filter((d) => (d.lang === "en" ? "en" : "ro") === lang).map((d) => d.token);
    for (let i = 0; i < tokens.length; i += 40) {
      const r = await pushTo(env, tokens.slice(i, i + 40), { title, body, url: aptPath(slug, lang) });
      sent += r.sent; failed += r.failed;
    }
  }
  await env.DB.prepare("INSERT INTO owner_pushes (admin_id, property_slug, title, body, sent, failed, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(adminId, slug, title, body, sent, failed, Date.now()).run();
  return { sent, failed, devices: list.length };
}
const OWNER_PUSH_WEEK = 7 * 86400000;
// ora din Romania (data + HH:MM) -> milisecunde, cu ora de vara inclusa
function bucharestMs(date, time) {
  const off = (ms) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Bucharest", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(ms);
    const g = (t) => p.find((x) => x.type === t).value;
    return Date.parse(`${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}:00Z`) - ms;
  };
  const guess = Date.parse(`${date}T${time}:00Z`);
  return guess - off(guess - off(guess));
}
function nextPushDate(date, repeat, anchorDay) {
  const [y, m, d] = date.split("-").map(Number);
  const fmt = (Y, M, D) => `${Y}-${String(M).padStart(2, "0")}-${String(D).padStart(2, "0")}`;
  const dim = (Y, M) => new Date(Date.UTC(Y, M, 0)).getUTCDate();
  if (repeat === "weekly") return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
  if (repeat === "monthly") { const Y = m === 12 ? y + 1 : y, M = m === 12 ? 1 : m + 1; return fmt(Y, M, Math.min(anchorDay, dim(Y, M))); }
  if (repeat === "yearly") return fmt(y + 1, m, Math.min(anchorDay, dim(y + 1, m)));
  return null;
}
// Trimite notificarile programate ajunse la ora lor. Proprietarii (nu administratorul) raman la cel mult una pe saptamana:
// daca au trimis deja in ultimele 7 zile, trimiterea se muta la 7 zile dupa cea precedenta.
async function sendScheduledOwnerPushes(env) {
  const now = Date.now();
  const { results } = await env.DB.prepare(
    `SELECT s.*, a.role FROM owner_push_schedules s JOIN admins a ON a.id = s.admin_id WHERE s.next_at <= ? ORDER BY s.next_at LIMIT 5`).bind(now).all();
  for (const s of results) {
    if (s.role !== "admin") {
      const last = await env.DB.prepare("SELECT created_at FROM owner_pushes WHERE admin_id = ? ORDER BY created_at DESC LIMIT 1").bind(s.admin_id).first();
      const allowed = last ? last.created_at + OWNER_PUSH_WEEK - 3600000 : 0;
      if (allowed > now) {
        await env.DB.prepare("UPDATE owner_push_schedules SET next_at = ? WHERE id = ?").bind(allowed + 3600000, s.id).run();
        continue;
      }
    }
    const r = await ownerPushSend(env, s.admin_id, s.property_slug, s.title, s.body);
    const nd = nextPushDate(s.send_date, s.repeat, s.anchor_day);
    if (!nd) await env.DB.prepare("DELETE FROM owner_push_schedules WHERE id = ?").bind(s.id).run();
    else {
      let next = bucharestMs(nd, s.send_time), date = nd;
      while (next <= now) { date = nextPushDate(date, s.repeat, s.anchor_day); next = bucharestMs(date, s.send_time); }
      await env.DB.prepare("UPDATE owner_push_schedules SET send_date = ?, next_at = ?, last_sent_at = ? WHERE id = ?").bind(date, next, now, s.id).run();
    }
    await telegram(env, `📣 Notificare programată (${s.repeat}) · ${s.property_slug}\nTrimisă la ${r.sent} telefoane\n${s.title}\n${s.body}`).catch(() => {});
  }
}

async function adminRoutes(req, env, ctx, parts) {
  if (parts[0] === "login" && req.method === "POST") return login(req, env);
  const a = await adminAuth(req, env);
  const [first, second, third] = parts;
  // contul bistroului vede doar comenzile si meniul
  if (a.role === "bistro" && !["logout", "me", "orders", "menu", "password", "passes", "push", "spa"].includes(first)) fail(403, "forbidden");
  // abonamentele: doar administratorul si contul Attitude (bistro + piscina + sala)
  if (first === "passes") {
    if (a.role !== "admin" && a.role !== "bistro") fail(403, "forbidden");
    if (req.method === "GET") return json(await loadPasses(env));
    if (req.method === "PUT") {
      const doc = cleanPasses(await readJson(req));
      await env.DB.prepare("INSERT INTO site_texts (key, value, updated_at) VALUES ('passes', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2").bind(JSON.stringify(doc), Date.now()).run();
      return json(doc);
    }
  }
  if (first === "checkins") return checkinAdminRoutes(req, env, a, parts);
  // ghidul pentru proprietari: doar pentru conturile logate (nu e pagina publica)
  if (first === "help" && req.method === "GET") return json({ html: OWNER_HELP });
  if (first === "spa") return spaAdminRoutes(req, env, ctx, parts);

  if (first === "logout" && req.method === "POST") {
    await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(a.tokenHash).run();
    return json({ ok: true });
  }
  // plata aplicatiei de catre proprietar (abonament lunar cu cardul, prin Stripe)
  if (first === "billing") return ownerBillingRoutes(req, env, a, second);
  // profilul proprietarului: numele afisat oaspetilor, telefonul (WhatsApp) si poza
  if (first === "profile") {
    if (!second && req.method === "GET") {
      const r = await env.DB.prepare("SELECT email, display_name, phone, photo_at, pay_holder, pay_iban, pay_bank, pay_revolut, pay_note, pay_qr_at FROM admins WHERE id = ?").bind(a.id).first();
      return json({ email: r.email, name: r.display_name || "", phone: r.phone || "", photo: r.photo_at ? `/api/hosts/${a.id}/photo?v=${r.photo_at}` : null, memberQr: await ownerQr(env, a),
        payment: { holder: r.pay_holder || "", iban: ibanPretty(r.pay_iban || ""), bank: r.pay_bank || "", revolut: r.pay_revolut ? `revolut.me/${r.pay_revolut}` : "", note: r.pay_note || "",
          qr: r.pay_qr_at ? `/api/hosts/${a.id}/payqr?v=${r.pay_qr_at}` : null } });
    }
    if (!second && req.method === "PUT") {
      const b = await readJson(req);
      const name = String(b.name || "").trim().slice(0, 60);
      const phone = String(b.phone || "").trim().slice(0, 30);
      if (phone && !/^\+?[\d\s().-]{9,20}$/.test(phone)) fail(400, "invalid_phone");
      await env.DB.prepare("UPDATE admins SET display_name = ?, phone = ? WHERE id = ?").bind(name || null, phone || null, a.id).run();
      return json({ ok: true });
    }
    if (second === "photo" && req.method === "POST") {
      const data = new Uint8Array(await req.arrayBuffer());
      if (data.length > 600000) fail(413, "photo_too_large");
      if (data.length < 500 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) fail(400, "invalid_photo");
      const at = Date.now();
      await env.DB.prepare("UPDATE admins SET photo = ?, photo_at = ? WHERE id = ?").bind(data, at, a.id).run();
      return json({ photo: `/api/hosts/${a.id}/photo?v=${at}` });
    }
    // datele de plata pentru oaspeti: transfer bancar si/sau Revolut
    if (second === "payment" && req.method === "PUT") {
      const b = await readJson(req);
      const iban = cleanIban(b.iban);
      if (iban === false) fail(400, "invalid_iban");
      const revolut = cleanRevolut(b.revolut);
      if (revolut === false) fail(400, "invalid_revolut");
      const holder = String(b.holder || "").trim().slice(0, 100) || null;
      if (iban && !holder) fail(400, "holder_required");
      const bank = String(b.bank || "").trim().slice(0, 80) || null;
      const note = String(b.note || "").trim().slice(0, 400) || null;
      await env.DB.prepare("UPDATE admins SET pay_holder = ?, pay_iban = ?, pay_bank = ?, pay_revolut = ?, pay_note = ? WHERE id = ?")
        .bind(holder, iban, bank, revolut, note, a.id).run();
      return json({ ok: true });
    }
    if (second === "payqr" && req.method === "POST") {
      const data = new Uint8Array(await req.arrayBuffer());
      if (data.length > 600000) fail(413, "photo_too_large");
      if (data.length < 500 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) fail(400, "invalid_photo");
      const at = Date.now();
      await env.DB.prepare("UPDATE admins SET pay_qr = ?, pay_qr_at = ? WHERE id = ?").bind(data, at, a.id).run();
      return json({ qr: `/api/hosts/${a.id}/payqr?v=${at}` });
    }
    if (second === "payqr" && req.method === "DELETE") {
      await env.DB.prepare("UPDATE admins SET pay_qr = NULL, pay_qr_at = NULL WHERE id = ?").bind(a.id).run();
      return json({ ok: true });
    }
    if (second === "photo" && req.method === "DELETE") {
      await env.DB.prepare("UPDATE admins SET photo = NULL, photo_at = NULL WHERE id = ?").bind(a.id).run();
      return json({ ok: true });
    }
  }
  // schimbarea parolei: cere parola actuala; celelalte dispozitive sunt deconectate, cel curent ramane logat
  if (first === "password" && req.method === "POST") {
    const b = await readJson(req);
    await rateLimit(env, `adminpw:${a.id}`, 10, 3600000);
    const row = await env.DB.prepare("SELECT pass_hash FROM admins WHERE id = ?").bind(a.id).first();
    if (!row || !(await verifyPassword(String(b.current || ""), row.pass_hash))) fail(400, "wrong_password"); // 400, nu 401: panoul deconecteaza la 401
    const pw = cleanPassword(b.password);
    if (pw === String(b.current)) fail(400, "same_password");
    await env.DB.batch([
      env.DB.prepare("UPDATE admins SET pass_hash = ? WHERE id = ?").bind(await makePassword(pw), a.id),
      env.DB.prepare("DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash != ?").bind(a.id, a.tokenHash),
      env.DB.prepare("DELETE FROM admin_trusted_devices WHERE admin_id = ?").bind(a.id),
    ]);
    return json({ ok: true });
  }
  if (first === "me") {
    const slugs = await adminSlugs(env, a);
    const props = await Promise.all(slugs.map((s) => getProperty(env, s)));
    return json({ email: a.email, role: a.role, properties: props.map((p) => ({ slug: p.slug, name: p.name, active: !!p.active, status: p.status })) });
  }

  if (first === "bookings" && !second && req.method === "GET") {
    const slugs = await adminSlugs(env, a);
    if (!slugs.length) return json({ bookings: [] });
    const marks = slugs.map(() => "?").join(",");
    const { results } = await env.DB.prepare(
      `SELECT b.*, p.name AS property_name FROM bookings b JOIN properties p ON p.slug = b.property_slug
       WHERE b.property_slug IN (${marks}) ORDER BY b.status = 'pending' DESC, b.checkin DESC LIMIT 300`
    ).bind(...slugs).all();
    const rows = results.map(({ token_hash, ...b }) => b);
    // istoricul oaspetelui doar la cererile noi si la sejururile confirmate din ultimele 60 de zile sau viitoare
    const recent = addDays(today(), -60);
    return json({ bookings: await withRatings(env, a, rows, "booking_id", (b) => b.guest_email, (b) => b.guest_phone,
      (b) => b.status === "pending" || (b.status === "confirmed" && b.checkout >= recent)) });
  }
  if (first === "ratings") return ratingRoutes(req, env, a);

  if (first === "bookings" && second && req.method === "POST") {
    const b = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(Number(second)).first();
    if (!b) fail(404, "not_found");
    const p = await ownedProperty(env, a, b.property_slug);
    let updated;
    if (third === "confirm") {
      if (b.status !== "pending") fail(409, "wrong_status");
      await freshen(env, ctx, p, ICAL_BOOKING_AGE_MS);
      if (!(await blocksFree(env, b))) fail(409, "calendar_conflict");
      updated = await setStatus(env, b, "confirmed");
    } else if (third === "decline") {
      if (b.status !== "pending") fail(409, "wrong_status");
      updated = await setStatus(env, b, "declined");
    } else if (third === "cancel") {
      if (b.status !== "pending" && b.status !== "confirmed") fail(409, "wrong_status");
      updated = await setStatus(env, b, "cancelled");
    } else if (third === "paid") {
      // proprietarul a primit plata (transfer bancar / Revolut): oaspetele primeste confirmarea
      if (b.status !== "confirmed" || b.payment_status === "paid") fail(409, "wrong_status");
      await env.DB.prepare("UPDATE bookings SET payment_status = 'paid', updated_at = ? WHERE id = ?").bind(Date.now(), b.id).run();
      updated = { ...b, payment_status: "paid" };
    } else fail(404, "not_found");
    const kind = third === "paid" ? "paid" : updated.status;
    ctx.waitUntil(Promise.allSettled([
      mailGuest(env, p, updated, kind),
      pushTo(env, [b.push_token], guestBookingMessage(p, updated, kind)),
    ]));
    return json({ ok: true, status: updated.status });
  }

  if (first === "menu") {
    if (a.role !== "admin" && a.role !== "bistro") fail(403, "forbidden");
    return menuRoutes(req, env, parts);
  }
  if (first === "orders") {
    if (a.role !== "admin" && a.role !== "bistro") fail(403, "forbidden");
    if (!second && req.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM orders ORDER BY status = 'new' DESC, status = 'confirmed' DESC, created_at DESC LIMIT 200"
      ).all();
      return json({ orders: results.map((o) => ({ ...o, items: JSON.parse(o.items) })) });
    }
    if (second && req.method === "POST") {
      const o = await orderSetStatus(env, ctx, Number(second), third, "panou");
      return json({ ok: true, status: o.status });
    }
  }

  if (first === "dashboard" && req.method === "GET") return json(await dashboard(env, a));
  if (first === "reviews") {
    const slugs = await adminSlugs(env, a);
    if (!second && req.method === "GET") {
      if (!slugs.length) return json({ reviews: [] });
      const { results } = await env.DB.prepare(
        `SELECT r.id, r.score, r.body, r.author, r.hidden, r.created_at, r.cleanliness, r.comfort, r.facilities, r.location, r.host, r.value, b.code, b.checkin, b.checkout, p.name AS property_name, r.property_slug
         FROM reviews r JOIN bookings b ON b.id = r.booking_id JOIN properties p ON p.slug = r.property_slug
         WHERE r.property_slug IN (${slugs.map(() => "?").join(",")}) ORDER BY r.created_at DESC LIMIT 200`
      ).bind(...slugs).all();
      return json({ reviews: results });
    }
    if (second && req.method === "POST") {
      // doar administratorul ascunde o recenzie, ca proprietarul sa nu le stearga pe cele slabe
      if (a.role !== "admin") fail(403, "forbidden");
      const b = await readJson(req);
      const r = await env.DB.prepare("UPDATE reviews SET hidden = ? WHERE id = ?").bind(b.hidden ? 1 : 0, Number(second)).run();
      if (!r.meta.changes) fail(404, "not_found");
      return json({ ok: true });
    }
  }
  if (first === "contacts") {
    // administratorul pune numerele complexului; proprietarul isi pune numerele lui (gol = numarul complexului)
    const own = a.role !== "admin";
    const read = async () => own ? { contacts: await ownContacts(env, a.id), defaults: await staffContacts(env) } : { contacts: await staffContacts(env) };
    if (req.method === "GET") return json(await read());
    if (req.method === "POST") {
      const b = await readJson(req);
      const stmts = [];
      for (const k of STAFF) {
        const phone = String(b[k] || "").trim();
        if (phone && (!/^\+?[\d\s().-]{6,25}$/.test(phone))) fail(400, "invalid_phone");
        if (own) stmts.push(phone
          ? env.DB.prepare("INSERT INTO owner_contacts (admin_id, key, phone) VALUES (?1, ?2, ?3) ON CONFLICT(admin_id, key) DO UPDATE SET phone = ?3").bind(a.id, k, phone)
          : env.DB.prepare("DELETE FROM owner_contacts WHERE admin_id = ? AND key = ?").bind(a.id, k));
        else stmts.push(phone
          ? env.DB.prepare("INSERT INTO staff_contacts (key, phone) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET phone = ?2").bind(k, phone)
          : env.DB.prepare("DELETE FROM staff_contacts WHERE key = ?").bind(k));
      }
      await env.DB.batch(stmts);
      return json(await read());
    }
  }

  if (first === "chats") {
    const slugs = await adminSlugs(env, a);
    if (!second && req.method === "GET") {
      if (!slugs.length) return json({ chats: [] });
      const { results } = await env.DB.prepare(
        `SELECT c.id, c.unread_owner AS unread, c.last_at, p.name AS property_name, g.name AS guest_name,
           (SELECT body FROM messages m WHERE m.chat_id = c.id ORDER BY m.id DESC LIMIT 1) AS last
         FROM chats c JOIN properties p ON p.slug = c.property_slug JOIN guests g ON g.id = c.guest_id
         WHERE c.property_slug IN (${slugs.map(() => "?").join(",")}) ORDER BY c.last_at DESC LIMIT 200`
      ).bind(...slugs).all();
      return json({ chats: results });
    }
    if (second) {
      const chat = await env.DB.prepare(
        `SELECT c.*, g.name AS guest_name, g.email AS guest_email, g.lang AS guest_lang, g.id AS gid
         FROM chats c JOIN guests g ON g.id = c.guest_id WHERE c.id = ?`
      ).bind(Number(second)).first();
      // alt proprietar nu poate afla nici macar ca exista conversatia
      if (!chat || !slugs.includes(chat.property_slug)) fail(404, "not_found");
      if (req.method === "GET") {
        if (chat.unread_owner) await env.DB.prepare("UPDATE chats SET unread_owner = 0 WHERE id = ?").bind(chat.id).run();
        const p = await getProperty(env, chat.property_slug);
        return json({ guestName: chat.guest_name, guestEmail: chat.guest_email, propertyName: p.name, messages: await threadOf(env, chat.id) });
      }
      if (req.method === "POST") {
        const b = await readJson(req);
        const body = cleanMessage(b.body);
        const now = Date.now();
        await env.DB.batch([
          env.DB.prepare("INSERT INTO messages (chat_id, sender, body, created_at) VALUES (?, 'owner', ?, ?)").bind(chat.id, body, now),
          env.DB.prepare("UPDATE chats SET unread_guest = unread_guest + 1, unread_owner = 0, last_at = ? WHERE id = ?").bind(now, chat.id),
        ]);
        const p = await getProperty(env, chat.property_slug);
        ctx.waitUntil(notifyGuest(env, p, { id: chat.gid, email: chat.guest_email, lang: chat.guest_lang }, body).catch((e) => console.error("chat", e)));
        return json({ ok: true }, 201);
      }
    }
  }

  if (first === "offers") {
    if (a.role !== "admin") fail(403, "forbidden");
    if (!second && req.method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT o.*, (SELECT COUNT(*) FROM bookings b WHERE b.offer_id = o.id AND b.status IN ${ACTIVE})
           + (SELECT COUNT(*) FROM orders c WHERE c.offer_id = o.id AND c.status <> 'cancelled') AS used
         FROM offers o ORDER BY o.created_at DESC LIMIT 100`
      ).all();
      const names = (await env.DB.prepare("SELECT id, name FROM guests").all()).results;
      return json({ offers: results.map((o) => ({ ...o, guestName: o.audience.startsWith("guest:") ? names.find((n) => n.id === Number(o.audience.slice(6)))?.name : undefined })), push: pushEnabled(env) });
    }
    if (!second && req.method === "POST") {
      const b = await readJson(req);
      const title = String(b.title || "").trim();
      const body = String(b.body || "").trim();
      const audience = String(b.audience || "");
      const pct = Number(b.pct || 0);
      if (!title || title.length > 80 || !body || body.length > 400) fail(400, "invalid_value");
      if (!isDate(b.validTo) || b.validTo < today()) fail(400, "invalid_dates");
      if (!["stay", "bistro", "info"].includes(b.kind)) fail(400, "invalid_value");
      if (!Number.isInteger(pct) || pct < 0 || pct > 50 || (b.kind === "info" ? pct !== 0 : pct < 1)) fail(400, "invalid_value");
      const person = audience.match(/^guest:(\d+)$/);
      if (!person && !["all", "member", "silver", "gold"].includes(audience)) fail(400, "invalid_value");
      if (person && !(await env.DB.prepare("SELECT 1 FROM guests WHERE id = ?").bind(Number(person[1])).first())) fail(400, "invalid_value");
      const r = await env.DB.prepare("INSERT INTO offers (title, body, audience, kind, pct, valid_to, created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(title, body, audience, b.kind, pct, b.validTo, Date.now()).run();
      return json({ id: r.meta.last_row_id }, 201);
    }
    if (second && third === "stop" && req.method === "POST") {
      await env.DB.prepare("UPDATE offers SET active = 0 WHERE id = ?").bind(Number(second)).run();
      return json({ ok: true });
    }
    if (second && third === "notify" && req.method === "POST") {
      const o = await env.DB.prepare("SELECT * FROM offers WHERE id = ? AND active = 1").bind(Number(second)).first();
      if (!o) fail(404, "not_found");
      if (!pushEnabled(env)) fail(409, "push_off");
      const b = await readJson(req);
      const after = String(b.after || "");
      const tokens = (await offerTokens(env, o.audience)).filter((t) => t > after);
      const batch = tokens.slice(0, 40);
      // pe telefon nu stim numele fiecaruia aici, asa ca fara {nume} in notificare
      const clean = (s) => s.replace(/\{nume\},?\s*/g, "").trim();
      const r = await pushTo(env, batch, { title: clean(o.title), body: clean(o.body), url: "/cont/" });
      return json({ ...r, next: tokens.length > 40 ? batch[39] : null, total: tokens.length });
    }
  }

  if (first === "guests") {
    if (a.role !== "admin") fail(403, "forbidden");
    if (!second && req.method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT g.id, g.name, g.email, g.phone, g.level_override, g.created_at,
           (SELECT COUNT(*) FROM bookings b WHERE b.guest_id = g.id AND b.status = 'confirmed' AND b.checkout <= ?1) AS stays,
           (SELECT COUNT(*) FROM orders o WHERE o.guest_id = g.id AND o.status = 'delivered' AND o.demo = 0) AS orders
         FROM guests g ORDER BY g.created_at DESC LIMIT 300`
      ).bind(today()).all();
      return json({ guests: results.map((g) => ({ ...g, level: levelFrom(g.stays, g.orders, g.level_override).key })) });
    }
    if (second && req.method === "POST") {
      const b = await readJson(req);
      const override = b.level === "auto" ? null : b.level;
      if (override !== null && !LEVELS.some((l) => l.key === override)) fail(400, "invalid_value");
      const r = await env.DB.prepare("UPDATE guests SET level_override = ? WHERE id = ?").bind(override, Number(second)).run();
      if (!r.meta.changes) fail(404, "not_found");
      return json({ ok: true });
    }
  }

  // proprietarul anunta doar oaspetii care au rezervat la apartamentele lui (rezervare confirmata, cu aplicatia pe telefon).
  // O notificare pe saptamana de la fiecare proprietar; administratorul primeste o copie pe Telegram.
  if (first === "owner-push") {
    const owned = a.role === "admin"
      ? (await env.DB.prepare("SELECT slug, name FROM properties WHERE status = 'published' ORDER BY name").all()).results
      : (await env.DB.prepare("SELECT p.slug, p.name FROM admin_properties ap JOIN properties p ON p.slug = ap.property_slug WHERE ap.admin_id = ? AND p.status = 'published' ORDER BY p.name").bind(a.id).all()).results;
    const last = await env.DB.prepare("SELECT created_at FROM owner_pushes WHERE admin_id = ? ORDER BY created_at DESC LIMIT 1").bind(a.id).first();
    const nextAt = last && a.role !== "admin" ? last.created_at + OWNER_PUSH_WEEK : 0;
    if (req.method === "DELETE" && second) {
      await env.DB.prepare("DELETE FROM owner_push_schedules WHERE id = ? AND admin_id = ?").bind(Number(second), a.id).run();
      return json({ ok: true });
    }
    if (req.method === "GET") {
      const per = [];
      for (const p of owned) per.push({ slug: p.slug, name: p.name, devices: (await ownerPushAudience(env, [p.slug])).length });
      const { results: history } = await env.DB.prepare("SELECT property_slug, title, body, sent, created_at FROM owner_pushes WHERE admin_id = ? ORDER BY created_at DESC LIMIT 10").bind(a.id).all();
      const { results: scheduled } = await env.DB.prepare("SELECT id, property_slug, title, body, send_date, send_time, repeat, next_at FROM owner_push_schedules WHERE admin_id = ? ORDER BY next_at").bind(a.id).all();
      return json({ properties: per, nextAt: nextAt > Date.now() ? nextAt : 0, history, scheduled, enabled: pushEnabled(env) });
    }
    if (req.method === "POST") {
      const b = await readJson(req);
      const title = String(b.title || "").trim();
      const body = String(b.body || "").trim();
      if (!title || title.length > 80 || !body || body.length > 240) fail(400, "invalid_value");
      const p = owned.find((x) => x.slug === b.slug);
      if (!p) fail(403, "forbidden");
      if (!pushEnabled(env)) fail(409, "push_off");
      const repeat = ["weekly", "monthly", "yearly"].includes(b.repeat) ? b.repeat : "none";
      if (b.sendDate || repeat !== "none") {
        const date = String(b.sendDate || ""), time = String(b.sendTime || "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(400, "invalid_value");
        const at = bucharestMs(date, time);
        if (!(at > Date.now() - 60000) || at > Date.now() + 400 * 86400000) fail(400, "schedule_time");
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM owner_push_schedules WHERE admin_id = ?").bind(a.id).first();
        if (n.n >= 5 && a.role !== "admin") fail(409, "schedule_limit");
        await env.DB.prepare(`INSERT INTO owner_push_schedules (admin_id, property_slug, title, body, send_date, send_time, anchor_day, repeat, next_at, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(a.id, p.slug, title, body, date, time, Number(date.slice(8)), repeat, at, Date.now()).run();
        ctx.waitUntil(telegram(env, `🗓 Notificare programată de ${a.email} · ${p.name}\n${date} ${time} · ${repeat}\n${title}\n${body}`));
        return json({ scheduled: true });
      }
      if (nextAt > Date.now()) fail(429, "owner_push_wait", { nextAt });
      if (!(await ownerPushAudience(env, [p.slug])).length) fail(409, "no_audience");
      const r = await ownerPushSend(env, a.id, p.slug, title, body);
      ctx.waitUntil(telegram(env, `📣 Notificare de la proprietar (${a.email}) · ${p.name}\nTrimisă la ${r.sent} telefoane\n${title}\n${body}`));
      return json({ sent: r.sent, failed: r.failed });
    }
  }
  if (first === "push") {
    // anunturi: administratorul si contul Attitude. Doua publicuri: toti utilizatorii Green Future
    // sau doar clientii Attitude (telefoanele care au comandat la bistro din aplicatie).
    if (a.role !== "admin" && a.role !== "bistro") fail(403, "forbidden");
    const ATT = "token IN (SELECT push_token FROM orders WHERE push_token IS NOT NULL)";
    if (req.method === "GET") {
      const [all, att, own] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM push_devices").first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM push_devices WHERE ${ATT}`).first(),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM push_devices WHERE ${OWNERS_NEW}`).first(),
      ]);
      return json({ devices: all.n, attitude: att.n, ownersNew: a.role === "admin" ? own.n : 0, enabled: pushEnabled(env) });
    }
    if (req.method === "POST") {
      const b = await readJson(req);
      const title = String(b.title || "").trim();
      const body = String(b.body || "").trim();
      const link = String(b.url || "/").trim() || "/";
      if (!title || title.length > 80 || body.length > 240) fail(400, "invalid_value");
      if (!/^\/(?!\/)/.test(link) || link.length > 200) fail(400, "invalid_link");
      if (!pushEnabled(env)) fail(409, "push_off");
      // cate 40 odata (limita Workers); panoul cere urmatorul grup pana se termina
      if (b.audience === "owners_new" && a.role !== "admin") fail(403, "forbidden");
      const where = b.audience === "attitude" ? ` AND ${ATT}` : b.audience === "owners_new" ? ` AND ${OWNERS_NEW}` : "";
      const { results } = await env.DB.prepare(`SELECT token FROM push_devices WHERE token > ?${where} ORDER BY token LIMIT 40`).bind(String(b.after || "")).all();
      const r = await pushTo(env, results.map((d) => d.token), { title, body, url: link });
      return json({ ...r, next: results.length === 40 ? results[39].token : null });
    }
  }

  if (first === "properties" && !second && req.method === "POST") {
    const slug = await createListing(env, a, await readJson(req));
    ctx.waitUntil(translateListing(env, slug).catch((e) => console.error("traducere", e)));
    return json({ slug }, 201);
  }
  if (first === "photos" && second) {
    const row = await env.DB.prepare("SELECT property_slug FROM property_photos WHERE id = ?").bind(Number(second)).first();
    if (!row) fail(404, "not_found");
    await ownedProperty(env, a, row.property_slug);
    if (req.method === "DELETE") {
      await env.DB.prepare("DELETE FROM property_photos WHERE id = ?").bind(Number(second)).run();
      return json({ ok: true });
    }
    if (third === "first" && req.method === "POST") {
      await env.DB.prepare("UPDATE property_photos SET position = (SELECT MIN(position) - 1 FROM property_photos WHERE property_slug = ?) WHERE id = ?").bind(row.property_slug, Number(second)).run();
      return json({ ok: true });
    }
  }
  if (first === "properties" && second) {
    let p = await ownedProperty(env, a, second);
    if (!p.checkin_key) { await checkinKey(env, p); p = await getProperty(env, p.slug); }
    if (["listing", "photos", "submit", "approve", "unpublish"].includes(third)) return listingRoutes(req, env, ctx, a, p, third);
    // facilitatile: le scrie proprietarul, la orice apartament (si la cele cu pagina fixa, ca Studio Dandelion)
    if (third === "amenities" && req.method === "PUT") {
      const list = ((await readJson(req)).amenities || []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 100);
      await env.DB.prepare("UPDATE properties SET amenities = ? WHERE slug = ?").bind(JSON.stringify(list), p.slug).run();
      ctx.waitUntil(translateListing(env, p.slug).catch((e) => console.error("traducere", e)));
      return json({ ok: true });
    }
    // descrierea paginilor fixe (Studio Dandelion): inlocuieste textul din pagina; engleza se traduce automat
    if (third === "text" && req.method === "PUT") {
      if (p.dynamic) fail(409, "dynamic_property");
      const b = await readJson(req);
      const tagline = String(b.tagline || "").trim().slice(0, 160);
      const description = String(b.description || "").replace(/\r/g, "").trim().slice(0, 4000);
      await env.DB.prepare("UPDATE properties SET tagline = ?, description = ? WHERE slug = ?").bind(tagline || null, description || null, p.slug).run();
      ctx.waitUntil(translateListing(env, p.slug).catch((e) => console.error("traducere", e)));
      return json({ ok: true });
    }
    // informatii pentru oaspeti (Wi-Fi, acces, parcare...): pleaca pe email dupa check-in
    if (third === "guest-info" && req.method === "PUT") {
      const text = String((await readJson(req)).text || "").trim().slice(0, 6000);
      await env.DB.prepare("UPDATE properties SET guest_info = ? WHERE slug = ?").bind(text || null, p.slug).run();
      return json({ ok: true });
    }
    // regulamentul apartamentului, scris de proprietar; oaspetele il bifeaza la check-in
    if (third === "rules" && req.method === "PUT") {
      const text = String((await readJson(req)).text || "").trim().slice(0, 8000);
      // salvat neschimbat = ramane regulamentul standard (care are si varianta in engleza)
      const same = (x) => x.replace(/\s+/g, " ").trim();
      const own = text && same(text) !== same(DEFAULT_HOUSE_RULES.ro) ? text : null;
      await env.DB.prepare("UPDATE properties SET house_rules = ? WHERE slug = ?").bind(own, p.slug).run();
      return json({ ok: true });
    }
    if (!third && req.method === "GET") {
      const [rates, blocks, bookings] = await Promise.all([
        env.DB.prepare("SELECT * FROM rates WHERE property_slug = ? AND date_to > ? ORDER BY date_from").bind(p.slug, today()).all(),
        env.DB.prepare("SELECT * FROM blocks WHERE property_slug = ? AND date_to > ? ORDER BY date_from").bind(p.slug, today()).all(),
        env.DB.prepare(`SELECT code, checkin, checkout, status, guest_name FROM bookings WHERE property_slug = ? AND status IN ${ACTIVE} AND checkout > ? ORDER BY checkin`).bind(p.slug, today()).all(),
      ]);
      return json({ property: adminProperty(p, env), rates: rates.results, blocks: blocks.results, bookings: bookings.results });
    }
    if (!third && req.method === "PATCH") {
      await updateProperty(env, p, await readJson(req));
      return json({ property: adminProperty(await getProperty(env, p.slug), env) });
    }
    // golesc intervalul [dateFrom, dateTo) din perioadele cu pret sau din inchiderile manuale; ce iese din interval ramane
    if ((third === "rates-clear" || third === "unblock") && req.method === "POST") {
      const b = await readJson(req);
      if (!isDate(b.dateFrom) || !isDate(b.dateTo) || b.dateFrom >= b.dateTo) fail(400, "invalid_dates");
      await cutRange(env, third === "unblock" ? "blocks" : "rates", p.slug, b.dateFrom, b.dateTo);
      return json({ ok: true });
    }
    if (third === "rates" && req.method === "POST") {
      const b = await readJson(req);
      if (!isDate(b.dateFrom) || !isDate(b.dateTo) || b.dateFrom >= b.dateTo) fail(400, "invalid_dates");
      const price = Number(b.price);
      if (!Number.isInteger(price) || price < 1) fail(400, "invalid_value");
      const minNights = b.minNights ? Number(b.minNights) : null;
      if (minNights !== null && (!Number.isInteger(minNights) || minNights < 1 || minNights > 30)) fail(400, "invalid_value");
      await cutRange(env, "rates", p.slug, b.dateFrom, b.dateTo);
      await env.DB.prepare("INSERT INTO rates (property_slug, date_from, date_to, price, min_nights, label) VALUES (?,?,?,?,?,?)")
        .bind(p.slug, b.dateFrom, b.dateTo, price, minNights, String(b.label || "").slice(0, 60) || null).run();
      return json({ ok: true }, 201);
    }
    if (third === "blocks" && req.method === "POST") {
      const b = await readJson(req);
      if (!isDate(b.dateFrom) || !isDate(b.dateTo) || b.dateFrom >= b.dateTo) fail(400, "invalid_dates");
      const clash = await env.DB.prepare(
        `SELECT 1 FROM bookings WHERE property_slug = ? AND status IN ${ACTIVE} AND checkin < ? AND checkout > ? LIMIT 1`
      ).bind(p.slug, b.dateTo, b.dateFrom).first();
      if (clash) fail(409, "calendar_conflict");
      await env.DB.prepare("INSERT INTO blocks (property_slug, date_from, date_to, source, note) VALUES (?,?,?, 'manual', ?)")
        .bind(p.slug, b.dateFrom, b.dateTo, String(b.note || "").slice(0, 100) || null).run();
      return json({ ok: true }, 201);
    }
    if (third === "sync" && req.method === "POST") {
      const r = await syncIcal(env, p);
      return json(r);
    }
  }

  if ((first === "rates" || first === "blocks") && second && req.method === "DELETE") {
    const row = await env.DB.prepare(`SELECT * FROM ${first} WHERE id = ?`).bind(Number(second)).first();
    if (!row) fail(404, "not_found");
    await ownedProperty(env, a, row.property_slug);
    if (first === "blocks" && row.source !== "manual") fail(409, "ical_block");
    await env.DB.prepare(`DELETE FROM ${first} WHERE id = ?`).bind(row.id).run();
    return json({ ok: true });
  }
  fail(404, "not_found");
}

const blocksFree = async (env, b) => !(await env.DB.prepare(
  "SELECT 1 FROM blocks WHERE property_slug = ? AND date_from < ? AND date_to > ? LIMIT 1"
).bind(b.property_slug, b.checkout, b.checkin).first());

// ---------- calendar Booking.com / Airbnb ----------
async function syncIcal(env, p) {
  if (!p.ical_import_url) return { ok: false, error: "no_url" };
  if (p.ical_paused) return { ok: false, error: "paused" };
  try {
    const r = await fetch(p.ical_import_url, { headers: { "user-agent": "GreenFutureSinaia/1.0" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("not an iCal file");
    const horizon = addDays(today(), -1);
    const events = parseIcal(text).filter((e) => e.to > horizon);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM blocks WHERE property_slug = ? AND source = 'ical'").bind(p.slug),
      ...events.map((e) => env.DB.prepare(
        "INSERT INTO blocks (property_slug, date_from, date_to, source, note) VALUES (?,?,?, 'ical', ?)"
      ).bind(p.slug, e.from, e.to, e.summary.slice(0, 100))),
      env.DB.prepare("UPDATE properties SET ical_synced_at = ?, ical_error = NULL WHERE slug = ?").bind(Date.now(), p.slug),
    ]);
    await notifyConflicts(env, p, events);
    return { ok: true, events: events.length };
  } catch (e) {
    await env.DB.prepare("UPDATE properties SET ical_error = ? WHERE slug = ?").bind(String(e.message).slice(0, 200), p.slug).run();
    return { ok: false, error: e.message };
  }
}

// Rezervare de pe alta platforma peste una directa. O perioada inchisa cuprinsa in intregime intr-o rezervare
// confirmata e ecoul calendarului nostru (Booking o inchide dupa ce ne citeste), deci nu e conflict.
async function notifyConflicts(env, p, events) {
  const { results } = await env.DB.prepare(
    `SELECT * FROM bookings WHERE property_slug = ? AND status IN ${ACTIVE} AND conflict_notified = 0 AND checkout > ?`
  ).bind(p.slug, today()).all();
  for (const b of results) {
    const hit = events.find((e) => e.from < b.checkout && e.to > b.checkin
      && !(b.status === "confirmed" && e.from >= b.checkin && e.to <= b.checkout));
    if (!hit) continue;
    await env.DB.prepare("UPDATE bookings SET conflict_notified = 1 WHERE id = ?").bind(b.id).run();
    await mailConflict(env, p, b, hit).catch(() => {});
  }
}

async function expirePending(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM bookings WHERE status = 'pending' AND created_at < ?"
  ).bind(Date.now() - PENDING_HOURS * 3600000).all();
  for (const b of results) {
    const updated = await setStatus(env, b, "expired");
    const p = await getProperty(env, b.property_slug);
    await mailGuest(env, p, updated, "expired").catch(() => {});
    await pushTo(env, [b.push_token], guestBookingMessage(p, updated, "expired")).catch(() => {});
  }
}

// ---------- comenzi restaurant ----------
function orderCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return "CMD-" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => abc[b % abc.length]).join("");
}

// Comenzile vazute de oaspete: fara telefon, doar prenumele celui care a comandat.
const orderView = (o) => ({
  code: o.code, createdAt: o.created_at, total: o.total, discount: o.discount, status: o.status, demo: !!o.demo, apartment: o.apartment,
  by: String(o.guest_name).trim().split(/\s+/)[0], items: JSON.parse(o.items).map((i) => ({ name: i.name, qty: i.qty })),
});
// O comanda tine de rezervare daca e pentru acel apartament si a fost facuta in timpul sejurului confirmat.
async function stayOrders(env, b, p) {
  if (b.status !== "confirmed") return [];
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE apartment = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 100")
    .bind(p.name, Date.parse(`${b.checkin}T00:00:00Z`) - 10800000, Date.parse(`${b.checkout}T00:00:00Z`) + 86400000).all();
  return results.map(orderView);
}

// Numele si pretul vin din meniul de pe server, nu din browser.
async function createOrder(req, env, ctx) {
  const b = await readJson(req);
  if (b.website) return json({ code: "CMD-000000", demo: true }, 201); // capcana pentru boti
  if (b.accept !== true) fail(400, "accept_required");
  const apartment = String(b.apartment || "").trim();
  const name = String(b.name || "").trim();
  const phone = String(b.phone || "").trim();
  // apartamentul se alege din lista, deci trebuie sa existe si sa fie publicat
  if (!(await env.DB.prepare("SELECT 1 FROM properties WHERE name = ? AND status = 'published'").bind(apartment).first())) fail(400, "invalid_apartment");
  if (name.length < 2 || name.length > 100) fail(400, "invalid_name");
  if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) fail(400, "invalid_phone");
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 40) fail(400, "invalid_items");
  const lang = b.lang === "en" ? "en" : "ro";
  if (!bistroOpen(await bistroSettings(env))) fail(409, "bistro_closed");
  const menu = new Map((await env.DB.prepare("SELECT id, name_ro, price, sold_out_on FROM menu_items WHERE active = 1").all()).results.map((i) => [i.id, i]));
  const items = b.items.map((line) => {
    const item = menu.get(String(line?.id));
    const qty = Number(line?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail(400, "invalid_items");
    if (!item || item.sold_out_on === today()) fail(409, "item_unavailable");
    return { id: item.id, name: item.name_ro, price: item.price, qty };
  });
  const account = await optionalGuest(req, env);
  const deal = await guestDeal(env, account, "bistro");
  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const discount = deal ? Math.round(subtotal * deal.pct / 100) : 0;
  const total = subtotal - discount;
  await rateLimit(env, `order:${clientIp(req)}`, 5, 3600000);
  const now = Date.now();
  const demo = restaurant.demo ? 1 : 0;
  const code = orderCode();
  const note = String(b.note || "").trim().slice(0, 500);
  const ins = await env.DB.prepare(
    `INSERT INTO orders (code, apartment, guest_name, guest_phone, note, items, total, status, demo, lang, created_at, updated_at, push_token, guest_id, discount, offer_id)
     VALUES (?,?,?,?,?,?,?, 'new', ?,?,?,?,?,?,?,?)`
  ).bind(code, apartment, name, phone, note, JSON.stringify(items), total, demo, lang, now, now, validPushToken(b.pushToken), account ? account.id : null, discount, discount && deal.offerId ? deal.offerId : null).run();
  ctx.waitUntil(Promise.allSettled([
    mailOrder(env, { code, apartment, guest_name: name, guest_phone: phone, note, items, total, discount, demo }),
    pushToBistro(env, { title: "Comandă nouă la bistro", body: `Ap. ${apartment}: ${total} lei${demo ? " (test)" : ""}`, url: "/admin/" }),
    bistroTgAnnounce(env, { id: ins.meta.last_row_id, code, apartment, guest_name: name, guest_phone: phone, note, items: JSON.stringify(items), total, discount, demo, status: "new", created_at: now }),
  ]));
  return json({ code, total, discount, demo: !!demo }, 201);
}

// ---------- meniul bistroului ----------
const bistroSettings = (env) => env.DB.prepare("SELECT open_from, open_to FROM bistro_settings WHERE id = 1").first();
function bistroOpen(s) {
  if (!s?.open_from || !s?.open_to) return true;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  return s.open_from <= s.open_to ? now >= s.open_from && now < s.open_to : now >= s.open_from || now < s.open_to;
}
const MENU_ITEM = `SELECT i.*, (SELECT updated_at FROM menu_photos f WHERE f.item_id = i.id) AS photo_at FROM menu_items i`;
const menuPhoto = (i) => (i.photo_at ? `/api/menu/photos/${encodeURIComponent(i.id)}?v=${i.photo_at}` : null);
async function publicMenu(env) {
  const [cats, items, s] = await Promise.all([
    env.DB.prepare("SELECT * FROM menu_categories ORDER BY position").all(),
    env.DB.prepare(`${MENU_ITEM} WHERE i.active = 1 ORDER BY i.position`).all(),
    bistroSettings(env),
  ]);
  const now = today();
  return {
    open: bistroOpen(s), from: s?.open_from || null, to: s?.open_to || null,
    categories: cats.results.map((c) => ({
      id: c.id, ro: c.name_ro, en: c.name_en,
      items: items.results.filter((i) => i.category_id === c.id).map((i) => ({
        id: i.id, price: i.price, soldOut: i.sold_out_on === now, photo: menuPhoto(i),
        ro: { name: i.name_ro, desc: i.desc_ro, allergens: i.allergens_ro },
        en: { name: i.name_en, desc: i.desc_en, allergens: i.allergens_en },
      })),
    })).filter((c) => c.items.length),
  };
}
function cleanMenuItem(b) {
  const text = (v, max) => String(v ?? "").trim().slice(0, max) || null;
  const nameRo = text(b.nameRo, 120);
  if (!nameRo || nameRo.length < 2) fail(400, "invalid_name");
  const price = Number(b.price);
  if (!Number.isInteger(price) || price < 1 || price > 100000) fail(400, "invalid_value");
  return { nameRo, nameEn: text(b.nameEn, 120) || nameRo, descRo: text(b.descRo, 500), descEn: text(b.descEn, 500), allergensRo: text(b.allergensRo, 300), allergensEn: text(b.allergensEn, 300), price, active: b.active === false ? 0 : 1 };
}
async function moveInList(env, table, rows, id, dir) {
  const at = rows.findIndex((x) => x.id === id);
  const to = at + (dir === "up" ? -1 : 1);
  if (at < 0 || to < 0 || to >= rows.length) return;
  [rows[at], rows[to]] = [rows[to], rows[at]];
  await env.DB.batch(rows.map((x, n) => env.DB.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`).bind(n, x.id)));
}
async function menuRoutes(req, env, parts) {
  const [, kind, id, action] = parts;
  if (!kind && req.method === "GET") {
    const [cats, items, s] = await Promise.all([
      env.DB.prepare("SELECT * FROM menu_categories ORDER BY position").all(),
      env.DB.prepare(`${MENU_ITEM} ORDER BY i.position`).all(),
      bistroSettings(env),
    ]);
    const now = today();
    return json({
      settings: { from: s?.open_from || "", to: s?.open_to || "" }, open: bistroOpen(s), categories: cats.results,
      items: items.results.map(({ photo_at, sold_out_on, ...i }) => ({ ...i, soldOut: sold_out_on === now, photo: menuPhoto({ id: i.id, photo_at }) })),
    });
  }
  if (kind === "settings" && req.method === "PATCH") {
    const b = await readJson(req);
    const time = (v) => { const t = String(v || ""); if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail(400, "invalid_value"); return t || null; };
    const from = time(b.from), to = time(b.to);
    if (!!from !== !!to || (from && from === to)) fail(400, "invalid_hours");
    await env.DB.prepare("UPDATE bistro_settings SET open_from = ?, open_to = ? WHERE id = 1").bind(from, to).run();
    return json({ ok: true });
  }
  if (kind === "categories") {
    const list = async () => (await env.DB.prepare("SELECT id FROM menu_categories ORDER BY position").all()).results;
    if (!id && req.method === "POST") {
      const b = await readJson(req);
      const ro = String(b.nameRo || "").trim().slice(0, 80);
      if (ro.length < 2) fail(400, "invalid_name");
      const newId = `c-${randomHex(5)}`;
      await env.DB.prepare("INSERT INTO menu_categories (id, position, name_ro, name_en) VALUES (?, (SELECT COALESCE(MAX(position), -1) + 1 FROM menu_categories), ?, ?)")
        .bind(newId, ro, String(b.nameEn || "").trim().slice(0, 80) || ro).run();
      return json({ id: newId }, 201);
    }
    if (!(await env.DB.prepare("SELECT 1 FROM menu_categories WHERE id = ?").bind(id).first())) fail(404, "not_found");
    if (action === "move" && req.method === "POST") {
      await moveInList(env, "menu_categories", await list(), id, (await readJson(req)).dir);
      return json({ ok: true });
    }
    if (req.method === "PATCH") {
      const b = await readJson(req);
      const ro = String(b.nameRo || "").trim().slice(0, 80);
      if (ro.length < 2) fail(400, "invalid_name");
      await env.DB.prepare("UPDATE menu_categories SET name_ro = ?, name_en = ? WHERE id = ?").bind(ro, String(b.nameEn || "").trim().slice(0, 80) || ro, id).run();
      return json({ ok: true });
    }
    if (req.method === "DELETE") {
      if (await env.DB.prepare("SELECT 1 FROM menu_items WHERE category_id = ? LIMIT 1").bind(id).first()) fail(409, "category_not_empty");
      await env.DB.prepare("DELETE FROM menu_categories WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
  }
  if (kind === "items") {
    const category = async (c) => { if (!(await env.DB.prepare("SELECT 1 FROM menu_categories WHERE id = ?").bind(String(c)).first())) fail(400, "invalid_value"); return String(c); };
    if (!id && req.method === "POST") {
      const b = await readJson(req);
      const i = cleanMenuItem(b);
      const cat = await category(b.categoryId);
      const newId = `m-${randomHex(6)}`;
      await env.DB.prepare(
        `INSERT INTO menu_items (id, category_id, position, price, name_ro, name_en, desc_ro, desc_en, allergens_ro, allergens_en, active)
         VALUES (?1, ?2, (SELECT COALESCE(MAX(position), -1) + 1 FROM menu_items WHERE category_id = ?2), ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
      ).bind(newId, cat, i.price, i.nameRo, i.nameEn, i.descRo, i.descEn, i.allergensRo, i.allergensEn, i.active).run();
      return json({ id: newId }, 201);
    }
    const row = await env.DB.prepare("SELECT id, category_id FROM menu_items WHERE id = ?").bind(id).first();
    if (!row) fail(404, "not_found");
    if (action === "soldout" && req.method === "POST") {
      await env.DB.prepare("UPDATE menu_items SET sold_out_on = ? WHERE id = ?").bind((await readJson(req)).on ? today() : null, id).run();
      return json({ ok: true });
    }
    if (action === "move" && req.method === "POST") {
      const rows = (await env.DB.prepare("SELECT id FROM menu_items WHERE category_id = ? ORDER BY position").bind(row.category_id).all()).results;
      await moveInList(env, "menu_items", rows, id, (await readJson(req)).dir);
      return json({ ok: true });
    }
    if (action === "photo" && req.method === "POST") {
      const data = new Uint8Array(await req.arrayBuffer());
      if (data.length > MAX_PHOTO_BYTES) fail(413, "photo_too_large");
      if (data.length < 500 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) fail(400, "invalid_photo");
      await env.DB.prepare("INSERT INTO menu_photos (item_id, data, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(item_id) DO UPDATE SET data = ?2, updated_at = ?3").bind(id, data, Date.now()).run();
      return json({ ok: true });
    }
    if (action === "photo" && req.method === "DELETE") {
      await env.DB.prepare("DELETE FROM menu_photos WHERE item_id = ?").bind(id).run();
      return json({ ok: true });
    }
    if (!action && req.method === "PATCH") {
      const b = await readJson(req);
      const i = cleanMenuItem(b);
      const cat = await category(b.categoryId);
      await env.DB.prepare(
        "UPDATE menu_items SET category_id = ?, price = ?, name_ro = ?, name_en = ?, desc_ro = ?, desc_en = ?, allergens_ro = ?, allergens_en = ?, active = ? WHERE id = ?"
      ).bind(cat, i.price, i.nameRo, i.nameEn, i.descRo, i.descEn, i.allergensRo, i.allergensEn, i.active, id).run();
      return json({ ok: true });
    }
    if (!action && req.method === "DELETE") {
      await env.DB.batch([env.DB.prepare("DELETE FROM menu_photos WHERE item_id = ?").bind(id), env.DB.prepare("DELETE FROM menu_items WHERE id = ?").bind(id)]);
      return json({ ok: true });
    }
  }
  fail(404, "not_found");
}

// anunt pe Telegram (botul Anunturi1977_bot); fara secrete nu face nimic
async function telegram(env, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  try {
    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    });
  } catch (e) { console.error("telegram", e); }
}

// ---------- SEO pentru apartamentele adaugate din panou ----------
const aptPath = (slug, lang) => `${lang === "en" ? "/en/apartment/" : "/apartament/"}?p=${encodeURIComponent(slug)}`;
// sitemap-ul fix (din Eleventy) + toate apartamentele publicate din panou
async function seoSitemap(req, env) {
  const base = await env.ASSETS.fetch(new Request(new URL("/sitemap.xml", req.url)));
  let xml = await base.text();
  try {
    const { results } = await env.DB.prepare("SELECT slug FROM properties WHERE status = 'published' AND dynamic = 1 AND slug NOT LIKE 'test-%' ORDER BY name").all();
    const esc = (s) => s.replace(/&/g, "&amp;");
    const extra = results.flatMap((p) => ["ro", "en"].map((l) => `  <url><loc>${esc(env.SITE_URL + aptPath(p.slug, l))}</loc></url>`)).join("\n");
    if (extra) xml = xml.replace("</urlset>", `${extra}\n</urlset>`);
  } catch (e) { console.error("sitemap", e); }
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
// pagina unui apartament din panou: titlu, descriere si adresa canonica proprii, indexabila doar daca e publicat
async function seoApartment(req, env, url) {
  const page = await env.ASSETS.fetch(new Request(new URL(url.pathname, req.url), { headers: req.headers }));
  const p = await getProperty(env, String(url.searchParams.get("p")));
  if (!page.ok || !p || !p.dynamic || p.status !== "published") return page;
  if (p.slug.startsWith("test-")) { const r = new Response(page.body, page); r.headers.set("X-Robots-Tag", "noindex, nofollow"); return r; }
  const lang = url.pathname.startsWith("/en/") ? "en" : "ro";
  const tx = listingText(p, lang);
  const title = lang === "en" ? `${p.name} – accommodation in Sinaia with pool | Green Future Sinaia` : `${p.name} – cazare în Sinaia cu piscină | Green Future Sinaia`;
  const en = lang === "en";
  const extra = [en ? `${p.capacity} guests` : `${p.capacity} persoane`, p.base_price ? (en ? `from ${p.base_price} lei/night` : `de la ${p.base_price} lei/noapte`) : "",
    en ? "pool, saunas and gym in the complex" : "piscină, saune și sală în complex"].filter(Boolean).join(" · ");
  const firstLine = (tx.tagline || tx.description || "").replace(/\s+/g, " ").trim();
  const tail = ` ${extra}.`;
  const fit = (t, max) => t.length <= max ? t : t.slice(0, max - 1).replace(/\s\S*$/, "").replace(/[\s,;:–—-]+$/, "") + "…";
  const end = (t) => t ? `${t}${/[.!?…]$/.test(t) ? "" : "."}` : "";
  let desc = end(fit(firstLine, 159 - tail.length)) + tail;
  if (!firstLine) desc = (en ? "Apartment in Green Future Sinaia." : "Apartament în Green Future Sinaia.") + tail;
  const pads = en ? [" Green Future Sinaia, Str. Walter Mărăcineanu 20.", " Book directly, no commission.", " In Green Future Sinaia.", " Direct booking.", " Sinaia."] : [" Green Future Sinaia, Str. Walter Mărăcineanu 20.", " Rezervare directă, fără comision.", " În Green Future Sinaia.", " Rezervare directă.", " Sinaia."];
  for (const pad of pads) if (desc.length < 150 && desc.length + pad.length <= 160) desc += pad;
  const canon = env.SITE_URL + aptPath(p.slug, lang);
  const photos = await photoIds(env, p.slug);
  const photo = photos[0];
  const setAttr = (attr, value) => ({ element(e) { e.setAttribute(attr, value); } });
  const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const paras = (s) => String(s || "").split(/\n+/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${h(x)}</p>`).join("");
  const unhide = { element(e) { e.removeAttribute("hidden"); } };
  // continutul se trimite direct in pagina, ca sa-l vada si robotii fara JavaScript (ChatGPT, Bing, Google); scriptul il reface la fel
  const amen = withComplex(tx.amenities, lang).map((a) => `<span><span class="ck">✓</span>${h(a)}</span>`).join("");
  const bk = bookingOf(p);
  const ld = {
    "@context": "https://schema.org", "@type": "LodgingBusiness", name: p.name, url: canon,
    description: (tx.description || tx.tagline || "").replace(/\s+/g, " ").trim().slice(0, 900),
    image: photos.slice(0, 6).map((id) => env.SITE_URL + photoUrl(id)),
    address: { "@type": "PostalAddress", streetAddress: "Str. Walter Mărăcineanu nr. 20", addressLocality: "Sinaia", addressRegion: "Prahova", addressCountry: "RO" },
    containedInPlace: { "@type": "LodgingBusiness", name: "Green Future Sinaia", url: env.SITE_URL + "/" },
    amenityFeature: withComplex(tx.amenities, lang).slice(0, 30).map((a) => ({ "@type": "LocationFeatureSpecification", name: a, value: true })),
    ...(p.base_price ? { priceRange: en ? `from ${p.base_price} RON per night` : `de la ${p.base_price} lei / noapte` } : {}),
    // fara nota si recenziile de pe Booking: Google nu accepta recenzii luate de pe alte site-uri (risc de penalizare)
  };
  // firimituri pentru Google: Acasa > Apartamente > numele apartamentului
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: en ? "Home" : "Acasă", item: env.SITE_URL + (en ? "/en/" : "/") },
    { "@type": "ListItem", position: 2, name: en ? "Apartments" : "Apartamente", item: env.SITE_URL + (en ? "/en/#apartamente" : "/#apartamente") },
    { "@type": "ListItem", position: 3, name: p.name, item: canon },
  ] };
  ld.containedInPlace = { "@type": "LodgingBusiness", "@id": env.SITE_URL + "/#complex", name: "Green Future Sinaia", url: env.SITE_URL + "/" };
  ld.geo = { "@type": "GeoCoordinates", latitude: 45.3297259, longitude: 25.5608087 };
  const ldJson = JSON.stringify([ld, crumbs]).replace(/</g, "\\u003c");
  return new HTMLRewriter()
    .on('meta[name="robots"]', { element(e) { e.remove(); } })
    .on("title", { element(e) { e.setInnerContent(title); } })
    .on('meta[name="description"]', setAttr("content", desc))
    .on('meta[property="og:title"]', setAttr("content", title))
    .on('meta[property="og:description"]', setAttr("content", desc))
    .on('meta[property="og:url"]', setAttr("content", canon))
    .on('meta[property="og:image"]', photo ? setAttr("content", env.SITE_URL + photoUrl(photo)) : {})
    .on('link[rel="canonical"]', setAttr("href", canon))
    .on('link[hreflang="ro"]', setAttr("href", env.SITE_URL + aptPath(p.slug, "ro")))
    .on('link[hreflang="en"]', setAttr("href", env.SITE_URL + aptPath(p.slug, "en")))
    .on('link[hreflang="x-default"]', setAttr("href", env.SITE_URL + aptPath(p.slug, "ro")))
    .on("head", { element(e) { e.append(`<script type="application/ld+json">${ldJson}</script>`, { html: true }); } })
    .on("main[data-apartment]", unhide)
    .on("#ap-name", { element(e) { e.setInnerContent(p.name); } })
    .on("#ap-sub", { element(e) { e.setInnerContent([en ? `${p.capacity} guests` : `${p.capacity} persoane`, tx.roomType].filter(Boolean).join(" · ")); } })
    .on("#ap-tagline", { element(e) { e.setInnerContent(tx.tagline || ""); } })
    .on("#ap-price", p.base_price ? { element(e) { e.setInnerContent(en ? `From ${p.base_price} lei / night` : `De la ${p.base_price} lei / noapte`); e.removeAttribute("hidden"); } } : {})
    .on("#dotari", amen ? { element(e) { e.setInnerContent(amen, { html: true }); e.removeAttribute("hidden"); } } : {})
    .on("#ap-desc", tx.description ? { element(e) { e.setInnerContent(paras(tx.description), { html: true }); } } : {})
    .on("#despre", tx.description ? unhide : {})
    .transform(page);
}

// rezumat pentru asistentii AI (ChatGPT, Perplexity etc.), cu toate apartamentele publicate
async function llmsTxt(env) {
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT * FROM properties WHERE status = 'published' AND dynamic = 1 AND slug NOT LIKE 'test-%' ORDER BY name").all()).results; } catch {}
  const S = env.SITE_URL;
  const apts = rows.map((p) => {
    const tx = listingText(p, "ro");
    const bk = bookingOf(p);
    const bits = [`${p.capacity} persoane`, p.base_price ? `de la ${p.base_price} lei/noapte` : "", bk ? `nota ${bk.score}/10 din ${bk.count} recenzii pe ${bk.source}` : ""].filter(Boolean).join(", ");
    return `- [${p.name}](${S}${aptPath(p.slug, "ro")}): ${bits}. ${(tx.tagline || "").replace(/\s+/g, " ").trim()}`;
  }).join("\n");
  let extra = "";
  try { const r = await env.ASSETS.fetch(new Request(S + "/llms-extra.txt")); if (r.ok) extra = "\n" + (await r.text()).trim() + "\n"; } catch {}
  const body = `# Green Future Sinaia

> Aparthotel în Sinaia (Str. Walter Mărăcineanu nr. 20, județul Prahova, România), la poalele munților Bucegi. Apartamente în regim hotelier ale mai multor proprietari, rezervabile direct pe site, fără comision. În complex: piscină interioară, saune, duș de gheață, sală de forță și bistro (accesul la wellness se plătește separat de cazare).

## Rezervare și contact
- Rezervări directe: ${S}/#apartamente (plata se face direct proprietarului, prin transfer bancar sau Revolut)
- Check-in online cu 2 zile înainte de sosire; check-in de obicei de la 15:00
- Email: rezervari@greenfuturesinaia.com
- Aplicația Green Future: App Store (https://apps.apple.com/us/app/green-future-sinaia/id6831655414) și Google Play (https://play.google.com/store/apps/details?id=com.greenfuturesinaia.app)

## Apartamente
${apts}

## Facilități în complex
- [Piscină, saune și sală de forță](${S}/abonamente/)
- [Bistro](${S}/restaurant/)

${extra}
## English
- [English version of the site](${S}/en/)
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

// prima pagina: lista tuturor apartamentelor publicate, ca linkuri simple in HTML (robotii nu ruleaza JavaScript)
async function seoHome(req, env, url) {
  const page = await env.ASSETS.fetch(req);
  if (!page.ok || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  const en = url.pathname.startsWith("/en/");
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT * FROM properties WHERE status = 'published' AND dynamic = 1 ORDER BY name").all()).results; } catch { return page; }
  if (!rows.length) return page;
  const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const items = rows.map((p) => {
    const tx = listingText(p, en ? "en" : "ro");
    const info = [en ? `${p.capacity} guests` : `${p.capacity} persoane`, p.base_price ? (en ? `from ${p.base_price} lei/night` : `de la ${p.base_price} lei/noapte`) : ""].filter(Boolean).join(", ");
    return `<li><a href="${h(aptPath(p.slug, en ? "en" : "ro"))}">${h(p.name)}</a> <small>${h(info)}${tx.tagline ? ` · ${h(tx.tagline)}` : ""}</small></li>`;
  }).join("");
  const block = `<nav class="apt-index" aria-label="${en ? "All apartments" : "Toate apartamentele"}"><h3>${en ? "All apartments in Green Future Sinaia" : "Toate apartamentele din Green Future Sinaia"}</h3><ul>${items}</ul></nav>`;
  return new HTMLRewriter().on("#apartamente .apts", { element(e) { e.after(block, { html: true }); } }).transform(page);
}

// ---------- traducerea automata in engleza a textelor apartamentelor ----------
const TRANSLATE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const listingSource = (p) => ({ roomType: p.room_type || "", tagline: p.tagline || "", description: p.description || "", story: p.story || "", amenities: JSON.parse(p.amenities || "[]") });
async function translateListing(env, slug) {
  if (!env.AI) return;
  const p = await getProperty(env, slug);
  if (!p) return;
  const src = listingSource(p);
  const stamp = await sha256(JSON.stringify(src));
  const old = (() => { try { return JSON.parse(p.text_en || "null"); } catch { return null; } })();
  if (old?.src === stamp) return; // textul nu s-a schimbat
  const prompt = `Translate this Romanian holiday-apartment listing into natural, warm, fluent English for tourists. Keep the meaning, keep line breaks, do not add anything. Answer ONLY with JSON having exactly these keys: roomType (string), tagline (string), description (string), story (string), amenities (array of strings, same order and count). Empty strings stay empty.\n\n${JSON.stringify(src)}`;
  const r = await env.AI.run(TRANSLATE_MODEL, { messages: [{ role: "user", content: prompt }], max_tokens: 3000, temperature: 0.2 });
  const text = typeof r?.response === "string" ? r.response : JSON.stringify(r?.response || "");
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("traducere fara JSON");
  const t = JSON.parse(m[0]);
  const str = (v, max) => String(v || "").trim().slice(0, max);
  const en = {
    roomType: src.roomType ? str(t.roomType, 60) : "", tagline: src.tagline ? str(t.tagline, 160) : "",
    description: src.description ? str(t.description, 6000) : "", story: src.story ? str(t.story, 2000) : "",
    amenities: Array.isArray(t.amenities) && t.amenities.length === src.amenities.length ? t.amenities.map((a) => str(a, 80)) : src.amenities,
    src: stamp,
  };
  await env.DB.prepare("UPDATE properties SET text_en = ? WHERE slug = ?").bind(JSON.stringify(en), slug).run();
}
// textele pentru pagina in engleza; ce nu s-a tradus inca ramane in romana
// facilitatile complexului apar la toate apartamentele, chiar daca proprietarul nu le-a scris
const COMPLEX_AMEN = {
  ro: [[/piscin/i, "Piscină interioară (contra cost)"], [/(^|\s)spa(\s|:|,|$)|saun|jacuzzi|hidromasaj/i, "Spa: saune și duș de gheață (contra cost)"], [/fitness|sal[aă] de for/i, "Sală de fitness (contra cost)"], [/schi|\bski/i, "Boxă de schiuri"], [/bagaj/i, "Depozit de bagaje"]],
  en: [[/pool/i, "Indoor pool (extra fee)"], [/(^|\s)spa(\s|:|,|$)|sauna|jacuzzi|hot tub|hydromassage/i, "Spa: saunas and ice shower (extra fee)"], [/fitness|gym/i, "Fitness room (extra fee)"], [/\bski/i, "Ski storage room"], [/luggage|baggage/i, "Luggage storage"]],
};
function withComplex(list, lang) {
  const out = [...(list || [])];
  for (const [re, label] of COMPLEX_AMEN[lang]) if (!out.some((a) => re.test(a))) out.push(label);
  return out;
}
function listingText(p, lang) {
  const ro = listingSource(p);
  if (lang !== "en") return ro;
  let en = null;
  try { en = JSON.parse(p.text_en || "null"); } catch {}
  if (!en) return ro;
  return { roomType: en.roomType || ro.roomType, tagline: en.tagline || ro.tagline, description: en.description || ro.description, story: en.story || ro.story, amenities: en.amenities?.length ? en.amenities : ro.amenities };
}

// ---------- notarea oaspetilor de catre gazde ----------
const phoneKey = (s) => { const d = String(s || "").replace(/\D/g, ""); return d.length >= 9 ? d.slice(-9) : null; };
const emailKey = (s) => { const e = String(s || "").trim().toLowerCase(); return e.includes("@") ? e : null; };
// istoricul unui oaspete, de la toate gazdele: doar medii si numar, fara notele scrise
async function guestHistory(env, email, phone) {
  const e = emailKey(email), ph = phoneKey(phone);
  if (!e && !ph) return null;
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS n, COUNT(DISTINCT admin_id) AS hosts, AVG(communication) AS communication, AVG(cleanliness) AS cleanliness, AVG(rules) AS rules, SUM(again) AS again
     FROM guest_ratings WHERE (?1 IS NOT NULL AND guest_email = ?1) OR (?2 IS NOT NULL AND guest_phone = ?2)`
  ).bind(e, ph).first();
  if (!r || !r.n) return { n: 0 };
  const one = (x) => Math.round(x * 10) / 10;
  return { n: r.n, hosts: r.hosts, communication: one(r.communication), cleanliness: one(r.cleanliness), rules: one(r.rules), again: r.again };
}
async function ratingRoutes(req, env, a) {
  if (req.method !== "POST") fail(405, "method_not_allowed");
  const b = await readJson(req);
  const score = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 5) fail(400, "invalid_value"); return n; };
  const s = { communication: score(b.communication), cleanliness: score(b.cleanliness), rules: score(b.rules), again: b.again ? 1 : 0, note: String(b.note || "").trim().slice(0, 1000) || null };
  let src;
  if (b.bookingId) {
    const bk = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(Number(b.bookingId)).first();
    if (!bk) fail(404, "not_found");
    if (bk.status !== "confirmed") fail(409, "not_rateable");
    src = { col: "booking_id", id: bk.id, slug: bk.property_slug, name: bk.guest_name, email: bk.guest_email, phone: bk.guest_phone, checkin: bk.checkin };
  } else if (b.checkinId) {
    const c = await env.DB.prepare("SELECT * FROM checkins WHERE id = ?").bind(Number(b.checkinId)).first();
    if (!c) fail(404, "not_found");
    src = { col: "checkin_id", id: c.id, slug: c.property_slug, name: c.guest_name, email: null, phone: c.guest_phone, checkin: c.checkin };
  } else fail(400, "invalid_value");
  await ownedProperty(env, a, src.slug);
  if (src.checkin > today()) fail(409, "too_early"); // se noteaza doar dupa sosire
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO guest_ratings (${src.col}, property_slug, admin_id, guest_name, guest_email, guest_phone, communication, cleanliness, rules, again, note, created_at, updated_at)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?12)
     ON CONFLICT(${src.col}) DO UPDATE SET admin_id=?3, communication=?7, cleanliness=?8, rules=?9, again=?10, note=?11, updated_at=?12`
  ).bind(src.id, src.slug, a.id, src.name, emailKey(src.email), phoneKey(src.phone), s.communication, s.cleanliness, s.rules, s.again, s.note, now).run();
  return json({ ok: true });
}
// nota data de gazda curenta (cu nota scrisa, care e a ei) + istoricul de la toate gazdele
async function withRatings(env, a, rows, col, emailOf, phoneOf, needHistory = () => true) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const { results: mine } = await env.DB.prepare(`SELECT * FROM guest_ratings WHERE ${col} IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  return Promise.all(rows.map(async (r) => {
    const m = mine.find((x) => x[col] === r.id);
    return { ...r, rating: m ? { communication: m.communication, cleanliness: m.cleanliness, rules: m.rules, again: m.again, note: m.admin_id === a.id || a.role === "admin" ? m.note : null } : null,
      history: needHistory(r) ? await guestHistory(env, emailOf(r), phoneOf(r)) : null };
  }));
}

// ---------- abonamente piscina si sala (le editeaza contul Attitude din panou) ----------
// Pana la prima salvare din panou se folosesc preturile din src/_data/passes.json.
function passesFromDefault() {
  const d = passesDefault;
  return {
    groups: d.groups.map((g) => ({
      id: g.id, desc_ro: g.ro.desc, desc_en: g.en.desc, status_ro: g.ro.status || "", status_en: g.en.status || "",
      plans: g.plans.map((p) => ({ id: p.id, adult: p.adult, other: p.other, featured: !!p.featured, second: p.second || "", name_ro: p.ro.name, name_en: p.en.name, period_ro: p.ro.period, period_en: p.en.period })),
    })),
    extras: d.extras.map((e) => ({ price: e.price, ro: e.ro, en: e.en })),
  };
}
async function loadPasses(env) {
  const v = await siteText(env, "passes");
  if (v) { try { return JSON.parse(v); } catch {} }
  return passesFromDefault();
}
function cleanPasses(b) {
  const str = (v, max) => String(v ?? "").trim().slice(0, max);
  const price = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 100000) fail(400, "invalid_value"); return n; };
  const groupIds = passesDefault.groups.map((g) => g.id);
  const groups = (Array.isArray(b.groups) ? b.groups : []).filter((g) => groupIds.includes(g.id)).map((g) => ({
    id: g.id, desc_ro: str(g.desc_ro, 400), desc_en: str(g.desc_en, 400), status_ro: str(g.status_ro, 200), status_en: str(g.status_en, 200),
    plans: (Array.isArray(g.plans) ? g.plans : []).slice(0, 20).map((p, i) => {
      const name_ro = str(p.name_ro, 80);
      if (!name_ro) fail(400, "invalid_name");
      return { id: str(p.id, 40) || `${g.id}-${i}`, adult: price(p.adult), other: price(p.other), featured: !!p.featured, second: ["children", "students"].includes(p.second) ? p.second : "",
        name_ro, name_en: str(p.name_en, 80) || name_ro, period_ro: str(p.period_ro, 80), period_en: str(p.period_en, 80) || str(p.period_ro, 80) };
    }),
  }));
  if (groups.length !== groupIds.length) fail(400, "invalid_value");
  const extras = (Array.isArray(b.extras) ? b.extras : []).slice(0, 30).map((e) => {
    const ro = str(e.ro, 80);
    if (!ro) fail(400, "invalid_name");
    return { price: price(e.price), ro, en: str(e.en, 80) || ro };
  });
  return { groups, extras };
}

// ---------- programari online la piscina si spa ----------
// Ziua e impartita in intervale egale (ex. 10:00-12:00), fiecare cu un numar de locuri.
// Locul se ocupa in aceeasi instructiune SQL care verifica capacitatea, ca doua programari sa nu depaseasca limita.
// openMon: ora de deschidere lunea (gol = ca in restul zilelor); closed: zile fara programari, "LL-ZZ" in fiecare an sau "AAAA-LL-ZZ"
const SPA_DEFAULT = { enabled: true, open: "09:00", close: "21:00", openMon: "10:00", closed: ["12-25", "01-01"], length: 120, capacity: 10, maxPeople: 6, days: 30, note_ro: "", note_en: "" };
const isMonday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay() === 1;
const spaClosedDay = (s, day) => (s.closed || []).some((c) => c === day || c === day.slice(5));
const toMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const toTime = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
async function loadSpa(env) {
  const v = await siteText(env, "spa_schedule");
  try { return { ...SPA_DEFAULT, ...(v ? JSON.parse(v) : {}) }; } catch { return { ...SPA_DEFAULT }; }
}
function cleanSpa(b) {
  const t = (v) => { const s = String(v || ""); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) fail(400, "invalid_hours"); return s; };
  const int = (v, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) fail(400, "invalid_value"); return n; };
  const s = { enabled: !!b.enabled, open: t(b.open), close: t(b.close), length: int(b.length, 15, 600), capacity: int(b.capacity, 1, 200),
    maxPeople: int(b.maxPeople, 1, 50), days: int(b.days, 1, 365), note_ro: String(b.note_ro || "").trim().slice(0, 300), note_en: String(b.note_en || "").trim().slice(0, 300) };
  s.openMon = b.openMon ? t(b.openMon) : "";
  // zilele inchise: "25.12", "25 decembrie" nu; acceptam ZZ.LL sau ZZ.LL.AAAA, separate prin virgula sau rand nou
  const raw = Array.isArray(b.closed) ? b.closed : String(b.closed || "").split(/[,;\n]+/);
  s.closed = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean).map((x) => {
    let m = x.match(/^(\d{1,2})[.\/-](\d{1,2})(?:[.\/-](\d{4}))?$/);
    if (m) { const d = m[1].padStart(2, "0"), mo = m[2].padStart(2, "0"); return m[3] ? `${m[3]}-${mo}-${d}` : `${mo}-${d}`; }
    m = x.match(/^(\d{4}-)?(\d{2})-(\d{2})$/);
    if (m) return x;
    fail(400, "invalid_closed");
  }))].slice(0, 60);
  for (const o of [s.open, s.openMon].filter(Boolean)) if (toMin(o) + s.length > toMin(s.close) && toMin(o) + 60 > toMin(s.close)) fail(400, "invalid_hours");
  return s;
}
// intervalele unei zile; lunea poate incepe mai tarziu. Ultimul interval poate fi mai scurt (cel putin o ora), pana la inchidere.
function spaSlots(s, day) {
  const out = [];
  const open = day && isMonday(day) && s.openMon ? s.openMon : s.open;
  const close = toMin(s.close);
  for (let m = toMin(open); m < close; m += s.length) {
    const end = Math.min(m + s.length, close);
    if (end - m < Math.min(60, s.length)) break;
    out.push({ time: toTime(m), end: toTime(end) });
  }
  return out;
}
const nowMinutes = () => toMin(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()));
function spaDayOk(s, day) {
  const t = today();
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= t && day <= addDays(t, s.days) && !spaClosedDay(s, day);
}
async function spaDay(env, s, day) {
  const { results } = await env.DB.prepare("SELECT slot, SUM(people) n FROM spa_bookings WHERE day = ? AND area = 'spa' AND status IN ('pending','confirmed') GROUP BY slot").bind(day).all();
  const taken = new Map(results.map((r) => [r.slot, r.n]));
  const past = day === today() ? nowMinutes() : -1;
  return spaSlots(s, day).filter((x) => toMin(x.time) > past).map((x) => ({ ...x, free: Math.max(0, s.capacity - (taken.get(x.time) || 0)) }));
}
function spaCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return "SPA-" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => abc[b % abc.length]).join("");
}
async function spaRoutes(req, env, ctx, url, parts) {
  const s = await loadSpa(env);
  const [, second] = parts;
  if (!second && req.method === "GET") {
    const day = url.searchParams.get("day") || today();
    const pub = { enabled: s.enabled, open: s.open, openMon: s.openMon, close: s.close, closed: s.closed, length: s.length, maxPeople: s.maxPeople, days: s.days, today: today(), note_ro: s.note_ro, note_en: s.note_en };
    if (!s.enabled) return json(pub);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && spaClosedDay(s, day)) return json({ ...pub, day, closedDay: true, slots: [] });
    if (!spaDayOk(s, day)) fail(400, "invalid_dates");
    return json({ ...pub, day, slots: await spaDay(env, s, day) });
  }
  if (second === "book" && req.method === "POST") {
    const b = await readJson(req);
    if (b.website) return json({ code: "SPA-000000", demo: true }, 201); // capcana pentru boti
    if (!s.enabled) fail(409, "spa_closed");
    const day = String(b.day || "");
    const slot = spaSlots(s, day).find((x) => x.time === String(b.time || ""));
    const people = Number(b.people);
    const name = String(b.name || "").trim();
    const phone = String(b.phone || "").trim();
    const email = String(b.email || "").trim().toLowerCase();
    const lang = b.lang === "en" ? "en" : "ro";
    if (!spaDayOk(s, day) || !slot || (day === today() && toMin(slot.time) <= nowMinutes())) fail(400, "invalid_dates");
    if (!Number.isInteger(people) || people < 1 || people > s.maxPeople) fail(400, "invalid_guests");
    if (name.length < 2 || name.length > 100) fail(400, "invalid_name");
    if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) fail(400, "invalid_phone");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) fail(400, "invalid_email");
    await rateLimit(env, `spa:${clientIp(req)}`, 6, 3600000);
    const now = Date.now();
    const code = spaCode();
    const token = randomHex(16);
    const note = String(b.note || "").trim().slice(0, 300);
    const r = await env.DB.prepare(
      `INSERT INTO spa_bookings (code, token, day, slot, people, name, phone, email, note, lang, status, area, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pending', 'spa', ?11, ?11
       WHERE (SELECT COALESCE(SUM(people), 0) FROM spa_bookings WHERE day = ?3 AND slot = ?4 AND area = 'spa' AND status IN ('pending','confirmed')) + ?5 <= ?12`
    ).bind(code, token, day, slot.time, people, name, phone, email, note, lang, now, s.capacity).run();
    if (!r.meta.changes) fail(409, "spa_full");
    const sb = { id: r.meta.last_row_id, code, token, day, slot: slot.time, end: slot.end, people, name, phone, email, note, lang, area: "spa", status: "pending" };
    const when = `${day} ${slot.time}-${slot.end}`;
    ctx.waitUntil(Promise.allSettled([
      mailSpa(env, sb, "requested"),
      mailSpaStaff(env, sb, "booked"),
      pushToBistro(env, { title: "Programare spa de confirmat", body: `${when}, ${people} pers., ${name}`, url: "/admin/" }),
      // botul piscinei, daca e legat; altfel anuntul vechi
      spaTgAnnounce(env, sb).then((sent) => sent || telegram(env, `Programare spa de confirmat: ${when}, ${people} pers., ${name}, ${phone} (${code})`)),
    ]));
    return json({ code, token, status: "pending", day, time: slot.time, end: slot.end, people }, 201);
  }
  // sala de fitness: pe zi, se confirma direct; plata cu cardul e inca inactiva, deci doar cash
  if (second === "gym" && req.method === "POST") {
    const b = await readJson(req);
    if (b.website) return json({ code: "SPA-000000", demo: true }, 201);
    const day = String(b.day || "");
    const people = Number(b.people);
    const name = String(b.name || "").trim();
    const phone = String(b.phone || "").trim();
    const email = String(b.email || "").trim().toLowerCase();
    const lang = b.lang === "en" ? "en" : "ro";
    if (!(/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today() && day <= addDays(today(), 60))) fail(400, "invalid_dates");
    if (spaClosedDay(s, day)) fail(400, "closed_day");
    if (!Number.isInteger(people) || people < 1 || people > 6) fail(400, "invalid_guests");
    if (name.length < 2 || name.length > 100) fail(400, "invalid_name");
    if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) fail(400, "invalid_phone");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) fail(400, "invalid_email");
    if (b.pay !== "cash") fail(400, "card_soon");
    await rateLimit(env, `spa:${clientIp(req)}`, 6, 3600000);
    const now = Date.now();
    const code = spaCode();
    const token = randomHex(16);
    const note = String(b.note || "").trim().slice(0, 300);
    const gr = await env.DB.prepare(
      `INSERT INTO spa_bookings (code, token, day, slot, people, name, phone, email, note, lang, status, area, pay_method, created_at, updated_at)
       VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, ?7, ?8, ?9, 'confirmed', 'gym', 'cash', ?10, ?10)`
    ).bind(code, token, day, people, name, phone, email, note, lang, now).run();
    const sb = { id: gr.meta.last_row_id, code, token, day, slot: "", people, name, phone, email, note, lang, area: "gym", pay_method: "cash", status: "confirmed" };
    ctx.waitUntil(Promise.allSettled([
      mailSpa(env, sb, "booked"),
      mailSpaStaff(env, sb, "booked"),
      pushToBistro(env, { title: "Programare nouă la fitness", body: `${day}, ${people} pers., ${name}`, url: "/admin/" }),
      spaTgAnnounce(env, sb).then((sent) => sent || telegram(env, `Programare fitness: ${day}, ${people} pers., ${name}, ${phone}, cash (${code})`)),
    ]));
    return json({ code, token, status: "confirmed", day, people }, 201);
  }
  // pagina programarii: starea si alegerea platii (doar cu codul si cheia din link)
  if (second === "booking" && req.method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM spa_bookings WHERE code = ? AND token = ?").bind(url.searchParams.get("code") || "", url.searchParams.get("t") || "").first();
    if (!row) fail(404, "not_found");
    return json({ code: row.code, area: row.area, status: row.status, day: row.day, time: row.slot || null, end: row.slot ? toTime(toMin(row.slot) + s.length) : null, people: row.people, payMethod: row.pay_method || null });
  }
  if (second === "pay" && req.method === "POST") {
    const b = await readJson(req);
    const row = await env.DB.prepare("SELECT * FROM spa_bookings WHERE code = ? AND token = ?").bind(String(b.code || ""), String(b.token || "")).first();
    if (!row) fail(404, "not_found");
    if (row.status !== "confirmed") fail(409, "wrong_status");
    if (b.method !== "cash") fail(400, "card_soon");
    await env.DB.prepare("UPDATE spa_bookings SET pay_method = 'cash', updated_at = ? WHERE id = ?").bind(Date.now(), row.id).run();
    ctx.waitUntil(telegram(env, `Plata spa aleasa: cash la receptie (${row.code}, ${row.day} ${row.slot}, ${row.name})`));
    return json({ ok: true, payMethod: "cash" });
  }
  if (second === "cancel" && req.method === "POST") {
    const b = await readJson(req);
    const row = await env.DB.prepare("SELECT * FROM spa_bookings WHERE code = ? AND token = ?").bind(String(b.code || ""), String(b.token || "")).first();
    if (!row) fail(404, "not_found");
    if (row.status !== "confirmed" && row.status !== "pending") return json({ ok: true, already: true });
    await env.DB.prepare("UPDATE spa_bookings SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(Date.now(), row.id).run();
    const end = row.slot ? toTime(toMin(row.slot) + s.length) : "";
    const sb = { ...row, end };
    ctx.waitUntil(Promise.allSettled([
      mailSpa(env, sb, "cancelled"),
      mailSpaStaff(env, sb, "cancelled"),
      pushToBistro(env, { title: `Programare ${row.area === "gym" ? "fitness" : "spa"} anulată`, body: `${row.day} ${row.slot}, ${row.people} pers., ${row.name}`, url: "/admin/" }),
      spaTgOn(env)
        ? spaTgRefresh(env, { ...row, status: "cancelled" }, "anulată de oaspete").then(() => env.DB.prepare("SELECT chat_id FROM spa_tg_chats").all()).then(({ results }) => Promise.all(results.map((c) =>
            tgApi(env, "sendMessage", { chat_id: c.chat_id, text: `❌ Oaspetele a anulat: ${row.area === "gym" ? "fitness" : "spa"}, ${roDay(row.day)}${row.slot ? ` ${row.slot}` : ""}, ${row.people} pers., ${row.name} (${row.code})` }))))
        : telegram(env, `Programare ${row.area === "gym" ? "fitness" : "spa"} ANULATA de client: ${row.day} ${row.slot}, ${row.people} pers., ${row.name} (${row.code})`),
    ]));
    return json({ ok: true });
  }
  fail(404, "not_found");
}
async function spaAdminRoutes(req, env, ctx, parts) {
  const [, second, third] = parts;
  if (!second && req.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, code, day, slot, people, name, phone, email, note, status, area, pay_method FROM spa_bookings WHERE day >= ? ORDER BY day, area DESC, slot, created_at LIMIT 300"
    ).bind(today()).all();
    return json({ settings: await loadSpa(env), slots: spaSlots(await loadSpa(env)), bookings: results });
  }
  if (second === "settings" && req.method === "PUT") {
    const s = cleanSpa(await readJson(req));
    await env.DB.prepare("INSERT INTO site_texts (key, value, updated_at) VALUES ('spa_schedule', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2").bind(JSON.stringify(s), Date.now()).run();
    return json(s);
  }
  if (second && third === "move" && req.method === "POST") {
    const b = await readJson(req);
    await spaMove(env, ctx, Number(second), String(b.day || ""), String(b.time || ""), "panou");
    return json({ ok: true });
  }
  if (second && (third === "confirm" || third === "cancel") && req.method === "POST") {
    await spaSetStatus(env, ctx, Number(second), third, "panou");
    return json({ ok: true });
  }
  fail(404, "not_found");
}
// confirmare / refuz / anulare, din panou sau din botul Telegram: acelasi drum, acelasi email catre oaspete
async function spaSetStatus(env, ctx, id, action, by) {
  const row = await env.DB.prepare("SELECT * FROM spa_bookings WHERE id = ?").bind(id).first();
  if (!row) fail(404, "not_found");
  if (action === "confirm" ? row.status !== "pending" : !["pending", "confirmed"].includes(row.status)) fail(409, "wrong_status");
  const status = action === "confirm" ? "confirmed" : "cancelled";
  await env.DB.prepare("UPDATE spa_bookings SET status = ?, updated_at = ? WHERE id = ?").bind(status, Date.now(), row.id).run();
  const s = await loadSpa(env);
  const kind = action === "confirm" ? "confirmed" : row.status === "pending" ? "declined" : "cancelled_by_spa";
  ctx.waitUntil(Promise.allSettled([
    mailSpa(env, { ...row, end: row.slot ? toTime(toMin(row.slot) + s.length) : "" }, kind),
    spaTgRefresh(env, { ...row, status }, by),
  ]));
  return { ...row, status };
}

// mutare pe alta zi / alt interval: locul se verifica in aceeasi instructiune SQL, fara programarea insasi
async function spaMove(env, ctx, id, day, time, by) {
  const row = await env.DB.prepare("SELECT * FROM spa_bookings WHERE id = ?").bind(id).first();
  if (!row) fail(404, "not_found");
  if (!["pending", "confirmed"].includes(row.status)) fail(409, "wrong_status");
  const s = await loadSpa(env);
  let slot = "", end = "";
  if (row.area === "gym") {
    if (!(/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today() && day <= addDays(today(), 60)) || spaClosedDay(s, day)) fail(400, "invalid_dates");
  } else {
    const x = spaSlots(s, day).find((z) => z.time === time);
    if (!spaDayOk(s, day) || !x || (day === today() && toMin(x.time) <= nowMinutes())) fail(400, "invalid_dates");
    slot = x.time; end = x.end;
  }
  const r = await env.DB.prepare(
    `UPDATE spa_bookings SET day = ?1, slot = ?2, status = 'confirmed', updated_at = ?3 WHERE id = ?4
     AND (area = 'gym' OR (SELECT COALESCE(SUM(people), 0) FROM spa_bookings WHERE day = ?1 AND slot = ?2 AND area = 'spa' AND status IN ('pending','confirmed') AND id != ?4) + ?5 <= ?6)`
  ).bind(day, slot, Date.now(), id, row.people, s.capacity).run();
  if (!r.meta.changes) fail(409, "spa_full");
  const moved = { ...row, day, slot, end, status: "confirmed" };
  ctx.waitUntil(Promise.allSettled([mailSpa(env, moved, "moved", row), spaTgRefresh(env, moved, by ? `mutată, ${by}` : "mutată")]));
  return moved;
}

// ---------- botul Telegram al piscinei ----------
// Personalul intra cu /start <cod> (codul e secretul SPA_TG_JOIN). Fiecare programare noua la spa vine cu
// butoane Confirma / Refuza; dupa apasare, mesajul se schimba la toti cei din personal.
const tgApi = (env, method, body) => fetch(`https://api.telegram.org/bot${env.SPA_TG_TOKEN}/${method}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}).then((r) => r.json()).catch(() => null);
const spaTgOn = (env) => !!env.SPA_TG_TOKEN;
const RO_DAYS = ["duminică", "luni", "marți", "miercuri", "joi", "vineri", "sâmbătă"];
const RO_MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];
const roDay = (d) => { const x = new Date(`${d}T12:00:00Z`); return `${RO_DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${RO_MONTHS[x.getUTCMonth()]}`; };
const esc = (t) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function spaTgText(b, len, by) {
  const head = b.area === "gym" ? "🏋️ <b>Fitness</b>" : "🏊 <b>Spa</b>";
  const when = b.area === "gym" ? roDay(b.day) : `${roDay(b.day)}, ${b.slot}–${toTime(toMin(b.slot) + len)}`;
  const st = { pending: "⏳ <b>De confirmat</b>", confirmed: "✅ <b>Confirmată</b>", cancelled: "❌ <b>Anulată / refuzată</b>" }[b.status] || b.status;
  return [`${head} · ${st}${by ? ` <i>(${esc(by)})</i>` : ""}`, `📅 ${when}`, `👥 ${b.people} pers. · ${esc(b.name)}`,
    `📞 ${esc(b.phone)}`, `✉️ ${esc(b.email)}`, b.note ? `📝 ${esc(b.note)}` : "", b.pay_method ? `💳 ${b.pay_method === "cash" ? "plată la recepție" : "card"}` : "", `<code>${b.code}</code>`]
    .filter(Boolean).join("\n");
}
function spaTgKeys(b) {
  if (b.status === "pending") return { inline_keyboard: [[{ text: "✅ Confirmă", callback_data: `c:${b.id}` }, { text: "❌ Refuză", callback_data: `r:${b.id}` }]] };
  if (b.status === "confirmed") return { inline_keyboard: [[{ text: "Anulează programarea", callback_data: `x:${b.id}` }]] };
  return { inline_keyboard: [] };
}
// anunt nou catre tot personalul
async function spaTgAnnounce(env, b) {
  if (!spaTgOn(env)) return false;
  const { results } = await env.DB.prepare("SELECT chat_id FROM spa_tg_chats").all();
  const len = (await loadSpa(env)).length;
  for (const c of results) {
    const r = await tgApi(env, "sendMessage", { chat_id: c.chat_id, text: spaTgText(b, len), parse_mode: "HTML", reply_markup: spaTgKeys(b) });
    if (r?.ok) await env.DB.prepare("INSERT OR REPLACE INTO spa_tg_msgs (booking_id, chat_id, message_id) VALUES (?, ?, ?)").bind(b.id, c.chat_id, r.result.message_id).run();
  }
  return results.length > 0;
}
// dupa o schimbare (din bot, din panou sau anulata de oaspete), mesajul se actualizeaza la toti
async function spaTgRefresh(env, b, by) {
  if (!spaTgOn(env)) return;
  const { results } = await env.DB.prepare("SELECT chat_id, message_id FROM spa_tg_msgs WHERE booking_id = ?").bind(b.id).all();
  const len = (await loadSpa(env)).length;
  for (const m of results) await tgApi(env, "editMessageText", { chat_id: m.chat_id, message_id: m.message_id, text: spaTgText(b, len, by), parse_mode: "HTML", reply_markup: spaTgKeys(b) });
}
async function spaTgList(env, chat, title, where, binds) {
  const { results } = await env.DB.prepare(`SELECT * FROM spa_bookings WHERE ${where} ORDER BY day, area DESC, slot, created_at LIMIT 40`).bind(...binds).all();
  const len = (await loadSpa(env)).length;
  if (!results.length) return tgApi(env, "sendMessage", { chat_id: chat, text: `${title}: nicio programare.` });
  await tgApi(env, "sendMessage", { chat_id: chat, text: `<b>${title}</b> · ${results.length}`, parse_mode: "HTML" });
  for (const b of results) await tgApi(env, "sendMessage", { chat_id: chat, text: spaTgText(b, len), parse_mode: "HTML", reply_markup: spaTgKeys(b) });
}
const SPA_TG_MENU = { keyboard: [[{ text: "Azi" }, { text: "Mâine" }], [{ text: "De confirmat" }, { text: "Ajutor" }]], resize_keyboard: true, is_persistent: true };
// ---------- botul Telegram al bistro-ului ----------
// La fel ca botul piscinei, cu secretele BISTRO_TG_TOKEN / BISTRO_TG_SECRET / BISTRO_TG_JOIN / BISTRO_TG_DIAG.
// Comanda: noua -> Accepta (sau Refuza) -> Livrata; oaspetele primeste notificarea in aplicatie, ca din panou.
async function orderSetStatus(env, ctx, id, action, by) {
  const next = { confirm: ["new", "confirmed"], deliver: ["confirmed", "delivered"], cancel: [null, "cancelled"] }[action];
  if (!next) fail(404, "not_found");
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!o) fail(404, "not_found");
  if (next[0] ? o.status !== next[0] : !["new", "confirmed"].includes(o.status)) fail(409, "wrong_status");
  await env.DB.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").bind(next[1], Date.now(), id).run();
  const done = { ...o, status: next[1] };
  ctx.waitUntil(Promise.allSettled([pushTo(env, [o.push_token], guestOrderMessage(o, next[1])), bistroTgRefresh(env, done, by)]));
  return done;
}
const bTg = (env, method, body) => fetch(`https://api.telegram.org/bot${env.BISTRO_TG_TOKEN}/${method}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}).then((r) => r.json()).catch(() => null);
const bistroTgOn = (env) => !!env.BISTRO_TG_TOKEN;
const roTime = (ms) => new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
function orderTgText(o, by) {
  const st = { new: "🆕 <b>Comandă nouă</b>", confirmed: "👨‍🍳 <b>Acceptată, în pregătire</b>", delivered: "✅ <b>Livrată</b>", cancelled: "❌ <b>Anulată / refuzată</b>" }[o.status] || o.status;
  let items = [];
  try { items = typeof o.items === "string" ? JSON.parse(o.items) : o.items || []; } catch {}
  return [`${st}${o.demo ? " · <i>TEST</i>" : ""}${by ? ` <i>(${esc(by)})</i>` : ""}`, `🏠 <b>Ap. ${esc(o.apartment)}</b> · ${roTime(o.created_at || Date.now())}`,
    ...items.map((i) => `• ${i.qty} × ${esc(i.name)} — ${i.qty * i.price} lei`),
    o.discount ? `Reducere: −${o.discount} lei` : "", `💰 <b>Total: ${o.total} lei</b>`, `👤 ${esc(o.guest_name)} · 📞 ${esc(o.guest_phone)}`,
    o.note ? `📝 ${esc(o.note)}` : "", `<code>${o.code}</code>`].filter(Boolean).join("\n");
}
function orderTgKeys(o) {
  if (o.status === "new") return { inline_keyboard: [[{ text: "✅ Acceptă", callback_data: `a:${o.id}` }, { text: "❌ Refuză", callback_data: `r:${o.id}` }]] };
  if (o.status === "confirmed") return { inline_keyboard: [[{ text: "🛎 Livrată", callback_data: `d:${o.id}` }, { text: "Anulează", callback_data: `r:${o.id}` }]] };
  return { inline_keyboard: [] };
}
async function bistroTgAnnounce(env, o) {
  if (!bistroTgOn(env)) return;
  const { results } = await env.DB.prepare("SELECT chat_id FROM bistro_tg_chats").all();
  for (const c of results) {
    const r = await bTg(env, "sendMessage", { chat_id: c.chat_id, text: orderTgText(o), parse_mode: "HTML", reply_markup: orderTgKeys(o) });
    if (r?.ok) await env.DB.prepare("INSERT OR REPLACE INTO bistro_tg_msgs (order_id, chat_id, message_id) VALUES (?, ?, ?)").bind(o.id, c.chat_id, r.result.message_id).run();
  }
}
async function bistroTgRefresh(env, o, by) {
  if (!bistroTgOn(env)) return;
  const { results } = await env.DB.prepare("SELECT chat_id, message_id FROM bistro_tg_msgs WHERE order_id = ?").bind(o.id).all();
  for (const m of results) await bTg(env, "editMessageText", { chat_id: m.chat_id, message_id: m.message_id, text: orderTgText(o, by), parse_mode: "HTML", reply_markup: orderTgKeys(o) });
}
// ---- mesele din rezervari (mic dejun / demipensiune) pe botul bistroului ----
const DINNER_RE = /(^|[^a-zăâîșț])cin[aă]|dinner/i; // "cină", dar nu "piscină"
const MEAL_RE = /dejun|pensiune|breakfast|half.?board|full.?board|dinner|(^|[^a-zăâîșț])cin[aă]/i;
// cine mananca: adultii si copiii de 2 ani si peste (ca la calculul pretului)
function mealEaters(b) {
  const ages = String(b.children_ages || "").split(",").filter((x) => x !== "").map(Number);
  return (b.adults || 0) + ages.filter((a) => a >= 2).length + Math.max(0, (b.children || 0) - ages.length);
}
function mealKinds(b) {
  const names = String(b.extras || "").split(";").map((x) => x.split(":")[0].trim()).filter((n) => MEAL_RE.test(n));
  const half = names.some((n) => /pensiune|board/i.test(n));
  return { names, breakfast: half || names.some((n) => /dejun|breakfast/i.test(n)), dinner: half || names.some((n) => DINNER_RE.test(n)) };
}
function mealTgText(b, cancelled) {
  const k = mealKinds(b), n = mealEaters(b);
  return [cancelled ? "❌ <b>Rezervare cu masă anulată</b>" : "🍳 <b>Rezervare cu masă</b>",
    `🏠 <b>${esc(b.p_name || b.property_slug)}</b>`, `📅 ${roDay(b.checkin)} → ${roDay(b.checkout)}`,
    `🍽 ${esc(k.names.join(", "))} · <b>${n} ${n === 1 ? "persoană" : "persoane"}</b>`,
    k.breakfast ? `Mic dejun: ${roDay(addDays(b.checkin, 1))} – ${roDay(b.checkout)}` : "",
    k.dinner ? `Cină: ${roDay(b.checkin)} – ${roDay(addDays(b.checkout, -1))}` : "",
    `👤 ${esc(b.guest_name)} · 📞 ${esc(b.guest_phone)}`, b.note ? `📝 ${esc(b.note)}` : "", `<code>${b.code}</code>`].filter(Boolean).join("\n");
}
const MEAL_WHERE = `(b.extras LIKE '%dejun%' OR b.extras LIKE '%ensiune%' OR b.extras LIKE '%cin%' OR b.extras LIKE '%reakfast%' OR b.extras LIKE '%oard%')`;
async function bistroTgSay(env, text) {
  const { results } = await env.DB.prepare("SELECT chat_id FROM bistro_tg_chats").all();
  for (const c of results) await bTg(env, "sendMessage", { chat_id: c.chat_id, text, parse_mode: "HTML" });
}
// anunta rezervarile confirmate cu masa (o singura data) si anularile lor
async function announceMeals(env) {
  if (!bistroTgOn(env)) return;
  const sel = (where) => env.DB.prepare(`SELECT b.*, p.name AS p_name FROM bookings b JOIN properties p ON p.slug = b.property_slug
    WHERE ${MEAL_WHERE} AND b.checkout >= ? AND ${where} ORDER BY b.id LIMIT 10`).bind(today()).all();
  for (const b of (await sel("b.status = 'confirmed' AND b.meals_tg_at IS NULL")).results) {
    await env.DB.prepare("UPDATE bookings SET meals_tg_at = ? WHERE id = ?").bind(Date.now(), b.id).run();
    if (mealKinds(b).names.length) await bistroTgSay(env, mealTgText(b));
  }
  for (const b of (await sel("b.status IN ('cancelled','declined','expired') AND b.meals_tg_at IS NOT NULL AND b.meals_tg_cancel_at IS NULL")).results) {
    await env.DB.prepare("UPDATE bookings SET meals_tg_cancel_at = ? WHERE id = ?").bind(Date.now(), b.id).run();
    if (mealKinds(b).names.length) await bistroTgSay(env, mealTgText(b, true));
  }
}
// lista meselor pentru o zi: mic dejun = dimineata dupa o noapte (checkin < zi <= checkout), cina = seara unei nopti (checkin <= zi < checkout)
async function mealsForDay(env, day) {
  const { results } = await env.DB.prepare(`SELECT b.*, p.name AS p_name FROM bookings b JOIN properties p ON p.slug = b.property_slug
    WHERE ${MEAL_WHERE} AND b.status = 'confirmed' AND b.checkin <= ?1 AND b.checkout >= ?1 ORDER BY p.name`).bind(day).all();
  const bf = [], dn = [];
  for (const b of results) {
    const k = mealKinds(b), line = `• ${esc(b.p_name)} – <b>${mealEaters(b)}</b> pers. (${esc(b.guest_name)})`;
    if (k.breakfast && b.checkin < day && day <= b.checkout) bf.push(line);
    if (k.dinner && b.checkin <= day && day < b.checkout) dn.push(line);
  }
  return `<b>Mese din rezervări, ${roDay(day)}</b>\n\n🍳 <b>Mic dejun</b>\n${bf.join("\n") || "nimeni"}\n\n🍽 <b>Cină</b>\n${dn.join("\n") || "nimeni"}`;
}
// in fiecare zi, de la 7:00, lista meselor de azi (o singura data pe zi)
async function dailyMeals(env) {
  if (!bistroTgOn(env)) return;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hour < 7 || !(await claim(env, `meals-day:${today()}`, 2 * 86400000))) return;
  await bistroTgSay(env, await mealsForDay(env, today()));
}
const BISTRO_TG_MENU = { keyboard: [[{ text: "Comenzi active" }, { text: "Azi" }], [{ text: "Mese azi" }, { text: "Mese mâine" }], [{ text: "Ajutor" }]], resize_keyboard: true, is_persistent: true };
async function bistroTelegramWebhook(req, env, ctx) {
  if (!bistroTgOn(env) || !env.BISTRO_TG_SECRET || req.headers.get("x-telegram-bot-api-secret-token") !== env.BISTRO_TG_SECRET) return new Response("forbidden", { status: 403 });
  const u = await req.json().catch(() => ({}));
  const member = async (chat) => !!(await env.DB.prepare("SELECT 1 FROM bistro_tg_chats WHERE chat_id = ?").bind(String(chat)).first());
  if (u.callback_query) {
    const q = u.callback_query, chat = String(q.message?.chat?.id || "");
    const answer = (text) => bTg(env, "answerCallbackQuery", { callback_query_id: q.id, text });
    if (!(await member(chat))) { await answer("Nu ai acces."); return new Response("ok"); }
    const [k, id] = String(q.data || "").split(":");
    const action = { a: "confirm", d: "deliver", r: "cancel" }[k];
    const who = [q.from?.first_name, q.from?.last_name].filter(Boolean).join(" ") || "Telegram";
    try {
      const o = await orderSetStatus(env, ctx, Number(id), action, who);
      await answer({ confirm: "Acceptată. Oaspetele e anunțat.", deliver: "Marcată livrată.", cancel: "Anulată. Oaspetele e anunțat." }[action]);
      if (!(await env.DB.prepare("SELECT 1 FROM bistro_tg_msgs WHERE order_id = ? AND chat_id = ?").bind(o.id, chat).first()))
        await bTg(env, "editMessageText", { chat_id: chat, message_id: q.message.message_id, text: orderTgText(o, who), parse_mode: "HTML", reply_markup: orderTgKeys(o) });
    } catch (e) {
      await answer(e.status === 409 ? "Comanda a fost deja schimbată." : "Nu a mers. Încearcă din panou.");
      const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(Number(id)).first();
      if (o) await bTg(env, "editMessageText", { chat_id: chat, message_id: q.message.message_id, text: orderTgText(o), parse_mode: "HTML", reply_markup: orderTgKeys(o) });
    }
    return new Response("ok");
  }
  const m = u.message;
  if (!m?.chat?.id || typeof m.text !== "string") return new Response("ok");
  const chat = String(m.chat.id), text = m.text.trim();
  const say = (t, extra = {}) => bTg(env, "sendMessage", { chat_id: chat, text: t, parse_mode: "HTML", ...extra });
  const clean = (x) => String(x || "").replace(/[`'"\u00a0\s<>]/g, "");
  const joinTry = !!env.BISTRO_TG_JOIN && (clean(text) === clean(env.BISTRO_TG_JOIN) || clean(text.replace(/^\/start/, "")) === clean(env.BISTRO_TG_JOIN));
  if (text.startsWith("/start") || joinTry) {
    if (await member(chat)) { await say("Ești deja în lista bistro-ului.", { reply_markup: BISTRO_TG_MENU }); return new Response("ok"); }
    if (!joinTry) { await say("Botul comenzilor Attitude Bistro. Pentru acces trimite aici, ca mesaj, codul primit de la administrator."); return new Response("ok"); }
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.chat.title || "";
    await env.DB.prepare("INSERT OR REPLACE INTO bistro_tg_chats (chat_id, name, created_at) VALUES (?, ?, ?)").bind(chat, name, Date.now()).run();
    await say(`Bun venit${name ? `, ${esc(name)}` : ""}! De acum primești aici fiecare comandă de la bistro.\nApeși <b>Acceptă</b> când o preiei și <b>Livrată</b> când ajunge la apartament. Oaspetele e anunțat în aplicație.`, { reply_markup: BISTRO_TG_MENU });
    return new Response("ok");
  }
  if (!(await member(chat))) { await say("Pentru acces trimite aici, ca mesaj, codul primit de la administrator."); return new Response("ok"); }
  const t = text.toLowerCase().replace(/^\//, "");
  const list = async (title, where, binds) => {
    const { results } = await env.DB.prepare(`SELECT * FROM orders WHERE ${where} ORDER BY created_at LIMIT 30`).bind(...binds).all();
    if (!results.length) return say(`${title}: nicio comandă.`, { reply_markup: BISTRO_TG_MENU });
    await say(`<b>${title}</b> · ${results.length}`);
    for (const o of results) await say(orderTgText(o), { reply_markup: orderTgKeys(o) });
  };
  if (t === "comenzi active" || t === "active") await list("Comenzi active", "status IN ('new','confirmed')", []);
  else if (t === "azi") await list(`Azi, ${roDay(today())}`, "created_at >= ?", [Date.parse(`${today()}T00:00:00+02:00`)]);
  else if (t === "mese azi") await say(await mealsForDay(env, today()), { reply_markup: BISTRO_TG_MENU });
  else if (t === "mese mâine" || t === "mese maine") await say(await mealsForDay(env, addDays(today(), 1)), { reply_markup: BISTRO_TG_MENU });
  else if (t === "stop") { await env.DB.prepare("DELETE FROM bistro_tg_chats WHERE chat_id = ?").bind(chat).run(); await say("Nu mai primești comenzi. Pentru a reveni, trimite din nou codul.", { reply_markup: { remove_keyboard: true } }); }
  else await say("Butoanele de jos:\n• <b>Comenzi active</b> – comenzile noi și cele în pregătire\n• <b>Azi</b> – toate comenzile de azi\n• <b>Mese azi / mâine</b> – mic dejun și cină din rezervări\n• /stop – nu mai primești comenzi", { reply_markup: BISTRO_TG_MENU });
  return new Response("ok");
}
async function bistroTelegramDiag(req, env, url) {
  if (!env.BISTRO_TG_DIAG || url.searchParams.get("k") !== env.BISTRO_TG_DIAG) return new Response("forbidden", { status: 403 });
  const me = await bTg(env, "getMe", {});
  const wh = await bTg(env, "getWebhookInfo", {});
  const { results } = await env.DB.prepare("SELECT chat_id, name FROM bistro_tg_chats").all();
  const out = { bot: me?.result?.username || me?.description || null, webhook: wh?.result ? { url: wh.result.url, pending: wh.result.pending_update_count, lastError: wh.result.last_error_message || null } : wh, members: results.map((r) => r.name) };
  if (url.searchParams.get("test") === "1") {
    out.sent = [];
    for (const c of results) { const r = await bTg(env, "sendMessage", { chat_id: c.chat_id, text: "✅ Mesaj de test: botul comenzilor de la bistro funcționează. De acum primești aici fiecare comandă.", reply_markup: BISTRO_TG_MENU }); out.sent.push(!!r?.ok); }
  }
  if (url.searchParams.get("meals") === "1") {
    const d = today();
    const demo = { property_slug: "studio-dandelion", p_name: "Studio Dandelion", checkin: d, checkout: addDays(d, 2), adults: 2, children: 1, children_ages: "6",
      extras: "Demipensiune (mic dejun + cină): 720 lei", guest_name: "Oaspete de test", guest_phone: "0700 000 000", code: "TEST" };
    await bistroTgSay(env, `🧪 <i>TEST – nu se pregătește</i>\n${mealTgText(demo)}`);
    await bistroTgSay(env, await mealsForDay(env, d));
    out.meals = "sent";
  }
  return json(out);
}

// verificare: starea webhook-ului la Telegram si cine e in lista; ?test=1 trimite un mesaj de proba (cheie SPA_TG_DIAG)
async function spaTelegramDiag(req, env, url) {
  if (!env.SPA_TG_DIAG || url.searchParams.get("k") !== env.SPA_TG_DIAG) return new Response("forbidden", { status: 403 });
  const me = await tgApi(env, "getMe", {});
  const wh = await tgApi(env, "getWebhookInfo", {});
  const { results } = await env.DB.prepare("SELECT chat_id, name FROM spa_tg_chats").all();
  const out = { bot: me?.result?.username || me?.description || null, webhook: wh?.result ? { url: wh.result.url, pending: wh.result.pending_update_count, lastError: wh.result.last_error_message || null, lastErrorAt: wh.result.last_error_date ? new Date(wh.result.last_error_date * 1000).toISOString() : null } : wh, members: results.map((r) => r.name) };
  if (url.searchParams.get("test") === "1") {
    out.sent = [];
    for (const c of results) { const r = await tgApi(env, "sendMessage", { chat_id: c.chat_id, text: "✅ Mesaj de test: botul programărilor la spa funcționează. De acum primești aici fiecare programare la spa și la sală.", reply_markup: SPA_TG_MENU }); out.sent.push(!!r?.ok); }
  }
  return json(out);
}
async function spaTelegramWebhook(req, env, ctx) {
  if (!spaTgOn(env) || !env.SPA_TG_SECRET || req.headers.get("x-telegram-bot-api-secret-token") !== env.SPA_TG_SECRET) return new Response("forbidden", { status: 403 });
  const u = await req.json().catch(() => ({}));
  const member = async (chat) => !!(await env.DB.prepare("SELECT 1 FROM spa_tg_chats WHERE chat_id = ?").bind(String(chat)).first());
  if (u.callback_query) {
    const q = u.callback_query, chat = String(q.message?.chat?.id || "");
    const answer = (text) => tgApi(env, "answerCallbackQuery", { callback_query_id: q.id, text, show_alert: false });
    if (!(await member(chat))) { await answer("Nu ai acces."); return new Response("ok"); }
    const [k, id] = String(q.data || "").split(":");
    const action = { c: "confirm", r: "cancel", x: "cancel" }[k];
    const who = [q.from?.first_name, q.from?.last_name].filter(Boolean).join(" ") || "Telegram";
    try {
      const b = await spaSetStatus(env, ctx, Number(id), action, who);
      await answer(action === "confirm" ? "Confirmată. Oaspetele primește email." : "Anulată. Oaspetele primește email.");
      if (!(await env.DB.prepare("SELECT 1 FROM spa_tg_msgs WHERE booking_id = ? AND chat_id = ?").bind(b.id, chat).first()))
        await tgApi(env, "editMessageText", { chat_id: chat, message_id: q.message.message_id, text: spaTgText(b, (await loadSpa(env)).length, who), parse_mode: "HTML", reply_markup: spaTgKeys(b) });
    } catch (e) {
      await answer(e.status === 409 ? "Programarea a fost deja schimbată." : "Nu a mers. Încearcă din panou.");
      const b = await env.DB.prepare("SELECT * FROM spa_bookings WHERE id = ?").bind(Number(id)).first();
      if (b) await tgApi(env, "editMessageText", { chat_id: chat, message_id: q.message.message_id, text: spaTgText(b, (await loadSpa(env)).length), parse_mode: "HTML", reply_markup: spaTgKeys(b) });
    }
    return new Response("ok");
  }
  const m = u.message;
  if (!m?.chat?.id || typeof m.text !== "string") return new Response("ok");
  const chat = String(m.chat.id), text = m.text.trim();
  const say = (t, extra = {}) => tgApi(env, "sendMessage", { chat_id: chat, text: t, parse_mode: "HTML", ...extra });
  // intrare: "/start COD" din link sau doar codul trimis ca mesaj (butonul Start trimite uneori doar "/start")
  const clean = (x) => String(x || "").replace(/[`'"\u00a0\s<>]/g, "");
  const joinTry = !!env.SPA_TG_JOIN && (clean(text) === clean(env.SPA_TG_JOIN) || clean(text.replace(/^\/start/, "")) === clean(env.SPA_TG_JOIN));
  if (text.startsWith("/start") || joinTry) {
    const code = joinTry ? env.SPA_TG_JOIN : text.split(/\s+/)[1] || "";
    if (await member(chat)) { await say("Ești deja în lista personalului piscinei.", { reply_markup: SPA_TG_MENU }); return new Response("ok"); }
    await rateLimit(env, `spatg:${chat}`, 8, 3600000).catch(() => null);
    if (!env.SPA_TG_JOIN || code !== env.SPA_TG_JOIN) { await say("Botul programărilor la spa Green Future. Pentru acces trimite aici, ca mesaj, codul primit de la administrator."); return new Response("ok"); }
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.chat.title || "";
    await env.DB.prepare("INSERT OR REPLACE INTO spa_tg_chats (chat_id, name, created_at) VALUES (?, ?, ?)").bind(chat, name, Date.now()).run();
    await say(`Bun venit${name ? `, ${esc(name)}` : ""}! De acum primești aici fiecare programare la spa și la sală.\nLa spa apeși <b>Confirmă</b> sau <b>Refuză</b>, iar oaspetele primește automat emailul.`, { reply_markup: SPA_TG_MENU });
    return new Response("ok");
  }
  if (!(await member(chat))) { await say("Pentru acces trimite aici, ca mesaj, codul primit de la administrator."); return new Response("ok"); }
  const t = text.toLowerCase().replace(/^\//, "");
  if (t === "azi") await spaTgList(env, chat, `Azi, ${roDay(today())}`, "day = ? AND status IN ('pending','confirmed')", [today()]);
  else if (t === "mâine" || t === "maine") await spaTgList(env, chat, `Mâine, ${roDay(addDays(today(), 1))}`, "day = ? AND status IN ('pending','confirmed')", [addDays(today(), 1)]);
  else if (t === "de confirmat" || t === "deconfirmat") await spaTgList(env, chat, "De confirmat", "day >= ? AND status = 'pending' AND area = 'spa'", [today()]);
  else if (t === "stop") { await env.DB.prepare("DELETE FROM spa_tg_chats WHERE chat_id = ?").bind(chat).run(); await say("Nu mai primești anunțuri. Pentru a reveni, scrie /start și codul.", { reply_markup: { remove_keyboard: true } }); }
  else await say("Butoanele de jos:\n• <b>Azi</b> / <b>Mâine</b> – programările zilei\n• <b>De confirmat</b> – programările la spa care așteaptă răspuns\n• /stop – nu mai primești anunțuri", { reply_markup: SPA_TG_MENU });
  return new Response("ok");
}

// ---------- check-in online: buletin + regulament ----------
const CHECKIN_KEEP_DAYS = 30; // poza se sterge la 30 de zile dupa plecare
const CHECKIN_MAX_PHOTO = 2000000;
async function siteText(env, key) {
  return (await env.DB.prepare("SELECT value FROM site_texts WHERE key = ?").bind(key).first())?.value || "";
}
async function checkinKey(env, p) {
  if (p.checkin_key) return p.checkin_key;
  const k = randomHex(16);
  await env.DB.prepare("UPDATE properties SET checkin_key = COALESCE(checkin_key, ?) WHERE slug = ?").bind(k, p.slug).run();
  return (await getProperty(env, p.slug)).checkin_key;
}
// Studio Dandelion are site-ul lui, cu pagina de check-in proprie
const siteOf = (env, p) => (p.slug === "studio-dandelion" ? "https://dandelionsinaia.ro" : env.SITE_URL);
const checkinUrl = (env, p, key, lang = "ro") => `${siteOf(env, p)}${lang === "en" ? "/en/checkin/" : "/checkin/"}?p=${encodeURIComponent(p.slug)}&k=${key}`;
// linkul vine fie din rezervarea de pe site (cod + token), fie din linkul apartamentului (pentru Booking/Airbnb)
async function checkinContext(env, url) {
  const code = url.searchParams.get("b"), token = url.searchParams.get("t");
  if (code) {
    const b = await env.DB.prepare("SELECT * FROM bookings WHERE code = ?").bind(code).first();
    const h = token ? await sha256(token) : "";
    if (!b || !token) fail(404, "not_found");
    const bp = await getProperty(env, b.property_slug);
    if (b.token_hash !== h && b.checkin_token_hash !== h && token !== await bookingCheckinToken(bp, b.code)
      && token !== await bookingCheckinToken(bp, b.code, "manage")) fail(404, "not_found");
    if (!["pending", "confirmed"].includes(b.status)) fail(409, "booking_closed");
    return { p: bp, booking: b };
  }
  const p = await getProperty(env, String(url.searchParams.get("p") || ""));
  const key = String(url.searchParams.get("k") || "");
  if (!p || !p.checkin_key || key.length < 16 || key !== p.checkin_key) fail(404, "not_found");
  return { p, booking: null };
}
async function checkinRoutes(req, env, ctx, url) {
  await rateLimit(env, `checkin:${clientIp(req)}`, 40, 3600000);
  const { p, booking } = await checkinContext(env, url);
  const condoRules = await siteText(env, "condo_rules");
  // fara regulament propriu, oaspetele bifeaza regulamentul standard, in limba lui
  const ruleLang = url.searchParams.get("lang") === "en" ? "en" : "ro";
  const houseRules = p.house_rules || DEFAULT_HOUSE_RULES[ruleLang];
  if (req.method === "GET") {
    const done = booking ? await env.DB.prepare("SELECT created_at FROM checkins WHERE booking_code = ? ORDER BY id DESC LIMIT 1").bind(booking.code).first() : null;
    return json({
      propertyName: p.name, condoRules, houseRules, doneAt: done?.created_at || null,
      prefill: booking ? { name: booking.guest_name, phone: booking.guest_phone, checkin: booking.checkin, checkout: booking.checkout, code: booking.code, hasEmail: !!booking.guest_email } : null,
      hasGuestInfo: !!p.guest_info,
    });
  }
  if (req.method !== "POST") fail(405, "method_not_allowed");
  await rateLimit(env, `checkin-send:${clientIp(req)}`, 10, 3600000);
  const f = await req.formData().catch(() => fail(400, "invalid_value"));
  const name = String(f.get("name") || "").trim();
  if (name.length < 3 || name.length > 100) fail(400, "invalid_name");
  const phone = String(f.get("phone") || "").trim().slice(0, 30) || null;
  const checkin = booking ? booking.checkin : String(f.get("checkin") || "");
  const checkout = booking ? booking.checkout : String(f.get("checkout") || "");
  if (!isDate(checkin) || !isDate(checkout) || checkin >= checkout || checkout < today() || checkin > addDays(today(), 400)) fail(400, "invalid_dates");
  if (condoRules && f.get("condo") !== "on") fail(400, "rules_required");
  if (houseRules && f.get("house") !== "on") fail(400, "rules_required");
  const file = f.get("photo");
  if (!file || typeof file === "string") fail(400, "photo_required");
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.length > CHECKIN_MAX_PHOTO) fail(413, "photo_too_large");
  if (data.length < 2000 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) fail(400, "invalid_photo");
  const lang = f.get("lang") === "en" ? "en" : "ro";
  const formEmail = String(f.get("email") || "").trim().toLowerCase();
  if (formEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formEmail) || formEmail.length > 200)) fail(400, "invalid_email");
  await env.DB.prepare(
    `INSERT INTO checkins (property_slug, booking_code, guest_name, guest_phone, checkin, checkout, id_photo, condo_rules_ok, house_rules_ok, lang, created_at, delete_after)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(p.slug, booking?.code || null, name, phone, checkin, checkout, data, condoRules ? 1 : 0, houseRules ? 1 : 0, lang, Date.now(), addDays(checkout, CHECKIN_KEEP_DAYS)).run();
  const text = `${name}, ${checkin} – ${checkout}`;
  ctx.waitUntil(pushToStaff(env, p.slug, { title: `Check-in nou: ${p.name}`, body: text, url: "/admin/#checkin" }).catch(() => {}));
  if (p.owner_email) ctx.waitUntil(mailChat(env, p.owner_email, `Check-in nou: ${p.name}`, `${text}. Buletinul și acordul pentru regulament sunt în panou.`, `${env.SITE_URL}/admin/`, "ro").catch(() => {}));
  // informatiile pentru sejur: pe email (la rezervarea de pe site sau la adresa scrisa in formular) si pe ecran
  const guestTo = booking?.guest_email || formEmail;
  if (p.guest_info && guestTo) ctx.waitUntil(mailGuestInfo(env, p, guestTo, name, p.guest_info, lang).catch((e) => console.error("info oaspete", e)));
  return json({ ok: true, guestInfo: p.guest_info || null, emailed: !!(p.guest_info && guestTo) }, 201);
}
async function checkinAdminRoutes(req, env, a, parts) {
  const [, id, action] = parts;
  if (!id && req.method === "GET") {
    const slugs = await adminSlugs(env, a);
    if (!slugs.length) return json({ checkins: [], condoRules: a.role === "admin" ? await siteText(env, "condo_rules") : undefined });
    const { results } = await env.DB.prepare(
      `SELECT c.id, c.property_slug AS slug, p.name AS property_name, c.booking_code, c.guest_name, c.guest_phone, c.checkin, c.checkout,
         c.condo_rules_ok, c.house_rules_ok, c.created_at, c.seen_at, c.delete_after
       FROM checkins c JOIN properties p ON p.slug = c.property_slug
       WHERE c.property_slug IN (${slugs.map(() => "?").join(",")}) ORDER BY c.checkin DESC, c.id DESC LIMIT 200`
    ).bind(...slugs).all();
    const recent = addDays(today(), -60);
    const rows = await withRatings(env, a, results, "checkin_id", () => null, (c) => c.guest_phone, (c) => c.checkout >= recent);
    return json({ checkins: rows, condoRules: a.role === "admin" ? await siteText(env, "condo_rules") : undefined });
  }
  if (id === "condo-rules" && req.method === "PUT") {
    if (a.role !== "admin") fail(403, "forbidden");
    const value = String((await readJson(req)).text || "").trim().slice(0, 8000);
    await env.DB.prepare("INSERT INTO site_texts (key, value, updated_at) VALUES ('condo_rules', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2").bind(value, Date.now()).run();
    return json({ ok: true });
  }
  const row = await env.DB.prepare("SELECT id, property_slug FROM checkins WHERE id = ?").bind(Number(id)).first();
  if (!row) fail(404, "not_found");
  await ownedProperty(env, a, row.property_slug);
  if (action === "photo" && req.method === "GET") {
    const ph = await env.DB.prepare("SELECT id_photo FROM checkins WHERE id = ?").bind(row.id).first();
    await env.DB.prepare("UPDATE checkins SET seen_at = COALESCE(seen_at, ?) WHERE id = ?").bind(Date.now(), row.id).run();
    return new Response(new Uint8Array(ph.id_photo), { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  }
  if (!action && req.method === "DELETE") {
    await env.DB.prepare("DELETE FROM checkins WHERE id = ?").bind(row.id).run();
    return json({ ok: true });
  }
  fail(404, "not_found");
}
async function purgeCheckins(env) {
  await env.DB.prepare("DELETE FROM checkins WHERE delete_after < ?").bind(today()).run();
}

// nota de pe Booking: se afiseaza doar daca are si nota si numarul de evaluari
const bookingOf = (p) => (p.booking_score > 0 && p.booking_count > 0 ? { score: p.booking_score, count: p.booking_count, url: p.booking_url || null, source: /airbnb\./i.test(p.booking_url || "") ? "Airbnb" : "Booking" } : null);
function cleanBooking(b) {
  const score = b.bookingScore === "" || b.bookingScore == null ? null : Number(String(b.bookingScore).replace(",", "."));
  const count = b.bookingCount === "" || b.bookingCount == null ? null : Number(b.bookingCount);
  if (score != null && !(score >= 1 && score <= 10)) fail(400, "invalid_value");
  if (count != null && !(Number.isInteger(count) && count >= 0 && count <= 100000)) fail(400, "invalid_value");
  const url = String(b.bookingUrl || "").trim();
  if (url && !/^https:\/\/(www\.)?booking\.com\//.test(url)) fail(400, "invalid_link");
  return { score: score == null ? null : Math.round(score * 10) / 10, count, url: url.slice(0, 300) || null };
}

// ---------- apartamente adaugate din panou ----------
const MIN_PHOTOS = 3, MAX_PHOTOS = 20, MAX_PHOTO_BYTES = 1500000;
const photoUrl = (id) => `/api/photos/${id}`;
// pozele cu id si adresa: cele din site (src) se servesc direct, cele incarcate prin /api/photos
async function photoList(env, slug) {
  return (await env.DB.prepare("SELECT id, src FROM property_photos WHERE property_slug = ? ORDER BY position, id").bind(slug).all()).results
    .map((r) => ({ id: r.id, url: r.src || photoUrl(r.id) }));
}
async function photoIds(env, slug) {
  return (await env.DB.prepare("SELECT id FROM property_photos WHERE property_slug = ? ORDER BY position, id").bind(slug).all()).results.map((r) => r.id);
}
function slugFrom(name) {
  const clean = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return clean || "apartament";
}
function cleanListing(b) {
  const name = String(b.name || "").trim();
  if (name.length < 2 || name.length > 60) fail(400, "invalid_name");
  const capacity = Number(b.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) fail(400, "invalid_value");
  const amenities = (Array.isArray(b.amenities) ? b.amenities : []).map((a) => String(a).trim().slice(0, 80)).filter(Boolean).slice(0, 100);
  return { name, capacity, amenities, roomType: String(b.roomType || "").trim().slice(0, 60) || null, tagline: String(b.tagline || "").trim().slice(0, 160) || null, description: String(b.description || "").trim().slice(0, 4000) || null, story: String(b.story || "").trim().slice(0, 1200) || null };
}
async function createListing(env, a, b) {
  const l = cleanListing(b);
  let slug = slugFrom(l.name);
  for (let i = 2; await getProperty(env, slug); i++) slug = `${slugFrom(l.name)}-${i}`;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO properties (slug, name, capacity, ical_token, status, dynamic, room_type, tagline, description, amenities, story, checkin_key) VALUES (?,?,?,?, 'draft', 1, ?,?,?,?,?,?)`)
      .bind(slug, l.name, l.capacity, randomHex(20), l.roomType, l.tagline, l.description, JSON.stringify(l.amenities), l.story, randomHex(16)),
    ...(a.role === "admin" ? [] : [env.DB.prepare("INSERT INTO admin_properties (admin_id, property_slug) VALUES (?,?)").bind(a.id, slug)]),
    // rezervarile ajung din prima pe emailul proprietarului care a creat apartamentul (il poate schimba in Setari)
    ...(a.role === "admin" ? [] : [env.DB.prepare("UPDATE properties SET owner_email = (SELECT email FROM admins WHERE id = ?) WHERE slug = ? AND (owner_email IS NULL OR owner_email = '')").bind(a.id, slug)]),
  ]);
  return slug;
}
async function listingRoutes(req, env, ctx, a, p, action) {
  // la paginile fixe (Studio Dandelion) proprietarul schimba doar pozele
  if (!p.dynamic && action !== "photos") fail(409, "static_property");
  if (action === "listing" && req.method === "PATCH") {
    const b = await readJson(req);
    const l = cleanListing(b);
    await env.DB.prepare("UPDATE properties SET name=?, capacity=?, room_type=?, tagline=?, description=?, amenities=?, story=? WHERE slug=?")
      .bind(l.name, l.capacity, l.roomType, l.tagline, l.description, JSON.stringify(l.amenities), l.story, p.slug).run();
    // nota de pe Booking o poate schimba doar administratorul, ca proprietarul sa nu-si puna singur nota
    if (a.role === "admin" && "bookingScore" in b) {
      const k = cleanBooking(b);
      await env.DB.prepare("UPDATE properties SET booking_url=?, booking_score=?, booking_count=? WHERE slug=?").bind(k.url, k.score, k.count, p.slug).run();
    }
    ctx.waitUntil(translateListing(env, p.slug).catch((e) => console.error("traducere", e)));
    return json({ ok: true });
  }
  if (action === "photos" && req.method === "GET") {
    return json({ photos: await photoList(env, p.slug) });
  }
  if (action === "photos" && req.method === "POST") {
    const data = new Uint8Array(await req.arrayBuffer());
    if (data.length > MAX_PHOTO_BYTES) fail(413, "photo_too_large");
    if (data.length < 500 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) fail(400, "invalid_photo");
    const ids = await photoIds(env, p.slug);
    if (ids.length >= MAX_PHOTOS) fail(409, "too_many_photos");
    const r = await env.DB.prepare("INSERT INTO property_photos (property_slug, position, data, created_at) VALUES (?, COALESCE((SELECT MAX(position) + 1 FROM property_photos WHERE property_slug = ?), 0), ?, ?)")
      .bind(p.slug, p.slug, data, Date.now()).run();
    return json({ id: r.meta.last_row_id, url: photoUrl(r.meta.last_row_id) }, 201);
  }
  if (action === "submit" && req.method === "POST") {
    if ((await photoIds(env, p.slug)).length < MIN_PHOTOS) fail(409, "need_photos", { min: MIN_PHOTOS });
    if (!p.description) fail(409, "need_description");
    if (!(p.base_price > 0)) fail(409, "price_required");
    if (a.role === "admin") {
      await env.DB.prepare("UPDATE properties SET status = 'published' WHERE slug = ?").bind(p.slug).run();
      return json({ status: "published" });
    }
    await env.DB.prepare("UPDATE properties SET status = 'pending' WHERE slug = ?").bind(p.slug).run();
    ctx.waitUntil(pushToStaff(env, null, { title: "Apartament de aprobat", body: p.name, url: "/admin/" }).catch(() => {}));
    ctx.waitUntil(mailChat(env, env.MAIL_FROM, `Apartament de aprobat: ${p.name}`, `${a.email} a trimis apartamentul spre publicare.`, `${env.SITE_URL}/admin/`, "ro").catch(() => {}));
    ctx.waitUntil(telegram(env, `🏠 Apartament de aprobat: ${p.name}\nDe la: ${a.email}\n${env.SITE_URL}/admin/`));
    return json({ status: "pending" });
  }
  if ((action === "approve" || action === "unpublish") && req.method === "POST") {
    if (a.role !== "admin") fail(403, "forbidden");
    await env.DB.prepare("UPDATE properties SET status = ? WHERE slug = ?").bind(action === "approve" ? "published" : "draft", p.slug).run();
    return json({ status: action === "approve" ? "published" : "draft" });
  }
  fail(404, "not_found");
}

// ---------- check-in online trimis automat inainte de sosire ----------
const CHECKIN_REMIND_DAYS = 2; // cu cate zile inainte de sosire pleaca linkul
async function sendCheckinReminders(env) {
  const now = today();
  // rezervarile facute in ultimele 12 ore au primit deja linkul in emailul de confirmare
  const { results } = await env.DB.prepare(
    `SELECT b.*, p.name AS p_name, p.owner_email AS p_owner FROM bookings b JOIN properties p ON p.slug = b.property_slug
     WHERE b.status = 'confirmed' AND b.checkin_sent_at IS NULL AND b.checkin >= ? AND b.checkin <= ? AND b.created_at < ?
       AND NOT EXISTS (SELECT 1 FROM checkins c WHERE c.booking_code = b.code)
     ORDER BY b.checkin LIMIT 15`
  ).bind(now, addDays(now, CHECKIN_REMIND_DAYS), Date.now() - 12 * 3600000).all();
  for (const b of results) {
    const token = randomHex();
    const r = await env.DB.prepare("UPDATE bookings SET checkin_sent_at = ?, checkin_token_hash = ? WHERE id = ? AND checkin_sent_at IS NULL")
      .bind(Date.now(), await sha256(token), b.id).run();
    if (!r.meta.changes) continue;
    const p = { slug: b.property_slug, name: b.p_name, owner_email: b.p_owner };
    await mailCheckinReminder(env, p, b, token).catch((e) => console.error("checkin reminder", e));
    const en = b.lang === "en";
    await pushTo(env, [b.push_token], {
      title: en ? `Check-in for ${p.name}` : `Check-in pentru ${p.name}`,
      body: en ? "Send your ID photo and confirm the rules before you arrive." : "Trimite poza buletinului și confirmă regulamentul înainte de sosire.",
      url: `${en ? "/en/checkin/" : "/checkin/"}?b=${encodeURIComponent(b.code)}&t=${token}`,
    }).catch(() => {});
  }

  // a doua reamintire, cu o zi inainte de sosire, daca check-in-ul tot nu e facut.
  // Linkul e cel derivat din rezervare, ca sa ramana valabile si linkurile trimise inainte.
  const late = (await env.DB.prepare(
    `SELECT b.*, p.name AS p_name, p.owner_email AS p_owner, p.checkin_key AS p_key FROM bookings b JOIN properties p ON p.slug = b.property_slug
     WHERE b.status = 'confirmed' AND b.checkin_sent2_at IS NULL AND b.checkin = ? AND b.created_at < ?
       AND (b.checkin_sent_at IS NULL OR b.checkin_sent_at < ?)
       AND NOT EXISTS (SELECT 1 FROM checkins c WHERE c.booking_code = b.code)
     ORDER BY b.checkin LIMIT 15`
  ).bind(addDays(now, 1), Date.now() - 12 * 3600000, Date.now() - 12 * 3600000).all()).results;
  for (const b of late) {
    const p = { slug: b.property_slug, name: b.p_name, owner_email: b.p_owner, checkin_key: b.p_key };
    const token = await bookingCheckinToken(p, b.code);
    if (!token) continue;
    const r = await env.DB.prepare("UPDATE bookings SET checkin_sent2_at = ? WHERE id = ? AND checkin_sent2_at IS NULL").bind(Date.now(), b.id).run();
    if (!r.meta.changes) continue;
    await mailCheckinReminder(env, p, b, token).catch((e) => console.error("checkin reminder 2", e));
    const en = b.lang === "en";
    await pushTo(env, [b.push_token], {
      title: en ? `Check-in for ${p.name}, tomorrow` : `Check-in pentru ${p.name}, mâine`,
      body: en ? "You arrive tomorrow: send your ID photo and confirm the rules." : "Sosiți mâine: trimiteți poza buletinului și confirmați regulamentul.",
      url: `${en ? "/en/checkin/" : "/checkin/"}?b=${encodeURIComponent(b.code)}&t=${token}`,
    }).catch(() => {});
  }
}

// ---------- recenzii dupa sejur ----------
const REVIEW_WINDOW_DAYS = 14; // sejururile mai vechi nu primesc email, ca sa nu pornim cu cereri tarzii
const REVIEW_BATCH = 15; // limita Workers pe cereri externe intr-un singur apel
async function sendReviewRequests(env) {
  const now = today();
  const { results } = await env.DB.prepare(
    `SELECT b.*, p.name AS p_name, p.owner_email AS p_owner FROM bookings b JOIN properties p ON p.slug = b.property_slug
     WHERE b.status = 'confirmed' AND b.review_sent_at IS NULL AND b.checkout < ? AND b.checkout >= ? ORDER BY b.checkout LIMIT ${REVIEW_BATCH}`
  ).bind(now, addDays(now, -REVIEW_WINDOW_DAYS)).all();
  for (const b of results) {
    const token = randomHex();
    // se marcheaza inainte de trimitere, ca doua cereri simultane sa nu trimita de doua ori
    const r = await env.DB.prepare("UPDATE bookings SET review_sent_at = ?, review_token_hash = ? WHERE id = ? AND review_sent_at IS NULL")
      .bind(Date.now(), await sha256(token), b.id).run();
    if (!r.meta.changes) continue;
    const p = { name: b.p_name, owner_email: b.p_owner };
    await mailReview(env, p, b, token).catch((e) => console.error("review mail", e));
    const en = b.lang === "en";
    await pushTo(env, [b.push_token], {
      title: en ? `How was your stay at ${p.name}?` : `Cum a fost sejurul la ${p.name}?`,
      body: en ? "Your review takes one minute." : "Recenzia durează un minut.",
      url: `${en ? "/en/review/" : "/recenzie/"}?cod=${encodeURIComponent(b.code)}&t=${token}`,
    }).catch(() => {});
  }
}
async function reviewBooking(env, code, token) {
  if (!token) fail(404, "not_found");
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE code = ? AND review_token_hash = ? AND status = 'confirmed'").bind(code, await sha256(token)).first();
  if (!b) fail(404, "not_found");
  return b;
}
const REVIEW_CATS = ["cleanliness", "comfort", "facilities", "location", "host", "value"];
async function publicReviews(env, slug) {
  const [list, sum] = await Promise.all([
    env.DB.prepare("SELECT score, body, author, created_at FROM reviews WHERE property_slug = ? AND hidden = 0 ORDER BY created_at DESC LIMIT 30").bind(slug).all(),
    env.DB.prepare(`SELECT COUNT(*) AS n, AVG(score) AS avg, ${REVIEW_CATS.map((k) => `AVG(${k}) AS ${k}`).join(", ")} FROM reviews WHERE property_slug = ? AND hidden = 0`).bind(slug).first(),
  ]);
  // media pe fiecare categorie, doar din recenziile care au note pe categorii
  const categories = Object.fromEntries(REVIEW_CATS.filter((k) => sum[k] != null).map((k) => [k, Math.round(sum[k] * 10) / 10]));
  return { count: sum.n, average: sum.avg || 0, categories, reviews: list.results.map((r) => ({ score: r.score, body: r.body, author: r.author, date: r.created_at })) };
}

// ---------- tabloul proprietarilor ----------
const nextMonth = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); };
const prevMonth = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7); };
const nightsIn = (a, b, from, to) => Math.max(0, diffDays(a < from ? from : a, b > to ? to : b));
const STAFF = ["cleaner", "technician", "laundry"];
async function staffContacts(env) {
  const { results } = await env.DB.prepare("SELECT key, phone FROM staff_contacts").all();
  return Object.fromEntries(STAFF.map((k) => [k, results.find((r) => r.key === k)?.phone || ""]));
}
async function ownContacts(env, adminId) {
  const { results } = await env.DB.prepare("SELECT key, phone FROM owner_contacts WHERE admin_id = ?").bind(adminId).all();
  return Object.fromEntries(STAFF.map((k) => [k, results.find((r) => r.key === k)?.phone || ""]));
}
// ce vede proprietarul pe pagina Acasa: numarul lui, altfel cel al complexului
async function contactsFor(env, a) {
  const base = await staffContacts(env);
  if (a.role === "admin") return base;
  const own = await ownContacts(env, a.id);
  return Object.fromEntries(STAFF.map((k) => [k, own[k] || base[k]]));
}
// Ocupare: nopti din rezervari confirmate si din calendarele externe, o noapte numarata o singura data.
// Venit: doar rezervarile directe; calendarele Booking/Airbnb nu transmit preturi.
async function dashboard(env, a) {
  const slugs = await adminSlugs(env, a);
  const now = today();
  const month = now.slice(0, 7);
  const from = `${month}-01`, to = `${nextMonth(month)}-01`, prevFrom = `${prevMonth(month)}-01`;
  const days = diffDays(from, to);
  const contacts = await contactsFor(env, a);
  if (!slugs.length) return { month, days, properties: [], pending: 0, unread: 0, upcoming: [], contacts };
  const marks = slugs.map(() => "?").join(",");
  const [props, bookings, blocks, owners, unread, upcoming] = await Promise.all([
    env.DB.prepare(`SELECT slug, name, dynamic FROM properties WHERE slug IN (${marks}) ORDER BY name`).bind(...slugs).all(),
    env.DB.prepare(`SELECT property_slug AS slug, checkin, checkout, total, status FROM bookings WHERE property_slug IN (${marks}) AND status IN ${ACTIVE} AND checkout > ? AND checkin < ?`).bind(...slugs, prevFrom, to).all(),
    env.DB.prepare(`SELECT property_slug AS slug, date_from, date_to FROM blocks WHERE property_slug IN (${marks}) AND source = 'ical' AND date_to > ? AND date_from < ?`).bind(...slugs, from, to).all(),
    env.DB.prepare(`SELECT ap.property_slug AS slug, ad.email FROM admin_properties ap JOIN admins ad ON ad.id = ap.admin_id WHERE ap.property_slug IN (${marks}) AND ad.role = 'owner'`).bind(...slugs).all(),
    env.DB.prepare(`SELECT COALESCE(SUM(unread_owner), 0) AS n FROM chats WHERE property_slug IN (${marks})`).bind(...slugs).first(),
    env.DB.prepare(`SELECT b.code, b.checkin, b.checkout, b.guest_name, b.status, b.total, p.name AS property_name FROM bookings b JOIN properties p ON p.slug = b.property_slug
      WHERE b.property_slug IN (${marks}) AND b.status IN ${ACTIVE} AND b.checkout >= ? ORDER BY b.checkin LIMIT 8`).bind(...slugs, now).all(),
  ]);
  const properties = props.results.map((p) => {
    const taken = new Set();
    const mark = (x, y) => { for (let d = x < from ? from : x; d < y && d < to; d = addDays(d, 1)) taken.add(d); };
    let revenue = 0, prevRevenue = 0, pending = 0;
    for (const b of bookings.results) {
      if (b.slug !== p.slug) continue;
      if (b.status === "pending") { pending++; continue; }
      const n = diffDays(b.checkin, b.checkout);
      if (b.checkout > from) mark(b.checkin, b.checkout);
      revenue += b.total * nightsIn(b.checkin, b.checkout, from, to) / n;
      prevRevenue += b.total * nightsIn(b.checkin, b.checkout, prevFrom, from) / n;
    }
    for (const x of blocks.results) if (x.slug === p.slug) mark(x.date_from, x.date_to);
    return {
      slug: p.slug, name: p.name, dynamic: !!p.dynamic, owners: owners.results.filter((o) => o.slug === p.slug).map((o) => o.email),
      nights: taken.size, occupancy: Math.round(taken.size * 100 / days), revenue: Math.round(revenue), prevRevenue: Math.round(prevRevenue), pending,
    };
  });
  return {
    month, days, properties, contacts, unread: unread.n, upcoming: upcoming.results,
    pending: properties.reduce((sum, p) => sum + p.pending, 0),
  };
}

// ---------- mesaje oaspete - proprietar ----------
const cleanMessage = (v) => {
  const body = String(v || "").trim();
  if (!body || body.length > 1000) fail(400, "invalid_message");
  return body;
};
const threadOf = async (env, chatId) => (await env.DB.prepare(
  "SELECT sender, body, created_at FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 200"
).bind(chatId).all()).results.reverse();
// proprietarul apartamentului; administratorul primeste doar daca apartamentul nu are proprietar setat
async function notifyOwner(env, p, guest, body, firstUnread = true) {
  const owners = (await env.DB.prepare("SELECT admin_id FROM admin_properties WHERE property_slug = ?").bind(p.slug).all()).results.map((r) => r.admin_id);
  const q = owners.length
    ? env.DB.prepare(`SELECT token FROM push_devices WHERE admin_id IN (${owners.map(() => "?").join(",")})`).bind(...owners)
    : env.DB.prepare("SELECT d.token FROM push_devices d JOIN admins a ON a.id = d.admin_id WHERE a.role = 'admin'");
  const tokens = (await q.all()).results.map((r) => r.token);
  const r = await pushTo(env, tokens, { title: `${guest.name}, ${p.name}`, body: body.slice(0, 180), url: "/admin/#mesaje" });
  // emailul pleaca mereu la primul mesaj necitit (la adresa contului de proprietar), iar daca nu a plecat nicio notificare, la fiecare mesaj
  if (!firstUnread && r.sent) return;
  const emails = owners.length
    ? (await env.DB.prepare(`SELECT email FROM admins WHERE id IN (${owners.map(() => "?").join(",")})`).bind(...owners).all()).results.map((x) => x.email)
    : [];
  const to = [...new Set(emails.length ? emails : [p.owner_email || env.MAIL_FROM])].filter(Boolean);
  for (const e of to) await mailChat(env, e, `Mesaj nou de la ${guest.name}: ${p.name}`, body, `${env.SITE_URL}/admin/#mesaje`, "ro");
}
async function notifyGuest(env, p, guest, body) {
  const tokens = (await env.DB.prepare("SELECT token FROM push_devices WHERE guest_id = ?").bind(guest.id).all()).results.map((r) => r.token);
  const en = guest.lang === "en";
  const path = `${en ? "/en/messages/" : "/mesaje/"}?p=${encodeURIComponent(p.slug)}`;
  const r = await pushTo(env, tokens, { title: p.name, body: body.slice(0, 180), url: path });
  if (!r.sent) await mailChat(env, guest.email, en ? `New message about ${p.name}` : `Mesaj nou despre ${p.name}`, body, env.SITE_URL + path, guest.lang);
}

// ---------- conturi de oaspeti si Green Future Club ----------
function levelFrom(stays, orders, override) {
  const score = stays + Math.floor(orders / ORDERS_PER_STAY);
  const auto = LEVELS.find((l) => score >= l.min);
  const current = LEVELS.find((l) => l.key === override) || auto;
  const next = [...LEVELS].reverse().find((l) => l.pct > current.pct);
  return { key: current.key, pct: current.pct, stays, orders, nextKey: next?.key, nextPct: next?.pct, staysToNext: next ? Math.max(next.min - score, 0) : 0 };
}
async function guestLevel(env, g) {
  const r = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM bookings WHERE guest_id = ?1 AND status = 'confirmed' AND checkout <= ?2) AS stays,
       (SELECT COUNT(*) FROM orders WHERE guest_id = ?1 AND status = 'delivered' AND demo = 0) AS orders`
  ).bind(g.id, today()).first();
  return levelFrom(r.stays, r.orders, g.level_override);
}
const guestByToken = async (env, token) => env.DB.prepare(
  `SELECT g.* FROM guest_sessions s JOIN guests g ON g.id = s.guest_id WHERE s.token_hash = ? AND s.expires_at > ?`
).bind(await sha256(token), Date.now()).first();
async function optionalGuest(req, env) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer ([a-f0-9]{64})$/);
  return m ? guestByToken(env, m[1]) : null;
}
// ofertele valabile azi pentru oaspete; una deja folosita nu mai apare (o rezervare anulata o elibereaza)
async function guestOffers(env, g, level) {
  const { results } = await env.DB.prepare(
    `SELECT o.* FROM offers o
     WHERE o.active = 1 AND o.valid_to >= ?1 AND (o.audience = 'all' OR o.audience = ?2 OR o.audience = ?3)
       AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.offer_id = o.id AND b.guest_id = ?4 AND b.status IN ${ACTIVE})
       AND NOT EXISTS (SELECT 1 FROM orders c WHERE c.offer_id = o.id AND c.guest_id = ?4 AND c.status <> 'cancelled')
     ORDER BY o.created_at DESC LIMIT 20`
  ).bind(today(), level.key, `guest:${g.id}`, g.id).all();
  return results;
}
// cea mai mare reducere dintre nivel si oferte; nu se aduna
async function guestDeal(env, g, kind) {
  if (!g) return null;
  const level = await guestLevel(env, g);
  const best = (await guestOffers(env, g, level)).filter((o) => o.kind === kind && o.pct > level.pct).sort((a, b) => b.pct - a.pct)[0];
  return best ? { pct: best.pct, key: level.key, offerId: best.id, title: best.title } : { pct: level.pct, key: level.key };
}
const personal = (text, g) => text.replaceAll("{nume}", g.name.split(" ")[0]);
// telefoanele cu oaspeti autentificati carora li se adreseaza oferta
async function offerTokens(env, audience) {
  if (audience.startsWith("guest:")) {
    return (await env.DB.prepare("SELECT token FROM push_devices WHERE guest_id = ? ORDER BY token").bind(Number(audience.slice(6))).all()).results.map((r) => r.token);
  }
  const { results } = await env.DB.prepare(
    `SELECT d.token, g.level_override,
       (SELECT COUNT(*) FROM bookings b WHERE b.guest_id = g.id AND b.status = 'confirmed' AND b.checkout <= ?1) AS stays,
       (SELECT COUNT(*) FROM orders o WHERE o.guest_id = g.id AND o.status = 'delivered' AND o.demo = 0) AS orders
     FROM push_devices d JOIN guests g ON g.id = d.guest_id ORDER BY d.token`
  ).bind(today()).all();
  return results.filter((r) => audience === "all" || levelFrom(r.stays, r.orders, r.level_override).key === audience).map((r) => r.token);
}
// ---------- email confirmat si card de membru ----------
async function sendVerifyCode(env, g) {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  // emailurile pot ajunge cu intarziere sau pe rand, asa ca raman valabile si ultimele coduri trimise
  const row = await env.DB.prepare("SELECT verify_code_hash, verify_expires FROM guests WHERE id = ?").bind(g.id).first();
  const kept = row?.verify_code_hash && row.verify_expires > Date.now() ? row.verify_code_hash.split(",") : [];
  await env.DB.prepare("UPDATE guests SET verify_code_hash = ?, verify_expires = ?, verify_attempts = 0 WHERE id = ?")
    .bind([await sha256(`${g.id}:${code}`), ...kept].slice(0, 3).join(","), Date.now() + 30 * 60000, g.id).run();
  return mailVerifyCode(env, g, code);
}
// Rezervarile facute cu acelasi email intra in cont doar dupa ce emailul e confirmat, altfel oricine le-ar vedea scriind adresa altcuiva.
async function memberCard(env, g) {
  if (!g.email_verified_at) return { state: "verify", codeSent: !!g.verify_code_hash && g.verify_expires > Date.now() };
  await env.DB.prepare("UPDATE bookings SET guest_id = ? WHERE guest_id IS NULL AND lower(guest_email) = ?").bind(g.id, g.email).run();
  const has = await env.DB.prepare("SELECT 1 FROM bookings WHERE lower(guest_email) = ? AND status = 'confirmed' LIMIT 1").bind(g.email).first();
  if (!has) return { state: "no_booking" };
  return { state: "active", number: `GF-${String(g.id).padStart(6, "0")}`, since: new Date(g.created_at).getUTCFullYear() };
}

// Codul QR al contului: numarul de membru + o semnatura, ca sa nu poata fi inventat. Apare doar in aplicatie, cu notificarile pornite.
const APP_DISCOUNT = 10; // reducerea pentru membrii cu aplicatia, afisata la scanarea codului
const OWNER_DISCOUNT = 15; // reducerea proprietarilor din complex
const memberNo = (id) => `GF-${String(id).padStart(6, "0")}`;
const memberSig = async (env, no) => (await sha256(`${env.CLUB_QR_KEY || env.SPA_TG_SECRET || "gf"}:club:${no}`)).slice(0, 12);
async function memberQr(env, g) {
  const push = await env.DB.prepare("SELECT 1 FROM push_devices WHERE guest_id = ? LIMIT 1").bind(g.id).first();
  if (!push) return { needPush: true };
  const no = memberNo(g.id);
  return { number: no, url: `${env.SITE_URL}/club/?c=${no}&s=${await memberSig(env, no)}` };
}

// la fel pentru proprietari (GP-000012): doar cu aplicatia si notificarile pornite pe contul de proprietar
async function ownerQr(env, a) {
  if (a.role === "bistro") return null;
  const push = await env.DB.prepare("SELECT 1 FROM push_devices WHERE admin_id = ? LIMIT 1").bind(a.id).first();
  if (!push) return { needPush: true };
  const no = `GP-${String(a.id).padStart(6, "0")}`;
  return { number: no, url: `${env.SITE_URL}/club/?c=${no}&s=${await memberSig(env, no)}` };
}

async function requireGuest(req, env) {
  const g = await optionalGuest(req, env);
  if (!g) fail(401, "unauthorized");
  return g;
}
async function guestSession(env, id) {
  const token = randomHex();
  await env.DB.prepare("INSERT INTO guest_sessions (token_hash, guest_id, expires_at) VALUES (?,?,?)")
    .bind(await sha256(token), id, Date.now() + GUEST_SESSION_DAYS * 86400000).run();
  return token;
}
const cleanEmail = (v) => {
  const email = String(v || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) fail(400, "invalid_email");
  return email;
};
const cleanPassword = (v) => {
  const pw = String(v || "");
  if (pw.length < 8 || pw.length > 200 || !/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) fail(400, "weak_password");
  return pw;
};

async function guestRoutes(req, env, ctx, parts) {
  const [first] = parts;
  if (first === "register" && req.method === "POST") {
    const b = await readJson(req);
    if (b.website) return json({ ok: true }, 201); // capcana pentru boti
    if (b.accept !== true) fail(400, "accept_required");
    const email = cleanEmail(b.email);
    const name = String(b.name || "").trim();
    const phone = String(b.phone || "").trim();
    if (name.length < 2 || name.length > 100) fail(400, "invalid_name");
    if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) fail(400, "invalid_phone");
    const pw = cleanPassword(b.password);
    await rateLimit(env, `register:${clientIp(req)}`, 10, 3600000);
    if (await env.DB.prepare("SELECT 1 FROM admins WHERE email = ?").bind(email).first()) fail(409, "email_taken");
    const res = await env.DB.prepare(
      "INSERT OR IGNORE INTO guests (email, pass_hash, name, phone, lang, created_at) VALUES (?,?,?,?,?,?)"
    ).bind(email, await makePassword(pw), name, phone, b.lang === "en" ? "en" : "ro", Date.now()).run();
    if (!res.meta.changes) fail(409, "email_taken");
    await sendVerifyCode(env, { id: res.meta.last_row_id, email, lang: b.lang === "en" ? "en" : "ro" }).catch((e) => console.error("verify", e));
    return json({ token: await guestSession(env, res.meta.last_row_id) }, 201);
  }
  if (first === "login" && req.method === "POST") {
    const b = await readJson(req);
    if (b.challenge) return json({ ...(await adminVerifyCode(env, b)), admin: true });
    const email = String(b.email || "").trim().toLowerCase();
    const pw = String(b.password || "");
    const lock = await env.DB.prepare("SELECT until FROM login_fails WHERE email = ?").bind(email).first();
    if (lock && lock.until > Date.now()) fail(429, "too_many_requests");
    // acelasi email poate avea cont de proprietar si de oaspete: decide parola care se potriveste, proprietarul intai
    const ad = await env.DB.prepare("SELECT id, email, role, pass_hash FROM admins WHERE email = ?").bind(email).first();
    const gu = await env.DB.prepare("SELECT id, pass_hash FROM guests WHERE email = ?").bind(email).first();
    const a = ad && (await verifyPassword(pw, ad.pass_hash)) ? ad : null;
    const g = !a && gu && (await verifyPassword(pw, gu.pass_hash)) ? gu : null;
    if (!a && !g) {
      await env.DB.prepare(
        `INSERT INTO login_fails (email, count, until) VALUES (?1, 1, 0)
         ON CONFLICT(email) DO UPDATE SET count = count + 1, until = CASE WHEN count + 1 >= 8 THEN ?2 ELSE 0 END`
      ).bind(email, Date.now() + 15 * 60000).run();
      fail(401, "bad_login");
    }
    await env.DB.prepare("DELETE FROM login_fails WHERE email = ?").bind(email).run();
    if (g) return json({ token: await guestSession(env, g.id) });
    // acelasi ecran de cont pentru toti: proprietarii si administratorii ajung in panou, dupa codul de pe email
    return json({ ...(await adminSecondStep(env, a, b)), admin: true });
  }
  if (first === "forgot" && req.method === "POST") {
    const b = await readJson(req);
    const email = cleanEmail(b.email);
    await rateLimit(env, `forgot:${clientIp(req)}`, 5, 3600000);
    await rateLimit(env, `forgot:${email}`, 3, 3600000);
    const g = await env.DB.prepare("SELECT * FROM guests WHERE email = ?").bind(email).first();
    if (g) {
      const token = randomHex();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM guest_resets WHERE guest_id = ? OR expires_at < ?").bind(g.id, Date.now()),
        env.DB.prepare("INSERT INTO guest_resets (token_hash, guest_id, expires_at) VALUES (?,?,?)").bind(await sha256(token), g.id, Date.now() + 3600000),
      ]);
      ctx.waitUntil(mailGuestReset(env, g, token));
    }
    return json({ ok: true }); // acelasi raspuns, ca sa nu se afle cine are cont
  }
  if (first === "reset" && req.method === "POST") {
    const b = await readJson(req);
    await rateLimit(env, `reset:${clientIp(req)}`, 20, 3600000);
    const pw = cleanPassword(b.password);
    const row = await env.DB.prepare("SELECT guest_id FROM guest_resets WHERE token_hash = ? AND expires_at > ?")
      .bind(await sha256(String(b.token || "")), Date.now()).first();
    if (!row) fail(400, "reset_expired");
    await env.DB.batch([
      // linkul a ajuns pe email, deci adresa e confirmata
      env.DB.prepare("UPDATE guests SET pass_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").bind(await makePassword(pw), Date.now(), row.guest_id),
      env.DB.prepare("DELETE FROM guest_resets WHERE guest_id = ?").bind(row.guest_id),
      env.DB.prepare("DELETE FROM guest_sessions WHERE guest_id = ?").bind(row.guest_id),
    ]);
    return json({ ok: true });
  }

  const g = await requireGuest(req, env);
  if (first === "chats" && req.method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT c.property_slug AS slug, c.unread_guest AS unread, c.last_at, p.name,
         (SELECT body FROM messages m WHERE m.chat_id = c.id ORDER BY m.id DESC LIMIT 1) AS last
       FROM chats c JOIN properties p ON p.slug = c.property_slug WHERE c.guest_id = ? ORDER BY c.last_at DESC LIMIT 50`
    ).bind(g.id).all();
    return json({ chats: results });
  }
  if (first === "chat" && parts[1]) {
    const p = await getProperty(env, parts[1]);
    if (!p) fail(404, "not_found");
    if (req.method === "GET") {
      const chat = await env.DB.prepare("SELECT id, unread_guest FROM chats WHERE property_slug = ? AND guest_id = ?").bind(p.slug, g.id).first();
      if (chat?.unread_guest) await env.DB.prepare("UPDATE chats SET unread_guest = 0 WHERE id = ?").bind(chat.id).run();
      return json({ propertyName: p.name, messages: chat ? await threadOf(env, chat.id) : [] });
    }
    if (req.method === "POST") {
      const b = await readJson(req);
      const body = cleanMessage(b.body);
      await rateLimit(env, `chat:${g.id}`, 40, 3600000);
      const now = Date.now();
      const chat = await env.DB.prepare(
        `INSERT INTO chats (property_slug, guest_id, unread_owner, last_at) VALUES (?1, ?2, 1, ?3)
         ON CONFLICT(property_slug, guest_id) DO UPDATE SET unread_owner = unread_owner + 1, last_at = ?3 RETURNING id, unread_owner`
      ).bind(p.slug, g.id, now).first();
      await env.DB.prepare("INSERT INTO messages (chat_id, sender, body, created_at) VALUES (?, 'guest', ?, ?)").bind(chat.id, body, now).run();
      ctx.waitUntil(notifyOwner(env, p, g, body, chat.unread_owner === 1).catch((e) => console.error("chat", e)));
      return json({ ok: true }, 201);
    }
  }
  if (first === "verify" && parts[1] === "send" && req.method === "POST") {
    if (g.email_verified_at) return json({ ok: true });
    await rateLimit(env, `verify-send:${g.id}`, 3, 3600000);
    await sendVerifyCode(env, g);
    return json({ ok: true });
  }
  if (first === "verify" && !parts[1] && req.method === "POST") {
    if (g.email_verified_at) return json({ ok: true });
    const code = String((await readJson(req)).code || "").replace(/\D/g, "");
    if (!g.verify_code_hash || g.verify_expires < Date.now() || g.verify_attempts >= 6) fail(400, "code_expired");
    if (!g.verify_code_hash.split(",").includes(await sha256(`${g.id}:${code}`))) {
      await env.DB.prepare("UPDATE guests SET verify_attempts = verify_attempts + 1 WHERE id = ?").bind(g.id).run();
      fail(400, "code_invalid");
    }
    await env.DB.prepare("UPDATE guests SET email_verified_at = ?, verify_code_hash = NULL, verify_expires = NULL, verify_attempts = 0 WHERE id = ?").bind(Date.now(), g.id).run();
    return json({ ok: true });
  }
  if (first === "logout" && req.method === "POST") {
    const m = req.headers.get("authorization").match(/^Bearer (.+)$/);
    await env.DB.prepare("DELETE FROM guest_sessions WHERE token_hash = ?").bind(await sha256(m[1])).run();
    return json({ ok: true });
  }
  if (first === "me" && req.method === "GET") {
    const card = await memberCard(env, g); // leaga rezervarile, deci inaintea listelor si a nivelului
    const { results } = await env.DB.prepare(
      `SELECT b.code, b.checkin, b.checkout, b.status, b.total, b.discount, p.name AS property_name
       FROM bookings b JOIN properties p ON p.slug = b.property_slug WHERE b.guest_id = ? ORDER BY b.checkin DESC LIMIT 50`
    ).bind(g.id).all();
    const level = await guestLevel(env, g);
    const offers = await guestOffers(env, g, level);
    const bistro = await guestDeal(env, g, "bistro");
    const orders = await env.DB.prepare(
      `SELECT o.* FROM orders o WHERE o.guest_id = ?1 OR EXISTS (
         SELECT 1 FROM bookings b JOIN properties p ON p.slug = b.property_slug
         WHERE b.guest_id = ?1 AND b.status = 'confirmed' AND p.name = o.apartment
           AND o.created_at >= CAST(strftime('%s', b.checkin) AS INTEGER) * 1000 - 10800000
           AND o.created_at < (CAST(strftime('%s', b.checkout) AS INTEGER) + 86400) * 1000
       ) ORDER BY o.created_at DESC LIMIT 50`
    ).bind(g.id).all();
    return json({
      name: g.name, email: g.email, phone: g.phone, level, card, qr: await memberQr(env, g), bookings: results, orders: orders.results.map(orderView), bistro: { pct: bistro.pct, title: bistro.title, key: bistro.key },
      offers: offers.map((o) => ({ id: o.id, title: personal(o.title, g), body: personal(o.body, g), kind: o.kind, pct: o.pct, validTo: o.valid_to })),
    });
  }
  if (first === "me" && req.method === "DELETE") {
    const b = await readJson(req);
    await rateLimit(env, `delete:${g.id}`, 8, 3600000);
    if (!(await verifyPassword(String(b.password || ""), g.pass_hash))) fail(401, "bad_login");
    // rezervarile raman pentru evidenta proprietarului, fara legatura cu contul; mesajele se sterg
    await env.DB.batch([
      env.DB.prepare("DELETE FROM messages WHERE chat_id IN (SELECT id FROM chats WHERE guest_id = ?)").bind(g.id),
      env.DB.prepare("DELETE FROM chats WHERE guest_id = ?").bind(g.id),
      env.DB.prepare("UPDATE bookings SET guest_id = NULL WHERE guest_id = ?").bind(g.id),
      env.DB.prepare("UPDATE orders SET guest_id = NULL WHERE guest_id = ?").bind(g.id),
      env.DB.prepare("DELETE FROM guest_sessions WHERE guest_id = ?").bind(g.id),
      env.DB.prepare("DELETE FROM guest_resets WHERE guest_id = ?").bind(g.id),
      env.DB.prepare("UPDATE push_devices SET guest_id = NULL WHERE guest_id = ?").bind(g.id),
      env.DB.prepare("DELETE FROM guests WHERE id = ?").bind(g.id),
    ]);
    return json({ ok: true });
  }
  fail(404, "not_found");
}

// ---------- intretinere fara cron ----------
// Contul Cloudflare a atins limita gratuita de 5 cron-uri, asa ca lucrarile periodice pornesc la cererile primite.
// Fiecare lucrare e revendicata atomic, ca cererile simultane sa nu o porneasca de doua ori.
async function claim(env, key, everyMs) {
  const now = Date.now();
  const r = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
     RETURNING count`).bind(key, now, now - everyMs).first();
  return r.count === 1;
}

// Aduce calendarul extern daca e mai vechi decat maxAgeMs. Asteapta putin, ca vizitatorul sa vada deja datele noi;
// daca Booking raspunde greu, cererea continua si sincronizarea se termina in fundal.
async function freshen(env, ctx, p, maxAgeMs) {
  if (!p.ical_import_url || p.ical_paused || !(await claim(env, `ical:${p.slug}`, maxAgeMs))) return;
  const job = syncIcal(env, p);
  ctx.waitUntil(job);
  await Promise.race([job, new Promise((resolve) => setTimeout(resolve, ICAL_WAIT_MS))]);
}

async function maintain(env, ctx) {
  if (await claim(env, "expire-pending", 10 * 60000)) ctx.waitUntil(expirePending(env));
  if (pushEnabled(env) && await claim(env, "owner-notices", 60000)) ctx.waitUntil(sendOwnerNotices(env).catch((e) => console.error("owner notices", e)));
  if (pushEnabled(env) && await claim(env, "owner-push-schedules", 60000)) ctx.waitUntil(sendScheduledOwnerPushes(env).catch((e) => console.error("owner push schedules", e)));
  if (env.BREVO_API_KEY && await claim(env, "brevo-keepalive", 30 * 86400000)) ctx.waitUntil(brevoKeepAlive(env));
  if (env.BISTRO_TG_TOKEN && await claim(env, "meals-announce", 2 * 60000)) ctx.waitUntil(announceMeals(env).then(() => dailyMeals(env)).catch((e) => console.error("meals tg", e)));
  if (await claim(env, "checkin-reminders", 30 * 60000)) ctx.waitUntil(sendCheckinReminders(env).catch((e) => console.error("checkin reminders", e)));
  if (await claim(env, "review-requests", 30 * 60000)) ctx.waitUntil(sendReviewRequests(env).catch((e) => console.error("review", e)));
  if (await claim(env, "checkin-purge", 6 * 3600000)) ctx.waitUntil(purgeCheckins(env).catch((e) => console.error("checkin purge", e)));
  // reia traducerile lipsa sau esuate (si pe cele vechi, de dinainte de traducere)
  if (env.AI && await claim(env, "translate-listings", 15 * 60000)) ctx.waitUntil((async () => {
    const { results } = await env.DB.prepare("SELECT slug FROM properties WHERE dynamic = 1 ORDER BY (text_en IS NULL) DESC LIMIT 20").all();
    for (const r of results) await translateListing(env, r.slug).catch((e) => console.error("traducere", r.slug, e));
  })());
}

// Proprietarii care inca nu au un apartament publicat (fara conturile complexului, @green-future.ro).
const OWNERS_NEW = `admin_id IN (SELECT a.id FROM admins a WHERE a.role = 'owner' AND a.email NOT LIKE '%@green-future.ro'
  AND NOT EXISTS (SELECT 1 FROM admin_properties ap JOIN properties p ON p.slug = ap.property_slug WHERE ap.admin_id = a.id AND p.status = 'published'))`;

// Anunturi catre proprietari puse direct in baza de date (tabela owner_notices); pleaca la urmatoarea cerere.
async function sendOwnerNotices(env) {
  const { results } = await env.DB.prepare("SELECT * FROM owner_notices WHERE sent_at IS NULL ORDER BY id LIMIT 3").all();
  for (const n of results) {
    // audience: owners_new, admin:<id> (un singur cont) sau, implicit, toti proprietarii
    const one = /^admin:(\d+)$/.exec(n.audience || "");
    const where = one ? "WHERE admin_id = ?" : n.audience === "owners_new" ? `WHERE ${OWNERS_NEW}` : "WHERE admin_id IS NOT NULL";
    const q = env.DB.prepare(`SELECT token FROM push_devices ${where}`);
    const { results: devs } = await (one ? q.bind(Number(one[1])) : q).all();
    const r = devs.length ? await pushTo(env, devs.map((d) => d.token), { title: n.title, body: n.body, url: n.url || "/admin/" }) : { sent: 0, failed: 0 };
    await env.DB.prepare("UPDATE owner_notices SET sent_at = ?, sent = ?, failed = ? WHERE id = ?").bind(Date.now(), r.sent || 0, r.failed || 0, n.id).run();
  }
}

// Cele mai putine apartamente in care incap toti oaspetii; la acelasi numar, cel mai mic pret.
function bestCombo(pool, guests) {
  const list = [...pool].sort((a, b) => a.total - b.total).slice(0, 12);
  for (let size = 2; size <= Math.min(4, list.length); size++) {
    let best = null;
    const walk = (start, picked) => {
      if (picked.length === size) {
        const room = picked.reduce((sum, p) => sum + p.capacity, 0);
        const total = picked.reduce((sum, p) => sum + p.total, 0);
        if (room >= guests && (!best || total < best.total)) best = { items: picked, total };
        return;
      }
      for (let i = start; i < list.length; i++) walk(i + 1, [...picked, list[i]]);
    };
    walk(0, []);
    if (best) {
      let left = guests;
      return {
        total: best.total, guests,
        items: [...best.items].sort((a, b) => b.capacity - a.capacity).map((p) => {
          const here = Math.min(left, p.capacity);
          left -= here;
          return { slug: p.slug, name: p.name, guests: here, total: p.total, nights: p.nights };
        }),
      };
    }
  }
  return null;
}

// ---------- rute ----------
async function api(req, env, ctx, url) {
  const parts = url.pathname.split("/").filter(Boolean).slice(1).map(decodeURIComponent);
  const [first, second, third] = parts;

  // webhook Stripe: fara CORS, fara rate limit, fara maintain (Stripe asteapta raspuns rapid)
  if (first === "stripe" && second === "webhook" && req.method === "POST") {
    return handleStripeWebhook(req, env, ctx);
  }
  // rezolvare session id -> cod rezervare (folosit de pagina /rezervare/succes cand Stripe trimite doar session_id)
  if (first === "stripe" && second === "session" && third && req.method === "GET") {
    const b = await env.DB.prepare("SELECT code, status, payment_status FROM bookings WHERE stripe_session_id = ?").bind(third).first();
    if (!b) return json({ error: "not_found" }, 404);
    return json({ code: b.code, status: b.status, paymentStatus: b.payment_status });
  }

  // botul Telegram al piscinei (verificat cu secretul webhook-ului)
  if (first === "tg" && second === "bistro" && third === "diag") return bistroTelegramDiag(req, env, url);
  if (first === "tg" && second === "bistro" && !third && req.method === "POST") return bistroTelegramWebhook(req, env, ctx);
  if (first === "tg" && second === "spa" && third === "diag") return spaTelegramDiag(req, env, url);
  if (first === "tg" && second === "spa" && !third && req.method === "POST") return spaTelegramWebhook(req, env, ctx);

  await maintain(env, ctx);

  if (first === "admin") return adminRoutes(req, env, ctx, parts.slice(1));
  if (first === "guest") return guestRoutes(req, env, ctx, parts.slice(1));

  if (first === "menu" && !second && req.method === "GET") return json(await publicMenu(env));
  if (first === "menu" && second === "photos" && third && req.method === "GET") {
    const row = await env.DB.prepare("SELECT data FROM menu_photos WHERE item_id = ?").bind(third).first();
    if (!row) return new Response("Not found", { status: 404, headers: CORS });
    return new Response(new Uint8Array(row.data), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", ...CORS } });
  }
  // poza de profil a proprietarului, pentru pagina apartamentului
  if (first === "hosts" && second && third === "payqr" && req.method === "GET") {
    const row = await env.DB.prepare("SELECT pay_qr FROM admins WHERE id = ? AND pay_qr IS NOT NULL").bind(Number(second)).first();
    if (!row) return new Response("Not found", { status: 404, headers: CORS });
    return new Response(new Uint8Array(row.pay_qr), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", ...CORS } });
  }
  if (first === "hosts" && second && third === "photo" && req.method === "GET") {
    const row = await env.DB.prepare("SELECT photo FROM admins WHERE id = ? AND photo IS NOT NULL").bind(Number(second)).first();
    if (!row) return new Response("Not found", { status: 404, headers: CORS });
    return new Response(new Uint8Array(row.photo), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", ...CORS } });
  }
  if (first === "photos" && second && req.method === "GET") {
    const row = await env.DB.prepare("SELECT data, src FROM property_photos WHERE id = ?").bind(Number(second)).first();
    if (!row) return new Response("Not found", { status: 404, headers: CORS });
    if (row.src) return new Response(null, { status: 302, headers: { location: new URL(row.src, url).href, "cache-control": "public, max-age=86400", ...CORS } });
    return new Response(new Uint8Array(row.data), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", ...CORS } });
  }
  if (first === "apartments" && req.method === "GET") {
    const { results } = await env.DB.prepare("SELECT name FROM properties WHERE status = 'published' ORDER BY name").all();
    return json({ apartments: results.map((r) => r.name) });
  }
  if (first === "listings" && req.method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT p.slug, p.name, p.capacity, p.room_type, p.tagline, p.base_price, p.booking_url, p.booking_score, p.booking_count, p.text_en, p.description, p.story, p.amenities,
         (SELECT id FROM property_photos f WHERE f.property_slug = p.slug ORDER BY position, id LIMIT 1) AS photo
       FROM properties p WHERE p.status = 'published' AND p.dynamic = 1 ORDER BY p.name`
    ).all();
    const lang = url.searchParams.get("lang") === "en" ? "en" : "ro";
    return json({ listings: results.map((p) => ({ slug: p.slug, name: p.name, capacity: p.capacity, roomType: listingText(p, lang).roomType, tagline: listingText(p, lang).tagline, basePrice: p.base_price, photo: p.photo ? photoUrl(p.photo) : null, booking: bookingOf(p) })) });
  }

  if (first === "reviews" && second) {
    await rateLimit(env, `review:${clientIp(req)}`, 60, 3600000);
    const b = await reviewBooking(env, second, url.searchParams.get("t"));
    const existing = await env.DB.prepare("SELECT 1 FROM reviews WHERE booking_id = ?").bind(b.id).first();
    if (req.method === "GET") {
      const p = await getProperty(env, b.property_slug);
      return json({ propertyName: p.name, checkin: b.checkin, checkout: b.checkout, done: !!existing });
    }
    if (req.method === "POST") {
      if (existing) fail(409, "already_reviewed");
      const body = await readJson(req);
      // note pe categorii, ca pe Booking; nota generala e media lor
      const cats = {};
      for (const k of REVIEW_CATS) {
        const n = Number(body.scores?.[k]);
        if (!Number.isInteger(n) || n < 1 || n > 10) fail(400, "invalid_score");
        cats[k] = n;
      }
      const score = Math.round(REVIEW_CATS.reduce((s, k) => s + cats[k], 0) / REVIEW_CATS.length * 10) / 10; // cu o zecimala, ca pe Booking
      const text = String(body.body || "").trim().slice(0, 1000);
      const author = b.guest_name.trim().split(/\s+/)[0].slice(0, 40);
      const r = await env.DB.prepare(
        `INSERT OR IGNORE INTO reviews (booking_id, property_slug, score, body, author, lang, created_at, ${REVIEW_CATS.join(", ")}) VALUES (?,?,?,?,?,?,?${",?".repeat(REVIEW_CATS.length)})`
      ).bind(b.id, b.property_slug, score, text, author, b.lang, Date.now(), ...REVIEW_CATS.map((k) => cats[k])).run();
      if (!r.meta.changes) fail(409, "already_reviewed");
      const p = await getProperty(env, b.property_slug);
      const line = `Curățenie ${cats.cleanliness} · confort ${cats.comfort} · facilități ${cats.facilities} · locație ${cats.location} · gazda ${cats.host} · calitate-preț ${cats.value}`;
      ctx.waitUntil(pushToStaff(env, p.slug, { title: `Recenzie nouă: ${score}/10, ${p.name}`, body: (text || line).slice(0, 180), url: "/admin/#recenzii" }).catch(() => {}));
      ctx.waitUntil(telegram(env, `⭐ Recenzie nouă: ${score}/10 · ${p.name}\nDe la: ${author}\n${line}${text ? `\n„${text.slice(0, 600)}”` : ""}`));
      if (p.owner_email) ctx.waitUntil(mailChat(env, p.owner_email, `Recenzie nouă: ${score}/10 · ${p.name}`, `${author}: ${line}.${text ? ` „${text}”` : ""}`, `${env.SITE_URL}/admin/`, "ro").catch(() => {}));
      return json({ ok: true }, 201);
    }
  }

  // formularul "Scrie proprietarului" pentru vizitatorii fara cont: cererea merge pe emailul proprietarului
  if (first === "properties" && second && third === "inquiry" && req.method === "POST") {
    await rateLimit(env, `inquiry:${clientIp(req)}`, 5, 3600000);
    const p = await getProperty(env, second);
    if (!p || p.status !== "published") fail(404, "not_found");
    const b = await readJson(req);
    if (b.website) return json({ ok: true }); // capcana pentru roboti
    const s = (v, n) => String(v || "").trim().slice(0, n);
    const q = { name: s(b.name, 80), email: s(b.email, 120).toLowerCase(), phone: s(b.phone, 30), checkin: s(b.checkin, 10), checkout: s(b.checkout, 10), guests: s(b.guests, 3), message: s(b.message, 2000) };
    if (q.name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.email) || q.message.length < 5) fail(400, "invalid_value");
    const ok = await mailInquiry(env, p.owner_email || env.MAIL_FROM, p, q, `${env.SITE_URL}${aptPath(p.slug, "ro")}`);
    ctx.waitUntil(telegram(env, `✉️ Cerere prin formular · ${p.name}
De la: ${q.name} <${q.email}>${q.phone ? ` · ${q.phone}` : ""}${q.checkin ? `
${q.checkin} → ${q.checkout} · ${q.guests} pers.` : ""}
${q.message.slice(0, 600)}`));
    if (!ok) fail(502, "mail_failed");
    return json({ ok: true });
  }
  if (first === "properties" && req.method === "GET") {
    // pagina fixa (Studio Dandelion): pozele puse din panou
    if (third === "photos") {
      const p = await getProperty(env, second);
      if (!p || p.dynamic) fail(404, "not_found");
      return json({ photos: (await photoList(env, p.slug)).map((x) => x.url) });
    }
    if (third === "details") {
      const p = await getProperty(env, second);
      if (!p || !p.dynamic || p.status !== "published") fail(404, "not_found");
      const tx = listingText(p, url.searchParams.get("lang") === "en" ? "en" : "ro");
      return json({
        slug: p.slug, name: p.name, capacity: p.capacity, roomType: tx.roomType, tagline: tx.tagline, description: tx.description, story: tx.story,
        amenities: withComplex(tx.amenities, url.searchParams.get("lang") === "en" ? "en" : "ro"), photos: (await photoIds(env, p.slug)).map(photoUrl), booking: bookingOf(p),
        basePrice: p.base_price > 0 ? p.base_price : null, bookable: isBookable(p),
        bookingReviews: (() => { try { return (JSON.parse(p.booking_reviews || "[]") || []).slice(0, 12); } catch { return []; } })(),
      });
    }
    // pagina fixa (Studio Dandelion) isi ia facilitatile de aici, ca proprietarul sa le poata schimba din panou
    if (third === "contact") {
      const p = await getProperty(env, second);
      if (!p || p.status !== "published") fail(404, "not_found");
      // gazda = proprietarul legat de apartament (nu administratorul site-ului)
      const host = await env.DB.prepare(
        "SELECT a.id, a.display_name, a.phone, a.photo_at FROM admin_properties ap JOIN admins a ON a.id = ap.admin_id WHERE ap.property_slug = ? AND a.role = 'owner' ORDER BY a.id LIMIT 1"
      ).bind(p.slug).first();
      let d = String(p.owner_phone || host?.phone || "").replace(/\D/g, "");
      if (d.startsWith("00")) d = d.slice(2);
      else if (d.startsWith("0")) d = "40" + d.slice(1);
      return json({
        whatsapp: d.length >= 10 && d.length <= 15 ? d : null, name: p.name,
        host: host && (host.display_name || host.photo_at) ? { name: host.display_name || null, photo: host.photo_at ? `/api/hosts/${host.id}/photo?v=${host.photo_at}` : null } : null,
      });
    }
    if (third === "amenities") {
      const p = await getProperty(env, second);
      if (!p) fail(404, "not_found");
      const lang = url.searchParams.get("lang") === "en" ? "en" : "ro";
      const own = listingText(p, lang).amenities || [];
      return json({ amenities: own.length ? withComplex(own, lang) : [] });
    }
    if (third === "reviews") {
      const p = await getProperty(env, second);
      if (!p) fail(404, "not_found");
      return json(await publicReviews(env, p.slug));
    }
    if (!second) {
      const { results: all } = await env.DB.prepare("SELECT * FROM properties WHERE status = 'published' AND active = 1 AND base_price > 0 ORDER BY name").all();
    const results = all.filter(isBookable);
      return json({ properties: results.map(publicProperty) });
    }
    if (third === "calendar") {
      const p = await bookableProperty(env, second);
      await freshen(env, ctx, p, ICAL_MAX_AGE_MS);
      return json(await calendar(env, p));
    }
  }

  if (first === "quote" && req.method === "POST") {
    await rateLimit(env, `quote:${clientIp(req)}`, 300, 3600000);
    const b = await readJson(req);
    const p = await bookableProperty(env, String(b.slug || ""));
    const account = await optionalGuest(req, env);
    const ages = Array.isArray(b.childrenAges) ? b.childrenAges.map((a) => Math.trunc(Number(a))).filter((a) => a === 0 || (a >= 2 && a <= 14)) : [];
    const adults = Number.isInteger(b.adults) && b.adults > 0 ? b.adults : undefined;
    return json(await quote(env, p, b.checkin, b.checkout, Math.trunc(Number(b.guests)) || 0, await guestDeal(env, account, "stay"), { adults, ages, extras: b.extras }));
  }

  if (first === "search" && req.method === "GET") {
    await rateLimit(env, `search:${clientIp(req)}`, 300, 3600000);
    const checkin = url.searchParams.get("checkin");
    const checkout = url.searchParams.get("checkout");
    const guests = Math.trunc(Number(url.searchParams.get("guests"))) || 1;
    if (!isDate(checkin) || !isDate(checkout) || checkin >= checkout) fail(400, "invalid_dates");
    const { results: all } = await env.DB.prepare("SELECT * FROM properties WHERE status = 'published' AND active = 1 AND base_price > 0").all();
    const results = all.filter(isBookable);
    await Promise.all(results.map((p) => freshen(env, ctx, p, ICAL_MAX_AGE_MS)));
    const out = [];
    for (const p of results) {
      try {
        const q = await quote(env, p, checkin, checkout, guests);
        out.push({ slug: p.slug, available: q.available, nights: q.nights, total: q.total, currency: "lei" });
      } catch (e) {
        if (!(e instanceof Fail)) throw e;
        out.push({ slug: p.slug, available: false, reason: e.code, ...e.extra });
      }
    }
    // niciun apartament nu e bun singur: recomandam cele mai putine apartamente care incap impreuna
    let combo = null;
    if (!out.some((r) => r.available)) {
      const pool = [];
      for (const p of results) {
        try {
          const q = await quote(env, p, checkin, checkout, Math.min(guests, p.capacity));
          if (q.available) pool.push({ slug: p.slug, name: p.name, capacity: p.capacity, total: q.total, nights: q.nights });
        } catch (e) { if (!(e instanceof Fail)) throw e; }
      }
      combo = bestCombo(pool, guests);
    }
    return json({ results: out, combo });
  }

  if (first === "orders" && !second && req.method === "POST") return createOrder(req, env, ctx);

  if (first === "push" && second === "register" && req.method === "POST") {
    await rateLimit(env, `push:${clientIp(req)}`, 120, 3600000);
    const b = await readJson(req);
    const token = validPushToken(b.token);
    if (!token || !["ios", "android"].includes(b.platform)) fail(400, "invalid_token");
    // telefonul primeste alertele de proprietar doar cat timp sesiunea din panou e valida
    const admin = await adminAuth(req, env).catch((e) => { if (e instanceof Fail) return null; throw e; });
    const account = /^[a-f0-9]{64}$/.test(b.guestToken || "") ? await guestByToken(env, b.guestToken) : null;
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO push_devices (token, platform, lang, admin_id, guest_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?6, ?5, ?5)
       ON CONFLICT(token) DO UPDATE SET lang = ?3, admin_id = ?4, guest_id = ?6, updated_at = ?5`
    ).bind(token, b.platform, b.lang === "en" ? "en" : "ro", admin ? admin.id : null, now, account ? account.id : null).run();
    return json({ ok: true });
  }

  // verificarea codului QR de membru, cand personalul il scaneaza
  if (first === "club" && second === "verify" && req.method === "GET") {
    await rateLimit(env, `club:${clientIp(req)}`, 120, 3600000);
    const no = String(url.searchParams.get("c") || "");
    const m = no.match(/^G([FP])-(\d{6})$/);
    if (!m || url.searchParams.get("s") !== (await memberSig(env, no))) return json({ valid: false });
    if (no === "GP-000000") return json({ valid: true, test: true, owner: true, number: no, name: "Proprietar de test", apartments: ["Apartament de test"], appPct: OWNER_DISCOUNT });
    if (m[1] === "P") {
      const o = await env.DB.prepare("SELECT id, email, display_name, role FROM admins WHERE id = ? AND role IN ('owner','admin')").bind(Number(m[2])).first();
      if (!o) return json({ valid: false });
      const { results } = await env.DB.prepare("SELECT p.name FROM admin_properties ap JOIN properties p ON p.slug = ap.property_slug WHERE ap.admin_id = ? ORDER BY p.name").bind(o.id).all();
      const nm = String(o.display_name || "").trim().split(/\s+/).filter(Boolean);
      return json({ valid: true, owner: true, number: no, name: nm.length > 1 ? `${nm[0]} ${nm[nm.length - 1][0]}.` : nm[0] || "Proprietar", apartments: results.map((r) => r.name), appPct: OWNER_DISCOUNT });
    }
    // cod de proba pentru personal (GF-000000): arata cum se vede o scanare reusita
    if (no === "GF-000000") return json({ valid: true, test: true, number: no, name: "Cont de test", level: "member", since: 2026, bistroPct: 0, appPct: APP_DISCOUNT });
    const g = await env.DB.prepare("SELECT * FROM guests WHERE id = ?").bind(Number(m[2])).first();
    if (!g) return json({ valid: false });
    const level = await guestLevel(env, g);
    const bistro = await guestDeal(env, g, "bistro");
    const parts = String(g.name || "").trim().split(/\s+/);
    return json({ valid: true, number: no, name: parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0] || "", level: level.key, since: new Date(g.created_at).getUTCFullYear(), bistroPct: bistro.pct || 0, appPct: APP_DISCOUNT });
  }
  if (first === "checkin" && !second) return checkinRoutes(req, env, ctx, url);
  if (first === "passes" && !second && req.method === "GET") return json(await loadPasses(env));
  if (first === "spa") return spaRoutes(req, env, ctx, url, parts);
  if (first === "bookings") {
    if (!second && req.method === "POST") return createBooking(req, env, ctx);
    if (second) {
      const token = url.searchParams.get("token");
      if (!third && req.method === "GET") {
        await rateLimit(env, `lookup:${clientIp(req)}`, 60, 3600000);
        const b = await guestBooking(env, second, token);
        const p = await getProperty(env, b.property_slug);
        const payment = b.status === "confirmed" && b.payment_status !== "paid" ? await ownerPayment(env, b.property_slug) : null;
        const email = String(b.guest_email || "").toLowerCase();
        const hasAccount = !!email && !!((await env.DB.prepare("SELECT 1 FROM guests WHERE email = ?").bind(email).first())
          || (await env.DB.prepare("SELECT 1 FROM admins WHERE email = ?").bind(email).first()));
        return json({ ...publicBooking(b, p), orders: await stayOrders(env, b, p), payment,
          account: { email: b.guest_email || null, phone: b.guest_phone || null, exists: hasAccount } });
      }
      // cont de oaspete direct din pagina rezervarii: datele vin din rezervare, iar emailul e deja dovedit prin link
      if (third === "account" && req.method === "POST") {
        await rateLimit(env, `register:${clientIp(req)}`, 10, 3600000);
        const b = await guestBooking(env, second, token);
        const body = await readJson(req);
        if (body.accept !== true) fail(400, "accept_required");
        const email = cleanEmail(b.guest_email);
        const name = String(b.guest_name || "").trim().slice(0, 100);
        const phone = String(body.phone || b.guest_phone || "").trim();
        if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) fail(400, "invalid_phone");
        const pw = cleanPassword(body.password);
        if (await env.DB.prepare("SELECT 1 FROM admins WHERE email = ?").bind(email).first()) fail(409, "email_taken");
        const now = Date.now();
        const res = await env.DB.prepare(
          "INSERT OR IGNORE INTO guests (email, pass_hash, name, phone, lang, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)"
        ).bind(email, await makePassword(pw), name || email, phone, body.lang === "en" ? "en" : "ro", now, now).run();
        if (!res.meta.changes) fail(409, "email_taken");
        const gid = res.meta.last_row_id;
        await env.DB.prepare("UPDATE bookings SET guest_id = ? WHERE guest_id IS NULL AND lower(guest_email) = ?").bind(gid, email).run();
        return json({ token: await guestSession(env, gid) }, 201);
      }
      if (third === "cancel" && req.method === "POST") {
        await rateLimit(env, `lookup:${clientIp(req)}`, 60, 3600000);
        const b = await guestBooking(env, second, token);
        const p = await getProperty(env, b.property_slug);
        if (!guestCanCancel(b, p)) fail(409, "cannot_cancel");
        const updated = await setStatus(env, b, "cancelled");
        ctx.waitUntil(Promise.allSettled([
          mailGuest(env, p, updated, "cancelled"), mailOwnerNew(env, p, updated, true),
          pushToStaff(env, p.slug, staffBookingMessage(p, updated, "Rezervare anulată de oaspete")),
        ]));
        return json(publicBooking(updated, p));
      }
      if (third === "pay" && req.method === "POST") {
        await rateLimit(env, `pay:${clientIp(req)}`, 20, 3600000);
        const b = await guestBooking(env, second, token);
        const p = await getProperty(env, b.property_slug);
        let bodyIn = {};
        try { bodyIn = await readJson(req); } catch {}
        const lang = bodyIn && bodyIn.lang === "en" ? "en" : (b.lang === "en" ? "en" : "ro");
        const returnBaseUrl = bodyIn && typeof bodyIn.returnBaseUrl === "string" ? bodyIn.returnBaseUrl : null;
        const sess = await createStripeSession(env, b, p, lang, returnBaseUrl);
        return json(sess);
      }
    }
  }
  fail(404, "not_found");
}

// ---------- Stripe payment ----------
// Plata pentru rezervari se face prin Stripe Checkout cu redirect.
// Flow: oaspete completeaza formular -> createBooking -> daca property.stripe_enabled=1 -> POST /pay -> redirect Stripe -> webhook confirma plata.
// returnBaseUrl permite ca site-uri partenere (dandelionsinaia.ro) sa se intoarca pe propriul domeniu dupa plata.
const STRIPE_ALLOWED_RETURN_HOSTS = [
  "https://greenfuturesinaia.com",
  "https://www.greenfuturesinaia.com",
  "https://dandelionsinaia.ro",
  "https://www.dandelionsinaia.ro",
];
async function createStripeSession(env, booking, property, lang, returnBaseUrl) {
  if (!env.STRIPE_SECRET_KEY) fail(500, "stripe_not_configured");
  if (!property.stripe_enabled) fail(400, "stripe_disabled_on_property");
  if (booking.payment_status === "paid") fail(409, "already_paid");
  if (booking.status === "cancelled") fail(409, "booking_cancelled");

  const defaultSite = (env.SITE_URL || "https://greenfuturesinaia.com").replace(/\/$/, "");
  const siteUrl = (returnBaseUrl && STRIPE_ALLOWED_RETURN_HOSTS.includes(returnBaseUrl.replace(/\/$/, ""))) ? returnBaseUrl.replace(/\/$/, "") : defaultSite;
  const ro = lang !== "en";
  // Stripe adauga session_id automat prin template {CHECKOUT_SESSION_ID}. Pastram si codul rezervarii ca fallback.
  const successUrl = ro
    ? `${siteUrl}/rezervare/succes/?code=${booking.code}&session_id={CHECKOUT_SESSION_ID}`
    : `${siteUrl}/en/booking/success/?code=${booking.code}&session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = ro
    ? `${siteUrl}/rezervare/anulat/?code=${booking.code}&session_id={CHECKOUT_SESSION_ID}`
    : `${siteUrl}/en/booking/cancelled/?code=${booking.code}&session_id={CHECKOUT_SESSION_ID}`;
  const productName = ro ? `Rezervare ${property.name}` : `Reservation ${property.name}`;
  const productDesc = `${booking.checkin} - ${booking.checkout}, ${booking.adults + (booking.children || 0)} ${ro ? "oaspeti" : "guests"}`;

  const body = new URLSearchParams();
  body.append("mode", "payment");
  // payment_method_types nu mai e suportat in versiunea curenta (2026+); metodele vin din Dashboard > Settings > Payment methods
  body.append("line_items[0][price_data][currency]", "ron");
  body.append("line_items[0][price_data][product_data][name]", productName);
  body.append("line_items[0][price_data][product_data][description]", productDesc);
  body.append("line_items[0][price_data][unit_amount]", String(Math.round(Number(booking.total) * 100)));
  body.append("line_items[0][quantity]", "1");
  body.append("success_url", successUrl);
  body.append("cancel_url", cancelUrl);
  if (booking.guest_email) body.append("customer_email", booking.guest_email);
  body.append("client_reference_id", booking.code);
  body.append("metadata[booking_code]", booking.code);
  body.append("metadata[property_slug]", property.slug);
  body.append("metadata[lang]", ro ? "ro" : "en");
  body.append("locale", ro ? "ro" : "en");
  body.append("expires_at", String(Math.floor(Date.now() / 1000) + 24 * 3600));

  const resp = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${String(env.STRIPE_SECRET_KEY).trim()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  const respText = await resp.text();
  let data;
  try { data = JSON.parse(respText); } catch { data = { raw: respText }; }
  if (!resp.ok) {
    console.error("stripe_create_session_error", JSON.stringify({ status: resp.status, data, sent: Object.fromEntries(body) }));
    fail(502, "stripe_error", { message: (data.error && data.error.message) || "unknown", status: resp.status });
  }

  await env.DB.prepare(
    "UPDATE bookings SET stripe_session_id = ?, updated_at = ? WHERE id = ?"
  ).bind(data.id, Date.now(), booking.id).run();

  return { url: data.url, sessionId: data.id, expiresAt: data.expires_at };
}

// Verifica semnatura Stripe (format: t=timestamp,v1=sig[,v1=sig2])
async function verifyStripeSignature(rawBody, sigHeader, secret, toleranceSec) {
  if (!sigHeader || !secret) return false;
  const parts = { v1: [] };
  for (const part of sigHeader.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === "t") parts.t = v;
    else if (k === "v1") parts.v1.push(v);
  }
  if (!parts.t || parts.v1.length === 0) return false;
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp)) return false;
  const tolerance = toleranceSec || 300;
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > tolerance) return false;

  const signedPayload = parts.t + "." + rawBody;
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sigBytes = await crypto.subtle.sign("HMAC", key, enc.encode(signedPayload));
  const expected = [...new Uint8Array(sigBytes)].map(b => b.toString(16).padStart(2, "0")).join("");
  for (const provided of parts.v1) {
    if (provided.length !== expected.length) continue;
    let match = 0;
    for (let i = 0; i < provided.length; i++) match |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
    if (match === 0) return true;
  }
  return false;
}

async function handleStripeWebhook(req, env, ctx) {
  const raw = await req.text();
  const sigHeader = req.headers.get("stripe-signature");
  if (!env.STRIPE_WEBHOOK_SECRET) {
    console.error("stripe_webhook_secret_missing");
    return json({ error: "webhook_not_configured" }, 500);
  }
  const ok = await verifyStripeSignature(raw, sigHeader, String(env.STRIPE_WEBHOOK_SECRET).trim());
  if (!ok) {
    console.error("stripe_webhook_bad_signature");
    return json({ error: "bad_signature" }, 400);
  }
  let event;
  try { event = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }

  const session = event.data && event.data.object;
  if (!session) return json({ received: true });
  if (await ownerBillingWebhook(env, event, session)) return json({ received: true });
  const code = session.client_reference_id || (session.metadata && session.metadata.booking_code);
  if (!code) return json({ received: true, note: "no_booking_code" });

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    if (session.payment_status === "paid") {
      const b = await env.DB.prepare("SELECT * FROM bookings WHERE code = ?").bind(code).first();
      if (b && b.payment_status !== "paid") {
        await env.DB.prepare(
          `UPDATE bookings SET payment_status = 'paid', stripe_payment_intent = ?,
             paid_at = ?, status = CASE WHEN status IN ('pending','confirmed') THEN 'confirmed' ELSE status END,
             updated_at = ? WHERE id = ?`
        ).bind(session.payment_intent || null, Date.now(), Date.now(), b.id).run();
        const p = await getProperty(env, b.property_slug);
        const updated = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(b.id).first();
        ctx.waitUntil(Promise.allSettled([
          mailGuest(env, p, updated, "confirmed"),
          mailOwnerNew(env, p, updated),
          pushToStaff(env, p.slug, staffBookingMessage(p, updated, "Plata confirmata")),
        ]));
      }
    }
  } else if (event.type === "checkout.session.expired") {
    const b = await env.DB.prepare("SELECT * FROM bookings WHERE code = ?").bind(code).first();
    if (b && b.payment_status === "unpaid" && b.status === "pending") {
      await env.DB.prepare("UPDATE bookings SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(Date.now(), b.id).run();
    }
  } else if (event.type === "charge.refunded" || event.type === "refund.updated") {
    // marchez rambursarea in booking (dar nu modific statusul sejurului - decide owner)
    const pi = session.payment_intent || session.id;
    if (pi) {
      await env.DB.prepare(
        "UPDATE bookings SET payment_status = 'refunded', updated_at = ? WHERE stripe_payment_intent = ?"
      ).bind(Date.now(), pi).run();
    }
  }

  return json({ received: true });
}

// ---------- plata aplicatiei de catre proprietari (abonament lunar Stripe) ----------
const OWNER_APP_PRICE_EUR = 6; // pe luna
async function stripeApi(env, path, params) {
  if (!env.STRIPE_SECRET_KEY) fail(500, "stripe_not_configured");
  const resp = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${String(env.STRIPE_SECRET_KEY).trim()}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error("stripe_api_error", path, resp.status, JSON.stringify(data.error || data));
    fail(502, "stripe_error", { message: (data.error && data.error.message) || "unknown" });
  }
  return data;
}
async function ownerBillingRoutes(req, env, a, action) {
  const row = await env.DB.prepare("SELECT email, billing_enabled, billing_status, billing_customer, billing_since FROM admins WHERE id = ?").bind(a.id).first();
  const state = { enabled: !!row.billing_enabled, status: row.billing_status || null, since: row.billing_since || null, price: OWNER_APP_PRICE_EUR, currency: "EUR" };
  if (!action && req.method === "GET") return json(state);
  if (req.method !== "POST") fail(404, "not_found");
  if (!row.billing_enabled) fail(403, "billing_not_enabled");
  const site = (env.SITE_URL || "https://greenfuturesinaia.com").replace(/\/$/, "");
  if (action === "checkout") {
    if (row.billing_status === "active") fail(409, "already_active");
    const b = new URLSearchParams();
    b.append("mode", "subscription");
    b.append("line_items[0][price_data][currency]", "eur");
    b.append("line_items[0][price_data][unit_amount]", String(OWNER_APP_PRICE_EUR * 100));
    b.append("line_items[0][price_data][recurring][interval]", "month");
    b.append("line_items[0][price_data][product_data][name]", "Green Future Sinaia - aplicația pentru proprietari");
    b.append("line_items[0][quantity]", "1");
    if (row.billing_customer) b.append("customer", row.billing_customer); else b.append("customer_email", row.email);
    b.append("client_reference_id", `owner-${a.id}`);
    b.append("metadata[kind]", "owner_app");
    b.append("metadata[admin_id]", String(a.id));
    b.append("subscription_data[metadata][kind]", "owner_app");
    b.append("subscription_data[metadata][admin_id]", String(a.id));
    b.append("locale", "ro");
    b.append("success_url", `${site}/admin/?plata=ok`);
    b.append("cancel_url", `${site}/admin/?plata=anulat`);
    const s = await stripeApi(env, "checkout/sessions", b);
    return json({ url: s.url });
  }
  if (action === "portal") {
    if (!row.billing_customer) fail(409, "no_customer");
    const b = new URLSearchParams();
    b.append("customer", row.billing_customer);
    b.append("return_url", `${site}/admin/`);
    b.append("locale", "ro");
    const s = await stripeApi(env, "billing_portal/sessions", b);
    return json({ url: s.url });
  }
  fail(404, "not_found");
}
// intoarce true daca evenimentul era despre abonamentul unui proprietar
async function ownerBillingWebhook(env, event, obj) {
  const md = obj.metadata || {};
  const now = Date.now();
  if (event.type === "checkout.session.completed" && md.kind === "owner_app") {
    const id = Number(md.admin_id);
    if (id) await env.DB.prepare(
      "UPDATE admins SET billing_status = 'active', billing_customer = ?, billing_sub = ?, billing_since = COALESCE(billing_since, ?) WHERE id = ?"
    ).bind(obj.customer || null, obj.subscription || null, now, id).run();
    return true;
  }
  if (event.type.startsWith("customer.subscription.")) {
    if (md.kind !== "owner_app" && !(await env.DB.prepare("SELECT 1 FROM admins WHERE billing_sub = ?").bind(obj.id).first())) return false;
    const status = event.type === "customer.subscription.deleted" ? "canceled" : obj.status === "active" || obj.status === "trialing" ? "active" : obj.status;
    await env.DB.prepare("UPDATE admins SET billing_status = ? WHERE billing_sub = ? OR (billing_sub IS NULL AND id = ?)").bind(status, obj.id, Number(md.admin_id) || 0).run();
    return true;
  }
  if (event.type === "invoice.payment_failed" && obj.subscription) {
    await env.DB.prepare("UPDATE admins SET billing_status = 'past_due' WHERE billing_sub = ?").bind(obj.subscription).run();
    return !!(await env.DB.prepare("SELECT 1 FROM admins WHERE billing_sub = ?").bind(obj.subscription).first());
  }
  return false;
}

async function icalExport(env, token) {
  const p = await env.DB.prepare("SELECT * FROM properties WHERE ical_token = ?").bind(token).first();
  if (!p) return new Response("Not found", { status: 404 });
  const from = addDays(today(), -30);
  const [booked, blocked] = await Promise.all([
    env.DB.prepare("SELECT code AS uid, checkin AS a, checkout AS b FROM bookings WHERE property_slug = ? AND status = 'confirmed' AND checkout > ?").bind(p.slug, from).all(),
    // perioadele venite din alte calendare nu se trimit inapoi, ca sa nu se blocheze reciproc
    env.DB.prepare("SELECT 'block-' || id AS uid, date_from AS a, date_to AS b FROM blocks WHERE property_slug = ? AND source = 'manual' AND date_to > ?").bind(p.slug, from).all(),
  ]);
  return new Response(buildIcal(p.name, [...booked.results, ...blocked.results]), {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store" },
  });
}

// pagina fixa a unui apartament (Studio Dandelion): fraza scurta si descrierea scrise din panou inlocuiesc textul din pagina
async function staticApartment(req, env, slug, en) {
  const page = await env.ASSETS.fetch(req);
  if (!page.ok || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  let p = null;
  try { p = await getProperty(env, slug); } catch {}
  if (!p || p.dynamic) return page;
  let t = { tagline: p.tagline, description: p.description };
  if (en) { try { const x = JSON.parse(p.text_en || "null"); t = { tagline: x?.tagline, description: x?.description }; } catch { t = {}; } }
  if (!t.tagline && !t.description) return page;
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const paras = String(t.description || "").split(/\n\s*\n|\n/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join("");
  let rw = new HTMLRewriter();
  if (t.tagline) rw = rw.on(".ap-tag", { element(e) { e.setInnerContent(t.tagline); } });
  if (paras) rw = rw.on("#despre .rich", { element(e) { e.setInnerContent(paras, { html: true }); } });
  const out = rw.transform(page);
  const headers = new Headers(out.headers);
  headers.set("cache-control", "no-cache");
  return new Response(out.body, { status: out.status, headers });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const ics = url.pathname.match(/^\/ical\/([a-f0-9]{40})\.ics$/);
    if (ics) return icalExport(env, ics[1]);
    if (url.pathname === "/sitemap.xml") return seoSitemap(req, env);
    if ((url.pathname === "/apartament/" || url.pathname === "/en/apartment/") && url.searchParams.get("p")) return seoApartment(req, env, url);
    if (url.pathname === "/llms.txt") return llmsTxt(env);
    const fixed = url.pathname.match(/^\/(?:apartamente|en\/apartments)\/([a-z0-9-]+)\/$/);
    if (fixed) return staticApartment(req, env, fixed[1], url.pathname.startsWith("/en/"));
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      return await api(req, env, ctx, url);
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.code, ...e.extra }, e.status);
      console.error(e);
      return json({ error: "server_error" }, 500);
    }
  },
};
