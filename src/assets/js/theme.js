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
  if (!btn || !menu) return;
  const set = (open) => { root.classList.toggle("menu-open", open); btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); set(!root.classList.contains("menu-open")); });
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
  document.addEventListener("click", (e) => { if (root.classList.contains("menu-open") && !head.contains(e.target)) set(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
  window.addEventListener("resize", () => { if (innerWidth >= 960) set(false); });
})();
