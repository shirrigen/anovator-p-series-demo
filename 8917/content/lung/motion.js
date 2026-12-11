(() => {
  'use strict';
  const duration = 6400;
  const turn = Math.PI * 2;

  function wrap(value) {
    return value - Math.floor(value);
  }

  function smooth(lo, hi, value) {
    const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
    return t*t*(3-2*t);
  }

  function sample(milliseconds) {
    const phase = wrap(milliseconds / duration);
    const peak = .39;
    const breath = phase < peak
      ? .5 - .5*Math.cos(Math.PI*phase/peak)
      : .5 + .5*Math.cos(Math.PI*(phase-peak)/(1-peak));
    return {
      phase,
      breath,
      scaleX: .95 + .104*breath,
      scaleY: .939 + .122*breath,
      shearX: .019*Math.sin(turn*phase),
      shearY: .014*Math.sin(turn*phase-.4),
    };
  }

  function pulse(phase, start, peak, end) {
    return smooth(start, peak, phase) * (1 - smooth(peak, end, phase));
  }

  function deform(phase) {
    // The upper lip and left shoulder yield first. The right and lower folds
    // pick up the motion later, so the centre of the film stays steady.
    const upperRoll = pulse(phase, .02, .29, .64);
    const leftRoll = pulse(phase, .06, .37, .58);
    const rightRoll = pulse(phase, .32, .58, .91);
    const lowerRoll = pulse(phase, .44, .69, .98);
    return {
      upper: .035*upperRoll - .026*rightRoll,
      left: .105*leftRoll - .033*rightRoll,
      lower: -.025*leftRoll + .065*lowerRoll,
      right: -.040*leftRoll + .100*rightRoll,
      upperSlide: -.083*upperRoll + .043*lowerRoll,
      leftSlide: .042*leftRoll - .029*rightRoll,
    };
  }

  function pointAt(index, frame) {
    // Offset each lifetime so surrounding light points enter and fade independently.
    const offset = wrap(.682 + index*.61803398875);
    const age = wrap(frame.phase+offset);
    const far = index%3===2;
    const rise = far ? .27 : .19;
    const fade = far ? .67 : .73;
    const alpha = smooth(.015,rise,age) * (1-smooth(fade,.985,age));
    const travel = 1.07 - .143*smooth(0,1,age);
    const growth = .54 + .48*Math.sin(Math.PI*age) + .058*frame.breath;
    return { alpha, travel, growth, tangent:.009*Math.sin(turn*(age+.25*offset)) };
  }

  window.AirflowLoop = Object.freeze({duration, sample, deform, pointAt});
})();
