// Fereastra "Acum ne gasiti in aplicatie": o data la 14 zile, doar pe site (nu in aplicatie).
// Pe iPhone arata App Store, pe Android Google Play, pe calculator codul QR unic (/app/).
(function () {
  if (window.GF_NATIVE) return;
  var KEY = "gf_app_promo_until";
  try { if (Number(localStorage.getItem(KEY) || 0) > Date.now()) return; } catch (e) {}
  var p = location.pathname;
  if (/^\/(app|android|admin|cont|en\/account|checkin|rezervare|rezervare-succes|spa-confirmare|mesaje)\b/.test(p)) return;

  var en = document.documentElement.lang === "en";
  var ua = navigator.userAgent || "";
  var ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  var IOS = "https://apps.apple.com/us/app/green-future-sinaia/id6831655414";
  var PLAY = "https://play.google.com/store/apps/details?id=com.greenfuturesinaia.app";

  var T = en ? {
    title: "Now you can find us in the app!", text: "Book direct, check in online and get updates about your stay, from your phone.",
    ios: "Download on the App Store", play: "Get it on Google Play", scan: "Scan with your phone camera: it opens the right store, iPhone or Android.", later: "Not now"
  } : {
    title: "Acum ne găsiți și în aplicație!", text: "Rezervi direct, faci check-in online și primești noutăți despre șederea ta, din telefon.",
    ios: "Descarcă din App Store", play: "Descarcă din Google Play", scan: "Scanează cu camera telefonului: te duce singur în magazinul potrivit, iPhone sau Android.", later: "Mai târziu"
  };

  function show() {
    var d = document.createElement("div");
    d.className = "app-promo";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-modal", "true");
    d.setAttribute("aria-labelledby", "app-promo-t");
    var btns = ios ? '<a class="btn btn-primary btn-lg" href="' + IOS + '" target="_blank" rel="noopener">' + T.ios + "</a>"
      : android ? '<a class="btn btn-primary btn-lg" href="' + PLAY + '" target="_blank" rel="noopener">' + T.play + "</a>"
      : '<img class="app-promo-qr" src="/assets/img/brand/qr-app.png?v=1" width="170" height="170" alt="QR"><p class="app-promo-scan">' + T.scan + '</p>' +
        '<div class="app-promo-stores"><a href="' + IOS + '" target="_blank" rel="noopener">App Store</a><a href="' + PLAY + '" target="_blank" rel="noopener">Google Play</a></div>';
    d.innerHTML = '<div class="app-promo-card"><button type="button" class="app-promo-x" aria-label="' + T.later + '">&times;</button>' +
      '<img class="app-promo-icon" src="/assets/img/brand/icon-512.png" width="72" height="72" alt="">' +
      '<h2 id="app-promo-t">' + T.title + "</h2><p>" + T.text + "</p>" + btns +
      '<button type="button" class="app-promo-later">' + T.later + '</button><span class="app-promo-bar"></span></div>';
    // inchisa de om: nu mai apare 14 zile; disparuta singura dupa 10 s: mai apare peste o zi
    var timer = setTimeout(function () { close(1); }, 10000);
    function close(days) {
      clearTimeout(timer);
      try { localStorage.setItem(KEY, String(Date.now() + (days || 14) * 864e5)); } catch (e) {}
      d.classList.add("is-out");
      setTimeout(function () { d.remove(); }, 250);
      document.removeEventListener("keydown", esc);
    }
    function esc(e) { if (e.key === "Escape") close(14); }
    d.addEventListener("click", function (e) { if (e.target === d || e.target.closest(".app-promo-x, .app-promo-later") || e.target.closest(".app-promo-card a")) close(14); });
    document.addEventListener("keydown", esc);
    document.body.appendChild(d);
  }
  if (document.readyState === "complete") setTimeout(show, 600); else window.addEventListener("load", function () { setTimeout(show, 600); });
})();
