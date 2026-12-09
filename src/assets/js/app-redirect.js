// /app/: un singur link (si un singur cod QR) pentru ambele magazine. iPhone/iPad -> App Store, Android -> Google Play.
(function () {
  var ua = navigator.userAgent || "";
  var ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  if (ios) location.replace("https://apps.apple.com/us/app/green-future-sinaia/id6831655414");
  else if (android) location.replace("https://play.google.com/store/apps/details?id=com.greenfuturesinaia.app");
})();
