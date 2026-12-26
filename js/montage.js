// Assemble la vidéo de la journée : 1 min 30 au plus, 20 s normales à chaque bout.
import { ArrayBufferTarget, Muxer } from '../vendor/mp4-muxer.mjs';
import { countAt, countedSessions, dateOf, goalFor } from './challenge.js';
import { drawHud, drawRecap } from './hud.js';
import { captionLines, clock, titleFor } from './messages.js';
import { outputDuration, pickFrames } from './plan.js';
import { listGops, loadGop } from './store.js';
import { EDITED, pause, pickCodec, videoSize } from './video.js';

/** Au plus 7 Mo environ pour 1 min 30. */
const BITRATE = 600_000;
const RECAP = 4;

export class Cancelled extends Error {}

/** Renvoie le fichier MP4 (ArrayBuffer). */
export async function makeVideo(day, { onProgress = () => {}, signal } = {}) {
  // 1. Toutes les images disponibles de la journée, séances mises bout à bout.
  const frames = [], sessions = [], starts = [];
  let total = 0;
  for (const session of countedSessions(day)) {
    const gops = session.config ? await listGops(session.id) : [];
    if (!gops.length) continue;
    const s = sessions.push(session) - 1;
    starts.push(total);
    for (const { start, times } of gops) times.forEach((t, i) => frames.push({ time: total + t, key: i === 0, s, start, i }));
    total = frames.at(-1).time + 1 / 30;
  }
  if (!frames.length) throw new Error('Aucune vidéo n’a été trouvée pour cette journée.');

  // 2. Celles qu'on montre, regroupées par demi-seconde filmée.
  const picked = pickFrames(frames, total), end = outputDuration(total);
  const groups = [];
  picked.forEach(({ index, out }, n) => {
    const { s, start, i, time } = frames[index];
    const next = picked[n + 1]?.out ?? end;
    let group = groups.at(-1);
    if (!group || group.s !== s || group.start !== start) groups.push(group = { s, start, wanted: new Map() });
    group.wanted.set(i, { session: sessions[s], time, local: time - starts[s], out, length: Math.max(0.001, next - out) });
  });

  // 3. Décoder, dessiner, encoder.
  const { width, height } = videoSize(sessions[0].config.codedWidth, sessions[0].config.codedHeight, EDITED);
  const { name, config } = await pickCodec({ width, height, bitrate: BITRATE, latencyMode: 'quality' });
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: name, width, height }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
  let failure = null, lastKey = -Infinity;
  const fail = (error) => { failure ??= error; };
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      try { muxer.addVideoChunk(chunk, meta); } catch (error) { fail(error); }
    },
    error: fail,
  });
  encoder.configure(config);

  const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  const date = dateOf(day.key), title = titleFor(date), goal = goalFor(date);
  const recap = captionLines(day), waiting = new Map();
  const decoder = new VideoDecoder({
    error: fail,
    output(frame) {
      const target = waiting.get(frame.timestamp);
      waiting.delete(frame.timestamp);
      try {
        if (!target || failure) return;
        const scale = Math.min(width / frame.displayWidth, height / frame.displayHeight);
        const w = frame.displayWidth * scale, h = frame.displayHeight * scale;
        if (w < width - 1 || h < height - 1) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height); }
        ctx.drawImage(frame, (width - w) / 2, (height - h) / 2, w, h);
        // Les séances filmées avant cette version ont déjà leur texte dans l'image.
        if (target.session.marks) {
          drawHud(ctx, { width, height, title, goal, time: clock(target.time), count: countAt(target.session, target.local) });
        }
        if (target.out >= end - RECAP) drawRecap(ctx, { width, height, lines: recap });
        const result = new VideoFrame(canvas, { timestamp: Math.round(target.out * 1e6), duration: Math.round(target.length * 1e6) });
        const keyFrame = target.out - lastKey >= 2;
        if (keyFrame) lastKey = target.out;
        encoder.encode(result, { keyFrame });
        result.close();
        onProgress(target.out / end);
      } catch (error) {
        fail(error);
      } finally {
        frame.close();
      }
    },
  });

  try {
    let current = -1, stamp = 0;
    for (const { s, start, wanted } of groups) {
      if (s !== current) {
        if (current >= 0) await decoder.flush();
        decoder.configure({ ...sessions[s].config, optimizeForLatency: true });
        current = s;
      }
      const last = Math.max(...wanted.keys());
      const data = await loadGop(sessions[s].id, start, last > 0);
      for (let i = 0; i <= Math.min(last, data.length - 1); i++) {
        // L'horodatage sert seulement à reconnaître l'image à la sortie du décodeur.
        stamp += 1000;
        if (wanted.has(i)) waiting.set(stamp, wanted.get(i));
        decoder.decode(new EncodedVideoChunk({ type: i ? 'delta' : 'key', timestamp: stamp, data: data[i] }));
      }
      while (!failure && (decoder.decodeQueueSize > 12 || encoder.encodeQueueSize > 6)) {
        if (signal?.aborted) throw new Cancelled();
        await pause(4);
      }
      if (failure) throw failure;
      if (signal?.aborted) throw new Cancelled();
    }
    await decoder.flush();
    await encoder.flush();
    if (failure) throw failure;
    muxer.finalize();
    return muxer.target.buffer;
  } finally {
    if (decoder.state !== 'closed') decoder.close();
    if (encoder.state !== 'closed') encoder.close();
  }
}
