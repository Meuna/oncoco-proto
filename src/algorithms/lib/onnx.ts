/// ONNX Runtime Web loader (worker only). Import it from processors, never from entry files.
// The `wasm` bundle (~80 kB) embeds the Emscripten glue but not the binary: CPU execution
// provider only. The `webgpu` bundle would pull a ~29 MB binary instead of ~15 MB.
import * as ort from 'onnxruntime-web/wasm';
// Hashed asset URL: fetched on demand, never bundled nor precached.
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { InitContext } from '../types';
import { fetchBytes } from './fetchBytes';

export type Ort = typeof ort;

/** Shared across processors and algorithm switches, like the OpenCV runtime. */
let runtime: { promise: Promise<Ort>; signal: AbortSignal | null } | null = null;

/**
 * Loads the ORT wasm binary once per worker, reporting download progress.
 * A failed or aborted load is forgotten, so the next selection retries.
 */
export function loadOrt(ctx: InitContext): Promise<Ort> {
  // A pending load whose caller switched away may not have rejected yet: don't reuse it.
  if (runtime && !runtime.signal?.aborted) return runtime.promise;
  const entry: NonNullable<typeof runtime> = {
    signal: ctx.signal,
    promise: load(ctx).then(
      (o) => {
        entry.signal = null; // loaded: later aborts of the first caller no longer matter
        return o;
      },
      (err: unknown) => {
        if (runtime === entry) runtime = null;
        throw err;
      },
    ),
  };
  runtime = entry;
  return entry.promise;
}

async function load(ctx: InitContext): Promise<Ort> {
  // Handing the bytes over avoids ORT locating the binary from `import.meta.url`, which
  // breaks under Vite's dependency pre-bundling and the Pages base path.
  ort.env.wasm.wasmBinary = await fetchBytes(wasmUrl, 'd’ONNX Runtime', ctx);
  // No SharedArrayBuffer without cross-origin isolation (GitHub Pages): single thread.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  return ort;
}
