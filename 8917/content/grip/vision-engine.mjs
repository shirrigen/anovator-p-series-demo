const here = new URL('./vision/', import.meta.url);
const url = file => new URL(file, here).href;

export async function openLandmarker(canvas) {
  const { HandLandmarker } = await import('./vision/vision_bundle.mjs');
  return HandLandmarker.createFromOptions({
    wasmLoaderPath: url('vision_wasm_nosimd_internal.js'),
    wasmBinaryPath: url('vision_wasm_nosimd_internal.bin')
  }, {
    canvas,
    baseOptions: { modelAssetPath: url('hand-landmarker.bin'), delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.6
  });
}

// Only categories leave the inference layer. Camera frames and landmarks are never persisted.
export function observe(model, frame, stamp) {
  const { handedness } = model.detectForVideo(frame, stamp);
  if (!handedness?.length) return {status:'lost'};
  if (handedness.length !== 1) return {status:'ambiguous'};
  const best = handedness[0]?.[0];
  const side = best?.categoryName?.toLowerCase();
  if (!['left','right'].includes(side) || !(best.score >= .76)) return {status:'ambiguous'};
  return {status:'recognized', side, confidence:best.score};
}
