(function () {
  var tt = document.getElementById('tt');
  if (!tt) return;
  tt.addEventListener('click', function () {
    var root = document.documentElement;
    var now = root.getAttribute('data-theme');
    if (!now) { now = 'dark'; }
    root.setAttribute('data-theme', now === 'dark' ? 'light' : 'dark');
  });
})();

// telefon: meniul cu trei linii se deschide in jos; bara de sus e fixa, cu loc rezervat sub ea
(function () {
  const root = document.documentElement;
  const head = document.querySelector("header.nav");
  const btn = document.getElementById("m-burger");
  const menu = document.getElementById("m-menu");
  const measure = () => { if (head) root.style.setProperty("--nav-h", `${head.offsetHeight}px`); };
  measure();
  window.addEventListener("load", measure);
  window.addEventListener("resize", measure);
  window.addEventListener("pageshow", measure);
  // in aplicatie bara de sus creste dupa prima masurare (zona cu ceasul si bateria): o remasuram de cate ori isi schimba inaltimea
  if (head && window.ResizeObserver) new ResizeObserver(measure).observe(head, { box: "border-box" });

  // siguranta: daca o fereastra (harta, galerie) a ramas cu derularea blocata, o deblocam cand nu mai e nimic deschis
  const unlock = () => {
    if (document.querySelector("dialog[open], .pg-lb, .app-promo")) return;
    if (root.style.overflow === "hidden") root.style.overflow = "";
    if (document.body && document.body.style.overflow === "hidden") document.body.style.overflow = "";
  };
  window.addEventListener("pageshow", unlock);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) unlock(); });
  document.addEventListener("touchstart", unlock, { passive: true });
  if (!btn || !menu) return;
  const set = (open) => { root.classList.toggle("menu-open", open); btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); set(!root.classList.contains("menu-open")); });
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
  document.addEventListener("click", (e) => { if (root.classList.contains("menu-open") && !head.contains(e.target)) set(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
  window.addEventListener("resize", () => { if (innerWidth >= 960) set(false); });
})();

// harta Google din subsol se incarca doar la cerere (Google seteaza cookie-uri)
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-map-load]");
  if (!b) return;
  var f = b.parentElement.querySelector("iframe[data-map-src]");
  if (f && !f.src) f.src = f.getAttribute("data-map-src");
  b.remove();
});
