// The app's version, shared by every phone in a room so that an old copy can be spotted.
// Raise it together with CACHE in sw.js (tests/source.test.mjs checks that they match).

export const VERSION = 25;

/** 'old': this phone is behind the other one. 'theirs': the other one is behind. null: the same version. */
export function compareVersion(theirs, mine = VERSION) {
  const v = Number(theirs) || 0; // versions before 23 never said which one they were
  return v > mine ? 'old' : v < mine ? 'theirs' : null;
}

/** Reads the number out of this file's own text. */
export const readVersion = (source) => Number(/VERSION = (\d+)/.exec(String(source))?.[1]) || 0;

/** ready: a newer version was found on the site (a 'bgmc-update' event tells the open room). */
export const update = { ready: false };

/** Is there a newer version on the site than the one on this page? False when offline. */
export async function updateReady() {
  try {
    const res = await fetch(new URL('./version.js', import.meta.url), { cache: 'no-store' });
    if (res.ok && readVersion(await res.text()) > VERSION && !update.ready) { update.ready = true; window.dispatchEvent(new Event('bgmc-update')); }
    return update.ready;
  } catch { return update.ready; }
}

/** Load the newest version: refresh the offline copy first, then the page. */
export async function reloadApp() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await Promise.race([reg?.update(), new Promise((r) => setTimeout(r, 3000))]);
  } catch { /* offline or not supported: a plain reload is enough */ }
  location.reload();
}
