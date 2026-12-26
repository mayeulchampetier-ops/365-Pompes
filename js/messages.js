// Les textes envoyés à l'ami.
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
