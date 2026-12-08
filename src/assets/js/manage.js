// Pagina unde oaspetele isi vede sau isi anuleaza rezervarea, pe baza linkului primit.
(function () {
  const root = document.getElementById("manage");
  if (!root) return;
  const lang = root.dataset.lang === "en" ? "en" : "ro";
  const T = lang === "en"
    ? { missing: "This link is not valid. Please use the link from your booking email.", code: "Booking code", apt: "Apartment", in: "Check-in", out: "Check-out", guests: "Guests", total: "Total", pay: "to pay to the host", paid: "paid", host: "Host phone",
        status: { pending: "Waiting for the owner's confirmation", confirmed: "Confirmed", declined: "Not confirmed", cancelled: "Cancelled", expired: "Expired" },
        cancel: "Cancel booking", sure: "Are you sure you want to cancel this booking?", noCancel: "The free cancellation period has ended. Please contact the host.", failed: "We could not complete this. Please try again." }
    : { missing: "Linkul nu este valid. Folosește linkul din emailul de rezervare.", code: "Cod rezervare", apt: "Apartament", in: "Sosire", out: "Plecare", guests: "Oaspeți", total: "Total", pay: "de plătit proprietarului", paid: "plătit", host: "Telefon gazdă",
        status: { pending: "Așteaptă confirmarea proprietarului", confirmed: "Confirmată", declined: "Neconfirmată", cancelled: "Anulată", expired: "Expirată" },
        cancel: "Anulează rezervarea", sure: "Sigur vrei să anulezi această rezervare?", noCancel: "Perioada de anulare gratuită s-a încheiat. Te rugăm să contactezi gazda.", failed: "Nu am putut finaliza. Te rugăm să încerci din nou." };
  const q = new URLSearchParams(location.search);
  const code = q.get("cod");
  let token = q.get("t");
  if (!token) { try { token = JSON.parse(localStorage.getItem("gf_bookings") || "{}")[code]; } catch {} }
  const url = (suffix = "") => `/api/bookings/${encodeURIComponent(code)}${suffix}?token=${encodeURIComponent(token)}`;
  const date = (d) => new Date(d + "T00:00:00Z").toLocaleDateString(lang === "en" ? "en-GB" : "ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const show = (text) => { const p = document.createElement("p"); p.textContent = text; root.replaceChildren(p); };

  const O = lang === "en"
    ? { title: "Bistro orders", total: "Bistro total", test: "test", note: "Added to the apartment bill.", by: "ordered by", status: { new: "Sent", confirmed: "Confirmed", delivered: "Delivered", cancelled: "Cancelled" } }
    : { title: "Comenzi la bistro", total: "Total bistro", test: "test", note: "Se trec pe nota apartamentului.", by: "comandat de", status: { new: "Trimisă", confirmed: "Confirmată", delivered: "Livrată", cancelled: "Anulată" } };
  function ordersBox(orders) {
    const box = document.createElement("section");
    box.className = "mg-orders";
    const add = (parent, tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; parent.append(e); return e; };
    add(box, "h3", null, O.title);
    for (const o of orders) {
      const row = add(box, "div", `mg-order${o.status === "cancelled" ? " is-off" : ""}`, "");
      const head = add(row, "div", "mg-order-head", "");
      add(head, "b", null, `${o.total} lei`);
      add(head, "span", `mg-status is-${o.status === "new" ? "pending" : o.status === "delivered" ? "confirmed" : o.status}`, `${O.status[o.status] || o.status}${o.demo ? ` (${O.test})` : ""}`);
      add(row, "span", null, o.items.map((i) => `${i.qty} × ${i.name}`).join(", "));
      add(row, "small", null, `${new Date(o.createdAt).toLocaleString(lang === "en" ? "en-GB" : "ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · ${O.by} ${o.by} · ${o.code}`);
    }
    const sum = orders.filter((o) => o.status !== "cancelled").reduce((n, o) => n + o.total, 0);
    const foot = add(box, "div", "mg-order-sum", "");
    add(foot, "span", null, O.total);
    add(foot, "b", null, `${sum} lei`);
    add(box, "p", "mg-order-note", O.note);
    return box;
  }

  // plata cazarii direct la proprietar: transfer bancar si/sau Revolut (cu cod QR)
  function payBox(b) {
    const en = root.dataset.lang === "en";
    const d = b.payment;
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const box = mk("section", "mg-pay");
    box.append(mk("h2", null, en ? "Paying for your stay" : "Plata cazării"),
      mk("p", null, en ? `You pay ${b.total} lei directly to the host. In the transfer details, write the booking code ${b.code}.` : `Plătiți ${b.total} lei direct proprietarului. La detaliile plății scrieți codul rezervării ${b.code}.`));
    if (d.iban) {
      const dl = mk("dl", "mg-list");
      for (const [k, v] of [[en ? "Account holder" : "Titular", d.holder], ["IBAN", d.iban], [en ? "Bank" : "Banca", d.bank]]) {
        if (!v) continue;
        const dd = mk("dd", null, v);
        if (k === "IBAN" && navigator.clipboard) {
          const c = mk("button", "mg-copy", en ? "Copy" : "Copiază");
          c.type = "button";
          c.addEventListener("click", () => navigator.clipboard.writeText(v.replace(/\s/g, "")).then(() => { c.textContent = en ? "Copied" : "Copiat"; }));
          dd.append(" ", c);
        }
        dl.append(mk("dt", null, k), dd);
      }
      box.append(dl);
    }
    if (d.revolut || d.qr) {
      const rev = mk("div", "mg-rev");
      let img = null;
      if (d.qr) { img = mk("img", "mg-qr"); img.src = d.qr; img.alt = en ? "Revolut QR code" : "Cod QR Revolut"; }
      else if (typeof qrcode === "function") {
        try {
          const qr = qrcode(0, "M"); qr.addData(d.revolut); qr.make();
          const n = qr.getModuleCount(), cell = 5, size = (n + 8) * cell;
          img = mk("canvas", "mg-qr"); img.width = img.height = size;
          img.setAttribute("role", "img"); img.setAttribute("aria-label", en ? "Revolut QR code" : "Cod QR Revolut");
          const g = img.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.fillStyle = "#000";
          for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect((k + 4) * cell, (r + 4) * cell, cell, cell);
        } catch { img = null; }
      }
      const txt = mk("div");
      txt.append(mk("p", null, en ? "Or pay with Revolut: scan the code or open the link." : "Sau plătiți cu Revolut: scanați codul sau deschideți linkul."));
      if (d.revolut) { const a = mk("a", "btn btn-outline", en ? "Pay with Revolut" : "Plătește cu Revolut"); a.href = d.revolut; a.target = "_blank"; a.rel = "noopener"; txt.append(a); }
      if (img) rev.append(img);
      rev.append(txt);
      box.append(rev);
    }
    if (d.note) box.append(mk("p", "mg-pay-note", d.note));
    return box;
  }


  // propunere de cont: datele vin din rezervare, oaspetele alege doar parola
  function accountBox(b) {
    const en = lang === "en";
    const A = en
      ? { title: "Create your Green Future account?", text: "See your bookings in the app, write to the host and get notifications. We filled in the details from your booking; you only choose a password.",
          name: "Name", email: "Email", phone: "Phone", pw: "Password", pwHint: "At least 8 characters, with an uppercase letter, a lowercase letter and a digit.",
          accept: "I agree that my details are used for my account and bookings.", create: "Create account", later: "Not now",
          done: "Your account is ready. You can find your booking and messages in the Account screen.", open: "Go to my account",
          exists: "You already have an account with this email.", login: "Log in",
          errors: { weak_password: "The password needs at least 8 characters, with at least one uppercase letter, one lowercase letter and one digit.", accept_required: "Please tick the consent box to continue.", email_taken: "An account with this email already exists. Please log in.", invalid_phone: "This phone number does not look right.", too_many_requests: "Too many attempts. Please try again later." } }
      : { title: "Vrei să-ți faci cont Green Future?", text: "Îți vezi rezervările în aplicație, îi scrii direct proprietarului și primești notificări. Am completat datele din rezervare; alegi doar o parolă.",
          name: "Nume", email: "Email", phone: "Telefon", pw: "Parolă", pwHint: "Cel puțin 8 caractere, cu o literă mare, o literă mică și o cifră.",
          accept: "Sunt de acord ca datele mele să fie folosite pentru cont și rezervări.", create: "Creează contul", later: "Nu acum",
          done: "Contul tău e gata. Rezervarea și mesajele le găsești pe ecranul Cont.", open: "Mergi la cont",
          exists: "Ai deja cont cu această adresă de email.", login: "Intră în cont",
          errors: { weak_password: "Parola trebuie să aibă cel puțin 8 caractere, cu cel puțin o literă mare, o literă mică și o cifră.", accept_required: "Bifează acordul pentru a continua.", email_taken: "Există deja un cont cu acest email. Intră în cont.", invalid_phone: "Numărul de telefon nu pare corect.", too_many_requests: "Prea multe încercări. Revino puțin mai târziu." } };
    const accUrl = en ? "/en/account/" : "/cont/";
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const box = mk("section", "mg-account");
    box.id = "cont";
    const acc = b.account || {};
    if (acc.exists) {
      const a = mk("a", "btn btn-outline", A.login); a.href = accUrl;
      box.append(mk("p", null, A.exists), a);
      return box;
    }
    const form = mk("form", "mg-acc-form");
    form.noValidate = true;
    const field = (label, input, hint) => { const l = mk("label", "bk-field"); l.append(mk("span", null, label)); if (hint) l.append(mk("small", null, hint)); l.append(input); return l; };
    const ro = (v) => { const i = mk("input"); i.value = v || ""; i.readOnly = true; i.className = "is-readonly"; return i; };
    const phone = mk("input"); phone.type = "tel"; phone.name = "phone"; phone.maxLength = 30; phone.value = acc.phone || ""; phone.autocomplete = "tel";
    const pw = mk("input"); pw.type = "password"; pw.name = "password"; pw.autocomplete = "new-password"; pw.maxLength = 200;
    const chk = mk("label", "bk-check"); const cb = mk("input"); cb.type = "checkbox"; chk.append(cb, mk("span", null, A.accept));
    const err = mk("p", "bk-err"); err.hidden = true; err.setAttribute("role", "alert");
    const create = mk("button", "btn btn-primary", A.create); create.type = "submit";
    const later = mk("button", "btn btn-ghost", A.later); later.type = "button";
    const row = mk("div", "mg-acc-btns"); row.append(create, later);
    form.append(field(A.name, ro(b.guestName)), field(A.email, ro(acc.email)), field(A.phone, phone), field(A.pw, pw, A.pwHint), chk, err, row);
    box.append(mk("h2", null, A.title), mk("p", null, A.text), form);
    later.addEventListener("click", () => { try { localStorage.setItem("gf_acc_later", "1"); } catch {} box.remove(); });
    [pw, phone, cb].forEach((i) => i.addEventListener("input", () => { err.hidden = true; }));
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      err.hidden = true;
      const fail = (k) => { err.textContent = A.errors[k] || T.failed; err.hidden = false; };
      if (!cb.checked) return fail("accept_required");
      const v = pw.value;
      if (v.length < 8 || !/[a-z]/.test(v) || !/[A-Z]/.test(v) || !/\d/.test(v)) return fail("weak_password");
      create.disabled = true;
      const r = await fetch(url("/account"), { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: v, phone: phone.value.trim(), accept: true, lang }) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (!r || !r.ok) { create.disabled = false; return fail(d.error); }
      try { localStorage.setItem("gf_guest_token", d.token); } catch {}
      const a = mk("a", "btn btn-primary", A.open); a.href = accUrl;
      box.replaceChildren(mk("h2", null, A.title.replace("?", "")), mk("p", "mg-acc-done", A.done), a);
    });
    return box;
  }

  function render(b) {
    const list = document.createElement("dl");
    list.className = "mg-list";
    const rows = [[T.code, b.code], [T.apt, b.propertyName], [T.in, `${date(b.checkin)}, ${b.checkinTime}`], [T.out, `${date(b.checkout)}, ${b.checkoutTime}`],
      [T.guests, b.adults + b.children + (b.childrenAges ? ` (${lang === "en" ? "children" : "copii"}: ${b.childrenAges.split(",").map((a) => (a === "0" ? (lang === "en" ? "under 2" : "sub 2 ani") : a)).join(", ")})` : "")], [T.total, `${b.total} lei (${b.paid ? T.paid : T.pay})`]];
    if (b.extras) rows.splice(rows.length - 1, 0, [lang === "en" ? "Extras" : "Taxe suplimentare", b.extras]);
    if (b.ownerPhone) rows.push([T.host, b.ownerPhone]);
    for (const [k, v] of rows) {
      const dt = document.createElement("dt"); dt.textContent = k;
      const dd = document.createElement("dd"); dd.textContent = v;
      list.append(dt, dd);
    }
    const badge = document.createElement("span");
    badge.className = `mg-status is-${b.status}`;
    badge.textContent = T.status[b.status] || b.status;
    root.replaceChildren(badge, list);
    if (b.payment) root.append(payBox(b));
    // check-in online: poza buletinului + regulamentul
    if (b.status === "pending" || b.status === "confirmed") {
      const en = root.dataset.lang === "en";
      const box = document.createElement("div");
      box.className = "mg-checkin";
      const p = document.createElement("p");
      p.textContent = en ? "Save time on arrival: send a photo of your ID and confirm the house rules." : "Câștigi timp la sosire: trimite poza buletinului și confirmă regulamentul.";
      const a = document.createElement("a");
      a.className = "btn btn-primary";
      a.href = `${en ? "/en/checkin/" : "/checkin/"}?b=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`;
      a.textContent = en ? "Online check-in" : "Check-in online";
      box.append(p, a);
      root.append(box);
    }
    if (b.orders?.length) root.append(ordersBox(b.orders));
    let hasSession = false, later = false;
    try { hasSession = !!localStorage.getItem("gf_guest_token"); later = !!localStorage.getItem("gf_acc_later"); } catch {}
    const wantAcc = location.hash === "#cont";
    if (!hasSession && b.account && (b.account.exists || !later || wantAcc) && b.status !== "declined" && b.status !== "expired") {
      root.append(accountBox(b));
      if (wantAcc) requestAnimationFrame(() => document.getElementById("cont")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
    if (b.canCancel) {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "btn btn-ghost"; btn.textContent = T.cancel;
      btn.addEventListener("click", async () => {
        if (!confirm(T.sure)) return;
        btn.disabled = true;
        const r = await fetch(url("/cancel"), { method: "POST" }).catch(() => null);
        if (r && r.ok) render(await r.json());
        else { btn.disabled = false; alert(T.failed); }
      });
      root.append(btn);
    } else if (b.status === "confirmed") {
      const p = document.createElement("p"); p.textContent = T.noCancel; root.append(p);
    }
  }

  if (!code || !token) return show(T.missing);
  fetch(url()).then((r) => (r.ok ? r.json() : Promise.reject())).then(render).catch(() => show(T.missing));
})();
