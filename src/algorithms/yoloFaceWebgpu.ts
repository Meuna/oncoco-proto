import type { YoloFaceResult } from './yoloFace.processor';
import type { AlgorithmEntry } from './types';
import { yoloFace } from './yoloFace';

/**
 * Same model, input size, params and renderer as `yoloFace`, inferred with ONNX Runtime's
 * WebGPU execution provider. Fails to load (no CPU fallback) when WebGPU isn't available,
 * so the two entries stay comparable in the perf overlay.
 */
export const yoloFaceWebgpu: AlgorithmEntry<YoloFaceResult> = {
  ...yoloFace,
  id: 'yolo-face-webgpu',
  label: 'Visages (YOLO11n, WebGPU)',
  backend: 'webgpu',
  createProcessor: async () => new (await import('./yoloFace.processor')).YoloFaceProcessor('webgpu'),
};
