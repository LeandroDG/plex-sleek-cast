/* VIDAA adapter (Hisense, Toshiba, some Noblex; see platforms/webos/platform.js for the interface).
 * VIDAA has no installable package: the TV opens a hosted page, so this build is a static folder to serve over https.
 * Back arrives as 8, 27 or 461 depending on the version, and the core already takes the three. */
window.PLATFORM = {
  id: 'vidaa',
  name: 'VIDAA',
  appName: 'Plex Sleek',
  tvName: 'VIDAA',
  device: 'VIDAA TV',
  deviceName: 'Plex Sleek (VIDAA)',
  plexPlatform: 'VIDAA',
  htmlSubs: true,
  init: function () {
    // the core is laid out at 1920x1080; some VIDAA versions give apps a 1280x720 page
    function fit() {
      var z = window.innerWidth / 1920;
      document.documentElement.style.zoom = z > 0 && Math.abs(z - 1) > 0.01 ? String(z) : '';
    }
    fit();
    window.addEventListener('resize', fit);
  },
  exit: function () {
    // window.close() does nothing on VIDAA
    if (typeof window.Hisense_Exit === 'function') window.Hisense_Exit(); else window.close();
  }
};
