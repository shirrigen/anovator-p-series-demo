// Integrated E02 v10 instrument. G01 owns identity, routing, recording and session persistence.
window.ANOVATOR_OXYGEN_MOUNT = function mountOxygen(element,host) {
'use strict';
element.inert=true;
element.style.opacity='0';
const root=element.attachShadow({mode:'open'});
root.innerHTML=window.ANOVATOR_OXYGEN_TEMPLATE;
const {softRamp,loadSandPlate,SandSurface,buildThreeGrain,buildFallbackGrain,three}=window.ANOVATOR_OXYGEN_MATERIAL;
const lifetime=new AbortController();
let disposed=false,frameId=0,restoring=true,stylesReady=false;
// The M v1 timing curves are drawn in time/progress space. Sample y at x,
// rather than using time as the Bezier parameter. Each table is built once.
function motionCurve(x1, y1, x2, y2) {
  const cubic = (t, a, b) => 3*(1-t)*(1-t)*t*a + 3*(1-t)*t*t*b + t*t*t;
  const table = new Float64Array(257);
  for (let i=1; i<256; i++) {
    let lo=0, hi=1;
    for (let j=0; j<18; j++) {
      const mid=(lo+hi)/2;
      if (cubic(mid,x1,x2) < i/256) lo=mid;
      else hi=mid;
    }
    table[i]=cubic((lo+hi)/2,y1,y2);
  }
  table[256]=1;
  return t => {
    if (t<=0) return 0;
    if (t>=1) return 1;
    const at=256*t, i=Math.floor(at);
    return table[i]+(table[i+1]-table[i])*(at-i);
  };
}

const ease = Object.freeze({
  press: motionCurve(.40,0,.20,1),
  enter: motionCurve(.22,1,.36,1),
  retract: motionCurve(.20,.55,.40,1),
  retreat: motionCurve(.31,.16,.50,1),
  travel: motionCurve(.38,.04,.32,1),
  glide: motionCurve(.38,0,.26,1),
  read: motionCurve(.24,.68,.35,1),
  result: motionCurve(.24,.62,.36,1),
  spread: motionCurve(.30,.15,.40,1),
  settle: motionCurve(.36,.12,.49,.96),
  pulse: motionCurve(.22,0,.40,1),
});

function cue(time, start, duration, curve) {
  return curve((time-start)/duration);
}

// Source and release offsets are in the 941 px E02 coordinate space. The
// screenshot endpoints stay intact; this score only governs their journey.
const preparationScore = host.directEnd ? [
  ['lead', 0, 170, 314, 146],
  ['detail', 45, 170, 288, 146],
  ['last', 78, 170, 260, 146],
  ['photo', 56, 210, 210, 170],
  ['link', 130, 170, 182, 146],
  ['tools', 172, 170, 134, 146],
  ['start', 196, 170, 126, 170],
] : [
  ['lead', 0, 195, 326, 134],
  ['detail', 42, 195, 305, 140],
  ['last', 77, 175, 285, 142],
  ['photo', 96, 325, 268, 185],
  ['link', 264, 210, 253, 155],
  ['tools', 325, 195, 245, 165],
  ['start', 355, 220, 240, 195],
];

function preparationAt(age, immediate) {
  return Object.fromEntries(preparationScore.map(([name,start,duration]) =>
    [name, immediate ? 1 : cue(age,start,duration,ease.enter)]));
}

function startReturnAt(age, from) {
  return Object.fromEntries(preparationScore.map(([name,,,start,duration]) =>
    [name,from[name]*(1-cue(age,start,duration,ease.retract))]));
}

function pressScale(age) {
  return age<80 ? 1-.022*cue(age,0,80,ease.press) : .978+.022*cue(age,80,140,ease.enter);
}

// Titles enter through the lower lip of their own mask. The two rows follow
// without moving. Read the same score backwards when leaving the measurement.
const readoutScore = host.directEnd ? [
  ['ox-channel', 0, 170, 220, 146],
  ['pr-channel', 45, 170, 175, 146],
  ['ox-field', 90, 192, 90, 146],
  ['pr-field', 135, 192, 45, 146],
] : [
  // CSS track, entry offset and duration, exit offset and duration
  ['ox-channel',   0, 225, 244, 192],
  ['pr-channel',  76, 215, 166, 184],
  ['ox-field',   152, 152,  82, 138],
  ['pr-field',   220, 145,  12, 132],
];

function readoutLayers(age, origin = null) {
  return Object.fromEntries(readoutScore.map(([key, start, duration, leave, release]) => {
    if (origin) return [key, origin[key] * (1 - cue(age, leave, release, ease.retract))];
    const curve = key.endsWith('channel') ? ease.enter : ease.result;
    return [key, cue(age, start, duration, curve)];
  }));
}

const settledReadouts = Object.freeze(readoutLayers(1000));

// The instrument settles after an acknowledged result. The motion clock
// expresses the handoff and never controls whether a reading is recorded.
function completionAt(age) {
  return {
    chrome: cue(age,16,182,ease.result),
    depth: cue(age,75,host.directEnd?315:480,ease.glide),
    focus: cue(age,host.directEnd?107:133,host.directEnd?353:455,ease.glide),
  };
}

const liveLayout = Object.freeze(completionAt(0));

const referenceReading = Object.freeze({ oxygen: 98, pulse: 72 });
const demoPulseRates = Object.freeze([70, 73, 77, 74, 80, 76, 70, 72]);
const sampleSpacing = 1060;

// Integrate positive releases rather than sampling a periodic wave. A valid
// oxygen stream carries the whole field. A beat adds a small local slip.
function transportedSand(events, time, duration, envelope) {
  let distance = 0;
  for (const event of events) {
    const t = Math.max(0, Math.min(1, (time - event.at) / duration));
    distance += event.amount * envelope(t);
  }
  return distance;
}

// Two consecutive oxygen packets overlap by half a cycle. Their velocities
// sum to a constant during steady acquisition, then coast to zero on release.
const carry = t => t - Math.sin(2*Math.PI*t)/(2*Math.PI);

class SimulatedOximeter {
  constructor() {
    this.reset();
  }

  reset() {
    this.elapsed = 0;
    this.nextOxygen = 330;
    this.nextPulse = 170;
    this.oxygenAt = null;
    this.pulseAt = null;
    this.sampleCount = 0;
    this.oxygen = null;
    this.pulse = null;
    this.samples = [];
    this.beats = [];
    this.pulseTrend = [];
  }

  advance(delta, oxygenSetting, pulseSetting, receivePulse = true, receiveOxygen = true) {
    this.elapsed += delta;
    let updated = false;
    while (this.elapsed >= this.nextOxygen) {
      if(!receiveOxygen){this.nextOxygen+=sampleSpacing;continue;}
      this.oxygenAt = this.nextOxygen;
      this.nextOxygen += sampleSpacing;
      this.sampleCount++;
      this.samples.push({ at: this.oxygenAt, amount: 64 });
      updated ||= this.oxygen !== oxygenSetting;
      this.oxygen = oxygenSetting;
    }
    while (this.elapsed >= this.nextPulse) {
      if (!receivePulse) {
        this.nextPulse += 60000 / pulseSetting;
        continue;
      }
      const previous = this.pulseAt;
      this.pulseAt = this.nextPulse;
      if (this.oxygenAt !== null && this.pulseAt >= this.samples[0].at) {
        this.beats.push({ at: this.pulseAt, amount: 3.4 });
      }
      if (previous !== null) {
        const bpm = Math.round(60000 / (this.pulseAt - previous));
        updated ||= this.pulse !== bpm;
        this.pulse = bpm;
        this.pulseTrend.push({at:this.pulseAt,bpm});
      }
      // The default demo varies the simulated beat intervals. Custom rates
      // still drive a regular pulse at the selected frequency.
      const nextRate = pulseSetting === referenceReading.pulse
        ? (demoPulseRates[this.pulseTrend.length] ?? pulseSetting)
        : pulseSetting;
      this.nextPulse += 60000 / nextRate;
    }
    return updated;
  }

  invalidatePair() {
    this.invalidateOxygen();
    this.invalidatePulse();
  }

  invalidateOxygen() {
    this.oxygen=null;
    this.oxygenAt=null;
  }

  invalidatePulse() {
    this.pulseAt = null;
    this.pulse = null;
    this.pulseTrend = [];
  }

  reading() {
    return this.oxygen === null || this.pulse === null ? null : { oxygen: this.oxygen, pulse: this.pulse };
  }

  sandAt(time) {
    return {
      current: transportedSand(this.samples, time, 2 * sampleSpacing, carry),
      accent: transportedSand(this.beats, time, 560, ease.pulse),
    };
  }
}

// The review clock and fault switches simulate events. They are not a peripheral protocol.
const reviewDelay = Object.freeze({ connection:1000, delayed:3300, expired:8500, release:950, restore:1700 });
const finishedView = new Set(['result','saveFailed','saveUnknown']);

const liveViews = new Set(['acquiring','measuring','interrupted','releasing','stopping']);


function action(key, label, primary=false) { return {key,label,primary}; }

function journeyCopy(s, signalIssue) {
  const old=!!s.result;
  const retry=action('retry','Try again',true);
  const later=action('defer','Measure later');
  const back=action('previous','Previous result');
  const recovered=s.recovered && oximeter.oxygen!==null && s.age<reviewDelay.restore;
  switch(s.stage) {
    case 'ready': {
      const note={connected:'Tap Start. Keep still.',offline:'Connect the oximeter to start.',connecting:'Keep the oximeter nearby.',failed:'Check the oximeter and try again.'}[s.link];
      return {lines:[{type:'strong',text:'Put on the finger clip.'},'Sit with your hand on your thigh.',note]};
    }
    case 'acquiring':
      if(s.fault==='start'&&s.issueAge>=reviewDelay.delayed)return {lines:['The oximeter has not responded.','Keep still, or tap Exit to start again.'],status:'Still waiting for the oximeter',issue:true};
      if(s.issueAge>=reviewDelay.delayed) return {lines:signalIssue==='contact'?['Adjust the clip on your finger.','Keep your hand resting on your thigh.']:['No usable reading yet.','Keep still, or tap Exit to start again.'],status:signalIssue==='contact'?'Waiting for finger contact':'Still waiting for a reading',issue:true};
      if(signalIssue==='connection')return {lines:['Reconnect the oximeter.','Keep your hand resting on your thigh.'],status:'Oximeter disconnected',issue:true};
      if(signalIssue==='contact')return {lines:['Adjust the clip on your finger.','Keep your hand relaxed and still.'],status:'Waiting for finger contact',issue:true};
      if(s.fault==='start')return {lines:['Keep your hand relaxed and still.'],status:'Waiting for the oximeter'};
      return {lines:['Keep your hand relaxed and still.'],status:'Checking signal…'};
    case 'measuring':
      if(s.fault==='pulse' && s.partialAge>=reviewDelay.delayed)return {lines:['Keep your hand relaxed and still.','Waiting for a pulse reading.'],status:'Blood oxygen signal detected',issue:true};
      if(s.fault==='oxygen' && s.partialAge>=reviewDelay.delayed)return {lines:['Keep your hand relaxed and still.','Waiting for a blood oxygen reading.'],status:'Pulse signal detected',issue:true};
      return {lines:['Keep your hand relaxed and still.'],status:recovered?'Signal restored':oximeter.oxygen===null?'Checking signal…':'Measuring'};
    case 'interrupted': {
      const lines=signalIssue==='connection'?['Reconnect the oximeter.','Keep the clip on your finger.']:signalIssue==='contact'?['Adjust the clip on your finger.','Keep your hand resting on your thigh.']:['Signal interrupted.','Keep your hand relaxed and still.'];
      return {lines,status:'Waiting for a fresh reading',issue:true};
    }
    case 'releasing':
    case 'stopping':
      if(s.age>=reviewDelay.delayed)return {lines:[s.stage==='releasing'?'Your readings are held.':'Stop requested.','Keep the clip on until confirmed.'],status:s.checkingRelease?'Checking device status…':'Waiting for device confirmation',issue:!s.checkingRelease,actions:s.checkingRelease?[]:[action('checkRelease','Check device status',true)]};
      return s.stage==='releasing'?{lines:['Readings captured.','Keep the clip on for a moment.'],status:'Finishing measurement…',actions:[]}:{lines:['Keep the clip on for a moment.'],status:s.afterStop==='failed'?'Finishing this attempt…':'Stopping measurement…',actions:[]};
    case 'failed':return {lines:[s.failure==='start'?'The oximeter did not start.':'No complete reading this time.',old?'Your previous result is still saved.':'You can remove the clip.'],status:old?'Previous result kept':'No reading recorded',issue:true,actions:[old?back:later,retry]};
    case 'stopped':return {lines:['Measurement stopped.','You can remove the clip.'],status:old?'Previous result kept':'No new reading recorded',actions:[old?back:later,retry]};
    case 'saveFailed':return {lines:['You can remove the clip.','Your readings are ready to save.'],status:'Reading not saved',issue:true,actions:[action('saveAgain','Retry save',true)]};
    case 'saveUnknown':return {lines:['You can remove the clip.','Checking will keep the same readings.'],status:'Save status unconfirmed',issue:true,actions:[action('checkSave','Check save status',true)]};
    case 'result':return {lines:[s.replaced?'New reading recorded.':'Reading recorded.','You can remove the clip.']};
    default:return {lines:['Keep your hand relaxed and still.']};
  }
}

const byId = id => root.getElementById(id);
const screen = byId('screen');
const content = byId('device-content');
const shell = byId('screen-shell');
content.insertAdjacentHTML('beforeend', `
  <div id="oxygen-result-art" class="oxygen-result-art" aria-hidden="true" hidden>
    <img src="oxygen/result-mo-a07-b00-v02.png" width="362" height="644" alt="" draggable="false">
  </div>
  <p id="oxygen-release-note" class="oxygen-release-note" aria-hidden="true" hidden>You can remove the clip.</p>
  <section id="oxygen-result-detail" class="oxygen-result-detail" aria-label="Oxygen and pulse result details" hidden>
    <div class="oxygen-result-rule"></div>
    <section class="oxygen-result-trend" aria-labelledby="oxygen-trend-title">
      <header><h2 id="oxygen-trend-title">Heart rate trend</h2><span id="oxygen-trend-average"></span></header>
      <div class="oxygen-trend-plot">
        <svg id="oxygen-trend-example" aria-label="Example heart rate trend" role="img" hidden preserveAspectRatio="none" overflow="visible" style="display: block;" width="318" height="62" viewBox="0 0 318 62" fill="none" xmlns="http://www.w3.org/2000/svg">
        <g id="Trend / illustrative trace, average and endpoint">
        <path class="oxygen-trend-area" d="M5 56L20 52H36L51 42L66 38L82 24L97 28L112 21L128 24L143 17L159 21L174 28L189 31L205 38L220 49L235 42L251 35L266 38L281 42L297 45H312V61H5V56Z" fill="url(#paint0_linear_0_263)" clip-path="url(#example-trend-fill-clip)"/>
        <g id="Vector_2">
        <path d="M1 38H318Z" fill="black"/>
        <path d="M1 38H2.50952M318 38H316.49M6.53492 38H9.55397M13.5794 38H16.5984M20.6238 38H23.6429M27.6683 38H30.6873M34.7127 38H37.7317M41.7571 38H44.7762M48.8016 38H51.8206M55.846 38H58.8651M62.8905 38H65.9095M69.9349 38H72.954M76.9794 38H79.9984M84.0238 38H87.0429M91.0683 38H94.0873M98.1127 38H101.132M105.157 38H108.176M112.202 38H115.221M119.246 38H122.265M126.291 38H129.31M133.335 38H136.354M140.379 38H143.398M147.424 38H150.443M154.468 38H157.487M161.513 38H164.532M168.557 38H171.576M175.602 38H178.621M182.646 38H185.665M189.69 38H192.709M196.735 38H199.754M203.779 38H206.798M210.824 38H213.843M217.868 38H220.887M224.913 38H227.932M231.957 38H234.976M239.001 38H242.021M246.046 38H249.065M253.09 38H256.109M260.135 38H263.154M267.179 38H270.198M274.224 38H277.243M281.268 38H284.287M288.313 38H291.332M295.357 38H298.376M302.401 38H305.42M309.446 38H312.465" stroke="#A08F79" stroke-opacity="0.72"/>
        </g>
        <path class="oxygen-trend-line" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" d="M5 56L20 52H36L51 42L66 38L82 24L97 28L112 21L128 24L143 17L159 21L174 28L189 31L205 38L220 49L235 42L251 35L266 38L281 42L297 45H312" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" stroke="#E2C9A5"/>
        <g class="oxygen-trend-endpoint" data-origin-x="312" data-origin-y="45"><path id="Vector_4" d="M312 50C314.761 50 317 47.7614 317 45C317 42.2386 314.761 40 312 40C309.239 40 307 42.2386 307 45C307 47.7614 309.239 50 312 50Z" fill="#46392E"/>
        <path id="Vector_5" d="M312 47C313.105 47 314 46.1046 314 45C314 43.8954 313.105 43 312 43C310.895 43 310 43.8954 310 45C310 46.1046 310.895 47 312 47Z" fill="#F4E5CF"/></g>
        </g>
        <defs>
        <clipPath id="example-trend-fill-clip"><rect data-trend-fill width="0" height="62"/></clipPath>
        <linearGradient id="paint0_linear_0_263" x1="5" y1="17" x2="5" y2="61" gradientUnits="userSpaceOnUse">
        <stop stop-color="#BA956B" stop-opacity="0.26"/>
        <stop offset="1" stop-color="#BA956B" stop-opacity="0"/>
        </linearGradient>
        </defs>
        </svg>
        <svg id="oxygen-trend-series" viewBox="0 0 318 62" width="318" height="62" aria-hidden="true" hidden>
          <defs><linearGradient id="oxygen-trend-fill" x2="0" y2="1">
            <stop stop-color="#e2c9a5" stop-opacity=".23"/><stop offset="1" stop-color="#e2c9a5" stop-opacity="0"/>
          </linearGradient><clipPath id="measured-trend-fill-clip"><rect data-trend-fill width="0" height="62"/></clipPath></defs>
          <path class="oxygen-trend-area" fill="url(#oxygen-trend-fill)" clip-path="url(#measured-trend-fill-clip)"/>
          <path class="oxygen-trend-average-line"/>
          <path class="oxygen-trend-line" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>
          <g class="oxygen-trend-endpoint">
            <circle r="5" fill="#46392e"/><circle r="2" fill="#f4e5cf"/>
          </g>
        </svg>
        <span id="oxygen-trend-unavailable" hidden>No trend available</span>
      </div>
      <div class="oxygen-trend-limits" aria-hidden="true"><span>Start</span><span>End</span></div>
    </section>
    <section class="oxygen-result-reference" aria-labelledby="oxygen-reference-title">
      <header><h2 id="oxygen-reference-title">Exercise heart rate reference</h2><span>bpm</span></header>
      <dl>
        <div><dt>Maximum heart rate</dt><dd></dd></div>
        <div><dt>Aerobic exercise</dt><dd></dd></div>
        <div><dt>Physical endurance</dt><dd></dd></div>
        <div><dt>Anaerobic exercise</dt><dd></dd></div>
      </dl>
    </section>
  </section>`);
const resultArt=byId('oxygen-result-art');
const resultDetail=byId('oxygen-result-detail');
const referenceValues=[...resultDetail.querySelectorAll('.oxygen-result-reference dd')];
const trendExample=byId('oxygen-trend-example');
const trendSeries=byId('oxygen-trend-series');
let renderedResult=null;
let activeTrend=null, lastTraceProgress=null;


const modal = byId('modal');
const connected = byId('sensor-connected');
const contact = byId('sensor-contact');
const lessMotion = byId('reduce-motion');


const reducePreference = matchMedia('(prefers-reduced-motion: reduce)');
const embedded = window.ANOVATOR_OXYGEN_ART;
const oximeter = new SimulatedOximeter();
const settings = { ...referenceReading };
let canvas = byId('grain');
let material = null;
let sandSurface = null;


let activeDialog = null;
let simulation = newSession();
let invalidateDrawing = true;
let lastTick = 0;
let lastDraw = -100;
let drawnSize = 0;
let renderedSample = '';
let motionClock = 0;
let pressedAt = null;
let statusAt = 0;
const lineStarts = new WeakMap();
const nextButton = screen.querySelector('[data-action="next"]');
const resultActions = byId('actions-result');
const resultButtons = [...resultActions.querySelectorAll('button')];
let resultPress=null;
const readyEnd = byId('actions-ready').querySelector('.action-end');
const measureActions = byId('actions-measuring');
const exitMeasure = measureActions.querySelector('.action-stop');
const resultEnd = resultActions.querySelector('.action-end');
const endText = resultEnd.lastChild;
const endIcon = resultEnd.querySelector('img');
const reviewFooter = window.ANOVATOR_ROUTE_REVIEW === true;
const endLabel = () => reviewFooter && !host.canMakeReport() ? 'Exit session' : 'End session';
screen.classList.toggle('review-result-footer', reviewFooter);
const halfSpeed = byId('half-speed');
const styleCache = new Map();

const phases = Object.freeze({ starting: 460, acquiring: 1280, measuring: 7080, returning: 480 });
const openingMs = 2270;
const referenceSand = Object.freeze({birth:1, capture:0, gain:1, oxygenCohesion:1, oxygenAge:1.2, pulseAge:1.2, current:0, accent:0});
const captureExitMs = 170;
const traceStartMs = 245;
const traceDurationMs = 520;
const firstRateTraceTime = .75;
const rateSpacingMs = 75;
const rateRevealMs = 170;
const ratesEndMs = traceDurationMs*firstRateTraceTime + (referenceValues.length-1)*rateSpacingMs + rateRevealMs;
const handoffMs = captureExitMs + traceStartMs + Math.max(traceDurationMs,ratesEndMs);
const operationView = Object.freeze({ready:'ready', starting:'ready', result:'result', saveFailed:'result', saveUnknown:'result'});

for (const image of screen.querySelectorAll('[data-icon]')) {
  image.width=40;
  image.height=40;
  image.src = 'assets/chrome-v04/' + image.dataset.icon + '.svg';
}
const linkGlyph=byId('prep-link').querySelector('svg');
linkGlyph.setAttribute('width','37');
linkGlyph.setAttribute('height','37');
const prepPhoto=byId('prep-visual');
let prepFrame=prepPhoto;
if(host.directEnd){
  prepFrame=document.createElement('div');
  prepFrame.className='prep-visual prep-photo-crop';
  prepPhoto.classList.remove('prep-visual');
  prepPhoto.width=1448;
  prepPhoto.height=1086;
  prepPhoto.replaceWith(prepFrame);
  prepFrame.append(prepPhoto);
  prepPhoto.src='oxygen/GH-OX-CLOSE-PNG-v11.png';
}else{
  prepPhoto.src=embedded.preparation;
}
screen.toggleAttribute('data-direct-motion', !!host.directEnd);
let directReduceOverride = false;
lessMotion.checked = reducePreference.matches;
function syncMotionPreference() {
  const previous=screen.classList.contains('is-reduced');
  screen.classList.toggle('is-reduced', lessMotion.checked);
  if (previous===lessMotion.checked) return;
  if (simulation.stage==='starting') return setStage('acquiring',true);
  if (simulation.stage==='returning') return setStage(simulation.returnFrom.target,true);
  if (simulation.stage==='result') {
    simulation.age=Math.max(simulation.age,handoffMs);
  }
  if (simulation.stage==='result') simulation.finishStill=true;
  if (simulation.stage==='ready') simulation.age=Math.max(simulation.age,580);
  simulation.panelAge=Math.max(simulation.panelAge,365);
  if (previous && simulation.stage==='measuring') {
    simulation.birthFloor=oximeter.sampleCount>=2 ? 1 : oximeter.sampleCount ? .27 : 0;
  }
}
function applyMotionOverride(value) {
  if (host.directEnd) directReduceOverride = !!value;
  lessMotion.checked = !!value || (host.directEnd && reducePreference.matches);
  syncMotionPreference();
}
syncMotionPreference();
lessMotion.addEventListener('change', () => {applyMotionOverride(lessMotion.checked);renderInterface();});
reducePreference.addEventListener('change', event => {
  lessMotion.checked = event.matches || (host.directEnd && directReduceOverride);
  syncMotionPreference();
  renderInterface();
}, {signal:lifetime.signal});

function newSession() {
  return {stage:'ready', age:0, panelAge:0, remaining:0, connected:true, contact:true,
    retesting:false, pending:null, result:null, startFrom:null,
    returnFrom:null, freshResult:false, playExample:false, finishStill:false, pendingTrend:null,
    lastFlow:null, birthFloor:0, lastSand:null, pendingSand:null, resultSand:null,
    link:'connected', linkAge:0, fault:'normal', issueAge:0, partialAge:0, failure:null,
    afterStop:null, heldSand:null,
    remainingBeforeLoss:0, recovered:false, captureId:null, savedId:null,
    saveProblem:null, releaseConfirmed:false, checkingRelease:false, pollAge:0, replaced:false, receipts:{}};
}

function running() {
  return Object.hasOwn(phases, simulation.stage);
}

function sensorIssue() {
  if (!simulation.connected) return 'connection';
  if (!simulation.contact) return 'contact';
  if (simulation.fault==='silent') return 'signal';
  return '';
}

function announce(text) {
  byId('device-announcement').textContent = text;
}

function setStage(stage, changeFocus = false) {
  const previous = simulation.stage;
  if (stage === 'acquiring') {
    oximeter.reset();
    simulation.birthFloor=0;
    simulation.pending=null;
    simulation.pendingTrend=null;
    simulation.lastSand=null;
    simulation.pendingSand=null;
    simulation.heldSand=null;
    simulation.playExample=false;
    simulation.finishStill=false;
    simulation.issueAge=0;
    simulation.partialAge=0;
    simulation.recovered=false;
    if (!['measuring','acquiring'].includes(previous)) simulation.panelAge=previous==='starting'?100:0;
  }
  if (stage==='result') {
    simulation.freshResult=['releasing','saveFailed','saveUnknown'].includes(previous);
    simulation.finishStill=lessMotion.checked;
    if(simulation.freshResult){
      simulation.captureView={view:screen.dataset.view,finished:screen.hasAttribute('data-finish')};
    }
  }
  simulation.stage=stage;
  simulation.age=stage==='result'&&!simulation.freshResult&&!simulation.playExample?handoffMs:0;
  simulation.remaining=phases[stage]??0;
  if (stage!=='ready') pressedAt=null;
  renderInterface();
  checkpoint();
  if (changeFocus) focusState();
}

function focusState() {
  if (activeDialog) return;
  const buttons=[...content.querySelectorAll('#branch-actions button, #session-list button, .actions button')].filter(n=>!n.disabled&&!n.closest('[hidden],[inert]'));
  const preferred=buttons.find(n=>n.classList.contains('primary')||n.dataset.action==='start'||n.dataset.action==='next');
  (preferred||buttons[0]||byId('device-title')).focus({preventScroll:true});
}

function setInstructions(lines) {
  const box = byId('device-instructions');
  lines.forEach((line,i) => {
    const tag = line.type === 'strong' ? 'STRONG' : 'SPAN';
    const text = line.text ?? line;
    let node = box.children[i];
    if (node?.tagName === tag && node.textContent === text) return;
    const replacement = document.createElement(tag);
    replacement.textContent = text;
    if (node) node.replaceWith(replacement);
    else box.append(replacement);
    lineStarts.set(replacement,motionClock+32*i);
  });
  while (box.children.length > lines.length) box.lastElementChild.remove();
}

function visualState() {
  if (simulation.stage === 'returning') return simulation.returnFrom.view;
  return operationView[simulation.stage] ?? 'measuring';
}

function fadingCapture(s) {
  return s.stage==='result'&&s.freshResult&&!s.finishStill&&s.age<captureExitMs;
}

function updateReadouts(values) {
  byId('readouts').toggleAttribute('data-empty', !Number.isFinite(values?.oxygen) && !Number.isFinite(values?.pulse));
  for (const name of ['oxygen', 'pulse']) {
    const value = values?.[name];
    const available = Number.isFinite(value);
    const number = byId(name + '-value');
    const group = number.closest('.metric');
    const text = available ? String(value) : '';
    if (number.textContent !== text) number.textContent = text;
    group.toggleAttribute('data-available', available);
    group.toggleAttribute('data-wide', available && value >= 100);
    number.setAttribute('aria-hidden', String(!available));
    group.querySelector('.pending-description').hidden = available;
  }
}

function renderResultDetails(reading) {
  if(!reading||reading===renderedResult)return;
  renderedResult=reading;
  const trend=reading.trend;
  const hasTrend=trend?.length>=2;
  const example=!!reading.example;
  trendExample.toggleAttribute('hidden',!example);
  trendSeries.toggleAttribute('hidden',example||!hasTrend);
  byId('oxygen-trend-unavailable').hidden=example||hasTrend;
  byId('oxygen-trend-average').textContent=example?'Avg 74 bpm':'';
  if(!example&&hasTrend){
    const rates=trend.map(point=>point.bpm);
    const mean=rates.reduce((total,bpm)=>total+bpm,0)/rates.length;
    const low=Math.min(...rates,mean-4)-1, high=Math.max(...rates,mean+4)+1;
    const from=trend[0].at, span=trend.at(-1).at-from;
    const y=bpm=>56-50*(bpm-low)/(high-low);
    const points=trend.map(point=>[4+308*(point.at-from)/span,y(point.bpm)]);
    const trace='M'+points.map(point=>point.join(',')).join(' L');
    const [endX]=points.at(-1);
    trendSeries.querySelector('.oxygen-trend-area').setAttribute('d',trace+' L'+endX+',62 L4,62Z');
    trendSeries.querySelector('.oxygen-trend-line').setAttribute('d',trace);
    trendSeries.querySelector('.oxygen-trend-average-line').setAttribute('d','M0,'+y(mean)+' H318');
    byId('oxygen-trend-average').textContent='Avg '+Math.round(mean)+' bpm';
  }
  const plot=example?trendExample:hasTrend?trendSeries:null;
  const line=plot?.querySelector('.oxygen-trend-line');
  const cursor=plot?.querySelector('.oxygen-trend-endpoint');
  activeTrend=line&&cursor?{line,cursor,fill:plot.querySelector('[data-trend-fill]'),length:line.getTotalLength(),
    originX:Number(cursor.dataset.originX??0),originY:Number(cursor.dataset.originY??0)}:null;
  lastTraceProgress=null;
  const reference=example?['185','160 – 169','170 – 176','177 – 185']:demoExerciseReference(reading.demoReferenceAge);
  referenceValues.forEach((value,i)=>{value.textContent=reference[i]??'—';});
}

function demoExerciseReference(age) {
  if(!Number.isInteger(age)||age<18||age>100)return [];
  // Adult demo fixture. Use age and published intensity breakpoints to vary the
  // example numbers. The three ANOVATOR result fields still need product rules.
  const maximum=220-age;
  const [low,middle,high,end]=[57,64,77,96].map(percent=>Math.ceil(maximum*percent/100));
  return [maximum,`${low} – ${middle-1}`,`${middle} – ${high-1}`,`${high} – ${end-1}`];
}

function drawResultTrend(progress) {
  if(!activeTrend||progress===lastTraceProgress)return;
  lastTraceProgress=progress;
  const {line,cursor,fill,length,originX,originY}=activeTrend;
  const head=line.getPointAtLength(length*progress);
  line.setAttribute('stroke-dashoffset',(1-progress).toFixed(4));
  cursor.setAttribute('transform','translate('+(head.x-originX)+' '+(head.y-originY)+')');
  fill.setAttribute('width',head.x);
}

function renderInterface() {
  const s=simulation;
  const exiting=s.stage==='returning'?s.returnFrom:null;
  const stage=exiting?.stage??s.stage;
  const presentation=exiting?.copy??journeyCopy(stage==='starting'?{...s,stage:'ready'}:s,sensorIssue());
  const captureExit=fadingCapture(s);
  const view=captureExit?s.captureView.view:visualState(), ready=view==='ready';
  const released=captureExit?s.captureView.finished:finishedView.has(stage);
  const recorded=stage==='result', outcome=recorded&&!captureExit, prepLink=byId('prep-link');
  const values=exiting?exiting.values:
    recorded?s.result:released||stage==='releasing'?s.pending:stage==='stopping'?s.pending??oximeter:stage==='measuring'?oximeter:null;
  screen.dataset.view=view;
  screen.dataset.stage=s.stage;
  screen.toggleAttribute('data-finish',released);
  screen.toggleAttribute('data-capture-exit',captureExit);
  element.toggleAttribute('data-capture-exit',captureExit);
  screen.toggleAttribute('data-result-layout',outcome);
  screen.toggleAttribute('data-lost',stage==='interrupted');
  content.inert=!!activeDialog;
  const title=byId('device-title'), titleText=presentation.title??'Oxygen & pulse';
  if(title.textContent!==titleText)title.textContent=titleText;
  
  prepFrame.hidden=!ready;
  prepLink.hidden=!ready;
  const signed=s.link==='connected';
  prepLink.classList.toggle('regressed',!signed);
  byId('prep-mark').setAttribute('d',signed?'M11 20.5l6 6 12-13':s.link==='connecting'?'M20 10v10l7 4':'M20 10v11m0 6v2');
  byId('prep-link-text').textContent={connected:'Oximeter connected',offline:'Oximeter disconnected',connecting:'Connecting oximeter…',failed:'Could not connect'}[s.link];
  setInstructions(recorded?[]:presentation.lines);
  resultArt.hidden=!outcome;
  resultDetail.hidden=!outcome;
  byId('oxygen-release-note').hidden=!(recorded&&s.freshResult&&!exiting);
  if(outcome)renderResultDetails(s.result);
  byId('pulse-label').firstElementChild.textContent=outcome?'Resting heart rate':'Pulse rate';
  canvas.hidden=ready||['failed','stopped'].includes(stage);
  byId('readouts').hidden=ready&&stage!=='starting';
  updateReadouts(values);
  byId('spo2').setAttribute('aria-hidden',String(!released));
  const status=byId('measurement-status');
  status.hidden=!presentation.status;
  status.toggleAttribute('data-issue',!!presentation.issue);
  if(status.textContent!==(presentation.status??'')) {status.textContent=presentation.status??'';statusAt=motionClock;}
  const branch=byId('branch-actions');
  let actions=presentation.actions;
  if(ready&&!signed) actions=[action(s.retesting?'previous':'defer',s.retesting?'Previous result':'Measure later'),...(s.link==='connecting'?[]:[action('connect',s.link==='failed'?'Retry connection':'Connect',true)])];
  branch.hidden=!!exiting||!actions?.length;
  const actionKey=JSON.stringify(actions??[]);
  if(branch.dataset.actions!==actionKey){
    branch.replaceChildren(...(actions??[]).map(({key,label,primary})=>{
      const b=document.createElement('button');b.dataset.action=key;b.textContent=label;if(primary)b.className='primary';return b;
    }));branch.dataset.actions=actionKey;
  }
  byId('actions-ready').hidden=!ready||!!actions;
  byId('actions-ready').inert=stage==='starting';
  measureActions.hidden=!liveViews.has(stage)||!!actions?.length;
  measureActions.inert=!!exiting||released;
  exitMeasure.disabled=stage==='stopping'||s.checkingRelease;
  byId('actions-result').hidden=!outcome;
  const headerExit=!!host.sessionExitInHeader?.();
  screen.toggleAttribute('data-session-exit-in-header',headerExit);
  readyEnd.hidden=(headerExit||host.directEnd)&&!s.retesting;
  byId('action-end-text').textContent=s.retesting?'Cancel retest':'End session';
  screen.querySelector('[data-action="skip"]').hidden=s.retesting;
  screen.querySelector('[data-action="start"]').disabled=!signed;
  const destination=host.next();
  nextButton.hidden=!destination;
  nextButton.toggleAttribute('data-long',(destination?.label||'').length>10);
  nextButton.querySelector('strong').textContent=destination?.label||'';
  const caption=nextButton.querySelector('.next-label');
  caption.textContent=destination?.caption||'Next';
  if(reviewFooter){
    const repair=!!destination&&!destination.caption;
    caption.hidden=repair;
    nextButton.toggleAttribute('data-repair',repair);
    nextButton.setAttribute('aria-label',destination?(repair?destination.label:destination.caption+' · '+destination.label):'');
    const back=host.resultBack?.();
    const sessionGlyph=host.resultEndGlyph?.();
    resultEnd.hidden=!back&&(headerExit||outcome||sessionGlyph===null);
    screen.toggleAttribute('data-result-back',!!back);
    resultEnd.toggleAttribute('data-close-out',!!host.directEnd&&!resultEnd.hidden&&!back&&!!host.resultEndEmphasized?.());
    endText.nodeValue=back?'Back':endLabel();
    resultEnd.dataset.action=back?'back':'end';
    if(back)resultEnd.setAttribute('aria-label',back.label);
    else resultEnd.removeAttribute('aria-label');
    const endGlyph=back?'back':sessionGlyph??'end';
    if(endIcon.dataset.icon!==endGlyph){
      endIcon.dataset.icon=endGlyph;
      endIcon.src='assets/chrome-v04/'+endGlyph+'.svg';
    }
    const icon=nextButton.querySelector('.next-disc img');
    const name=repair?'retest':'next';
    if(icon.dataset.icon!==name){
      icon.dataset.icon=name;
      icon.src='assets/chrome-v04/'+name+'.svg';
    }
  }
  window.ANOVATOR_FOOTER_H10?.oxygen(screen, { retesting: s.retesting, canMakeReport: host.canMakeReport() });
  placeChoreography();
  if(!exiting) announce([presentation.title||'Oxygen & pulse',...presentation.lines.map(x=>x.text??x),presentation.status].filter(Boolean).join('. '));
  invalidateDrawing=true;
}

function updateSensor() {
  const s=simulation;
  s.connected=connected.checked;s.contact=contact.checked;
  s.link=s.connected?'connected':'offline';
  handleSignal();
}

function handleSignal() {
  const s=simulation;
  const issue=sensorIssue();
  if(s.stage==='measuring'&&issue) {
    s.heldSand=s.lastSand??materialFrame();
    s.remainingBeforeLoss=s.remaining;
    oximeter.invalidatePair();s.issueAge=0;
    setStage('interrupted');
  } else if(s.stage==='interrupted'&&!issue) {
    s.recovered=true;s.issueAge=0;s.partialAge=0;
    setStage('measuring');s.remaining=Math.max(2160,s.remainingBeforeLoss);
  } else renderInterface();
}

function goToNext() {
  const s=simulation;
  host.leave(s.result ? 'next' : 'skip');
}

function requestStop(afterStop='stopped') {
  if(!liveViews.has(simulation.stage) && simulation.stage!=='starting')return;
  if (!host.stop(simulation.captureId)) return;
  simulation.afterStop=afterStop;
  simulation.heldSand=simulation.lastSand;
  setStage('stopping',true);
}

function cancelReading() {
  host.leave('previous');
}

function leaveReadouts(target, rewind = false) {
  const {stage} = simulation;
  if (stage === 'returning') return;
  if (lessMotion.checked || !['acquiring', 'measuring', 'result'].includes(stage)) {
    setStage(target, true);
    return;
  }
  const values=stage==='result'?simulation.result:stage==='measuring'?oximeter:null;
  simulation.returnFrom={
    stage,target,rewind,view:visualState(),copy:journeyCopy(simulation,sensorIssue()),values:{oxygen:values?.oxygen??null,pulse:values?.pulse??null},
    layers:currentReadoutLayers(),tracks:readingTracks(),frame:materialFrame(),
  };
  setStage('returning',true);
}

function openDialog({ title, body, confirm, cancel = 'Close', apply, source }) {
  if (activeDialog) return;
  const before = source??root.activeElement;
  activeDialog = { before, apply };
  byId('modal-title').textContent = title;
  byId('modal-detail').textContent = body;
  byId('modal-confirm').textContent = confirm ?? '';
  byId('modal-confirm').hidden = !confirm;
  byId('modal-cancel').textContent = cancel;
  content.inert = true;
  host.modal(true);
  modal.hidden = false;
  byId('modal-cancel').focus({ preventScroll: true });
}

function closeDialog(restoreFocus = true) {
  const clicked = activeDialog?.before;
  activeDialog = null;
  modal.hidden = true;
  content.inert = false;
  host.modal(false);
  if (restoreFocus && clicked && !clicked.closest('[hidden]') && !clicked.disabled) {
    clicked.focus({ preventScroll: true });
  }
}

byId('modal-cancel').addEventListener('click', () => closeDialog());
byId('modal-confirm').addEventListener('click', () => {
  const apply = activeDialog?.apply;
  closeDialog(false);
  apply?.();
});
root.addEventListener('keydown', event => {
  if (!activeDialog) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeDialog();
  } else if (event.key === 'Tab') {
    const buttons = [...modal.querySelectorAll('button:not([hidden])')];
    const index = buttons.indexOf(root.activeElement);
    const next = (index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus({ preventScroll: true });
  }
});

function markSaved() {
  const s=simulation;
  if(!s.pending||!s.releaseConfirmed||!host.record(s.captureId,s.pending))return false;
  s.receipts[s.captureId]??={...s.pending};
  s.replaced=!!s.result && s.savedId!==s.captureId;
  s.result=host.snapshot().result??s.pending;s.resultSand=s.pendingSand;s.savedId=s.captureId;
  s.pending=null;s.pendingTrend=null;s.saveProblem=null;s.retesting=false;
  checkpoint();
  setStage('result',true);
  return true;
}

function saveAfterRelease(retry=false) {
  const s=simulation;
  if(!retry&&['save','unknown'].includes(s.fault)){
    if(s.fault==='unknown')s.receipts[s.captureId]??={...s.pending};
    s.saveProblem=s.fault==='save'?'saveFailed':'saveUnknown';
  }else if(markSaved())return;
  else s.saveProblem='saveUnknown';
  setStage(s.saveProblem,true);
}

function saveAgain(checkOnly=false) {
  if(!simulation.pending || !simulation.releaseConfirmed) return;
  if(checkOnly && !simulation.receipts[simulation.captureId]){
    simulation.saveProblem='saveFailed';checkpoint();setStage('saveFailed',true);return;
  }
  saveAfterRelease(true);
}

function deferMeasurement() {
  const s=simulation;
  if(liveViews.has(s.stage)){requestStop('defer');return;}
  if(s.result){cancelReading();return;}
  goToNext();
}

const deviceActions = {
  start() {
    const s=simulation;
    if(s.stage!=='ready'||!s.connected)return;
    s.replaced=false;s.failure=null;s.afterStop=null;s.saveProblem=null;
    s.releaseConfirmed=false;s.checkingRelease=false;s.captureId=host.begin();if(s.captureId==null)return;s.recovered=false;
    s.startFrom=preparationAt(s.age,lessMotion.checked);
    const pressed=pressedAt===null?0:Math.min(80,Math.max(0,motionClock-pressedAt));
    if(lessMotion.checked)return setStage('acquiring',true);
    setStage('starting');s.age=pressed;s.remaining-=pressed;placeChoreography();
  },
  connect() {
    if(simulation.stage!=='ready'||simulation.link==='connecting')return;
    simulation.link='connecting';simulation.linkAge=0;renderInterface();
  },
  stop() {
    if(!liveViews.has(simulation.stage)||simulation.stage==='stopping'||simulation.checkingRelease)return;
    requestStop('ready');
  },
  retry() {
    if(['acquiring','interrupted','measuring'].includes(simulation.stage)){requestStop('retry');return;}
    simulation.retesting=!!simulation.result;
    setStage('ready',true);
  },
  retest() {
    if(simulation.stage!=='result')return;
    if (!host.retest()) return;
    simulation.retesting=true;
    leaveReadouts('ready',true);
  },
  previous:cancelReading,saveAgain,checkSave:()=>saveAgain(true),defer:deferMeasurement,skip:deferMeasurement,next:goToNext,back:()=>host.leave('back'),
  checkRelease(){
    const s=simulation;
    if(!['releasing','stopping'].includes(s.stage)||s.checkingRelease)return;
    if(!s.connected){openDialog({title:'Oximeter disconnected',body:'Reconnect the oximeter, then check the device status again.'});return;}
    s.checkingRelease=true;s.pollAge=0;renderInterface();
  },
  end(source) {
    if(simulation.retesting&&simulation.stage==='ready'){cancelReading();return;}
    if(liveViews.has(simulation.stage)||simulation.pending)return;
    if(host.directEnd){
      if(simulation.stage==='result')host.leave('end',source??resultEnd);
      return;
    }
    if(endLabel()==='Exit session'){
      host.leave('end');
      return;
    }
    openDialog({title:'End this session?',body:simulation.result?'Your recorded oxygen and pulse readings will be in the summary.':'Oxygen and pulse will be shown as not recorded.',
      confirm:window.ANOVATOR_FOOTER_H10?'End':'End session',cancel:'Continue',apply:()=>host.leave('end'),source});
  }
};

const startButton = screen.querySelector('[data-action="start"]');
function primePress() {
  if (simulation.stage === 'ready' && simulation.connected) pressedAt ??= motionClock;
}
startButton.addEventListener('pointerdown',e=>{ if (e.button===0) primePress(); });
startButton.addEventListener('keydown',e=>{ if (e.key===' ' || e.key==='Enter') primePress(); });
for (const name of ['pointercancel','pointerleave','blur']) {
  startButton.addEventListener(name,()=>{ if (simulation.stage === 'ready') pressedAt=null; });
}
content.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled || button.closest('[hidden],[inert]') || content.inert) return;
  const action=button.dataset.action;
  const apply=deviceActions[action];
  if(simulation.stage!=='result'||!['next','retest'].includes(action)||lessMotion.checked||!host.automatic()||!button.animate){
    apply?.();
    return;
  }
  if(resultPress)return;
  const currentScale=Math.min(1,Math.max(.978,Number.parseFloat(getComputedStyle(button).scale)||1));
  const pressMs=Math.round(80*(currentScale-.978)/.022);
  const duration=pressMs+160;
  const animation=button.animate([
    {scale:currentScale,easing:'cubic-bezier(.4,0,.2,1)'},
    {scale:.978,offset:pressMs/duration,easing:'cubic-bezier(.22,1,.36,1)'},
    {scale:1,offset:(pressMs+140)/duration},
    {scale:1},
  ],{duration});
  resultPress=animation;
  animation.finished.then(()=>{
    if(!disposed&&!activeDialog&&simulation.stage==='result'&&!element.closest('.device')?.querySelector('.assessment-end-dialog[open]'))apply();
  },()=>{}).finally(()=>{if(resultPress===animation)resultPress=null;});
});
byId('device-title').tabIndex=-1;
connected.addEventListener('change',updateSensor);
contact.addEventListener('change',updateSensor);
function trackScale() {
  const width = shell.clientWidth;
  screen.style.setProperty('--zoom', width / 941);
  if (!material || !width) return;
  const pixels = Math.min(941, Math.round(width * Math.min(2, devicePixelRatio || 1)));
  if (pixels !== drawnSize) {
    drawnSize = pixels;
    material.resize(pixels);
    invalidateDrawing = true;
  }
}
const resizeObserver=new ResizeObserver(trackScale);
resizeObserver.observe(shell);

function activateFallback(error) {
  if (disposed) return;
  console.warn('E02 WebGL rendering fallback', error);
  const replacement = canvas.cloneNode(false);
  canvas.replaceWith(replacement);
  canvas = replacement;
  setMaterial(buildFallbackGrain(canvas,sandSurface));
}

function setMaterial(renderer) {
  material = renderer;
  drawnSize = 0;

  screen.dataset.renderer = material.kind;
  trackScale();
}

async function initializeMaterial() {
  try {
    const plate = await loadSandPlate(embedded.plate);
    sandSurface = new SandSurface(embedded.opticalProfile,plate);
    const THREE = await three();
    if(disposed)return;
    setMaterial(buildThreeGrain(canvas,THREE,sandSurface));
    canvas.addEventListener('webglcontextlost', () => activateFallback('WebGL context lost'), { once: true });
  } catch (error) {
    activateFallback(error);
  }
}

function advanceMeasurement(dt) {
  const s=simulation,stage=s.stage;
  if(stage==='ready'&&s.link==='connecting') {
    s.linkAge+=dt;
    if(s.linkAge>=reviewDelay.connection) {
      s.connected=s.fault!=='connect';connected.checked=s.connected;s.link=s.connected?'connected':'failed';host.connected(s.connected);renderInterface();checkpoint();
    }
  }
  if(stage==='interrupted'||stage==='acquiring'&&(sensorIssue()||s.fault==='start')) {
    const before=s.issueAge;s.issueAge+=dt;s.panelAge=Math.min(s.panelAge+dt,1100);
    if(before<reviewDelay.delayed && s.issueAge>=reviewDelay.delayed)renderInterface();
    if(s.issueAge>=reviewDelay.expired){
      s.failure=s.fault==='start'?'start':'signal';
      if(activeDialog)closeDialog(false);
      requestStop('failed');
    }
    return;
  }
  if(stage==='acquiring') s.issueAge=0;
  if(stage==='stopping'||stage==='releasing'){
    const before=s.age;s.age+=dt;
    if(before<reviewDelay.delayed&&s.age>=reviewDelay.delayed)renderInterface();
    if(s.checkingRelease)s.pollAge+=dt;
    const polled=s.checkingRelease&&s.connected&&s.pollAge>=reviewDelay.connection;
    if(s.age<reviewDelay.release||!s.connected||(s.fault==='hold'&&!polled))return;
    if(activeDialog)closeDialog(false);
    s.checkingRelease=false;
    s.releaseConfirmed=true;
    if(stage==='releasing') {if(!host.release(s.captureId,s.pending,s.pendingTrend))return;saveAfterRelease();return;}
    const target=s.afterStop;s.afterStop=null;
    if(!host.stopped(s.captureId))return;
    if(target==='defer'){if(s.result)cancelReading();else goToNext();return;}
    if(target==='ready'||target==='retry'){
      s.pending=null;s.pendingTrend=null;s.pendingSand=null;s.releaseConfirmed=false;
      setStage('ready',true);return;
    }
    setStage(target==='failed'?'failed':'stopped',true);return;
  }
  if(!running()){
    const wasFading=fadingCapture(s);
    s.age=Math.min(2000,s.age+dt);
    if(wasFading&&!fadingCapture(s))renderInterface();
    return;
  }
  if(stage==='acquiring'||stage==='measuring'){
    s.panelAge=Math.min(1100,s.panelAge+dt);if(!material&&!host.directEnd)return;
    if(stage==='measuring'&&sensorIssue()){handleSignal();return;}
  }
  if(stage==='measuring'&&['pulse','oxygen'].includes(s.fault)){
    const before=s.partialAge;s.partialAge+=dt;
    if(before<reviewDelay.delayed&&s.partialAge>=reviewDelay.delayed)renderInterface();
    if(s.partialAge>=reviewDelay.expired){s.failure='partial';if(activeDialog)closeDialog(false);requestStop('failed');return;}
  }
  const step=Math.min(dt,s.remaining);
  s.age+=step;
  if(stage==='measuring'){
    const initial=oximeter.oxygen===null, priorPulse=oximeter.pulse;
    if(oximeter.advance(step,settings.oxygen,settings.pulse,s.fault!=='pulse',s.fault!=='oxygen')){
      if(initial||priorPulse===null&&oximeter.pulse!==null)renderInterface();else updateReadouts(oximeter);
    }
    if(s.recovered&&s.age>=reviewDelay.restore){s.recovered=false;renderInterface();}
  }
  s.remaining-=step;
  if(s.remaining>0)return;
  if(stage==='starting') setStage('acquiring',true);
  else if(stage==='returning') setStage(s.returnFrom.target,true);
  else if(stage==='acquiring')setStage('measuring');
  else if(stage==='measuring'){
    const pair=oximeter.reading();
    if(!pair){s.remaining=500;return;}
    if(activeDialog)closeDialog(false);
    s.pending=Object.freeze(pair);
    s.pendingTrend=oximeter.pulseTrend.slice();
    s.pendingSand=Object.freeze(s.lastSand??materialFrame());
    s.releaseConfirmed=false;
    checkpoint();
    setStage('releasing',true);
  }
  if(dt>step)advanceMeasurement(dt-step);
}

function trendAndRatesAt(age, traceStart, traceDuration) {
  // At this point the eased trace is already in the last part of the plot.
  const rateStart=traceStart+(activeTrend?traceDuration*firstRateTraceTime:0);
  return {
    trace:activeTrend?cue(age,traceStart,traceDuration,ease.glide):1,
    reference:cue(age,rateStart-65,170,ease.result),
    rates:referenceValues.map((_,i)=>cue(age,rateStart+i*rateSpacingMs,rateRevealMs,ease.read)),
  };
}

function outcomeAt(age) {
  return {
    pair:cue(age,0,170,ease.read),
    art:cue(age,0,300,ease.settle),
    separator:cue(age,146,170,ease.enter),
    trend:cue(age,166,170,ease.enter),
    ...trendAndRatesAt(age,traceStartMs,traceDurationMs),
  };
}

function readingTracks() {
  const {stage,age,returnFrom} = simulation;
  if (stage === 'returning') {
    const {tracks:from, rewind} = returnFrom;
    const back=rewind ? 1-cue(age,48,346,ease.glide) : 1;
    return {
      ...from, pair:(from.pair??0)*back,
      next: from.next*(1-cue(age,30,145,ease.retract)),
      tools: from.tools*(1-cue(age,0,140,ease.retract)),
      art: (from.art??0)*(1-cue(age,75,170,ease.retract)),
      separator: (from.separator??0)*(1-cue(age,75,146,ease.retract)),
      trend: (from.trend??0)*(1-cue(age,45,146,ease.retract)),
      trace: (from.trace??0)*(1-cue(age,45,146,ease.retract)),
      reference: (from.reference??0)*(1-cue(age,78,146,ease.retract)),
      rates:from.rates?.map((progress,i)=>progress*(1-cue(age,(from.rates.length-1-i)*26,130,ease.retract))),
    };
  }
  if(stage!=='result')return {...liveLayout,next:0,tools:0};
  const still = lessMotion.checked || simulation.finishStill;
  if(simulation.playExample)return {...completionAt(handoffMs),...outcomeAt(handoffMs),
    ...trendAndRatesAt(still?handoffMs:age,110,620),next:1,tools:1};
  if(fadingCapture(simulation))return {...liveLayout,capture:1-cue(age,0,captureExitMs,ease.retreat),next:0,tools:0};
  const elapsed=(still?handoffMs:age)-captureExitMs;
  const nextDelay = host.directEnd ? 216 : 238, toolDelay = host.directEnd ? 216 : 273;
  return {...completionAt(elapsed),...outcomeAt(elapsed),
    next:cue(elapsed,nextDelay,146,ease.enter),tools:cue(elapsed,toolDelay,146,ease.enter)};
}

function currentReadoutLayers() {
  if (lessMotion.checked) return settledReadouts;
  const {stage, age, panelAge} = simulation;
  if (stage === 'returning') return readoutLayers(age, simulation.returnFrom.layers);
  if (stage === 'starting') return readoutLayers(age - 360);
  if (stage === 'acquiring' || stage === 'measuring') return readoutLayers(panelAge);
  return settledReadouts;
}

function cssProgress(key,value) {
  const number=value.toFixed(4);
  if (styleCache.get(key)===number) return;
  screen.style.setProperty('--'+key,number);
  styleCache.set(key,number);
}

function placeChoreography() {
  const stage = simulation.stage;
  const still = lessMotion.checked;
  const age = simulation.age;
  if (stage==='ready' || stage==='starting') {
    const group = stage==='starting' ? startReturnAt(age,simulation.startFrom) : preparationAt(age,still);
    for (const [name,p] of Object.entries(group)) cssProgress('prep-'+name,p);
    const button = stage==='starting' ? pressScale(age) : pressedAt===null ? 1 : pressScale(Math.min(80,motionClock-pressedAt));
    cssProgress('press-scale',still ? 1 : button);
    cssProgress('press-depth',still ? 0 : (1-button)/.022);
    cssProgress('prep-bridge',stage==='starting' ? cue(age,240,220,ease.travel) : 0);
  }
  const entered = simulation.panelAge;
  const tracks = readingTracks();
  cssProgress('capture-in',tracks.capture??1);
  cssProgress('finish-chrome',tracks.chrome);
  cssProgress('sand-depth',tracks.depth);
  cssProgress('sand-focus',tracks.focus);
  const checking = stage==='acquiring' || stage==='measuring';
  for (const [key,p] of Object.entries(currentReadoutLayers())) cssProgress(key,p);
  const departure = stage==='returning' ? 1-cue(age,0,145,ease.retract) : 1;
  const stop = still ? 1 : cue(entered,194,172,ease.enter)*departure;
  cssProgress('stop-in',stop);
  const warning = byId('measurement-status').hasAttribute('data-issue');
  const initialStatus = !still && checking && !warning ? cue(entered,222,145,ease.enter) : 1;
  cssProgress('status-in',still ? 1 : departure*Math.min(initialStatus,cue(motionClock-statusAt,0,137,ease.result)));
  for (const node of byId('device-instructions').children) {
    const reveal = still ? 1 : cue(motionClock-(lineStarts.get(node)??motionClock),0,155,ease.result);
    const p = reveal.toFixed(4);
    if (node.style.getPropertyValue('--line-in')!==p) node.style.setProperty('--line-in',p);
  }
  cssProgress('next-in',tracks.next);
  cssProgress('result-tools-in',tracks.tools);
  if(screen.hasAttribute('data-result-layout')){
    for(const name of ['pair','art','separator','trend','trace','reference'])cssProgress('result-'+name,tracks[name]??0);
    drawResultTrend(tracks.trace??0);
    for(const [i,value] of referenceValues.entries()){
      const progress=(tracks.rates?.[i]??0).toFixed(4);
      if(value.style.getPropertyValue('--rate-in')!==progress)value.style.setProperty('--rate-in',progress);
    }
    canvas.hidden=true;
  }
  const note=byId('oxygen-release-note');
  if(!note.hidden){
    const visible=1-(still?Number(age>=1500):cue(age,1300,200,ease.retract));
    cssProgress('result-release',visible);
    if(visible===0)note.hidden=true;
  }
  for (const item of resultButtons) {
    const locked = stage!=='result' || (item===nextButton ? tracks.next : tracks.tools)<.53;
    if (item.inert!==locked) item.inert=locked;
  }
}

function materialFrame() {
  const stage = simulation.stage;
  if(['saveFailed','saveUnknown','releasing'].includes(stage))return simulation.pendingSand??referenceSand;
  if(stage==='result')return simulation.resultSand??referenceSand;
  if(stage==='interrupted'||stage==='stopping'){
    const held=simulation.heldSand;
    if(held)return {...held,gain:held.gain*(1-.30*cue(simulation.issueAge||simulation.age,0,460,ease.settle))};
  }
  if(stage==='returning'){
    const prior=simulation.returnFrom.frame??referenceSand;
    return {...prior,gain:prior.gain*(1-cue(simulation.age,130,330,ease.retreat))};
  }
  if(stage==='measuring'&&simulation.recovered&&simulation.heldSand&&oximeter.oxygen===null)return {...simulation.heldSand,gain:.70};
  if(stage==='measuring'&&simulation.fault==='oxygen')return simulation.heldSand?{...simulation.heldSand,gain:.7}:{...referenceSand,birth:0,capture:0,gain:0};
  const live = stage === 'measuring' && !sensorIssue();
  const firstSample = oximeter.samples[0]?.at;
  const hasSample = firstSample !== undefined;
  const elapsed = oximeter.elapsed;
  const reduced = lessMotion.checked;
  const sampleAge = hasSample ? Math.max(0, elapsed - firstSample) : 0;
  const maturity = Math.min(1, oximeter.sampleCount / 6);
  const birth = !live || !hasSample ? 0 :
    reduced ? (oximeter.sampleCount >= 2 ? 1 : .27) :
    Math.max(simulation.birthFloor,cue(sampleAge,150,openingMs,ease.spread));
  const capture = !reduced && live && hasSample ? (.81 + .19 * maturity) * softRamp(birth * 6) : 0;
  const age = last => live && last !== null ? Math.min(1.2, (elapsed - last) / 1000) : 1.2;
  return {
    birth, capture, gain:1, oxygenCohesion:maturity, oxygenAge:age(oximeter.oxygenAt),
    pulseAge:age(oximeter.pulseAt), ...oximeter.sandAt(elapsed),
  };
}

function drawMaterial(time) {
  if (!material || canvas.hidden || !drawnSize) return;
  if (time - lastDraw < 14 || (activeDialog && !invalidateDrawing)) return;
  const frame = materialFrame();
  const sample = Object.values(frame).map(value => value.toFixed(4)).concat(drawnSize).join('/');
  if (!invalidateDrawing && sample === renderedSample) return;
  material.draw(frame);
  if (simulation.stage === 'measuring' && !sensorIssue() && oximeter.sampleCount) {
    simulation.lastSand = frame;
  }
  renderedSample = sample;
  invalidateDrawing = false;
  lastDraw = time;
}

function tick(time) {
  // A late frame should not skip two rate entries in the result sequence.
  const maxStep = simulation.stage==='result'&&!lessMotion.checked ? rateSpacingMs : 110;
  const dt = (lastTick ? Math.min(maxStep,time-lastTick) : 0) * (halfSpeed.checked ? .5 : 1);
  lastTick = time;
  if(stylesReady&&!document.hidden&&host.automatic()){
    motionClock+=dt;
    if(!activeDialog||liveViews.has(simulation.stage))advanceMeasurement(dt);
  }
  placeChoreography();
  drawMaterial(time);
  if(!disposed) frameId=requestAnimationFrame(tick);
}

function dispose() {
  if(disposed)return;
  disposed=true;
  lifetime.abort();
  resultPress?.cancel();
  resizeObserver.disconnect();
  cancelAnimationFrame(frameId);
  material?.dispose?.();
}

function revealStyledSurface() {
  const sheets=[...root.querySelectorAll('link[rel="stylesheet"]')];
  const show=()=>{
    if(disposed||stylesReady||sheets.some(link=>!link.sheet))return;
    trackScale();
    stylesReady=true;
    element.style.removeProperty('opacity');
    element.inert=false;
  };
  const failed=()=>{
    dispose();
    const notice=document.createElement('div');
    notice.style.cssText='padding:72px 24px 24px;color:#f5f5f5;font:inherit';
    const message=document.createElement('p');
    message.setAttribute('role','status');
    message.textContent=reviewFooter?'The test screen could not load.':'血氧画面未能加载。';
    notice.append(message);
    if(host.retryView){
      const retry=document.createElement('button');
      retry.type='button';
      retry.textContent=reviewFooter?'Try again':'重试';
      retry.style.cssText='min-height:40px;padding:0 18px;border:0;border-radius:20px;background:#d70960;color:#fff;font:inherit;cursor:pointer';
      retry.addEventListener('click',host.retryView,{once:true});
      notice.append(retry);
    }
    root.replaceChildren(notice);
    element.style.removeProperty('opacity');
    element.inert=false;
  };
  for(const sheet of sheets){
    sheet.addEventListener('load',show,{once:true,signal:lifetime.signal});
    sheet.addEventListener('error',failed,{once:true,signal:lifetime.signal});
  }
  show();
}


// Only durable material/measurement state crosses into the session. Live samples
// must reacquire after a page refresh. A released pair can retry the same receipt.
function checkpoint() {
  if(restoring||disposed)return;
  const s=simulation;
  host.checkpoint({
    stage:s.stage, captureId:s.captureId, savedId:s.savedId, resultSand:s.resultSand,
    pending:s.pending, pendingTrend:s.pendingTrend, pendingSand:s.pendingSand, releaseConfirmed:s.releaseConfirmed,
    receiptSeen:!!s.receipts[s.captureId], saveProblem:s.saveProblem, afterStop:s.afterStop,
    failure:s.failure, replaced:s.replaced, link:s.link, fault:s.fault, contact:s.contact,
    settings:{...settings}, reduced:host.directEnd?directReduceOverride:lessMotion.checked, slow:halfSpeed.checked
  });
}



function restore() {
  const initial=host.snapshot(), s=simulation, cache=initial.cache||{};
  s.result=initial.result;
  s.savedId=initial.savedId;
  s.retesting=initial.retest;
  s.resultSand=s.result?(cache.resultSand||referenceSand):null;
  connected.checked=s.connected=initial.connected;
  s.link=s.connected?'connected':cache.link==='failed'?'failed':'offline';
  contact.checked=s.contact=cache.contact!==false;
  s.fault=cache.fault||'normal';
  Object.assign(settings,cache.settings);
  if(typeof cache.reduced==='boolean')applyMotionOverride(cache.reduced);
  halfSpeed.checked=!!cache.slow;
  syncMotionPreference();
  if(initial.acq){
    s.captureId=initial.acq.id;
    const same=cache.captureId===s.captureId;
    s.pending=initial.acq.oxygenPair||(same?cache.pending:null);
    s.pendingTrend=initial.acq.pulseTrend||(same?cache.pendingTrend:null);
    if(s.pending)s.pendingSand=cache.pendingSand||referenceSand;
    s.releaseConfirmed=!!initial.acq.oxygenPair;
    if(same&&cache.receiptSeen)s.receipts[s.captureId]=s.pending;
    if(initial.stopping){s.afterStop=cache.afterStop||'stopped';s.failure=cache.failure;setStage('stopping');}
    else if(s.releaseConfirmed){s.saveProblem=cache.saveProblem||'saveUnknown';setStage(s.saveProblem);}
    else if(s.pending){setStage('releasing');}
    else setStage('acquiring');
  }else if(initial.resultView&&s.result){
    s.playExample=!!s.result.example&&!!host.takeExampleAnimation?.();
    s.replaced=!!cache.replaced;s.retesting=false;setStage('result');
  }else if(initial.stopped&&['failed','stopped'].includes(cache.stage)&&cache.captureId===initial.stopped){
    s.captureId=cache.captureId;s.failure=cache.failure;setStage(cache.stage);
  }else setStage('ready');
  restoring=false;checkpoint();
}

function configure(key,value) {
  const s=simulation;
  if(key==='oxygen'||key==='pulse'){settings[key]=Number(value);}
  else if(key==='connected'){connected.checked=!!value;updateSensor();host.connected(s.connected);}
  else if(key==='contact'){contact.checked=!!value;updateSensor();}
  else if(key==='reduced'){applyMotionOverride(value);}
  else if(key==='slow'){halfSpeed.checked=!!value;}
  else if(key==='fault'){
    const before=s.fault;s.fault=value;
    if(value==='connect'&&s.stage==='ready'){connected.checked=false;s.connected=false;s.link='offline';host.connected(false);}
    if(value==='pulse'&&before!==value){oximeter.invalidatePulse();s.partialAge=0;}
    if(value==='oxygen'&&before!==value){s.heldSand=s.lastSand;oximeter.invalidateOxygen();s.partialAge=0;}
    handleSignal();
  }
  renderInterface();checkpoint();
}
restore();
trackScale();
revealStyledSurface();
initializeMaterial();
frameId=requestAnimationFrame(tick);
return {
  configure, refresh:renderInterface,
  end:source=>deviceActions.end(source),
  step() {if(!host.automatic()){motionClock+=500;advanceMeasurement(500);placeChoreography();drawMaterial(performance.now());}},
  dispose
};
};
