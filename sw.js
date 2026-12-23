// Offline support: network first, cache as fallback, so updates show up right away.
const CACHE = 'bgmc-v26';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'js/app.js',
  'js/util.js',
  'js/version.js',
  'js/report.js',
  'js/recent.js',
  'js/settings.js',
  'js/history.js',
  'js/stats.js',
  'js/presets.js',
  'js/i18n.js',
  'js/t2s-map.js',
  'js/speech.js',
  'js/music.js',
  'js/shareimg.js',
  'js/awake.js',
  'js/install.js',
  'js/qrscan.js',
  'js/speed.js',
  'js/sound.js',
  'js/runner.js',
  'js/fx.js',
  'js/content.js',
  'js/guides.js',
  'js/games/index.js',
  'js/games/words.js',
  'js/games/avalon.js',
  'js/games/cheese-thief.js',
  'js/games/werewolf.js',
  'js/games/one-night.js',
  'js/games/undercover.js',
  'js/games/secret-hitler.js',
  'js/games/insider.js',
  'js/games/spyfall.js',
  'js/games/werewords.js',
  'js/games/chameleon.js',
  'js/games/deception.js',
  'js/games/codenames.js',
  'js/games/fake-artist.js',
  'js/games/charades.js',
  'js/games/timer.js',
  'js/games/mafia.js',
  'js/games/resistance.js',
  'js/games/wavelength.js',
  'js/games/just-one.js',
  'js/games/fishbowl.js',
  'js/games/picker.js',
  'js/games/night-ui.js',
  'js/room/ui.js',
  'js/room/shared.js',
  'js/room/screen.js',
  'js/room/lobby.js',
  'js/room/results.js',
  'js/room/demo.js',
  'js/room/net.js',
  'js/room/host.js',
  'js/room/runtime.js',
  'js/room/awards.js',
  'js/room/bots.js',
  'js/room/games/common.js',
  'js/room/games/onuw.js',
  'js/room/games/cheese.js',
  'js/games/room-only.js',
  'js/room/widgets.js',
  'js/room/games/deception.js',
  'js/room/games/endless.js',
  'js/room/games/fresh.js',
  'js/room/games/crowd.js',
  'js/room/games/experts.js',
  'js/room/games/topics.js',
  'js/room/games/index.js',
  'js/room/games/night.js',
  'js/room/games/party.js',
  'js/room/games/prompts.js',
  'js/room/games/teams.js',
  'js/room/games/wordgames.js',
  'js/room/games/wordplay.js',
  'js/vendor/peerjs.min.js',
  'js/vendor/qrcode.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Ask the server whether each file changed, instead of trusting the browser's own 10-minute copy:
// a phone must not mix old and new files. (Some browsers refuse options on page loads.)
const fresh = (req) => (req.cache === 'no-store' ? fetch(req) : fetch(req, { cache: 'no-cache' }).catch(() => fetch(req)));

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fresh(e.request)
      .then((res) => {
        if (res.ok && e.request.cache !== 'no-store') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./'))),
  );
});
