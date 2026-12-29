// Compte les pompes à partir du squelette détecté sur chaque image.
//
// Principe : pendant une pompe, les épaules descendent puis remontent alors que les mains ne
// bougent pas du sol. C'est vrai de face comme de profil, coudes écartés ou serrés. Toutes les
// distances sont rapportées à la longueur du bras vue à l'image : l'éloignement ne change rien.
//
// Tout se mesure à partir du moment où les mains sont posées. Avant, on vient de toucher l'écran,
// donc le bras paraît immense, puis on descend au sol, ce qui ressemble au début d'une pompe.

/** Réglages, en longueurs de bras sauf mention contraire. */
export const TUNING = {
  visibility: 0.5,     // certitude minimale d'un point pour s'en servir
  drop: 0.26,          // descente minimale des épaules
  rise: 0.75,          // part de la descente à remonter pour valider
  handDrift: 0.25,     // écart moyen toléré des mains à leur position habituelle
  moved: 0.6,          // au-delà, la main a changé de place : tout ce qui précède est oublié
  memory: 12,          // secondes d'images gardées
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

const lengthOf = (a) => (a.elbow ? dist(a.shoulder, a.elbow) + dist(a.elbow, a.hand) : 0);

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

  #rep; #arm; #trail; #repEnd; #points; #lastTime; #lastHands; #legs; #refused = -Infinity;

  #reset() {
    this.#rep = null;
    this.#arm = 0;
    this.#trail = [];
    this.#repEnd = -Infinity;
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
    if (!(this.#arm || arms.some((a) => a.elbow)) || time - this.#lastHands > 2) {
      this.#rep = null;
      this.status = 'noHands';
      return false;
    }

    if (this.#replant(time, arms)) {
      // Les mains viennent de se poser : on relit seulement les images depuis ce moment.
      this.#rep = null;
      this.#legs = [];
      for (const past of this.#trail) if (past.time > this.#repEnd) this.#step(past);
    }
    const now = { time, dt, shoulderY, arms, landmarks };
    this.#trail.push(now);
    this.#measureArm();
    const counted = this.#step(now);
    if (counted) this.#repEnd = time;
    const rep = this.#rep;
    this.status = time - this.#refused < t.kneesNotice ? 'knees' : rep.downSince === null ? 'up' : 'down';
    if (counted) this.count++;
    return counted;
  }

  /** Oublie les images d'avant le dernier déplacement des mains. Renvoie true s'il y en avait. */
  #replant(time, arms) {
    const trail = this.#trail;
    while (trail.length && time - trail[0].time > this.t.memory) trail.shift();
    if (!arms.length || !trail.length) return false;
    // Taille du corps et place des mains en ce moment, sur les dernières 0,7 seconde. La largeur des
    // épaules sert de repère quand les bras, pliés vers la caméra ou à moitié hors cadre, paraissent courts.
    const recent = trail.filter((s) => time - s.time < 0.7).flatMap((s) => s.arms).concat(arms);
    const [left, right] = [this.#points[11], this.#points[12]];
    const size = Math.max(...recent.map(lengthOf), left && right ? 1.3 * dist(left, right) : 0);
    if (!size) return false;
    const home = {};
    for (const { id } of arms) {
      const path = recent.filter((a) => a.id === id).map((a) => a.hand);
      home[id] = { x: median(path.map((h) => h.x)), y: median(path.map((h) => h.y)) };
    }
    // Cinq images de suite ailleurs : quelques images mal détectées ne suffisent pas.
    for (let i = trail.length - 1, away = 0; i >= 0; i--) {
      const known = trail[i].arms.filter((a) => home[a.id]);
      if (!known.length) continue;
      away = known.every((a) => dist(a.hand, home[a.id]) > this.t.moved * size) ? away + 1 : 0;
      if (away === 5) {
        trail.splice(0, i + 5);
        this.#measureArm();
        return true;
      }
    }
    return false;
  }

  /** Le bras paraît plus court quand il pointe vers la caméra : on retient sa longueur maximale. */
  #measureArm() {
    this.#arm = Math.max(0, ...this.#trail.flatMap((s) => s.arms).map(lengthOf)) || this.#arm;
  }

  /** Avance d'une image dans la pompe en cours. Renvoie true si elle vient de se terminer. */
  #step({ time, dt, shoulderY, arms, landmarks }) {
    const t = this.t;
    const fresh = () => ({
      start: time, top: shoulderY, bottom: shoulderY, downSince: null, hands: {},
      frames: 0, withHands: 0, minElbow: 180, minHeight: 1, torso: 0,
    });
    let rep = this.#rep ?? fresh();
    if (rep.downSince === null) {
      rep.top -= t.topLeak * this.#arm * dt;
      if (shoulderY >= rep.top) rep = fresh();
    }
    this.#observe(rep, arms, shoulderY, time);
    this.#observeLegs(landmarks, arms, shoulderY, time, rep.downSince === null ? 0.6 : 0.85);

    let counted = false;
    if (rep.downSince !== null) {
      if (rep.bottomAt === time || shoulderY > rep.peak) rep.peak = shoulderY;
      const swing = t.drop * this.#arm;
      if (time - rep.downSince > t.maxRep) {
        rep = fresh(); // allongé trop longtemps : on repart de zéro
      } else if (shoulderY >= rep.bottom + t.rise * (rep.top - rep.bottom)) {
        counted = this.#finish(rep, time);
        rep = fresh();
      } else if (rep.peak - rep.bottom >= swing && rep.peak - shoulderY >= swing) {
        // Remonté puis déjà redescendu, sans revenir au point de départ : on était parti de plus haut,
        // en se mettant en position. La pompe est faite, et la suivante est commencée.
        // Les jambes se jugent bras tendus, donc en haut de cette pompe, pas pendant la mise en place.
        this.#legs = this.#legs.filter((l) => l.time > rep.bottomAt);
        counted = this.#finish(rep, time);
        rep = { ...fresh(), top: rep.peak, downSince: time, bottomAt: time, peak: shoulderY };
      }
    } else if (shoulderY <= rep.top - t.drop * this.#arm) {
      rep.downSince = time;
      rep.peak = shoulderY;
    }
    this.#rep = rep;
    return counted;
  }

  /** Vraie pompe ? Retient aussi le refus d'une pompe sur les genoux. */
  #finish(rep, time) {
    if (!this.#isPushup(rep, time)) return false;
    const refused = this.t.refuseKnees && this.#onKnees();
    this.#refused = refused ? time : -Infinity;
    return !refused;
  }

  /** Lisse les points, renvoie la hauteur des épaules (vers le haut). */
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
    return mean([next[11], next[12]].filter(Boolean).map((p) => p.y));
  }

  /** Un coude écarté peut sortir du cadre en bas de la pompe : la main suffit. */
  #arms() {
    const p = this.#points;
    return ARMS.filter(([s, , h]) => p[s] && p[h])
      .map(([s, e, h]) => ({ id: h, shoulder: p[s], elbow: p[e], hand: p[h] }));
  }

  #observe(rep, arms, shoulderY, time) {
    rep.frames++;
    if (arms.length) rep.withHands++;
    for (const { id, shoulder, elbow, hand } of arms) {
      (rep.hands[id] ??= []).push(hand);
      if (elbow) rep.minElbow = Math.min(rep.minElbow, angle(shoulder, elbow, hand));
      rep.minHeight = Math.min(rep.minHeight, (shoulder.y - hand.y) / this.#arm);
    }
    if (shoulderY <= rep.bottom) {
      rep.bottom = shoulderY;
      rep.bottomAt = time;
      const hips = HIPS.map((i) => this.#points[i]).filter(Boolean).map((p) => p.y);
      rep.torso = hips.length ? (shoulderY - mean(hips)) / this.#arm : 0;
    }
  }

  /** Bras tendus, retient la hauteur des genoux et des hanches. De face, les jambes sont à moitié
   *  cachées : le modèle en est peu sûr mais les place bien, sa certitude n'est donc pas exigée. */
  #observeLegs(landmarks, arms, shoulderY, time, straight) {
    if (!arms.length) return;
    const hands = mean(arms.map((a) => a.hand.y)), unit = shoulderY - hands;
    if (unit < straight * this.#arm) return;
    const height = (ids) => mean(ids.map((i) => 1 - landmarks[i].y - hands)) / unit;
    if (KNEES.some((i) => !(landmarks[i]?.y > 0 && landmarks[i].y < 1))) return;
    this.#legs.push({ time, knees: height(KNEES), hips: height(HIPS) });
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
