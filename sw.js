// Offline support: network first, so updates show up right away; the saved copy steps in when the network is slow or gone.
const CACHE = 'bgmc-v32';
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
  'js/room/games/gifts.js',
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

const SLOW = 4000;    // ms before a file that is not coming is taken from the offline copy
let slowUntil = 0;    // after one slow file, do not wait that long again for each of the others
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The network's answer, or the offline copy when the network is gone, too slow, or answers with an error. */
async function answer(req, keep) {
  const net = fresh(req).then((res) => {
    if (res.ok) { const copy = res.clone(); keep(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})); }
    return res;
  });
  const slow = Symbol('slow');
  const got = await Promise.race([net.catch(() => null), wait(Date.now() < slowUntil ? 600 : SLOW).then(() => slow)]);
  if (got !== slow && got?.ok) return got;
  const saved = await caches.match(req, { ignoreSearch: true });
  if (got === slow) {
    if (!saved) return net; // never seen before: all we can do is wait
    slowUntil = Date.now() + 20000;
    net.catch(() => {});
    return saved;
  }
  if (saved) return saved;
  if (got) return got; // a real "not found"
  // Offline and not saved: the home page can stand in for a page, but never for a script or a picture.
  return (req.mode === 'navigate' && await caches.match('./')) || Response.error();
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.cache === 'no-store') return; // "is there a newer version?" must really ask the site
  e.respondWith(answer(e.request, (p) => e.waitUntil(p)));
});
