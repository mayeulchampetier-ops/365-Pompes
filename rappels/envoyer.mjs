// Envoie le signal de 20 h aux téléphones inscrits. Le signal ne contient rien de personnel :
// chaque téléphone choisit lui-même son message, selon les pompes déjà faites.
import * as webpush from 'web-push';

const { VAPID_PUBLIC, VAPID_PRIVATE, ABONNEMENTS = '', GITHUB_REPOSITORY, GITHUB_EVENT_NAME } = process.env;
const isTest = GITHUB_EVENT_NAME === 'workflow_dispatch';

function paris() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  return { year: parts.year, seconds: parts.hour * 3600 + parts.minute * 60 + parts.second };
}

if (!isTest) {
  const { year, seconds } = paris(), target = 20 * 3600;
  if (year !== 2027) { console.log('Hors du défi : rien à envoyer.'); process.exit(0); }
  // GitHub démarre parfois en retard. Après 23 h 30, un rappel ne sert plus à rien.
  if (seconds > 23.5 * 3600) { console.log('Trop tard pour ce soir.'); process.exit(1); }
  if (seconds < target) {
    console.log(`Il reste ${Math.round((target - seconds) / 60)} min avant 20 h.`);
    await new Promise((resolve) => setTimeout(resolve, (target - seconds) * 1000));
  }
}

const phones = ABONNEMENTS.split(/\s+/).filter(Boolean);
if (!phones.length) { console.log('Aucun téléphone dans le secret ABONNEMENTS.'); process.exit(isTest ? 1 : 0); }

webpush.setVapidDetails(`https://github.com/${GITHUB_REPOSITORY}`, VAPID_PUBLIC, VAPID_PRIVATE);
let failures = 0;
for (const [i, code] of phones.entries()) {
  // Le journal est public : on n'y écrit ni adresse ni code.
  try {
    const subscription = JSON.parse(Buffer.from(code, 'base64').toString());
    await webpush.sendNotification(subscription, '20h', { TTL: 3 * 3600, urgency: 'high' });
    console.log(`Téléphone ${i + 1} : envoyé.`);
  } catch (error) {
    failures++;
    const reason = error.statusCode === 404 || error.statusCode === 410 ? 'code périmé, à recopier depuis les réglages de l’app'
      : error.statusCode ? `refusé (${error.statusCode})` : 'code illisible ou réseau indisponible';
    console.log(`Téléphone ${i + 1} : ${reason}.`);
  }
}
process.exit(failures ? 1 : 0);
