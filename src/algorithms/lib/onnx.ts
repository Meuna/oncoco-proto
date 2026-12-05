/// ONNX Runtime Web loader (worker only). Import it from processors, never from entry files.
// Each backend has its own self-contained ORT bundle (separate `env`, separate Emscripten
// module), imported dynamically so only the selected one is downloaded:
// - `wasm` (~80 kB JS + ~15 MB binary): CPU execution provider only.
// - `webgpu` (~120 kB JS + ~29 MB asyncify binary): WebGPU execution provider (plus CPU for
//   unsupported nodes).
// Hashed asset URLs: fetched on demand, never bundled nor precached.
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import webgpuWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import type { InitContext } from '../types';
import { fetchBytes } from './fetchBytes';

/** Both bundles share the same typings. */
export type Ort = typeof import('onnxruntime-web/wasm');
export type OrtBackend = 'wasm' | 'webgpu';

interface RuntimeEntry {
  promise: Promise<Ort>;
  signal: AbortSignal | null;
}

/** Shared across processors and algorithm switches, like the OpenCV runtime. Never unloaded. */
const runtimes = new Map<OrtBackend, RuntimeEntry>();

/**
 * Loads the ORT runtime of `backend` once per worker, reporting download progress.
 * A failed or aborted load is forgotten, so the next selection retries.
 * The `webgpu` backend throws a French error when WebGPU isn't available.
 */
export function loadOrt(ctx: InitContext, backend: OrtBackend = 'wasm'): Promise<Ort> {
  const current = runtimes.get(backend);
  // A pending load whose caller switched away may not have rejected yet: don't reuse it.
  if (current && !current.signal?.aborted) return current.promise;
  const entry: RuntimeEntry = {
    signal: ctx.signal,
    promise: (backend === 'webgpu' ? loadWebGpu(ctx) : loadWasm(ctx)).then(
      (o) => {
        entry.signal = null; // loaded: later aborts of the first caller no longer matter
        return o;
      },
      (err: unknown) => {
        if (runtimes.get(backend) === entry) runtimes.delete(backend);
        throw err;
      },
    ),
  };
  runtimes.set(backend, entry);
  return entry.promise;
}

async function loadWasm(ctx: InitContext): Promise<Ort> {
  const ort = await import('onnxruntime-web/wasm');
  await configure(ort, wasmUrl, ctx);
  return ort;
}

async function loadWebGpu(ctx: InitContext): Promise<Ort> {
  // Checked up front: ORT's own failure (no API, blocklisted GPU) is cryptic.
  if (!('gpu' in navigator) || !navigator.gpu) {
    throw new Error('WebGPU n’est pas disponible dans ce navigateur');
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('WebGPU : aucun adaptateur GPU disponible');
  ctx.signal.throwIfAborted();
  const ort = await import('onnxruntime-web/webgpu');
  // The webgpu bundle loads the asyncify build, not the plain one.
  await configure(ort, webgpuWasmUrl, ctx);
  return ort;
}

async function configure(ort: Ort, binaryUrl: string, ctx: InitContext): Promise<void> {
  // Handing the bytes over avoids ORT locating the binary from `import.meta.url`, which
  // breaks under Vite's dependency pre-bundling and the Pages base path.
  ort.env.wasm.wasmBinary = await fetchBytes(binaryUrl, 'd’ONNX Runtime', ctx);
  // No SharedArrayBuffer without cross-origin isolation (GitHub Pages): single thread.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
}
