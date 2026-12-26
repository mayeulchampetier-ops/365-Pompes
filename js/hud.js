// Ce qui est dessiné dans la vidéo : compteur, chronomètre, squelette, résumé final.

export const BRAND = '#ff7329', DONE = '#5cdb78';
const FONT = 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif';

const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];
const JOINTS = [0, ...new Set(BONES.flat())];

/** `box` : où se trouve l'image de la caméra dans le canevas. L'image est en miroir. */
export function drawSkeleton(ctx, landmarks, box, color = BRAND) {
  const at = (i) => {
    const p = landmarks[i];
    return p && (p.visibility ?? 1) >= 0.5 ? [box.x + (1 - p.x) * box.width, box.y + p.y * box.height] : null;
  };
  const size = Math.min(box.width, box.height);
  ctx.lineCap = 'round';
  ctx.lineWidth = size / 90;
  ctx.strokeStyle = color;
  ctx.beginPath();
  for (const [a, b] of BONES) {
    const from = at(a), to = at(b);
    if (from && to) { ctx.moveTo(...from); ctx.lineTo(...to); }
  }
  ctx.stroke();
  ctx.fillStyle = '#fff';
  for (const i of JOINTS) {
    const p = at(i);
    if (p) { ctx.beginPath(); ctx.arc(...p, size / 85, 0, 7); ctx.fill(); }
  }
}

/** Un panneau de texte. `lines` : listes de morceaux { text, size, weight, color }. */
function panel(ctx, lines, { x, y, right = false, unit }) {
  const pad = 16 * unit, font = (p) => `${p.weight ?? 600} ${p.size * unit}px ${FONT}`;
  const rows = lines.map((parts) => {
    const widths = parts.map((p) => { ctx.font = font(p); return ctx.measureText(p.text).width; });
    return { parts, widths, width: widths.reduce((a, b) => a + b, 0), height: Math.max(...parts.map((p) => p.size)) * 1.16 * unit };
  });
  const width = Math.max(...rows.map((r) => r.width)) + 2 * pad;
  const height = rows.reduce((h, r) => h + r.height, 0) + 1.4 * pad;
  const left = right ? x - width : x;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.beginPath();
  ctx.roundRect(left, y, width, height, 18 * unit);
  ctx.fill();
  ctx.textBaseline = 'alphabetic';
  let base = y + 0.6 * pad;
  for (const row of rows) {
    let cx = right ? left + width - pad - row.width : left + pad;
    base += row.height;
    row.parts.forEach((p, i) => {
      ctx.font = font(p);
      ctx.fillStyle = p.color ?? '#fff';
      ctx.fillText(p.text, cx, base - 0.22 * row.height);
      cx += row.widths[i];
    });
  }
  return height;
}

export function drawHud(ctx, { width, height, title, time, count, goal }) {
  const unit = Math.min(width, height) / 540, margin = 22 * unit, left = goal - count, done = left <= 0;
  panel(ctx, [
    [{ text: String(count), size: 72, weight: 800, color: done ? DONE : '#fff' }, { text: `/${goal}`, size: 38, weight: 700, color: '#ddd' }],
    [{ text: left > 0 ? `reste ${left}` : left === 0 ? 'objectif atteint' : `+${-left} bonus`, size: 25, color: done ? DONE : BRAND }],
  ], { x: width - margin, y: margin * 1.6, right: true, unit });
  panel(ctx, [
    [{ text: title, size: 26, weight: 700 }],
    [{ text: time, size: 24, color: '#ddd' }],
  ], { x: margin, y: margin * 1.6, unit });
}

/** Le résumé affiché sur les dernières secondes. */
export function drawRecap(ctx, { width, height, lines }) {
  const unit = Math.min(width, height) / 540, margin = 22 * unit;
  const rows = lines.map((text, i) => [{ text, size: i ? 23 : 28, weight: i ? 600 : 800 }]);
  const tall = rows.reduce((h, [p]) => h + p.size * 1.16 * unit, 0) + 22 * unit;
  panel(ctx, rows, { x: margin, y: height - tall - margin * 1.6, unit });
}
