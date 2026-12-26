// Enregistre une séance, demi-seconde par demi-seconde, directement sur le téléphone.
// Si l'app est coupée en plein effort, tout ce qui précède est déjà sauvé.
import { EDGE, KEY_INTERVAL, uselessUntil } from './plan.js';
import { dropDeltas, saveGop } from './store.js';
import { pickCodec } from './video.js';

export class Recorder {
  /** Durée filmée, en secondes. */
  duration = 0;
  config = null;
  error = null;

  #encoder; #gop = []; #lastKey = -Infinity; #saving = Promise.resolve(); #dropped = EDGE + 1;

  static async create(session, width, height) {
    const { config } = await pickCodec({ width, height, bitrate: 3_000_000, latencyMode: 'realtime' });
    return new Recorder(session, config);
  }

  constructor(session, config) {
    this.session = session;
    this.#encoder = new VideoEncoder({
      output: (chunk, meta) => this.#receive(chunk, meta),
      error: (error) => { this.error = error; },
    });
    this.#encoder.configure(config);
  }

  /** `time` : secondes depuis le début de la séance. */
  add(canvas, time) {
    // Téléphone débordé : mieux vaut sauter une image que prendre du retard.
    if (this.error || this.#encoder.state !== 'configured' || this.#encoder.encodeQueueSize > 4) return;
    const keyFrame = time - this.#lastKey >= KEY_INTERVAL - 0.01;
    if (keyFrame) this.#lastKey = time;
    const frame = new VideoFrame(canvas, { timestamp: Math.round(time * 1e6) });
    this.#encoder.encode(frame, { keyFrame });
    frame.close();
    this.duration = time + 1 / 30;
  }

  async finish() {
    if (this.#encoder.state === 'configured') {
      await this.#encoder.flush().catch((error) => { this.error ??= error; });
      if (this.#encoder.state !== 'closed') this.#encoder.close();
    }
    this.#store();
    await this.#saving;
  }

  #receive(chunk, meta) {
    const found = meta?.decoderConfig;
    if (found && !this.config) {
      const { codec, codedWidth, codedHeight, description } = found;
      this.config = { codec, codedWidth, codedHeight };
      if (description) this.config.description = copy(description);
    }
    if (chunk.type === 'key') this.#store();
    const data = new ArrayBuffer(chunk.byteLength);
    chunk.copyTo(data);
    this.#gop.push({ time: chunk.timestamp / 1e6, data });
  }

  #store() {
    if (!this.#gop.length) return;
    const frames = this.#gop, start = frames[0].time;
    this.#gop = [];
    this.#saving = this.#saving.then(() => saveGop(this.session, start, frames)).then(async () => {
      const until = uselessUntil(start);
      if (until <= this.#dropped + 5) return;
      await dropDeltas(this.session, this.#dropped, until);
      this.#dropped = until;
    }).catch((error) => { this.error ??= error; });
  }
}

function copy(buffer) {
  const view = ArrayBuffer.isView(buffer) ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength) : new Uint8Array(buffer);
  return view.slice().buffer;
}
