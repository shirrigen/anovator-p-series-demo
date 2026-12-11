// Fitness-testing instrument profile, GB/T 44700-2024. Substitute the
// peripheral's verified range and division when its specification is available.
export const instrument = Object.freeze({ minMl: 100, maxMl: 9999, divisionMl: 1 });
const atRest = 136, atLowerBound = 151, atUpperBound = 282;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// Equal increments of expired volume add equal notional 3D volume between
// the two instrument limits. The projected area is compensated for fold motion.
export function diameterFor(volume, meter = instrument) {
  const interp = (a, b, f) => Math.cbrt(a ** 3 + f * (b ** 3 - a ** 3));
  if (volume < meter.minMl) return interp(atRest, atLowerBound, clamp(volume / meter.minMl, 0, 1));
  const fraction = clamp((volume - meter.minMl) / (meter.maxMl - meter.minMl), 0, 1);
  return interp(atLowerBound, atUpperBound, fraction);
}

export function reading(volume, meter = instrument) {
  if (volume < meter.minMl) return { band: 'below', ml: null };
  if (volume > meter.maxMl) return { band: 'above', ml: null };
  return { band: 'within', ml: clamp(Math.round(volume / meter.divisionMl) * meter.divisionMl, meter.minMl, meter.maxMl) };
}

// Synthetic flow envelopes. Time and final volume are independent inputs.
// Linear interpolation has an exact trapezoidal integral, even when a frame is missed.
const envelope = [[0,0],[.065,.83],[.16,1],[.29,.88],[.46,.69],[.63,.51],[.78,.34],[.91,.16],[1,0]];
const areas = [0];
for (let i = 1; i < envelope.length; i++) {
  const [x0, y0] = envelope[i-1], [x1, y1] = envelope[i];
  areas.push(areas[i-1] + (x1-x0)*(y0+y1)/2);
}
const area = areas.at(-1);
export const examples = Object.freeze({
  low:     { ml: 1860, seconds: 5, label: '1,860 mL · 偏低评审样例', rating: 'Low' },
  typical: { ml: 3500, seconds: 6, label: '3,500 mL · 6 秒' },
  reference: { ml: 3841, seconds: 6, label: '3,841 mL · 旧 P 评级样例', rating: 'General' },
  slow:    { ml: 3500, seconds: 10, label: '3,500 mL · 10 秒' },
  large:   { ml: 6500, seconds: 7.5, label: '6,500 mL' },
  below:   { ml: 80, seconds: 1.1, label: '80 mL · 下限外' },
  lower:   { ml: 100, seconds: 1.8, label: '100 mL · 下限' },
  upper:   { ml: 9999, seconds: 9, label: '9,999 mL · 上限' },
  above:   { ml: 10400, seconds: 9.3, label: '10,400 mL · 上限外' },
});

export function sampleDemo(seconds, example) {
  const t = clamp(seconds, 0, example.seconds);
  if (t === example.seconds) return { t, volume: example.ml, flow: 0 };
  const position = t / example.seconds;
  let end = 1;
  while (position > envelope[end][0]) end++;
  const [x0, y0] = envelope[end - 1], [x1, y1] = envelope[end];
  const width = position - x0, height = y0 + width * (y1 - y0) / (x1 - x0);
  return { t, volume: example.ml * (areas[end - 1] + width * (y0 + height)/2) / area,
    flow: example.ml * height / (area * example.seconds) };
}

export function sampleHeld(seconds) {
  const t = Math.max(0, seconds), rise = .35, rate = 780;
  const start = Math.min(t, rise);
  return { t, volume: rate * (start*start/(2*rise) + Math.max(0, t-rise)), flow: rate * start/rise };
}

export function opticalMotion({ t, volume, flow }, visibleVolume=volume) {
  return {
    diameter: diameterFor(visibleVolume),
    // Flow weights activity continuously. It never gates capture or supplies a clinical score.
    airflow: flow / (flow + 640),
    filled: clamp(volume / instrument.maxMl, 0, 1),
    motionMs: t*350 + volume*.90,
  };
}
