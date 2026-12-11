/* Hand identity and force are independent inputs. Only a meter save receipt commits a score. */
(() => {
  const sides = ['left', 'right'];
  const label = side => side === 'left' ? 'Left' : 'Right';
  const other = side => side === 'left' ? 'right' : 'left';
  const scores = record => Object.fromEntries((record?.values || [])
    .filter(v => sides.includes(v.id) && !v.pending && Number.isFinite(v.value))
    .map(v => [v.id, {value:v.value, rating:record.ratings?.[v.id] || v.rating || ''}]));
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  function handCards(dock, onSelect) {
    const cards = new Map();
    dock.setAttribute('role','group');
    dock.setAttribute('aria-label','Measurement hands');
    dock.replaceChildren();
    for (const side of sides) {
      const card = el('button','grip-hand'), photo = el('img','grip-hand-image');
      card.type = 'button';
      card.dataset.side = side;
      photo.alt = ''; photo.src = '/anovator-p-series-demo/8917/content/grip/hand-'+side+'.png';
      const name = el('span','grip-hand-name',label(side));
      const reading = el('span','grip-hand-reading'), state = el('span','grip-hand-status');
      card.append(photo,name,reading,state,el('i','grip-hand-line'));
      card.onclick = () => onSelect(side);
      dock.append(card);
      cards.set(side,{card,reading,state});
    }
    return (records, active, canSelect, status, result=false, phase='') => {
      for (const [side,{card,reading,state}] of cards) {
        const score = records[side], selected = side === active;
        card.disabled = !canSelect(side);
        card.dataset.active = String(selected);
        card.dataset.saved = String(!!score);
        card.setAttribute('aria-pressed',String(selected));
        reading.textContent = score && !result ? score.value.toFixed(1)+' kg' : '';
        const idle=phase==='choose' && canSelect(side) ? 'Select' :
          ['connected','recognising','unrecognised'].includes(phase) ? 'Waiting' : 'Not tested';
        state.textContent = result ? (score ? 'Retest' : 'Measure') :
          (selected ? status : score ? (score.rating || 'Saved') : idle);
        card.setAttribute('aria-label',[label(side)+' hand',score ? score.value.toFixed(1)+' kg' : '',state.textContent].filter(Boolean).join(', '));
      }
    };
  }
  const qp = new URLSearchParams(location.search);
  function defaultInput() {
    const requested = qp.get('gripInput');
    if (['review','device','camera'].includes(requested)) return requested;
    return window.GripDeviceBridge ? 'device' : 'camera';
  }
  // Bilateral preview only. Each side carries its own supplied assessment.
  const examples = {left:16.4,right:12.8};
  const exampleRatings={left:'Low',right:'Low'};
  function reviewRecord(){
    return {testId:'grip',source:'8917-grip-low-example',ratings:{...exampleRatings},
      values:sides.map(side=>({id:side,label:label(side)+' hand',value:examples[side],unit:'kg'}))};
  }
  function mount(root, actions) {
    root.classList.add('grip-session');
    const canvas = el('canvas','grip-optics'), cue = el('div','grip-cue');
    canvas.setAttribute('aria-hidden','true'); cue.setAttribute('aria-live','polite');
    const title = el('h1','grip-title'), hint = el('p','grip-hint');
    const forceText = el('div','grip-force'), digits = el('strong',''), unit = el('small','','kg');
    forceText.setAttribute('aria-live','off'); forceText.append(digits,unit);
    cue.append(title,forceText,hint);
    const dock = el('div','grip-dock');
    root.append(canvas,cue,dock);
    let records = scores(actions.previous), active = null, latest = null;
    const target = sides.includes(actions.side) ? actions.side :
      Object.keys(records).length === 1 ? other(Object.keys(records)[0]) : null;
    let required = target, phase = '', clock = 0, due = null, callback = null, raf = 0;
    let last = performance.now(), paused = false, disposed = false, finishing = false;
    let force = 0, peak = 0, chosenBy = '', handSource, optical, opticalState;
    const mode = actions.inputMode || defaultInput();
    const externalMeter = qp.get('gripForce') === 'device' || mode === 'device' || !!window.GripDeviceBridge;
    const recognition = () => ['recognising','unrecognised','choose','recognised','selected','ready','switch'].includes(phase);
    const selectable = side => !finishing && recognition() && (!required || side===required);
    const cards = handCards(dock, side => { if (selectable(side)) select(side,'manual'); });
    function optics() {
      opticalState = {phase,force,peak,normalized:Math.min(1,force/(examples[active] || 40)),side:active};
      optical?.update(opticalState);
    }
    import('./optics.js').then(({mountGripOptics})=>{
      if (disposed || !root.isConnected) return;
      optical = mountGripOptics(canvas); optical.update(opticalState);
    }).catch(()=>root.dataset.optics='unavailable');
    function after(ms, fn) { due=clock+ms; callback=fn; }
    function view(id, heading, detail='', value=null) {
      phase=id; root.dataset.phase=id; root.dataset.side=active || '';
      title.textContent=heading; hint.textContent=detail; hint.hidden=!detail;
      forceText.hidden=value===null;
      if(value!==null) digits.textContent=value.toFixed(1);
      const activity={ready:'Ready',squeeze:'Measuring',hold:'Measuring',release:'Saving',saved:'Saved',complete:'Saved'};
      cards(records,active,selectable,activity[id] || (chosenBy==='camera'?'Recognised':'Selected'),false,id);
      optics();
    }
    function observe(event) {
      if (disposed || paused || document.hidden || !['recognising','unrecognised','choose','switch'].includes(phase)) return;
      if (event.status==='recognized' && sides.includes(event.side)) {
        if (required && event.side!==required) {
          view('choose','Use your '+required+' hand.','Tap its card when it holds the meter.');
          return;
        }
        select(event.side,'camera');
      } else if (['ambiguous','lost','denied','unavailable'].includes(event.status) && phase!=='choose') {
        const messages={denied:'Camera access off',unavailable:'Camera unavailable',ambiguous:'Hand not recognised',lost:'Hand not recognised'};
        due=null; view('unrecognised',messages[event.status],'You can select a hand below.');
        after(820,choose);
      }
    }
    function choose() {
      view('choose',required?'Use your '+required+' hand.':'Choose a hand','Tap the hand holding the meter.');
    }
    function identify() {
      active=null; force=peak=0; chosenBy='';
      view('recognising','Recognising hand…','Hold the meter in one hand.');
      after(4500,choose);
      handSource?.start({preferredSide:required || (qp.get('gripHand')==='right'?'right':'left')});
    }
    function select(side, how) {
      handSource?.stop();
      active=side; chosenBy=how; force=peak=0;
      view(how==='manual'?'selected':'recognised',label(side)+' hand '+(how==='manual'?'selected':'recognised'),
        required?'Hold the meter in this hand.':'Tap L or R to switch.');
      after(1450,ready);
    }
    function ready() {
      view('ready','Squeeze firmly.','Keep your arm straight.');
      if (!externalMeter) after(1650,()=>sampleExample(0));
    }
    const levels=[.17,.43,.72,.94,1,.98,.95];
    function sampleExample(i) {
      if (i<levels.length) {
        receive({event:'sample',side:active,value:Math.round(examples[active]*levels[i]*10)/10});
        after(i===4?750:290,()=>sampleExample(i+1));
      } else {
        receive({event:'released',side:active});
        after(900,()=>receive({event:'saved',side:active,value:peak,rating:exampleRatings[active]}));
      }
    }
    function receive(p) {
      if (disposed || paused || document.hidden || !active || finishing || !p || (p.side && p.side!==active)) return;
      if (!actions.isConnected()) { actions.onDisconnect();return; }
      if (p.event==='sample' && ['ready','squeeze','hold'].includes(phase) && Number.isFinite(p.value) && p.value>=0) {
        if (p.value===0 && phase==='ready') return;
        const prev=force; force=p.value; peak=Math.max(force,peak);
        const holding=phase==='hold' || (phase==='squeeze' && prev>0 && Math.abs(force-prev)/prev<.12);
        view(holding?'hold':'squeeze',holding?'Hold steady.':'Keep squeezing.','',force);
      } else if (p.event==='released' && ['squeeze','hold'].includes(phase)) {
        force=0; view('release','Relax your hand.','Saving your peak.',peak);
      } else if (p.event==='saved' && phase==='release') {
        const value=p.value ?? peak;
        if(!Number.isFinite(value) || value<=0) return;
        const row={id:active,label:label(active)+' hand',value,unit:'kg'};
        const receipt={testId:'grip',source:externalMeter?'grip-device':'grip-specialty-review',
          hand:active,values:[row],ratings:{[active]:typeof p.rating==='string'?p.rating:''}};
        latest=actions.onHandRecord(receipt);
        if(!latest){view('error','Reading could not be saved.','Return Home and reopen the measurement.');return;}
        records=scores(latest);
        if (sides.every(side=>records[side]) || target) {
          finishing=true;
          const bilateral=sides.every(s=>records[s]);
          view('complete',bilateral?'Measurement complete':label(active)+' hand saved',
            bilateral?'Your grip strength is saved.':'Your peak force is saved.');
          after(120,()=>actions.onComplete(receipt));
        } else {
          required=other(active);
          view('saved',label(active)+' hand saved','Pass the meter to your '+required+' hand.',value);
          after(1600,identify);
        }
      }
    }
    function meterEvent(e){if(externalMeter) receive(e.detail);}
    window.addEventListener('grip-force-observation',meterEvent);
    handSource=window.GripHandSource?.create({mode,onChange:observe});
    function tick(t) {
      if(disposed) return;
      const delta=t-last;last=t;
      if (!paused && !document.hidden) {
        if (!finishing && !actions.isConnected()) { actions.onDisconnect();return; }
        clock+=Math.max(0,delta);
        if (due!==null && clock>=due) { const run=callback; due=null;callback=null;run(); }
      }
      raf=requestAnimationFrame(tick);
    }
    function syncCamera(){
      if(paused || document.hidden) handSource?.pause(); else handSource?.resume();
      last=performance.now();
    }
    document.addEventListener('visibilitychange',syncCamera);
    view('connected','Grip meter connected','Keep your hand relaxed.');
    after(1200,identify);raf=requestAnimationFrame(tick);
    return {
      pause(){paused=true;syncCamera();},
      resume(){paused=false;syncCamera();},
      destroy(){disposed=true;cancelAnimationFrame(raf);handSource?.destroy();optical?.destroy();
        document.removeEventListener('visibilitychange',syncCamera);
        window.removeEventListener('grip-force-observation',meterEvent);}
    };
  }
  function result(record,content,dock,onSide) {
    const records=scores(record), complete=sides.every(s=>records[s]);
    const summary=el('div','grip-result-copy');
    summary.append(el('h2','grip-result-title',complete?'Peak grip strength':'One hand measured'));
    const stats=el('div','grip-result-stats');
    for(const side of sides){
      const score=records[side],group=el('div','grip-stat');group.dataset.side=side;
      group.append(el('span','grip-stat-side',label(side)+' hand'));
      if(score){
        const number=el('strong','grip-stat-value',score.value.toFixed(1));
        number.append(el('small','',' kg'));group.append(number);
        if(score.rating)group.append(el('span','grip-stat-rating',score.rating));
      }else group.append(el('span','grip-stat-rating','Not measured'));
      stats.append(group);
    }
    summary.append(stats);
    content.replaceChildren(summary);
    handCards(dock,onSide)(records,null,()=>true,'',true);
  }
  window.GripContinuity={mount,result,defaultInput,reviewRecord};
})();
