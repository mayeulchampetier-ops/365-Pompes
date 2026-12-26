import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/challenge.js';
import * as m from '../js/messages.js';
import * as p from '../js/plan.js';

const session = (count, duration = 60) => ({ id: 'x', startedAt: 0, duration, count });
const day = (key, sessions, extra = {}) => ({ ...c.newDay(key), sessions, ...extra });

test('objectif du jour', () => {
  assert.equal(c.goalFor(new Date(2026, 11, 26)), 10);
  assert.equal(m.titleFor(new Date(2026, 11, 26)), 'J-6 · Échauffement');
  for (let n = 1; n <= 365; n++) {
    assert.equal(c.goalFor(new Date(2027, 0, n, 0, 0)), n);
    assert.equal(c.goalFor(new Date(2027, 0, n, 23, 59)), n);
  }
  assert.equal(c.keyOf(new Date(2027, 11, 31)), '2027-12-31');
  assert.ok(c.isFinished(new Date(2028, 0, 1)));
  assert.equal(c.keyOf(c.addDays(new Date(2027, 2, 28), 1)), '2027-03-29');
});
test('bilan', () => {
  const days = {};
  for (const [n, total] of [[1, 1], [2, 5], [3, 2], [4, 4], [5, 5]]) {
    const key = c.keyOf(new Date(2027, 0, n));
    days[key] = day(key, [session(total)]);
  }
  assert.deepEqual(c.statsOf(days, new Date(2027, 0, 6)), { total: 17, done: 4, missed: 1, streak: 2 });
});
test('résumé sous la vidéo', () => {
  assert.equal(m.captionLines(day('2027-02-14', [session(45, 180)])).join('\n'),
    'Jour 45 · 14 février\n💪 45 pompes (objectif 45)\n⏱ 3 min en 1 vidéo');
  assert.equal(m.captionLines(day('2027-02-14', [session(20, 360), session(0, 99), session(27, 360)])).join('\n'),
    'Jour 45 · 14 février\n💪 47 pompes (objectif 45, +2 !)\n⏱ 12 min en 2 vidéos');
  assert.match(m.captionLines(day('2027-02-14', [session(40, 30)], { adjustment: 1 })).join('\n'), /manque 4\)\n⏱ 30 s en 1 vidéo\n✍️ .*\+1$/);
  assert.equal(m.duration(3900), '1 h 05');
  assert.equal(m.clock(754), '12:34');
});
test('rappels', () => {
  const body = (sessions, extra) => m.reminder(day('2027-02-14', sessions, extra), 'Paul').body;
  assert.match(body([]), /45 pompes/);
  assert.match(body([session(30)]), /15 pompes/);
  assert.match(body([session(50)]), /Paul n’a rien reçu/);
  assert.match(body([session(50)], { sentAt: 1 }), /50 pompes envoyées/);
});
test('montage : durée, bords en vitesse normale, fluidité', () => {
  for (const total of [5, 52, 89, 90, 91, 120, 200, 359, 361, 600, 1800, 3600]) {
    // Ce que garde l'enregistreur : tout, sauf les images intermédiaires du milieu des longues séances.
    const frames = [], useless = p.uselessUntil(total);
    for (let i = 0; i < total * 30; i++) {
      const time = i / 30, key = i % 15 === 0;
      if (key || time < p.EDGE + 1 || time > useless) frames.push({ time, key });
    }
    const picked = p.pickFrames(frames, total), end = p.outputDuration(total);
    assert.ok(end < 90 && picked.at(-1).out < end, `${total}`);
    const gaps = picked.slice(1).map((f, i) => f.out - picked[i].out);
    assert.ok(Math.max(...gaps) < 0.1, `${total} s : trou de ${Math.max(...gaps)}`);
    assert.ok(Math.min(...gaps) > 0.02, `${total}`);
    if (total <= 90) continue;
    for (const [a, b] of [[0, 20], [end - 20, end]]) {
      const side = picked.filter((f) => f.out >= a && f.out < b);
      assert.ok(side.length > 590, `${total} : ${side.length} images sur 20 s`);
      const real = frames[side.at(-1).index].time - frames[side[0].index].time;
      assert.ok(Math.abs(real - 20) < 0.15, `${total} : ${real}`);
    }
  }
});
