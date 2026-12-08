(function () {
  var dlg = document.getElementById('trails-dlg');
  if (!dlg) return;
  function open() {
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    document.body.style.overflow = 'hidden';
  }
  function close() {
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
  }
  dlg.addEventListener('close', function () { document.body.style.overflow = ''; });
  document.querySelectorAll('[data-trails-open]').forEach(function (b) {
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); open(); });
  });
  dlg.querySelectorAll('[data-trails-close]').forEach(function (b) { b.addEventListener('click', close); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
})();
