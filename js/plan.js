// Le montage : 20 s normales, le milieu accéléré, 20 s normales, 1 min 30 au maximum.

export const MAX_DURATION = 90;
export const EDGE = 20;
/** Une demi-seconde de marge : les arrondis ne doivent jamais faire dépasser 1 min 30. */
export const TARGET = MAX_DURATION - 0.5;
/** Écart entre deux images clés, les seules gardées au milieu des longues séances. */
export const KEY_INTERVAL = 0.5;
/** Au-delà de cette durée, l'accélération est assez forte pour se contenter des images clés. */
export const FULL_RATE_LIMIT = 360;
const FRAME = 1 / 30;

/** Morceaux de la journée (en secondes filmées, séances bout à bout) avec leur vitesse. */
export function regions(total) {
  if (total <= TARGET) return [{ from: 0, to: total, speed: 1, out: 0, keysOnly: false }];
  const speed = (total - 2 * EDGE) / (TARGET - 2 * EDGE);
  return [
    { from: 0, to: EDGE, speed: 1, out: 0, keysOnly: false },
    { from: EDGE, to: total - EDGE, speed, out: EDGE, keysOnly: total > FULL_RATE_LIMIT },
    { from: total - EDGE, to: total, speed: 1, out: TARGET - EDGE, keysOnly: false },
  ];
}

export const outputDuration = (total) => Math.min(total, TARGET);

/** Pendant l'enregistrement : jusqu'où les images intermédiaires sont devenues inutiles. */
export const uselessUntil = (elapsed) => (elapsed > FULL_RATE_LIMIT ? elapsed - EDGE - 2 * KEY_INTERVAL : 0);

/**
 * Choisit les images à montrer.
 * `frames` : toutes les images disponibles, dans l'ordre, { time, key }.
 * Renvoie { index, out } : quelle image, à quel instant de la vidéo finale.
 */
export function pickFrames(frames, total) {
  const picked = [];
  let i = 0, last = -Infinity;
  for (const r of regions(total)) {
    for (; i < frames.length && frames[i].time < r.to; i++) {
      if (r.keysOnly && !frames[i].key) continue;
      const out = r.out + Math.max(0, frames[i].time - r.from) / r.speed;
      if (out - last < FRAME * 0.75) continue;
      picked.push({ index: i, out });
      last = out;
    }
  }
  return picked;
}
