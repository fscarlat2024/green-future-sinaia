// Pagina programarii la piscina/spa sau fitness: starea (cerere trimisa, confirmata, anulata) si alegerea platii.
(function () {
  const root = document.querySelector(".spa-booked");
  if (!root) return;
  const en = root.dataset.lang === "en";
  const q = new URLSearchParams(location.search);
  const code = q.get("code") || "", token = q.get("t") || "";
  const $ = (f) => root.querySelector(`[data-f="${f}"]`);
  const set = (f, v) => { const n = $(f); if (n) n.textContent = v; };
  const T = en ? {
    spa: "Pool & Spa", gym: "Fitness room",
    pendingT: "Request sent", pendingL: "Your request is waiting for confirmation from the pool. You will get an email when it is accepted, and then you can choose how to pay.",
    okT: "Booking confirmed!", okL: "Your place is reserved. Choose how you pay at the reception.", okPaid: "Your place is reserved. See you there!",
    cancelT: "Booking cancelled", cancelL: "This booking is cancelled. You can book another time.",
    badT: "Booking not found", badL: "The link is not complete. Open the link from the email.",
    card: "Card", cardSoon: "coming soon", cash: "Cash at the reception", payQ: "How do you pay?", cashChosen: "Cash at the reception", toChoose: "to choose",
    person: "person", people: "people", cancelQ: "Cancel this booking?", again: "Book another slot",
  } : {
    spa: "Piscină & Spa", gym: "Sala de fitness",
    pendingT: "Cerere trimisă", pendingL: "Programarea așteaptă confirmarea piscinei. Primești un email când e acceptată, iar atunci alegi cum plătești.",
    okT: "Programare confirmată!", okL: "Locul tău este rezervat. Alege cum plătești la recepție.", okPaid: "Locul tău este rezervat. Te așteptăm!",
    cancelT: "Programare anulată", cancelL: "Această programare a fost anulată. Poți alege alt interval.",
    badT: "Nu am găsit programarea", badL: "Linkul nu este complet. Deschide linkul din email.",
    card: "Card", cardSoon: "în curând", cash: "Cash, la recepție", payQ: "Cum plătești?", cashChosen: "Cash, la recepție", toChoose: "de ales",
    person: "persoană", people: "persoane", cancelQ: "Anulezi această programare?", again: "Fă altă programare",
  };
  const api = async (path, opts) => {
    const r = await fetch(`/api/spa/${path}`, opts);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "error"), { code: d.error });
    return d;
  };
  const show = (d) => {
    const gym = d.area === "gym";
    set("place", gym ? T.gym : T.spa);
    $("again").href = en ? `/en/passes/#${gym ? "sala" : "spa"}` : `/abonamente/#${gym ? "sala" : "spa"}`;
    root.querySelector(".spa-booked-card").hidden = false;
    set("code", d.code);
    set("day", new Date(d.day + "T00:00:00Z").toLocaleDateString(en ? "en-GB" : "ro-RO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));
    root.querySelector('[data-row="time"]').hidden = !d.time;
    if (d.time) set("time", `${d.time} – ${d.end}`);
    set("people", `${d.people} ${d.people === 1 ? T.person : T.people}`);
    set("pay", d.payMethod === "cash" ? T.cashChosen : T.toChoose);
    const icon = $("icon"), pay = $("paybox"), cancel = $("cancel");
    pay.hidden = true;
    cancel.hidden = d.status === "cancelled";
    if (d.status === "pending") { icon.textContent = "…"; set("title", T.pendingT); set("lead", T.pendingL); }
    else if (d.status === "confirmed") {
      icon.textContent = "✓"; set("title", T.okT); set("lead", d.payMethod ? T.okPaid : T.okL);
      if (!d.payMethod) {
        pay.hidden = false;
        const cash = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-primary btn-lg" });
        cash.textContent = T.cash;
        const card = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-pay btn-lg", disabled: true });
        card.textContent = `${T.card} · ${T.cardSoon}`;
        const h = document.createElement("p"); h.className = "spa-pay-q"; h.textContent = T.payQ;
        cash.addEventListener("click", async () => {
          cash.disabled = true;
          try { await api("pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, token, method: "cash" }) }); load(); }
          catch { cash.disabled = false; }
        });
        pay.replaceChildren(h, card, cash);
      }
    } else { icon.textContent = "×"; set("title", T.cancelT); set("lead", T.cancelL); }
  };
  async function load() {
    try { show(await api(`booking?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`)); }
    catch { $("icon").textContent = "?"; set("title", T.badT); set("lead", T.badL); }
  }
  $("cancel").addEventListener("click", async (ev) => {
    ev.preventDefault();
    if (!confirm(T.cancelQ)) return;
    try { await api("cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, token }) }); } catch {}
    load();
  });
  load();
})();
