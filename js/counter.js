// Compte les pompes à partir du squelette détecté sur chaque image.
//
// Principe : pendant une pompe, les épaules descendent puis remontent alors que les mains ne
// bougent pas du sol. C'est vrai de face comme de profil, coudes écartés ou serrés. Toutes les
// distances sont rapportées à la longueur du bras vue à l'image : l'éloignement ne change rien.

/** Réglages, en longueurs de bras sauf mention contraire. */
export const TUNING = {
  visibility: 0.5,     // certitude minimale d'un point pour s'en servir
  drop: 0.28,          // descente minimale des épaules
  rise: 0.75,          // part de la descente à remonter pour valider
  handDrift: 0.25,     // écart moyen toléré des mains à leur position habituelle
  uprightTorso: 0.6,   // hauteur épaules-hanches d'une personne debout ou à genoux
  bentElbow: 125,      // degrés : preuve de flexion par l'angle du coude…
  lowShoulders: 0.65,  // …ou par la hauteur des épaules au-dessus des mains
  topLeak: 0.05,       // par seconde : oubli du point haut, si on recule un peu
  minRep: 0.35,        // secondes
  maxRep: 12,
  smoothing: 0.06,
  lostAfter: 1,
  handsVisible: 0.3,   // part des images de la pompe où une main doit être vue
  refuseKnees: true,   // ne pas compter les pompes sur les genoux
  lowLegs: 0.56,       // hauteur genoux + hanches au-dessus des mains, bras tendus, 1 étant les épaules :
                       // 0,92 au moins dans les vraies vidéos de pompes, 0 à 0,5 le plus souvent à genoux
  legSamples: 12,      // dernières images prises en compte
  kneesNotice: 3,      // secondes d'affichage de l'avertissement
};

// Numéros des points du modèle MediaPipe Pose.
const NOSE = 0, HIPS = [23, 24], KNEES = [25, 26];
const ARMS = [[11, 13, 15], [12, 14, 16]];
const USED = [NOSE, ...HIPS, ...ARMS.flat()];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

function angle(a, b, c) {
  const u = { x: a.x - b.x, y: a.y - b.y }, v = { x: c.x - b.x, y: c.y - b.y };
  const norm = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
  if (!norm) return 180;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / norm))) * 180 / Math.PI;
}

export class PushupCounter {
  count = 0;
  /** 'nobody' | 'noHands' | 'knees' | 'up' | 'down'. 'knees' : la dernière pompe a été refusée. */
  status = 'nobody';

  constructor(tuning = {}) {
    this.t = { ...TUNING, ...tuning };
    this.#reset();
  }

  #rep; #arm; #points; #lastTime; #lastHands; #legs; #refused = -Infinity;

  #reset() {
    this.#rep = null;
    this.#arm = 0;
    this.#points = {};
    this.#lastTime = null;
    this.#lastHands = -Infinity;
    this.#legs = [];
  }

  /**
   * `landmarks` : 33 points { x, y, visibility }, de 0 à 1, origine en haut à gauche, ou null.
   * `aspect` : largeur / hauteur de l'image. `time` : secondes.
   * Renvoie true quand une pompe vient d'être terminée.
   */
  process(landmarks, aspect, time) {
    const t = this.t;
    const dt = this.#lastTime === null ? 0 : Math.max(0, time - this.#lastTime);
    const shoulderY = landmarks ? this.#update(landmarks, aspect, dt) : null;
    if (shoulderY === null) {
      if (this.#lastTime !== null && time - this.#lastTime < t.lostAfter) return false;
      this.#reset();
      this.status = 'nobody';
      return false;
    }
    this.#lastTime = time;

    const arms = this.#arms();
    if (arms.length) this.#lastHands = time;
    if (!this.#arm || time - this.#lastHands > 2) {
      this.#rep = null;
      this.status = 'noHands';
      return false;
    }

    const fresh = () => ({
      start: time, top: shoulderY, bottom: shoulderY, downSince: null, hands: {},
      frames: 0, withHands: 0, minElbow: 180, minHeight: 1, torso: 0,
    });
    let rep = this.#rep ?? fresh();
    if (rep.downSince === null) {
      rep.top -= t.topLeak * this.#arm * dt;
      if (shoulderY >= rep.top) rep = fresh();
    }
    this.#observe(rep, arms, shoulderY);
    if (rep.downSince === null) this.#observeLegs(landmarks, arms, shoulderY);

    let counted = false;
    if (rep.downSince !== null) {
      if (time - rep.downSince > t.maxRep) {
        rep = fresh(); // allongé trop longtemps : on repart de zéro
      } else if (shoulderY >= rep.bottom + t.rise * (rep.top - rep.bottom)) {
        counted = this.#isPushup(rep, time);
        if (counted && t.refuseKnees && this.#onKnees()) {
          counted = false;
          this.#refused = time;
        } else if (counted) {
          this.#refused = -Infinity;
        }
        rep = fresh();
      }
    } else if (shoulderY <= rep.top - t.drop * this.#arm) {
      rep.downSince = time;
    }

    this.#rep = rep;
    this.status = time - this.#refused < t.kneesNotice ? 'knees' : rep.downSince === null ? 'up' : 'down';
    if (counted) this.count++;
    return counted;
  }

  /** Lisse les points, met à jour la longueur du bras, renvoie la hauteur des épaules (vers le haut). */
  #update(landmarks, aspect, dt) {
    const seen = (i) => landmarks[i] && (landmarks[i].visibility ?? 1) >= this.t.visibility;
    if (!seen(11) && !seen(12)) return null;
    const weight = 1 - Math.exp(-dt / this.t.smoothing);
    const next = {};
    for (const i of USED) {
      if (!seen(i)) continue;
      const p = { x: landmarks[i].x * aspect, y: 1 - landmarks[i].y }, old = this.#points[i];
      next[i] = old ? { x: old.x + weight * (p.x - old.x), y: old.y + weight * (p.y - old.y) } : p;
    }
    this.#points = next;

    // Le bras paraît plus court quand il pointe vers la caméra : on retient sa longueur maximale.
    const lengths = this.#arms().filter((a) => a.elbow).map((a) => dist(a.shoulder, a.elbow) + dist(a.elbow, a.hand));
    this.#arm = Math.max(0, ...lengths, this.#arm * Math.exp(-dt / 30));
    return mean([next[11], next[12]].filter(Boolean).map((p) => p.y));
  }

  /** Un coude écarté peut sortir du cadre en bas de la pompe : la main suffit. */
  #arms() {
    const p = this.#points;
    return ARMS.filter(([s, , h]) => p[s] && p[h])
      .map(([s, e, h]) => ({ id: h, shoulder: p[s], elbow: p[e], hand: p[h] }));
  }

  #observe(rep, arms, shoulderY) {
    rep.frames++;
    if (arms.length) rep.withHands++;
    for (const { id, shoulder, elbow, hand } of arms) {
      (rep.hands[id] ??= []).push(hand);
      if (elbow) rep.minElbow = Math.min(rep.minElbow, angle(shoulder, elbow, hand));
      rep.minHeight = Math.min(rep.minHeight, (shoulder.y - hand.y) / this.#arm);
    }
    if (shoulderY <= rep.bottom) {
      rep.bottom = shoulderY;
      const hips = HIPS.map((i) => this.#points[i]).filter(Boolean).map((p) => p.y);
      rep.torso = hips.length ? (shoulderY - mean(hips)) / this.#arm : 0;
    }
  }

  /** Bras tendus, retient la hauteur des genoux et des hanches. De face, les jambes sont à moitié
   *  cachées : le modèle en est peu sûr mais les place bien, sa certitude n'est donc pas exigée. */
  #observeLegs(landmarks, arms, shoulderY) {
    if (!arms.length) return;
    const hands = mean(arms.map((a) => a.hand.y)), unit = shoulderY - hands;
    if (unit < 0.6 * this.#arm) return;
    const height = (ids) => mean(ids.map((i) => 1 - landmarks[i].y - hands)) / unit;
    if (KNEES.some((i) => !(landmarks[i]?.y > 0 && landmarks[i].y < 1))) return;
    this.#legs.push({ knees: height(KNEES), hips: height(HIPS) });
    if (this.#legs.length > this.t.legSamples) this.#legs.shift();
  }

  /** Dans le doute, la pompe est acceptée. */
  #onKnees() {
    const legs = this.#legs;
    return legs.length >= 4
      && median(legs.map((l) => l.knees)) + median(legs.map((l) => l.hips)) < this.t.lowLegs;
  }

  /** Comparé à la position médiane : quelques images mal détectées ne faussent pas la mesure. */
  #handDrift(rep) {
    const drifts = Object.values(rep.hands).map((path) => {
      const home = { x: median(path.map((p) => p.x)), y: median(path.map((p) => p.y)) };
      return mean(path.map((p) => dist(p, home))) / this.#arm;
    });
    return drifts.length ? mean(drifts) : 0;
  }

  #isPushup(rep, time) {
    const t = this.t;
    return time - rep.start >= t.minRep
      && rep.withHands >= t.handsVisible * rep.frames
      && this.#handDrift(rep) <= t.handDrift
      && (rep.minElbow <= t.bentElbow || rep.minHeight <= t.lowShoulders)
      && rep.torso <= t.uprightTorso;
  }
}
