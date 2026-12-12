// Panoul proprietarilor: rezervari, preturi, perioade blocate, calendare externe.
(function () {
  const root = document.getElementById("adm");
  const nav = document.getElementById("adm-nav");
  const KEY = "gf_admin_token";
  let token = null;
  try { token = localStorage.getItem(KEY); } catch {}

  const ERR = {
    invalid_phone: "Numărul de telefon nu pare corect.", photo_too_large: "Poza e prea mare.", invalid_photo: "Fișierul nu e o poză JPEG.",
    owner_push_wait: "Ai trimis deja o notificare săptămâna aceasta. Poți trimite din nou după data afișată.", schedule_time: "Alege o dată și o oră din viitor, în următorul an.", schedule_limit: "Poți avea cel mult 5 notificări programate. Anulează una ca să adaugi alta.", no_audience: "Niciun oaspete al acestui apartament nu are încă aplicația cu notificările pornite.", push_off: "Notificările nu sunt pornite pe server.",
    bad_login: "Email sau parolă greșită.", code_invalid: "Codul nu este corect.", code_expired: "Codul a expirat. Cere altul.", mail_failed: "Nu am putut trimite emailul cu codul. Încearcă din nou peste câteva minute.", wrong_password: "Parola actuală nu e corectă.", weak_password: "Parola nouă trebuie să aibă cel puțin 8 caractere, cu cel puțin o literă mare, o literă mică și o cifră.", same_password: "Parola nouă trebuie să fie diferită de cea actuală.", invalid_iban: "IBAN-ul nu pare corect. Verifică cifrele.", invalid_revolut: "Linkul Revolut nu pare corect. Scrie de exemplu revolut.me/numele-tau.", holder_required: "Scrie titularul contului.", too_many_requests: "Prea multe încercări. Reîncearcă în 15 minute.",
    calendar_conflict: "Perioada se suprapune cu o rezervare sau cu un calendar extern.", wrong_status: "Rezervarea și-a schimbat deja starea.",
    invalid_hours: "Completează ambele ore, diferite între ele, sau lasă-le goale pe amândouă.", invalid_closed: "Scrie zilele închise ca 25.12, 01.01 (zi.lună), separate prin virgulă.", category_not_empty: "Mută sau șterge întâi produsele din această categorie.", invalid_name: "Scrie numele.", need_photos: "Adaugă cel puțin 3 poze.", need_description: "Scrie descrierea apartamentului și salveaz-o.", too_many_photos: "Poți avea cel mult 20 de poze.", invalid_photo: "Fișierul nu e o poză validă.", photo_too_large: "Poza e prea mare.",
    invalid_phone: "Numărul de telefon nu pare corect.", invalid_dates: "Verifică datele: sfârșitul trebuie să fie după început, iar oferta valabilă cel puțin azi.", invalid_value: "Verifică valorile introduse.",
    price_required: "Pune un preț pe noapte înainte de a activa rezervările.", invalid_ical_url: "Linkul calendarului trebuie să înceapă cu https://.",
    forbidden: "Nu ai acces la acest apartament.", push_off: "Cheia pentru notificări nu e pusă pe server.",
  };
  const STATUS = { pending: "De confirmat", confirmed: "Confirmată", declined: "Refuzată", cancelled: "Anulată", expired: "Expirată" };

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
  // replaceChildren ar scrie "null" pe pagina pentru blocurile care lipsesc
  // Navigare cu "Înapoi": fiecare ecran deschis dintr-un alt ecran tine minte ecranul de dinainte.
  // Butonul din pagina si butonul Inapoi al telefonului (istoricul browserului) duc la el.
  let trail = [], current = null;
  const go = (fn) => { if (current) { trail.push(current); history.pushState({ adm: trail.length }, ""); } current = fn; window.scrollTo(0, 0); return guarded(fn)(); };
  const goRoot = (fn) => { trail = []; current = fn; return guarded(fn)(); };
  const goBack = () => { if (!trail.length) return; current = trail.pop(); window.scrollTo(0, 0); guarded(current)(); };
  window.addEventListener("popstate", () => { if (trail.length) goBack(); });
  const backBtn = () => trail.length ? h("button", { type: "button", class: "bk-back adm-back", on: { click: () => history.back() } }, "‹ Înapoi") : null;
  const fill = (...kids) => root.replaceChildren(...[backBtn(), ...kids].filter((c) => c != null && c !== false));
  const date = (d) => new Date(d + "T00:00:00Z").toLocaleDateString((window.gfAdminLang === "en" ? "en-GB" : "ro-RO"), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  async function api(path, method = "GET", body) {
    const r = await fetch(`/api/admin/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== "login") { logout(); throw new Error("Sesiunea a expirat."); }
    if (!r.ok) throw new Error(ERR[data.error] || "Operațiunea nu a reușit.");
    return data;
  }
  const guarded = (fn) => async (...args) => {
    try { await fn(...args); } catch (e) { alert(e.message); }
  };

  function logout() {
    token = null;
    try { localStorage.removeItem(KEY); } catch {}
    window.gfRegisterPush?.(); // telefonul nu mai primeste alertele de proprietar
    nav.hidden = true;
    renderLogin();
  }

  // autentificare in doi pasi: dupa parola, codul primit pe email
  const DEV = "gf_admin_device";
  const storeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  async function loginPost(body) {
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(ERR[data.error] || "Autentificarea nu a reușit.");
    return data;
  }
  function loginDone(data, creds) {
    if (data.needCode) { renderCode(data, creds); return; }
    if (data.device) { try { localStorage.setItem(DEV, data.device); } catch {} }
    token = data.token;
    try { localStorage.setItem(KEY, token); } catch {}
    window.gfRegisterPush?.();
    start();
  }
  function renderCode(data, creds) {
    const en = window.gfAdminLang === "en";
    const err = h("p", { class: "bk-err", role: "alert", hidden: true }, "");
    fill(h("form", { class: "adm-card adm-login", on: { submit: async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      err.hidden = true;
      try { loginDone(await loginPost({ challenge: data.challenge, code: f.get("code"), remember: f.get("remember") === "on" }), creds); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
    } } },
      h("h1", null, en ? "Enter the code" : "Scrie codul"),
      h("p", { class: "adm-hint" }, en ? `We sent a 6-digit code to ${data.sentTo}. It is valid for 10 minutes.` : `Ți-am trimis un cod de 6 cifre pe ${data.sentTo}. E valabil 10 minute.`),
      h("label", { class: "bk-field" }, h("span", null, en ? "Code from email" : "Codul din email"), h("input", { name: "code", required: true, inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9 ]{6,7}", maxlength: "7" })),
      h("label", { class: "acc-remember" }, h("input", { type: "checkbox", name: "remember", checked: true }), h("span", null, en ? " Remember this device for 30 days" : " Ține minte acest dispozitiv 30 de zile")),
      err,
      h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Intră"),
      h("button", { class: "btn btn-ghost", type: "button", on: { click: async () => {
        try { loginDone(await loginPost(creds), creds); } catch (e) { err.textContent = e.message; err.hidden = false; }
      } } }, en ? "Send a new code" : "Trimite alt cod")));
  }

  function renderLogin(message) {
    if (window.GF_NATIVE) { location.replace("/cont/"); return; } // in aplicatie exista un singur ecran de cont
    const err = h("p", { class: "bk-err", role: "alert", hidden: !message }, message || "");
    fill(h("form", { class: "adm-card adm-login", on: { submit: async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      err.hidden = true;
      const creds = { email: f.get("email"), password: f.get("password"), device: storeGet(DEV) || undefined, lang: window.gfAdminLang === "en" ? "en" : "ro" };
      try { loginDone(await loginPost(creds), creds); } catch (e) { err.textContent = e.message; err.hidden = false; }
    } } },
      h("h1", null, "Intră în panou"),
      h("label", { class: "bk-field" }, h("span", null, "Email"), h("input", { name: "email", type: "email", required: true, autocomplete: "username" })),
      h("label", { class: "bk-field" }, h("span", null, "Parolă"), h("input", { name: "password", type: "password", required: true, autocomplete: "current-password" })),
      err,
      h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Intră")));
  }

  // ---------- acasa ----------
  const lei = (n) => `${Number(n).toLocaleString((window.gfAdminLang === "en" ? "en-GB" : "ro-RO"))} lei`;
  const STAFF_LABEL = { cleaner: "Sună femeia de serviciu", technician: "Sună tehnicianul", laundry: "Sună spălătoria" };
  async function renderHome() {
    const d = await api("dashboard");
    const count = d.properties.length || 1;
    const occupancy = Math.round(d.properties.reduce((sum, p) => sum + p.occupancy, 0) / count);
    const revenue = d.properties.reduce((sum, p) => sum + p.revenue, 0);
    const prev = d.properties.reduce((sum, p) => sum + p.prevRevenue, 0);
    const monthName = new Date(`${d.month}-01T00:00:00Z`).toLocaleDateString((window.gfAdminLang === "en" ? "en-GB" : "ro-RO"), { month: "long", year: "numeric", timeZone: "UTC" });
    const kpi = (value, label, tab) => h(tab ? "button" : "div", { class: "pn-kpi", ...(tab ? { type: "button", on: { click: () => openTab(tab) } } : {}) }, h("b", null, value), h("span", null, label));
    const call = (key) => (d.contacts[key]
      ? h("a", { class: "pn-action", href: `tel:${d.contacts[key].replace(/[^+\d]/g, "")}` }, STAFF_LABEL[key])
      : h("button", { type: "button", class: "pn-action is-off", on: { click: () => openTab("contacts", "home") } }, STAFF_LABEL[key], h("small", null, "Număr nesetat · adaugă-l")));
    // pagina publica a apartamentului, cum o vede oaspetele
    const en = window.gfAdminLang === "en";
    const pubUrl = (p) => p.dynamic ? `${en ? "/en/apartment/" : "/apartament/"}?p=${encodeURIComponent(p.slug)}` : `${en ? "/en/apartments/" : "/apartamente/"}${p.slug}/`;
    // apasat pe apartament: calendarul cu prețuri și închideri; pagina publică rămâne ca link mic dedesubt
    const row = (p) => h("div", { class: "pn-apt-wrap" },
      h("button", { type: "button", class: "pn-apt pn-apt-link", "aria-label": `Calendar și prețuri pentru ${p.name}`, on: { click: () => go(() => renderSettings(p.slug, "calendar")) } },
        h("div", { class: "adm-bk-top" }, h("b", null, p.name, h("span", { class: "pn-view" }, " · calendar și prețuri ›")), h("b", null, lei(p.revenue))),
        h("div", { class: "pn-bar", role: "img", "aria-label": `Ocupare ${p.occupancy}%` }, h("i", { style: `width:${p.occupancy}%` })),
        h("small", null, `${p.occupancy}% ocupare · ${p.nights} din ${d.days} nopți · luna trecută ${lei(p.prevRevenue)}`)),
      h("a", { class: "pn-pub", href: pubUrl(p) }, "Vezi pagina, cum o vede oaspetele ›"));
    // administratorul vede apartamentele grupate pe proprietar; proprietarul doar pe ale lui
    const groups = new Map();
    for (const p of d.properties) {
      const key = isAdmin ? (p.owners.join(", ") || "Fără proprietar setat") : "Apartamentele mele";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Acasă"), h("p", null, monthName)),
      h("div", { class: "pn-kpis" },
        kpi(`${occupancy}%`, "grad de ocupare"), kpi(lei(revenue), "venit din platformă"),
        kpi(String(d.pending), d.pending === 1 ? "rezervare de confirmat" : "rezervări de confirmat", "bookings"), kpi(String(d.unread), d.unread === 1 ? "mesaj necitit" : "mesaje necitite", "chats")),
      h("p", { class: "pn-note" }, `Luna trecută: ${lei(prev)} din platformă. Venitul include doar rezervările directe, pentru că Booking și Airbnb nu transmit prețuri în calendar. Ocuparea le include și pe ale lor.`),
      h("div", { class: "pn-actions" }, call("cleaner"), call("technician"), call("laundry"),
        h("button", { type: "button", class: "pn-action is-main", on: { click: () => openTab("chats") } }, "Chat cu chiriașii", d.unread ? h("span", { class: "chat-badge" }, String(d.unread)) : null)),
      h("button", { type: "button", class: "pn-edit", on: { click: () => openTab("contacts", "home") } }, "Editează numerele de telefon ›"),
      ...[...groups].map(([title, list]) => h("section", { class: "adm-card pn-group" }, h("h2", null, title), list.map(row))),
      h("section", { class: "adm-card pn-group" }, h("h2", null, "Următorii oaspeți"),
        d.upcoming.length ? d.upcoming.map((b) => h("div", { class: "adm-bk-top pn-next" },
          h("div", null, h("b", null, b.guest_name), h("small", null, `${date(b.checkin)} – ${date(b.checkout)} · ${b.property_name}`)),
          h("span", { class: `mg-status is-${b.status}` }, STATUS[b.status]))) : h("p", null, "Nicio rezervare directă viitoare.")));
    const badge = nav.querySelector('[data-tab="chats"] .pn-dot');
    if (badge) { badge.textContent = d.unread || ""; badge.hidden = !d.unread; }
  }

  // ---------- mai mult (telefon) ----------
  function renderMore() {
    const extra = TAB_LIST().filter((t) => !t.main);
    fill(h("div", { class: "adm-head" }, h("h1", null, "Mai mult")),
      h("div", { class: "pn-hub" }, extra.map((t) => h("button", { type: "button", on: { click: () => openTab(t.tab, true) } }, h("b", null, t.label), h("span", null, t.hint))),
        h("button", { type: "button", on: { click: guarded(async () => { await api("logout", "POST"); logout(); }) } }, h("b", null, "Ieși din cont"), h("span", null, "Te deconectezi de pe acest telefon"))));
  }

  // ---------- ajutor (ghidul vine de la server, doar pentru conturile logate) ----------
  async function renderHelp() {
    const { html } = await api("help");
    const body = h("div", { class: "adm-card gh-body adm-help" });
    body.innerHTML = html;
    fill(h("div", { class: "adm-head" }, h("h1", null, "Ajutor"), h("p", null, "Cum vorbești cu oaspeții, cum funcționează check-in-ul cu regulamentul și cum pornești notificările pe telefon.")), body);
  }

  // ---------- recenzii ----------
  // intai apartamentele (cu media si numarul de recenzii), apoi recenziile apartamentului ales
  async function renderReviews() {
    const [{ reviews }, me] = await Promise.all([api("reviews"), api("me")]);
    const stats = (slug) => {
      const all = reviews.filter((r) => r.property_slug === slug), shown = all.filter((r) => !r.hidden);
      return { n: all.length, avg: shown.length ? (shown.reduce((sum, r) => sum + r.score, 0) / shown.length).toFixed(1) : null };
    };
    const props = me.properties.map((x) => ({ slug: x.slug, name: x.name, ...stats(x.slug) }))
      .sort((x, y) => y.n - x.n || x.name.localeCompare(y.name, "ro"));
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Recenzii"), h("p", null, "Alege apartamentul ca să-i vezi recenziile.")),
      h("p", { class: "pn-note" }, "Emailul pleacă a doua zi după plecare, pentru rezervările directe confirmate."),
      props.length ? h("div", { class: "pn-apts" }, props.map((x) => h("button", { type: "button", class: "pn-pick", on: { click: () => go(() => renderReviewsFor(x.slug, x.name)) } },
        h("span", null, h("b", null, x.name),
          h("small", null, x.n ? (x.avg ? `${x.avg}/10 · ${x.n} ${x.n === 1 ? "recenzie" : "recenzii"}` : `${x.n} ${x.n === 1 ? "recenzie ascunsă" : "recenzii ascunse"}`) : "Nicio recenzie încă")),
        h("i", { "aria-hidden": "true" }, "›")))) : h("p", { class: "adm-card" }, "Nu ai încă niciun apartament."));
  }

  async function renderReviewsFor(slug, name) {
    const reviews = (await api("reviews")).reviews.filter((r) => r.property_slug === slug);
    const shown = reviews.filter((r) => !r.hidden);
    const avg = shown.length ? (shown.reduce((sum, r) => sum + r.score, 0) / shown.length).toFixed(1) : null;
    fill(
      h("div", { class: "adm-head" }, h("h1", null, name), h("p", null, avg ? `Media ${avg} din ${shown.length} recenzii vizibile.` : "Nu există recenzii încă.")),
      reviews.length ? h("div", { class: "adm-list" }, reviews.map((r) => h("article", { class: "adm-card adm-booking" },
        h("div", { class: "adm-bk-top" }, h("b", null, `${r.score}/10 · ${r.author}`), r.hidden ? h("span", { class: "mg-status is-cancelled" }, "Ascunsă") : null),
        h("p", null, `${date(r.checkin)} – ${date(r.checkout)} · ${r.code}`),
        r.cleanliness ? h("p", null, `Curățenie ${r.cleanliness} · confort ${r.comfort} · facilități ${r.facilities} · locație ${r.location} · gazda ${r.host} · calitate-preț ${r.value}`) : null,
        r.body ? h("p", { class: "adm-note" }, r.body) : null,
        isAdmin ? h("div", { class: "adm-actions" }, h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { await api(`reviews/${r.id}`, "POST", { hidden: !r.hidden }); renderReviewsFor(slug, name); }) } }, r.hidden ? "Afișează" : "Ascunde")) : null))) : null);
  }

  // ---------- contacte echipa ----------
  async function renderContacts() {
    const { contacts, defaults } = await api("contacts");
    const say = h("p", { role: "status" });
    const field = (key, label) => h("label", { class: "bk-field" }, h("span", null, label),
      h("input", { name: key, type: "tel", value: contacts[key] || "", maxlength: 25, autocomplete: "off", placeholder: defaults && defaults[key] ? `${defaults[key]} (al complexului)` : "Ex.: 0722 123 456" }));
    fill(h("div", { class: "adm-head" }, h("h1", null, "Administrativ"),
        h("p", null, defaults ? "Numerele tale pentru femeia de serviciu, tehnician și spălătorie. Apar ca butoane de apel pe pagina Acasă. Dacă lași un câmp gol, apare numărul complexului, dacă există." : "Numerele complexului. Apar ca butoane de apel pe pagina Acasă la proprietarii care nu și-au pus numerele lor.")),
      h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        await api("contacts", "POST", Object.fromEntries(new FormData(ev.currentTarget).entries()));
        say.textContent = "Salvat.";
      }) } }, field("cleaner", "Femeia de serviciu"), field("technician", "Tehnician"), field("laundry", "Spălătorie"), say,
        h("button", { class: "btn btn-primary", type: "submit" }, "Salvează")));
  }

  // ---------- rezervari ----------
  // ---------- notarea oaspetilor ----------
  const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());
  // istoricul de la toate gazdele: doar medii, fara notele scrise
  function historyLine(x) {
    if (!x) return null;
    if (!x.n) return h("p", { class: "adm-hist" }, "Oaspete fără note de la gazde.");
    const low = Math.min(x.communication, x.cleanliness, x.rules) < 3 || x.again < x.n;
    return h("p", { class: `adm-hist${low ? " is-low" : ""}` },
      `${low ? "⚠ " : "★ "}Notat de ${x.hosts} ${x.hosts === 1 ? "gazdă" : "gazde"}: comunicare ${x.communication} · curățenie ${x.cleanliness} · reguli ${x.rules} · l-ar primi din nou: ${x.again} din ${x.n}`);
  }
  function rateForm(kind, row, done) {
    const r = row.rating;
    const sel = (name, label) => {
      const s = h("select", { name, required: true }, h("option", { value: "" }, "Alege"), [5, 4, 3, 2, 1].map((n) => h("option", { value: n, selected: r && r[name] === n }, `${n} ${n === 5 ? "foarte bine" : n === 1 ? "foarte rău" : ""}`.trim())));
      return h("label", { class: "bk-field" }, h("span", null, label), s);
    };
    const note = h("textarea", { name: "note", rows: 2, maxlength: 1000, placeholder: "Notă privată, o vezi doar tu" });
    note.value = r?.note || "";
    const say = h("p", { role: "status" });
    const form = h("form", { class: "adm-form adm-rate", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      await api("ratings", "POST", { [kind]: row.id, communication: Number(f.get("communication")), cleanliness: Number(f.get("cleanliness")), rules: Number(f.get("rules")), again: f.get("again") === "on", note: f.get("note") });
      done();
    }) } },
      h("div", { class: "adm-row" }, sel("communication", "Comunicare"), sel("cleanliness", "Curățenie lăsată"), sel("rules", "Respectarea regulilor")),
      h("label", { class: "bk-check" }, h("input", { type: "checkbox", name: "again", checked: r ? !!r.again : true }), h("span", null, "L-aș primi din nou")),
      h("label", { class: "bk-field" }, h("span", null, "Notă (opțional, privată)"), note),
      h("p", null, h("small", null, "Celelalte gazde văd doar mediile, nu și nota scrisă.")),
      h("button", { class: "btn btn-primary", type: "submit" }, r ? "Actualizează nota" : "Salvează nota"), say);
    return h("details", { class: "adm-rate-box" },
      h("summary", null, r ? `Nota ta: comunicare ${r.communication} · curățenie ${r.cleanliness} · reguli ${r.rules}${r.again ? "" : " · nu l-ai primi din nou"}` : "Notează oaspetele"),
      form);
  }

  // calendarul de ocupare din Rezervari: apasi o zi si vezi cine sta atunci
  const bkCalSlug = { v: null };
  async function bookingsCalendar(bookings) {
    const me = await api("me");
    if (!me.properties.length) return null;
    const slug = me.properties.some((x) => x.slug === bkCalSlug.v) ? bkCalSlug.v : me.properties[0].slug;
    bkCalSlug.v = slug;
    const data = await api(`properties/${slug}`);
    const p = data.property;
    const live = bookings.filter((b) => b.property_slug === slug && (b.status === "pending" || b.status === "confirmed"));
    const iso = (d) => d.toISOString().slice(0, 10);
    const plus = (str, n) => iso(new Date(Date.parse(str + "T00:00:00Z") + n * 86400000));
    const todayStr = todayIso();
    const MONTHS = ["Ianuarie", "Februarie", "Martie", "Aprilie", "Mai", "Iunie", "Iulie", "August", "Septembrie", "Octombrie", "Noiembrie", "Decembrie"];
    const rateOf = (d) => { for (let i = data.rates.length - 1; i >= 0; i--) { const r = data.rates[i]; if (r.date_from <= d && d < r.date_to) return r; } return null; };
    const wk = (d) => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return w === 5 || w === 6; };
    const priceOf = (d) => rateOf(d)?.price ?? (p.weekendPrice && wk(d) ? p.weekendPrice : p.basePrice);
    const bookingOn = (d) => live.find((b) => b.checkin <= d && d < b.checkout);
    const blockOn = (d) => data.blocks.find((b) => b.date_from <= d && d < b.date_to);
    let month = todayStr.slice(0, 7) + "-01";
    const firstMonth = plus(month, -180).slice(0, 7) + "-01", lastMonth = plus(month, 400).slice(0, 7) + "-01";
    let picked = null;
    const title = h("b", { class: "oc-title" });
    const grid = h("div", { class: "oc-grid" });
    const info = h("div", { class: "bkc-info", "aria-live": "polite" });
    const prev = h("button", { type: "button", class: "oc-nav", "aria-label": "Luna trecută", on: { click: () => { month = plus(month, -1).slice(0, 7) + "-01"; draw(); } } }, "‹");
    const next = h("button", { type: "button", class: "oc-nav", "aria-label": "Luna următoare", on: { click: () => { month = plus(month, 32).slice(0, 7) + "-01"; draw(); } } }, "›");
    const STAT = { pending: "De confirmat", confirmed: "Confirmată" };
    const put = (...kids) => info.replaceChildren(...kids.filter((k) => k != null));
    function showDay(d) {
      picked = d;
      const b = bookingOn(d), bl = blockOn(d);
      const leaving = live.find((x) => x.checkout === d);
      const head = h("b", null, date(d));
      if (b) {
        put(head, h("div", { class: "bkc-card" },
          h("div", { class: "adm-bk-top" }, h("b", null, b.guest_name), h("span", { class: `mg-status is-${b.status}` }, STAT[b.status])),
          h("p", null, `${date(b.checkin)} – ${date(b.checkout)} · ${b.adults} adulți${b.children ? `, ${b.children} ${b.children === 1 ? "copil" : "copii"}` : ""} · ${b.total} lei · ${b.code}`),
          h("p", null, h("a", { href: `tel:${b.guest_phone.replace(/[^+\d]/g, "")}` }, b.guest_phone), " · ", h("a", { href: `mailto:${b.guest_email}` }, b.guest_email)),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => document.getElementById(`bk-${b.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) } }, "Vezi rezervarea în listă")),
          leaving && leaving !== b ? h("p", { class: "adm-sub" }, `Tot azi pleacă ${leaving.guest_name} (${leaving.code}).`) : null);
      } else if (bl) {
        put(head, h("p", null, bl.source === "ical"
          ? `Ocupat din calendarul Booking / Airbnb, ${date(bl.date_from)} – ${date(bl.date_to)}. Detaliile rezervării sunt în Booking sau Airbnb.`
          : `Închis de tine, ${date(bl.date_from)} – ${date(bl.date_to)}${bl.note ? ` (${bl.note})` : ""}.`),
          leaving ? h("p", { class: "adm-sub" }, `Azi pleacă ${leaving.guest_name} (${leaving.code}).`) : null);
      } else {
        put(head, h("p", null, `Liber${p.basePrice ? ` · ${priceOf(d)} lei / noapte` : ""}.`),
          leaving ? h("p", { class: "adm-sub" }, `Azi pleacă ${leaving.guest_name} (${leaving.code}).`) : null);
      }
      draw();
    }
    function draw() {
      const [y, m] = month.split("-").map(Number);
      title.textContent = `${MONTHS[m - 1]} ${y}`;
      prev.disabled = month <= firstMonth; next.disabled = month >= lastMonth;
      const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const cells = ["L", "Ma", "Mi", "J", "V", "S", "D"].map((w) => h("span", { class: "oc-wd" }, w));
      for (let i = 0; i < lead; i++) cells.push(h("span", { class: "oc-empty" }));
      for (let n = 1; n <= days; n++) {
        const d = `${month.slice(0, 8)}${String(n).padStart(2, "0")}`;
        const b = bookingOn(d), bl = !b && blockOn(d);
        const cls = ["oc-day", d < todayStr && "is-old", b && (b.status === "pending" ? "is-pending" : "is-booked"), bl && (bl.source === "ical" ? "is-ext" : "is-closed"), d === todayStr && "is-today", d === picked && "is-sel"].filter(Boolean).join(" ");
        const label = b ? (b.checkin === d ? b.guest_name.split(" ")[0] : "·") : bl ? (bl.source === "ical" ? "extern" : "închis") : p.basePrice ? String(priceOf(d)) : "liber";
        cells.push(h("button", { type: "button", class: cls, "aria-label": `${n} ${MONTHS[m - 1]}`, on: { click: () => showDay(d) } }, h("b", null, String(n)), h("small", null, label)));
      }
      grid.replaceChildren(...cells);
    }
    draw();
    const picker = me.properties.length > 1 ? h("select", { "aria-label": "Apartamentul", on: { change: (ev) => { bkCalSlug.v = ev.target.value; guarded(renderBookings)(); } } },
      me.properties.map((x) => h("option", { value: x.slug, selected: x.slug === slug }, x.name))) : null;
    return h("section", { class: "adm-card oc" }, h("h2", null, "Calendar"),
      picker ? h("label", { class: "bk-field" }, h("span", null, "Apartamentul"), picker) : h("p", null, p.name),
      h("div", { class: "oc-head" }, prev, title, next), grid,
      h("div", { class: "oc-legend" }, h("span", { class: "oc-k is-booked" }, "confirmată"), h("span", { class: "oc-k is-pending" }, "de confirmat"), h("span", { class: "oc-k is-ext" }, "Booking/Airbnb"), h("span", { class: "oc-k is-closed" }, "închis")),
      h("p", { class: "adm-sub" }, "Apasă pe o zi ca să vezi cine stă atunci."), info);
  }

  async function renderBookings() {
    const { bookings } = await api("bookings");
    const calendarBox = await bookingsCalendar(bookings);
    const act = (b, action, label, cls, ask) => h("button", { type: "button", class: `btn ${cls}`, on: { click: guarded(async () => {
      if (ask && !confirm(ask)) return;
      await api(`bookings/${b.id}/${action}`, "POST");
      renderBookings();
    }) } }, label);
    const pending = bookings.filter((b) => b.status === "pending").length;
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Rezervări"), h("p", null, pending ? `${pending} de confirmat. Cererile fără răspuns expiră după 24 de ore.` : "Nimic de confirmat.")),
      calendarBox,
      bookings.length ? h("div", { class: "adm-list" }, bookings.map((b) => h("article", { class: "adm-card adm-booking", id: `bk-${b.id}` },
        h("div", { class: "adm-bk-top" }, h("b", null, b.guest_name), h("span", { class: `mg-status is-${b.status}` }, STATUS[b.status] || b.status), b.status === "confirmed" ? h("span", { class: `adm-paid${b.payment_status === "paid" ? " is-paid" : ""}` }, b.payment_status === "paid" ? "Plătită" : "Neplătită") : null),
        h("p", null, `${b.property_name} · ${date(b.checkin)} – ${date(b.checkout)} · ${b.adults} adulți${b.children ? `, ${b.children} ${b.children === 1 ? "copil" : "copii"}${b.children_ages ? ` (${b.children_ages.split(",").map((a) => (a === "0" ? "sub 2 ani" : `${a} ani`)).join(", ")})` : ""}` : ""} · ${b.total} lei${b.discount ? ` (reducere club ${b.discount} lei)` : ""}`),
        b.extras ? h("p", null, `Taxe suplimentare: ${b.extras}`) : null,
        h("p", null, h("a", { href: `tel:${b.guest_phone.replace(/[^+\d]/g, "")}` }, b.guest_phone), " · ", h("a", { href: `mailto:${b.guest_email}` }, b.guest_email), ` · ${b.code}`),
        b.note ? h("p", { class: "adm-note" }, b.note) : null,
        historyLine(b.history),
        b.status === "confirmed" && b.checkin <= todayIso() ? rateForm("bookingId", b, renderBookings) : null,
        h("div", { class: "adm-actions" },
          b.status === "pending" ? act(b, "confirm", "Confirmă", "btn-primary") : null,
          b.status === "pending" ? act(b, "decline", "Refuză", "btn-ghost", "Refuzi această rezervare? Oaspetele primește un email.") : null,
          b.status === "confirmed" && b.payment_status !== "paid" ? act(b, "paid", "Am primit plata", "btn-primary", "Confirmi că ai primit plata? Oaspetele primește un email că totul este în regulă.") : null,
          b.status === "confirmed" ? act(b, "cancel", "Anulează", "btn-ghost", "Anulezi această rezervare confirmată? Oaspetele primește un email.") : null)))) : h("p", { class: "adm-card" }, "Nu există rezervări încă."));
  }

  // ---------- anunt in aplicatie ----------
  // ---------- notificari de la proprietar catre oaspetii lui ----------
  async function renderOwnerPush() {
    const d = await api("owner-push");
    const status = h("p", { role: "status" });
    const when = (ms) => new Date(ms).toLocaleDateString("ro-RO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    const total = d.properties.reduce((s, p) => s + p.devices, 0);
    const REPEAT = { none: "O singură dată", weekly: "Săptămânal", monthly: "Lunar", yearly: "Anual" };
    const nameOf = (slug) => (d.properties.find((x) => x.slug === slug) || {}).name || slug;
    const bucNow = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());
    const tomorrow = new Date(Date.parse(bucNow + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
    const waitNote = d.nextAt ? h("p", { class: "bk-err" }, `Următoarea notificare imediată o poți trimite după ${when(d.nextAt)}. O poți programa oricând.`) : null;
    const dateIn = h("input", { type: "date", name: "sendDate", value: tomorrow, min: bucNow });
    const timeIn = h("input", { type: "time", name: "sendTime", value: "10:00", step: "300" });
    const repeatIn = h("select", { name: "repeat" }, Object.entries(REPEAT).map(([v, t]) => h("option", { value: v }, t)));
    const schedBox = h("div", { class: "pn-sched", hidden: true },
      h("div", { class: "pn-sched-row" },
        h("label", { class: "bk-field" }, h("span", null, "Data"), dateIn),
        h("label", { class: "bk-field" }, h("span", null, "Ora"), timeIn)),
      h("label", { class: "bk-field" }, h("span", null, "Repetare"), repeatIn),
      h("p", { class: "adm-sub" }, "Ora României. Notificarea pleacă în câteva minute după ora aleasă. La repetare, se trimite din nou în aceeași zi a săptămânii, lunii sau anului."));
    const submitBtn = h("button", { class: "btn btn-primary btn-lg", type: "submit", disabled: !d.enabled || !d.properties.length }, "Trimite acum");
    const modeIn = h("select", { name: "mode", on: { change: () => {
      const later = modeIn.value === "later";
      schedBox.hidden = !later;
      submitBtn.textContent = later ? "Programează" : "Trimite acum";
      submitBtn.disabled = !d.enabled || !d.properties.length || (!later && (!!d.nextAt || !total));
    } } }, h("option", { value: "now" }, "Acum"), h("option", { value: "later" }, "La o dată și oră"));
    submitBtn.disabled = !d.enabled || !d.properties.length || !!d.nextAt || !total;
    const send = async (ev) => {
      ev.preventDefault();
      const form = ev.currentTarget;
      const f = new FormData(form);
      const later = f.get("mode") === "later";
      const p = d.properties.find((x) => x.slug === f.get("slug"));
      if (!later && !confirm(`Trimiți notificarea la ${p ? p.devices : 0} ${p && p.devices === 1 ? "telefon" : "telefoane"}? Nu poate fi retrasă și următoarea o poți trimite peste 7 zile.`)) return;
      if (later && (!f.get("sendDate") || !f.get("sendTime"))) { status.textContent = "Alege data și ora."; return; }
      submitBtn.disabled = true;
      status.textContent = later ? "Se programează..." : "Se trimite...";
      try {
        const body = { slug: f.get("slug"), title: f.get("title"), body: f.get("body") };
        if (later) Object.assign(body, { sendDate: f.get("sendDate"), sendTime: f.get("sendTime"), repeat: f.get("repeat") });
        const r = await api("owner-push", "POST", body);
        status.textContent = later ? "Notificarea a fost programată." : `Trimisă la ${r.sent} ${r.sent === 1 ? "telefon" : "telefoane"}${r.failed ? `, nereușite: ${r.failed}` : ""}.`;
        form.reset();
        setTimeout(() => guarded(renderOwnerPush)(), 1200);
      } catch (e) { status.textContent = e.message; submitBtn.disabled = false; }
    };
    const scheduled = d.scheduled && d.scheduled.length ? h("section", { class: "adm-card" }, h("h2", null, "Programate"),
      d.scheduled.map((x) => h("div", { class: "adm-item" },
        h("span", null, h("b", null, x.title), h("br"), h("small", null, `${nameOf(x.property_slug)} · ${REPEAT[x.repeat] || x.repeat} · următoarea: ${when(x.next_at)}`)),
        h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { if (confirm("Anulezi notificarea programată?")) { await api(`owner-push/${x.id}`, "DELETE"); renderOwnerPush(); } }) } }, "Anulează")))) : null;
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Notificări"), h("p", null, "Trimite un mesaj pe telefon oaspeților care au stat sau vor sta la apartamentul tău.")),
      h("div", { class: "adm-card" },
        h("p", null, "Notificarea ajunge doar la oaspeții cu rezervare confirmată la apartamentul tău care au aplicația Green Future cu notificările pornite. La apăsare, se deschide pagina apartamentului."),
        h("p", null, "Poți trimite o notificare pe săptămână. O poți trimite acum sau o poți programa la o dată și oră, o singură dată sau repetat. Folosește-o pentru lucruri utile: o perioadă liberă, o reducere, o veste despre apartament.")),
      h("form", { class: "adm-card adm-login", on: { submit: send } },
        d.enabled ? null : h("p", { class: "bk-err" }, "Notificările nu sunt pornite pe server."),
        !d.properties.length ? h("p", { class: "bk-err" }, "Nu ai încă un apartament publicat. Poți trimite notificări după ce apartamentul apare pe site și primește rezervări.") : null,
        waitNote,
        h("label", { class: "bk-field" }, h("span", null, "Apartamentul"), h("select", { name: "slug", disabled: !d.properties.length }, d.properties.length ? d.properties.map((p) => h("option", { value: p.slug }, `${p.name} (${p.devices} ${p.devices === 1 ? "telefon" : "telefoane"})`)) : h("option", { value: "" }, "Niciun apartament publicat"))),
        h("label", { class: "bk-field" }, h("span", null, "Titlu"), h("input", { name: "title", required: true, maxlength: 80, placeholder: "Ex.: Weekend liber la 1 decembrie" })),
        h("label", { class: "bk-field" }, h("span", null, "Mesaj"), h("textarea", { name: "body", rows: 3, required: true, maxlength: 240, placeholder: "Ex.: Apartamentul e liber de vineri până duminică. Rezervă direct din aplicație, fără comision." })),
        h("label", { class: "bk-field" }, h("span", null, "Când trimiți"), modeIn),
        schedBox,
        status,
        submitBtn,
        d.properties.length && !total ? h("p", null, "Momentan niciun oaspete al apartamentului tău nu are aplicația cu notificări. Poți programa notificarea; ajunge la oaspeții care au aplicația în momentul trimiterii.") : null),
      scheduled,
      d.history.length ? h("section", { class: "adm-card" }, h("h2", null, "Trimise"), d.history.map((x) => h("div", { class: "adm-item" }, h("span", null, `${when(x.created_at)} · ${x.title} · ${x.sent} ${x.sent === 1 ? "telefon" : "telefoane"}`)))) : null);
  }

  async function renderPush() {
    const { devices, attitude, ownersNew, enabled } = await api("push");
    const countFor = (aud) => (aud === "attitude" ? attitude : aud === "owners_new" ? ownersNew : devices);
    const status = h("p", { role: "status" });
    const send = async (ev) => {
      ev.preventDefault();
      const form = ev.currentTarget;
      const f = new FormData(form);
      const aud = f.get("audience") || "all";
      if (!confirm(`Trimiți anunțul pe ${countFor(aud)} telefoane? Nu poate fi retras.`)) return;
      const btn = form.querySelector("[type=submit]");
      btn.disabled = true;
      status.textContent = "Se trimite...";
      let sent = 0, failed = 0, after = "";
      try {
        do {
          const r = await api("push", "POST", { title: f.get("title"), body: f.get("body"), url: f.get("url"), audience: aud, after });
          sent += r.sent; failed += r.failed; after = r.next;
        } while (after);
        status.textContent = `Trimis: ${sent}${failed ? `, nereușite: ${failed}` : ""}.`;
        form.reset();
      } catch (e) { status.textContent = e.message; }
      btn.disabled = false;
    };
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Anunț în aplicație"), h("p", null, `${devices} telefoane cu aplicația, din care ${attitude} clienți Attitude.`)),
      h("form", { class: "adm-card adm-login", on: { submit: send } },
        enabled ? null : h("p", { class: "bk-err" }, "Cheia pentru notificări nu e pusă pe server."),
        h("label", { class: "bk-field" }, h("span", null, "Cui trimiți"), h("select", { name: "audience" },
          h("option", { value: "all" }, `Toți utilizatorii Green Future (${devices})`),
          h("option", { value: "attitude" }, `Clienții Attitude: au comandat la bistro din aplicație (${attitude})`),
          isAdmin ? h("option", { value: "owners_new" }, `Proprietarii fără apartament publicat (${ownersNew})`) : null)),
        h("label", { class: "bk-field" }, h("span", null, "Titlu"), h("input", { name: "title", required: true, maxlength: 80 })),
        h("label", { class: "bk-field" }, h("span", null, "Mesaj"), h("textarea", { name: "body", rows: 3, maxlength: 240 })),
        h("label", { class: "bk-field" }, h("span", null, "Pagina deschisă la apăsare"), h("select", { name: "url" }, [["/", "Prima pagină"], ["/#apartamente", "Apartamente"], ["/restaurant/", "Bistro"], ["/abonamente/", "Abonamente"], ["/admin/", "Panoul proprietarului"]].map(([v, t]) => h("option", { value: v }, t)))),
        status,
        h("button", { class: "btn btn-primary btn-lg", type: "submit", disabled: !enabled || !devices }, "Trimite")));
  }

  // ---------- comenzi restaurant ----------
  const ORDER_STATUS = { new: "Nouă", confirmed: "Confirmată", delivered: "Livrată", cancelled: "Anulată" };
  let orderTimer = null, orderSig = "", orderIds = null, audio = null;
  const stopOrders = () => { clearInterval(orderTimer); orderTimer = null; orderIds = null; };
  // telefonul si browserul lasa sunetul sa porneasca doar dupa o atingere
  document.addEventListener("pointerdown", () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} });
  function beep() {
    if (!audio || audio.state !== "running") return;
    [0, .22].forEach((at) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(.18, audio.currentTime + at);
      g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + at + .18);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + at);
      o.stop(audio.currentTime + at + .2);
    });
  }
  async function renderOrders(poll) {
    const { orders } = await api("orders");
    const sig = JSON.stringify(orders.map((o) => [o.id, o.status]));
    const fresh = orders.filter((o) => o.status === "new").map((o) => o.id);
    if (orderIds && fresh.some((id) => !orderIds.includes(id))) beep();
    orderIds = fresh;
    if (poll === true && sig === orderSig) return;
    orderSig = sig;
    if (!orderTimer) orderTimer = setInterval(() => renderOrders(true).catch(() => {}), 20000);
    const act = (o, action, label, cls) => h("button", { type: "button", class: `btn ${cls}`, on: { click: guarded(async () => {
      await api(`orders/${o.id}/${action}`, "POST");
      renderOrders();
    }) } }, label);
    const open = orders.filter((o) => o.status === "new").length;
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Comenzi la cameră"), h("p", null, open ? `${open} comenzi noi.` : "Nicio comandă nouă.")),
      h("p", { class: "pn-note" }, "Lista se actualizează singură. Lasă pagina deschisă și atinge ecranul o dată ca să se audă sunetul la comenzile noi."),
      orders.length ? h("div", { class: "adm-list" }, orders.map((o) => h("article", { class: "adm-card adm-booking" },
        h("div", { class: "adm-bk-top" }, h("b", null, `Ap. ${o.apartment} · ${o.guest_name}`), h("span", { class: `mg-status is-${{ new: "pending", confirmed: "confirmed", delivered: "confirmed", cancelled: "cancelled" }[o.status]}` }, ORDER_STATUS[o.status] || o.status)),
        h("p", null, o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")),
        h("p", null, h("b", null, `${o.total} lei`), `${o.discount ? ` (reducere club ${o.discount} lei)` : ""} pe nota camerei · `, h("a", { href: `tel:${o.guest_phone.replace(/[^+\d]/g, "")}` }, o.guest_phone), ` · ${o.code}${o.demo ? " · TEST" : ""}`),
        o.note ? h("p", { class: "adm-note" }, o.note) : null,
        h("div", { class: "adm-actions" },
          o.status === "new" ? act(o, "confirm", "Confirmă", "btn-primary") : null,
          o.status === "confirmed" ? act(o, "deliver", "Marchează livrată", "btn-primary") : null,
          o.status === "new" || o.status === "confirmed" ? act(o, "cancel", "Anulează", "btn-ghost") : null)))) : h("p", { class: "adm-card" }, "Nu există comenzi încă."));
  }

  // ---------- meniul bistroului ----------
  async function renderMenu(openCat) {
    const m = await api("menu");
    const row = (...kids) => h("div", { class: "adm-row" }, kids);
    const text = (label, name, value, attrs) => h("label", { class: "bk-field" }, h("span", null, label), h("input", { name, value: value ?? "", ...attrs }));
    const area = (label, name, value) => { const t = h("textarea", { name, rows: 2, maxlength: 500 }); t.value = value ?? ""; return h("label", { class: "bk-field" }, h("span", null, label), t); };
    const hours = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      await api("menu/settings", "PATCH", { from: f.get("from"), to: f.get("to") });
      renderMenu(openCat);
    }) } }, h("h2", null, "Program comenzi"),
      h("p", null, m.settings.from ? (m.open ? "Acum se primesc comenzi." : "Acum nu se primesc comenzi.") : "Fără program: comenzile se primesc oricând."),
      row(text("De la", "from", m.settings.from, { type: "time" }), text("Până la", "to", m.settings.to, { type: "time" })),
      h("button", { class: "btn btn-primary", type: "submit" }, "Salvează programul"));
    const editItem = (item, categoryId) => {
      const isNew = !item;
      const i = item || {};
      const del = h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => {
        if (!confirm("Ștergi produsul din meniu? Comenzile vechi rămân.")) return;
        await api(`menu/items/${i.id}`, "DELETE");
        renderMenu(i.category_id);
      }) } }, "Șterge produsul");
      const photoSay = h("p", { role: "status" });
      const photo = isNew ? null : h("section", { class: "adm-card" }, h("h2", null, "Poză"),
        i.photo ? h("img", { class: "mn-photo", src: i.photo, alt: "" }) : h("p", null, "Fără poză."),
        h("input", { type: "file", accept: "image/*", "aria-label": "Alege o poză", on: { change: guarded(async (ev) => {
          const file = ev.target.files[0];
          if (!file) return;
          photoSay.textContent = "Se încarcă...";
          const blob = await shrink(file);
          const r = await fetch(`/api/admin/menu/items/${i.id}/photo`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "image/jpeg" }, body: blob });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(ERR[data.error] || "Poza nu a putut fi încărcată.");
          const fresh = (await api("menu")).items.find((x) => x.id === i.id);
          editItem(fresh, fresh.category_id);
        }) } }), photoSay,
        i.photo ? h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => {
          await api(`menu/items/${i.id}/photo`, "DELETE");
          const fresh = (await api("menu")).items.find((x) => x.id === i.id);
          editItem(fresh, fresh.category_id);
        }) } }, "Scoate poza") : null);
      fill(h("button", { type: "button", class: "bk-back", on: { click: guarded(() => renderMenu(categoryId)) } }, "‹ Înapoi la meniu"),
        h("div", { class: "adm-head" }, h("h1", null, isNew ? "Produs nou" : i.name_ro)),
        h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget);
          const body = Object.fromEntries(f.entries());
          body.active = f.get("active") === "on";
          body.price = Number(body.price);
          if (isNew) await api("menu/items", "POST", body); else await api(`menu/items/${i.id}`, "PATCH", body);
          renderMenu(body.categoryId);
        }) } },
          h("label", { class: "bk-field" }, h("span", null, "Categorie"), h("select", { name: "categoryId", required: true }, m.categories.map((c) => h("option", { value: c.id, selected: c.id === (i.category_id || categoryId) }, c.name_ro)))),
          text("Nume în română", "nameRo", i.name_ro, { required: true, maxlength: 120 }),
          text("Nume în engleză (opțional)", "nameEn", i.name_en === i.name_ro ? "" : i.name_en, { maxlength: 120 }),
          text("Preț (lei)", "price", i.price, { type: "number", min: 1, max: 100000, step: 1, required: true, inputmode: "numeric" }),
          area("Descriere în română", "descRo", i.desc_ro), area("Descriere în engleză", "descEn", i.desc_en),
          area("Alergeni în română", "allergensRo", i.allergens_ro), area("Alergeni în engleză", "allergensEn", i.allergens_en),
          h("p", { class: "pn-note" }, "Verifică alergenii cu bucătăria. Ce scrii aici văd oaspeții înainte să comande."),
          h("label", { class: "bk-check" }, h("input", { type: "checkbox", name: "active", checked: isNew || !!i.active }), h("span", null, "Apare în meniu")),
          h("button", { class: "btn btn-primary", type: "submit" }, isNew ? "Adaugă produsul" : "Salvează")),
        photo, isNew ? null : del);
      window.scrollTo(0, 0);
    };
    const item = (i, list, n) => h("article", { class: `adm-card mn-item${i.active ? "" : " is-off"}` },
      h("div", { class: "adm-bk-top" }, h("b", null, i.name_ro), h("span", null, `${i.price} lei`)),
      i.active ? null : h("p", { class: "pn-note" }, "Nu apare în meniu"),
      h("div", { class: "adm-actions" },
        h("button", { type: "button", class: `btn ${i.soldOut ? "btn-primary" : "btn-ghost"}`, on: { click: guarded(async () => { await api(`menu/items/${i.id}/soldout`, "POST", { on: !i.soldOut }); renderMenu(i.category_id); }) } }, i.soldOut ? "Epuizat azi: reactivează" : "Epuizat azi"),
        h("button", { type: "button", class: "btn btn-ghost", on: { click: () => editItem(i, i.category_id) } }, "Editează"),
        n > 0 ? h("button", { type: "button", class: "btn btn-ghost", "aria-label": `Mută mai sus ${i.name_ro}`, on: { click: guarded(async () => { await api(`menu/items/${i.id}/move`, "POST", { dir: "up" }); renderMenu(i.category_id); }) } }, "↑") : null,
        n < list.length - 1 ? h("button", { type: "button", class: "btn btn-ghost", "aria-label": `Mută mai jos ${i.name_ro}`, on: { click: guarded(async () => { await api(`menu/items/${i.id}/move`, "POST", { dir: "down" }); renderMenu(i.category_id); }) } }, "↓") : null));
    const cats = m.categories.map((c, n) => {
      const items = m.items.filter((i) => i.category_id === c.id);
      const rename = h("form", { class: "adm-inline", hidden: true, on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget);
        await api(`menu/categories/${c.id}`, "PATCH", { nameRo: f.get("nameRo"), nameEn: f.get("nameEn") });
        renderMenu(c.id);
      }) } }, text("Nume în română", "nameRo", c.name_ro, { required: true, maxlength: 80 }), text("Nume în engleză", "nameEn", c.name_en, { maxlength: 80 }), h("button", { class: "btn btn-primary", type: "submit" }, "Salvează categoria"));
      return h("details", { class: "adm-card mn-cat", open: c.id === openCat ? true : null },
        h("summary", null, h("b", null, c.name_ro), h("span", null, `${items.length} produse`)),
        h("div", { class: "adm-actions" },
          h("button", { type: "button", class: "btn btn-primary", on: { click: () => editItem(null, c.id) } }, "Adaugă produs"),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { rename.hidden = !rename.hidden; } } }, "Redenumește"),
          n > 0 ? h("button", { type: "button", class: "btn btn-ghost", "aria-label": `Mută mai sus ${c.name_ro}`, on: { click: guarded(async () => { await api(`menu/categories/${c.id}/move`, "POST", { dir: "up" }); renderMenu(c.id); }) } }, "↑") : null,
          n < m.categories.length - 1 ? h("button", { type: "button", class: "btn btn-ghost", "aria-label": `Mută mai jos ${c.name_ro}`, on: { click: guarded(async () => { await api(`menu/categories/${c.id}/move`, "POST", { dir: "down" }); renderMenu(c.id); }) } }, "↓") : null,
          items.length ? null : h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { if (confirm("Ștergi categoria goală?")) { await api(`menu/categories/${c.id}`, "DELETE"); renderMenu(); } }) } }, "Șterge categoria")),
        rename, items.map((i, k) => item(i, items, k)));
    });
    const add = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      const { id } = await api("menu/categories", "POST", { nameRo: f.get("nameRo"), nameEn: f.get("nameEn") });
      renderMenu(id);
    }) } }, h("h2", null, "Categorie nouă"), row(text("Nume în română", "nameRo", "", { required: true, maxlength: 80 }), text("Nume în engleză (opțional)", "nameEn", "", { maxlength: 80 })), h("button", { class: "btn btn-ghost", type: "submit" }, "Adaugă categoria"));
    fill(h("div", { class: "adm-head" }, h("h1", null, "Meniu"), h("p", null, `${m.items.length} produse. Modificările apar imediat pe site și în aplicație.`)), hours, ...cats, add);
  }

  // ---------- mesaje ----------
  let chatTimer = null;
  const stopChat = () => { clearInterval(chatTimer); chatTimer = null; };
  const when = (ms) => new Date(ms).toLocaleString((window.gfAdminLang === "en" ? "en-GB" : "ro-RO"), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  async function renderChats() {
    stopChat();
    const { chats } = await api("chats");
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Mesaje"), h("p", null, chats.some((c) => c.unread) ? "Ai mesaje necitite." : "Nimic necitit.")),
      chats.length ? h("div", { class: "adm-list" }, chats.map((c) => h("button", { type: "button", class: "adm-card acc-chat adm-chat-row", on: { click: guarded(() => renderThread(c.id)) } },
        h("div", { class: "adm-bk-top" }, h("b", null, c.guest_name), c.unread ? h("span", { class: "chat-badge" }, `${c.unread} noi`) : null),
        h("span", null, c.property_name), h("span", null, c.last)))) : h("p", { class: "adm-card" }, "Nu există mesaje încă."));
  }
  async function renderThread(id) {
    stopChat();
    const list = h("div", { class: "chat-list", role: "log", "aria-live": "polite" });
    const err = h("p", { class: "bk-err", role: "alert", hidden: true });
    const input = h("textarea", { rows: 2, maxlength: 1000, placeholder: "Scrie răspunsul", "aria-label": "Răspuns" });
    let shown = -1;
    const load = async () => {
      const t = await api(`chats/${id}`);
      title.textContent = `${t.guestName}, ${t.propertyName}`;
      if (t.messages.length === shown) return;
      shown = t.messages.length;
      list.replaceChildren(...t.messages.map((m) => h("div", { class: `msg ${m.sender === "owner" ? "me" : "them"}` }, h("span", null, m.body), h("small", null, when(m.created_at)))));
      list.scrollTop = list.scrollHeight;
    };
    const title = h("b");
    fill(h("div", { class: "chat adm-thread" },
      h("header", { class: "chat-head" }, h("button", { type: "button", class: "chat-back", "aria-label": "Înapoi", on: { click: guarded(renderChats) } }, "‹"), title),
      list, err,
      h("form", { class: "chat-form", on: { submit: async (ev) => {
        ev.preventDefault();
        const body = input.value.trim();
        if (!body) return;
        err.hidden = true;
        try { await api(`chats/${id}`, "POST", { body }); input.value = ""; await load(); }
        catch (e) { err.textContent = e.message; err.hidden = false; }
      } } }, input, h("button", { type: "submit", class: "btn btn-primary" }, "Trimite"))));
    await load();
    chatTimer = setInterval(() => load().catch(() => {}), 6000);
  }

  // ---------- oaspeti cu cont ----------
  const LEVEL = { member: "Membru", silver: "Silver", gold: "Gold" };
  async function renderGuests() {
    const { guests } = await api("guests");
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Oaspeți"), h("p", null, `${guests.length} conturi în Green Future Club.`)),
      guests.length ? h("div", { class: "adm-list" }, guests.map((g) => h("article", { class: "adm-card adm-booking" },
        h("div", { class: "adm-bk-top" }, h("b", null, g.name), h("span", { class: "mg-status" }, LEVEL[g.level])),
        h("p", null, h("a", { href: `mailto:${g.email}` }, g.email), " · ", h("a", { href: `tel:${g.phone.replace(/[^+\d]/g, "")}` }, g.phone)),
        h("p", null, `${g.stays} sejururi încheiate · ${g.orders} comenzi livrate`),
        h("label", { class: "bk-field" }, h("span", null, "Nivel"), h("select", { on: { change: guarded(async (e) => { await api(`guests/${g.id}`, "POST", { level: e.target.value }); renderGuests(); }) } },
          [["auto", "Automat"], ["member", "Membru"], ["silver", "Silver"], ["gold", "Gold"]].map(([v, t]) => h("option", { value: v, selected: (g.level_override || "auto") === v }, t))))))) : h("p", { class: "adm-card" }, "Nu există conturi încă."));
  }

  // ---------- oferte ----------
  async function renderOffers() {
    const [{ offers, push }, { guests }] = await Promise.all([api("offers"), api("guests")]);
    const KIND = { stay: "Sejur", bistro: "Bistro", info: "Doar informare" };
    const who = (o) => (o.guestName ? o.guestName : { all: "Toți oaspeții", member: "Membri", silver: "Silver", gold: "Gold" }[o.audience] || "Oaspete șters");
    const notify = async (id, say) => {
      let sent = 0, failed = 0, after = "";
      do {
        const r = await api(`offers/${id}/notify`, "POST", { after });
        sent += r.sent; failed += r.failed; after = r.next;
      } while (after);
      say.textContent = sent || failed ? `Notificări trimise: ${sent}${failed ? `, nereușite: ${failed}` : ""}.` : "Niciun telefon cu aplicația nu e autentificat în acest public.";
    };
    const today = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const status = h("p", { role: "status" });
    const form = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      const { id } = await api("offers", "POST", { title: f.get("title"), body: f.get("body"), audience: f.get("audience"), kind: f.get("kind"), pct: f.get("kind") === "info" ? 0 : Number(f.get("pct")), validTo: f.get("validTo") });
      await renderOffers();
    }) } },
      h("h2", null, "Ofertă nouă"),
      h("p", null, "Scrie {nume} ca să apară prenumele oaspetelui în cont. Oferta se folosește o singură dată, iar reducerea nu se adună cu cea de nivel. La sejur se aplică doar apartamentelor care participă la club."),
      h("label", { class: "bk-field" }, h("span", null, "Titlu"), h("input", { name: "title", required: true, maxlength: 80, placeholder: "{nume}, revino în Sinaia" })),
      h("label", { class: "bk-field" }, h("span", null, "Text"), h("textarea", { name: "body", rows: 3, required: true, maxlength: 400 })),
      h("div", { class: "adm-row" },
        h("label", { class: "bk-field" }, h("span", null, "Pentru cine"), h("select", { name: "audience" },
          h("option", { value: "all" }, "Toți oaspeții"), h("option", { value: "member" }, "Membri"), h("option", { value: "silver" }, "Silver"), h("option", { value: "gold" }, "Gold"),
          guests.map((g) => h("option", { value: `guest:${g.id}` }, `${g.name} (${g.email})`)))),
        h("label", { class: "bk-field" }, h("span", null, "Tip"), h("select", { name: "kind" }, h("option", { value: "stay" }, "Reducere la sejur"), h("option", { value: "bistro" }, "Reducere la bistro"), h("option", { value: "info" }, "Doar informare"))),
        h("label", { class: "bk-field" }, h("span", null, "Reducere (%)"), h("input", { name: "pct", type: "number", min: 1, max: 50, value: 15 })),
        h("label", { class: "bk-field" }, h("span", null, "Valabilă până la"), h("input", { name: "validTo", type: "date", required: true, value: today }))),
      h("button", { class: "btn btn-primary", type: "submit" }, "Creează oferta"));
    fill(
      h("div", { class: "adm-head" }, h("h1", null, "Oferte"), h("p", null, "Oaspeții le văd în tabul Cont.")),
      form, status,
      offers.length ? h("div", { class: "adm-list" }, offers.map((o) => {
        const say = h("p", { role: "status" });
        return h("article", { class: "adm-card adm-booking" },
          h("div", { class: "adm-bk-top" }, h("b", null, o.title), h("span", { class: `mg-status ${o.active ? "is-confirmed" : "is-cancelled"}` }, o.active ? "Activă" : "Oprită")),
          h("p", null, o.body),
          h("p", null, `${who(o)} · ${KIND[o.kind]}${o.pct ? ` -${o.pct}%` : ""} · până la ${date(o.valid_to)} · folosită de ${o.used} ori`),
          o.active ? h("div", { class: "adm-actions" },
            h("button", { type: "button", class: "btn btn-primary", disabled: !push, on: { click: guarded(async () => { if (confirm("Trimiți notificarea? Nu poate fi retrasă.")) await notify(o.id, say); }) } }, "Trimite notificare"),
            h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { if (confirm("Oprești oferta?")) { await api(`offers/${o.id}/stop`, "POST"); renderOffers(); } }) } }, "Oprește")) : null,
          say);
      })) : h("p", { class: "adm-card" }, "Nu există oferte încă."));
  }

  // ---------- facilitati: proprietarul adauga cate vrea, fiecare cu "x" ----------
  // tine lista intr-un textarea ascuns (name="amenities"), ca formularele sa o citeasca la fel ca inainte
  // facilitatile cele mai des intalnite: se bifeaza; restul se scriu in campul de jos
  const COMMON_AMEN = [
    "Piscină interioară (contra cost)", "Spa: saune și duș de gheață (contra cost)", "Sală de fitness (contra cost)",
    "Wi-Fi", "Smart TV", "Bucătărie complet utilată", "Espressor", "Mașină de spălat vase", "Mașină de spălat rufe",
    "Uscător de rufe", "Fier de călcat", "Uscător de păr", "Aer condiționat", "Balcon", "Terasă", "Vedere la munte",
    "Parcare gratuită", "Parcare subterană", "Lift", "Lenjerie și prosoape incluse", "Pat matrimonial", "Canapea extensibilă",
    "Pătuț pentru copii", "Duș walk-in", "Cadă", "Birou de lucru", "Animale de companie acceptate", "Nefumători",
  ];
  function amenityEditor(list) {
    const items = [...(list || [])];
    const hidden = h("textarea", { name: "amenities", hidden: true });
    const chips = h("div", { class: "adm-chips" });
    const low = (x) => x.toLowerCase();
    const has = (v) => items.some((x) => low(x) === low(v));
    const boxes = COMMON_AMEN.map((v) => {
      const cb = h("input", { type: "checkbox", value: v, on: { change: (e) => {
        if (e.target.checked) { if (!has(v) && items.length < 100) items.push(v); }
        else { const i = items.findIndex((x) => low(x) === low(v)); if (i >= 0) items.splice(i, 1); }
        draw();
      } } });
      return { v, cb, el: h("label", { class: "adm-tick" }, cb, h("span", null, v)) };
    });
    const draw = () => {
      hidden.value = items.join("\n");
      for (const b of boxes) b.cb.checked = has(b.v);
      // in etichete apar doar cele scrise de proprietar; cele bifate se vad in lista de mai sus
      const own = items.map((a, i) => ({ a, i })).filter(({ a }) => !COMMON_AMEN.some((v) => low(v) === low(a)));
      chips.replaceChildren(...own.map(({ a, i }) => h("span", { class: "adm-chip" }, a,
        h("button", { type: "button", "aria-label": `Șterge ${a}`, on: { click: () => { items.splice(i, 1); draw(); } } }, "×"))));
      chips.hidden = !own.length;
    };
    const input = h("input", { maxlength: 80, placeholder: "Ex.: Balcon cu vedere la Bucegi", "aria-label": "Facilitate nouă" });
    const add = () => {
      // se pot lipi mai multe deodata, cate una pe rand sau separate prin virgula
      for (const v of input.value.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)) if (items.length < 100 && !has(v)) items.push(v.slice(0, 80));
      input.value = "";
      draw();
      input.focus();
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    draw();
    return h("div", { class: "bk-field" }, h("span", null, "Facilități (bifează ce ai)"),
      h("div", { class: "adm-ticks" }, boxes.map((b) => b.el)),
      h("span", { class: "adm-sub" }, "Altele, scrise de tine"), chips,
      h("div", { class: "adm-chip-add" }, input, h("button", { type: "button", class: "btn btn-ghost", on: { click: add } }, "Adaugă")), hidden);
  }

  // ---------- apartament nou si prezentare ----------
  const listingFields = (p) => [
    h("label", { class: "bk-field" }, h("span", null, "Numele apartamentului"), h("input", { name: "name", required: true, maxlength: 60, value: p?.name || "" })),
    h("div", { class: "adm-row" },
      h("label", { class: "bk-field" }, h("span", null, "Câte persoane"), h("input", { name: "capacity", type: "number", min: 1, max: 30, required: true, value: p?.capacity || 2 })),
      h("label", { class: "bk-field" }, h("span", null, "Tip (ex. garsonieră, 2 camere)"), h("input", { name: "roomType", maxlength: 60, value: p?.roomType || "" }))),
    h("label", { class: "bk-field" }, h("span", null, "O frază scurtă"), h("input", { name: "tagline", maxlength: 160, value: p?.tagline || "" })),
    (() => { const t = h("textarea", { name: "story", rows: 4, maxlength: 1200, placeholder: "De ce ai amenajat locul așa? Ce simte cineva când intră aici?" }); t.value = p?.story || ""; return h("label", { class: "bk-field" }, h("span", null, "Povestea apartamentului (apare într-un chenar auriu)"), t); })(),
    (() => { const t = h("textarea", { name: "description", rows: 6, maxlength: 4000 }); t.value = p?.description || ""; return h("label", { class: "bk-field" }, h("span", null, "Descriere"), t); })(),
    amenityEditor(p?.amenities),
    // nota de pe Booking: doar administratorul o completeaza
    p && isAdmin ? h("div", { class: "adm-row" },
      h("label", { class: "bk-field" }, h("span", null, "Nota pe Booking (ex. 9,4)"), h("input", { name: "bookingScore", inputmode: "decimal", value: p.bookingScore ?? "" })),
      h("label", { class: "bk-field" }, h("span", null, "Număr evaluări pe Booking"), h("input", { name: "bookingCount", type: "number", min: 0, value: p.bookingCount ?? "" })),
      h("label", { class: "bk-field" }, h("span", null, "Link Booking"), h("input", { name: "bookingUrl", type: "url", placeholder: "https://www.booking.com/hotel/ro/...", value: p.bookingUrl || "" }))) : null,
  ];
  const listingBody = (form) => {
    const f = new FormData(form);
    const body = { name: f.get("name"), capacity: Number(f.get("capacity")), roomType: f.get("roomType"), tagline: f.get("tagline"), description: f.get("description"), story: f.get("story"), amenities: String(f.get("amenities")).split("\n") };
    if (f.has("bookingScore")) Object.assign(body, { bookingScore: f.get("bookingScore"), bookingCount: f.get("bookingCount"), bookingUrl: f.get("bookingUrl") });
    return body;
  };
  // ---------- calendarul proprietarului: alegi zilele, apoi pui pret sau inchizi ----------
  // Zilele sunt nopti: ziua aleasa = noaptea de la acea data. Intervalul trimis e [prima zi, ultima zi + 1).
  const calMonth = {};
  function ownerCalendar(p, data, slug, reload) {
    const iso = (d) => d.toISOString().slice(0, 10);
    const plus = (s, n) => iso(new Date(Date.parse(s + "T00:00:00Z") + n * 86400000));
    const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());
    const MONTHS = ["Ianuarie", "Februarie", "Martie", "Aprilie", "Mai", "Iunie", "Iulie", "August", "Septembrie", "Octombrie", "Noiembrie", "Decembrie"];
    const rateOf = (d) => { for (let i = data.rates.length - 1; i >= 0; i--) { const r = data.rates[i]; if (r.date_from <= d && d < r.date_to) return r; } return null; };
    const weekend = (d) => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return w === 5 || w === 6; };
    const priceOf = (d) => rateOf(d)?.price ?? (p.weekendPrice && weekend(d) ? p.weekendPrice : p.basePrice);
    const bookingOf = (d) => data.bookings.find((b) => b.checkin <= d && d < b.checkout);
    const blockOf = (d) => data.blocks.find((b) => b.date_from <= d && d < b.date_to);
    let month = calMonth[slug] || todayStr.slice(0, 7) + "-01";
    const lastMonth = plus(todayStr.slice(0, 7) + "-01", 400).slice(0, 7) + "-01";
    let a = null, b = null;
    const say = h("p", { role: "status", class: "oc-say" });
    const grid = h("div", { class: "oc-grid" });
    const title = h("b", { class: "oc-title" });
    const panel = h("div", { class: "oc-panel", hidden: true });
    const prev = h("button", { type: "button", class: "oc-nav", "aria-label": "Luna trecută", on: { click: () => { month = plus(month, -1).slice(0, 7) + "-01"; draw(); } } }, "‹");
    const next = h("button", { type: "button", class: "oc-nav", "aria-label": "Luna următoare", on: { click: () => { month = plus(month, 32).slice(0, 7) + "-01"; draw(); } } }, "›");
    const range = () => (a && b ? (a <= b ? [a, b] : [b, a]) : a ? [a, a] : null);
    const pick = (d) => {
      say.textContent = "";
      const bk = bookingOf(d);
      if (bk) { say.textContent = `Rezervat: ${bk.guest_name || ""} (${bk.code}), ${date(bk.checkin)} – ${date(bk.checkout)}.`; return; }
      if (!a || b) { a = d; b = null; } else b = d;
      draw();
    };
    function draw() {
      calMonth[slug] = month;
      const [y, m] = month.split("-").map(Number);
      title.textContent = `${MONTHS[m - 1]} ${y}`;
      prev.disabled = month <= todayStr.slice(0, 7) + "-01";
      next.disabled = month >= lastMonth;
      const first = new Date(Date.UTC(y, m - 1, 1));
      const lead = (first.getUTCDay() + 6) % 7;
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const sel = range();
      const cells = ["L", "Ma", "Mi", "J", "V", "S", "D"].map((w) => h("span", { class: "oc-wd" }, w));
      for (let i = 0; i < lead; i++) cells.push(h("span", { class: "oc-empty" }));
      for (let n = 1; n <= days; n++) {
        const d = `${month.slice(0, 8)}${String(n).padStart(2, "0")}`;
        const past = d < todayStr, bk = bookingOf(d), bl = blockOf(d), rt = rateOf(d);
        const cls = ["oc-day", past && "is-past", bk && "is-booked", !bk && bl && (bl.source === "ical" ? "is-ext" : "is-closed"), rt && "is-rate", sel && d >= sel[0] && d <= sel[1] && "is-sel"].filter(Boolean).join(" ");
        cells.push(h("button", { type: "button", class: cls, disabled: past, on: { click: () => pick(d) }, "aria-label": `${n} ${MONTHS[m - 1]}` },
          h("b", null, String(n)),
          h("small", null, bk ? "rezervat" : bl ? (bl.source === "ical" ? "extern" : "închis") : (priceOf(d) ?? "—"))));
      }
      grid.replaceChildren(...cells);
      showPanel();
    }
    const priceIn = h("input", { type: "number", min: "1", inputmode: "numeric", placeholder: "lei / noapte", "aria-label": "Preț pe noapte" });
    const minIn = h("input", { type: "number", min: "1", inputmode: "numeric", placeholder: "nopți minim", "aria-label": "Nopți minim" });
    const labelIn = h("input", { maxlength: "60", placeholder: "Etichetă (ex. Revelion)", "aria-label": "Etichetă" });
    const act = async (fn) => { try { await fn(); a = b = null; await reload(); } catch (e) { say.textContent = e.message; } };
    function showPanel() {
      const sel = range();
      panel.hidden = !sel;
      if (!sel) return;
      const nights = Math.round((Date.parse(sel[1]) - Date.parse(sel[0])) / 86400000) + 1;
      const body = { dateFrom: sel[0], dateTo: plus(sel[1], 1) };
      panel.replaceChildren(
        h("p", { class: "oc-range" }, h("b", null, `${date(sel[0])}${nights > 1 ? ` – ${date(sel[1])}` : ""}`), ` · ${nights === 1 ? "1 noapte" : `${nights} nopți`}`, b ? "" : " · apasă și ultima zi, dacă vrei mai multe"),
        h("div", { class: "oc-row" }, priceIn, minIn, labelIn),
        h("div", { class: "adm-actions" },
          h("button", { type: "button", class: "btn btn-primary", on: { click: () => { if (!Number(priceIn.value)) { say.textContent = "Scrie prețul pe noapte."; priceIn.focus(); return; } act(() => api(`properties/${slug}/rates`, "POST", { ...body, price: Number(priceIn.value), minNights: minIn.value || null, label: labelIn.value })); } } }, "Setează prețul"),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => act(() => api(`properties/${slug}/rates-clear`, "POST", body)) } }, "Preț standard"),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => act(() => api(`properties/${slug}/blocks`, "POST", { ...body, note: labelIn.value })) } }, "Închide datele"),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => act(() => api(`properties/${slug}/unblock`, "POST", body)) } }, "Deschide datele"),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { a = b = null; say.textContent = ""; draw(); } } }, "Anulează")));
    }
    draw();
    return h("section", { class: "adm-card oc" }, h("h2", null, "Calendar și prețuri"),
      h("p", null, `Apasă o zi, apoi ultima zi a perioadei. Pui prețul sau închizi datele. ${p.basePrice ? `Preț de bază ${p.basePrice} lei` : "Prețul de bază nu e setat încă"}${p.weekendPrice ? `, weekend ${p.weekendPrice} lei` : ""}.`),
      h("div", { class: "oc-head" }, prev, title, next), grid,
      h("div", { class: "oc-legend" }, h("span", { class: "oc-k is-rate" }, "preț special"), h("span", { class: "oc-k is-closed" }, "închis"), h("span", { class: "oc-k is-ext" }, "ocupat în Booking/Airbnb"), h("span", { class: "oc-k is-booked" }, "rezervat")),
      say, panel);
  }

  // ---------- apartamente: intai lista, apoi apartamentul ales ----------
  async function renderApartments() {
    const me = await api("me");
    const STATUS = { draft: "Ciornă", pending: "Așteaptă aprobarea", published: "Publicat" };
    fill(h("div", { class: "adm-head" }, h("h1", null, "Apartamentele mele")),
      me.properties.length ? h("div", { class: "pn-apts" }, me.properties.map((x) => h("button", { type: "button", class: "pn-pick", on: { click: () => go(() => renderSettings(x.slug)) } },
        h("span", null, h("b", null, x.name),
          h("small", null, h("span", null, STATUS[x.status] || x.status), x.status === "published" ? [" · ", h("span", null, x.active ? "rezervări pornite" : "rezervări oprite")] : null)),
        h("i", { "aria-hidden": "true" }, "›")))) : h("p", null, "Nu ai încă niciun apartament."),
      h("button", { type: "button", class: "btn btn-primary", on: { click: () => go(renderNewListing) } }, "Adaugă apartament"));
  }

  function renderNewListing() {
    fill(h("div", { class: "adm-head" }, h("h1", null, "Apartament nou")),
      h("p", null, "Îl poți completa pe rând. Apare pe site abia după ce îl trimiți și e aprobat."),
      h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        const { slug } = await api("properties", "POST", listingBody(ev.currentTarget));
        current = () => renderSettings(slug, "edit", "photos");
        await renderSettings(slug, "edit", "photos");
      }) } }, listingFields(), h("button", { class: "btn btn-primary", type: "submit" }, "Continuă cu pozele")));
  }
  // micsoreaza poza in browser, ca sa incapa si sa se incarce repede pe telefon
  async function shrink(file) {
    // data: e permis de CSP (img-src 'self' data:), blob: nu
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.82));
  }
  // prezentarea (nume, descriere, facilitati) si publicarea, pentru apartamentele adaugate din panou
  function listingEditor(p, slug, reload) {
    const details = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      await api(`properties/${slug}/listing`, "PATCH", listingBody(ev.currentTarget));
      await reload();
    }) } }, h("h2", null, "Prezentare"), listingFields(p), h("button", { class: "btn btn-primary", type: "submit" }, "Salvează prezentarea"));
    const act = (path, label, cls) => h("button", { type: "button", class: `btn ${cls}`, on: { click: guarded(async () => { await api(`properties/${slug}/${path}`, "POST"); await reload(); }) } }, label);
    const publish = h("section", { class: "adm-card" }, h("h2", null, "Publicare"),
      h("p", null, "Ai nevoie de cel puțin 3 poze, descriere și preț pe noapte. Pentru rezervări, bifează și „Rezervările sunt active pe site”."),
      h("div", { class: "adm-actions" },
        p.status === "published" ? null : act("submit", isAdmin ? "Publică" : p.status === "pending" ? "Trimis, așteaptă aprobarea" : "Trimite spre aprobare", "btn-primary"),
        isAdmin && p.status === "pending" ? act("approve", "Aprobă", "btn-primary") : null,
        isAdmin && p.status === "published" ? act("unpublish", "Scoate de pe site", "btn-ghost") : null));
    return { details, publish };
  }

  // pozele apartamentului: adaugi, stergi, alegi prima (si la paginile fixe, ca Studio Dandelion)
  async function photoEditor(p, slug, reload) {
    const { photos } = await api(`properties/${slug}/photos`);
    const say = h("p", { role: "status" });
    const input = h("input", { type: "file", accept: "image/*", multiple: true, "aria-label": "Alege poze", on: { change: guarded(async (ev) => {
      const files = [...ev.target.files];
      let done = 0;
      const bad = [];
      let stop = null;
      for (const [i, file] of files.entries()) {
        say.textContent = `Se încarcă ${i + 1} din ${files.length}...`;
        // o poza care nu se poate citi e sarita; restul se incarca mai departe
        const blob = await shrink(file).catch(() => null);
        if (!blob) { bad.push(file.name); continue; }
        try {
          const r = await fetch(`/api/admin/properties/${slug}/photos`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "image/jpeg" }, body: blob });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) { stop = ERR[data.error] || "Poza nu a putut fi încărcată."; break; }
          done++;
        } catch { stop = "Poza nu a putut fi încărcată. Verifică internetul și încearcă din nou."; break; }
      }
      say.textContent = "";
      ev.target.value = "";
      if (done) await reload();
      const msg = [bad.length ? `Nu pot citi ${bad.length === 1 ? "poza" : "pozele"} ${bad.join(", ")}. Încearcă poze JPG sau PNG.` : "", stop || ""].filter(Boolean).join("\n");
      if (msg) throw new Error(msg);
    }) } });
    const grid = h("div", { class: "pn-photos" }, photos.map((ph, i) => h("figure", null, h("img", { src: ph.url, alt: "", loading: "lazy" }),
      h("figcaption", null,
        i === 0 ? h("span", null, "Prima") : h("button", { type: "button", on: { click: guarded(async () => { await api(`photos/${ph.id}/first`, "POST"); await reload(); }) } }, "Prima"),
        h("button", { type: "button", on: { click: guarded(async () => { if (confirm("Ștergi poza?")) { await api(`photos/${ph.id}`, "DELETE"); await reload(); } }) } }, "Șterge")))));
    return h("section", { class: "adm-card" }, h("h2", null, `Poze (${photos.length}/20)`),
      h("p", null, p.dynamic ? "Prima poză apare în listă." : "Pozele apar pe pagina apartamentului, în ordinea de aici. Prima e poza mare."), grid, input, say);
  }

  // ---------- apartamente ----------
  // pretul dupa numarul de persoane si copii, ca la Booking
  function guestsBox(p, input) {
    const sel = (name, opts, value) => h("select", { name }, opts.map(([v, t]) => h("option", { value: v, selected: String(v) === String(value) }, t)));
    const ages = []; for (let a = 2; a <= 15; a++) ages.push([a, a === 15 ? "toți copiii (până la 14 ani)" : `sub ${a} ani`]);
    return h("div", { class: "adm-sub-card" },
      h("h3", null, "Persoane și copii"),
      h("p", { class: "adm-note" }, "Prețul pe noapte e pentru numărul de persoane de mai jos. Pentru fiecare persoană în plus adaugi o sumă sau un procent din prețul nopții. Lasă gol dacă prețul e același oricâte persoane vin."),
      h("div", { class: "adm-row" },
        input("Prețul de bază e pentru (persoane)", "includedGuests", p.includedGuests, { type: "number", min: "1", placeholder: "toate" }),
        h("label", { class: "bk-field" }, h("span", null, "Fiecare persoană în plus"),
          h("span", { class: "fee-pair" }, h("input", { name: "extraGuestFee", type: "number", min: "0", value: p.extraGuestFee || "", placeholder: "0" }),
            sel("extraGuestMode", [["lei", "lei / noapte"], ["pct", "% din preț"]], p.extraGuestMode))),
        h("label", { class: "bk-field" }, h("span", null, "Copii gratuit"), sel("childFreeAge", ages, p.childFreeAge || 2)),
        input("Copiii mai mari plătesc (lei / noapte)", "childFee", p.childFee ?? "", { type: "number", min: "0", placeholder: "ca un adult" })),
      h("p", { class: "adm-note" }, "Copiii sub vârsta aleasă stau gratuit. Cei mai mari plătesc prețul de copil doar dacă depășesc persoanele incluse; gol = la fel ca un adult."));
  }
  // taxe pe care oaspetele le bifeaza daca vrea (ex. animal de companie)
  function feesBox(p) {
    const list = h("div", { class: "fee-list" });
    const addRow = (x = {}) => {
      if (list.children.length >= 6) return;
      const row = h("div", { class: "fee-row" },
        h("input", { "data-n": "", maxlength: "60", placeholder: "Ex.: Animal de companie", value: x.name || "", "aria-label": "Denumire" }),
        h("input", { "data-a": "", type: "number", min: "1", placeholder: "lei", value: x.amount || "", "aria-label": "Sumă (lei)" }),
        h("select", { "data-p": "", "aria-label": "Cum se plătește" }, h("option", { value: "stay", selected: x.per !== "night" }, "pe sejur"), h("option", { value: "night", selected: x.per === "night" }, "pe noapte"), h("option", { value: "person_night", selected: x.per === "person_night" }, "de persoană / noapte")),
        h("button", { type: "button", class: "btn btn-ghost", "aria-label": "Șterge taxa", on: { click: () => row.remove() } }, "×"));
      list.append(row);
    };
    (p.extraFees || []).forEach(addRow);
    return h("div", { class: "adm-sub-card" },
      h("h3", null, "Taxe suplimentare (la alegerea oaspetelui)"),
      h("p", { class: "adm-note" }, "Oaspetele le bifează la rezervare dacă are nevoie, de exemplu animal de companie, pat suplimentar sau parcare. Se adaugă la total. Cele „de persoană / noapte” (mic dejun, cină) se înmulțesc cu oaspeții și nopțile. Mic dejunul și cina se pot bifa împreună; un pachet cu „pensiune” în nume (ex. demipensiune) le exclude pe celelalte mese."),
      list,
      h("button", { type: "button", class: "btn btn-ghost", on: { click: () => addRow() } }, "+ Adaugă o taxă"));
  }

  const MENU_ICON = {
    photo: '<rect x="3" y="4.5" width="18" height="15" rx="1.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m3.5 18 5.5-5.5 4 4 3-3 4.5 4.5"/>',
    pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    amen: '<path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10"/><path d="M17 21V3c-2.5 1-4 4-4 8h4"/>',
    people: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9.5" r="2.3"/><path d="M2.5 19.5c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5M14 15.2c.9-.6 1.900-.9 3-.9 2.3 0 4 1.400 4.500 4.200"/>',
    rules: '<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.1"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13h1M11.5 13h1M15.5 13h1M7.5 16.5h1M11.5 16.5h1"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.500 2.600 3.500 5.300 3.500 8.500S14.5 17.900 12 20.500C9.500 17.900 8.500 15.200 8.500 12S9.500 6.100 12 3.500z"/>',
  };
  // apartament: intai alegi ce faci (editare sau calendar), apoi ecranul respectiv
  async function renderSettings(slug, view, sub) {
    const me = await api("me");
    if (!me.properties.length) { await renderApartments(); return; }
    slug = slug || me.properties[0].slug;
    const data = await api(`properties/${slug}`);
    const p = data.property;
    const STATUS_LABEL = { draft: "Ciornă, nu apare pe site", pending: "Așteaptă aprobarea", published: "Publicat" };
    const statusLine = p.dynamic ? h("p", null, h("span", { class: `mg-status ${p.status === "published" ? "is-confirmed" : "is-pending"}` }, STATUS_LABEL[p.status])) : null;
    const input = (label, name, value, attrs) => h("label", { class: "bk-field" }, h("span", null, label), h("input", { name, value: value ?? "", ...attrs }));
    const check = (label, name, on) => h("label", { class: "bk-check" }, h("input", { type: "checkbox", name, checked: !!on }), h("span", null, label));
    const reload = () => renderSettings(slug, view, sub);

    const settings = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      await api(`properties/${slug}`, "PATCH", {
        active: f.get("active") === "on", instantBook: f.get("instantBook") === "on", loyalty: f.get("loyalty") === "on", icalPaused: f.get("icalPaused") === "on",
        basePrice: f.get("basePrice") === "" ? null : Number(f.get("basePrice")), cleaningFee: Number(f.get("cleaningFee") || 0),
        weekendPrice: f.get("weekendPrice") === "" ? null : Number(f.get("weekendPrice")),
        includedGuests: f.get("includedGuests") === "" ? null : Number(f.get("includedGuests")), extraGuestFee: Number(f.get("extraGuestFee") || 0),
        extraGuestMode: f.get("extraGuestMode"), childFee: f.get("childFee") === "" ? null : Number(f.get("childFee")), childFreeAge: Number(f.get("childFreeAge")),
        extraFees: [...ev.currentTarget.querySelectorAll(".fee-row")].map((r) => ({ name: r.querySelector("[data-n]").value.trim(), amount: Number(r.querySelector("[data-a]").value), per: r.querySelector("[data-p]").value }))
          .filter((x) => x.name || x.amount),
        capacity: Number(f.get("capacity")), minNights: Number(f.get("minNights")), freeCancelDays: Number(f.get("freeCancelDays")),
        checkinTime: f.get("checkinTime"), checkoutTime: f.get("checkoutTime"),
        ownerEmail: f.get("ownerEmail"), ownerPhone: f.get("ownerPhone"), icalImportUrl: f.get("icalImportUrl"),
      });
      reload();
    }) } },
      h("h2", null, "Prețuri și reguli de rezervare"),
      check("Rezervările sunt active pe site", "active", p.active),
      check("Confirmare pe loc, fără aprobarea proprietarului", "instantBook", p.instantBook),
      check("Particip la Green Future Club: oaspeții Silver primesc 5%, iar cei Gold 10% din prețul nopților, din încasarea proprietarului", "loyalty", p.loyalty),
      h("div", { class: "adm-row" },
        input("Preț pe noapte (lei)", "basePrice", p.basePrice, { type: "number", min: "1" }),
        input("Preț weekend: vineri și sâmbătă noaptea (lei)", "weekendPrice", p.weekendPrice, { type: "number", min: "1", placeholder: "la fel" }),
        input("Curățenie (lei)", "cleaningFee", p.cleaningFee, { type: "number", min: "0" }),
        input("Oaspeți maxim", "capacity", p.capacity, { type: "number", min: "1", required: true }),
        input("Nopți minim", "minNights", p.minNights, { type: "number", min: "1", required: true }),
        input("Anulare gratuită (zile înainte)", "freeCancelDays", p.freeCancelDays, { type: "number", min: "0", required: true }),
        input("Ora de sosire", "checkinTime", p.checkinTime, { type: "time", required: true }),
        input("Ora de plecare", "checkoutTime", p.checkoutTime, { type: "time", required: true })),
      h("p", { class: "adm-note" }, "Prețul de weekend se aplică singur pe toate weekendurile din următorul an. Unde ai pus un preț pe perioadă (sărbători, sezon), contează prețul perioadei."),
      guestsBox(p, input),
      feesBox(p),
      h("div", { class: "adm-row" },
        input("Emailuri care primesc rezervările (mai multe, separate prin virgulă)", "ownerEmail", p.ownerEmail, { type: "email", multiple: true }),
        input("Telefon proprietar (îl vede oaspetele confirmat)", "ownerPhone", p.ownerPhone, { type: "tel" })),
      input("Calendar Booking.com / Airbnb (link iCal)", "icalImportUrl", p.icalImportUrl, { type: "url", placeholder: "https://..." }),
      check("Pune pe pauză preluarea din Booking / Airbnb. Atenție: rezervările noi de acolo nu mai închid perioada aici.", "icalPaused", p.icalPaused),
      h("button", { class: "btn btn-primary", type: "submit" }, "Salvează"));

    const cal = h("section", { class: "adm-card" },
      h("h2", null, "Calendare externe"),
      h("p", null, "Pune acest link în Booking.com sau Airbnb, ca rezervările de aici să închidă perioada și acolo:"),
      h("input", { class: "adm-copy", readonly: true, value: p.icalExportUrl, "aria-label": "Link calendar exportat", on: { focus: (e) => e.target.select() } }),
      p.icalPaused ? h("p", { class: "bk-err" }, "Preluarea din Booking / Airbnb e pe pauză. Perioadele deja preluate rămân închise.") : null,
      p.icalImportUrl && !p.icalPaused ? h("p", null, p.icalError ? `Ultima sincronizare a eșuat: ${p.icalError}` : p.icalSyncedAt ? `Sincronizat: ${new Date(p.icalSyncedAt).toLocaleString((window.gfAdminLang === "en" ? "en-GB" : "ro-RO"))}. Se actualizează la 30 de minute.` : "Nu s-a sincronizat încă.") : null,
      p.icalImportUrl && !p.icalPaused ? h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { await api(`properties/${slug}/sync`, "POST"); reload(); }) } }, "Sincronizează acum") : null);

    const rangeForm = (path, extra, label) => h("form", { class: "adm-inline", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = Object.fromEntries(new FormData(ev.currentTarget).entries());
      await api(`properties/${slug}/${path}`, "POST", f);
      reload();
    }) } },
      input("De la", "dateFrom", "", { type: "date", required: true }), input("Până la (exclusiv)", "dateTo", "", { type: "date", required: true }), extra,
      h("button", { class: "btn btn-primary", type: "submit" }, label));
    const del = (kind, id) => h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { await api(`${kind}/${id}`, "DELETE"); reload(); }) } }, "Șterge");

    const rates = h("section", { class: "adm-card" }, h("h2", null, "Prețuri pe perioade"),
      h("p", null, "Perioadele puse din calendar. În afara lor se aplică prețul de bază sau cel de weekend."),
      data.rates.map((r) => h("div", { class: "adm-item" }, h("span", null, `${date(r.date_from)} – ${date(r.date_to)}: ${r.price} lei${r.min_nights ? `, minim ${r.min_nights} nopți` : ""}${r.label ? ` (${r.label})` : ""}`), del("rates", r.id))),
      data.rates.length ? null : h("p", { class: "adm-sub" }, "Nicio perioadă cu preț special."));

    const blocks = h("section", { class: "adm-card" }, h("h2", null, "Perioade închise"),
      data.blocks.map((b) => h("div", { class: "adm-item" }, h("span", null, `${date(b.date_from)} – ${date(b.date_to)}${b.source === "ical" ? " · din calendarul extern" : ""}${b.note ? ` (${b.note})` : ""}`), b.source === "manual" ? del("blocks", b.id) : null)),
      data.blocks.length ? null : h("p", { class: "adm-sub" }, "Nicio perioadă închisă."));
    const calendar = ownerCalendar(p, data, slug, reload);

    // apartamentele cu pagina fixa (ex. Studio Dandelion) isi schimba aici doar facilitatile
    let amenCard = null;
    if (!p.dynamic) {
      const amenSay = h("p", { role: "status" });
      amenCard = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        const list = String(new FormData(ev.currentTarget).get("amenities") || "").split("\n").filter(Boolean);
        await api(`properties/${slug}/amenities`, "PUT", { amenities: list });
        amenSay.textContent = "Facilitățile au fost salvate. Apar pe pagina apartamentului.";
      }) } }, h("h2", null, "Facilități"), amenityEditor(p.amenities), h("button", { class: "btn btn-primary", type: "submit" }, "Salvează facilitățile"), amenSay);
    }
    // check-in online: regulamentul apartamentului + linkul pentru oaspetii de pe Booking / Airbnb
    const rulesSay = h("p", { role: "status" });
    const rulesText = h("textarea", { name: "text", rows: 16, maxlength: 8000, placeholder: "Lăsat gol, oaspeții bifează regulamentul standard." });
    // fara regulament propriu, in casuta apare cel standard, gata de modificat
    rulesText.value = p.houseRules || p.houseRulesDefault || "";
    const checkin = h("section", { class: "adm-card" }, h("h2", null, "Check-in online"),
      h("p", null, "Oaspetele trimite poza buletinului și bifează regulamentul. Rezervările de pe site primesc linkul automat. Pentru oaspeții de pe Booking sau Airbnb, trimite-le acest link pe WhatsApp:"),
      p.checkinUrl ? h("input", { class: "adm-copy", readonly: true, value: p.checkinUrl, "aria-label": "Link check-in", on: { focus: (e) => e.target.select() } }) : null,
      p.checkinUrl ? h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async (e) => { await navigator.clipboard.writeText(p.checkinUrl); e.target.textContent = "Copiat"; }) } }, "Copiază linkul") : null,
      h("form", { class: "adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        await api(`properties/${slug}/rules`, "PUT", { text: rulesText.value });
        rulesSay.textContent = "Regulamentul apartamentului a fost salvat.";
      }) } },
        h("label", { class: "bk-field" }, h("span", null, "Regulamentul apartamentului (oaspetele îl bifează la check-in; îl poți modifica)"), rulesText),
        h("p", { class: "adm-sub" }, p.houseRules ? "Ai un regulament propriu. Dacă golești căsuța și salvezi, revine regulamentul standard." : "Acesta e regulamentul standard. Oaspeții din străinătate îl văd în engleză. Dacă îl modifici, oaspeții vor vedea textul tău."),
        h("button", { class: "btn btn-primary", type: "submit" }, "Salvează regulamentul"), rulesSay));

    // informatii pentru oaspeti: pleaca pe email dupa check-in si apar pe ecran dupa trimitere
    const INFO_MODEL = `Bine ați venit în ${p.name}!

Wi-Fi
Rețea: 
Parolă: 

Intrare și chei
Cum intrați în clădire și în apartament (cod, cutie cu cheie, cartelă): 

Parcare
Locul de parcare: 

Sosire și plecare
Check-in de la ${p.checkinTime || "15:00"}, check-out până la ${p.checkoutTime || "11:00"}. La plecare, cheile se lasă: 

În apartament
Încălzire / aer condiționat: 
Televizor: 
Bucătărie și aparate: 
Gunoiul: 

Piscina, spa și sala sunt la parterul complexului (se plătesc separat).

Contact gazdă: `;
    const infoSay = h("p", { role: "status" });
    const infoText = h("textarea", { name: "text", rows: 16, maxlength: 6000, placeholder: "Ex.: Wi-Fi, parola, cum intră oaspeții, unde parchează, cum merg aparatele, unde lasă cheile la plecare." });
    infoText.value = p.guestInfo || "";
    const infoCard = h("section", { class: "adm-card" }, h("h2", null, "Informații pentru oaspeți"),
      h("p", null, "Ce scrii aici primește oaspetele pe email imediat după check-in-ul online și vede și pe ecran: Wi-Fi și parola, cum intră, unde parchează, cum funcționează aparatele, unde lasă cheile. Le vede doar oaspetele care a trimis check-in-ul, nu apar pe site."),
      h("form", { class: "adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        await api(`properties/${slug}/guest-info`, "PUT", { text: infoText.value });
        infoSay.textContent = infoText.value.trim() ? "Informațiile au fost salvate. Le primesc oaspeții după check-in." : "Informațiile au fost șterse. Oaspeții nu mai primesc emailul după check-in.";
      }) } },
        h("label", { class: "bk-field" }, h("span", null, "Informații pentru sejur"), infoText),
        !p.guestInfo ? h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { if (!infoText.value.trim() || confirm("Înlocuiești textul cu modelul?")) { infoText.value = INFO_MODEL; infoText.focus(); } } } }, "Folosește modelul") : null,
        h("button", { class: "btn btn-primary", type: "submit" }, "Salvează informațiile"), infoSay));

    if (view !== "calendar") {
      // ca la Booking: o lista de sectiuni, fiecare se deschide pe pagina ei
      const listing = p.dynamic ? listingEditor(p, slug, reload) : null;
      const en = window.gfAdminLang === "en";
      const pub = p.dynamic ? `${en ? "/en/apartment/" : "/apartament/"}?p=${encodeURIComponent(p.slug)}` : `${en ? "/en/apartments/" : "/apartamente/"}${p.slug}/`;
      // descrierea paginii fixe (Studio Dandelion): textul inlocuieste pe cel din pagina, in romana si (tradus automat) in engleza
      const descCard = () => {
        const say = h("p", { role: "status" });
        const tag = h("input", { name: "tagline", maxlength: 160, value: p.tagline || "" });
        const desc = h("textarea", { name: "description", rows: 12, maxlength: 4000 });
        desc.value = p.description || "";
        return h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
          ev.preventDefault();
          await api(`properties/${slug}/text`, "PUT", { tagline: tag.value, description: desc.value });
          say.textContent = "Descrierea a fost salvată. Apare pe pagina apartamentului; în engleză se traduce singură în câteva minute.";
        }) } },
          h("label", { class: "bk-field" }, h("span", null, "O frază scurtă (sub numele apartamentului)"), tag),
          h("label", { class: "bk-field" }, h("span", null, "Descrierea (un rând gol între paragrafe)"), desc),
          h("button", { class: "btn btn-primary", type: "submit" }, "Salvează descrierea"), say);
      };
      const SECTIONS = [
        { key: "calendar", icon: "cal", label: "Calendar și rezervări", hint: "Zile libere, prețuri pe perioade, rezervări" },
        { key: "photos", icon: "photo", label: "Poze", hint: "Adaugă, șterge, alege prima poză", card: () => photoEditor(p, slug, reload) },
        p.dynamic
          ? { key: "listing", icon: "pen", label: "Nume, descriere și facilități", hint: "Ce citește oaspetele despre apartament", card: () => listing.details }
          : { key: "desc", icon: "pen", label: "Descriere", hint: "Ce citește oaspetele despre apartament", card: descCard },
        p.dynamic ? null : { key: "amenities", icon: "amen", label: "Facilități", hint: "Ce are apartamentul", card: () => amenCard },
        { key: "prices", icon: "people", label: "Prețuri, persoane și copii", hint: "Preț pe noapte, câte persoane, mese și taxe", card: () => settings },
        { key: "rules", icon: "rules", label: "Regulamentul casei", hint: "Check-in online și regulament", card: () => checkin },
        { key: "info", icon: "info", label: "Informații pentru oaspeți", hint: "Wi-Fi, chei, parcare, după check-in", card: () => infoCard },
        p.dynamic ? { key: "publish", icon: "globe", label: "Publicare", hint: STATUS_LABEL[p.status], card: () => listing.publish } : null,
      ].filter(Boolean);
      const cur = SECTIONS.find((x) => x.key === sub);
      if (cur) {
        fill(h("div", { class: "adm-head" }, h("h1", null, cur.label), h("p", null, p.name)), await cur.card());
        return;
      }
      const { photos } = await api(`properties/${slug}/photos`).catch(() => ({ photos: [] }));
      fill(h("div", { class: "pn-prop-head" },
          photos[0] ? h("img", { class: "pn-prop-cover", src: photos[0].url, alt: "" }) : null,
          h("h1", null, p.name), statusLine,
          h("a", { class: "pn-prop-link", href: pub, target: "_blank", rel: "noopener" }, "Vezi pagina pe site")),
        h("h2", { class: "pn-menu-title" }, "Setările apartamentului"),
        h("div", { class: "pn-menu" }, SECTIONS.map((x) => {
          const b = h("button", { type: "button", class: "pn-menu-row", on: { click: () => go(() => (x.key === "calendar" ? renderSettings(slug, "calendar") : renderSettings(slug, "edit", x.key))) } });
          b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${MENU_ICON[x.icon]}</svg>`;
          b.append(h("span", null, h("b", null, x.label), h("small", null, x.hint)), h("i", { "aria-hidden": "true" }, "›"));
          return b;
        })));
      return;
    }
    // rezervarile acestui apartament, de azi incolo; confirmarea si plata raman in tabul Rezervari
    const { bookings } = await api("bookings");
    const BK = { pending: "de confirmat", confirmed: "confirmată" };
    const mine = bookings.filter((b) => b.property_slug === slug && b.checkout >= todayIso() && BK[b.status]).sort((a, b) => a.checkin.localeCompare(b.checkin));
    const bookCard = h("section", { class: "adm-card" }, h("h2", null, "Rezervările apartamentului"),
      mine.length ? mine.map((b) => h("div", { class: "adm-item" },
        h("span", null, `${date(b.checkin)} – ${date(b.checkout)} · ${b.guest_name} · ${b.total} lei · `, h("span", { class: `mg-status is-${b.status}` }, BK[b.status])))) : h("p", { class: "adm-sub" }, "Nicio rezervare viitoare."),
      h("button", { type: "button", class: "btn btn-ghost", on: { click: () => openTab("bookings") } }, "Toate rezervările ›"));
    fill(h("div", { class: "adm-head" }, h("h1", null, p.name), h("p", null, "Calendar și rezervări")),
      calendar, bookCard, rates, blocks, cal);
  }

  // ---------- check-in-uri: buletin + regulament ----------
  async function renderCheckins() {
    const d = await api("checkins");
    const viewer = async (c, box) => {
      const r = await fetch(`/api/admin/checkins/${c.id}/photo`, { headers: { authorization: `Bearer ${token}` } });
      if (r.status === 401) { logout(); return; }
      if (!r.ok) throw new Error("Poza nu a putut fi încărcată.");
      // data: e permis de CSP, blob: nu
      const url = await new Promise(async (res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(await r.blob()); });
      box.replaceChildren(h("img", { class: "ci-photo", src: url, alt: `Act de identitate ${c.guest_name}` }),
        h("a", { class: "btn btn-ghost", href: url, download: `buletin-${c.guest_name.replace(/[^\w-]+/g, "-")}.jpg` }, "Descarcă poza"));
    };
    const rows = d.checkins.map((c) => {
      const box = h("div");
      return h("div", { class: "adm-card adm-bk" },
        h("div", { class: "adm-bk-top" }, h("b", null, c.guest_name), h("span", null, c.property_name)),
        h("p", null, `${date(c.checkin)} – ${date(c.checkout)}${c.booking_code ? ` · rezervare ${c.booking_code}` : " · Booking / Airbnb / altă sursă"}${c.guest_phone ? ` · ${c.guest_phone}` : ""}`),
        h("p", null, [c.condo_rules_ok ? "✓ regulament condominiu" : null, c.house_rules_ok ? "✓ regulament apartament" : null].filter(Boolean).join(" · ") || "Nu exista niciun regulament de bifat la momentul trimiterii."),
        h("small", null, `Trimis ${new Date(c.created_at).toLocaleString((window.gfAdminLang === "en" ? "en-GB" : "ro-RO"))}. Poza se șterge automat pe ${date(c.delete_after)}.`),
        historyLine(c.history),
        // oaspetii veniti pe Booking/Airbnb se noteaza aici; cei de pe site, la Rezervari
        !c.booking_code && c.checkin <= todayIso() ? rateForm("checkinId", c, renderCheckins) : null,
        h("div", { class: "adm-actions" },
          h("button", { type: "button", class: "btn btn-primary", on: { click: guarded(() => viewer(c, box)) } }, c.seen_at ? "Vezi buletinul" : "Vezi buletinul (nou)"),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { if (confirm(`Ștergi check-in-ul lui ${c.guest_name}, cu tot cu poza buletinului?`)) { await api(`checkins/${c.id}`, "DELETE"); renderCheckins(); } }) } }, "Șterge")),
        box);
    });
    let condo = null;
    if (isAdmin) {
      const say = h("p", { role: "status" });
      const t = h("textarea", { name: "text", rows: 10, maxlength: 8000, placeholder: "Scrie aici regulamentul simplificat al condominiului. Cât e gol, oaspeții nu au ce bifa." });
      t.value = d.condoRules || "";
      condo = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        await api("checkins/condo-rules", "PUT", { text: t.value });
        say.textContent = "Regulamentul condominiului a fost salvat. Apare la toate check-in-urile noi.";
      }) } }, h("h2", null, "Regulamentul condominiului"),
        h("p", null, "Îl văd toți oaspeții la check-in și trebuie să-l bifeze. Regulamentul fiecărui apartament îl scrie proprietarul, la Apartamente."),
        h("label", { class: "bk-field" }, h("span", null, "Text"), t), h("button", { class: "btn btn-primary", type: "submit" }, "Salvează"), say);
    }
    fill(h("div", { class: "adm-head" }, h("h1", null, "Check-in")),
      h("p", null, "Buletinele trimise de oaspeți. Le vezi doar tu, pentru apartamentele tale, și se șterg automat la 30 de zile după plecare."),
      ...(rows.length ? rows : [h("p", { class: "adm-card" }, "Niciun check-in încă.")]),
      condo);
  }

  // ---------- abonamente piscina si sala ----------
  async function renderPasses() {
    const d = await api("passes");
    const GROUP = { spa: "Piscină și spa", sala: "Sală de fitness" };
    const SECOND = { spa: "copii", sala: "elevi" };
    const say = h("p", { role: "status" });
    const inp = (obj, key, label, attrs = {}) => {
      const i = h("input", { value: obj[key] ?? "", ...attrs, "aria-label": label, on: { input: (e) => { obj[key] = attrs.type === "number" ? Number(e.target.value) : e.target.value; } } });
      return h("label", { class: "bk-field" }, h("span", null, label), i);
    };
    const draw = () => {
      const groups = d.groups.map((g) => {
        const plans = h("div", { class: "pass-edit-list" }, g.plans.map((p, idx) => h("div", { class: "adm-card pass-edit" },
          h("div", { class: "adm-row" }, inp(p, "name_ro", "Nume"), inp(p, "name_en", "Nume în engleză")),
          h("div", { class: "adm-row" }, inp(p, "period_ro", "Perioadă (ex. luni – joi)"), inp(p, "period_en", "Perioadă în engleză")),
          h("div", { class: "adm-row" }, inp(p, "adult", "Preț adulți (lei)", { type: "number", min: 0 }), inp(p, "other", `Preț ${SECOND[g.id]} (lei, 0 = nu se afișează)`, { type: "number", min: 0 })),
          h("div", { class: "adm-actions" },
            h("label", { class: "bk-check" }, h("input", { type: "checkbox", checked: !!p.featured, on: { change: (e) => { p.featured = e.target.checked; } } }), h("span", null, "Evidențiat")),
            h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { if (confirm("Ștergi abonamentul?")) { g.plans.splice(idx, 1); draw(); } } } }, "Șterge")))));
        return h("section", { class: "adm-card adm-form" }, h("h2", null, GROUP[g.id] || g.id),
          inp(g, "status_ro", "Anunț (ex. Spa-ul este închis temporar). Gol = fără anunț"), inp(g, "status_en", "Anunț în engleză"),
          inp(g, "desc_ro", "Descriere"), inp(g, "desc_en", "Descriere în engleză"),
          plans,
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { g.plans.push({ id: `${g.id}-${Date.now()}`, adult: 0, other: 0, name_ro: "Abonament nou", name_en: "", period_ro: "", period_en: "" }); draw(); } } }, "Adaugă abonament"));
      });
      const extras = h("section", { class: "adm-card adm-form" }, h("h2", null, "Masaj și închirieri"),
        d.extras.map((e, idx) => h("div", { class: "adm-row pass-extra" }, inp(e, "ro", "Nume"), inp(e, "en", "Nume în engleză"), inp(e, "price", "Preț (lei)", { type: "number", min: 0 }),
          h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { d.extras.splice(idx, 1); draw(); } } }, "Șterge"))),
        h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { d.extras.push({ ro: "", en: "", price: 0 }); draw(); } } }, "Adaugă"));
      const save = h("button", { type: "button", class: "btn btn-primary btn-lg", on: { click: guarded(async () => {
        const saved = await api("passes", "PUT", d);
        Object.assign(d, saved);
        say.textContent = "Salvat. Prețurile apar acum pe site și în aplicație, la Abonamente.";
      }) } }, "Salvează prețurile");
      fill(h("div", { class: "adm-head" }, h("h1", null, "Abonamente"), h("p", null, "Prețurile de la piscină, spa și sală. După salvare apar imediat pe pagina Abonamente.")),
        ...groups, extras, h("div", { class: "adm-actions pass-save" }, save, say));
    };
    draw();
  }

  // ---------- programari la piscina si spa ----------
  async function renderSpa() {
    const d = await api("spa");
    const s = d.settings;
    const say = h("p", { role: "status" });
    const num = (label, key, min, max) => h("label", { class: "bk-field" }, h("span", null, label), h("input", { name: key, type: "number", min, max, value: s[key], required: true }));
    const time = (label, key) => h("label", { class: "bk-field" }, h("span", null, label), h("input", { name: key, type: "time", value: s[key], required: true }));
    const txt = (label, key) => h("label", { class: "bk-field" }, h("span", null, label), h("input", { name: key, value: s[key] || "", maxlength: 300 }));
    const len = h("label", { class: "bk-field" }, h("span", null, "Durata unui interval"),
      h("select", { name: "length" }, [30, 45, 60, 90, 120, 150, 180, 240].map((m) => h("option", { value: m, selected: m === s.length }, m < 60 ? `${m} minute` : `${m / 60} ${m === 60 ? "oră" : "ore"}`.replace(".5", ",5")))));
    const form = h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      const body = Object.fromEntries(f);
      body.enabled = ev.currentTarget.enabled.checked;
      for (const k of ["length", "capacity", "maxPeople", "days"]) body[k] = Number(body[k]);
      await api("spa/settings", "PUT", body);
      say.textContent = "Salvat. Intervalele noi apar imediat pe site, la Piscină & Spa.";
      renderSpa();
    }) } },
      h("h2", null, "Program și locuri"),
      h("label", { class: "bk-check" }, h("input", { type: "checkbox", name: "enabled", checked: !!s.enabled }), h("span", null, "Programările online sunt pornite")),
      h("div", { class: "adm-row" }, time("Deschide la", "open"), time("Închide la", "close")),
      h("div", { class: "adm-row" },
        h("label", { class: "bk-field" }, h("span", null, "Lunea deschide la (gol = ca în restul zilelor)"), h("input", { name: "openMon", type: "time", value: s.openMon || "" })),
        h("label", { class: "bk-field" }, h("span", null, "Zile închise (ZZ.LL, separate prin virgulă)"), h("input", { name: "closed", value: (s.closed || []).map((c) => { const p = c.split("-"); return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : `${p[1]}.${p[0]}`; }).join(", "), placeholder: "25.12, 01.01" }))),
      h("p", { class: "pn-note" }, "Zilele închise se aplică în fiecare an, la piscină și spa și la sală. Pentru un singur an scrie și anul, ex. 15.08.2027."),
      h("div", { class: "adm-row" }, len, num("Locuri într-un interval", "capacity", 1, 200)),
      h("div", { class: "adm-row" }, num("Cel mult persoane la o programare", "maxPeople", 1, 50), num("Cu câte zile înainte se poate programa", "days", 1, 365)),
      txt("Mesaj pe site (opțional), ex. Prosoapele se primesc la recepție", "note_ro"), txt("Mesaj în engleză", "note_en"),
      h("p", { class: "pn-note" }, `Intervalele de acum${s.openMon ? " (marți–duminică)" : ""}: ${d.slots.map((x) => `${x.time}–${x.end}`).join(", ") || "niciunul (programul e prea scurt pentru durata aleasă)"}.`),
      h("button", { class: "btn btn-primary", type: "submit" }, "Salvează programul"), say);

    const active = d.bookings.filter((b) => b.status === "confirmed" || b.status === "pending");
    const pending = d.bookings.filter((b) => b.status === "pending").length;
    const byDay = new Map();
    for (const b of d.bookings) { if (!byDay.has(b.day)) byDay.set(b.day, []); byDay.get(b.day).push(b); }
    const act = (b, path, label, cls, ask) => h("button", { type: "button", class: `btn ${cls}`, on: { click: guarded(async () => {
      if (ask && !confirm(ask)) return;
      await api(`spa/${b.id}/${path}`, "POST");
      renderSpa();
    }) } }, label);
    const where = (b) => (b.area === "gym" ? `Fitness · toată ziua` : `Spa · ${b.slot}`);
    // mutarea pe alta zi / alt interval: clientul primeste un singur email, „programarea a fost mutata”
    const move = (b) => {
      const box = h("div", { class: "spa-move", hidden: true });
      const btn = h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { box.hidden = !box.hidden; } } }, "Mută");
      const day = h("input", { type: "date", value: b.day, required: true });
      const slot = h("select", { hidden: b.area === "gym" });
      const say = h("p", { role: "status", class: "pn-note" });
      const loadSlots = async () => {
        if (b.area === "gym") return;
        slot.replaceChildren(h("option", null, "Se încarcă…"));
        const r = await fetch(`/api/spa?day=${day.value}`).then((x) => x.json()).catch(() => null);
        const list = (r && r.slots) || [];
        slot.replaceChildren(...(list.length ? list.map((x) => h("option", { value: x.time, selected: x.time === b.slot, disabled: x.free < b.people && !(day.value === b.day && x.time === b.slot) }, `${x.time}–${x.end} (${x.free} locuri libere)`))
          : [h("option", { value: "" }, r && r.closedDay ? "Închis în această zi" : "Niciun interval liber")]));
      };
      day.addEventListener("change", loadSlots);
      const ok = h("button", { type: "button", class: "btn btn-primary", on: { click: guarded(async () => {
        if (!day.value || (b.area !== "gym" && !slot.value)) { say.textContent = "Alege ziua și intervalul."; return; }
        await api(`spa/${b.id}/move`, "POST", { day: day.value, time: slot.value });
        renderSpa();
      }) } }, "Mută și anunță clientul");
      btn.addEventListener("click", () => { if (!box.hidden) loadSlots(); });
      box.append(h("div", { class: "adm-row" }, day, slot), ok, say);
      return [btn, box];
    };
    const payText = (b) => (b.pay_method === "cash" ? "plata: cash la recepție" : b.status === "confirmed" ? "plata: încă nealeasă" : "");
    const list = [...byDay].map(([day, rows]) => h("section", { class: "adm-card" },
      h("h2", null, `${date(day)} · ${rows.filter((r) => r.status !== "cancelled").reduce((n, r) => n + r.people, 0)} persoane`),
      h("div", { class: "adm-list" }, rows.map((b) => h("div", { class: "spa-adm-row" },
        h("div", null,
          h("b", null, `${where(b)} · ${b.name} · ${b.people} ${b.people === 1 ? "persoană" : "persoane"}`),
          h("p", null, h("a", { href: `tel:${b.phone.replace(/[^+\d]/g, "")}` }, b.phone), ` · ${b.email} · ${b.code}`),
          payText(b) ? h("p", null, payText(b)) : null,
          b.note ? h("p", { class: "adm-note" }, b.note) : null),
        b.status === "pending"
          ? h("div", { class: "adm-actions" }, h("span", { class: "mg-status is-pending" }, "De confirmat"),
            act(b, "confirm", "Acceptă", "btn-primary"), ...move(b),
            act(b, "cancel", "Refuză", "btn-ghost", `Refuzi programarea lui ${b.name} din ${date(b.day)}? Clientul primește email.`))
          : b.status === "confirmed"
            ? h("div", { class: "adm-actions" }, ...move(b),
              act(b, "cancel", "Anulează", "btn-ghost", `Anulezi programarea lui ${b.name} din ${date(b.day)}? Clientul primește email.`))
            : h("span", { class: "mg-status is-cancelled" }, "Anulată"))))));
    fill(h("div", { class: "adm-head" }, h("h1", null, "Programări spa și fitness"),
        h("p", null, pending ? `${pending} de confirmat. ${active.length} programări de azi înainte.` : active.length ? `${active.length} programări de azi înainte.` : "Nicio programare de azi înainte.")),
      ...list, form);
  }

  // ---------- profilul meu ----------
  async function renderProfile() {
    const d = await api("profile");
    const say = h("p", { role: "status" });
    const pic = h("div", { class: "prof-pic" });
    const drawPic = (src) => pic.replaceChildren(src ? h("img", { src, alt: "Poza de profil" }) : h("span", null, (d.name || d.email || "?").slice(0, 1).toUpperCase()));
    drawPic(d.photo);
    const del = h("button", { type: "button", class: "btn btn-ghost", hidden: !d.photo, on: { click: guarded(async () => {
      await api("profile/photo", "DELETE"); drawPic(null); del.hidden = true; say.textContent = "Poza a fost ștearsă.";
    }) } }, "Șterge poza");
    const file = h("input", { type: "file", accept: "image/*", "aria-label": "Alege o poză", on: { change: guarded(async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      say.textContent = "Se încarcă poza...";
      const blob = await shrinkTo(f, 480);
      const r = await fetch("/api/admin/profile/photo", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "image/jpeg" }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(ERR[j.error] || "Poza nu a putut fi încărcată.");
      drawPic(j.photo); del.hidden = false; say.textContent = "Poza a fost salvată.";
      ev.target.value = "";
    }) } });
    // codul QR de proprietar: doar in aplicatie, cu notificarile pornite
    const mq = d.memberQr;
    let qrCard = null;
    if (mq && mq.url && window.qrcode) {
      const q = window.qrcode(0, "M"); q.addData(mq.url); q.make();
      const box = h("div", { class: "acc-qr-img", role: "img", "aria-label": `Codul de proprietar ${mq.number}` });
      box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
      qrCard = h("section", { class: "adm-card acc-qr" }, h("h2", null, "Codul tău de proprietar"), box, h("b", { class: "acc-qr-no" }, mq.number),
        h("p", null, "Arată codul la recepție, la bistro sau la spa. Personalul îl scanează și vede că ești proprietar în complex, cu 15% reducere."));
    } else if (mq && mq.needPush) {
      qrCard = h("section", { class: "adm-card acc-qr" }, h("h2", null, "Codul tău de proprietar (QR)"),
        h("p", null, window.GF_NATIVE
          ? "Pornește notificările pentru aplicația Green Future și primești aici un cod QR de proprietar, cu 15% reducere la recepție, bistro și spa. Pe iPhone: Setări → Notificări → Green Future → Permite notificări. Pe Android: Setări → Aplicații → Green Future → Notificări. Apoi redeschide aplicația."
          : "Codul QR de proprietar e disponibil în aplicația Green Future, cu notificările pornite. Descarcă aplicația, intră în panou și pornește notificările."),
        window.GF_NATIVE ? null : h("a", { class: "btn btn-outline", href: "/app/" }, "Descarcă aplicația"));
    }
    fill(h("div", { class: "adm-head" }, h("h1", null, "Profilul meu"), h("p", null, "Oaspeții văd numele și poza ta pe pagina apartamentului, iar telefonul le permite să-ți scrie pe WhatsApp.")), qrCard,
      h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        const f = ev.currentTarget;
        await api("profile", "PUT", { name: f.name.value, phone: f.phone.value });
        say.textContent = "Profilul a fost salvat.";
      }) } },
        h("div", { class: "prof-row" }, pic, h("div", { class: "prof-actions" }, h("label", { class: "btn btn-outline prof-up" }, "Alege o poză", file), del)),
        h("label", { class: "bk-field" }, h("span", null, "Numele afișat oaspeților"), h("input", { name: "name", maxlength: 60, value: d.name, placeholder: "Ex.: Andrei" })),
        h("label", { class: "bk-field" }, h("span", null, "Telefon (WhatsApp)"), h("input", { name: "phone", type: "tel", maxlength: 30, value: d.phone, placeholder: "Ex.: 0740 123 456" })),
        h("p", { class: "adm-sub" }, "Cu telefonul completat, pe pagina apartamentelor tale apare butonul „Scrie pe WhatsApp”. Emailul contului: " + d.email + "."),
        h("button", { class: "btn btn-primary", type: "submit" }, "Salvează"), say),
      payCard(d.payment || {}),
      await billingCard(),
      h("div", { class: "adm-card prof-nav" },
        h("a", { class: "btn btn-outline", href: "/" }, "‹ Înapoi la aplicație"),
        h("button", { type: "button", class: "btn btn-ghost", on: { click: guarded(async () => { await api("logout", "POST"); logout(); }) } }, "Ieși din cont")));
  }
  // datele de plata pentru oaspeti: oaspetele plateste cazarea direct proprietarului
  function payCard(pay) {
    const say = h("p", { role: "status" });
    const qrBox = h("div", { class: "pay-qr" });
    const del = h("button", { type: "button", class: "btn btn-ghost", hidden: !pay.qr, on: { click: guarded(async () => {
      await api("profile/payqr", "DELETE"); drawQr(null); del.hidden = true; say.textContent = "Codul QR a fost șters.";
    }) } }, "Șterge codul QR");
    const drawQr = (src) => qrBox.replaceChildren(src ? h("img", { src, alt: "Codul QR pentru plată" }) : h("span", null, "Fără cod QR"));
    drawQr(pay.qr);
    const file = h("input", { type: "file", accept: "image/*", "aria-label": "Alege poza codului QR", on: { change: guarded(async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      say.textContent = "Se încarcă codul QR...";
      const blob = await fitImage(f, 900);
      const r = await fetch("/api/admin/profile/payqr", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "image/jpeg" }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(ERR[j.error] || "Poza nu a putut fi încărcată.");
      drawQr(j.qr); del.hidden = false; say.textContent = "Codul QR a fost salvat.";
      ev.target.value = "";
    }) } });
    const inp = (label, name, attrs, hint) => h("label", { class: "bk-field" }, h("span", null, label), hint ? h("small", null, hint) : null, h("input", { name, value: pay[name] || "", ...attrs }));
    return h("form", { class: "adm-card adm-form pay-card", on: { submit: guarded(async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      await api("profile/payment", "PUT", { holder: f.holder.value, iban: f.iban.value, bank: f.bank.value, revolut: f.revolut.value, note: f.note.value });
      say.textContent = "Datele de plată au fost salvate.";
    }) } },
      h("h2", null, "Plata de la oaspeți"),
      h("p", { class: "adm-sub" }, "Oaspeții care rezervă pe site și nu plătesc online văd aceste date după ce confirmi rezervarea: pe pagina rezervării și în emailul de confirmare. Îți plătesc direct ție, prin transfer bancar sau Revolut, cu codul rezervării la detalii. Completează ce folosești; poți lăsa goale câmpurile de care nu ai nevoie."),
      inp("Titularul contului", "holder", { maxlength: 100, autocomplete: "name", placeholder: "Ex.: Popescu Andrei sau SC Exemplu SRL" }),
      inp("IBAN", "iban", { maxlength: 42, autocomplete: "off", spellcheck: "false", placeholder: "RO49 AAAA 1B31 0075 9384 0000" }),
      inp("Banca", "bank", { maxlength: 80, placeholder: "Ex.: Banca Transilvania" }),
      inp("Revolut", "revolut", { maxlength: 80, autocomplete: "off", spellcheck: "false", placeholder: "revolut.me/numele-tau" }, "Linkul tău de plată din Revolut: în aplicație, la profil, apasă pe numele tău și copiază linkul revolut.me. Din el facem automat codul QR pentru oaspeți."),
      h("div", { class: "bk-field" }, h("span", null, "Codul QR Revolut (opțional)"), h("small", null, "Dacă preferi, încarcă o captură de ecran cu codul QR din Revolut. Îl vedem în locul celui făcut din link."),
        h("div", { class: "prof-row" }, qrBox, h("div", { class: "prof-actions" }, h("label", { class: "btn btn-outline prof-up" }, "Alege poza", file), del))),
      h("label", { class: "bk-field" }, h("span", null, "Mențiuni pentru oaspeți (opțional)"), h("textarea", { name: "note", maxlength: 400, rows: 3, placeholder: "Ex.: Plata se face cu cel puțin 3 zile înainte de sosire." }, pay.note || "")),
      h("button", { class: "btn btn-primary", type: "submit" }, "Salvează datele de plată"), say);
  }
  // imagine micsorata pastrand proportiile (pentru codul QR, sa ramana lizibil)
  async function fitImage(file, max) {
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
  }
  // plata aplicatiei: abonament lunar cu cardul, prin Stripe. Activ doar la conturile pornite din server.
  async function billingCard() {
    const b = await api("billing").catch(() => null);
    if (!b) return null;
    const back = new URLSearchParams(location.search).get("plata");
    const say = h("p", { role: "status", class: "bill-say" }, back === "ok" ? "Mulțumim! Plata a fost trimisă. Abonamentul apare activ în câteva secunde." : back === "anulat" ? "Plata a fost anulată. Nu ți s-a luat nimic de pe card." : "");
    if (back) history.replaceState(null, "", location.pathname + location.hash);
    const go = (path, btn) => guarded(async () => {
      btn.disabled = true; btn.textContent = "Se deschide plata...";
      const r = await api(`billing/${path}`, "POST");
      location.href = r.url;
    });
    const price = `${b.price} € / lună`;
    let body;
    if (!b.enabled) {
      body = [h("p", null, `Abonamentul lunar pentru aplicația Green Future: ${price}, plătit cu cardul.`),
        h("button", { type: "button", class: "btn btn-primary bill-btn", disabled: true }, "Plată aplicație"),
        h("p", { class: "adm-sub" }, "În curând. Plata cu cardul se activează pentru contul tău în perioada următoare.")];
    } else if (b.status === "active") {
      const portal = h("button", { type: "button", class: "btn btn-outline bill-btn" }, "Gestionează abonamentul");
      portal.addEventListener("click", go("portal", portal));
      body = [h("p", { class: "bill-ok" }, `Abonament activ · ${price}`),
        b.since ? h("p", { class: "adm-sub" }, `Plătești din ${new Date(b.since).toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" })}. Cardul se debitează automat în fiecare lună.`) : null,
        portal];
    } else {
      const pay = h("button", { type: "button", class: "btn btn-primary bill-btn" }, "Plată aplicație");
      pay.addEventListener("click", go("checkout", pay));
      body = [h("p", null, `Abonamentul lunar pentru aplicația Green Future: ${price}. Plătești cu cardul prin Stripe, iar plata se reînnoiește automat în fiecare lună. Poți opri oricând.`),
        b.status === "past_due" ? h("p", { class: "bk-err" }, "Ultima plată nu a trecut. Încearcă din nou cu alt card.") : null,
        pay];
    }
    return h("section", { class: "adm-card bill-card" }, h("h2", null, "Plată aplicație"), ...body, say);
  }
  // poza mica, patrata, pentru profil
  async function shrinkTo(file, size) {
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = c.height = Math.min(size, s);
    c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  }

  // ---------- parola mea ----------
  function renderPassword() {
    const say = h("p", { role: "status" });
    const field = (label, name, auto) => h("label", { class: "bk-field" }, h("span", null, label),
      h("input", { name, type: "password", required: true, minlength: name === "current" ? 1 : 8, maxlength: 200, autocomplete: auto }));
    fill(h("div", { class: "adm-head" }, h("h1", null, "Parola mea")),
      h("form", { class: "adm-card adm-form", on: { submit: guarded(async (ev) => {
        ev.preventDefault();
        const f = ev.currentTarget;
        say.textContent = "";
        if (f.password.value !== f.again.value) throw new Error("Parola nouă nu e la fel în cele două câmpuri.");
        await api("password", "POST", { current: f.current.value, password: f.password.value });
        f.reset();
        say.textContent = "Parola a fost schimbată. Pe celelalte telefoane și calculatoare trebuie să intri din nou cu parola nouă.";
      }) } },
        h("p", null, "Parola nouă trebuie să aibă cel puțin 8 caractere, cu cel puțin o literă mare, o literă mică și o cifră."),
        field("Parola actuală", "current", "current-password"),
        field("Parola nouă", "password", "new-password"),
        field("Repetă parola nouă", "again", "new-password"),
        h("button", { class: "btn btn-primary", type: "submit" }, "Schimbă parola"), say));
  }

  const TABS = { profile: renderProfile, spa: renderSpa, passes: renderPasses, checkin: renderCheckins, password: renderPassword, bookings: renderBookings, orders: renderOrders, menu: () => renderMenu(), settings: renderApartments, push: renderPush, ownerpush: renderOwnerPush, guests: renderGuests, offers: renderOffers, chats: renderChats, home: renderHome, more: renderMore, contacts: renderContacts, reviews: renderReviews, help: renderHelp };
  const ICON = {
    menu: '<path d="M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.500 10v10h13V10"/>',
    bookings: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    chats: '<path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1Z"/>',
    settings: '<path d="M4 20V5.500L12 3l8 2.500V20"/><path d="M2.500 20h19M9 8h1.500M13.500 8H15M9 12h1.500M13.500 12H15"/>',
    more: '<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="13" y="4" width="7" height="7" rx="1.500"/><rect x="4" y="13" width="7" height="7" rx="1.500"/><rect x="13" y="13" width="7" height="7" rx="1.500"/>',
    orders: '<path d="M7 3v8M4.500 3v5a2.500 2.500 0 0 0 5 0V3M7 11v10"/><path d="M17 21V3c-2.500 1-4 4-4 8h4"/>',
    guests: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.7-3.500 3.200-5.500 6.500-5.500s5.800 2 6.500 5.500M16 5a3.500 3.500 0 0 1 0 6.500M18 14.800c1.800.8 3 2.500 3.500 5.200"/>',
    offers: '<path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="8" cy="8" r="1.300"/>',
    reviews: '<path d="m12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200-5.600-3.100-5.600 3.100 1.200-6.200L3 9.500l6.300-.8L12 3Z"/>',
    push: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2ZM10 21h4"/>',
    ownerpush: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2ZM10 21h4"/>',
    spa: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/><path d="M8 15c1 0 1-.8 2-.8s1 .8 2 .8 1-.8 2-.8 1 .8 2 .8"/>',
    passes: '<path d="M3 15c2 0 2-1.500 4.500-1.500S9.500 15 12 15s2.500-1.500 4.500-1.500S19 15 21 15M3 19c2 0 2-1.500 4.500-1.500S9.500 19 12 19s2.500-1.500 4.500-1.500S19 19 21 19"/><path d="M8 12V6a2 2 0 0 1 4 0M12 12V6a2 2 0 0 1 4 0"/>',
    checkin: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.300"/><path d="M5.800 16.500c.6-1.700 1.800-2.500 3.200-2.500s2.600.8 3.200 2.500M14.500 10h4M14.500 13.500h3"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.500 2.500 0 1 1 3.500 2.300c-.7.3-1 .8-1 1.500V14M12 17.200v.1"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6.500 8-6.500s7.200 2.500 8 6.500"/>',
    password: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    contacts: '<path d="M6 3h3l2 5-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z"/>',
  };
  let isAdmin = false, isBistro = false;
  // pe telefon apar doar cele principale, restul sunt in Mai mult; pe calculator apar toate in stanga
  const TAB_LIST = () => isBistro ? [
    { tab: "orders", label: "Comenzi", main: true },
    { tab: "menu", label: "Meniu", main: true },
    { tab: "spa", label: "Programări spa", main: true },
    { tab: "passes", label: "Abonamente", hint: "Prețuri piscină, spa, sală" },
    { tab: "push", label: "Notificări", hint: "Anunț în aplicație" },
    { tab: "password", label: "Parola mea", hint: "Schimbă parola" },
    { tab: "more", label: "Mai mult", main: true, phoneOnly: true },
  ] : [
    { tab: "home", label: "Acasă", main: true },
    { tab: "settings", label: "Apartamente", main: true, hint: "Prețuri, calendar, reguli" },
    { tab: "bookings", label: "Rezervări", main: true },
    { tab: "chats", label: "Mesaje", main: true },
    { tab: "reviews", label: "Recenzii", hint: "Ce spun oaspeții" },
    { tab: "checkin", label: "Check-in", hint: "Buletine și regulament" },
    ...(isAdmin ? [
      { tab: "orders", label: "Comenzi", hint: "Bistro, la cameră" },
      { tab: "menu", label: "Meniu bistro", hint: "Produse, prețuri, program" },
      { tab: "spa", label: "Programări spa", hint: "Intervale și programări" },
      { tab: "passes", label: "Abonamente", hint: "Piscină, spa, sală" },
      { tab: "guests", label: "Oaspeți", hint: "Conturi și nivele" },
      { tab: "offers", label: "Oferte", hint: "Reduceri personalizate" },
      { tab: "push", label: "Notificări", hint: "Anunț în aplicație" },
    ] : [
      { tab: "ownerpush", label: "Notificări", hint: "Mesaj către oaspeții tăi" },
    ]),
    { tab: "contacts", label: "Administrativ", hint: "Femeia de serviciu, tehnician, spălătorie" },
    { tab: "help", label: "Ajutor", hint: "Mesaje, check-in, notificări" },
    { tab: "profile", label: "Profilul meu", hint: "Nume, telefon, poză" },
    { tab: "password", label: "Parola mea", hint: "Schimbă parola" },
    { tab: "more", label: "Mai mult", main: true, phoneOnly: true },
  ];
  function buildNav() {
    nav.replaceChildren(h("a", { class: "pn-side-brand", href: "/" }, h("b", null, "Green Future"), h("small", null, "Panou")));
    for (const t of TAB_LIST()) {
      const b = h("button", { type: "button", class: `adm-tab${t.main ? " is-main" : ""}${t.phoneOnly ? " is-phone" : ""}`, "data-tab": t.tab, on: { click: () => openTab(t.tab) } });
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t.tab]}</svg>`;
      b.append(t.label);
      if (t.tab === "chats") b.append(h("span", { class: "pn-dot", hidden: true }));
      nav.append(b);
    }
  }
  function openTab(name, fromMore) {
    stopChat();
    stopOrders();
    const inMore = !TAB_LIST().find((t) => t.tab === name)?.main;
    nav.querySelectorAll(".adm-tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === name || (inMore && b.dataset.tab === "more")));
    window.scrollTo(0, 0);
    // din "Mai mult" se poate reveni in "Mai mult"; din bara de jos sau din meniul lateral se porneste de la zero
    // fromMore: true = din "Mai mult", sau numele tabului din care vii (ex. "home"), ca Inapoi sa te duca acolo
    if (fromMore) { trail = []; current = fromMore === true ? TABS.more : TABS[fromMore]; go(TABS[name]); } else goRoot(TABS[name]);
  }
  document.getElementById("adm-logout").addEventListener("click", guarded(async () => { await api("logout", "POST"); logout(); }));

  const start = guarded(async () => {
    const me = await api("me");
    isAdmin = me.role === "admin";
    isBistro = me.role === "bistro";
    buildNav();
    nav.hidden = false;
    openTab(isBistro ? "orders" : location.hash === "#mesaje" ? "chats" : location.hash === "#checkin" ? "checkin" : location.hash === "#recenzii" ? "reviews" : /[?&]plata=/.test(location.search) ? "profile" : "home");
  });
  window.addEventListener("hashchange", () => { if (token && location.hash === "#mesaje") openTab("chats"); if (token && location.hash === "#checkin") openTab("checkin"); });
  if (token) start(); else renderLogin();
})();
