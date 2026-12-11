/* The estimate owns presentation only. Each instrument decides when it has a result. */
(() => {
  const durationMs = 65000;
  const reviewTimes = new Map([['early',16000],['late',74000]]);
  function make(tag,cls,text=''){
    const el=document.createElement(tag);
    el.className=cls;el.textContent=text;return el;
  }
  function time(seconds) {
    return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  }
  // The preparation and result buttons both use this 481 px radius.
  // Measure travel along the exposed circular edge, not across its bounding box.
  const radius=481, halfWidth=180, sweep=Math.asin(halfWidth/radius);
  const edgeY=radius*(1-Math.cos(sweep));
  const edge=`M0 ${edgeY} A481 481 0 0 1 360 ${edgeY}`;
  let nextHorizon=0;
  function prepare(footer,kind){
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    const id='vital-horizon-'+(++nextHorizon);
    svg.setAttribute('class','vitals-horizon');
    svg.setAttribute('viewBox','0 -4 360 132');
    svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');
    svg.dataset.kind=kind;
    svg.innerHTML=`
      <defs>
        <linearGradient id="${id}-face" x2="0" y2="1" gradientUnits="objectBoundingBox">
          <stop class="vitals-face-edge"/><stop offset=".3" class="vitals-face-middle"/>
          <stop offset="1" class="vitals-face-base"/>
        </linearGradient>
        <linearGradient id="${id}-edge" class="vitals-edge-ramp" gradientUnits="userSpaceOnUse" x1="-76" x2="0">
          <stop class="vitals-metal-back"/><stop offset=".62" class="vitals-metal-mid"/>
          <stop offset=".93" class="vitals-metal-lit"/><stop offset="1" class="vitals-metal-tip"/>
        </linearGradient>
        <linearGradient id="${id}-hem" class="vitals-hem-ramp" gradientUnits="userSpaceOnUse" x1="-63" x2="0">
          <stop class="vitals-metal-back" stop-opacity=".05"/>
          <stop offset=".85" class="vitals-metal-mid" stop-opacity=".3"/>
          <stop offset="1" class="vitals-metal-tip" stop-opacity=".12"/>
        </linearGradient>
        <clipPath id="${id}-earned"><rect class="vitals-sweep" x="-1" y="-4" width="0" height="48"/></clipPath>
      </defs>
      <path d="${edge} L360 130 H0 Z" fill="url(#${id}-face)"/>
      <path d="${edge}" class="vitals-track" fill="none" stroke-width="1.5"/>
      <g clip-path="url(#${id}-earned)" fill="none">
        <path d="${edge}" transform="translate(0 2)" stroke="url(#${id}-hem)" stroke-width="3.5"/>
        <path class="vitals-fill" d="${edge}" stroke="url(#${id}-edge)" stroke-width="2"/>
      </g>`;
    footer.prepend(svg);
    return svg;
  }
  function mount(parent,{kind,horizon}){
    const root=make('div','vitals-progress'), row=make('div','vitals-progress-row');
    root.dataset.kind=kind;root.setAttribute('role','progressbar');
    root.setAttribute('aria-label','Estimated measurement progress');
    root.setAttribute('aria-valuemin','0');root.setAttribute('aria-valuemax','100');
    const caption=make('span','vitals-progress-label');
    const remaining=make('span','vitals-remaining'),percent=make('span','vitals-percent');
    const deck=make('div','vitals-deck');
    if(horizon)deck.append(horizon);else horizon=prepare(deck,kind);
    const sweepClip=horizon.querySelector('.vitals-sweep');
    const edgeRamp=horizon.querySelector('.vitals-edge-ramp'),hemRamp=horizon.querySelector('.vitals-hem-ramp');
    row.append(caption,remaining);root.append(deck,percent,row);parent.append(root);
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const reviewReceiptMs=reviewTimes.get(new URLSearchParams(location.search).get('vitalsReceipt')) ?? durationMs;
    let elapsedMs=0,fraction=0,state='running',from=0,fastElapsed=0,fastDuration=0,wasWaiting=false,disposed=false;
    let prevMark='',prevPosition='';
    function paint(){
      const seconds=Math.ceil(Math.max(0,durationMs-elapsedMs)/1000);
      const displaySeconds=state==='finishing'?Math.ceil((1-fraction)*durationMs/1000):seconds;
      const value=state==='complete'?100:Math.min(99,Math.floor(fraction*100));
      const mark=state+'/'+value+'/'+displaySeconds;
      if(mark!==prevMark){
        root.dataset.state=state;
        const waiting=state==='waiting', received=state==='complete';
        const finishingLate=state==='finishing' && wasWaiting;
        caption.textContent=waiting?'Waiting for device':received || finishingLate?'Result received':'Est. time left';
        remaining.textContent=waiting||received||finishingLate?'':time(displaySeconds);
        percent.textContent=value+'%';
        root.setAttribute('aria-valuenow',String(value));
        root.setAttribute('aria-valuetext',waiting?'99%, waiting for device':
          received||finishingLate?value+'%, result received':value+'%, estimated time left '+time(displaySeconds));
        prevMark=mark;
      }
      // Keep the moving front smooth while exposing only whole seconds and percent to readers.
      const position=reduced.matches?value/100:fraction;
      const x=(halfWidth+radius*Math.sin((2*position-1)*sweep)).toFixed(2);
      if(x!==prevPosition){
        sweepClip.setAttribute('width',position===0?'0':String(1+Number(x)));
        edgeRamp.setAttribute('gradientTransform','translate('+x+' 0)');
        hemRamp.setAttribute('gradientTransform','translate('+x+' 0)');
        prevPosition=x;
      }
    }
    function finish(){
      if(disposed || state==='complete' || state==='finishing')return;
      wasWaiting=state==='waiting';from=fraction;fastElapsed=0;fastDuration=520+(1-from)*460;
      state=reduced.matches?'complete':'finishing';
      if(state==='complete')fraction=1;
      paint();
    }
    function tick(deltaMs){
      if(disposed || !Number.isFinite(deltaMs) || deltaMs<=0)return;
      elapsedMs+=deltaMs;
      if(state==='complete')return;
      if(state==='finishing'){
        fastElapsed+=deltaMs;
        const t=Math.min(1,fastElapsed/fastDuration);
        // A smooth takeoff at the current marker, then a gentle landing on the end stop.
        fraction=from+(1-from)*t*t*(3-2*t);
        if(t===1 || reduced.matches){state='complete';fraction=1;}
      }else{
        fraction=Math.min(.99,elapsedMs/durationMs);
        if(elapsedMs>=durationMs)state='waiting';
      }
      paint();
    }
    paint();
    return {tick,finish,durationMs,reviewReceiptMs,
      get elapsedMs(){return elapsedMs;},get fraction(){return fraction;},get finished(){return state==='complete';},
      destroy(){disposed=true;root.remove();}
    };
  }
  window.VitalsProgress={mount,prepare};
})();
