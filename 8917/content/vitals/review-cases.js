/* Explicit UI review receipts. Only the simulated acquisition and example-grid
   initializer call these functions. No number is converted to a clinical grade. */
(() => {
  const pressure = {
    high: {systolic:142, diastolic:91, rating:'High'},
    normal: {systolic:121, diastolic:75, rating:'Normal'}
  };
  const oxygen = {
    normal: {spo2:98, pulse:72, rating:'Normal'},
    low: {spo2:85, pulse:72, rating:'Low'}
  };
  window.VitalsReviewCases = {
    pressure(query) {
      const key=query.get('bpReview');
      return {...pressure[Object.hasOwn(pressure,key)?key:'high']};
    },
    oxygen(query) {
      return {...oxygen[query.get('oxygenReview')==='normal'?'normal':'low']};
    }
  };
})();
