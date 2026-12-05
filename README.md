# oncoco-proto

Vibe prototyping of *oncoco*, a compuviz collector assistant.

The prototype explore the following concepts:
- PWA that requests rear camera access.
- JS based computer vision using off the shelf algorithms and models

Static PWA (Vite + TypeScript, no UI framework): full-screen rear camera feed, overlay canvas, hot-swappable vision algorithms and a performance overlay. Targets: Safari iOS 26+ and recent Chrome Android.

## Running locally

```sh
npm install
npm run dev        # http://localhost:5173 (desktop)
npm run dev:host   # also listens on the LAN IP, for testing on mobile
```

## OpenCV.js

OpenCV-based algorithms (e.g. *Cercles de Hough (OpenCV)*) load the prebuilt `opencv.js` from the
`@techstark/opencv-js` package (~10 MB) on demand, in the worker, the first time one is selected.
It is not precached by the service worker. A recipe for a much smaller custom build lives in
[`scripts/opencv/`](scripts/opencv/README.md).

## ONNX models (YOLO)

*Visages (YOLO11n)* runs a YOLO11n face detector ([akanametov/yolo-face](https://github.com/akanametov/yolo-face),
ONNX export from [deepghs/yolo-face](https://huggingface.co/deepghs/yolo-face)) with
[ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) in the worker (wasm backend, single thread).
*Visages (YOLO11n, WebGPU)* runs the same model, input size and parameters on ORT's WebGPU execution
provider, so the two can be compared in the perf overlay.

- The ORT wasm binary (~15 MB, ~4 MB gzipped; ~29 MB, ~7 MB gzipped, for the WebGPU variant's asyncify
  build) is a hashed build asset; the model (~10 MB) is fetched from Hugging Face at a pinned commit.
  None is precached: the algorithm needs the network.
- The WebGPU variant has no CPU fallback: without `navigator.gpu` or a GPU adapter it fails to load with
  an error. The first frames are slow (shader compilation), as is the first frame after a rotation.
- Frames are downscaled to 320 px wide and padded to a multiple of 32 (the model takes any size).
  Pre/post-processing (padding, box decoding, NMS) lives in `src/algorithms/lib/yolo.ts`, generic over
  the class count, so another Ultralytics YOLO detection export (`[1, 4 + classes, n]` output) can reuse it.
- License: the weights derive from Ultralytics YOLO (AGPL-3.0) and deepghs distributes them under its own
  [disclaimer license](https://huggingface.co/spaces/deepghs/RDLicence). Fine for a prototype; check before shipping.
