// La caméra selfie : affiche, repère le corps, compte et enregistre en même temps.
import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { PushupCounter } from './counter.js';
import { drawHud, drawSkeleton } from './hud.js';
import { clock } from './messages.js';
import { Recorder } from './recorder.js';
import { pause, videoSize } from './video.js';

const VENDOR = new URL('../vendor/mediapipe/', import.meta.url).href;
/** 15 analyses par seconde suffisent pour compter et ménagent la batterie. */
const ANALYSIS_INTERVAL = 60;

export class Camera {
  /** Appelées à chaque pompe, et à chaque changement de ce que la caméra voit. */
  onRep = () => {};
  onStatus = () => {};
  /** 'nobody' | 'noHands' | 'up' | 'down', ou null tant que l'analyse n'est pas prête. */
  status = null;
  /** 'full' : tout. 'slow' : analyse ralentie, pendant un montage. 'off' : rien, écran masqué. */
  pace = 'full';

  #video; #overlay; #model; #stream; #counter = new PushupCounter();
  #pose = null; #lastAnalysis = -Infinity; #session = null;
  #canvas = document.createElement('canvas');

  constructor(video, overlay) {
    this.#video = video;
    this.#overlay = overlay;
  }

  async open() {
    await this.#openStream();
    this.#loop();
    await this.#loadModel();
  }

  async #openStream() {
    this.#stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    this.#video.srcObject = this.#stream;
    await this.#video.play();
  }

  async #loadModel() {
    const files = { wasmLoaderPath: `${VENDOR}vision_wasm_internal.js`, wasmBinaryPath: `${VENDOR}vision_wasm_internal.wasm` };
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: `${VENDOR}pose_landmarker_lite.task`, delegate }, runningMode: 'VIDEO', numPoses: 1,
    });
    this.#model = await PoseLandmarker.createFromOptions(files, options('GPU'))
      .catch(() => PoseLandmarker.createFromOptions(files, options('CPU')));
  }

  /** Au retour dans l'app, iOS a parfois coupé la caméra, ou un autre onglet l'a prise. */
  async wake() {
    const track = this.#stream?.getVideoTracks()[0];
    if (track?.muted) await pause(1000);
    if (track?.readyState !== 'live' || track.muted) {
      track?.stop();
      await this.#openStream();
    } else if (this.#video.paused) {
      await this.#video.play();
    }
  }

  /** `info` : { title, goal, count, before, skeleton }, incrusté dans la vidéo. */
  async start(id, info) {
    const { width, height } = videoSize(this.#video.videoWidth, this.#video.videoHeight);
    Object.assign(this.#canvas, { width, height });
    const recorder = await Recorder.create(id, width, height);
    this.#counter = new PushupCounter();
    this.#session = { recorder, info, origin: null };
    return recorder;
  }

  async stop() {
    const session = this.#session;
    this.#session = null;
    await session?.recorder.finish();
  }

  #loop() {
    const next = () => (this.#video.requestVideoFrameCallback
      ? this.#video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame));
    const frame = () => {
      next();
      if (this.#video.videoWidth && !document.hidden && this.pace !== 'off') this.#frame(performance.now());
    };
    next();
  }

  #frame(now) {
    if (this.#model && now - this.#lastAnalysis >= (this.pace === 'slow' ? 5 : 1) * ANALYSIS_INTERVAL) {
      this.#lastAnalysis = now;
      this.#analyse(now);
    }
    if (this.#session) this.#record(now);
  }

  #analyse(now) {
    const video = this.#video;
    this.#pose = this.#model.detectForVideo(video, now).landmarks[0] ?? null;
    const counted = this.#counter.process(this.#pose, video.videoWidth / video.videoHeight, now / 1000);
    if (this.#counter.status !== this.status) this.onStatus(this.status = this.#counter.status);
    if (counted && this.#session) {
      this.#session.info.count++;
      this.onRep();
    }
    this.#drawOverlay();
  }

  /** Le squelette à l'écran, avec le même recadrage que la vidéo (object-fit: cover). */
  #drawOverlay() {
    const canvas = this.#overlay, ratio = Math.min(2, devicePixelRatio);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    if (!this.#pose) return;
    const scale = Math.max(width / this.#video.videoWidth, height / this.#video.videoHeight);
    const w = this.#video.videoWidth * scale, h = this.#video.videoHeight * scale;
    const followed = this.status === 'up' || this.status === 'down';
    drawSkeleton(ctx, this.#pose, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h }, followed ? undefined : 'rgba(255,255,255,.45)');
  }

  #record(now) {
    const { recorder, info } = this.#session, { width, height } = this.#canvas;
    this.#session.origin ??= now;
    const time = (now - this.#session.origin) / 1000;
    const ctx = this.#canvas.getContext('2d', { alpha: false });
    // Si le téléphone est tourné en pleine séance, l'image garde ses proportions, avec des bandes noires.
    const { videoWidth, videoHeight } = this.#video, scale = Math.min(width / videoWidth, height / videoHeight);
    const box = { width: videoWidth * scale, height: videoHeight * scale };
    box.x = (width - box.width) / 2;
    box.y = (height - box.height) / 2;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    // En miroir, comme à l'écran.
    ctx.setTransform(-1, 0, 0, 1, width, 0);
    ctx.drawImage(this.#video, box.x, box.y, box.width, box.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (info.skeleton && this.#pose) drawSkeleton(ctx, this.#pose, box);
    drawHud(ctx, { width, height, title: info.title, time: clock(info.before + time), count: info.count, goal: info.goal });
    recorder.add(this.#canvas, time);
  }
}
