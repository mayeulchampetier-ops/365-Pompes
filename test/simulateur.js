// Fabrique des squelettes comme les verrait la caméra selfie : un corps en 3D devant un téléphone
// debout au sol, projeté dans l'image puis bruité.
const UPPER = 0.30, FORE = 0.27;
const SIDES = [[-1, 11, 13, 15, 23, 25, 27], [1, 12, 14, 16, 24, 26, 28]];

function random(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

export class Simulator {
  constructor({ view = 'front', elbows = 'flared', distance = 1.4, noise = 0.006, dropout = 0, hiddenLegs = false, fps = 15, seed = 42 } = {}) {
    Object.assign(this, { view, elbows, distance, noise, dropout, hiddenLegs, fps });
    this.uniform = random(seed);
  }
  gaussian() { return Math.sqrt(-2 * Math.log(Math.max(this.uniform(), 1e-12))) * Math.cos(2 * Math.PI * this.uniform()); }

  /** `h` : hauteur des épaules, de 1 (bras tendus) à 0 (poitrine au sol). */
  pushup(h) {
    const y = 0.14 + 0.4 * h, body = { 0: [0, y + 0.08, -0.16] };
    for (const [k, s, e, w, hip, knee, ankle] of SIDES) {
      body[s] = [0.19 * k, y, 0];
      body[w] = [0.26 * k, 0.02, 0];
      body[e] = elbow(body[s], body[w], this.elbows === 'flared' ? [k, 0, 0.3] : [0.2 * k, 0, 1]);
      body[hip] = [0.12 * k, 0.12 + 0.72 * (y - 0.1), 0.52];
      body[knee] = [0.12 * k, 0.1 + 0.4 * (y - 0.1), 0.95];
      body[ankle] = [0.12 * k, 0.1, 1.35];
    }
    return this.project(body, this.distance);
  }

  standing({ crouch = 0, raise = 0 } = {}) {
    const top = 1.45 - 0.5 * crouch, body = { 0: [0, top + 0.22, -0.05] };
    for (const [k, s, e, w, hip, knee, ankle] of SIDES) {
      body[s] = [0.19 * k, top, 0];
      body[e] = [0.22 * k, top - 0.29, 0];
      body[w] = [0.24 * k, top - 0.56 + 0.5 * raise, -0.1 * raise];
      body[hip] = [0.12 * k, top - 0.52, 0.1 * crouch];
      body[knee] = [0.14 * k, 0.48, -0.2 * crouch];
      body[ankle] = [0.14 * k, 0.08, 0];
    }
    return this.project(body, 2.4);
  }

  frames(duration, from, make) {
    return Array.from({ length: Math.floor(duration * this.fps) }, (_, i) => [make(i / this.fps), from + i / this.fps]);
  }
  reps(n, { period = 1.6, depth = 1, from = 0 } = {}) {
    return this.frames(n * period, from, (t) => this.pushup(1 - depth * (0.5 - 0.5 * Math.cos(2 * Math.PI * t / period))));
  }

  project(body, distance) {
    const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    for (const [i, p] of Object.entries(body)) {
      if (this.hiddenLegs && i >= 23) continue;
      const [x, z] = this.view === 'front' ? [p[0], p[2] + distance] : [p[2] - 0.3, p[0] + distance];
      const px = 0.5 + 0.8 * x / z / (9 / 16) + this.noise * this.gaussian();
      const py = 0.35 + 0.8 * (p[1] - 0.12) / z + this.noise * this.gaussian();
      const lost = this.uniform() < this.dropout;
      if (px >= 0 && px <= 1 && py >= 0 && py <= 1 && !lost) points[i] = { x: px, y: 1 - py, visibility: 0.9 };
    }
    return points;
  }
}

function elbow(s, w, bend) {
  const d = w.map((v, i) => v - s[i]), len = Math.min(Math.hypot(...d), UPPER + FORE), u = d.map((v) => v / len);
  const along = (UPPER ** 2 - FORE ** 2 + len ** 2) / (2 * len), out = Math.sqrt(Math.max(0, UPPER ** 2 - along ** 2));
  const dot = bend.reduce((a, v, i) => a + v * u[i], 0), n = bend.map((v, i) => v - dot * u[i]), norm = Math.hypot(...n);
  return s.map((v, i) => v + along * u[i] + out * n[i] / norm);
}
