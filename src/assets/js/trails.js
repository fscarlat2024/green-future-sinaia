(function () {
  document.querySelectorAll('[data-map-open]').forEach(function (b) {
    var dlg = document.getElementById(b.getAttribute('data-map-open'));
    if (!dlg) return;
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      dlg.querySelectorAll('iframe[data-src]').forEach(function (f) { if (!f.src) f.src = f.getAttribute('data-src'); });
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      document.body.style.overflow = 'hidden';
    });
  });
  document.querySelectorAll('dialog.trails-dlg').forEach(function (dlg) {
    function close() { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); document.body.style.overflow = ''; }
    dlg.addEventListener('close', function () { dlg.querySelectorAll('iframe[data-src]').forEach(function (f) { f.removeAttribute('src'); }); });
    dlg.addEventListener('close', function () { document.body.style.overflow = ''; });
    dlg.querySelectorAll('[data-map-close]').forEach(function (x) { x.addEventListener('click', close); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
  });
})();
