// Tout est rangé sur le téléphone, dans la base IndexedDB du navigateur.
//
// days     : une fiche par journée (voir challenge.js)
// settings : réglages, par nom
// gops     : pour chaque demi-seconde filmée, l'heure de ses images
// keys     : l'image clé de chaque demi-seconde
// deltas   : les images suivantes, effacées au milieu des longues séances
// finals   : la dernière vidéo montée de chaque journée

let opening;
function open() {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('pompes365', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('days', { keyPath: 'key' });
      db.createObjectStore('settings');
      for (const name of ['gops', 'keys', 'deltas']) db.createObjectStore(name, { keyPath: ['session', 'start'] });
      db.createObjectStore('finals');
    };
    request.onsuccess = () => {
      const db = request.result;
      // iOS ferme parfois la base quand l'app est en arrière-plan : on la rouvrira.
      db.onclose = () => { opening = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => { opening = null; throw error; }));
}

async function run(stores, mode, work) {
  let db = await open(), tx;
  try {
    tx = db.transaction(stores, mode);
  } catch {
    opening = null;
    db = await open();
    tx = db.transaction(stores, mode);
  }
  return new Promise((resolve, reject) => {
    const request = work(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const all = (session) => IDBKeyRange.bound([session, -1], [session, Infinity]);

export const loadDays = async () =>
  Object.fromEntries((await run('days', 'readonly', (tx) => tx.objectStore('days').getAll())).map((d) => [d.key, d]));
export const loadDay = (key) => run('days', 'readonly', (tx) => tx.objectStore('days').get(key));
export const saveDay = (day) => run('days', 'readwrite', (tx) => tx.objectStore('days').put(structuredClone(day)));

export const getSetting = (name) => run('settings', 'readonly', (tx) => tx.objectStore('settings').get(name));
export const setSetting = (name, value) => run('settings', 'readwrite', (tx) => tx.objectStore('settings').put(value, name));

/** `frames` : [{ time, data }], la première est l'image clé. */
export const saveGop = (session, start, frames) => run(['gops', 'keys', 'deltas'], 'readwrite', (tx) => {
  tx.objectStore('gops').put({ session, start, times: frames.map((f) => f.time) });
  tx.objectStore('keys').put({ session, start, data: frames[0].data });
  tx.objectStore('deltas').put({ session, start, data: frames.slice(1).map((f) => f.data) });
});
export const dropDeltas = (session, from, to) => run('deltas', 'readwrite', (tx) =>
  tx.objectStore('deltas').delete(IDBKeyRange.bound([session, from], [session, to])));

/** Les images disponibles d'une séance : [{ start, times }]. */
export async function listGops(session) {
  const gops = await run('gops', 'readonly', (tx) => tx.objectStore('gops').getAll(all(session)));
  const full = new Set((await run('deltas', 'readonly', (tx) => tx.objectStore('deltas').getAllKeys(all(session)))).map((k) => k[1]));
  return gops.map(({ start, times }) => ({ start, times: full.has(start) ? times : times.slice(0, 1) }));
}
/** Les données d'une demi-seconde : l'image clé, puis les suivantes si `whole`. */
export async function loadGop(session, start, whole) {
  const key = await run('keys', 'readonly', (tx) => tx.objectStore('keys').get([session, start]));
  if (!whole) return [key.data];
  const rest = await run('deltas', 'readonly', (tx) => tx.objectStore('deltas').get([session, start]));
  return [key.data, ...(rest?.data ?? [])];
}

export const deleteSession = (session) => run(['gops', 'keys', 'deltas'], 'readwrite', (tx) => {
  for (const name of ['gops', 'keys', 'deltas']) tx.objectStore(name).delete(all(session));
});

export const loadFinal = (day) => run('finals', 'readonly', (tx) => tx.objectStore('finals').get(day));
export const saveFinal = (day, final) => run('finals', 'readwrite', (tx) => tx.objectStore('finals').put(final, day));

/** Remet une journée à zéro : ses comptes et ses vidéos s'effacent ensemble, ou pas du tout. */
export const eraseDay = (day, empty) => run(['days', 'gops', 'keys', 'deltas', 'finals'], 'readwrite', (tx) => {
  for (const { id } of day.sessions) for (const name of ['gops', 'keys', 'deltas']) tx.objectStore(name).delete(all(id));
  tx.objectStore('finals').delete(day.key);
  tx.objectStore('days').put(empty);
});

/** Efface les vidéos des autres journées. Les comptes, eux, restent toute l'année. */
export async function purgeVideos(keep) {
  for (const day of Object.values(await loadDays())) {
    if (keep.includes(day.key) || day.purged) continue;
    for (const session of day.sessions) await deleteSession(session.id);
    await run('finals', 'readwrite', (tx) => tx.objectStore('finals').delete(day.key));
    day.purged = true;
    await saveDay(day);
  }
}
