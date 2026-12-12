// Pagina deschisa cand personalul scaneaza codul QR al unui membru: arata daca e valid, nivelul si reducerea la bistro.
(function () {
  const root = document.querySelector(".club-check");
  if (!root) return;
  const $ = (f) => root.querySelector(`[data-f="${f}"]`);
  const q = new URLSearchParams(location.search);
  const LV = { member: "Membru", silver: "Silver", gold: "Gold" };
  fetch(`/api/club/verify?c=${encodeURIComponent(q.get("c") || "")}&s=${encodeURIComponent(q.get("s") || "")}`)
    .then((r) => r.json())
    .then((d) => {
      if (!d.valid) {
        root.classList.add("is-bad");
        $("icon").textContent = "✕";
        $("title").textContent = "Cod nevalid";
        $("lead").textContent = "Codul nu aparține unui membru Green Future Club. Cereți oaspetelui să deschidă codul din aplicație.";
        return;
      }
      root.classList.add("is-ok");
      const pct = Math.max(d.appPct || 0, d.bistroPct || 0);
      if (pct) { const b = document.createElement("div"); b.className = "club-discount"; b.innerHTML = `<b>${pct}%</b><span>${d.owner ? "reducere proprietar" : "reducere prin aplicație"}</span>`; $("lead").after(b); }
      $("icon").textContent = "✓";
      $("title").textContent = d.name || "Membru";
      $("lead").textContent = d.owner
        ? (d.test ? "Cod de test: așa arată un proprietar valid." : "Proprietar Green Future Sinaia, cod valid.")
        : (d.test ? "Cod de test: așa arată un membru valid." : "Membru Green Future Club, cod valid.");
      const facts = $("facts");
      const row = (k, v) => { const dt = document.createElement("dt"); dt.textContent = k; const dd = document.createElement("dd"); dd.textContent = v; facts.append(dt, dd); };
      row("Număr", d.number);
      if (d.owner) {
        row("Tip", "Proprietar");
        if (d.apartments && d.apartments.length) row(d.apartments.length > 1 ? "Apartamente" : "Apartament", d.apartments.join(", "));
      } else {
        row("Nivel", LV[d.level] || d.level);
        row("Membru din", String(d.since));
      }
      facts.hidden = false;
    })
    .catch(() => { $("title").textContent = "Nu s-a putut verifica"; $("lead").textContent = "Verificați conexiunea și încercați din nou."; });
})();
