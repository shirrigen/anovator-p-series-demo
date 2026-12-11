// Decorate the existing G01 jump route. Only its measurement events can advance the state.
(() => {
  'use strict';
  if (window.jumpSportReviewInstalled) return;
  window.jumpSportReviewInstalled=true;
  const variant=new URLSearchParams(location.search).get('variant')==='plane'?'plane':'arc';
  const stages={
    position:['Step into the ring','Stand with both feet inside the floor marker.'],
    go:['Ready to jump','Jump straight up when you are ready.'],
    airborne:['Measuring',''],
    landing:['Checking your jump','Stand steady for a moment.'],
    release:['Jump captured','Saving this attempt.'],
    invalid:['Jump not recorded','Step back into the ring and try again.'],
  };
  // These are captured event poses from the same character and fixed camera.
  const phaseFrames={position:0,go:0,airborne:1,landing:2,release:3,invalid:0};
  const svgNS='http://www.w3.org/2000/svg';
  function make(tag,cls,value){
    const n=document.createElement(tag); if(cls)n.className=cls;
    if(value!==undefined)n.textContent=value;
    return n;
  }
  function ring(){
    const s=document.createElementNS(svgNS,'svg');
    s.setAttribute('viewBox','0 0 190 42');s.setAttribute('class','jump-ground');s.setAttribute('aria-hidden','true');
    for(const [rx,ry,cls] of [[88,18,'outer'],[81,15,'middle'],[74,13,'inner']]){
      const e=document.createElementNS(svgNS,'ellipse');
      for(const [k,v] of Object.entries({cx:95,cy:21,rx,ry,class:cls,fill:'none'}))e.setAttribute(k,v);
      s.append(e);
    }
    return s;
  }
  function setFrame(node,i){
    node.style.backgroundPosition=(-i*240)+'px 0';
    node.dataset.sample=String(i);
  }
  function capture(stage,phase){
    const [head,hint]=stages[phase],field=make('div','jump-field');
    const body=make('div','jump-subject');
    body.setAttribute('aria-hidden','true');
    field.append(ring(),body);
    const title=make('h1','jump-activity-title',head),caption=make('p','jump-cue',hint);
    const label=make('span','jump-feed-label','Simulated camera');
    stage.replaceChildren(field,title,caption,label);
    setFrame(body,phaseFrames[phase]);
  }
  function heightGraphic(){
    const graph=make('div','jump-height-graph');
    graph.setAttribute('aria-hidden','true');
    graph.append(make('i','jump-volume'),make('i','jump-base'),make('i','jump-peak'),
      make('span','jump-peak-caption','Peak'),make('span','jump-base-caption','Takeoff'));
    return graph;
  }
  function selectedResult(){
    const state=window.ANOVATOR_REVIEW?.getState();
    if(!state?.user || state.privacyLocked)return;
    const context=window.ANOVATOR_ENGINE.currentReportContext(state);
    if(state.selectedHistory && context.historyId!==state.selectedHistory)return;
    const record=context.results?.jump;
    if(record?.participantId && record.participantId!==context.participantId)return;
    return record;
  }
  function metrics(record){
    return (record?.values||[]).filter(v=>!v.pending && (typeof v.value==='number' || typeof v.value==='string' && v.value.trim()) && Number.isFinite(Number(v.value)));
  }
  function result(stage){
    const values=metrics(selectedResult());
    const h=values.find(v=>v.id==='jumpHeight');
    const sections=make('div','jump-summary');
    const head=make('h1','jump-summary-heading',h?'Jump recorded':'Jump results');
    const label=make('p','jump-height-label','Jump height');
    const read=make('div','jump-height-value');
    if(h)read.append(make('strong','',String(h.value)),make('span','',h.unit||'cm'));
    else read.append(make('span','','Height unavailable'));
    sections.append(head,label,read);
    if(h)sections.append(heightGraphic());
    const group=make('dl','jump-result-grid');
    for(const [id,name] of [['peakPower','Peak power'],['relativePower','Relative power'],['absoluteStrength','Absolute strength']]){
      const metric=values.find(v=>v.id===id);
      if(!metric)continue;
      const cell=make('div'),term=make('dt','',name);
      cell.dataset.field=id;
      const stars=metric.stars;
      if(Number.isInteger(stars)&&stars>0&&stars<=5){
        const mark=make('span','jump-rating','★'.repeat(stars));
        mark.setAttribute('role','img');
        mark.setAttribute('aria-label',stars+(stars===1?' star':' stars'));
        term.append(mark);
      }
      const value=make('dd','',Number(metric.value).toLocaleString('en-US'));
      if(metric.unit)value.append(make('small','',metric.unit));
      cell.append(term,value);group.append(cell);
    }
    if(group.children.length)sections.append(group);
    stage.replaceChildren(sections);
  }
  function refresh(){
    const stage=document.querySelector('.motion-stage[data-motion-test="jump"]');
    if(!stage)return;
    const phase=stage.dataset.motionPhase;
    if(stage.dataset.jumpReview===phase)return;
    stage.dataset.jumpReview=phase;
    stage.dataset.jumpVariant=variant;
    if(phase==='ready'){
      const intro=stage.querySelector('.motion-intro'),hint=stage.querySelector('.motion-status');
      if(intro)intro.remove();
      if(hint)hint.textContent='Tap Start, then step into the ring.';
    }else if(stages[phase])capture(stage,phase);
    else if(phase==='result')result(stage);
  }
  new MutationObserver(refresh).observe(document.querySelector('#app')||document.body,{subtree:true,childList:true});
  refresh();
})();
