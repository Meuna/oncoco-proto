/// OpenCV.js runtime loader (worker only). Import it from processors, never from entry files.
import type { CV } from '@techstark/opencv-js';
// Hashed asset URL: the 10 MB script is fetched on demand, never bundled nor precached.
// To use a custom build (see scripts/opencv/README.md), point this import at it.
import opencvUrl from '@techstark/opencv-js/dist/opencv.js?url';
import type { InitContext } from '../types';
import { fetchBytes } from './fetchBytes';

export type OpenCV = CV;

/** Shared across processors and algorithm switches: an Emscripten heap can't be freed anyway. */
let runtime: { promise: Promise<OpenCV>; signal: AbortSignal | null } | null = null;

interface EmscriptenModule {
  Mat?: unknown;
  then?: unknown;
  onRuntimeInitialized?: () => void;
}

/**
 * Loads OpenCV.js once per worker, reporting download progress.
 * A failed or aborted load is forgotten, so the next selection retries.
 */
export function loadOpenCV(ctx: InitContext): Promise<OpenCV> {
  // A pending load whose caller switched away may not have rejected yet: don't reuse it.
  if (runtime && !runtime.signal?.aborted) return runtime.promise;
  const entry: NonNullable<typeof runtime> = {
    signal: ctx.signal,
    promise: load(ctx).then(
      (cv) => {
        entry.signal = null; // loaded: later aborts of the first caller no longer matter
        return cv;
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

async function load({ signal, onProgress }: InitContext): Promise<OpenCV> {
  const src = new TextDecoder().decode(await fetchBytes(opencvUrl, 'd’OpenCV', { signal, onProgress }));
  signal.throwIfAborted();
  onProgress(null, 'Initialisation d’OpenCV…');

  // Module workers have no `importScripts`, and the UMD wrapper needs `this` to be the global
  // object: run it as a sloppy-mode function, which sets `globalThis.cv`.
  new Function(src).call(globalThis);
  // Typed loosely until the runtime is up: `Mat` and friends only exist after init.
  const mod = (globalThis as { cv?: EmscriptenModule }).cv;
  if (!mod) throw new Error('OpenCV.js n’a pas défini `cv`');
  // Wasm instantiation is async, so the callback can't have fired yet when `Mat` is missing.
  if (!mod.Mat) {
    await new Promise<void>((resolve) => {
      mod.onRuntimeInitialized = resolve;
    });
  }
  // The Emscripten module is a thenable that resolves to itself: resolving a promise with it
  // would loop forever.
  delete mod.then;
  return mod as unknown as OpenCV;
}
