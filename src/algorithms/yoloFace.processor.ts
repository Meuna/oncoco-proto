import type { InferenceSession } from 'onnxruntime-web/wasm';
import { fetchBytes } from './lib/fetchBytes';
import { assertImageData } from './lib/imageOps';
import { loadOrt, type Ort, type OrtBackend } from './lib/onnx';
import { decodeYolo, yoloInputSize, yoloPreprocess } from './lib/yolo';
import type { FrameInput, InitContext, ParamValues, Processor } from './types';

/**
 * YOLO11n-face (akanametov/yolo-face, ONNX export by deepghs), ~10 MB fp32, dynamic input size.
 * Pinned to a commit so the file can't change under us. Hugging Face serves it with CORS.
 */
const MODEL_URL =
  'https://huggingface.co/deepghs/yolo-face/resolve/e3662574830c534dfcc9c3b7ea4d89272f8aae4e/yolov11n-face/model.onnx';
/** Single `face` class: output is `[1, 5, n]`. */
const CLASSES = 1;
const MAX_DETECTIONS = 32;

export interface YoloFaceResult {
  /** (x1, y1, x2, y2, score, class) tuples in source pixels, best score first (see `DETECTION_STRIDE`). */
  boxes: Float32Array;
}

/**
 * Face detection with a YOLO11n model on ONNX Runtime Web, either on the CPU (wasm, single
 * thread) or on the GPU (WebGPU execution provider), depending on the constructor argument.
 * The frame is padded right/bottom to a multiple of 32, never resized: the model has
 * dynamic H/W, so the processing width (`maxInputWidth`) sets the cost.
 */
export class YoloFaceProcessor implements Processor<YoloFaceResult> {
  private readonly backend: OrtBackend;
  /** Algorithm id, for error messages. */
  private readonly id: string;
  private scoreThreshold = 0.4;
  private iouThreshold = 0.45;

  private ort: Ort | null = null;
  private session: InferenceSession | null = null;
  private input = new Float32Array(0);
  private timings: Record<string, number> = {};

  constructor(backend: OrtBackend = 'wasm') {
    this.backend = backend;
    this.id = backend === 'wasm' ? 'yolo-face' : `yolo-face-${backend}`;
  }

  async init(ctx: InitContext): Promise<void> {
    const ort = await loadOrt(ctx, this.backend);
    ctx.signal.throwIfAborted();
    const model = await fetchBytes(MODEL_URL, 'du modèle', ctx);
    ctx.signal.throwIfAborted();
    ctx.onProgress(null, 'Initialisation du modèle…');
    const session = await ort.InferenceSession.create(model, {
      // A single provider: if WebGPU can't run the model, creation fails instead of silently
      // falling back to the CPU (nodes the EP doesn't support still run on the CPU).
      executionProviders: [this.backend],
      graphOptimizationLevel: 'all',
    });
    if (ctx.signal.aborted) {
      void session.release();
      ctx.signal.throwIfAborted();
    }
    this.ort = ort;
    this.session = session;
  }

  setParams(values: Readonly<ParamValues>): void {
    const { score, iou } = values;
    if (typeof score === 'number') this.scoreThreshold = score;
    if (typeof iou === 'number') this.iouThreshold = iou;
  }

  async process(frame: FrameInput): Promise<YoloFaceResult> {
    assertImageData(frame, this.id);
    const { ort, session } = this;
    if (!ort || !session) throw new Error(`${this.id} : processeur non initialisé`);
    const { width: w, height: h } = frame;
    const size = yoloInputSize(w, h);
    if (this.input.length !== 3 * size.width * size.height) {
      this.input = new Float32Array(3 * size.width * size.height);
    }

    const t: Record<string, number> = {};
    let t0 = performance.now();
    const lap = (name: string) => {
      const now = performance.now();
      t[name] = now - t0;
      t0 = now;
    };

    yoloPreprocess(frame, this.input, size.width, size.height);
    // ORT copies the data (into the wasm heap, or uploads it to the GPU): the buffer can be
    // reused next frame.
    const tensor = new ort.Tensor('float32', this.input, [1, 3, size.height, size.width]);
    lap('pré');
    const outputs = await session.run({ [session.inputNames[0]!]: tensor });
    // With WebGPU this includes the readback: outputs default to CPU tensors.
    lap('infér');
    const out = outputs[session.outputNames[0]!];
    if (!out || !(out.data instanceof Float32Array) || out.dims.length !== 3) {
      throw new Error(`${this.id} : sortie du modèle inattendue`);
    }
    const n = out.dims[2]!;
    const boxes = decodeYolo(out.data, CLASSES, n, w, h, this.scoreThreshold, this.iouThreshold, MAX_DETECTIONS);
    out.dispose();
    lap('post');
    this.timings = t;
    return { boxes };
  }

  transferables(result: YoloFaceResult): Transferable[] {
    return [result.boxes.buffer];
  }

  stageTimings(): Record<string, number> {
    return this.timings;
  }

  dispose(): void {
    void this.session?.release();
    this.session = null;
    this.ort = null;
    this.input = new Float32Array(0);
  }
}
