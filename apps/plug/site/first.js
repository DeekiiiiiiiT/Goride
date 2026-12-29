// Runs before anything is drawn: what kind of device is this, and is it an old link?
(function () {
  var ua = navigator.userAgent, root = document.documentElement, hash = location.hash;
  root.className = 'js ' + (/android/i.test(ua) ? 'and' : /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : 'pc');
  // Roam Plug used to run here, so links people already have look like roamplug.app/#/places/12.
  if (location.pathname !== '/') return;
  if (hash.indexOf('#reset=') === 0) location.replace('/password' + hash);
  else if (/^#\/[\w\-.~%]/.test(hash)) location.replace('/open' + hash.slice(1));
})();
