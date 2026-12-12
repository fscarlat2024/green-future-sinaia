import { ownerPayment } from "./payment.js";
// Emailuri tranzactionale prin Brevo (secretul BREVO_API_KEY, expeditor MAIL_FROM autentificat in Brevo).
// Fara cheie nu pleaca nimic; rezervarile raman vizibile in panou.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (d, lang) => new Date(d + "T00:00:00Z").toLocaleDateString(lang === "en" ? "en-GB" : "ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// token de check-in derivat din cheia apartamentului si codul rezervarii: acelasi in toate emailurile,
// fara sa-l tinem in baza de date (tokenul initial al rezervarii nu se poate reface din hash)
export async function bookingCheckinToken(p, code, purpose = "checkin") {
  if (!p?.checkin_key || !code) return "";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${p.checkin_key}:${purpose}:${code}`));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

const brevoKey = (env) => String(env.BREVO_API_KEY || "").replace(/^﻿/, "").trim();

// Brand per apartament: dandelion are propriul site + culoare proprie. Restul merg sub umbrela Green Future.
function brandOf(p) {
  if (p && p.slug === "studio-dandelion") {
    return { name: "Studio Dandelion", siteUrl: "https://dandelionsinaia.ro", headerBg: "#1B1D22", headerAccent: "#D99A2B", buttonBg: "#D99A2B", buttonFg: "#231703", page: "#141519", card: "#1B1D22", line: "#2C2F36", clubName: "Dandelion Club" };
  }
  // aceleasi culori ca site-ul: verde-negru, crem si auriu
  return { name: "Green Future Sinaia", siteUrl: null /* foloseste env.SITE_URL */, headerBg: "#0C110D", headerAccent: "#C8A45D", buttonBg: "#C8A45D", buttonFg: "#17120A", page: "#0C110D", card: "#141B15", line: "#2F392F", clubName: "Green Future Club" };
}
const brandSiteUrl = (env, brand) => brand.siteUrl || env.SITE_URL;

// Brevo dezactiveaza cheile nefolosite 90 de zile, iar un site fara rezervari poate sta atat fara emailuri.
export async function brevoKeepAlive(env) {
  const r = await fetch("https://api.brevo.com/v3/smtp/templates?limit=1", {
    headers: { "api-key": brevoKey(env), accept: "application/json" },
  });
  if (!r.ok) console.error(`Brevo keepalive ${r.status}`);
}

async function send(env, to, subject, html, replyTo, senderName) {
  const key = brevoKey(env);
  if (!key || !to) { console.log(`[mail oprit] ${to}: ${subject}`); return false; }
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      sender: { name: senderName || "Green Future Sinaia", email: env.MAIL_FROM }, to: String(to).split(",").map((e) => e.trim()).filter(Boolean).map((email) => ({ email })), subject, htmlContent: html,
      ...(replyTo ? { replyTo: { email: replyTo } } : {}),
    }),
  });
  if (!r.ok) console.error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.ok;
}

const wrap = (title, body, brand) => {
  const b = brand || brandOf(null);
  return `<div style="background:${b.page};padding:22px 10px"><div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#F1EDE3;font-size:15px;line-height:1.5">
  <div style="background:${b.headerBg};color:${b.headerAccent};padding:18px 22px;border:1px solid ${b.line};border-bottom:2px solid ${b.headerAccent};border-radius:12px 12px 0 0;font-family:Georgia,serif;font-size:20px;letter-spacing:.02em">${b.name}</div>
  <div style="background:${b.card};border:1px solid ${b.line};border-top:0;padding:22px;border-radius:0 0 12px 12px"><h2 style="margin:0 0 14px;font-family:Georgia,serif;font-weight:normal;font-size:22px;color:#F1EDE3">${title}</h2>${body}</div></div></div>`;
};

const details = (p, b, lang, brand) => {
  const clubName = (brand && brand.clubName) || "Green Future Club";
  const L = lang === "en"
    ? { code: "Booking code", apt: "Apartment", in: "Check-in", out: "Check-out", guests: "Guests", discount: `${clubName} discount`, total: "Total", pay: "to pay to the host" }
    : { code: "Cod rezervare", apt: "Apartament", in: "Sosire", out: "Plecare", guests: "Oaspeți", discount: `Reducere ${clubName}`, total: "Total", pay: "de plătit proprietarului" };
  const row = (k, v) => `<tr><td style="padding:5px 12px 5px 0;color:#C4C2B5">${k}</td><td style="padding:5px 0;color:#F1EDE3"><b>${esc(v)}</b></td></tr>`;
  return `<table style="border-collapse:collapse;font-size:15px">
    ${row(L.code, b.code)}${row(L.apt, p.name)}
    ${row(L.in, `${fmt(b.checkin, lang)}, ${p.checkin_time}`)}${row(L.out, `${fmt(b.checkout, lang)}, ${p.checkout_time}`)}
    ${row(L.guests, guestsText(b, lang))}${b.extras ? row(lang === "en" ? "Extras" : "Taxe suplimentare", esc(b.extras)) : ""}${b.discount ? row(L.discount, `-${b.discount} lei`) : ""}${row(L.total, `${b.total} lei (${b.payment_status === "paid" ? (lang === "en" ? "paid" : "plătit") : L.pay})`)}</table>`;
};

// Fara email de proprietar, rezervarea ajunge la adresa site-ului, redirectionata catre administrator.
const ownerAddress = (env, p) => p.owner_email || env.MAIL_FROM;

const COPY = {
  received: {
    ro: ["Am primit cererea ta de rezervare", "Proprietarul o verifică și primești răspunsul în cel mult 24 de ore. Perioada e reținută pentru tine până atunci."],
    en: ["We received your booking request", "The owner will review it and you will get an answer within 24 hours. The dates are held for you until then."],
  },
  confirmed: {
    ro: ["Rezervarea ta este confirmată", "Te așteptăm la __BRAND__!"],
    en: ["Your booking is confirmed", "We look forward to welcoming you at __BRAND__!"],
  },
  paid: {
    ro: ["Plata a fost primită", "Proprietarul a primit plata pentru rezervarea ta. Totul este în regulă, te așteptăm la __BRAND__!"],
    en: ["Payment received", "The host has received your payment. Everything is in order, we look forward to welcoming you at __BRAND__!"],
  },
  declined: {
    ro: ["Rezervarea nu a putut fi confirmată", "Ne pare rău, perioada aleasă nu mai este disponibilă. Nu ți s-a reținut nicio sumă."],
    en: ["Your booking could not be confirmed", "Sorry, the selected dates are no longer available. You have not been charged."],
  },
  cancelled: {
    ro: ["Rezervarea a fost anulată", "Perioada a fost eliberată. Nu ți s-a reținut nicio sumă."],
    en: ["Your booking was cancelled", "The dates have been released. You have not been charged."],
  },
  expired: {
    ro: ["Cererea de rezervare a expirat", "Proprietarul nu a răspuns în 24 de ore, așa că perioada a fost eliberată. Nu ți s-a reținut nicio sumă."],
    en: ["Your booking request expired", "The owner did not answer within 24 hours, so the dates were released. You have not been charged."],
  },
};

export async function mailGuest(env, p, b, kind, token) {
  const lang = b.lang === "en" ? "en" : "ro";
  const brand = brandOf(p);
  const isTest = b.status === "test";
  const [titleTpl, textTpl] = isTest
    ? (lang === "en"
        ? ["Test booking — not real", "This was only a test of the booking system. No real booking was made and nothing was charged."]
        : ["Rezervare de TEST — nu e reală", "Aceasta a fost doar o testare a sistemului de rezervări. Nu s-a făcut nicio rezervare reală și nu s-a reţinut nicio sumă."])
    : COPY[kind][lang];
  const title = titleTpl;
  const text = textTpl.replace("__BRAND__", brand.name);
  const testBanner = isTest
    ? `<div style="background:#c0392b;color:#fff;padding:14px 16px;border-radius:10px;margin:0 0 16px;font-size:15px;font-weight:bold">${lang === "en" ? "⚠ TEST — no real booking was made. The Green Future system is still being tested." : "⚠ TEST — nu s-a făcut nicio rezervare reală. Sistemul Green Future este încă în teste."}</div>`
    : "";
  const path = lang === "en" ? "/en/booking/" : "/rezervare/";
  const site = brandSiteUrl(env, brand);
  // butonul de administrare apare in toate emailurile: fara tokenul initial, folosim unul derivat
  const mTok = token || await bookingCheckinToken(p, b.code, "manage");
  const manage = mTok
    ? `<p style="margin-top:18px"><a href="${esc(site)}${path}?cod=${esc(b.code)}&t=${esc(mTok)}" style="background:${brand.buttonBg};color:${brand.buttonFg};padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block">${lang === "en" ? "View or cancel your booking" : "Vezi sau anulează rezervarea"}</a></p>`
    : "";
  // check-in online (buletin + regulament), cu rezervarea deja completata cand avem tokenul
  // check-in online pe site-ul apartamentului (Dandelion are pagina lui)
  const ciTok = token || await bookingCheckinToken(p, b.code);
  const checkinHref = ciTok
    ? `${site}${lang === "en" ? "/en/checkin/" : "/checkin/"}?b=${encodeURIComponent(b.code)}&t=${encodeURIComponent(ciTok)}`
    : "";
  const checkin = (kind === "confirmed" || kind === "received") && checkinHref
    ? `<p style="margin-top:18px">${lang === "en" ? "Save time on arrival: send a photo of your ID and confirm the house rules online." : "Câștigi timp la sosire: trimite poza buletinului și confirmă regulamentul online."}</p><p><a href="${esc(checkinHref)}" style="background:${brand.buttonBg};color:${brand.buttonFg};padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block">${lang === "en" ? "Online check-in" : "Check-in online"}</a></p>`
    : "";
  // plata cazarii direct la proprietar (transfer bancar / Revolut), doar la rezervarea confirmata si neplatita online
  let pay = "";
  if (kind === "confirmed" && !isTest && b.payment_status !== "paid") {
    const d = await ownerPayment(env, p.slug);
    if (d) pay = paymentHtml(d, b, lang, (env.SITE_URL || "https://greenfuturesinaia.com").replace(/\/$/, ""));
  } else if (kind === "received" && !isTest && b.payment_status !== "paid" && await ownerPayment(env, p.slug)) {
    pay = `<p style="margin-top:16px">${lang === "en" ? "After the host confirms the booking, you will receive by email how to pay: bank transfer or Revolut. Once the host receives the payment, you will get a final confirmation email." : "După ce proprietarul confirmă rezervarea, primești pe email cum faci plata: transfer bancar sau Revolut. Când proprietarul primește plata, primești un ultim email de confirmare."}</p>`;
  }
  // invitatie la cont (Green Future Club) pentru oaspetii fara cont; contul se face din pagina rezervarii, cu datele deja completate
  let club = "";
  if ((kind === "received" || kind === "confirmed") && !isTest && mTok && !brand.siteUrl && !b.guest_id) {
    const has = await env.DB.prepare("SELECT 1 FROM guests WHERE lower(email) = lower(?) UNION SELECT 1 FROM admins WHERE lower(email) = lower(?) LIMIT 1").bind(b.guest_email, b.guest_email).first().catch(() => null);
    if (!has) {
      const href = `${site}${path}?cod=${encodeURIComponent(b.code)}&t=${encodeURIComponent(mTok)}#cont`;
      club = `<div style="margin-top:20px;padding:14px 16px;border:1px solid ${brand.line};border-radius:10px">
    <p style="margin:0 0 8px"><b>${lang === "en" ? `Join ${brand.clubName}, it's free` : `Intră în ${brand.clubName}, e gratuit`}</b></p>
    <p style="margin:0 0 12px">${lang === "en" ? "Create an account in one minute, with your booking details already filled in. Members get 5% off stays after 2 stays and 10% after 5, at participating apartments, plus member-only offers at the bistro. You can also see your bookings and message the host in the app." : "Faceți-vă cont într-un minut, cu datele din rezervare deja completate. Membrii primesc 5% reducere la cazare după 2 sejururi și 10% după 5, la apartamentele participante, plus oferte doar pentru membri la bistro. În cont vedeți rezervările și puteți scrie proprietarului."}</p>
    <p style="margin:0"><a href="${esc(href)}" style="background:${brand.buttonBg};color:${brand.buttonFg};padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block">${lang === "en" ? "Create my account" : "Îmi fac cont"}</a></p>
  </div>`;
    }
  }
  return send(env, b.guest_email, `${isTest ? "[TEST] " : ""}${title} - ${b.code}`, wrap(esc(title), `${testBanner}<p>${esc(text)}</p>${details(p, b, lang, brand)}${pay}${isTest ? "" : manage}${isTest ? "" : checkin}${club}`, brand), p.owner_email, brand.name);
}

function paymentHtml(d, b, lang, site) {
  const en = lang === "en";
  const row = (k, v) => v ? `<tr><td style="padding:3px 14px 3px 0;color:#B9B2A3">${esc(k)}</td><td style="padding:3px 0"><b>${esc(v)}</b></td></tr>` : "";
  return `<div style="margin-top:20px;padding:14px 16px;border:1px solid #3a4a3a;border-radius:10px">
    <p style="margin:0 0 8px"><b>${en ? "Paying for your stay" : "Plata cazării"}</b></p>
    <p style="margin:0 0 10px">${en ? `You pay ${esc(b.total)} lei directly to the host. In the transfer details, write the booking code <b>${esc(b.code)}</b>. When the host receives the payment, you will get a confirmation email.` : `Plătiți ${esc(b.total)} lei direct proprietarului. La detaliile plății scrieți codul rezervării <b>${esc(b.code)}</b>. Când proprietarul primește plata, primiți un email de confirmare.`}</p>
    <table style="border-collapse:collapse;font-size:15px">${row(en ? "Account holder" : "Titular", d.holder)}${row("IBAN", d.iban)}${row(en ? "Bank" : "Banca", d.bank)}</table>
    ${d.revolut ? `<p style="margin:12px 0 0">${en ? "Or with Revolut:" : "Sau cu Revolut:"} <a href="${esc(d.revolut)}" style="color:#C8A45D">${esc(d.revolut.replace("https://", ""))}</a></p>` : ""}
    ${d.qr ? `<p style="margin:12px 0 0"><img src="${esc(site)}${esc(d.qr)}" alt="${en ? "Payment QR code" : "Cod QR pentru plată"}" width="180" style="border-radius:8px;background:#fff"></p>` : ""}
    ${d.note ? `<p style="margin:10px 0 0">${esc(d.note)}</p>` : ""}
  </div>`;
}

export function mailOwnerNew(env, p, b, cancelled = false) {
  const brand = brandOf(p);
  const title = cancelled ? `Rezervare anulată de oaspete: ${b.code}` : `Rezervare nouă: ${p.name}, ${b.code}`;
  const action = cancelled ? "" : b.status === "pending"
    ? `<p><b>Confirmă sau refuză în 24 de ore</b>, altfel cererea expiră.</p><p><a href="${esc(env.SITE_URL)}/admin/" style="color:#C8A45D">Deschide panoul de rezervări</a></p>`
    : `<p><a href="${esc(env.SITE_URL)}/admin/" style="color:#C8A45D">Deschide panoul de rezervări</a></p>`;
  const body = `${details(p, b, "ro", brand)}
    <p style="margin-top:16px"><b>${esc(b.guest_name)}</b><br>${esc(b.guest_email)}<br>${esc(b.guest_phone)}</p>
    ${b.note ? `<p><i>${esc(b.note)}</i></p>` : ""}${action}`;
  return send(env, ownerAddress(env, p), title, wrap(esc(title), body, brand), b.guest_email, brand.name);
}

export function mailOrder(env, o) {
  const prefix = o.demo ? "[TEST] " : "";
  const title = `${prefix}Comandă la cameră: ap. ${o.apartment}, ${o.total} lei`;
  const rows = o.items.map((i) => `<tr><td style="padding:4px 12px 4px 0">${i.qty} × ${esc(i.name)}</td><td style="padding:4px 0;text-align:right">${i.qty * i.price} lei</td></tr>`).join("");
  const body = `${o.demo ? "<p><b>Comandă de test: nu se prepară.</b></p>" : ""}
    <p><b>Apartament ${esc(o.apartment)}</b><br>${esc(o.guest_name)}, ${esc(o.guest_phone)}</p>
    <table style="border-collapse:collapse;font-size:15px">${rows}
      ${o.discount ? `<tr><td style="padding:4px 12px 0 0">Reducere Green Future Club</td><td style="padding:4px 0 0;text-align:right">-${o.discount} lei</td></tr>` : ""}
      <tr><td style="padding:8px 12px 0 0"><b>Total, pe nota camerei</b></td><td style="padding:8px 0 0;text-align:right"><b>${o.total} lei</b></td></tr></table>
    ${o.note ? `<p><i>${esc(o.note)}</i></p>` : ""}<p>Cod: ${esc(o.code)}. <a href="${esc(env.SITE_URL)}/admin/" style="color:#C8A45D">Deschide panoul</a></p>`;
  return send(env, env.RESTAURANT_EMAIL || env.MAIL_FROM, title, wrap(esc(title), body));
}

export function mailGuestReset(env, g, token) {
  const en = g.lang === "en";
  const title = en ? "Reset your password" : "Schimbă parola contului";
  const link = `${esc(env.SITE_URL)}${en ? "/en/account/" : "/cont/"}?reset=${esc(token)}`;
  const body = `<p>${en ? "Use this link within one hour to choose a new password. If you did not ask for it, ignore this email." : "Folosește linkul în cel mult o oră ca să alegi o parolă nouă. Dacă nu ai cerut asta, ignoră emailul."}</p>
    <p style="margin-top:18px"><a href="${link}" style="background:#C8A45D;color:#17120A;padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block;font-weight:bold">${title}</a></p>`;
  return send(env, g.email, title, wrap(esc(title), body));
}

export function mailVerifyCode(env, g, code) {
  const en = g.lang === "en";
  const title = en ? "Confirm your email" : "Confirmă-ți emailul";
  const body = `<p>${en ? "Enter this code in your Green Future account. It is valid for 30 minutes. If you did not create an account, ignore this email." : "Scrie acest cod în contul tău Green Future. Este valabil 30 de minute. Dacă nu ți-ai făcut cont, ignoră emailul."}</p>
    <p style="margin-top:18px;font-size:30px;font-weight:700;letter-spacing:6px">${esc(code)}</p>`;
  return send(env, g.email, title, wrap(esc(title), body));
}

// codul pentru intrarea in panoul proprietarilor (al doilea pas dupa parola)
export function mailAdminCode(env, to, code, lang) {
  const en = lang === "en";
  const title = en ? "Your sign-in code" : "Codul tău de intrare";
  const body = `<p>${en ? "Enter this code to sign in to the Green Future owner panel. It is valid for 10 minutes." : "Scrie acest cod ca să intri în panoul proprietarilor Green Future. Este valabil 10 minute."}</p>
    <p style="margin-top:18px;font-size:30px;font-weight:700;letter-spacing:6px">${esc(code)}</p>
    <p style="margin-top:18px;color:#B9B2A3;font-size:13px">${en ? "If you did not try to sign in, someone may know your password: change it from the panel, under Account." : "Dacă nu ai încercat tu să intri, cineva îți știe parola: schimb-o din panou, la Cont."}</p>`;
  return send(env, to, title, wrap(esc(title), body));
}

export function mailChat(env, to, title, text, link, lang) {
  const label = lang === "en" ? "Open the conversation" : "Deschide conversația";
  const body = `<p style="white-space:pre-wrap">${esc(text)}</p>
    <p style="margin-top:18px"><a href="${esc(link)}" style="background:#C8A45D;color:#17120A;padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block;font-weight:bold">${label}</a></p>`;
  return send(env, to, title, wrap(esc(title), body));
}

// cerere trimisa din formularul de pe pagina apartamentului (fara cont); raspunsul merge direct oaspetelui
export function mailInquiry(env, to, p, q, link) {
  const rows = [["Nume", q.name], ["Email", q.email], ["Telefon", q.phone], ["Sosire", q.checkin], ["Plecare", q.checkout], ["Persoane", q.guests]].filter(([, v]) => v);
  const body = `<table style="border-collapse:collapse;margin-bottom:14px">${rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#B9B2A3">${k}</td><td style="padding:3px 0">${esc(String(v))}</td></tr>`).join("")}</table>
    <p style="white-space:pre-wrap">${esc(q.message)}</p>
    <p style="margin-top:18px;color:#B9B2A3">Răspundeți direct la acest email: răspunsul ajunge la ${esc(q.email)}.</p>`;
  return send(env, to, `Cerere de rezervare: ${p.name} (${q.name})`, wrap(esc(`Cerere nouă pentru ${p.name}`), body), q.email);
}

export function mailReview(env, p, b, token) {
  const en = b.lang === "en";
  const brand = brandOf(p);
  // Dandelion are pagina de recenzie pe site-ul lui (dandelionsinaia.ro/recenzie), in designul lui
  const site = brandSiteUrl(env, brand);
  const title = en ? `How was your stay at ${p.name}?` : `Cum a fost sejurul la ${p.name}?`;
  const link = `${esc(site)}${en ? "/en/review/" : "/recenzie/"}?cod=${esc(b.code)}&t=${esc(token)}`;
  const body = `<p>${en ? "Thank you for staying with us! Rate cleanliness, comfort, facilities, location, the host and value for money. It takes one minute and helps other guests choose." : "Îți mulțumim că ai stat la noi! Dă o notă pentru curățenie, confort, facilități, locație, gazdă și raportul calitate-preț. Durează un minut și îi ajută pe ceilalți oaspeți să aleagă."}</p>
    <p style="margin-top:18px"><a href="${link}" style="background:${brand.buttonBg};color:${brand.buttonFg};padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block">${en ? "Leave a review" : "Lasă o recenzie"}</a></p>`;
  return send(env, b.guest_email, title, wrap(esc(title), body, brand), p.owner_email, brand.name);
}

export function mailCheckinReminder(env, p, b, token) {
  const en = b.lang === "en";
  const brand = brandOf(p);
  const site = brandSiteUrl(env, brand);
  const title = en ? `Online check-in for ${p.name}` : `Check-in online pentru ${p.name}`;
  const link = `${esc(site)}${en ? "/en/checkin/" : "/checkin/"}?b=${esc(b.code)}&t=${esc(token)}`;
  const body = `<p>${en ? `We are waiting for you on ${esc(fmt(b.checkin, "en"))}! To save time on arrival, send a photo of your ID and confirm the house rules online. It takes two minutes.` : `Vă așteptăm pe ${esc(fmt(b.checkin, "ro"))}! Ca să câștigați timp la sosire, trimiteți poza buletinului și confirmați regulamentul online. Durează două minute.`}</p>
    <p style="margin-top:18px"><a href="${link}" style="background:${brand.buttonBg};color:${brand.buttonFg};padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block">${en ? "Online check-in" : "Check-in online"}</a></p>`;
  return send(env, b.guest_email, `${title} - ${b.code}`, wrap(esc(title), body, brand), p.owner_email, brand.name);
}

export function mailConflict(env, p, b, event) {
  const brand = brandOf(p);
  const title = `Suprapunere în calendar: ${p.name}, ${b.code}`;
  const body = `<p>Calendarul extern arată o perioadă ocupată (${fmt(event.from, "ro")} - ${fmt(event.to, "ro")}) peste rezervarea directă de mai jos. Verifică și rezolvă manual.</p>
    ${details(p, b, "ro", brand)}<p><b>${esc(b.guest_name)}</b>, ${esc(b.guest_phone)}</p>`;
  return send(env, ownerAddress(env, p), title, wrap(esc(title), body, brand), b.guest_email, brand.name);
}

// ---------- programari la piscina si spa ----------
const spaWhen = (s, lang) => (s.area === "gym" ? fmt(s.day, lang) : `${fmt(s.day, lang)}, ${s.slot}–${s.end}`);
// pagina programarii: starea, alegerea platii, anularea
const spaPage = (env, s) => `${env.SITE_URL}${s.lang === "en" ? "/en/passes/booked/" : "/abonamente/programare-facuta/"}?code=${encodeURIComponent(s.code)}&t=${encodeURIComponent(s.token)}`;
export function mailSpa(env, s, kind, before) {
  const en = s.lang === "en";
  const gym = s.area === "gym";
  const place = gym ? (en ? "fitness room" : "sala de fitness") : (en ? "pool & spa" : "piscină și spa");
  const T = {
    requested: en ? `We received your ${place} booking request` : `Am primit cererea de programare la ${place}`,
    confirmed: en ? `Your ${place} booking is confirmed` : `Programarea la ${place} este confirmată`,
    booked: en ? `Your ${place} booking` : `Programarea ta la ${place}`,
    cancelled: en ? `Your ${place} booking is cancelled` : `Programarea la ${place} a fost anulată`,
    cancelled_by_spa: en ? `Your ${place} booking was cancelled` : `Programarea la ${place} a fost anulată`,
    declined: en ? `Your ${place} booking could not be accepted` : `Programarea la ${place} nu a putut fi acceptată`,
    moved: en ? `Your ${place} booking was moved` : `Programarea la ${place} a fost mutată`,
  };
  const title = T[kind];
  const row = (k, v) => `<tr><td style="padding:5px 12px 5px 0;color:#C4C2B5">${k}</td><td style="padding:5px 0;color:#F1EDE3"><b>${esc(v)}</b></td></tr>`;
  const table = `<table style="border-collapse:collapse;font-size:15px">${row(en ? "Code" : "Cod", s.code)}${row(en ? "When" : "Când", spaWhen(s, s.lang))}${row(en ? "People" : "Persoane", s.people)}</table>`;
  const btn = (href, text) => `<p style="margin-top:18px"><a href="${esc(href)}" style="background:#C8A45D;color:#17120A;padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block;font-weight:bold">${text}</a></p>`;
  let body;
  if (kind === "requested") {
    body = `<p>${en ? `Thank you, ${esc(s.name)}! Your request was sent.` : `Mulțumim, ${esc(s.name)}! Cererea ta a fost trimisă.`}</p>${table}
      <p>${en ? "The pool staff will confirm it shortly. You will get an email when it is accepted, and then you can choose how to pay." : "Echipa piscinei o confirmă în scurt timp. Primești un email când e acceptată, iar atunci alegi cum plătești."}</p>
      ${btn(spaPage(env, s), en ? "See the booking" : "Vezi programarea")}`;
  } else if (kind === "moved") {
    body = `<p>${en ? `Hello, ${esc(s.name)}! As agreed, your booking was moved to a new time.` : `Bună, ${esc(s.name)}! Așa cum am stabilit, programarea ta a fost mutată.`}</p>${table}
      ${before ? `<p style="color:#C4C2B5;font-size:13px">${en ? "Previously" : "Înainte"}: ${esc(fmt(before.day, s.lang))}${before.slot ? `, ${esc(before.slot)}` : ""}</p>` : ""}
      <p>${en ? "Your place is reserved. Please arrive a few minutes early." : "Locul tău este rezervat. Te rugăm să ajungi cu câteva minute înainte."}</p>
      ${btn(spaPage(env, s), s.pay_method ? (en ? "See the booking" : "Vezi programarea") : (en ? "Choose the payment" : "Alege plata"))}`;
  } else if (kind === "confirmed" || kind === "booked") {
    body = `<p>${en ? `Good news, ${esc(s.name)}! Your place is reserved.` : `Vești bune, ${esc(s.name)}! Locul tău este rezervat.`}</p>${table}
      <p>${s.pay_method === "cash" ? (en ? "Payment: cash at the reception." : "Plata: cash, la recepție.") : (en ? "Choose how you pay: card or cash at the reception." : "Alege cum plătești: cu cardul sau cash, la recepție.")} ${en ? "Please arrive a few minutes early." : "Te rugăm să ajungi cu câteva minute înainte."}</p>
      ${btn(spaPage(env, s), s.pay_method ? (en ? "See the booking" : "Vezi programarea") : (en ? "Choose the payment" : "Alege plata"))}
      <p style="color:#C4C2B5;font-size:13px">${en ? "If your plans change, you can cancel from the same page, so someone else can have the place." : "Dacă nu mai poți ajunge, poți anula din aceeași pagină, ca locul să rămână liber pentru altcineva."}</p>`;
  } else {
    const msg = kind === "declined"
      ? (en ? "We are sorry, the pool could not accept this booking. You can choose another time on the site." : "Ne pare rău, piscina nu a putut accepta această programare. Poți alege alt interval pe site.")
      : kind === "cancelled_by_spa"
        ? (en ? "The staff had to cancel this booking. We are sorry. You can book another time on the site." : "Echipa a trebuit să anuleze această programare. Ne pare rău. Poți alege alt interval pe site.")
        : (en ? "The booking is cancelled. You can book another time on the site." : "Programarea a fost anulată. Poți alege alt interval pe site.");
    body = `${table}<p>${msg}</p>
      <p style="margin-top:18px"><a href="${esc(env.SITE_URL)}${en ? "/en/passes/" : "/abonamente/"}#${gym ? "sala" : "spa"}" style="color:#C8A45D">${en ? "Book again" : "Programează-te din nou"}</a></p>`;
  }
  return send(env, s.email, title, wrap(esc(title), body));
}
export function mailSpaStaff(env, s, kind) {
  const where = s.area === "gym" ? "fitness" : "spa";
  const head = kind === "booked" ? (s.area === "gym" ? "Programare nouă" : "Programare nouă de confirmat") : "Programare anulată de client";
  const title = `${head} la ${where}: ${spaWhen(s, "ro")}, ${s.people} pers.`;
  const body = `<p><b>${esc(s.name)}</b>, <a href="tel:${esc(String(s.phone).replace(/[^+\d]/g, ""))}" style="color:#C8A45D">${esc(s.phone)}</a>, ${esc(s.email)}</p>
    ${s.note ? `<p><i>${esc(s.note)}</i></p>` : ""}${s.pay_method ? `<p>Plata: ${s.pay_method === "cash" ? "cash, la recepție" : "card"}</p>` : ""}<p>Cod: ${esc(s.code)}. <a href="${esc(env.SITE_URL)}/admin/" style="color:#C8A45D">${kind === "booked" && s.area !== "gym" ? "Confirmă în panou" : "Deschide panoul"}</a></p>`;
  return send(env, env.RESTAURANT_EMAIL || env.MAIL_FROM, title, wrap(esc(title), body));
}

// "2 adulți, 2 copii (5, 9 ani)"
export function guestsText(b, lang) {
  const en = lang === "en", a = b.adults || 0, c = b.children || 0;
  let t = en ? `${a} ${a === 1 ? "adult" : "adults"}` : `${a} ${a === 1 ? "adult" : "adulți"}`;
  if (c) {
    t += en ? `, ${c} ${c === 1 ? "child" : "children"}` : `, ${c} ${c === 1 ? "copil" : "copii"}`;
    if (b.children_ages) t += ` (${agesText(b.children_ages, lang)})`;
  }
  return t;
}
// "sub 2 ani, 9 ani" (0 = sub 2 ani)
export function agesText(ages, lang) {
  const en = lang === "en";
  return String(ages).split(",").map((a) => (a === "0" ? (en ? "under 2" : "sub 2 ani") : en ? `${a} years` : `${a} ani`)).join(", ");
}

// informatiile scrise de proprietar (Wi-Fi, acces, parcare...), trimise oaspetelui dupa check-in
export function mailGuestInfo(env, p, to, name, text, lang) {
  const en = lang === "en";
  const brand = brandOf(p);
  const title = en ? `Your stay at ${p.name}: useful information` : `Informații pentru sejurul la ${p.name}`;
  const body = `<p>${en ? `Hello ${esc(name)}, thank you for completing the online check-in! Here is everything you need for your stay:` : `Bună, ${esc(name)}! Îți mulțumim că ai făcut check-in-ul online. Mai jos ai tot ce îți trebuie pentru sejur:`}</p>
    <div style="white-space:pre-wrap;margin:16px 0;padding:14px 16px;border:1px solid #3a3f37;border-radius:10px;color:#F1EDE3">${esc(text)}</div>
    <p style="color:#B9B2A3">${en ? "Keep this email: you will need it on arrival. For anything else, just reply to this email." : "Păstrează acest email, îți va fi util la sosire. Pentru orice altceva, răspunde la acest email."}</p>`;
  return send(env, to, title, wrap(esc(title), body, brand), p.owner_email, brand.name);
}
