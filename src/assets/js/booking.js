// Calendar + formular de rezervare pe pagina apartamentului.
// Daca apartamentul nu are rezervari active, sectiunea ramane ascunsa si se vede doar contactul.
// recenziile: un singur rand care se deruleaza singur, cu sageti; merge si cand lista se umple mai tarziu
(function () {
  const en = document.documentElement.lang === "en";
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll(".review-quotes").forEach((list) => {
    list.classList.add("rq-slider");
    const btn = (cls, label, txt, dir) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = `rq-nav ${cls}`; b.setAttribute("aria-label", label); b.textContent = txt;
      b.addEventListener("click", () => { pause(); step(dir); });
      return b;
    };
    const prev = btn("rq-prev", en ? "Previous review" : "Recenzia anterioară", "\u2039", -1);
    const next = btn("rq-next", en ? "Next review" : "Recenzia următoare", "\u203A", 1);
    const box = document.createElement("div");
    box.className = "rq-box";
    list.before(box);
    box.append(prev, list, next);
    const card = () => { const f = list.firstElementChild; return f ? f.getBoundingClientRect().width + parseFloat(getComputedStyle(list).columnGap || 0) : list.clientWidth; };
    const step = (dir) => {
      const max = list.scrollWidth - list.clientWidth;
      if (max <= 2) return;
      let to = list.scrollLeft + dir * card();
      if (to > max + 2) to = 0;            // dupa ultima, revine la prima
      else if (to < -2) to = max;
      list.scrollTo({ left: Math.max(0, Math.min(to, max)), behavior: still ? "auto" : "smooth" });
    };
    const fit = () => { const no = list.scrollWidth - list.clientWidth <= 2; prev.hidden = no; next.hidden = no; box.classList.toggle("rq-off", no); };
    new ResizeObserver(fit).observe(list);
    new MutationObserver(fit).observe(list, { childList: true });
    fit();
    let hold = 0;
    const pause = () => { hold = Date.now() + 12000; };
    ["mouseenter", "touchstart", "focusin", "wheel"].forEach((e) => list.addEventListener(e, pause, { passive: true }));
    if (!still) setInterval(() => { if (Date.now() > hold && !document.hidden) step(1); }, 6000);
  });
})();
(function () {
  const amen = document.querySelector("#dotari[data-slug]");
  if (amen) {
    fetch(`/api/properties/${encodeURIComponent(amen.dataset.slug)}/amenities?lang=${amen.dataset.lang === "en" ? "en" : "ro"}`)
      .then((r) => (r.ok ? r.json() : null)).then((d) => {
        if (!d || !d.amenities || !d.amenities.length) return;
        amen.replaceChildren(...d.amenities.map((a) => {
          const s = document.createElement("span"), c = document.createElement("span");
          c.className = "ck"; c.textContent = "✓";
          s.append(c, a);
          return s;
        }));
      }).catch(() => {});
  }
})();
(function () {
  const root = document.getElementById("bk");
  if (!root) return;
  const lang = root.dataset.lang === "en" ? "en" : "ro";
  const T = {
    ro: {
      checkin: "Sosire", checkout: "Plecare", pick: "Alege data", adults: "Adulți", children: "Copii", kidsSub: (a) => (a > 14 ? "copiii stau gratuit · peste 14 ani = adult" : `sub ${a} ani gratuit · peste 14 ani = adult`), childAge: (n) => `Vârsta copilului ${n}`, ageOpt: (a) => (a === 0 ? "sub 2 ani" : `${a} ani`), agesHint: "Alege vârsta fiecărui copil.",
      pickDates: "Alege data sosirii și a plecării în calendar.", pickOut: "Alege acum data plecării.",
      nights: (n) => (n === 1 ? "1 noapte" : `${n} nopți`), cleaning: "Curățenie", extra: (g) => `din care ${g === 1 ? "1 persoană" : `${g} persoane`} în plus`, extrasTitle: "Opțional", perStay: "pe sejur", perNightShort: "pe noapte", perPersonNight: "de persoană / noapte", childNote: (fee) => `Copiii plătesc ${fee} lei / noapte peste persoanele incluse.`, weekendNote: (v) => `Vineri și sâmbătă noaptea: ${v} lei / noapte, în afara perioadelor speciale.`, priceFor: (n) => `preț pentru ${n === 1 ? "1 persoană" : `${n} persoane`}`, extraNote: (fee, pct) => (pct ? `+${fee}% din prețul nopții pentru fiecare persoană în plus` : `+${fee} lei / noapte pentru fiecare persoană în plus`), total: "Total", club: (l, p) => `Reducere ${l} (${p}%)`,
      joinHint: "Cu un cont Green Future Club, rezervarea îți aduce reduceri la sejururile viitoare.", join: "Creează cont",
      perNight: "lei / noapte", from: "de la", viewTitle: "Calendar", viewSub: "Rezervarea directă pe site va fi disponibilă în curând.", viewOnly: "Pentru disponibilitate și rezervare, scrieți-i proprietarului. Vă răspunde pe email.", mailOwner: "Scrie proprietarului", mailSubject: (n) => `Cerere rezervare: ${n}`, onBooking: "Vezi pe Booking", minStay: (n) => `Sejur minim: ${n} nopți`,
      next: "Continuă", bookNow: "Rezervă acum", request: "Trimite cererea de rezervare", back: "Înapoi",
      name: "Nume și prenume", email: "Email", phone: "Telefon", note: "Mesaj pentru gazdă (opțional)",
      payNote: "Nu plătești nimic acum. Plata se face la proprietate.",
      payNoteChoice: "Alegi la pasul următor: plătești acum cu cardul sau la proprietate.",
      instantNote: "Rezervarea se confirmă pe loc.",
      requestNote: "Proprietarul confirmă în cel mult 24 de ore. Perioada e reținută până atunci.",
      cancelNote: (n) => (n > 0 ? `Anulare gratuită cu cel puțin ${n} zile înainte de sosire.` : "Anulare gratuită până în ziua sosirii."),
      payMethod: "Cum plătești?",
      payNow: "Plătesc acum cu cardul",
      payNowNote: "Plată online securizată prin Stripe. Rezervarea se confirmă după plată.",
      payLater: "Plătesc la cazare",
      payLaterNote: "Plata se face la check-in, cash sau card. Proprietarul confirmă rezervarea.",
      accept: "Sunt de acord ca datele mele să fie folosite pentru această rezervare și transmise proprietarului.",
      sending: "Se trimite...",
      okRequest: "Cererea ta a fost trimisă", okInstant: "Rezervarea ta este confirmată",
      okText: "Ți-am trimis detaliile pe email. Păstrează codul și linkul de mai jos.",
      okTextNoMail: "Păstrează codul și linkul de mai jos pentru a vedea starea rezervării.",
      code: "Cod rezervare", manage: "Vezi sau anulează rezervarea", prev: "Luna anterioară", nextM: "Luna următoare",
      unavailable: "Perioada tocmai a fost ocupată. Te rugăm să alegi alte date.",
      min_nights: (e) => `Sejurul minim pentru această perioadă este de ${e.minNights} nopți.`,
      too_many_guests: (e) => `Apartamentul primește cel mult ${e.capacity} persoane.`, invalid_ages: "Alege vârsta fiecărui copil.",
      invalid_name: "Scrie numele complet.", invalid_email: "Adresa de email nu pare corectă.",
      invalid_phone: "Numărul de telefon nu pare corect.", accept_required: "Bifează acordul pentru a continua.",
      too_many_requests: "Prea multe încercări. Te rugăm să revii puțin mai târziu.",
      generic: "Nu am putut finaliza. Te rugăm să încerci din nou sau să ne scrii.",
    },
    en: {
      checkin: "Check-in", checkout: "Check-out", pick: "Select date", adults: "Adults", children: "Children", kidsSub: (a) => (a > 14 ? "children stay free · over 14 = adult" : `under ${a} free · over 14 = adult`), childAge: (n) => `Age of child ${n}`, ageOpt: (a) => (a === 0 ? "under 2" : `${a} years`), agesHint: "Please choose the age of each child.",
      pickDates: "Select your check-in and check-out dates in the calendar.", pickOut: "Now select your check-out date.",
      nights: (n) => (n === 1 ? "1 night" : `${n} nights`), cleaning: "Cleaning", extra: (g) => `incl. ${g === 1 ? "1 extra guest" : `${g} extra guests`}`, extrasTitle: "Optional", perStay: "per stay", perNightShort: "per night", perPersonNight: "per person / night", childNote: (fee) => `Children pay ${fee} lei / night beyond the included guests.`, weekendNote: (v) => `Friday and Saturday nights: ${v} lei / night, outside special periods.`, priceFor: (n) => `price for ${n === 1 ? "1 guest" : `${n} guests`}`, extraNote: (fee, pct) => (pct ? `+${fee}% of the nightly price for each extra guest` : `+${fee} lei / night for each extra guest`), total: "Total", club: (l, p) => `${l} discount (${p}%)`,
      joinHint: "With a Green Future Club account, this booking earns you discounts on future stays.", join: "Create account",
      perNight: "lei / night", from: "from", viewTitle: "Calendar", viewSub: "Direct booking on this site is coming soon.", viewOnly: "For availability and booking, message the owner. They will reply by email.", mailOwner: "Message the owner", mailSubject: (n) => `Booking request: ${n}`, onBooking: "View on Booking", minStay: (n) => `Minimum stay: ${n} nights`,
      next: "Continue", bookNow: "Book now", request: "Send booking request", back: "Back",
      name: "Full name", email: "Email", phone: "Phone", note: "Message for the host (optional)",
      payNote: "You pay nothing now. Payment is made at the property.",
      payNoteChoice: "You choose at the next step: pay now by card or at the property.",
      instantNote: "Your booking is confirmed immediately.",
      requestNote: "The owner confirms within 24 hours. The dates are held until then.",
      cancelNote: (n) => (n > 0 ? `Free cancellation up to ${n} days before check-in.` : "Free cancellation until the day of check-in."),
      payMethod: "How would you like to pay?",
      payNow: "Pay now by card",
      payNowNote: "Secure online payment via Stripe. The booking is confirmed after payment.",
      payLater: "Pay at the property",
      payLaterNote: "Payment on check-in, cash or card. The owner confirms the booking.",
      accept: "I agree that my details are used for this booking and shared with the owner.",
      sending: "Sending...",
      okRequest: "Your request has been sent", okInstant: "Your booking is confirmed",
      okText: "We emailed you the details. Keep the code and the link below.",
      okTextNoMail: "Keep the code and the link below to check your booking status.",
      code: "Booking code", manage: "View or cancel your booking", prev: "Previous month", nextM: "Next month",
      unavailable: "These dates were just taken. Please select other dates.",
      min_nights: (e) => `The minimum stay for this period is ${e.minNights} nights.`,
      too_many_guests: (e) => `The apartment hosts at most ${e.capacity} guests.`, invalid_ages: "Please choose the age of each child.",
      invalid_name: "Please enter your full name.", invalid_email: "This email address does not look right.",
      invalid_phone: "This phone number does not look right.", accept_required: "Please tick the consent box to continue.",
      too_many_requests: "Too many attempts. Please come back a little later.",
      generic: "We could not complete this. Please try again or write to us.",
    },
  }[lang];
  const locale = lang === "en" ? "en-GB" : "ro-RO";
  let guestToken = null;
  try { guestToken = localStorage.getItem("gf_guest_token"); } catch {}
  const authHeader = () => (guestToken ? { authorization: `Bearer ${guestToken}` } : {});
  let member = null;
  if (guestToken) fetch("/api/guest/me", { headers: authHeader() }).then((r) => (r.ok ? r.json() : null)).then((m) => { member = m; }).catch(() => {});

  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (v === true) el.setAttribute(k, "");
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
    return el;
  };
  const longDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const addDays = (s, n) => new Date(Date.parse(s + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  const diff = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  const errText = (e) => {
    const m = T[e.error];
    return typeof m === "function" ? m(e) : m || T.generic;
  };

  const state = { property: null, days: new Map(), first: null, last: null, month: null, checkin: null, checkout: null, adults: 2, children: 0, ages: [], extras: [], quote: null, step: "dates", error: "" };
  const calEl = h("div", { class: "bk-cal" });
  const sideEl = h("aside", { class: "bk-side", "aria-live": "polite" });
  // pe ecran lat: sub calendar sta rezumatul rezervarii (poza, date, pret, conditii)
  const sumEl = h("div", { class: "bk-summary" });
  const leftEl = h("div", { class: "bk-left" }, calEl, sumEl);

  function monthKey(d) { return d.slice(0, 7); }
  function shiftMonth(m, n) {
    const [y, mo] = m.split("-").map(Number);
    return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
  }

  // Ultima zi in care se poate pleca dupa sosirea aleasa: pana la prima noapte ocupata inclusiv.
  function lastCheckoutFor(checkin) {
    let d = checkin;
    while (state.days.get(d)?.a === 1) d = addDays(d, 1);
    return d;
  }
  function minNightsFor(d) { return state.days.get(d)?.m || state.property.minNights; }
  // O zi e buna de sosire doar daca incape sejurul minim pana la urmatoarea noapte ocupata.
  function canCheckIn(d) {
    const min = minNightsFor(d);
    for (let i = 0; i < min; i++) if (state.days.get(addDays(d, i))?.a !== 1) return false;
    return true;
  }

  function pickDay(d) {
    state.error = "";
    if (state.checkin && !state.checkout && d > state.checkin && d <= lastCheckoutFor(state.checkin) && diff(state.checkin, d) >= minNightsFor(state.checkin)) {
      state.checkout = d;
    } else if (canCheckIn(d)) {
      state.checkin = d;
      state.checkout = null;
      state.quote = null;
    }
    render();
    if (state.checkout) loadQuote();
  }

  function renderMonth(m) {
    const [y, mo] = m.split("-").map(Number);
    const firstDay = new Date(Date.UTC(y, mo - 1, 1));
    const count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const lead = (firstDay.getUTCDay() + 6) % 7;
    const grid = h("div", { class: "bk-grid", role: "grid" });
    for (let i = 0; i < 7; i++) {
      grid.append(h("span", { class: "bk-dow" }, new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" }).slice(0, 2)));
    }
    for (let i = 0; i < lead; i++) grid.append(h("span"));
    const pickingOut = state.checkin && !state.checkout;
    const limit = pickingOut ? lastCheckoutFor(state.checkin) : null;
    const minOut = pickingOut ? addDays(state.checkin, minNightsFor(state.checkin)) : null;
    for (let n = 1; n <= count; n++) {
      const d = `${m}-${String(n).padStart(2, "0")}`;
      const info = state.days.get(d);
      const canOut = pickingOut && d >= minOut && d <= limit;
      const canIn = canCheckIn(d);
      const inRange = state.checkin && state.checkout && d > state.checkin && d < state.checkout;
      const cls = ["bk-day"];
      if (d === state.checkin || d === state.checkout) cls.push("is-end");
      if (inRange) cls.push("is-range");
      if (info && !canIn && !canOut) cls.push("is-taken");
      const label = `${longDate(d)}${info && canIn ? `, ${info.p} ${T.perNight}` : ""}`;
      grid.append(h("button", {
        type: "button", class: cls.join(" "), disabled: !(canIn || canOut), "aria-label": label,
        "aria-pressed": d === state.checkin || d === state.checkout ? "true" : "false",
        on: { click: () => pickDay(d) },
      }, h("b", null, String(n)), h("small", null, info && canIn ? String(info.p) : "")));
    }
    const title = firstDay.toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
    return h("div", { class: "bk-month" }, h("div", { class: "bk-month-title" }, title), grid);
  }

  function renderCalendar() {
    const min = monthKey(state.first);
    const max = monthKey(state.last);
    const second = shiftMonth(state.month, 1);
    calEl.replaceChildren(
      h("div", { class: "bk-cal-nav" },
        h("button", { type: "button", class: "bk-nav", disabled: state.month <= min, "aria-label": T.prev, on: { click: () => { state.month = shiftMonth(state.month, -1); renderCalendar(); } } }, "‹"),
        h("button", { type: "button", class: "bk-nav", disabled: second >= max, "aria-label": T.nextM, on: { click: () => { state.month = shiftMonth(state.month, 1); renderCalendar(); } } }, "›")),
      h("div", { class: "bk-months" }, renderMonth(state.month), second <= max ? renderMonth(second) : null),
    );
  }

  // ocupa loc: adultii si copiii de 2-14 ani; sub 2 ani e gratuit si nu ocupa loc
  const counted = () => state.adults + state.ages.filter((a) => a !== "0" && a !== "").length;
  function stepper(label, key, min) {
    const full = key === "children" ? state.children >= 6 : counted() >= state.property.capacity;
    return h("div", { class: "bk-step" }, h("span", null, label, key === "children" ? h("small", { class: "bk-step-sub" }, T.kidsSub(state.property.childFreeAge || 2)) : null),
      h("div", { class: "bk-step-ctl" },
        h("button", { type: "button", "aria-label": `${label} -`, disabled: state[key] <= min, on: { click: () => change(key, -1) } }, "−"),
        h("output", null, String(state[key])),
        h("button", { type: "button", "aria-label": `${label} +`, disabled: full, on: { click: () => change(key, 1) } }, "+")));
  }
  function change(key, n) {
    state[key] += n;
    if (key === "children") { while (state.ages.length < state.children) state.ages.push(""); state.ages.length = state.children; }
    state.error = ""; renderSide(); if (state.checkout) loadQuote();
  }
  const agesDone = () => state.ages.length === state.children && state.ages.every((a) => a !== "");
  // cate un camp "Varsta copilului" pentru fiecare copil, ca la Booking
  function agePickers() {
    if (!state.children) return null;
    const ages = [0]; for (let a = 2; a <= 14; a++) ages.push(a);
    return h("div", { class: "bk-ages" }, ...state.ages.map((v, i) => h("label", { class: "bk-age" }, h("span", null, T.childAge(i + 1)),
      h("select", { on: { change: (ev) => { state.ages[i] = ev.target.value; state.error = ""; renderSide(); if (state.checkout) loadQuote(); } } },
        h("option", { value: "", selected: v === "" }, "—"),
        ...ages.map((a) => h("option", { value: String(a), selected: String(a) === String(v) }, T.ageOpt(a)))))));
  }

  // taxele pe care oaspetele le alege (ex. animal de companie)
  function extrasPicker() {
    const fees = state.property.extraFees || [];
    if (!fees.length) return null;
    return h("div", { class: "bk-extras" }, h("small", { class: "bk-step-sub" }, T.extrasTitle),
      ...fees.map((x, i) => h("label", null,
        h("input", { type: "checkbox", checked: state.extras.includes(i), on: { change: (ev) => {
          // mesele (mic dejun, demipensiune) se exclud: bifarea uneia o debifeaza pe cealalta
          // mic dejun si cina se pot lua impreuna; un pachet (demipensiune) le exclude pe celelalte mese
          const meal = (y) => y?.per === "person_night", pkg = (y) => meal(y) && /pensiune|all.?inclusive/i.test(y.name);
          const keep = !meal(x) ? state.extras : pkg(x) ? state.extras.filter((k) => !meal(fees[k])) : state.extras.filter((k) => !pkg(fees[k]));
          state.extras = ev.target.checked ? [...keep, i] : state.extras.filter((k) => k !== i);
          if (state.checkout) loadQuote(); else renderSide();
        } } }),
        h("span", null, `${x.name} · ${x.amount} lei ${x.per === "night" ? T.perNightShort : x.per === "person_night" ? T.perPersonNight : T.perStay}`))));
  }

  async function loadQuote() {
    const r = await fetch("/api/quote", {
      method: "POST", headers: { "content-type": "application/json", ...authHeader() },
      body: JSON.stringify({ slug: root.dataset.slug, checkin: state.checkin, checkout: state.checkout, guests: counted(), adults: state.adults,
        childrenAges: state.ages.filter((a) => a !== "").map(Number), extras: state.extras }),
    }).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : {};
    state.quote = r && r.ok && data.available ? data : null;
    state.error = !r || !r.ok ? errText(data) : data.available ? "" : T.unavailable;
    renderSide();
    stickyPrice();
  }

  // bara de jos: pretul de la care porneste, apoi totalul pentru datele alese
  function stickyPrice() {
    const q = state.quote;
    const main = q ? `${q.total} lei` : `${T.from} ${state.property.basePrice} lei`;
    const note = q ? T.nights(q.nights) : T.perNight.replace(/^lei \/ /, "/ ");
    document.querySelectorAll("[data-ap-price]").forEach((el) => { el.textContent = main; });
    document.querySelectorAll("[data-ap-note]").forEach((el) => { el.textContent = note; });
  }

  function priceLines() {
    const q = state.quote;
    if (!q) return null;
    return h("div", { class: "bk-lines" },
      h("div", null, h("span", null, T.nights(q.nights)), h("span", null, `${q.subtotal} lei`)),
      q.extraGuests ? h("div", { class: "bk-sub" }, h("span", null, T.extra(q.extraGuests)), h("span", null, `${q.extraTotal} lei`)) : null,
      q.discount ? h("div", { class: "bk-discount" }, h("span", null, q.offerTitle ? `${q.offerTitle} (${q.discountPct}%)` : T.club(q.level === "gold" ? "Gold" : "Silver", q.discountPct)), h("span", null, `-${q.discount} lei`)) : null,
      q.cleaningFee ? h("div", null, h("span", null, T.cleaning), h("span", null, `${q.cleaningFee} lei`)) : null,
      ...(q.extras || []).map((x) => h("div", null, h("span", null, x.name), h("span", null, `${x.amount} lei`))),
      h("div", { class: "bk-total" }, h("span", null, T.total), h("b", null, `${q.total} lei`)));
  }
  function notes() {
    const p = state.property;
    return h("ul", { class: "bk-notes" },
      p.weekendPrice ? h("li", null, T.weekendNote(p.weekendPrice)) : null,
      p.includedGuests && p.extraGuestFee ? h("li", null, `${T.priceFor(p.includedGuests)}, ${T.extraNote(p.extraGuestFee, p.extraGuestMode === "pct")}.`.replace(/^./, (c) => c.toUpperCase())) : null,
      p.includedGuests && p.childFee ? h("li", null, T.childNote(p.childFee)) : null,
      h("li", null, p.stripeEnabled ? T.payNoteChoice : T.payNote),
      h("li", null, p.instantBook ? T.instantNote : T.requestNote),
      h("li", null, T.cancelNote(p.freeCancelDays)));
  }
  const errorBox = () => (state.error ? h("p", { class: "bk-err", role: "alert" }, state.error) : null);

  function renderSide() {
    if (state.step === "form") return renderForm();
    const p = state.property;
    const hint = !state.checkin ? T.pickDates : !state.checkout ? T.pickOut : null;
    sideEl.replaceChildren(...[
      h("div", { class: "bk-from" }, T.from, " ", h("b", null, String(p.basePrice)), " ", T.perNight),
      h("div", { class: "bk-dates" },
        h("div", null, h("small", null, T.checkin), h("b", null, state.checkin ? longDate(state.checkin) : T.pick)),
        h("div", null, h("small", null, T.checkout), h("b", null, state.checkout ? longDate(state.checkout) : T.pick))),
      stepper(T.adults, "adults", 1), stepper(T.children, "children", 0), agePickers(), extrasPicker(),
      hint ? h("p", { class: "bk-hint" }, hint) : null,
      !agesDone() ? h("p", { class: "bk-hint" }, T.agesHint) : null,
      p.minNights > 1 && !state.checkout ? h("p", { class: "bk-hint" }, T.minStay(p.minNights)) : null,
      errorBox(), narrow(priceLines()),
      h("button", { type: "button", class: "btn btn-primary btn-lg bk-go", disabled: !state.quote || !agesDone(), on: { click: () => { state.step = "form"; state.error = ""; renderSide(); } } }, T.next),
      narrow(notes())].filter(Boolean));
    renderSummary();
  }

  const narrow = (el) => { if (el) el.classList.add("bk-narrow"); return el; };

  function renderSummary() {
    const p = state.property;
    const q = state.quote;
    const img = document.querySelector("#ap-grid img");
    const name = document.getElementById("ap-name")?.textContent.trim();
    const guests = state.adults + state.children;
    const who = lang === "en" ? (guests === 1 ? "1 guest" : `${guests} guests`) : (guests === 1 ? "1 persoană" : `${guests} persoane`);
    sumEl.replaceChildren(...[
      img || name ? h("div", { class: "bk-sum-head" },
        img ? h("img", { src: img.currentSrc || img.src, alt: "", loading: "lazy" }) : null,
        h("div", null, h("small", null, lang === "en" ? "Your stay" : "Sejurul tău"), name ? h("b", null, name) : null)) : null,
      h("div", { class: "bk-sum-facts" },
        h("div", null, h("small", null, T.checkin), h("b", null, state.checkin ? longDate(state.checkin) : "—")),
        h("div", null, h("small", null, T.checkout), h("b", null, state.checkout ? longDate(state.checkout) : "—")),
        h("div", null, h("small", null, lang === "en" ? "Guests" : "Oaspeți"), h("b", null, who))),
      q ? priceLines() : h("p", { class: "bk-hint" }, !state.checkin ? T.pickDates : !state.checkout ? T.pickOut : `${T.from} ${p.basePrice} ${T.perNight}`),
      notes()].filter(Boolean));
  }

  const field = (label, name, attrs) => h("label", { class: "bk-field" }, h("span", null, label), h("input", { name, required: true, ...attrs }));

  function renderForm() {
    const p = state.property;
    const form = h("form", { class: "bk-form", on: { submit } },
      h("button", { type: "button", class: "bk-back", on: { click: () => { state.step = "dates"; state.error = ""; renderSide(); } } }, `‹ ${T.back}`),
      narrow(h("p", { class: "bk-sum" }, `${longDate(state.checkin)} – ${longDate(state.checkout)}`)), narrow(priceLines()),
      guestToken ? null : h("p", { class: "bk-join" }, T.joinHint, " ", h("a", { href: lang === "en" ? "/en/account/" : "/cont/" }, T.join)),
      field(T.name, "name", { autocomplete: "name", maxlength: "100", value: member?.name }),
      field(T.email, "email", { type: "email", autocomplete: "email", maxlength: "200", value: member?.email }),
      field(T.phone, "phone", { type: "tel", autocomplete: "tel", maxlength: "30", value: member?.phone }),
      h("label", { class: "bk-field" }, h("span", null, T.note), h("textarea", { name: "note", rows: "3", maxlength: "1000" })),
      h("input", { class: "bk-trap", name: "website", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" }),
      p.stripeEnabled ? h("fieldset", { class: "bk-pay" },
        h("legend", null, T.payMethod),
        h("label", { class: "bk-pay-opt" },
          h("input", { type: "radio", name: "payMethod", value: "later", checked: true }),
          h("span", { class: "bk-pay-ttl" }, T.payLater),
          h("small", null, T.payLaterNote)),
        h("label", { class: "bk-pay-opt" },
          h("input", { type: "radio", name: "payMethod", value: "now" }),
          h("span", { class: "bk-pay-ttl" }, T.payNow, " 💳"),
          h("small", null, T.payNowNote))) : null,
      h("label", { class: "bk-check" }, h("input", { type: "checkbox", name: "accept", required: true }), h("span", null, T.accept)),
      errorBox(),
      h("button", { type: "submit", class: "btn btn-primary btn-lg bk-go" }, p.instantBook ? T.bookNow : T.request),
      narrow(notes()));
    sideEl.replaceChildren(form);
    renderSummary();
  }

  async function submit(ev) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const btn = form.querySelector("[type=submit]");
    const f = new FormData(form);
    btn.disabled = true;
    btn.textContent = T.sending;
    const r = await fetch("/api/bookings", {
      method: "POST", headers: { "content-type": "application/json", ...authHeader() },
      body: JSON.stringify({
        slug: root.dataset.slug, checkin: state.checkin, checkout: state.checkout, adults: state.adults, children: state.children, childrenAges: state.ages.map(Number), extras: state.extras, lang,
        name: f.get("name"), email: f.get("email"), phone: f.get("phone"), note: f.get("note"), website: f.get("website"), accept: f.get("accept") === "on", pushToken: window.GF_NATIVE_PUSH?.token, payNow: f.get("payMethod") === "now", test: root.hasAttribute("data-test"),
      }),
    }).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : {};
    if (r && r.ok) return success(data);
    const keep = Object.fromEntries(f.entries());
    state.error = r ? errText(data) : T.generic;
    if (r && r.status === 409) { await loadCalendar(); state.checkin = state.checkout = null; state.quote = null; state.step = "dates"; render(); return; }
    renderForm();
    const again = sideEl.querySelector("form");
    for (const [k, v] of Object.entries(keep)) { const el = again.elements[k]; if (el && el.type !== "checkbox") el.value = v; }
    again.elements.accept.checked = keep.accept === "on";
  }

  async function success(b) {
    if (window.GF_NATIVE) {
      // notificarile nu poarta cheia rezervarii; pagina o ia de aici, de pe telefonul care a rezervat
      try {
        const saved = JSON.parse(localStorage.getItem("gf_bookings") || "{}");
        saved[b.code] = b.token;
        localStorage.setItem("gf_bookings", JSON.stringify(saved));
      } catch {}
    }
    // daca apartamentul cere plata online cu cardul, cream sesiunea Stripe si redirectam
    if (b.requiresPayment) {
      leftEl.hidden = true;
      root.classList.add("is-done");
      const payingTxt = lang === "en" ? "Redirecting to secure payment…" : "Te redirecționez către pagina de plată securizată…";
      sideEl.replaceChildren(
        h("div", { class: "bk-done" }, h("div", { class: "bk-tick", "aria-hidden": "true" }, "💳"),
          h("h3", null, payingTxt),
          h("div", { class: "bk-code" }, h("small", null, T.code), h("b", null, b.code))));
      sideEl.scrollIntoView({ behavior: "smooth", block: "center" });
      try {
        const payR = await fetch(`/api/bookings/${encodeURIComponent(b.code)}/pay?token=${encodeURIComponent(b.token)}`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang }),
        });
        const payData = await payR.json().catch(() => ({}));
        if (payR.ok && payData.url) {
          window.location.href = payData.url;
          return;
        }
        // fallback: afisez butonul manual de plata si link catre pagina de gestionare
        const detail = (payData && (payData.message || payData.error)) ? ` (${payData.message || payData.error})` : "";
        const errTxt = (lang === "en" ? "Could not start payment. Please contact us." : "Nu am putut iniția plata. Te rugăm să ne contactezi.") + detail;
        const retryTxt = lang === "en" ? "Try payment again" : "Încearcă plata din nou";
        const path = lang === "en" ? "/en/booking/" : "/rezervare/";
        const link = `${path}?cod=${encodeURIComponent(b.code)}&t=${encodeURIComponent(b.token)}`;
        sideEl.replaceChildren(
          h("div", { class: "bk-done" }, h("div", { class: "bk-tick", "aria-hidden": "true" }, "⚠️"),
            h("h3", null, errTxt),
            h("div", { class: "bk-code" }, h("small", null, T.code), h("b", null, b.code)),
            h("a", { class: "btn btn-primary", href: link }, retryTxt)));
      } catch {
        const errTxt = lang === "en" ? "Network error during payment. Please contact us." : "Eroare de rețea la plată. Te rugăm să ne contactezi.";
        const path = lang === "en" ? "/en/booking/" : "/rezervare/";
        const link = `${path}?cod=${encodeURIComponent(b.code)}&t=${encodeURIComponent(b.token)}`;
        sideEl.replaceChildren(
          h("div", { class: "bk-done" }, h("div", { class: "bk-tick", "aria-hidden": "true" }, "⚠️"),
            h("h3", null, errTxt),
            h("div", { class: "bk-code" }, h("small", null, T.code), h("b", null, b.code)),
            h("a", { class: "btn btn-primary", href: link }, lang === "en" ? "Open booking" : "Deschide rezervarea")));
      }
      return;
    }
    const path = lang === "en" ? "/en/booking/" : "/rezervare/";
    const link = `${path}?cod=${encodeURIComponent(b.code)}&t=${encodeURIComponent(b.token)}`;
    leftEl.hidden = true;
    root.classList.add("is-done");
    sideEl.replaceChildren(
      h("div", { class: "bk-done" }, h("div", { class: "bk-tick", "aria-hidden": "true" }, "✓"),
        h("h3", null, b.status === "confirmed" ? T.okInstant : T.okRequest),
        h("p", null, b.emailSent ? T.okText : T.okTextNoMail),
        h("div", { class: "bk-code" }, h("small", null, T.code), h("b", null, b.code)),
        h("a", { class: "btn btn-primary", href: link }, T.manage)));
    sideEl.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function render() { renderCalendar(); renderSide(); }

  async function loadCalendar() {
    const r = await fetch(`/api/properties/${encodeURIComponent(root.dataset.slug)}/calendar`).catch(() => null);
    if (!r || !r.ok) return false;
    const data = await r.json();
    state.property = data.property;
    state.days = new Map(data.days.map((x) => [x.d, x]));
    state.first = data.days[0].d;
    state.last = data.days[data.days.length - 1].d;
    state.month = state.month || monthKey(state.first);
    return true;
  }

  // Rezervarile directe sunt oprite: calendarul apare doar de privit, cu toate zilele gri, si trimite spre Booking.
  async function viewOnly() {
    const d = await fetch(`/api/properties/${encodeURIComponent(root.dataset.slug)}/details?lang=${lang}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const today = new Date().toISOString().slice(0, 10);
    state.days = new Map();
    state.first = today;
    state.last = addDays(today, 360);
    state.month = monthKey(today);
    state.property = { minNights: 1, capacity: 1 };
    root.hidden = false;
    root.classList.add("bk-view");
    root.replaceChildren(calEl, sideEl);
    document.querySelectorAll("[data-direct-show]").forEach((el) => { if (!el.classList.contains("ap-sticky")) el.hidden = false; });
    const head = document.querySelector(".bk-section .sec-head");
    if (head) { const eb = head.querySelector(".eyebrow"); if (eb) eb.hidden = true; head.querySelector("h2").textContent = T.viewTitle; const sub = head.querySelector("p"); if (sub) sub.textContent = T.viewSub; }
    renderCalendar();
    sideEl.replaceChildren(...[
      d?.basePrice ? h("div", { class: "bk-from" }, T.from, " ", h("b", null, String(d.basePrice)), " ", T.perNight) : null,
      h("p", { class: "bk-hint" }, T.viewOnly),
      h("a", { class: "btn btn-primary btn-lg bk-go", href: `${lang === "en" ? "/en/messages/" : "/mesaje/"}?p=${encodeURIComponent(root.dataset.slug)}` }, T.mailOwner),
      h("span", { class: "bk-wa-slot" }),
      d?.booking?.url ? h("a", { class: "btn btn-ghost btn-lg bk-go", href: d.booking.url, target: "_blank", rel: "noopener" }, T.onBooking.replace("Booking", d.booking.source || "Booking")) : null,
    ].filter(Boolean));
    const slot = sideEl.querySelector(".bk-wa-slot");
    window.gfWhatsApp?.(root.dataset.slug, d?.name, (a) => slot.replaceWith(a), "btn btn-ghost bk-go bk-wa");
  }

  (async function start() {
    if (!(await loadCalendar())) return viewOnly();
    state.adults = Math.min(2, state.property.capacity);
    root.hidden = false;
    root.replaceChildren(leftEl, sideEl);
    document.querySelectorAll("[data-direct-hide]").forEach((el) => { el.hidden = true; });
    document.querySelectorAll("[data-direct-show]").forEach((el) => { el.hidden = false; });

    // datele alese in cautarea de pe prima pagina
    const q = new URLSearchParams(location.search);
    const inD = q.get("checkin"), outD = q.get("checkout"), guests = Number(q.get("guests"));
    const qa = Number(q.get("adults")), qc = Number(q.get("children")) || 0;
    if (qa > 0) {
      const cap = state.property.capacity;
      state.adults = Math.max(1, Math.min(qa, cap));
      state.children = Math.max(0, Math.min(qc, cap - state.adults));
      const qAges = (q.get("ages") || "").split(",").map((a) => (a === "0" || (Number(a) >= 2 && Number(a) <= 14) ? String(Number(a)) : ""));
      state.ages = Array.from({ length: state.children }, (_, i) => qAges[i] || "");
    } else if (guests > 0) state.adults = Math.max(1, Math.min(guests, state.property.capacity));
    // masa aleasa in cautare: mic dejun sau mic dejun + cina, daca apartamentul le ofera
    const qm = q.get("meals");
    if (qm === "breakfast" || qm === "half") {
      const fees = state.property.extraFees || [];
      const find = (re) => fees.findIndex((x) => x.per === "person_night" && re.test(x.name) && !/pensiune/i.test(x.name));
      const pkg = fees.findIndex((x) => x.per === "person_night" && /demipensiune|half.?board/i.test(x.name));
      const bf = find(/mic dejun|breakfast/i), din = find(/cin[aă]|dinner/i);
      if (qm === "breakfast" && bf >= 0) state.extras = [bf];
      else if (qm === "half") state.extras = bf >= 0 && din >= 0 ? [bf, din] : pkg >= 0 ? [pkg] : bf >= 0 ? [bf] : [];
    }
    if (state.days.has(inD) && canCheckIn(inD)) {
      state.checkin = inD;
      state.month = monthKey(inD);
      if (outD > inD && outD <= lastCheckoutFor(inD) && diff(inD, outD) >= minNightsFor(inD)) state.checkout = outD;
    }
    render();
    stickyPrice();
    if (state.checkout) loadQuote();
    const bar = document.querySelector(".ap-sticky");
    if (bar && "IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => bar.classList.toggle("is-away", e.isIntersecting)).observe(document.getElementById("rezervare"));
    }
    // sectiunea era ascunsa cand browserul a sarit la ancora
    if (location.hash === "#rezervare") document.getElementById("rezervare").scrollIntoView();
  })();
})();
