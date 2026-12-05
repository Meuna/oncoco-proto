import type { InitContext } from '../types';

/**
 * Downloads `url` as bytes, reporting progress as `Téléchargement <what>… <n> Mo`.
 * `what` carries its French article, e.g. `d’OpenCV`, `du modèle`.
 * Content-Length is the compressed size when the server gzips: the ratio is clamped to 1.
 */
export async function fetchBytes(
  url: string,
  what: string,
  { signal, onProgress }: InitContext,
): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Téléchargement ${what} impossible (HTTP ${res.status})`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const mb = (loaded / 1e6).toFixed(1);
    onProgress(total ? Math.min(1, loaded / total) : null, `Téléchargement ${what}… ${mb} Mo`);
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return bytes;
}
