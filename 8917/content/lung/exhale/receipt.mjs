import {examples, reading, sampleDemo, sampleHeld} from './breath.mjs';

// The rating is part of a supplied result. Instrument range is only a capture check.
export function makeBreathReceipt(sampleAt, seconds, rating = null) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const end = reading(sampleAt(seconds).volume);
  if (end.band !== 'within') return null;
  const count = Math.min(64, Math.max(2, Math.ceil(seconds * 5)));
  const samples = Array.from({length:count + 1}, (_, i) => {
    const t = seconds * i / count;
    return {t, ml:Math.round(sampleAt(t).volume)};
  });
  return {testId:'lung', source:'s02-simulated-breath', rating,
    values:[{id:'capacity', label:'Vital capacity', value:end.ml, unit:'mL'},
      {id:'duration', label:'Exhalation time', value:seconds, unit:'s'}], samples};
}

export function reviewReceipt(key, heldSeconds) {
  if (key === 'old-p-09') return {
    testId:'lung', source:'old-p-09-25', rating:'General',
    values:[{id:'capacity', label:'Vital capacity', value:3841, unit:'mL'}],
  };
  if (key === 'manual') return makeBreathReceipt(sampleHeld, Number(heldSeconds));
  if (!Object.hasOwn(examples, key)) return null;
  const example = examples[key];
  return makeBreathReceipt(t => sampleDemo(t, example), example.seconds, example.rating);
}
