/* 360 × 640 result layer. Session state and camera movement belong to the host. */
window.mountProjectResults = function mountProjectResults(device, actions) {
  const projects = {shoulder:'Shoulder mobility', pushups:'Push-ups', jump:'Leg power', lung:'Vital capacity'};
  if(actions.unified)Object.assign(projects,{bp:'Blood pressure',oxygen:'Oxygen & pulse',grip:'Grip strength',agility:'Reaction time'});
  const styles=['scene.css','shoulder.css','shoulder-cards.css'];
  if(location.pathname.startsWith('/anovator-p-series-demo/8917/'))styles.push('scene-depth.css');
  if(actions.unified)styles.push('result-type.css');
  for (const file of styles) {
    const sheet=document.createElement('link');
    sheet.rel='stylesheet'; sheet.href='/anovator-p-series-demo/8917/content/results/'+file; document.head.append(sheet);
  }
  let shoulderExample;
  const loaded=Promise.all([import('./project-header.js'),import('./sports.js'),import('./shoulder.js'),import('../lung/result.js'),
    import('../camera/shoulder/review-sample.js').then(m=>{shoulderExample=m.shoulderReviewSample;})]);
  const panel=document.createElement('section');
  panel.id='scene-result';panel.hidden=true;panel.inert=true;
  panel.setAttribute('aria-label','Measurement result');
  panel.innerHTML=`
    <div class="rs-data">
      <h1></h1><div class="rs-primary"></div><div class="rs-content"></div>
    </div>
    <footer class="rs-footer" aria-label="Result actions"><button id="result-retest"><span>Retest</span></button></footer>`;
  const next=document.createElement('button');next.innerHTML='<span>Continue</span>';next.setAttribute('aria-label','Continue');
  const footer=panel.querySelector('footer');
  next.onclick=actions.continue;footer.append(next);
  const shoulderDock=document.createElement('div');
  shoulderDock.className='rs-shoulder-actions shoulder-card-dock';shoulderDock.hidden=true;
  panel.append(shoulderDock);
  const gripDock=document.createElement('div');
  gripDock.className='grip-dock grip-result-dock';gripDock.hidden=true;panel.append(gripDock);
  panel.querySelector('#result-retest').onclick=()=>actions.retest();
  panel.addEventListener('scene-retest-side',e=>actions.retest(e.detail.side));
  device.append(panel);
  function initializeRecords() {
    if(!actions.examples)return false;
    const fixtures=actions.lungOnly?{}:{shoulder:shoulderExample,...window.SceneSports.examples};
    if(actions.unified){
      const field=(id,label,value,unit='')=>({id,label,value,unit});
      fixtures.lung=window.LungResult.example('low');
      fixtures.balance={source:'8917-balance-poor-example',rating:'Poor',values:[
        field('balance','Balance score',58,'%'),field('holdDuration','Valid hold',10,'s')
      ]};
      fixtures.grip=window.GripContinuity.reviewRecord();
      fixtures.agility=window.ReactionTest.reviewRecord();
    }
    const query=new URLSearchParams(location.search);
    if(actions.unified){
      fixtures.bp=window.VitalsReviewCases.pressure(query);
      fixtures.oxygen=window.VitalsReviewCases.oxygen(query);
    }
    if(query.get('project')==='lung' && query.has('lungReview')){
      fixtures.lung=window.LungResult.example(query.get('lungReview'),query.get('held'));
    }
    return actions.ensureExamples(fixtures)?.length>0;
  }
  const recordFor=id=>actions.get(id);
  function summary(id,record) {
    if(id==='agility')return window.ReactionTest.summary(record);
    if(['bp','oxygen','grip'].includes(id))return window.EquipmentContinuity.summary(id,record);
    if(id==='lung')return window.LungResult.summary(record).filter(f=>f.label!=='Rating');
    if(id==='shoulder'){
      const list=[];
      for(const [side,label,prefix] of [['left','Left','l'],['right','Right','r']]){
        for(const [motion,name,key] of [['side','side','a'],['forward','forward','f']]){
          const v=record.sides?.[side]?.[motion]??record.values?.find(r=>r.id===prefix+key&&!r.pending)?.value;
          if(v!=null)list.push({label:label+' '+name,value:v,unit:'°'});
        }
      }
      return list;
    }
    const ids=id==='pushups'?['reps','combinedForce']:['jumpHeight','peakPower'];
    return ids.map(k=>record.values?.find(f=>f.id===k&&!f.pending)).filter(Boolean);
  }
  let exitAnimation;
  function show(id,record,{focus=true}={}){
    exitAnimation?.cancel();
    const shoulder=id==='shoulder',bySide=shoulder||id==='grip';
    panel.dataset.project=id;
    const title=panel.querySelector('.rs-data h1');
    title.textContent=shoulder?'Range of motion':'';
    title.hidden=!shoulder;
    panel.querySelector('header')?.remove();
    const head=window.createProjectHeader({title:projects[id],onHome:actions.home,
      nextLabel:bySide?'Continue':'End session',onNext:bySide?actions.continue:actions.end});
    panel.prepend(head);
    head.querySelector('[data-service=home]').id='result-home';
    head.querySelector('[data-service=next]').id=bySide?'result-continue':'result-end';
    next.id=bySide?'':'result-continue';
    footer.hidden=bySide;
    const content=panel.querySelector('.rs-content');
    shoulderDock.hidden=!shoulder;
    gripDock.hidden=id!=='grip';
    if(id==='agility')window.ReactionTest.renderResult(record,content);
    else if(id==='grip')window.GripContinuity.result(record,content,gripDock,side=>actions.retest(side));
    else if(['bp','oxygen'].includes(id))window.EquipmentContinuity.renderResult(id,record,content);
    else window.SceneResultContent[id](record,content,shoulderDock);
    ResultRating.result(id,record,content);
    panel.querySelector('.rs-data').scrollTop=0;panel.hidden=false;panel.inert=false;
    if(actions.unified)void import('./result-layout.js').then(m=>m.alignResult(panel));
    if(focus && id==='lung'){
      panel.tabIndex=-1;panel.setAttribute('aria-label','Vital capacity result');
      panel.focus({preventScroll:true});
    }else{
      panel.removeAttribute('tabindex');panel.setAttribute('aria-label','Measurement result');
      if(focus)panel.querySelector('#result-home').focus({preventScroll:true});
    }
  }
  function hide(){exitAnimation?.cancel();panel.inert=true;panel.hidden=true;}
  function retire(){
    if(panel.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches){hide();return;}
    panel.inert=true;
    exitAnimation=panel.animate([{opacity:1},{opacity:0}],{duration:165,easing:'ease-out',fill:'forwards'});
    exitAnimation.onfinish=()=>{panel.hidden=true;exitAnimation.cancel();};
  }
  return {loaded,initializeRecords,recordFor,summary,show,hide,retire,has:id=>actions.lungOnly?id==='lung':Object.hasOwn(projects,id)};
};
