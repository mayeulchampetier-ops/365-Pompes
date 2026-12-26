// Tous les textes envoyés à l'ami ou affichés dans les rappels.
import { countedSessions, dateOf, dayNumber, filmedTime, goalFor, isFinished, isWarmup, totalOf } from './challenge.js';

export const pushups = (n) => `${n} pompe${n < 2 ? '' : 's'}`;

export function duration(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n) => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}`
    : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

export function titleFor(date) {
  if (isWarmup(date)) return `J-${1 - dayNumber(date)} · Échauffement`;
  return isFinished(date) ? 'Défi terminé' : `Jour ${dayNumber(date)}`;
}

/** Le résumé sous la vidéo, ligne par ligne. */
export function captionLines(day) {
  const date = dateOf(day.key), goal = goalFor(date), total = totalOf(day);
  const videos = countedSessions(day).length;
  const gap = total > goal ? `, +${total - goal} !` : total < goal ? `, il en manque ${goal - total}` : '';
  const lines = [
    `${titleFor(date)} · ${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`,
    `💪 ${pushups(total)} (objectif ${goal}${gap})`,
    `⏱ ${duration(filmedTime(day))} en ${videos} vidéo${videos > 1 ? 's' : ''}`,
  ];
  if (day.adjustment) {
    lines.push(`✍️ Compteur corrigé à la main : ${day.adjustment > 0 ? '+' : '−'}${Math.abs(day.adjustment)}`);
  }
  return lines;
}

/** Le rappel de 20 h. Tout est décidé sur le téléphone : le serveur ne sait rien des pompes. */
export function reminder(day, friend) {
  const who = friend || 'Ton pote';
  const date = dateOf(day.key), goal = goalFor(date), done = totalOf(day);
  if (day.sentAt) {
    // iOS impose d'afficher quelque chose à chaque rappel reçu.
    return { title: 'C’est dans la boîte ✅', body: `${pushups(done)} envoyées. Tu peux aller dormir tranquille.` };
  }
  if (done >= goal) {
    return { title: 'Il manque juste l’envoi 📤', body: `Tes pompes sont faites, mais ${friend || 'ton pote'} n’a rien reçu. Sans vidéo, ça ne compte pas !` };
  }
  const left = pushups(goal - done);
  if (done > 0) {
    return { title: 'Tu ne vas pas t’arrêter là ?', body: `Encore ${left} et tu peux envoyer ta vidéo.` };
  }
  const all = [
    ['Tu as envie de perdre un resto ? 🍽️', `${left} à faire avant minuit. ${who} n’attend que ça.`],
    ['Tu n’as pas fait ta séance aujourd’hui', `${left}, une vidéo, et on n’en parle plus.`],
    [`${who} regarde déjà la carte 👀`, `Entrée, plat, dessert… à tes frais. Ou alors ${left}.`],
    ['Le sol se sent seul', `Il réclame ${left}. Va lui dire bonjour.`],
    ['Il est 20 h. Tes bras sont au courant ?', `Il te reste ${left} à faire ce soir.`],
    ['Une entrecôte pour la table 2, une !', `C’est toi qui paies si tu ne fais pas tes ${left}.`],
    ['On fait semblant de ne pas avoir vu l’heure ?', `${left} t’attendent. Minuit arrive vite.`],
    ['Ton canapé a gagné la manche 🛋️', `Pas encore le match. ${left} et tu renverses tout.`],
    [`${titleFor(date)} sur 365`, `Ce serait dommage de craquer maintenant pour ${left}.`],
    ['Ces rappels n’ont pas l’air de marcher…', `Prouve-moi le contraire : ${left} !`],
  ];
  const [title, body] = all[Math.abs(dayNumber(date)) % all.length];
  return { title, body };
}
