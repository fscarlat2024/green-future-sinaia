/* Consimtamant cookie (GDPR) + Google Analytics incarcat DOAR dupa "Accept".
   Fara inline (CSP). In aplicatia nativa nu afisam bannerul si nu incarcam GA.
   Numara si apasarile pe butoanele importante (rezervare, telefon, WhatsApp, spa...). */
(function () {
  "use strict";
  var GA_ID = "G-12C7J2L8F1";
  var KEY = "gf_consent"; // "accept" | "reject"
  if (window.GF_NATIVE) return;
  var banner = document.getElementById("cookie-banner");

  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  function loadGA() {
    if (window.__gaLoaded) return;
    window.__gaLoaded = true;
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_ID;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", GA_ID, { anonymize_ip: true });
  }

  function show() { if (banner) banner.hidden = false; }
  function hide() { if (banner) banner.hidden = true; }
  function accept() { save("accept"); hide(); loadGA(); }
  function reject() {
    save("reject"); hide();
    // daca GA era pornit, sterge cookie-urile lui
    document.cookie.split(";").forEach(function (c) {
      var n = c.split("=")[0].trim();
      if (/^_ga/.test(n)) {
        var d = location.hostname.replace(/^www\./, "");
        document.cookie = n + "=; Max-Age=0; path=/; domain=." + d;
        document.cookie = n + "=; Max-Age=0; path=/";
      }
    });
  }

  var choice = stored();
  if (choice === "accept") loadGA();
  else if (choice !== "reject") show();

  if (banner) {
    var ok = banner.querySelector("[data-cookie-accept]");
    var no = banner.querySelector("[data-cookie-reject]");
    if (ok) ok.addEventListener("click", accept);
    if (no) no.addEventListener("click", reject);
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-cookie-settings]");
    if (t) { e.preventDefault(); show(); }
  });

  // ---- evenimente: pe ce apasa vizitatorii ----
  function kind(el) {
    var href = (el.getAttribute("href") || "").toLowerCase();
    var cls = (el.className && el.className.baseVal === undefined ? el.className : "").toLowerCase();
    if (href.indexOf("tel:") === 0) return "click_telefon";
    if (href.indexOf("wa.me") > -1 || href.indexOf("whatsapp") > -1) return "click_whatsapp";
    if (href.indexOf("mailto:") === 0) return "click_email";
    if (href.indexOf("apps.apple.com") > -1 || href.indexOf("play.google.com") > -1) return "click_aplicatie";
    if (href.indexOf("booking.com") > -1 || href.indexOf("airbnb.") > -1) return "click_booking_airbnb";
    if (href.indexOf("google.com/maps") > -1) return "click_harta";
    if (href.indexOf("facebook.com") > -1 || href.indexOf("instagram.com") > -1 || href.indexOf("tiktok.com") > -1) return "click_social";
    if (/\/(rezervare|en\/booking)\//.test(href) || /book|rezerv/.test(cls)) return "click_rezervare";
    if (/spa-book|gym-book|programeaz/.test(cls)) return "click_programare_spa_sala";
    return null;
  }
  document.addEventListener("click", function (e) {
    if (!window.__gaLoaded || !window.gtag) return;
    var el = e.target.closest && e.target.closest("a, button");
    if (!el) return;
    var name = kind(el);
    if (!name) {
      var txt0 = (el.textContent || "").toLowerCase();
      if (/programeaz|book a slot|book online/.test(txt0)) name = "click_programare_spa_sala";
      else if (/rezerv|book now|check availability|verific/.test(txt0)) name = "click_rezervare";
    }
    if (!name) return;
    window.gtag("event", name, {
      link_text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
      link_url: el.getAttribute("href") || "",
      page_path: location.pathname
    });
  }, true);
})();
