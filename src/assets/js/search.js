// Cautare pe date pe prima pagina. Apare doar daca exista cel putin un apartament rezervabil.
(function () {
  const form = document.getElementById("search");
  if (!form) return;
  const lang = form.dataset.lang === "en" ? "en" : "ro";
  const dynamicSlugs = new Set();
  const T = lang === "en"
    ? { free: "Available", busy: "Unavailable", total: (t, n) => [`${t} lei`, `for ${n} ${n === 1 ? "night" : "nights"}`], from: (p) => [`from ${p} lei`, "per night"],
        min: (n) => `Minimum ${n} nights`, cap: (n) => `Up to ${n} guests`, dates: "Check-out must be after check-in.", pick: "Please choose your check-in and check-out dates.", past: "Check-in cannot be in the past.", soon: "Soon", none: "No apartment is available for these dates. Try other dates.",
        noneFor: (g) => `We have no availability for ${g} guests on these dates. Try other dates or fewer guests.`, comboTitle: (g, n) => `For ${g} guests we recommend ${n} apartments`, comboGuests: (g) => `${g} ${g === 1 ? "guest" : "guests"}`, recommended: "Recommended", comboTotal: "Total", comboNote: "Each apartment is booked separately, with its own owner.", path: (s) => (dynamicSlugs.has(s) ? `/en/apartment/?p=${s}&` : `/en/apartments/${s}/?`), reviewsEmpty: "New", book: "View apartment →", guestsN: (n) => `${n} guests`, available: "Available", ages: "Please choose the age of each child.", childAge: (n) => `Age of child ${n}`, ageOpt: (a) => (a === 0 ? "under 2 (free)" : `${a} years`), over: "Over 14 counts as an adult.", pickDates: "Choose your dates" }
    : { free: "Disponibil", busy: "Indisponibil", total: (t, n) => [`${t} lei`, `pentru ${n} ${n === 1 ? "noapte" : "nopți"}`], from: (p) => [`de la ${p} lei`, "pe noapte"],
        min: (n) => `Minimum ${n} nopți`, cap: (n) => `Maximum ${n} persoane`, dates: "Plecarea trebuie să fie după sosire.", pick: "Alege data sosirii și data plecării.", past: "Sosirea nu poate fi în trecut.", soon: "În curând", none: "Niciun apartament nu e liber în aceste date. Încearcă alte date.",
        noneFor: (g) => `Nu avem disponibilitate pentru ${g} persoane în aceste date. Încearcă alte date sau mai puține persoane.`, comboTitle: (g, n) => `Pentru ${g} persoane îți recomandăm ${n} apartamente`, comboGuests: (g) => `${g} ${g === 1 ? "persoană" : "persoane"}`, recommended: "Recomandat", comboTotal: "Total", comboNote: "Fiecare apartament se rezervă separat, la proprietarul lui.", path: (s) => (dynamicSlugs.has(s) ? `/apartament/?p=${s}&` : `/apartamente/${s}/?`), reviewsEmpty: "Nou", book: "Vezi apartamentul →", guestsN: (n) => `${n} persoane`, available: "Disponibil", ages: "Alege vârsta fiecărui copil.", childAge: (n) => `Vârsta copilului ${n}`, ageOpt: (a) => (a === 0 ? "sub 2 ani (gratuit)" : `${a} ani`), over: "Peste 14 ani se trece la adulți.", pickDates: "Alege datele" };
  const msg = document.getElementById("search-msg");
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const todayStr = local(new Date());
  form.elements.checkin.min = todayStr;
  form.elements.checkout.min = todayStr;
  form.elements.checkin.addEventListener("change", () => { form.elements.checkout.min = form.elements.checkin.value || todayStr; });

  const setPrice = (el, [main, sub]) => {
    const b = document.createElement("b");
    b.textContent = main;
    const s = document.createElement("small");
    s.textContent = sub;
    el.replaceChildren(b, s);
  };
  const cards = new Map([...document.querySelectorAll(".apt[data-slug]")].map((el) => [el.dataset.slug, el]));
  const basePrices = new Map();
  const capacities = new Map();
  // la date gresite nu raman afisate rezultatele cautarii de dinainte
  const clearResults = () => {
    document.body.classList.remove("has-search");
    const box = document.getElementById("combo");
    box.hidden = true;
    box.replaceChildren();
    for (const [slug, card] of cards) {
      const pill = card.querySelector(".tagpill");
      pill.textContent = T.free;
      pill.classList.remove("is-busy");
      if (basePrices.has(slug)) setPrice(card.querySelector(".price"), T.from(basePrices.get(slug)));
      card.querySelectorAll("a.apt-link").forEach((a) => a.setAttribute("href", a.getAttribute("href").replace(/([?&])(checkin|adults|guests)=.*$/, "").replace(/[?&]$/, "")));
    }
  };

  // apartamentele adaugate din panou, in lista, inainte de "In curand"
  const addListing = (p) => {
    dynamicSlugs.add(p.slug);
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const card = el("article", "apt");
    card.dataset.slug = p.slug;
    const ph = el("div", "ph");
    if (p.photo) { const img = el("img"); img.src = p.photo; img.alt = ""; img.loading = "lazy"; ph.append(img); }
    const body = el("div", "body");
    const h3 = el("h3");
    const a = el("a", "apt-link", p.name);
    a.href = `${lang === "en" ? "/en/apartment/" : "/apartament/"}?p=${encodeURIComponent(p.slug)}`;
    h3.append(a);
    const meta = el("div", "meta");
    meta.append(el("span", null, T.guestsN(p.capacity)));
    if (p.capacity) capacities.set(p.slug, p.capacity);
    if (p.roomType) meta.append(el("span", null, "·"), el("span", null, p.roomType));
    body.append(h3, meta);
    if (p.tagline) body.append(el("p", "desc", p.tagline));
    body.append(el("span", "tagpill", T.available));
    const side = el("div", "apt-side");
    // apartamentele noi nu au inca recenzii: acelasi bloc ca nota de pe Booking, ca toate cardurile sa aiba aceeasi inaltime
    const en = lang === "en";
    const k = p.booking;
    // cuvantul de pe Booking dupa nota
    const word = k && (k.score >= 9.5 ? (en ? "Exceptional" : "Excepțional") : k.score >= 9 ? "Superb" : k.score >= 8.6 ? (en ? "Fabulous" : "Fabulos") : k.score >= 8 ? (en ? "Very good" : "Foarte bine") : k.score >= 7 ? (en ? "Good" : "Bine") : (en ? "Rating" : "Notă"));
    const rev = el(k?.url ? "a" : "span", k ? "apt-rev" : "apt-rev apt-rev-new");
    if (k?.url) { rev.href = k.url; rev.target = "_blank"; rev.rel = "noopener"; }
    const rt = el("span", "apt-rev-t");
    if (k) rt.append(el("b", null, word), el("small", null, `${k.count} ${en ? "reviews on" : "recenzii pe"} ${k.source || "Booking"}`));
    else rt.append(el("b", null, T.reviewsEmpty), el("small", null, en ? "No reviews yet" : "Încă fără recenzii"));
    rev.append(el("span", "apt-score", k ? (Math.round(k.score * 10) / 10).toFixed(1) : "★"), rt);
    const price = el("div", "price");
    // pretul de pornire apare si la apartamentele fara rezervari directe (cele cu rezervari il primesc si din /api/properties)
    if (p.basePrice) { basePrices.set(p.slug, p.basePrice); setPrice(price, T.from(p.basePrice)); }
    side.append(price, rev, el("span", "btn btn-primary apt-go", T.book));
    card.append(ph, body, side);
    const soon = document.querySelector(".apts .apt:not([data-slug])");
    document.querySelector(".apts").insertBefore(card, soon);
    cards.set(p.slug, card);
  };
  fetch(`/api/listings?lang=${lang}`).then((r) => (r.ok ? r.json() : { listings: [] })).then((d) => d.listings.forEach(addListing)).catch(() => {}).then(() => fetch("/api/properties")).then((r) => (r.ok ? r.json() : null)).then((data) => {
    if (!data || !data.properties.length) return;
    form.hidden = false;
    for (const p of data.properties) {
      const card = cards.get(p.slug);
      basePrices.set(p.slug, p.basePrice);
      capacities.set(p.slug, p.capacity);
      if (card) setPrice(card.querySelector(".price"), T.from(p.basePrice));
    }
    // venit din ghid sau din paginile de cazare cu datele alese: completam formularul, cautam si ducem la lista
    const q = new URLSearchParams(location.search);
    if (q.has("checkin") || q.has("adults")) {
      for (const k of ["checkin", "checkout", "adults", "children", "meals"]) if (q.get(k) && form.elements[k]) form.elements[k].value = q.get(k);
      form.elements.children.dispatchEvent(new Event("change"));
      if (form.elements.checkin.value) form.elements.checkout.min = form.elements.checkin.value;
      form.requestSubmit();
      document.getElementById("apartamente")?.scrollIntoView();
    }
  }).catch(() => {});

  // ca la Booking: pentru fiecare copil se alege varsta (2-14 ani)
  const agesBox = document.createElement("div");
  agesBox.className = "search-ages";
  form.elements.children.closest("label").after(agesBox);
  const syncAges = () => {
    const n = Number(form.elements.children.value) || 0;
    const old = [...agesBox.querySelectorAll("select")].map((s) => s.value);
    agesBox.replaceChildren();
    for (let i = 0; i < n; i++) {
      const lab = document.createElement("label");
      lab.className = "search-age";
      const sp = document.createElement("span");
      sp.textContent = T.childAge(i + 1);
      const sel = document.createElement("select");
      sel.append(new Option("—", ""));
      for (const a of [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) sel.append(new Option(T.ageOpt(a), String(a)));
      sel.value = old[i] || "";
      lab.append(sp, sel);
      agesBox.append(lab);
    }
    if (n) { const note = document.createElement("p"); note.className = "search-age-note"; note.textContent = T.over; agesBox.append(note); }
    agesBox.hidden = !n;
  };
  form.elements.children.addEventListener("change", syncAges);
  syncAges();

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const checkin = form.elements.checkin.value;
    const checkout = form.elements.checkout.value;
    const adults = Number(form.elements.adults.value) || 1;
    const children = Number(form.elements.children.value) || 0;
    const ages = [...form.querySelectorAll(".search-age select")].map((s) => s.value);
    const guests = String(adults + ages.filter((a) => a !== "0").length); // sub 2 ani nu ocupa loc
    msg.textContent = "";
    if (ages.some((a) => !a)) { clearResults(); msg.textContent = T.ages; return; }
    const meals = form.elements.meals?.value || "";
    const mealQs = meals ? { meals } : {};
    const guestQs = (n) => (String(n) === guests
      ? { checkin, checkout, adults, children, ...(children ? { ages: ages.join(",") } : {}), ...mealQs }
      : { checkin, checkout, guests: n, ...mealQs });
    if (!checkin && !checkout) {
      clearResults();
      document.body.classList.add("has-search");
      const people = { adults, children, ...(children ? { ages: ages.join(",") } : {}), ...mealQs };
      let fits = 0;
      for (const [slug, card] of cards) {
        const cap = capacities.get(slug);
        if (cap == null) continue;
        const pill = card.querySelector(".tagpill");
        const ok = cap >= Number(guests);
        pill.textContent = ok ? T.pickDates : T.cap(cap);
        pill.classList.toggle("is-busy", !ok);
        card.querySelectorAll("a.apt-link").forEach((a) => a.setAttribute("href", `${T.path(slug)}${new URLSearchParams(people)}`));
        if (ok) fits++;
      }
      if (!fits) msg.textContent = T.noneFor(guests);
      document.getElementById("apartamente").scrollIntoView({ behavior: "smooth" });
      return;
    }
    const wrong = !checkin || !checkout ? T.pick : checkin < todayStr ? T.past : checkin >= checkout ? T.dates : "";
    if (wrong) { clearResults(); msg.textContent = wrong; return; }
    const qs = new URLSearchParams({ checkin, checkout, guests });
    const r = await fetch(`/api/search?${qs}`).catch(() => null);
    const data = r && r.ok ? await r.json() : null;
    if (!data) { msg.textContent = lang === "en" ? "Search failed. Please try again." : "Căutarea nu a mers. Te rugăm să încerci din nou."; return; }
    // dupa cautare, rezultatele vin imediat sub formular, fara prezentarea complexului
    document.body.classList.add("has-search");
    let free = 0;
    for (const res of data.results) {
      const card = cards.get(res.slug);
      if (!card) continue;
      const pill = card.querySelector(".tagpill");
      const price = card.querySelector(".price");
      pill.textContent = res.available ? T.free : T.busy;
      pill.classList.toggle("is-busy", !res.available);
      if (res.available) setPrice(price, T.total(res.total, res.nights));
      else price.textContent = res.reason === "min_nights" ? T.min(res.minNights)
        : res.reason === "too_many_guests" ? T.cap(res.capacity) : T.busy;
      card.querySelectorAll("a.apt-link").forEach((a) => {
        a.setAttribute("href", `${T.path(res.slug)}${new URLSearchParams(guestQs(guests))}`);
      });
      if (res.available) free++;
    }
    const box = document.getElementById("combo");
    box.hidden = !data.combo;
    box.replaceChildren();
    if (data.combo) {
      const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
      box.append(el("h3", null, T.comboTitle(data.combo.guests, data.combo.items.length)));
      for (const it of data.combo.items) {
        // cardul din lista nu spune "indisponibil" despre un apartament recomandat
        const own = cards.get(it.slug);
        if (own) {
          const pill = own.querySelector(".tagpill");
          pill.textContent = T.recommended;
          pill.classList.remove("is-busy");
          setPrice(own.querySelector(".price"), T.total(it.total, it.nights));
          own.querySelectorAll("a.apt-link").forEach((l) => l.setAttribute("href", `${T.path(it.slug)}${new URLSearchParams(guestQs(it.guests))}`));
        }
        const a = el("a", "combo-item");
        a.href = `${T.path(it.slug)}${new URLSearchParams(guestQs(it.guests))}`;
        a.append(el("b", null, it.name), el("span", null, T.comboGuests(it.guests)), el("span", "combo-price", `${it.total} lei`));
        box.append(a);
      }
      const sum = el("div", "combo-total");
      sum.append(el("span", null, T.comboTotal), el("b", null, `${data.combo.total} lei`));
      box.append(sum, el("p", null, T.comboNote));
    } else if (!free) {
      msg.textContent = Number(guests) > 1 && data.results.some((r) => r.reason === "too_many_guests") ? T.noneFor(guests) : T.none;
    }
    document.getElementById("apartamente").scrollIntoView({ behavior: "smooth" });
  });
})();
