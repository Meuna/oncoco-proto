/// YOLO pre/post-processing (Ultralytics-style detection heads), pure TS: no ORT dependency.

/** Model input dimensions must be multiples of the largest stride. */
export const YOLO_STRIDE = 32;
/** Letterbox fill (114 gray), as in Ultralytics training. */
const PAD_VALUE = 114 / 255;

/** Floats per detection in `decodeYolo`'s output: x1, y1, x2, y2, score, class. */
export const DETECTION_STRIDE = 6;

/** Padded model input size for a `w`×`h` frame. */
export function yoloInputSize(w: number, h: number): { width: number; height: number } {
  return {
    width: Math.ceil(w / YOLO_STRIDE) * YOLO_STRIDE,
    height: Math.ceil(h / YOLO_STRIDE) * YOLO_STRIDE,
  };
}

/**
 * RGBA `img` → planar RGB in [0, 1] (NCHW, N = 1), padded right and bottom to `outW`×`outH`.
 * Padding only on those sides keeps output boxes in source pixels: no un-letterboxing needed.
 */
export function yoloPreprocess(img: ImageData, out: Float32Array, outW: number, outH: number): void {
  const { width: w, height: h, data: d } = img;
  const plane = outW * outH;
  out.fill(PAD_VALUE);
  const k = 1 / 255;
  for (let y = 0; y < h; y++) {
    let i = y * w * 4;
    let p = y * outW;
    for (let x = 0; x < w; x++, i += 4, p++) {
      out[p] = d[i]! * k;
      out[p + plane] = d[i + 1]! * k;
      out[p + 2 * plane] = d[i + 2]! * k;
    }
  }
}

/**
 * Decodes a raw `[1, 4 + classes, n]` output (channel-major: `out[c * n + i]`, boxes as
 * cx, cy, w, h; class scores already sigmoid-activated) and applies per-class greedy NMS.
 * Boxes are clipped to `w`×`h`. Returns `DETECTION_STRIDE`-float tuples, best score first.
 */
export function decodeYolo(
  out: Float32Array,
  classes: number,
  n: number,
  w: number,
  h: number,
  scoreThreshold: number,
  iouThreshold: number,
  maxDetections: number,
): Float32Array {
  const cand: { x1: number; y1: number; x2: number; y2: number; score: number; cls: number }[] = [];
  for (let i = 0; i < n; i++) {
    let score = 0;
    let cls = 0;
    for (let c = 0; c < classes; c++) {
      const s = out[(4 + c) * n + i]!;
      if (s > score) {
        score = s;
        cls = c;
      }
    }
    if (score < scoreThreshold) continue;
    const cx = out[i]!;
    const cy = out[n + i]!;
    const bw = out[2 * n + i]!;
    const bh = out[3 * n + i]!;
    cand.push({
      x1: Math.max(0, cx - bw / 2),
      y1: Math.max(0, cy - bh / 2),
      x2: Math.min(w, cx + bw / 2),
      y2: Math.min(h, cy + bh / 2),
      score,
      cls,
    });
  }
  cand.sort((a, b) => b.score - a.score);

  const kept: typeof cand = [];
  for (const c of cand) {
    if (kept.length >= maxDetections) break;
    let suppressed = false;
    for (const k of kept) {
      if (k.cls === c.cls && iou(k, c) > iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(c);
  }

  const res = new Float32Array(kept.length * DETECTION_STRIDE);
  kept.forEach((k, j) => res.set([k.x1, k.y1, k.x2, k.y2, k.score, k.cls], j * DETECTION_STRIDE));
  return res;
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function iou(a: Box, b: Box): number {
  const iw = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const ih = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (iw <= 0 || ih <= 0) return 0;
  const inter = iw * ih;
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return union > 0 ? inter / union : 0;
}
