import type { YoloFaceResult } from './yoloFace.processor';
import type { AlgorithmEntry, CoordMapper, Renderer } from './types';

/** Same as `DETECTION_STRIDE` in `lib/yolo.ts` (kept out of the main bundle). */
const STRIDE = 6;
/** Count badge margin and padding, in CSS pixels. */
const BADGE_MARGIN = 8;
const BADGE_PAD = 6;

/** Face boxes over the video, colored red (low score) to green (high score), plus a count badge. */
class YoloFaceRenderer implements Renderer<YoloFaceResult> {
  draw({ boxes }: YoloFaceResult, ctx: CanvasRenderingContext2D, map: CoordMapper): void {
    const dpr = map.dpr;
    ctx.lineWidth = 3 * dpr;
    ctx.font = `${12 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const count = boxes.length / STRIDE;
    for (let i = 0; i < count; i++) {
      const o = i * STRIDE;
      const a = map.toScreen(boxes[o]!, boxes[o + 1]!);
      const b = map.toScreen(boxes[o + 2]!, boxes[o + 3]!);
      const score = boxes[o + 4]!;
      ctx.strokeStyle = `hsl(${Math.round(120 * score)} 100% 50%)`;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.fillText(score.toFixed(2), a.x, a.y - 3 * dpr);
    }

    const label = `${count} visage${count > 1 ? 's' : ''}`;
    ctx.font = `${13 * dpr}px ui-monospace, monospace`;
    ctx.textBaseline = 'middle';
    const pad = BADGE_PAD * dpr;
    const w = ctx.measureText(label).width + pad * 2;
    const h = 13 * dpr + pad * 2;
    const x = ctx.canvas.width - w - BADGE_MARGIN * dpr;
    const y = BADGE_MARGIN * dpr;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x + pad, y + h / 2);
  }
}

export const yoloFace: AlgorithmEntry<YoloFaceResult> = {
  id: 'yolo-face',
  label: 'Visages (YOLO11n)',
  // Portrait 320×569 → 320×576 model input: ~45 % of the cost of the usual 640×640.
  maxInputWidth: 320,
  backend: 'wasm',
  params: [
    { key: 'score', label: 'Score min.', type: 'range', min: 0.05, max: 0.95, step: 0.05, default: 0.4 },
    { key: 'iou', label: 'Seuil IoU (NMS)', type: 'range', min: 0.1, max: 0.9, step: 0.05, default: 0.45 },
  ],
  createProcessor: async () => new (await import('./yoloFace.processor')).YoloFaceProcessor(),
  createRenderer: () => new YoloFaceRenderer(),
};
