// Les règles du défi : 1 pompe le 1er janvier 2027, une de plus chaque jour, 365 le 31 décembre.

export const YEAR = 2027;
export const LAST_DAY = 365;
/** Objectif des jours d'échauffement, avant le 1er janvier. */
export const WARMUP_GOAL = 10;

/** Numéro du jour dans le défi : 1 le 1er janvier, 0 ou moins avant. */
export function dayNumber(date) {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day - Date.UTC(YEAR, 0, 1)) / 864e5) + 1;
}

export const isWarmup = (date) => dayNumber(date) < 1;
export const isFinished = (date) => dayNumber(date) > LAST_DAY;

export function goalFor(date) {
  return isWarmup(date) ? WARMUP_GOAL : Math.min(dayNumber(date), LAST_DAY);
}

/** Identifiant d'une journée, à l'heure du téléphone : « 2027-02-14 ». */
export function keyOf(date) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function dateOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);

// --- Une journée ---------------------------------------------------------------------------
// { key, sessions: [{ id, startedAt, duration, count, config }], adjustment, sentAt }

export const newDay = (key) => ({ key, sessions: [], adjustment: 0, sentAt: null });

export const totalOf = (day) => Math.max(0, day.sessions.reduce((n, s) => n + s.count, 0) + day.adjustment);

/** Une séance sans pompe (lancée par erreur) ne compte pas, sauf si la journée n'a rien d'autre. */
export function countedSessions(day) {
  const useful = day.sessions.filter((s) => s.count > 0);
  return useful.length ? useful : day.sessions;
}

/** Le compteur affiché dans la vidéo après `time` secondes de cette séance. */
export const countAt = (session, time) => session.base + session.marks.filter((mark) => mark <= time).length;
export const filmedTime = (day) => countedSessions(day).reduce((t, s) => t + s.duration, 0);

/** Bilan depuis le 1er janvier. La journée en cours ne compte pas comme ratée. */
export function statsOf(days, now) {
  const stats = { total: 0, done: 0, missed: 0, streak: 0 };
  const today = dayNumber(now);
  for (let n = 1; n <= Math.min(today, LAST_DAY); n++) {
    const day = days[keyOf(new Date(YEAR, 0, n))];
    const total = day ? totalOf(day) : 0;
    stats.total += total;
    if (total >= n) {
      stats.done++;
      stats.streak++;
    } else if (n < today) {
      stats.missed++;
      stats.streak = 0;
    }
  }
  return stats;
}
