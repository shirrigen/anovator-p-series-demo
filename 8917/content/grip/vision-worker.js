// A classic worker lets the MediaPipe runtime load its WASM glue with importScripts.
let engine, model;
self.onmessage = async ({data}) => {
  if (data.type === 'open') {
    try {
      engine = await import('./vision-engine.mjs');
      model = await engine.openLandmarker(new OffscreenCanvas(1,1));
      self.postMessage({type:'ready'});
    } catch {
      self.postMessage({type:'error'});
    }
    return;
  }
  if (data.type !== 'frame') return;
  try {
    const sample = engine.observe(model,data.frame,data.stamp);
    self.postMessage({type:'sample',sample});
  } catch {
    self.postMessage({type:'error'});
  } finally {
    data.frame.close();
  }
};
