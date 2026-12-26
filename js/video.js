// Réglages d'encodage communs à l'enregistrement et au montage.

const CODECS = [
  { name: 'avc', codec: 'avc1.640028' },
  { name: 'avc', codec: 'avc1.4d0028' },
  { name: 'avc', codec: 'avc1.42e028' },
  { name: 'vp9', codec: 'vp09.00.31.08' }, // ordinateurs sans H.264
];

export const isSupported = () => 'VideoEncoder' in globalThis && 'VideoDecoder' in globalThis;

/** Le premier format que ce téléphone sait encoder. Renvoie { name, config }. */
export async function pickCodec({ width, height, bitrate, latencyMode }) {
  for (const { name, codec } of CODECS) {
    const config = { codec, width, height, bitrate, framerate: 30, latencyMode };
    const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({}));
    if (supported) return { name, config };
  }
  throw new Error('Ce téléphone ne sait pas enregistrer de vidéo dans le navigateur. Mets iOS à jour.');
}

export const pause = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** L'image est filmée en petit, pour une vidéo légère. */
export const FILMED = 480;
/** Le montage est plus grand, pour que le texte dessiné par-dessus reste net. */
export const EDITED = 1920;

/** Taille à la forme de l'image d'origine, avec `longest` points sur le grand côté. */
export function videoSize(width, height, longest) {
  const scale = longest / Math.max(width, height);
  const even = (n) => 2 * Math.round(n * scale / 2);
  return { width: even(width), height: even(height) };
}
