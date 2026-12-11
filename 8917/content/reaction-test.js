(function () {
  'use strict';

  const rounds = 5;
  const hands = ['left', 'right'];
  let sharedRenderer;

  function loadTileRenderer() {
    // The host provides the RT01 shader, geometry and device-relative shader URLs.
    const renderer = document.getElementById('host')?.contentWindow?.ANOVATOR_REACTION_RENDERER;
    if (!renderer) return Promise.resolve(null);
    sharedRenderer ??= renderer.create().catch(() => null);
    return sharedRenderer;
  }

  function average(values) {
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  }

  function receipt(trials, errors) {
    const handMean = hand => average(trials.filter(t => t.hand === hand).map(t => t.response));
    return {
      reaction: average(trials.map(t => t.response)),
      count: trials.length,
      release: average(trials.map(t => t.release)),
      movement: average(trials.map(t => t.movement)),
      leftMs: handMean('left'), rightMs: handMean('right'),
      errors, trials: trials.map(t => ({ ...t }))
    };
  }

  // Five prerecorded response intervals for the isolated design preview, in milliseconds.
  const previewTrials = [
    ['left', 470, 390], ['right', 510, 400], ['left', 460, 380],
    ['right', 500, 410], ['left', 480, 390]
  ].map(([hand, release, movement]) => ({hand, release, movement, response:release + movement}));
  function toRecord(data) {
    const schema=[['reaction','Mean response time','ms'],['count','Valid responses',''],['release','Cue to lift','ms'],
      ['movement','Lift to tap','ms'],['leftMs','Left hand','ms'],['rightMs','Right hand','ms'],['errors','Invalid attempts','']];
    const replay=data.preview===true;
    return {testId:'agility',source:replay?'8917-reaction-poor-example':'8916-touch-review',trials:data.trials,
      ...(replay?{rating:'Poor'}:{}),values:schema.map(([id,label,unit])=>({id,label,unit,value:data[id]}))};
  }
  function reviewRecord() {return toRecord({...receipt(previewTrials,0),preview:true});}

  function mount(container, { onComplete } = {}) {
    const el = document.createElement('section');
    el.className = 'rt-assay';
    el.setAttribute('aria-label', 'Reaction time measurement');
    el.innerHTML = `<div class="rt-work">
      <div class="rt-focus" role="status" aria-live="polite" aria-atomic="true">
        <div class="rt-round"></div><h2></h2><p></p>
      </div>
      <div class="rt-field">
        <div class="st-react-grid rt-grid" role="group" aria-label="Response tiles">
          <div class="st-react-surface" aria-hidden="true"></div>
          ${Array.from({length:9}, (_, i) => '<button type="button" data-rt-tile="'+i+'" aria-label="Tile '+(i+1)+'"></button>').join('')}
        </div>
        <span class="st-react-receipt" hidden aria-hidden="true"></span>
      </div>
      <div class="rt-docks" role="group" aria-label="Finger resting pads">
        ${hands.map(hand => '<button type="button" data-rt-hand="'+hand+'" aria-label="'+hand+' index finger resting pad"><i aria-hidden="true"><span></span></i><span>'+hand[0].toUpperCase()+hand.slice(1)+' index</span></button>').join('')}
      </div>
    </div>`;
    container.appendChild(el);
    const grid = el.querySelector('.rt-grid');
    const tiles = Array.from(el.querySelectorAll('[data-rt-tile]'));
    const pads = Array.from(el.querySelectorAll('[data-rt-hand]'));
    const heading = el.querySelector('h2'), detail = el.querySelector('p'), round = el.querySelector('.rt-round');
    const trials = [], contacts = new Map();
    const events = new AbortController();
    let hand = 'left', state = 'park', error = '', errors = 0;
    let timer = 0, cueFrame = 0, cueAt = 0, releaseAt = 0, target = -1, previous = -1;
    let renderer, destroyed = false, paused = false, rendererState = 'waiting', rendererTime = 0;
    const handName = () => hand[0].toUpperCase()+hand.slice(1);
    const prompts = {
      park: () => ['Rest your '+hand+' finger.', 'Press and hold its pad below.'],
      wait: () => ['Watch the grid.', 'Lift your '+hand+' finger and tap the lit tile.'],
      lit: () => ['Watch the grid.', 'Lift your '+hand+' finger and tap the lit tile.'],
      returning: () => ['Return to your pad.', 'Place your '+hand+' finger back to confirm the tap.'],
      retry: () => [error, 'Hold the '+hand+' pad to retry this response.'],
      done: () => ['Measurement complete.', 'All five responses recorded.']
    };

    function cancelClock() {
      clearTimeout(timer);
      cancelAnimationFrame(cueFrame);
    }
    function update() {
      el.dataset.rtState = state;
      el.dataset.rtSide = hand;
      const copy = prompts[state]();
      // Present the stimulus by changing one tile. The rest of the interface stays at rest.
      if (heading.textContent !== copy[0]) heading.textContent = copy[0];
      if (detail.textContent !== copy[1]) detail.textContent = copy[1];
      const num = Math.min(rounds, trials.length + (state === 'returning' ? 0 : 1));
      const roundText = 'Response '+num+' of '+rounds;
      if (round.textContent !== roundText) round.textContent = roundText;
      for (const pad of pads) {
        const side = pad.dataset.rtHand;
        pad.toggleAttribute('data-active', state !== 'done' && side === hand);
        pad.toggleAttribute('data-held', contacts.has(side));
      }
      rendererState = state === 'lit' ? 'lit' : state === 'returning' ? 'receipt' : 'waiting';
      rendererTime = performance.now();
      tiles.forEach((tile, i) => {
        tile.toggleAttribute('data-lit', i === target && state === 'lit');
        tile.toggleAttribute('data-hit', i === target && state === 'returning');
        tile.setAttribute('aria-label', (i === target && state === 'lit' ? 'Lit tile ' : 'Tile ')+(i+1));
      });
      renderer?.mount(grid, {phase:rendererState,target}, rendererTime);
    }
    function invalid(message) {
      cancelClock();
      errors++;
      state = 'retry'; error = message; target = -1; releaseAt = 0;
      update();
    }
    function arm() {
      if (destroyed || paused || !['park','retry'].includes(state) || !contacts.has(hand)) return;
      cancelClock();
      state = 'wait'; target = -1; releaseAt = 0;
      update();
      timer = setTimeout(() => {
        cueFrame = requestAnimationFrame(() => {
          if (state !== 'wait' || !contacts.has(hand)) return;
          const chosen = Math.floor(Math.random()*tiles.length);
          target = chosen === previous ? (chosen+1)%tiles.length : chosen;
          previous = target; state = 'lit'; cueAt = performance.now(); update();
          timer = setTimeout(() => invalid('No response in time.'),4200);
        });
      },1250+Math.random()*480);
    }
    function touchPad(side, id) {
      if (destroyed || paused || state === 'done' || contacts.has(side)) return;
      contacts.set(side,id);
      if (side === hand && state === 'returning') {
        if (trials.length === rounds) {
          state = 'done'; update();
          onComplete?.(receipt(trials,errors)); return;
        }
        hand = hand === 'left' ? 'right' : 'left';
        target = -1; state = 'park'; update(); arm(); return;
      }
      if (side === hand && state === 'lit' && releaseAt) {
        invalid('Tap the lit tile first.'); return;
      }
      if (side === hand && ['park','retry'].includes(state)) { arm(); return; }
      update();
    }
    function lift(id, canceled=false) {
      const side = hands.find(h => contacts.get(h) === id);
      if (!side) return;
      contacts.delete(side);
      if (side === hand && (state === 'wait' || state === 'lit')) {
        if (canceled) {
          cancelClock(); state='park'; target=-1; update(); return;
        }
        if (state === 'wait') { invalid('Released too soon.'); return; }
        releaseAt = performance.now();
      }
      update();
    }
    function selectTile(index) {
      if (state === 'wait') { invalid('Wait for the light.'); return; }
      if (state !== 'lit') return;
      if (!releaseAt) { invalid('Lift your resting finger.'); return; }
      if (index !== target) { invalid('That tile was dark.'); return; }
      const hit = performance.now();
      const response = Math.round(hit-cueAt), release = Math.round(releaseAt-cueAt);
      trials.push({hand, target:index, response, release, movement:response-release});
      cancelClock(); state = 'returning'; update();
    }
    function suspend() {
      contacts.clear(); cancelClock();
      if (state === 'wait' || state === 'lit') { state='park'; target=-1; }
      if (!destroyed) update();
    }
    const opts = {signal:events.signal};
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const pad = e.target.closest('[data-rt-hand]'), tile = e.target.closest('[data-rt-tile]');
      if (pad) {
        e.preventDefault();
        pad.setPointerCapture(e.pointerId);
        touchPad(pad.dataset.rtHand,e.pointerId);
      } else if (tile) {
        e.preventDefault(); selectTile(Number(tile.dataset.rtTile));
      }
    },opts);
    el.addEventListener('pointermove', e => {
      const side=hands.find(h=>contacts.get(h)===e.pointerId);
      if (!side || side!==hand || !['wait','lit'].includes(state)) return;
      const pad=pads.find(p=>p.dataset.rtHand===side), box=pad.getBoundingClientRect();
      if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom){
        contacts.delete(side); invalid('Lift before tapping.');
      }
    },opts);
    window.addEventListener('pointerup', e => lift(e.pointerId), opts);
    window.addEventListener('pointercancel', e => lift(e.pointerId,true), opts);
    el.addEventListener('keydown',e=>{
      if(e.repeat || ![' ','Enter'].includes(e.key)) return;
      const key='key:'+e.code, pad=e.target.closest('[data-rt-hand]'), tile=e.target.closest('[data-rt-tile]');
      if(pad){e.preventDefault();touchPad(pad.dataset.rtHand,key);}
      if(tile){e.preventDefault();selectTile(Number(tile.dataset.rtTile));}
    },opts);
    window.addEventListener('keyup', e=>lift('key:'+e.code),opts);
    window.addEventListener('blur',suspend,opts);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();},opts);
    update();
    loadTileRenderer().then(value=>{
      if(!destroyed && value){
        renderer=value;
        renderer.mount(grid,{phase:rendererState,target},rendererTime);
      }
    });
    return {pause(){paused=true;suspend();},resume(){paused=false;},destroy() {
      destroyed = true; events.abort(); cancelClock(); contacts.clear();
      renderer?.stop(); el.remove();
    }};
  }

  function reading(record,id) {
    const row = record.values?.find(item => item.id === id && !item.pending);
    const raw = row?.value ?? record[id];
    const val = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  function summary(record) {
    return [['reaction','Response time','ms'],['count','Responses','']].flatMap(([id,label,unit]) => {
      const value=reading(record,id);
      return value===null?[]:[{label,value,unit}];
    });
  }
  function renderResult(record,container) {
    const hero=document.createElement('dl'), detail=document.createElement('dl');
    hero.className='rt-res-hero'; detail.className='rt-res-detail';
    function metric(parent,label,value,unit,cls) {
      if(value===null || value===undefined || value==='')return;
      const group=document.createElement('div'), dt=document.createElement('dt'), dd=document.createElement('dd');
      if(cls)group.className=cls;
      dt.textContent=label; dd.textContent=String(value);
      if(unit){const small=document.createElement('small'); small.textContent=unit; dd.append(small);}
      group.append(dt,dd); parent.append(group);
    }
    metric(hero,'Mean response time',reading(record,'reaction'),'ms');
    metric(hero,'Valid responses',reading(record,'count'),'','rt-res-count');
    for(const [id,label] of [['leftMs','Left hand'],['rightMs','Right hand'],['release','Cue to lift'],['movement','Lift to tap']]){
      metric(detail,label,reading(record,id),'ms');
    }
    const pieces=[hero];
    if(detail.childElementCount)pieces.push(detail);
    if(typeof record.rating==='string' && record.rating.trim()){
      const assessment=document.createElement('p'),grade=document.createElement('strong');
      assessment.className='rt-res-assessment';grade.textContent=record.rating.trim();
      assessment.append('Rating',grade);pieces.push(assessment);
    }
    const errors=reading(record,'errors');
    if(errors!==null){
      const note=document.createElement('p');note.className='rt-res-note';
      note.textContent=errors===0?'All responses valid.':errors+' invalid '+(errors===1?'attempt':'attempts')+' excluded from the mean.';
      pieces.push(note);
    }
    container.replaceChildren(...pieces);
  }

  window.ReactionTest = { mount, summary, renderResult, toRecord, reviewRecord };
})();
