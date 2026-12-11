// Galeriile foto de la spa, sala si bistro: click pe o poza o deschide pe tot ecranul,
// cu sageti, tastatura si glisare pe telefon. Fara JavaScript, linkul duce la poza mare.
(function () {
  const en = document.documentElement.lang === "en";
  const T = en ? { close: "Close", prev: "Previous photo", next: "Next photo" } : { close: "Închide", prev: "Poza anterioară", next: "Poza următoare" };
  const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };

  function open(items, start) {
    let i = start;
    const pic = el("img", "pg-lb-img");
    const count = el("span", "pg-lb-count");
    const cap = el("p", "vg-lb-cap");
    const show = () => { pic.src = items[i].href; pic.alt = items[i].cap; cap.textContent = items[i].cap; count.textContent = `${i + 1} / ${items.length}`; };
    const go = (d) => { i = (i + d + items.length) % items.length; show(); };
    const btn = (cls, label, txt, fn) => { const b = el("button", cls, txt); b.type = "button"; b.setAttribute("aria-label", label); b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); return b; };
    const bar = el("div", "pg-lb-bar"); bar.append(count, btn("pg-lb-x", T.close, "×", () => close()));
    const box = el("div", "pg-lb vg-lb");
    box.append(bar, btn("pg-lb-nav pg-lb-prev", T.prev, "‹", () => go(-1)), pic, btn("pg-lb-nav pg-lb-next", T.next, "›", () => go(1)), cap);
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const key = (e) => { if (e.key === "Escape") close(); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "ArrowRight") go(1); };
    let x0 = null;
    box.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    box.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); x0 = null; });
    box.addEventListener("click", (e) => { if (e.target === box) close(); });
    const back = document.activeElement;
    function close() { box.remove(); document.removeEventListener("keydown", key); document.documentElement.style.overflow = ""; if (back) back.focus(); }
    document.addEventListener("keydown", key);
    document.documentElement.style.overflow = "hidden";
    document.body.append(box);
    show();
    box.querySelector(".pg-lb-x").focus();
  }

  document.querySelectorAll("[data-venue-gallery]").forEach((g) => {
    const links = [...g.querySelectorAll(".vg-item")];
    const items = links.map((a) => ({ href: a.getAttribute("href"), cap: a.dataset.caption || "" }));
    links.forEach((a, k) => a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      open(items, k);
    }));
  });
})();
