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

// telefon: randurile de butoane din meniul de sus se ascund cand derulezi in jos si revin cand urci
(function () {
  let last = window.scrollY, ticking = false, lockUntil = 0;
  const root = document.documentElement;
  const head = document.querySelector("header.nav");
  // locul rezervat sub bara fixa = inaltimea ei cu meniul deschis (se masoara doar cand meniul e deschis)
  // pastram cea mai mare inaltime vazuta (meniul deschis), ca animatia de strangere/deschidere sa nu miste pagina
  let navH = 0, navW = 0;
  const measure = () => {
    if (!head || root.classList.contains("nav-hide")) return;
    if (innerWidth !== navW) { navW = innerWidth; navH = 0; } // alta latime (rotire telefon): masuram din nou
    if (head.offsetHeight > navH) { navH = head.offsetHeight; root.style.setProperty("--nav-h", `${navH}px`); }
  };
  measure();
  window.addEventListener("load", measure);
  window.addEventListener("resize", measure);
  if (window.ResizeObserver && head) new ResizeObserver(measure).observe(head);
  const update = () => {
    ticking = false;
    const y = window.scrollY;
    if (performance.now() < lockUntil) { last = y; return; } // nu comuta din nou in timpul animatiei
    let hide;
    if (y < 80) hide = false;
    else if (y > last + 12) hide = true;
    else if (y < last - 12) hide = false;
    else return;
    if (hide !== root.classList.contains("nav-hide")) { root.classList.toggle("nav-hide", hide); lockUntil = performance.now() + 350; }
    last = y;
  };
  window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
})();
