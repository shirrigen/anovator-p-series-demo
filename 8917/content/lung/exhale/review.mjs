import { examples, instrument, opticalMotion, reading, sampleDemo, sampleHeld } from './breath.mjs?v=8d139d0d288d';
import { buildInflow, field, tailDuration } from './inflow.mjs?v=7baeb5ab3add';
import {makeBreathReceipt} from './receipt.mjs';

const el = id => document.getElementById(id);
const device = el('device'), viewport = el('viewport'), canvas = el('membrane');
const readout = el('readout');
const timeline = el('timeline'), exampleSelect = el('example'), hold = el('hold');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const embedded=document.documentElement.classList.contains('embedded');
const armed=embedded && new URLSearchParams(location.search).get('armed')==='1';
const flowURL=new URL('/anovator-p-series-demo/8917/',location.origin).href;
let delivered=false, hostPaused=false, firstFrameSent=false, startReceived=false;
const idleLead = 1.2, settleTime = tailDuration;
const completionHold = .32; // The saved reading carries through the optical handoff.
let stage = 'ready', mode = 'demo', running = !embedded && !reduced.matches;
let followResult=embedded || running, receiptSent=false, recorded=false, completionShown=false, completionAge=0;
let labResult=null,labReady=false;
const requestedExample=new URLSearchParams(location.search).get('example');
const initialExample=embedded?(Object.hasOwn(examples,requestedExample)?requestedExample:'low'):'typical';
let finish = 'balance-magenta', selected = examples[initialExample];
let demoSpeed = 1;
const demoTrack = example => buildInflow(t=>sampleDemo(t,example),example.seconds);
let track=demoTrack(selected);
let maxHeldTime=1;
while(sampleHeld(maxHeldTime).volume<instrument.maxMl) maxHeldTime*=2;
const heldTrack=buildInflow(sampleHeld,maxHeldTime);
let elapsed = 0, idle = 0, settles = 0, lead = idleLead, previous, pending;
let size = 512, forceUI = true, lastUIText = -Infinity, scene;
const digits = Array.from({length:4}, () => document.createElement('span'));
el('number').append(...digits);
for (const [key, example] of Object.entries(examples)) exampleSelect.add(new Option(example.label, key));
exampleSelect.value = initialExample;
if(embedded){
  el('screen-title').textContent='Vital capacity';
  el('home').setAttribute('aria-label','Home');el('home').title='Home';
  el('end-session').hidden=false;
  el('end-session').onclick=()=>parent.postMessage({type:'lung-end'},location.origin);
}

function requestFrame() {
  if (pending === undefined && !document.hidden) pending = requestAnimationFrame(paint);
}

function redraw() {
  forceUI = true;
  requestFrame();
}

function setStage(next) {
  if (stage !== next) { stage = next; forceUI = true; }
}

function clearLabResult(){
  labResult?.remove();labResult=null;labReady=false;device.inert=false;
}
function prepareLabResult(){
  const url=new URL(flowURL);
  url.search=new URLSearchParams({variant:'motion',results:'scene',project:'lung',lungLab:'1',
    lungReview:mode==='manual'?'manual':exampleSelect.value});
  if(mode==='manual')url.searchParams.set('held',String(elapsed));
  labResult=document.createElement('iframe');
  labResult.className='lab-result';labResult.title='Vital capacity result';labResult.inert=true;
  labResult.referrerPolicy='origin';labResult.src=url.href;viewport.append(labResult);
}
if(!embedded)addEventListener('message',event=>{
  if(event.origin!==new URL(flowURL).origin || event.source!==labResult?.contentWindow ||
     event.data?.type!=='lung-lab-result-ready')return;
  labReady=true;redraw();
});

function reset(autoplay = false, wait = 0) {
  clearLabResult();
  followResult=autoplay;delivered=false;receiptSent=false;recorded=false;completionShown=false;completionAge=0;
  mode = 'demo'; running = autoplay; lead = wait; idle = 0; elapsed = 0; settles = 0;
  previous = performance.now();
  hold.setAttribute('aria-pressed','false');
  hold.textContent = '按住模拟吹气';
  timeline.max = selected.seconds;
  timeline.value = 0;
  timeline.disabled = false;
  setStage(autoplay && !wait ? 'capturing' : 'ready');
  redraw();
}

function finishValidBreath(){
  if(!followResult || delivered || hostPaused || document.hidden)return;
  if(!receiptSent){
    const receipt=mode==='manual' ? makeBreathReceipt(sampleHeld,elapsed) :
      makeBreathReceipt(t=>sampleDemo(t,selected),elapsed,selected.rating);
    if(!receipt)return;
    receiptSent=true;
    if(embedded)parent.postMessage({type:'lung-record',receipt},location.origin);
    else {recorded=true;prepareLabResult();}
  }
  if(!recorded || !completionShown || completionAge<completionHold || (!embedded && !labReady))return;
  delivered=true;
  if(embedded){
    parent.postMessage({type:'lung-result-ready'},location.origin);
  }else{
    device.inert=true;labResult.inert=false;labResult.dataset.visible='';
    if(!document.activeElement?.closest('.review'))labResult.focus({preventScroll:true});
  }
}

function endBreath() {
  setStage('ended');
  running = false;
  settles = 0;
}

function advance(now) {
  const speed = mode==='demo' ? demoSpeed : 1;
  const seconds = previous === undefined ? 0 : Math.max(0,(now-previous)/1000);
  const dt = seconds*speed;
  previous = now;
  if(hostPaused)return;
  if (stage === 'ended') {
    settles=Math.min(settleTime,settles+dt);
    if(completionShown)completionAge+=seconds;
    return;
  }
  if (!running) return;
  let active = dt;
  if (stage === 'ready') {
    const portion = Math.min(lead, active);
    idle += portion; lead -= portion; active -= portion;
    if (lead > 0) return;
    setStage('capturing');
  }
  elapsed += active;
  if (mode === 'demo' && elapsed >= selected.seconds) {
    elapsed = selected.seconds;
    endBreath();
  }
}

const messages = {
  ready: ['Ready','Waiting for breath','Breathe in fully, then blow steadily.'],
  onset: ['Sensing','Breath detected','Keep blowing steadily.'],
  collecting: ['','Exhaling','Keep blowing until you have breathed out fully.'],
  over: ['Above range','Exhaling','Volume exceeds the instrument range.'],
  finishing: ['','Finishing measurement','You can lower the spirometer.'],
  ended: ['','Measurement complete','You can lower the spirometer.'],
  lowEnd: ['Below range','Exhalation ended','Too little volume was captured. You can try again.'],
  highEnd: ['Above range','Exhalation ended','This breath exceeded the instrument range.'],
};
let previousMessage;
function updateInterface(sample, now) {
  const result = reading(sample.volume);
  let key = 'ready';
  if (stage === 'capturing') key = { below:'onset', within:'collecting', above:'over' }[result.band];
  if (stage === 'ended') key = { below:'lowEnd', within:recorded || !followResult ? 'ended':'finishing', above:'highEnd' }[result.band];
  const [message, status, guide] = messages[key];
  const hasNumber = !message;
  device.dataset.stage = stage; device.dataset.band = result.band;
  device.toggleAttribute('data-complete',key==='ended');
  if (key !== previousMessage) {
    el('message').textContent = message;
    el('state').textContent = status;
    el('guidance').textContent = guide;
    el('announcement').textContent = key==='ended'
      ? 'Measurement complete. '+result.ml.toLocaleString('en-US')+' milliliters.' : status+'. '+message;
    el('message').hidden = hasNumber;
    for (const id of ['quantity','number','unit']) el(id).hidden = !hasNumber;
    el('readout').dataset.warning = String(['over','lowEnd','highEnd'].includes(key));
    el('elapsed').hidden = stage === 'ready';
    el('device-action').textContent = stage === 'ended' ? 'Try again' : 'Start';
    previousMessage = key;
    forceUI = true;
  }
  if (!forceUI && now - lastUIText < 90) return;
  lastUIText = now; forceUI = false;
  if (hasNumber) {
    const value = String(result.ml);
    digits.forEach((slot, i) => { slot.hidden = i >= value.length; slot.textContent = value[i] || ''; });
    el('number').setAttribute('aria-label', value);
  }
  const t = sample.t.toFixed(1);
  el('elapsed').textContent = t + ' s';
  el('position').textContent = mode === 'manual' ? t + ' 秒' : t + ' / ' + selected.seconds.toFixed(1) + ' 秒';
  timeline.disabled = mode === 'manual';
  timeline.max = mode === 'manual' ? Math.max(1,elapsed) : selected.seconds;
  timeline.value = sample.t;
  el('play').disabled = mode === 'manual' && stage === 'capturing';
  el('slow').disabled = el('play').disabled;
  el('play').textContent = running ? '暂停' : stage === 'ended' ? '再播放' : stage === 'ready' ? '播放样例' : '继续';
}

function paint(now) {
  pending = undefined;
  advance(now);
  const sample = mode === 'manual' ? sampleHeld(elapsed) : sampleDemo(elapsed, selected);
  const tail = stage==='ended' ? settles : 0;
  const inflow = reduced.matches
    ? {bubbles:[],ambient:stage==='ready' ? 1:0,depthField:stage==='ready' ? 0:1,visualMl:sample.volume}
    : (mode==='manual' ? heldTrack:track).frame(sample.t,sample.volume,tail);
  const motion = opticalMotion(sample,inflow.visualMl);
  // Fit the two small labels inside the optical opening, including on a short breath.
  const room = Math.min(1, Math.max(0, (motion.diameter-174)/41)).toFixed(2);
  if (readout.style.getPropertyValue('--room')!==room) readout.style.setProperty('--room',room);
  const settling = stage === 'ended' ? 1 - settles / settleTime : 1;
  const wake = idle*500 + motion.motionMs + (stage === 'ended' ? 140*(1-settling*settling) : 0);
  if (scene) {
    const geometry = scene.draw('M00', {
      size, viewport:field, inflow, layer:'both', localDeformation:!reduced.matches,
      time:reduced.matches ? 0 : wake, finish,
      diameterFraction:motion.diameter/field.width, airflow:motion.airflow*settling, filled:motion.filled,
    });
    canvas.dataset.textures = geometry.textures;
    canvas.dataset.diameter = motion.diameter.toFixed(2);
    canvas.dataset.finish = finish;
    canvas.dataset.incoming = inflow.bubbles.filter(b=>b.alpha>.05).length;
    canvas.dataset.contacts = geometry.contactCount;
    canvas.dataset.depthCues = geometry.depthCues;
  }
  // A valid reading stays in view as the last parcels merge. Only a failed capture offers a retry.
  const crossesFooter = stage === 'ended' && inflow.bubbles.some(bubble =>
    bubble.event.side === 'bottom' && bubble.flight < .24);
  const validEnd=stage==='ended' && reading(sample.volume).band==='within';
  const hideFooter = stage === 'capturing' || validEnd || (armed && stage==='ready') || crossesFooter;
  const footer = el('device-bottom');
  if (footer.hidden !== hideFooter) footer.hidden = hideFooter;
  if(validEnd)finishValidBreath();
  updateInterface(sample, now);
  if(validEnd && recorded && !completionShown){completionShown=true;completionAge=0;}
  if(armed && !firstFrameSent){
    firstFrameSent=true;parent.postMessage({type:'lung-view-ready'},location.origin);
  }
  if (!hostPaused && (running || (stage==='ended' && settles<settleTime) ||
    (validEnd && followResult && recorded && !delivered && completionAge<completionHold))) requestFrame();
}

function toggle() {
  if (mode === 'manual' && stage === 'capturing') return;
  if (stage === 'ended' || (stage === 'ready' && !running)) { reset(true); return; }
  advance(performance.now());
  if (stage !== 'ended'){running=!running;if(running)followResult=true;}
  redraw();
}

function startHeld() {
  if (mode === 'manual' && stage === 'capturing') return;
  reset(true);
  mode = 'manual';
  hold.setAttribute('aria-pressed','true');
  hold.textContent = '松开结束吹气';
}

function releaseHeld() {
  if (mode !== 'manual' || stage !== 'capturing') return;
  advance(performance.now());
  endBreath();
  hold.setAttribute('aria-pressed','false');
  hold.textContent = '按住模拟吹气';
  redraw();
}

el('home').onclick = () => embedded ? parent.postMessage({type:'lung-home'},location.origin) : reset();
el('device-action').onclick = () => {if(stage==='ready' || (stage==='ended' && device.dataset.band!=='within'))reset(true);};
if(embedded)window.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();parent.postMessage({type:'lung-home'},location.origin);}
});
if(embedded)window.addEventListener('message',event=>{
  if(event.origin!==location.origin || event.source!==parent)return;
  if(event.data?.type==='lung-start' && armed && !startReceived){
    startReceived=true;hostPaused=event.data.paused===true;reset(true,idleLead);
  }else if(event.data?.type==='lung-recorded' && receiptSent && stage==='ended'){
    recorded=true;previous=performance.now();redraw();
  }else if(event.data?.type==='lung-paused'){
    hostPaused=event.data.paused===true;previous=performance.now();redraw();
  }
});
el('replay').onclick = () => reset(true, idleLead);
el('play').onclick = toggle;
el('slow').onclick = () => {
  advance(performance.now());
  demoSpeed=demoSpeed===1 ? .5 : 1;
  el('slow').setAttribute('aria-pressed',String(demoSpeed===.5));
  redraw();
};
exampleSelect.onchange = () => {
  selected=examples[exampleSelect.value];
  track=demoTrack(selected);
  reset(true,.5);
};
timeline.oninput = () => {
  clearLabResult();
  followResult=false;recorded=false;receiptSent=false;completionShown=false;completionAge=0;delivered=false;
  mode = 'demo'; running = false; idle = 0; lead = 0; elapsed = Number(timeline.value);
  setStage(elapsed === 0 ? 'ready' : elapsed >= selected.seconds ? 'ended' : 'capturing');
  settles = settleTime;
  previous = undefined;
  redraw();
};
for (const radio of document.querySelectorAll('input[name=material]')) {
  radio.onchange = () => {
    if(labResult){clearLabResult();followResult=false;}
    finish = radio.value;
    device.style.setProperty('--accent', finish === 'gold' ? '#dfbc8a' : '#ef518c');
    redraw();
  };
}
if (new URLSearchParams(location.search).get('finish')==='gold') {
  const gold=document.querySelector('input[value=gold]');
  gold.checked=true;
  gold.onchange();
}
hold.onpointerdown = event => {
  if (event.button !== 0 || !event.isPrimary) return;
  hold.setPointerCapture(event.pointerId);
  startHeld();
};
for (const event of ['pointerup','pointercancel','lostpointercapture','blur']) hold.addEventListener(event, releaseHeld);
hold.onkeydown = event => {
  if (![' ','Enter'].includes(event.key)) return;
  event.preventDefault();
  if (!event.repeat) startHeld();
};
hold.onkeyup = event => {
  if (![' ','Enter'].includes(event.key)) return;
  event.preventDefault();
  releaseHeld();
};
window.addEventListener('blur',releaseHeld);
document.addEventListener('visibilitychange',() => {
  if (document.hidden) {
    releaseHeld();
    cancelAnimationFrame(pending);
    pending = undefined;
  }
  previous = undefined;
  if (!document.hidden) redraw();
});
reduced.addEventListener('change',redraw);
function resize() {
  const width = viewport.getBoundingClientRect().width;
  viewport.style.setProperty('--scale', width/360);
  size = Math.max(240, Math.min(1200,Math.round(width*Math.max(1.5,devicePixelRatio))));
  redraw();
}
function setupGraphics() {
  try {
    scene = window.ThreeGold.makeRenderer(canvas);
    canvas.dataset.engine = 'three-webgl';
    el('problem').hidden = true;
  } catch (err) {
    scene = null;
    el('problem').hidden = false;
    el('problem').textContent = '浏览器的 WebGL 暂不可用。请在启用图形加速的浏览器中观看曲面。';
    console.error(err);
  }
}
canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); scene = null; });
canvas.addEventListener('webglcontextrestored', () => { setupGraphics(); redraw(); });
setupGraphics();
resize();
new ResizeObserver(resize).observe(viewport);
if(armed)reset(false);
redraw();
