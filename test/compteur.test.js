import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PushupCounter } from '../js/counter.js';
import { Simulator } from './simulateur.js';

function count(frames) {
  const counter = new PushupCounter();
  for (const [pose, t] of frames) counter.process(pose, 9 / 16, t);
  return counter.count;
}

test('compte de face et de profil, coudes écartés ou serrés', () => {
  for (const view of ['front', 'side']) for (const elbows of ['flared', 'tucked'])
    for (const period of [0.9, 1.6, 4]) for (const distance of [1.1, 1.6, 2.2]) {
      const sim = new Simulator({ view, elbows, distance });
      assert.equal(count(sim.reps(20, { period })), 20, `${view} ${elbows} ${period}s ${distance}m`);
    }
});
test('résiste au bruit et aux points perdus', () => {
  for (let seed = 1; seed <= 20; seed++)
    assert.equal(count(new Simulator({ noise: 0.012, dropout: 0.15, seed }).reps(30)), 30, `tirage ${seed}`);
});
test('compte sans voir les jambes, et à 8 images par seconde', () => {
  assert.equal(count(new Simulator({ hiddenLegs: true }).reps(15)), 15);
  assert.equal(count(new Simulator({ fps: 8 }).reps(15, { period: 1.2 })), 15);
});
test('repos en planche entre les pompes', () => {
  const sim = new Simulator();
  assert.equal(count([...sim.reps(5), ...sim.frames(40, 8, () => sim.pushup(1)), ...sim.reps(5, { from: 48 })]), 10);
});
test('rester allongé puis se relever ne compte pas', () => {
  const sim = new Simulator();
  assert.equal(count([...sim.frames(2, 0, () => sim.pushup(1)), ...sim.frames(30, 2, () => sim.pushup(0)),
    ...sim.frames(2, 32, () => sim.pushup(1))]), 0);
});
test('refuse les demi-pompes et les mouvements debout', () => {
  const sim = new Simulator(), wave = (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t / 1.5);
  assert.equal(count(sim.reps(10, { depth: 0.3 })), 0);
  assert.equal(count(sim.frames(30, 0, () => sim.standing())), 0, 'immobile');
  assert.equal(count(sim.frames(30, 0, (t) => sim.standing({ crouch: wave(t) }))), 0, 'squats');
  assert.equal(count(sim.frames(30, 0, (t) => sim.standing({ raise: wave(t) }))), 0, 'bras levés');
});
test('personne à l’image', () => {
  const counter = new PushupCounter();
  for (let i = 0; i < 30; i++) assert.equal(counter.process(null, 9 / 16, i / 15), false);
  assert.equal(counter.status, 'nobody');
});

// Points relevés par le modèle sur de vraies vidéos, et sur un personnage 3D filmé comme par un iPhone au sol.
function replay(file, tuning, settling = false) {
  const { fps, aspect, points, images } = JSON.parse(readFileSync(new URL(`./donnees/${file}`, import.meta.url)));
  const counter = new PushupCounter(tuning);
  const poses = images.map((flat) => {
    const pose = flat && Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    if (flat) points.forEach((p, k) => { pose[p] = { x: flat[3 * k], y: flat[3 * k + 1], visibility: flat[3 * k + 2] }; });
    return pose;
  });
  const before = settling ? new Simulator().settling(poses.find(Boolean)) : [];
  [...before, ...poses].forEach((pose, i) => counter.process(pose, aspect, i / fps));
  return counter.count;
}

// Le nombre de pompes attendu est à la fin du nom du fichier.
for (const file of readdirSync(new URL('./donnees/', import.meta.url))) {
  test(`relevé : ${file}`, () => assert.equal(replay(file), Number(file.match(/(\d+)\.json$/)[1])));
}

test('pompes sur les genoux acceptées si on le demande', () => {
  assert.equal(replay('personnage-3d-sur-les-genoux-0.json', { refuseKnees: false }), 2);
});

test('les premières pompes comptent, juste après avoir touché l’écran et s’être mis en place', () => {
  for (const view of ['front', 'side']) for (const period of [1.2, 1.8, 3]) {
    const sim = new Simulator({ view }), reps = sim.reps(12, { period }).map(([pose]) => pose);
    const frames = [...sim.settling(sim.pushup(1)), ...reps].map((pose, i) => [pose, i / 15]);
    assert.equal(count(frames), 12, `${view} ${period}s`);
  }
  assert.equal(replay('pompes-de-face-11.json', {}, true), 11);
  assert.equal(replay('pompes-de-profil-3.json', {}, true), 3);
});
test('se mettre en place sans faire de pompe ne compte pas', () => {
  const sim = new Simulator(), frames = sim.settling(sim.pushup(1));
  assert.equal(count(frames.map((pose, i) => [pose, i / 15])), 0);
});
