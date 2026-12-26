// Le rappel de 20 h. Un petit programme sur GitHub envoie un signal vide chaque soir ;
// c'est le téléphone qui choisit le message, selon les pompes faites (voir sw.js).
import { PUSH_KEY } from './config.js';

export const canPush = () => Boolean(PUSH_KEY) && 'PushManager' in window && 'Notification' in window;

const bytes = (base64) => Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Le code de ce téléphone, à ajouter une fois à la liste d'envoi. null si les rappels sont éteints. */
export async function pushCode() {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  return subscription ? btoa(JSON.stringify(subscription)) : null;
}

/** À appeler depuis un appui sur un bouton : iOS l'exige. */
export async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('Autorise les notifications dans Réglages › Notifications › Pompes 365, puis réessaie.');
  }
  const registration = await navigator.serviceWorker.ready;
  await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(PUSH_KEY) });
  return pushCode();
}
