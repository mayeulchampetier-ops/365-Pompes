import { addDays, countedSessions, dateOf, filmedTime, goalFor, keyOf, newDay, statsOf, totalOf } from './challenge.js';
import { Camera } from './camera.js';
import { setIcon } from './icons.js';
import { captionLines, clock, duration, pushups, titleFor } from './messages.js';
import { Cancelled, makeVideo } from './montage.js';
import * as store from './store.js';
import { isSupported } from './video.js';

const $ = (id) => document.getElementById(id);
/** L'adresse du raccourci : elle lance la vidéo dès l'ouverture. */
const QUICK = '?filmer';

const camera = new Camera($('video'), $('skeleton'));
let days = {};
let settings = { friend: '', skeleton: true, knees: false, guideSeen: false };
let today = newDay(keyOf(new Date()));
/** Séance en cours : { session, recorder, since, before }, ou null. */
let live = null;
let busy = false; // démarrage ou enregistrement en cours
let status = null;
/** Vidéo du jour : { key, signature, file } quand elle est prête. */
let ready = null;
/** Montage en cours : { key, signature, promise, abort }. */
let job = null;
let wakeLock = null;
let autoStart = location.search === QUICK;

// --- Affichage -----------------------------------------------------------------------------

/** Le montage a besoin du téléphone : la caméra lui laisse la place. */
function setPace() {
  const covered = !$('working').hidden || document.querySelector('dialog[open]');
  camera.pace = live || busy ? 'full' : covered ? 'off' : job ? 'slow' : 'full';
}

function render() {
  setPace();
  const date = dateOf(today.key), goal = goalFor(date), total = totalOf(today), left = goal - total;
  document.body.classList.toggle('recording', Boolean(live));
  document.body.classList.toggle('done', left <= 0);
  $('title').textContent = titleFor(date);
  if ($('count').textContent !== String(total)) {
    $('count').textContent = total;
    $('count').classList.remove('bump');
    void $('count').offsetWidth; // relance l'animation
    $('count').classList.add('bump');
  }
  $('goal').textContent = `/${goal}`;
  $('left').textContent = left > 0 ? `reste ${left}` : 'objectif atteint';
  renderTime();
  $('hint').textContent = hint();

  setIcon($('record').firstElementChild, live ? 'pause' : 'video');
  $('record').ariaLabel = live ? 'Pause' : today.sessions.length ? 'Reprendre' : 'Filmer';
  $('record').disabled = busy || !status;
  $('open-settings').disabled = Boolean(live) || busy;
  setIcon($('send').firstElementChild, today.sentAt ? 'check' : 'send');
  $('send').ariaLabel = today.sentAt ? 'Renvoyer' : 'Envoyer';
  $('send').disabled = busy || (!live && !today.sessions.length);
}

function renderTime() {
  const count = countedSessions(today).length;
  $('subtitle').textContent = live ? clock(live.before + (performance.now() - live.since) / 1000)
    : count ? `${duration(filmedTime(today))} · ${count} séance${count > 1 ? 's' : ''}` : '';
}

function hint() {
  if (busy) return 'Un instant…';
  if (!status) return 'Préparation de la caméra…';
  if (live) return { nobody: 'Je ne te vois pas. Recule un peu.', noHands: 'Je ne vois pas tes mains. Recule un peu.', knees: 'Genoux au sol : cette pompe ne compte pas.' }[status] ?? '';
  return status !== 'nobody' && status !== 'noHands' ? 'Je te vois ! Appuie sur le gros bouton.'
    : 'Pose ton iPhone debout au sol, face à toi, à 1,50 m environ.';
}

function tell(title, text = '') {
  $('message-title').textContent = title;
  $('message-text').textContent = text;
  if (!$('message').open) $('message').showModal();
}

const save = (day) => store.saveDay(day).catch((error) => tell('Enregistrement impossible', `Vérifie qu’il reste de la place sur ton iPhone.\n${error?.message ?? ''}`));

// --- Journée -------------------------------------------------------------------------------

/** Relit les fiches : un autre onglet a pu filmer entre-temps. Les objets déjà utilisés sont conservés. */
async function loadDays() {
  for (const [key, saved] of Object.entries(await store.loadDays().catch(() => ({})))) {
    const day = days[key] ??= saved;
    Object.assign(day, saved, { sentAt: (saved.sessions.length && Math.max(day.sentAt, saved.sentAt)) || null });
  }
  today = days[today.key] ??= today;
}

/** Passe à la nouvelle journée après minuit, sauf en pleine séance. */
function refreshDay() {
  const key = keyOf(new Date());
  if (!live && !busy && key !== today.key) {
    today = days[key] ??= newDay(key);
    if (ready?.key !== key) ready = null;
    store.purgeVideos([key, keyOf(addDays(new Date(), -1))]).catch(() => {});
  }
  render();
}

// --- Filmer et mettre en pause -------------------------------------------------------------

async function start() {
  if (live || busy || !status) return;
  job?.abort.abort();
  busy = true;
  refreshDay();
  render();
  const session = { id: crypto.randomUUID(), startedAt: Date.now(), duration: 0, count: 0, base: totalOf(today), marks: [], config: null };
  const before = filmedTime(today);
  try {
    const recorder = await camera.start(session.id, { skeleton: settings.skeleton, knees: settings.knees });
    days[today.key] = today;
    today.sessions.push(session);
    live = { session, recorder, since: performance.now(), before };
    keepAwake(true);
  } catch (error) {
    tell('Impossible de filmer', error.message);
  }
  busy = false;
  render();
}

/** Recopie dans la fiche du jour ce qui est déjà enregistré. */
function sync() {
  live.session.duration = live.recorder.duration;
  live.session.config = live.recorder.config;
  return save(today);
}

async function stop() {
  if (!live || busy) return;
  busy = true;
  render();
  await camera.stop();
  const { session, recorder } = live;
  if (session.count === 0 && recorder.duration < 1) {
    today.sessions = today.sessions.filter((s) => s !== session);
    await store.deleteSession(session.id).catch(() => {});
  }
  await sync();
  live = null;
  busy = false;
  keepAwake(false);
  if (recorder.error) tell('La vidéo a été coupée', 'Tes pompes sont bien comptées, mais la fin de la séance n’a pas pu être filmée.');
  // Objectif atteint : la vidéo se prépare toute seule pendant que tu souffles.
  if (totalOf(today) >= goalFor(dateOf(today.key))) prepare(today).catch(() => {});
  refreshDay();
}

camera.onRep = (time) => {
  live.session.count++;
  live.session.marks.push(time);
  navigator.vibrate?.(30);
  sync();
  render();
};
camera.onStatus = (value) => {
  const first = !status;
  status = value;
  render();
  if (first && autoStart && totalOf(today) < goalFor(dateOf(today.key))) start();
};

setInterval(() => {
  if (document.hidden) return;
  if (!live) return refreshDay();
  if (live.recorder.error) return stop(); // plus de place, encodeur coupé par iOS…
  renderTime();
  if (Math.floor(performance.now() / 1000) % 5 === 0) sync();
}, 1000);

async function keepAwake(on) {
  if (!on) {
    wakeLock?.release();
    wakeLock = null;
  } else {
    wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
  }
}

// --- Envoyer -------------------------------------------------------------------------------

const signatureOf = (day) => JSON.stringify(['net', totalOf(day), day.adjustment, countedSessions(day).map((s) => [s.id, s.duration])]);
const toFile = (day, buffer) => new File([buffer], `pompes-${day.key}.mp4`, { type: 'video/mp4' });

/** Monte la vidéo d'une journée, ou reprend celle qui est déjà prête. */
async function prepare(day) {
  const signature = signatureOf(day);
  if (ready?.key === day.key && ready.signature === signature) return ready;
  if (job?.key === day.key && job.signature === signature) return job.promise;
  job?.abort.abort();

  const abort = new AbortController(), current = { key: day.key, signature, abort };
  current.promise = (async () => {
    const saved = await store.loadFinal(day.key).catch(() => null);
    let buffer = saved?.signature === signature ? saved.buffer : null;
    if (!buffer) {
      buffer = await makeVideo(day, { signal: abort.signal, onProgress: (value) => { if (job === current) $('progress').value = value; } });
      await store.saveFinal(day.key, { signature, buffer }).catch(() => {});
    }
    return (ready = { key: day.key, signature, file: toFile(day, buffer) });
  })().finally(() => {
    if (job === current) job = null;
    setPace();
  });
  $('progress').value = 0;
  job = current;
  setPace();
  return current.promise;
}

async function tapSend() {
  const day = today; // si minuit passe pendant la séance, c'est bien la journée filmée qui part
  await stop();
  const left = goalFor(dateOf(day.key)) - totalOf(day);
  if (left > 0) {
    $('incomplete-title').textContent = `Il te reste ${pushups(left)} aujourd’hui`;
    $('incomplete').showModal();
    return;
  }
  // Déjà prête : on ouvre le partage dans la foulée de l'appui, iOS le refuse après une attente.
  if (ready?.key === day.key && ready.signature === signatureOf(day)) await share(day, ready.file);
  else await present(day);
}

/** Montage, puis aperçu avec le bouton d'envoi. */
async function present(day) {
  $('working').hidden = false;
  setPace();
  keepAwake(true);
  try {
    const { file } = await prepare(day);
    URL.revokeObjectURL($('preview').src);
    $('preview').src = URL.createObjectURL(file);
    $('caption').textContent = captionLines(day).join('\n');
    $('share').textContent = settings.friend ? `Envoyer à ${settings.friend}` : 'Envoyer à mon ami';
    $('share').onclick = () => share(day, file);
    $('ready').showModal();
    $('preview').play().catch(() => {});
  } catch (error) {
    if (!(error instanceof Cancelled)) tell('La vidéo n’a pas pu être montée', `Tes pompes sont bien enregistrées, tu peux réessayer.\n${error.message}`);
  } finally {
    $('working').hidden = true;
    setPace();
    keepAwake(false);
  }
}

/**
 * La vidéo part seule : avec un texte à côté, un raccourci demande lequel des deux prendre. Le texte
 * est copié, le raccourci l'ajoute avec sa variable Presse-papiers. Sans copie réussie, pas de
 * partage : c'est l'ancien contenu du presse-papiers qui partirait.
 */
async function share(day, file) {
  const content = { files: [file] };
  if (!navigator.canShare?.(content)) {
    // Navigateur sans partage de fichiers : on enregistre la vidéo.
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    tell('Vidéo enregistrée', 'Ce navigateur ne sait pas partager une vidéo. Envoie-la depuis tes téléchargements.');
    return;
  }
  try {
    await navigator.clipboard.writeText(captionLines(day).join('\n'));
    await navigator.share(content);
  } catch (error) {
    if (error.name === 'AbortError') return; // partage fermé sans envoyer
    if (error.name === 'NotAllowedError' && !$('ready').open) return present(day); // l'appui a expiré
    return tell('L’envoi n’a pas marché', error.name === 'NotAllowedError' ? 'Touche encore une fois le bouton Envoyer.' : error.message);
  }
  day.sentAt = Date.now();
  await save(day);
  $('ready').close();
  render();
}

// --- Réglages ------------------------------------------------------------------------------

function openSettings() {
  const yesterday = days[keyOf(addDays(dateOf(today.key), -1))];
  $('send-yesterday').hidden = !yesterday?.sessions.length || Boolean(yesterday.sentAt) || Boolean(yesterday.purged);
  if (!$('send-yesterday').hidden) {
    $('send-yesterday').textContent = `Envoyer la vidéo d’hier (${pushups(totalOf(yesterday))})`;
    $('send-yesterday').onclick = () => { $('settings').close(); present(yesterday); };
  }
  renderSettings();
  $('settings').showModal();
  setPace();
}

function renderSettings() {
  const count = countedSessions(today).length;
  $('filmed').hidden = !count;
  $('filmed-time').textContent = `${duration(filmedTime(today))} en ${count} séance${count > 1 ? 's' : ''}`;
  $('erase-today').hidden = !today.sessions.length && !today.adjustment;
  $('total').textContent = totalOf(today);
  $('friend').value = settings.friend;
  $('skeleton-on').checked = settings.skeleton;
  $('knees-on').checked = settings.knees;
  const stats = statsOf(days, new Date());
  $('stats').replaceChildren(...[['Jours réussis', stats.done], ['Jours d’affilée', stats.streak], ['Jours ratés', stats.missed], ['Pompes au total', stats.total]]
    .map(([name, value]) => {
      const tile = document.createElement('div');
      tile.append(Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value }));
      return tile;
    }));
}

function adjust(delta) {
  if (totalOf(today) + delta < 0) return;
  today.adjustment += delta;
  days[today.key] = today;
  save(today);
  renderSettings();
  render();
}

async function askErase() {
  await loadDays();
  const day = today, videos = day.sessions.length;
  $('erase-text').textContent = `${pushups(totalOf(day))}${videos ? ` et ${videos} vidéo${videos > 1 ? 's' : ''}` : ''} à effacer. Tu ne pourras pas revenir en arrière.${day.sentAt ? ' La vidéo déjà envoyée reste chez ton ami.' : ''}`;
  $('erase-confirm').onclick = () => erase(day);
  $('erase').showModal();
}

async function erase(day) {
  $('erase').close();
  if (job?.key === day.key) { // le montage en cours s'arrête avant, pour ne rien réécrire après
    const { promise, abort } = job;
    abort.abort();
    await promise.catch(() => {});
  }
  try {
    await store.eraseDay(day, newDay(day.key));
  } catch (error) {
    return tell('La suppression n’a pas marché', error?.message ?? '');
  }
  Object.assign(day, newDay(day.key));
  if (ready?.key === day.key) ready = null;
  URL.revokeObjectURL($('preview').src);
  $('preview').removeAttribute('src');
  renderSettings();
  render();
}

/** Arrivé en haut, tirer encore vers le bas referme la fenêtre. */
function closeByPulling(sheet) {
  let start = null, pull = 0;
  sheet.addEventListener('touchstart', (event) => {
    const [touch] = event.touches, atTop = sheet.scrollTop <= 1 || event.target.closest('.bar');
    start = atTop && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null;
    pull = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', (event) => {
    if (!start) return;
    const x = event.touches[0].clientX - start.x, y = event.touches[0].clientY - start.y;
    if (!pull && y <= Math.abs(x)) { // vers le haut ou de côté : défilement normal
      if (x || y) start = null;
      return;
    }
    event.preventDefault();
    pull = Math.max(1, y);
    sheet.style.transform = `translateY(${pull}px)`;
  }, { passive: false });
  const release = async (event) => {
    if (!pull) return;
    const from = pull, speed = from / (event.timeStamp - start.at);
    const closing = event.type === 'touchend' && (from > 120 || (from > 40 && speed > 0.5));
    start = null;
    pull = 0;
    sheet.style.transform = '';
    await sheet.animate([{ transform: `translateY(${from}px)` }, { transform: closing ? 'translateY(100%)' : 'none' }], { duration: 200, easing: 'ease-out' }).finished;
    if (closing) sheet.close();
  };
  sheet.addEventListener('touchend', release);
  sheet.addEventListener('touchcancel', release);
}

function change(name, value) {
  settings[name] = value;
  store.setSetting(name, value);
}

// --- Premier lancement ---------------------------------------------------------------------

/** Au premier lancement, seulement la caméra et l'écran verrouillé. Depuis les réglages, les deux explications. */
function showHelp(first) {
  $('help-title').textContent = first ? 'Deux réglages à faire' : 'Aide';
  $('help').classList.toggle('first', first);
  $('from-icon').hidden = navigator.standalone !== true;
  $('help-camera').open = first;
  $('help-friend').open = false;
  $('help-friend').hidden = first;
  $('close-help').textContent = first ? 'Aller à la caméra' : 'Retour';
  $('close-help').onclick = () => {
    $('help').hidden = true;
    if (!first) return openSettings();
    change('guideSeen', true);
    openCamera();
  };
  $('help').hidden = false;
  $('help').scrollTop = 0;
}

// --- Démarrage -----------------------------------------------------------------------------

function problem(title, text, retry) {
  $('problem-title').textContent = title;
  $('problem-text').textContent = text;
  $('problem-retry').onclick = () => { $('problem').hidden = true; retry(); };
  $('problem').hidden = false;
}

async function openCamera() {
  if (!isSupported() || !navigator.mediaDevices) {
    return problem('Mets ton iPhone à jour', 'L’app a besoin d’iOS 16.4 ou plus récent. Va dans Réglages › Général › Mise à jour logicielle.', () => location.reload());
  }
  try {
    await camera.open();
  } catch (error) {
    if (error.name === 'NotAllowedError') {
      problem('La caméra est bloquée', 'Sans elle, impossible de compter tes pompes. Touche Réessayer, puis Autoriser.', () => location.reload());
    } else {
      problem('La caméra ne démarre pas', `Vérifie ta connexion au premier lancement, puis réessaie. (${error.message ?? error})`, () => location.reload());
    }
  }
}

document.querySelectorAll('[data-icon]').forEach((element) => setIcon(element, element.dataset.icon));
document.querySelectorAll('[data-close]').forEach((button) => { button.onclick = () => button.closest('dialog').close(); });
closeByPulling($('settings'));
// Rien ne bouge sous le doigt quand il n'y a rien à faire défiler.
document.addEventListener('touchmove', (event) => {
  const page = event.target.closest('dialog, .screen');
  if (event.touches.length > 1 || event.target === $('preview') || page?.scrollHeight > page?.clientHeight) return;
  if (event.cancelable) event.preventDefault();
}, { passive: false });
document.querySelectorAll('dialog').forEach((dialog) => dialog.addEventListener('close', setPace));
$('ready').addEventListener('close', () => $('preview').pause());
$('record').onclick = () => (live ? stop() : start());
$('send').onclick = tapSend;
$('send-anyway').onclick = () => { $('incomplete').close(); present(today); };
$('open-settings').onclick = openSettings;
$('plus').onclick = () => adjust(1);
$('minus').onclick = () => adjust(-1);
$('friend').oninput = (event) => change('friend', event.target.value.trim());
$('skeleton-on').onchange = (event) => change('skeleton', event.target.checked);
$('knees-on').onchange = (event) => change('knees', event.target.checked);
$('open-help').onclick = () => { $('settings').close(); showHelp(false); };
$('erase-today').onclick = askErase;
$('make-friend-shortcut').onclick = () => { location.href = 'shortcuts://create-shortcut'; };
$('make-shortcut').onclick = async () => {
  await navigator.clipboard.writeText(location.origin + location.pathname + QUICK).catch(() => {});
  location.href = 'shortcuts://create-shortcut';
};

// Appel, verrouillage, changement d'app : la séance est mise en pause et enregistrée.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return stop();
  if (!live && !busy) await loadDays();
  refreshDay();
  if (status) await camera.wake().catch(() => location.reload());
});

navigator.serviceWorker?.register('sw.js').catch(() => {});
navigator.storage?.persist?.();

await loadDays();
for (const name of Object.keys(settings)) settings[name] = (await store.getSetting(name).catch(() => null)) ?? settings[name];
render();
store.purgeVideos([today.key, keyOf(addDays(new Date(), -1))]).catch(() => {});

// Le lancement direct ne vaut que pour cette ouverture, pas si la page se recharge.
if (autoStart) history.replaceState(null, '', location.pathname);
if (/iPhone|iPad/.test(navigator.userAgent) && !settings.guideSeen && !autoStart) showHelp(true);
else openCamera();
