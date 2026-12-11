(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const shell = $('#device'), canvas = $('#subject'), frame = $('#host'), prep = $('#prepare');
  const camera=$('#camera-flow');
  let cameraProject=null, cameraDialog=false, shoulderTransfer=null;
  const bodyGuide=$('#static-guide'), assist=$('#assist');
  let bodyGuideOpen=false, bodyExitDialog=false, lastGuideState='';
  const params = new URLSearchParams(location.search);
  const motionHome = params.get('variant') === 'motion';
  const resultScenes = motionHome && params.get('results') === 'scene';
  const unified = resultScenes && location.pathname.startsWith('/anovator-p-series-demo/8917/');
  let measureLayer=null,measureSide=null,measureRerun=false;
  let prepConnection=null,prepDeviceKey=null;
  const lungOnly = motionHome && location.pathname.startsWith('/anovator-p-series-demo/8917/') && !params.has('results');
  const variant = params.get('variant') === 'plane' ? 'plane' : 'arc';
  const motionProjects = new Set(motionHome ? ['bp','oxygen','shoulder','lung','grip','balance','agility','pushups','jump'] : []);
  shell.toggleAttribute('data-static-pose',motionProjects.has(params.get('overview')));
  if(motionHome){shell.dataset.variant='motion'; document.title='ANOVATOR · Motion overview';}
  const poster=document.createElement('img');poster.id='poster';poster.alt='';poster.dataset.variant=variant;
  poster.src='/anovator-p-series-demo/8917/home/'+variant+'-poster.webp';canvas.before(poster);
  const scenario = params.get('session') === 'empty' ? 'home-first' : 'grid-review';
  const fixture = AtlasSessions[scenario];
  const catalog = fixture.projects.map(p => ({...p,locked:false,fields:fixture.fields[p.id]}));
  const projects = new Map(PrepProjects.map(p => [p.id,p]));
  let home, stage, phase = 'home', overview = 'body', current, step = 0, choice, closeup = false;
  const projectLink = params.get('project');
  let openLungGuideLink=projectLink==='lung' && params.get('lungView')==='prepare';
  let pendingProject = projects.has(projectLink) ? projectLink : null, stageFailed = false;
  let pendingOverview=!pendingProject && projects.has(params.get('overview'))?params.get('overview'):null;
  let openingProjectLink = !!pendingProject;
  let revision = 0, nativeReturning = false, noticeTimer, lastState = '', hostLoaded = false;
  let revealAnimation;
  let sceneReview, sceneRun, sceneEndDialog=false;
  let lungCapture=null, lungGuide=null;
  let sceneModulesReady=false, sceneRecordsReady=false;
  let cuffSession=null, pendingCuff=null;
  const hostWindow = () => frame.contentWindow;
  const hostDoc = () => frame.contentDocument;
  const binding = () => hostWindow()?.continuityHomeBinding;
  const state = () => hostWindow()?.ANOVATOR_REVIEW?.getState();
  const route = () => hostWindow()?.ANOVATOR_REVIEW?.getPage();
  const composition=window.createCompositionScene({frame,shell,getStage:()=>stage,ensureStage,async returnHome(advance){
    const next=advance && hostWindow().sceneRecordStore?.next('body');
    nativeReturning=true;
    try{await restore({nativeAtHome:true});}finally{nativeReturning=false;}
    if(next && phase==='home')enter(next);
  }});
  const needsStage = p => !p?.presentation || p.presentation === 'sport-stage';
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let shotRequest=0, subjectFade=null, shownPose=null;
  function stopSubjectFade() {
    subjectFade?.cancel();
    subjectFade=null;
    canvas.style.removeProperty('opacity');
  }
  function fadeSubject(opacity,duration) {
    const from=Number(getComputedStyle(canvas).opacity);
    stopSubjectFade();
    if(opacity!==1)canvas.style.opacity=String(opacity);
    if(reducedMotion.matches || from===opacity)return Promise.resolve();
    const fade=canvas.animate([{opacity:from},{opacity}],{duration,easing:'cubic-bezier(.22,.65,.28,1)'});
    subjectFade=fade;
    return fade.finished.catch(()=>{}).finally(()=>{if(subjectFade===fade)subjectFade=null;});
  }
  reducedMotion.addEventListener('change',()=>{if(reducedMotion.matches)subjectFade?.finish();});
  const balanceMarkup="<div class=\"balance-guide\" data-guide-master=\"v25-83-front\">\n  <div class=\"balance-copy-layer\">\n    <h1 class=\"balance-project-title\">Balance assessment</h1>\n    <h2 class=\"balance-posture\">Stand on<br>both feet.</h2>\n    <p class=\"balance-lead\">Tap Start, then follow<br>these three steps.</p>\n    <div class=\"balance-target\"><strong>10 s</strong><span>Single-leg hold</span></div>\n    <ol class=\"balance-steps\">\n      <li>Palms together</li><li>Lift one foot</li><li>Close your eyes</li>\n    </ol>\n    <p class=\"balance-tip\">Keep your raised foot clear of the floor.</p>\n  </div>\n  <img class=\"balance-fallback-figure\" width=\"330\" height=\"810\" src=\"/anovator-p-series-demo/8917/content/balance-score/gold-front.webp\" alt=\"Front view of the single-leg hold with palms together at the chest.\">\n</div>";
  // Both documents share a clock. Native camera packets replace measurement
  // nodes, so animate their inherited values rather than restarting the shot.
  const balanceTiming={start:840,result:680};
  let cancelBalanceTravel=null;
  function portion(t,from,to){
    const u=Math.max(0,Math.min(1,(t-from)/(to-from)));
    return u*u*(3-2*u);
  }
  function carryBalanceReadings(panel,duration){
    const source=hostDoc().querySelector('.balance-confirmed .balance-readings');
    if(!source)return [];
    const bounds=shell.getBoundingClientRect(),scale=bounds.width/shell.offsetWidth;
    const motions=[];
    for(const [column,metric] of ['score','hold'].entries()){
      const before=source.children[column],after=panel.querySelector('[data-metric="'+metric+'"]');
      if(!before || !after)continue;
      for(const [left,right] of [[':scope > span','dt'],['strong','strong'],['small','dd > span']]){
        const a=before.querySelector(left),b=after.querySelector(right);
        if(!a || !b || a.textContent!==b.textContent)continue;
        const r=a.getBoundingClientRect(),s=b.getBoundingClientRect();
        if(!r.height || !s.height)continue;
        const x=r.left-(s.left-bounds.left)/scale,y=r.top-(s.top-bounds.top)/scale;
        // Label columns have different widths. Match their glyph height and
        // leading edge without stretching the type to fill the column.
        const ratio=r.height/(s.height/scale);
        motions.push(b.animate([{transform:'translate('+x+'px,'+y+'px) scale('+ratio+')'},
          {transform:'none'}],{duration:duration-90,easing:'cubic-bezier(.32,.03,.18,1)',fill:'both'}));
      }
    }
    return motions;
  }
  function playBalanceTravel(kind,finish){
    cancelBalanceTravel?.();
    if(reducedMotion.matches){finish?.();return;}
    const root=hostDoc().documentElement;
    const start=kind==='start',duration=balanceTiming[kind],begin=performance.now();
    const targets=[shell,root],names=['--ba-orb','--ba-guide','--ba-detail','--ba-nav','--ba-top','--ba-floor'];
    let raf=0,ended=false,parts=[];
    function paint(t){
      const values=start
        ?[portion(t,.18,.82),portion(t,0,.32),portion(t,.28,.83),portion(t,.05,.40),portion(t,0,.53),portion(t,.29,1)]
        :[1-portion(t,.04,.68),portion(t,0,.30),portion(t,.34,.82),portion(t,.67,1),1-portion(t,.40,.94),1-portion(t,0,.60)];
      for(const el of targets)names.forEach((key,n)=>el.style.setProperty(key,values[n].toFixed(4)));
    }
    function end(complete){
      if(ended)return;
      ended=true;cancelAnimationFrame(raf);
      reducedMotion.removeEventListener('change',preference);
      parts.forEach(m=>m.cancel());
      for(const el of targets){
        delete el.dataset.balanceTransit;
        for(const key of names)el.style.removeProperty(key);
      }
      cancelBalanceTravel=null;
      if(complete)finish?.();
    }
    function preference(){if(reducedMotion.matches)end(true);}
    function tick(time){
      if(phase!==(start?'native':'balance-result')){end(false);return;}
      const t=Math.min(1,(time-begin)/duration);
      paint(t);
      if(t>=1)end(true);else raf=requestAnimationFrame(tick);
    }
    cancelBalanceTravel=()=>end(false);
    paint(0);
    targets.forEach(el=>el.dataset.balanceTransit=kind);
    if(!start)parts=carryBalanceReadings(balancePanel,duration);
    reducedMotion.addEventListener('change',preference);
    raf=requestAnimationFrame(tick);
  }

  let balanceHomeShot, balanceEntry=0;
  function showOverview(id,immediate=false) {
    const task=paintOverview(id,immediate);
    if(id==='balance')balanceHomeShot=task;
    return task;
  }
  function mountBalanceGuide() {
    if(prep.querySelector('.balance-guide'))return;
    prep.insertAdjacentHTML('afterbegin',balanceMarkup);
    const panel=prep.querySelector('.balance-guide');
    if(resultScenes){
      panel.dataset.resultGuide='';
      panel.querySelector('.balance-posture').textContent='Target pose';
      panel.querySelector('.balance-lead').textContent='Stand on both feet. After Start, follow the steps below.';
    }
    panel.prepend(window.createProjectHeader({
      title:'Balance',onHome:back,nextLabel:'Skip balance assessment',onNext:()=>$('#prep-secondary').click()
    }));
  }
  async function openBalanceGuide(turn,next) {
    lastState=next;
    mountBalanceGuide();
    shell.dataset.balanceSession=stage && motionHome?'scene':'fallback';
    home.setPhase('leaving');
    change('entering');paint();
    const nav=prep.querySelector('.project-status-bar [data-service=home]');
    nav.focus({preventScroll:true});
    if(shell.dataset.balanceSession==='scene') {
      let arrived=false;
      try { arrived=await stage.balanceView(true); }
      catch(error){console.warn('Balance stage unavailable',error);}
      if(turn!==revision || phase!=='entering')return;
      if(!arrived || canvas.dataset.balanceHeld!=='true')shell.dataset.balanceSession='fallback';
    }
    home.setPhase('away');
    if(phase==='entering'){change('ready');refreshGate();}
  }
  function showBalanceReading() {
    noteBalanceAttempt();
    nativeView();
    if(stage && motionHome && !reducedMotion.matches)stage.balanceView('capture');
    playBalanceTravel('start');
  }
  let balancePanel, balanceAttempt, retiringPanel, balanceReturn=false;
  const balanceResultRoot=()=>hostDoc()?.querySelector('[data-motion-test=balance][data-motion-phase=result] .balance-result-data');
  function noteBalanceAttempt(){
    const s=state(),a=s?.acq;
    if(a?.motion?.id!=='balance')return;
    balanceAttempt={id:a.id,owner:s.user?.id};
    hostDoc().documentElement.dataset.balanceCapture=String(a.id);
  }
  function sameBalanceReceipt(){
    const s=state(),record=s?.results.balance;
    return !!balanceAttempt && !s.privacyLocked && !s.assessmentClosing && s.user?.id===balanceAttempt.owner &&
      record?.acqId===balanceAttempt.id && record.participantId===balanceAttempt.owner && route()==='result/balance';
  }
  function releaseBalanceReceipt(){
    balanceAttempt=null;
    const doc=hostDoc();
    if(!doc)return;
    delete doc.documentElement.dataset.balanceCapture;
    const receipt=doc.querySelector('.balance-confirmed');
    if(receipt){
      receipt.remove();
      // The hidden G01 result retains its real controls. Retire the solver
      // only after the last visible frame of the optical handoff.
      hostWindow().ANOVATOR_MOTION_RUNTIME?.sync(state());
    }
    shell.querySelector('.balance-announcement')?.remove();
  }
  function canReviewBalance(){
    return binding()?.model.projects.some(p=>p.id==='balance' && p.readable) && state()?.results.balance;
  }
  async function openStoredBalance(){
    if(phase!=='home' || !canReviewBalance())return;
    const ticket=++balanceEntry, switched=overview!=='balance';
    if(switched)select('balance');
    if(stage && motionHome && balanceHomeShot && (switched || canvas.dataset.balanceHeld!=='true'))await balanceHomeShot;
    if(ticket!==balanceEntry || phase!=='home' || overview!=='balance' || !canReviewBalance())return;
    binding()?.onResult('balance');
    if(route()!=='result/balance')return;
    if(!history.state?.prep)history.pushState({prep:'balance'},'',location.href);
    showBalanceResult();
  }
  function resultButton(name){
    const row=hostDoc()?.querySelector('.device-bottom .task-actions');
    if(name==='advance')return row?.querySelector('[data-action=continue-natural],button.primary,button:last-child:not([data-action=retest])');
    return name==='retest'?row?.querySelector('[data-action=retest]'):action(name);
  }
  function actFromBalanceResult(name){
    if(phase!=='balance-result' || shell.dataset.balanceTransit==='result')return;
    const button=resultButton(name);
    if(name==='advance' && !button){leaveBalanceHome();return;}
    if(!button || button.disabled)return;
    button.click();
    const next=route();
    if(next==='result/balance' && !hostDoc()?.querySelector('.assessment-end-dialog[open]'))return;
    retireBalancePanel();
    if(next?.startsWith('prepare/')){
      lastState=next;
      enter(next.split('/')[1],true);
    }else if(binding())restore({nativeAtHome:true});
    else {lastState=next;nativeView();}
  }
  function leaveBalanceHome(){
    if(!['balance-result','balance-complete'].includes(phase) || balanceReturn)return;
    const control=resultButton('project-home');
    if(!control || control.disabled)return;
    control.click();
    if(!binding() && !hostDoc()?.querySelector('atlas-device-home'))return;
    balanceReturn=true;
    cancelBalanceTravel?.();releaseBalanceReceipt();
    if(history.state?.prep)history.replaceState(null,'',location.href);
    if(binding() && binding().model.selected.id!=='balance')binding().onSelect('balance');
    overview='balance';home.setOverview(overview);
    retireBalancePanel();
    restore({nativeAtHome:true}).finally(()=>{balanceReturn=false;});
  }
  function mountBalanceResult(){
    if(balancePanel)return;
    balancePanel=document.createElement('section');
    balancePanel.id='balance-result';balancePanel.hidden=true;balancePanel.inert=true;
    balancePanel.setAttribute('aria-label','Balance result');
    const header=window.createProjectHeader({title:'Balance',onHome:leaveBalanceHome,nextLabel:'End session',onNext:()=>actFromBalanceResult('project-end')});
    const still=document.createElement('img');
    still.className='br-figure';still.src='/anovator-p-series-demo/8917/content/balance-score/gold-front.webp';still.alt='';
    const data=document.createElement('div');data.className='br-sheet';
    const footer=document.createElement('footer');footer.className='br-actions';footer.setAttribute('aria-label','Result actions');
    for(const [name,label] of [['retest','Retest'],['advance','Continue']]){
      const button=document.createElement('button');button.type='button';button.dataset.resultAction=name;
      button.textContent=label;button.onclick=()=>actFromBalanceResult(name);footer.append(button);
    }
    balancePanel.append(header,still,data,footer);shell.append(balancePanel);
  }
  function retireBalancePanel(){
    if(!balancePanel || balancePanel.hidden)return;
    balancePanel.inert=true;retiringPanel?.cancel();
    if(reducedMotion.matches){balancePanel.hidden=true;return;}
    const motion=balancePanel.animate([{opacity:1},{opacity:0}],{duration:170,easing:'ease-out',fill:'forwards'});
    retiringPanel=motion;
    motion.onfinish=()=>{if(retiringPanel===motion){balancePanel.hidden=true;retiringPanel=null;motion.cancel();}};
  }
  async function presentBalanceReceipt(){
    cancelBalanceTravel?.();
    change('balance-complete');
    const notice=document.createElement('p');
    notice.className='balance-announcement';notice.setAttribute('role','status');shell.append(notice);
    notice.textContent='Measurement complete. Open your eyes and put both feet down.';
    if(await window.MeasurementFinish.play('balance',state()?.results.balance) && phase==='balance-complete' && sameBalanceReceipt())showBalanceResult(true);
  }
  function showBalanceResult(fromCapture=false){
    if(phase==='balance-result' || !balanceResultRoot())return;
    const incoming=phase==='home';
    const turn=++revision;
    current=projects.get('balance');lastState='result/balance';
    mountBalanceResult();retiringPanel?.cancel();retiringPanel=null;
    balancePanel.dataset.arrival=fromCapture?'capture':'overview';
    balancePanel.querySelector('.br-sheet').replaceChildren(balanceResultRoot().cloneNode(true));
    window.ResultRating.result('balance',state().results.balance,balancePanel.querySelector('.br-sheet'));
    for(const button of balancePanel.querySelectorAll('[data-result-action]')){
      const actionName=button.dataset.resultAction,source=resultButton(actionName);
      const freeContinue=actionName==='advance' && !source && !!resultButton('project-home');
      button.hidden=!source && !freeContinue;button.disabled=source?source.disabled:!freeContinue;
      if(source?.getAttribute('aria-label'))button.setAttribute('aria-label',source.getAttribute('aria-label'));
    }
    balancePanel.querySelector('[data-service=next]').disabled=!resultButton('project-end') || resultButton('project-end').disabled;
    shell.dataset.balanceSession=stage && motionHome && canvas.dataset.balanceHeld==='true'?'scene':'fallback';
    home.setPhase(incoming?'leaving':'away');change('balance-result');
    balancePanel.hidden=false;balancePanel.inert=fromCapture;
    const enableResult=()=>{
      if(turn!==revision || phase!=='balance-result')return;
      releaseBalanceReceipt();balancePanel.inert=false;
      if(unified)void import('/anovator-p-series-demo/8917/content/results/result-layout.js').then(m=>m.alignResult(balancePanel));
      balancePanel.querySelector('[data-service=home]').focus({preventScroll:true});
    };
    if(fromCapture)playBalanceTravel('result',enableResult);
    else enableResult();
    if(motionHome)ensureStage().then(async()=>{
      if(turn!==revision || phase!=='balance-result' || !stage)return;
      const settled=await stage.balanceView('result');
      if(turn!==revision || phase!=='balance-result')return;
      shell.dataset.balanceSession=settled && canvas.dataset.balanceHeld==='true'?'scene':'fallback';
      home.setPhase('away');
    });
  }
  function syncBalanceRoute(){
    if(balanceReturn)return false;
    if(phase==='balance-complete' || phase==='balance-result' && shell.dataset.balanceTransit==='result'){
      if(sameBalanceReceipt())return true;
      cancelBalanceTravel?.();releaseBalanceReceipt();retireBalancePanel();nativeView();
      return false;
    }
    if(phase==='balance-result')return true;
    if(phase==='returning' || !['native','home'].includes(phase))return false;
    if(route()==='result/balance' && !hostDoc()?.querySelector('.assessment-end-dialog[open]') && balanceResultRoot()){
      if(phase==='native' && sameBalanceReceipt() && hostDoc().querySelector('.balance-confirmed'))presentBalanceReceipt();
      else showBalanceResult();
      return true;
    }
    if(current?.id==='balance' && phase==='native'){
      const q=state()?.acq?.motion;
      if(q && state().acq.id!==balanceAttempt?.id)noteBalanceAttempt();
      if(q && ['invalid','stopping'].includes(q.phase))cancelBalanceTravel?.();
    }
    if(balanceAttempt && !state()?.acq && route()!=='result/balance')releaseBalanceReceipt();
    return false;
  }
  frame.addEventListener('load',()=>{
    if(resultScenes){
      const doc=hostDoc(),link=doc.createElement('link');
      link.rel='stylesheet';link.href='/anovator-p-series-demo/8917/content/equipment-continuity.css';doc.head.append(link);
      doc.documentElement.classList.add('eq-balance-host');
      function syncBalanceHeader(){
        const active=doc.querySelector('.motion-stage[data-motion-test=balance]');
        const header=doc.querySelector('.gn-project-header');
        if(!header)return;
        const logo=header.querySelector('.gn-logo');
        if(active && logo && !logo.querySelector('.eq-balance-title')){
          const title=doc.createElement('span');title.className='eq-balance-title';title.textContent='Balance';logo.append(title);
        }
        for(const [name,file] of [['home','header-home.svg'],['exit','header-next.svg']]){
          const icon=header.querySelector('.gn-project-'+name+' img');
          if(!icon)continue;
          if(active && !icon.hasAttribute('data-before-balance')){
            icon.dataset.beforeBalance=icon.getAttribute('src');icon.src='/anovator-p-series-demo/8917/content/results/'+file;
          }else if(!active && icon.hasAttribute('data-before-balance')){
            icon.setAttribute('src',icon.dataset.beforeBalance);delete icon.dataset.beforeBalance;
          }
        }
      }
      syncBalanceHeader();
      new MutationObserver(syncBalanceHeader).observe(doc.body,{subtree:true,childList:true});
    }
    new MutationObserver(syncBalanceRoute).observe(hostDoc().body,{subtree:true,childList:true});
  });

  async function paintOverview(id,immediate=false) {
    if(!motionHome)return stage?.home(id,immediate);
    const held=motionProjects.has(id);
    shell.toggleAttribute('data-static-pose',held);
    if(!stage)return;
    const ticket=++shotRequest;
    const exchange=shownPose!==null && shownPose!==id && phase==='home' && !immediate;
    if(exchange && !reducedMotion.matches){
      // Keep the outgoing pose in view while the next model or device loads.
      // A low silhouette bridges the cut without ever blending two skeletons.
      void fadeSubject(Math.min(.64,Number(getComputedStyle(canvas).opacity)),145);
    }else stopSubjectFade();
    const beforePose=async()=>{
      if(ticket===shotRequest && exchange && !reducedMotion.matches)await fadeSubject(.36,90);
    };
    let ready;
    if(held)ready=await stage.preview(id,{beforePose,immediate});
    else{
      // Cancel a pending asset request before waiting for the outgoing fade.
      stage.pausePreview();
      await beforePose();
      if(ticket!==shotRequest)return;
      ready=await stage.home(id,true);
    }
    if(ticket!==shotRequest)return;
    if(!ready){
      if(canvas.dataset.previewPhase==='error'){
        shownPose=null;delete shell.dataset.poseVisible;
        stopSubjectFade();
        say('3D preview unavailable. You can still open this measurement.');
      }
      return;
    }
    shownPose=id;shell.dataset.poseVisible='true';
    if(exchange && !reducedMotion.matches)void fadeSubject(1,235);
    else stopSubjectFade();
  }
  function syncSportArt() {
    const show=phase==='native' && current?.presentation==='sport-stage'
      && route()==='prepare/'+current.id && !stageFailed && canvas.dataset.r4Status!=='error';
    frame.classList.toggle('sport-stage',Boolean(show));
    const root=hostDoc()?.documentElement;
    if(root){
      root.classList.toggle('sport-stage',Boolean(show));
      const arriving=show && current.id==='pushups' && (canvas.dataset.r4Status==='loading' ||
        (canvas.dataset.moving==='true' && Number(canvas.dataset.r4Frame||0)<2));
      if(arriving)root.dataset.pushTransition='entering';
      else if(root.hasAttribute('data-push-transition'))delete root.dataset.pushTransition;
    }
  }
  new MutationObserver(syncSportArt).observe(canvas,{attributes:true,attributeFilter:['data-r4-status']});
  const action = name => hostDoc()?.querySelector('.device [data-action="' + name + '"]');
  const oxygenRoot = () => hostDoc()?.querySelector('[data-oxygen-mount]')?.shadowRoot ||
    Array.from(hostDoc()?.querySelectorAll('.oxygen-screen *') || []).find(node => node.shadowRoot)?.shadowRoot;
  const startControl = () => current?.id === 'oxygen'
    ? oxygenRoot()?.querySelector('button[data-action="start"]')
    : action('start-measure');
  const choicesInHost = () => [...(hostDoc()?.querySelectorAll('.device [data-action="' +
    (current?.id === 'grip' ? 'local-side' : 'posture-first') + '"]') || [])];
  function scale() { shell.style.setProperty('--scale', Math.min(1,innerWidth/360,innerHeight/640)); }
  addEventListener('resize',scale); scale();
  function say(text) { clearTimeout(noticeTimer); $('#notice').textContent=text; noticeTimer=setTimeout(()=>$('#notice').textContent='',3200); }
  function change(value) {
    if(!['entering','ready','returning'].includes(value) && prepConnection){
      prepConnection.destroy();prepConnection=null;prepDeviceKey=null;
      const row=$('#connection');row.replaceChildren();row.hidden=true;
    }
    if(value!==phase)window.MeasurementFinish?.cancel();
    const fromOverview=['home','handoff'].includes(phase);
    if(motionHome && phase==='home' && value!=='home'){
      ++shotRequest;
      if(!['result','sport','lung-prep','measure-prep'].includes(value) && (!cuffSession || value!=='entering'))stage?.pausePreview();
      stopSubjectFade();
      shownPose=null;delete shell.dataset.poseVisible;
    }
    revealAnimation?.cancel();
    revealAnimation=null;
    delete shell.dataset.motionReveal;
    if(value==='home' || (current?.id!=='balance' && value!=='returning'))delete shell.dataset.balanceSession;
    shell.dataset.phase = phase = value;
    syncSportArt();
    prep.inert = !['entering','ready'].includes(phase);
    if (cameraProject) camera.contentWindow?.postMessage({type:'camera-visibility',active:phase==='camera'},location.origin);
    camera.inert=phase!=='camera'; camera.tabIndex=camera.inert?-1:0;
    if(bodyGuideOpen)bodyGuide.contentWindow?.postMessage({type:'body-guide-visibility',active:phase==='static'},location.origin);
    bodyGuide.inert=phase!=='static';bodyGuide.tabIndex=bodyGuide.inert?-1:0;
    assist.hidden=phase!=='static' || params.get('assist')!=='1';
    frame.inert = phase !== 'native';
    frame.tabIndex = frame.inert ? -1 : 0;
    if(fromOverview && motionProjects.has(current?.id) && ['native','camera'].includes(value) &&
       !matchMedia('(prefers-reduced-motion: reduce)').matches){
      // The real destination is ready to receive input while the last overview
      // frame and its controls fade beneath it.
      shell.dataset.motionReveal='true';
      home.setPhase('leaving');
      const incoming=value==='camera'?camera:frame;
      revealAnimation=incoming.animate([{opacity:0},{opacity:1}],{duration:260,easing:'ease-out'});
      revealAnimation.onfinish=()=>{
        delete shell.dataset.motionReveal;
        home.setPhase('away');
        revealAnimation=null;
      };
    }
  }
  let lastPostureHome=null;
  function followLinkedOverview(){
    if(!pendingOverview)return false;
    if(!hostLoaded)return true;
    const session=binding();
    if(session){
      const id=pendingOverview;
      pendingOverview=null;
      if(session.model.selected.id!==id){
        session.onSelect(id);
        return true;
      }
      return false;
    }
    const status=hostWindow()?.openLinkedSessionOverview?.();
    if(status==='protected'){pendingOverview=null;return false;}
    return true;
  }
  function reflect() {
    if(followLinkedOverview())return;
    const live=binding()?.model;
    if(live)lastPostureHome=live;
    const model = live || (phase==='posture-return'?lastPostureHome:null);
    if (!model || !home) return;
    if(sceneReview && !sceneRecordsReady){
      if(!sceneModulesReady || !hostWindow().sceneRecordStore || !state()?.user)return;
      sceneRecordsReady=true;
      if(sceneReview.initializeRecords())return; // The host emits a fresh model after loading samples.
    }
    const id = model.selected.id;
    home.updateProjects(model.projects.map(project => {
      const update = {...project};
      const session=state(),item=session?.results?.[project.id];
      const freshPosture=phase==='posture-return' && project.id==='posture' && !!item && !item.partial;
      const own=(project.readable||freshPosture) && !session?.privacyLocked && !session?.selectedHistory && item?.participantId===session?.user?.id;
      if(freshPosture && own)Object.assign(update,{readable:true,recorded:true,status:'Recorded'});
      update.ratings=own ? ResultRating.read(project.id,item,hostWindow()) : [];
      if (!update.readable) update.fields=[];
      if (project.id === id) update.fields=model.selected.fields;
      if(unified && project.id==='posture' && own){
        const metrics=hostWindow()?.PostureReport?.overview(item);
        if(metrics?.length)Object.assign(update,{fields:metrics,cardOpensResult:true});
      }
      if(sceneReview?.has(project.id)){
        const record=sceneReview.recordFor(project.id);
        if(record)Object.assign(update,{readable:true,cardOpensResult:true,recorded:!record.partial,
          status:record.partial?'Partial':'Recorded',fields:sceneReview.summary(project.id,record)});
      }
      if(project.id==='balance' && state()?.results.balance && project.readable){
        const values=state().results.balance.values;
        update.fields=[['balance','Balance score','%'],['holdDuration','Valid hold','s']].flatMap(([key,label,unit])=>{
          const n=values.find(v=>v.id===key&&!v.pending)?.value;
          return Number.isFinite(n)?[{label,value:n,unit}]:[];
        });
        update.cardOpensResult=true;
      }
      return update;
    }));
    if ((pendingProject || pendingCuff) && hostLoaded && phase==='home') queueMicrotask(tryPending);
    if (phase === 'home' && id !== overview) {
      overview = id;
      home.setOverview(id);
      showOverview(id);
    }
  }
  function select(id) {
    pendingCuff=null;
    if (phase !== 'home' || !binding() || !projects.has(id)) return;
    binding().onSelect(id);
    reflect();
  }
  function nativeView() {
    const enteringBody=phase==='home' && route()==='result/body';
    const visit=++revision;
    if(motionHome)stage?.pausePreview?.();
    home.setPhase(enteringBody && !reducedMotion.matches?'leaving':'away');
    change('native');
    if(enteringBody && !reducedMotion.matches)setTimeout(()=>{
      if(revision===visit && phase==='native')home.setPhase('away');
    },330);
    frame.focus({preventScroll:true});
  }
  function syncStatic(force=false) {
    if(phase!=='static')return;
    const skip=action('skip'), start=action('start-measure');
    const index=state()?.localTasks?.bodyGuide ?? 0;
    const canSkip=!!skip && !skip.disabled;
    const canStart=!!start && !start.disabled && route()==='prepare/body' && !state()?.acq && !bodyExitDialog;
    const manual=!!state()?.localTasks?.bodyGuideManual;
    const key=index+'-'+canSkip+'-'+canStart+'-'+manual;
    if(force || lastGuideState!==key) {
      bodyGuide.contentWindow?.postMessage({type:'body-guide-state',index,canSkip,canStart,manual},location.origin);
      lastGuideState=key;
    }
    $('#assist-start').disabled=!canStart;
  }
  function loadStaticGuide() {
    const doc=hostDoc();
    const still=reducedMotion.matches?'/anovator-p-series-demo/8917/device/assets/body-ui/mo-measuring-poster.png':'/anovator-p-series-demo/8917/content/composition/measure-first-frame.webp';
    if(doc && !doc.head.querySelector('link[rel="preload"][href="'+still+'"]')){
      const link=doc.createElement('link');link.rel='preload';link.as='image';link.href=still;
      doc.head.append(link);
    }
    if(!bodyGuideOpen) {
      bodyGuideOpen=true;
      bodyGuide.contentWindow.location.replace('/anovator-p-series-demo/8917/content/static/body/index.html?hosted=1');
    }
  }
  function openStatic() {
    revision++;home.setPhase('away');bodyExitDialog=false;
    loadStaticGuide();
    change('static');syncStatic(true);bodyGuide.focus({preventScroll:true});
  }
  function closeStatic() {
    if(!bodyGuideOpen)return;
    bodyGuideOpen=false;bodyExitDialog=false;lastGuideState='';
    bodyGuide.contentWindow.location.replace('about:blank');
  }
  bodyGuide.addEventListener('load',()=>syncStatic(true));
  let bodyRetesting=false,dispatchingBodyRetest=false;
  async function retestBodyFromReport(){
    if(bodyRetesting)return;
    const visit=revision,record=state()?.results?.body;
    bodyRetesting=true;frame.inert=true;
    let reportFade,guideFade;
    try{
      loadStaticGuide();
      const loaded=()=>bodyGuide.contentDocument?.URL!=='about:blank' && bodyGuide.contentDocument?.readyState==='complete';
      if(!loaded())await new Promise(resolve=>{
        const onLoad=()=>{if(loaded() || !bodyGuideOpen){bodyGuide.removeEventListener('load',onLoad);resolve();}};
        bodyGuide.addEventListener('load',onLoad);
      });
      const preview=bodyGuide.contentWindow.prepareBodyGuidePreview;
      if(!preview)throw Error('Guide did not load');
      await preview(state()?.localTasks?.bodyGuide ?? 0);
      const stillOnReport=()=>{
        const receipt=state()?.results?.body;
        return visit===revision && phase==='native' && route()==='result/body' && receipt &&
          receipt.revision===record?.revision && receipt.participantId===record?.participantId && receipt.attempt===record?.attempt;
      };
      if(!stillOnReport())return;
      if(!reducedMotion.matches){
        shell.dataset.bodyRetake='release';
        reportFade=frame.animate([{opacity:1},{opacity:0}],{duration:105,easing:'ease-in',fill:'forwards'});
        await reportFade.finished;
      }
      if(!stillOnReport())return;
      shell.dataset.bodyRetake='blend';
      if(!reducedMotion.matches){
        guideFade=bodyGuide.animate([{opacity:0},{opacity:1}],{duration:190,easing:'cubic-bezier(.25,.65,.3,1)',fill:'both'});
        await guideFade.finished;
      }
      if(!stillOnReport())return;
      // The replacement is already opaque. Let the native engine perform the real
      // retest while its original preparation screen is covered in the same task.
      const button=action('retest');
      if(!button || button.disabled)return;
      dispatchingBodyRetest=true;
      button.click();
      if(route()==='prepare/body' && hostDoc()?.querySelector('[data-body-stage="guide"]')){
        lastState=route();openStatic();
      }
    }catch(error){
      if(phase==='native' && route()==='result/body'){
        closeStatic();say('The position guide could not load. Try Retest again.');
      }
    }finally{
      dispatchingBodyRetest=false;bodyRetesting=false;
      guideFade?.cancel();reportFade?.cancel();delete shell.dataset.bodyRetake;
      frame.inert=phase!=='native';
    }
  }
  function bindBodyRetest(doc){
    doc.addEventListener('click',event=>{
      if(dispatchingBodyRetest || !shell.dataset.compositionScene || phase!=='native' || route()!=='result/body')return;
      if(!event.target.closest('button[data-action="retest"]:not(:disabled)') || doc.querySelector('dialog[open]'))return;
      event.preventDefault();event.stopImmediatePropagation();
      void retestBodyFromReport();
    },true);
  }
  async function startBodyMeasurement(){
    if(phase!=='static' || shell.hasAttribute('data-body-start') || bodyExitDialog || route()!=='prepare/body' || state()?.acq)return;
    const doc=hostDoc(),guideRoot=bodyGuide.contentDocument.documentElement;
    shell.dataset.bodyStart='hold';
    doc.documentElement.dataset.bodyLaunch='hold';
    let guideFade,started=false;
    try{
      started=frame.contentWindow.startStaticBodyMeasurement();
      if(!started)return;
      nativeView();
      frame.inert=true;
      const visit=revision,attempt=state()?.acq?.id;
      const isMeasuring=()=>visit===revision && phase==='native' && route()==='measure/body' && state()?.acq?.id===attempt;
      // Decode the picture from the actual measuring film in the native layer
      // while the guide still completely covers it. Only this attempt may reveal it.
      const since=performance.now();
      let waitingForImage='',decodedImage='';
      while(isMeasuring()){
        const screen=doc.querySelector('[data-body-stage="measure"]');
        const picture=screen?.querySelector('.body-measure-media img');
        const film=screen?.querySelector('.body-measure-media video');
        const icon=screen?.querySelector('.review-topic-heading img');
        const src=picture?.currentSrc || picture?.src;
        if(src && src!==waitingForImage){
          waitingForImage=src;
          picture.decode().then(()=>{decodedImage=src;},()=>{if(waitingForImage===src)waitingForImage='';});
        }
        const artworkReady=(src && decodedImage===src) || film?.hasAttribute('data-presented');
        const fallbackFailed=picture?.complete && !picture.naturalWidth && picture.src.endsWith('mo-measuring-poster.png');
        if((artworkReady || fallbackFailed) && (icon?.complete || performance.now()-since>350))break;
        await new Promise(requestAnimationFrame);
      }
      if(!isMeasuring())return;
      if(!reducedMotion.matches){
        guideRoot.classList.add('body-start-release');
        doc.documentElement.dataset.bodyLaunch='reveal';
        shell.dataset.bodyStart='reveal';
        guideFade=bodyGuide.animate([{opacity:1},{opacity:1,offset:.24},{opacity:0}],{
          duration:300,easing:'cubic-bezier(.3,0,.3,1)',fill:'forwards'
        });
        await guideFade.finished;
      }
    }finally{
      guideRoot.classList.remove('body-start-release');
      delete doc.documentElement.dataset.bodyLaunch;
      delete shell.dataset.bodyStart;
      guideFade?.cancel();
      if(started && phase!=='static')closeStatic();
      frame.inert=phase!=='native';
      if(started && phase==='native')frame.focus({preventScroll:true});
    }
  }
  $('#assist-start').onclick=()=>{if(!assist.hidden)startBodyMeasurement();};
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin || event.source!==bodyGuide.contentWindow || phase!=='static')return;
    const msg=event.data;
    if(msg?.type==='body-guide-ready'){syncStatic(true);return;}
    if(msg?.type==='body-guide-start'){startBodyMeasurement();return;}
    if(msg?.type==='body-guide-home'){back();return;}
    if(msg?.type==='body-guide-step' && Number.isInteger(msg.index) && msg.index>=0 && msg.index<4){
      const tabs=hostDoc()?.querySelectorAll('.device [data-action="body-guide"]');
      const tab=Array.from(tabs || []).find(el=>JSON.parse(el.dataset.payload || '{}').index===msg.index);
      if(tab && !tab.disabled){tab.click();syncStatic(true);}
      return;
    }
    if(msg?.type==='body-guide-skip'){
      const skip=action('skip');if(!skip || skip.disabled)return;
      lastState=route();nativeView();skip.click();return;
    }
    if(msg?.type==='body-guide-exit'){
      const end=action('project-end');
      if(!end || end.disabled)return;
      end.click();
      const dialog=hostDoc().querySelector('.assessment-end-dialog[open]');
      if(!dialog)return;
      bodyExitDialog=true;lastState=route();
      shell.setAttribute('data-body-exit','');
      hostDoc().documentElement.classList.add('static-body-exit');
      nativeView();
      dialog.addEventListener('close',()=>{
        bodyExitDialog=false;
        shell.removeAttribute('data-body-exit');
        hostDoc().documentElement.classList.remove('static-body-exit');
        if(route()==='prepare/body')openStatic();
      },{once:true});
    }
  });
  function loadCamera(p,retest=false,side=null,defer=false) {
    const same=cameraProject===p.id;
    cameraProject=p.id;cameraDialog=false;
    camera.title=p.label+' · camera guidance';
    if(!same){
      const address=new URL('/anovator-p-series-demo/8917/content/camera/'+p.id+'/anovator-p-series-demo/8917/index.html',location.href);
      if(p.id==='posture'){address.searchParams.set('embed','arc');address.searchParams.set('confirmation','inner-wave');}
      if(p.id==='posture' && postureRun){
        address.searchParams.set('run',postureRun.id);
        if(postureRun.side)address.searchParams.set('retake',postureRun.side);
      }
      if(params.get('camera')==='manual')address.searchParams.set(p.id==='posture'?'feed':'source',p.id==='posture'?'manual':'events');
      if(resultScenes && p.id==='shoulder'){
        address.searchParams.set('results','scene');
        const baseline=sceneReview.recordFor('shoulder')?.sides ?? {left:{},right:{}};
        const count=Object.keys(baseline[side] || {}).length;
        camera.shoulderSession={id:crypto.randomUUID(),side,baseline,unified,
          mode:side?['measure','resume','retest'][count]:'measure'};
        if(retest)address.searchParams.set('retest','1');
        if(side)address.searchParams.set('side',side);
        if(defer)address.searchParams.set('handoff','1');
      }
      camera.contentWindow.location.replace(address.href);
    }
  }
  function openCamera(p,retest=false,side=null) {
    if(unified && p.id==='posture')return openPostureCamera(p);
    revision++;
    if(motionHome)stage?.pausePreview?.();
    home.setPhase('away');
    loadCamera(p,retest,side);
    change('camera');camera.focus({preventScroll:true});
  }
  function closeCamera(){
    if(!cameraProject)return;
    cameraProject=null;cameraDialog=false;
    delete camera.shoulderSession;
    if(postureRun){hostWindow()?.PostureReport?.cancel();postureRun=null;}
    camera.contentWindow.location.replace('about:blank');
  }
  let postureRun=null;
  let postureExit=null;
  function releasePostureExit(){
    clearTimeout(postureExit?.timer);
    postureExit=null;
    delete shell.dataset.postureReady;
    delete shell.dataset.postureTransit;
    $('#overview').inert=false;
  }
  // The outgoing screen remains the actual native report. Its original action
  // runs only once the camera or the overview completely covers the host.
  window.addEventListener('posture-result-action',event=>{
    if(!unified)return;
    if(postureExit){event.preventDefault();return;}
    if(phase!=='native'||route()!=='result/posture')return;
    const {action,view,perform}=event.detail;
    if(!['retest','project-home'].includes(action)||!['front','side'].includes(view))return;
    event.preventDefault();
    ++revision;
    for(const node of [frame,camera])node.getAnimations().forEach(a=>a.cancel());
    closeCamera();
    const exit=postureExit={action,view,perform};
    frame.inert=true;
    if(action==='project-home'){
      shell.dataset.postureTransit='to-home';
      change('posture-return');
      overview='posture';home.setOverview(overview);home.setPhase('home');
      $('#overview').inert=true;
      const prepareOverview=async ()=>{
        if(!stage)await ensureStage();
        if(postureExit!==exit)return;
        await showOverview(overview,true);
        if(postureExit!==exit)return;
        reflect();
        dissolvePosture(frame,1,0,finishHome);
      };
      async function finishHome(){
        if(postureExit!==exit)return;
        // The visible overview is ready. Keep the native host covered while
        // its session rebinds the project menu on the next render.
        delete shell.dataset.postureTransit;
        perform();
        const deadline=performance.now()+2200;
        while(!binding() && postureExit===exit && performance.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,16));
        }
        if(postureExit!==exit)return;
        releasePostureExit();
        if(!binding()){nativeView();return;}
        if(binding().model.selected.id!==overview)binding().onSelect(overview);
        if(history.state?.prep)history.replaceState(null,'',location.href);
        current=null;change('home');reflect();home.focusProject?.(overview);
      }
      void prepareOverview();
      return;
    }
    shell.dataset.postureTransit='from-report';
    home.setPhase('away');change('handoff');
    postureRun={id:crypto.randomUUID(),side:view};
    loadCamera(projects.get('posture'));
    exit.timer=setTimeout(()=>{
      if(postureExit!==exit)return;
      closeCamera();releasePostureExit();change('native');
      say('The camera did not open. Please try again.');
    },12000);
  });
  async function openPostureCamera(p){
    if(cameraProject==='posture' && postureRun && !postureRun.saved && phase==='native'){
      cameraDialog=false;change('camera');camera.focus({preventScroll:true});return;
    }
    if(cameraProject==='posture')closeCamera();
    const ticket=++revision, from=phase;
    home.setPhase('leaving');change('handoff');
    const report=await hostWindow()?.postureReady;
    if(ticket!==revision || phase!=='handoff' || route()!=='prepare/posture')return;
    const run=report?.begin();
    if(!run){nativeView();return;}
    postureRun=run;
    shell.dataset.postureTransit=from==='home'?'from-home':'from-report';
    loadCamera(p);
  }
  function dissolvePosture(node,from,to,finish){
    if(reducedMotion.matches){finish();return;}
    const fade=node.animate([{opacity:from},{opacity:to}],{duration:340,easing:'cubic-bezier(.24,.06,.23,1)'});
    fade.finished.then(finish,()=>{});
  }
  function showPostureReport(){
    const ticket=++revision;
    current=projects.get('posture');home.setPhase('leaving');
    shell.dataset.postureTransit='from-home';
    binding()?.onResult('posture');
    if(route()!=='result/posture'){delete shell.dataset.postureTransit;nativeView();return;}
    lastState=route();change('native');
    // Warm the destination behind the result so a quick Home tap can reveal
    // the same measured overview, including its proper model and camera.
    if(!stage && !stageFailed)void ensureStage();
    dissolvePosture(frame,0,1,()=>{
      if(ticket!==revision)return;
      delete shell.dataset.postureTransit;home.setPhase('away');frame.focus({preventScroll:true});
    });
  }
  window.addEventListener('message',async e=>{
    if(e.origin!==location.origin || e.source!==camera.contentWindow || !postureRun || e.data?.runId!==postureRun.id)return;
    const ticket=revision;
    if(e.data.type==='posture-ready' && phase==='handoff'){
      if(postureExit?.action==='retest'){
        const exit=postureExit;
        shell.dataset.postureReady='';
        dissolvePosture(camera,0,1,()=>{
          if(postureExit!==exit)return;
          const id=postureRun.id;
          change('camera');releasePostureExit();
          exit.perform();
          const run=hostWindow().PostureReport.begin(id);
          if(!run || run.side!==exit.view){closeCamera();nativeView();return;}
          postureRun=run;lastState=route();camera.focus({preventScroll:true});
        });
        return;
      }
      change('camera');
      dissolvePosture(camera,0,1,()=>{
        if(ticket!==revision)return;
        delete shell.dataset.postureTransit;home.setPhase('away');camera.focus({preventScroll:true});
      });
    }
    if(e.data.type==='posture-complete' && phase==='camera'){
      if(postureRun.saved)return;
      const saved=hostWindow().PostureReport.commit(postureRun.id,e.data.views,e.data.observed);
      if(!saved){say('The current session could not save this capture.');return;}
      postureRun.saved=true;
      const run=postureRun;
      if(!await window.MeasurementFinish.play('posture',state().results.posture) || run!==postureRun || ticket!==revision || phase!=='camera')return;
      shell.dataset.postureTransit='to-report';lastState=route();
      change('native');
      dissolvePosture(camera,1,0,()=>{
        if(ticket!==revision)return;
        delete shell.dataset.postureTransit;closeCamera();frame.focus({preventScroll:true});
      });
    }
  });
  async function crossShoulder(direction,side,saved,reading){
    if(shoulderTransfer)return;
    const controller=new AbortController(), {signal}=controller;
    shoulderTransfer=controller;
    const capture=direction==='capture';
    const panel=$('#scene-result');
    side=side==='right'?'right':'left';
    try {
      if(capture){
        stage?.shoulderHandoff(side,'capture');
        loadCamera(current,true,side,true);
      }
      // Keep the outgoing screen painted while source photography and the destination load.
      const [doc]=await Promise.all([window.ShoulderTransition.documentReady(camera,signal),capture?null:ensureStage()]);
      if(signal.aborted)return;
      if(!capture){
        await stage?.shoulderHandoff(side,'align',{immediate:true});
        if(signal.aborted)return;
        sceneReview.show('shoulder',saved,{focus:false});
      }
      panel.inert=true;
      shell.dataset.shoulderHandoff=direction;
      const finish=()=>{
        if(signal.aborted)return;
        if(capture){
          sceneReview.hide();change('camera');
          camera.focus({preventScroll:true});
        }else{
          shell.dataset.shoulderSettled='true';
          change('result');closeCamera();panel.inert=false;
          $('#result-home')?.focus({preventScroll:true});
        }
      };
      await window.ShoulderTransition.play({shell,camera,doc,panel,side,reading,capture,signal,
        move:capture?null:()=>stage?.shoulderHandoff(side,'result'),finish,
        home:returnSceneHome});
    }catch(error){
      if(signal.aborted)return;
      console.warn('Shoulder scene handoff:',error.message);
      if(capture){closeCamera();sceneRun=null;panel.inert=false;say('Camera preview could not load. Tap the shoulder to retry.');}
      else{closeCamera();await showProjectResult('shoulder',saved);}
    }finally{
      if(shoulderTransfer===controller){
        delete shell.dataset.shoulderHandoff;
        shoulderTransfer=null;
      }
    }
  }
  window.addEventListener('message',async event=>{
    if(event.origin!==location.origin || event.source!==camera.contentWindow || phase!=='camera')return;
    if(shoulderTransfer){
      if(event.data?.type==='camera-home' && event.data.runId===camera.shoulderSession?.id)returnSceneHome();
      return;
    }
    if(sceneReview && current?.id==='shoulder' && sceneRun){
      const {type,sides,runId,lastReading}=event.data||{};
      const session=camera.shoulderSession;
      if(!session || runId!==session.id)return;
      if(type==='shoulder-progress'||type==='shoulder-result'){
        const complete=type==='shoulder-result';
        if(!sides || typeof sides!=='object')return;
        const receipts=Object.entries(sides);
        if(!receipts.length || receipts.some(([s,motions])=>{
          if(!['left','right'].includes(s) || session.side && session.side!==s || !motions || typeof motions!=='object')return true;
          const pairs=Object.entries(motions);
          return !pairs.length || pairs.some(([direction,v])=>!['side','forward'].includes(direction) ||
            !Number.isFinite(v) || v<0 || v>180 || session.mode!=='retest' && session.baseline[s]?.[direction]!=null);
        }))return;
        if(session.mode==='retest' && (!complete || Object.keys(sides[session.side]).length!==2))return;
        const saved=hostWindow().sceneRecordStore?.save('shoulder',{sides,ratings:event.data.ratings},{token:sceneRun,progress:!complete});
        if(!saved){
          returnSceneHome();say('The session changed. These readings were not saved.');return;
        }
        if(complete){
          const turn=revision;
          const last=lastReading && Number.isFinite(lastReading.value) &&
            sides[lastReading.side]?.[lastReading.direction]===lastReading.value?lastReading:null;
          sceneRun=null;
          if(await window.MeasurementFinish.play('shoulder',saved) && turn===revision && phase==='camera' && session===camera.shoulderSession){
            crossShoulder('result',last?.side || session.side || receipts.at(-1)[0],saved,last);
          }
        }
        return;
      }
      if(type==='camera-home'){returnSceneHome();return;}
      if(type==='camera-end'){
        if(!openSceneEnd())camera.contentWindow.postMessage({type:'camera-visibility',active:true},location.origin);
        return;
      }
    }
    if(event.data?.type==='camera-home') back();
    if(event.data?.type==='camera-end'){
      const end=action('project-end');
      if(end && !end.disabled) {
        cameraDialog=true;lastState=route();nativeView();end.click();
      } else back();
    }
  });
  function openNative(type,id) {
    pendingCuff=null;
    if (phase !== 'home' || !binding()) return;
    if(unified && id==='posture' && type==='result'){showPostureReport();return;}
    if(type==='result' && id==='balance' && canReviewBalance()){openStoredBalance();return;}
    if(type==='result' && sceneReview?.has(id)){openSceneProject(id);return;}
    if(type==='result' && id==='body'){current=projects.get(id);if(overview!==id)select(id);}
    if(type === 'settings') binding().onSettings(); else binding().onResult(id);
    if (!binding()) nativeView();
  }
  function navButton(name,direction,handler,disabled) {
    const b=document.createElement('button');
    b.type='button'; b.setAttribute('aria-label',name); b.disabled=disabled;
    b.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="' +
      (direction === 'back' ? 'm12 4-6 6 6 6' : 'm8 4 6 6-6 6') + '"/></svg>';
    b.addEventListener('click',handler); return b;
  }
  function setChoice(value) {
    const button=choicesInHost().find(b=>Object.values(JSON.parse(b.dataset.payload || '{}')).includes(value));
    if (!button || button.disabled) return;
    button.click(); choice=value; stage.detail(current.id,value);
    paint();
    $('#choices [aria-pressed="true"]')?.focus({preventScroll:true});
  }
  function guide(index) {
    step=index;
    if (['bp','oxygen','lung'].includes(current.id)) {
      closeup = current.id === 'bp' && step===0 || current.id==='oxygen' && step===1;
      setInstrumentView();
    }
    if (current.id==='agility' && step===1) stage.detail('agility','demonstrate');
    paint();
  }
  function setInstrumentView() {
    if(cuffSession && current?.id==='bp')return stage?.cuffView(closeup);
    return stage?.detail(current.id,closeup?'contact':'posture');
  }
  function paint() {
    const p=current, row=p.steps[step], selected=p.choices?.options.find(o=>o.value===choice);
    $('#project-name').textContent=p.label;
    $('#cue').textContent=selected?.title || p.title;
    const nav=$('#guide-nav'), heading=document.createElement('div'); heading.className='step-heading';
    const order=document.createElement('span'); order.className='step-index';
    if (p.steps.length>1) {
      order.textContent=(row.phase==='after-start'?'After Start · ':'') + (step+1)+' / '+p.steps.length;
      heading.append(order);
    }
    const label=document.createElement('span'); label.textContent=row.label; heading.append(label);
    nav.replaceChildren(heading);
    if (p.steps.length>1) {
      const controls=document.createElement('div'); controls.className='browsers';
      controls.append(navButton('Previous cue','back',()=>{guide(step-1); $('#guide-nav [aria-label="Next cue"]').focus();},step===0),
        navButton('Next cue','next',()=>{guide(step+1); $('#guide-nav [aria-label="Previous cue"]').focus();},step===p.steps.length-1));
      nav.append(controls);
    }
    $('#detail').textContent=selected?.detail || row.detail;
    $('#prep-note').textContent=p.note || '';
    const choices=$('#choices');choices.replaceChildren();
    function option(title,value,active,handler,disabled=false){
      const b=document.createElement('button'); b.type='button'; b.textContent=title;
      b.disabled=disabled; b.dataset.choice=value; b.setAttribute('aria-pressed',String(active));
      b.onclick=handler; choices.append(b);
    }
    if (p.choices) {
      choices.setAttribute('aria-label',p.id==='grip'?'Starting hand':'Starting view');
      for(const o of p.choices.options) {
        const native=choicesInHost().find(b=>Object.values(JSON.parse(b.dataset.payload || '{}')).includes(o.value));
        option(o.label,o.value,choice===o.value,()=>setChoice(o.value),!native||native.disabled);
      }
    } else if (['bp','oxygen','lung'].includes(p.id)) {
      choices.setAttribute('aria-label','Camera view');
      for (const zoom of [false,true]) option(zoom?'Contact':'Position',zoom?'contact':'posture',zoom===closeup,()=>{
        closeup=zoom;setInstrumentView();paint();$('#choices [aria-pressed="true"]').focus({preventScroll:true});});
    }
    refreshGate();
  }
  function secondaryControl() {
    const available=b=>b && !b.hidden && !b.closest('[hidden],[inert]') && b.getBoundingClientRect().height>0;
    if(current?.id==='oxygen'){
      const group=oxygenRoot()?.getElementById('actions-ready');
      return [...(group?.querySelectorAll('button[data-action="skip"],button.action-end') || [])].find(available);
    }
    return [...(hostDoc()?.querySelectorAll('.device [data-action="skip"]') || [])].find(available);
  }
  $('#prep-secondary').onclick=()=>{
    if (!['entering','ready'].includes(phase)) return;
    const control=secondaryControl();
    if(!control || control.disabled)return;
    const oldRoute=route();
    control.click();
    const next=route();
    if(binding() || hostDoc()?.querySelector('atlas-device-home')) {
      if(history.state?.prep)history.back();else restore({nativeAtHome:true});
    } else if(next!==oldRoute && next?.startsWith('prepare/')) {
      enter(next.split('/')[1],true);
    } else {
      lastState=next;nativeView();
    }
  };
  function refreshGate() {
    if(!current) return;
    const dev=current.device, connected=dev ? state()?.settings.peripherals?.[dev.key]===true : true;
    const conn=$('#connection');
    if(prepDeviceKey!==(dev?.key ?? null)){
      prepConnection?.destroy();prepConnection=null;prepDeviceKey=dev?.key ?? null;
      conn.replaceChildren();conn.hidden=!dev;
      if(dev)prepConnection=window.createDeviceConnectionStatus(conn,{
        label:dev.name,deferEntry:true,
        onConnect(){
          const oxygenConnect=current.id==='oxygen' && oxygenRoot()?.querySelector('button[data-action="connect"]:not(:disabled)');
          if(oxygenConnect){oxygenConnect.click();return true;}
          if(!hostWindow()?.openPreparationDeviceSettings?.(current.id))return false;
          lastState=route();nativeView();return true;
        }
      });
    }
    prepConnection?.update(dev ? state()?.settings?.peripherals?.[dev.key] : null);
    if(phase==='ready')prepConnection?.reveal();
    if(dev && connected && route()==='prerequisites' && state()?.pendingTest===current.id)action('resume-pending')?.click();
    const secondary=secondaryControl(), aux=$('#prep-secondary');
    aux.hidden=!secondary;
    aux.disabled=!secondary || secondary.disabled;
    const label=secondary?.textContent.trim() || '';
    if(aux.firstElementChild.textContent!==label) aux.firstElementChild.textContent=label;
    const start=startControl();
    $('#start span').textContent = current.primary;
    const balanceNext=prep.querySelector('.balance-guide [data-service=next]');
    if(balanceNext){balanceNext.disabled=!secondary || secondary.disabled;balanceNext.hidden=current.id==='balance' && !secondary;}
    $('#start').disabled = (!connected || !start || start.disabled || !['entering','ready'].includes(phase));
  }
  function readChoice(p) {
    if(!p.choices)return;
    const active=choicesInHost().find(b=>b.getAttribute('aria-pressed')==='true' || b.getAttribute('aria-selected')==='true');
    const payload=JSON.parse(active?.dataset.payload||'{}');
    const session=state();
    if (p.id==='grip') {
      const start=JSON.parse(action('start-measure')?.dataset.payload || '{}');
      return start.view || session?.retakeView || session?.localTasks?.grip || payload.side || p.choices?.initial;
    }
    return session?.retakeView || session?.localTasks?.postureFirst || payload.view || p.choices?.initial;
  }
  // The host owns the real preparation/Start actions. The visible page keeps
  // its existing canvas, including the exact pose visible when Pressure was tapped.
  async function showCuffPreparation(turn) {
    paint();
    $('#back').focus({preventScroll:true});
    if(!stage && !stageFailed)await ensureStage();
    if(turn!==revision || phase!=='entering')return;
    if(stage)await stage.cuffView(closeup);
    if(turn!==revision || phase!=='entering')return;
    home.setPhase('away');change('ready');refreshGate();
  }
  function browsePressure(trigger,fromHistory=false) {
    if(unified && phase==='home' && binding())return enter('bp');
    if(!motionHome || phase!=='home' || cuffSession)return;
    if(!hostLoaded || !binding()){
      pendingCuff={trigger,fromHistory};return;
    }
    pendingCuff=null;pendingProject=null;
    const turn=++revision;
    cuffSession={source:shownPose || overview,trigger};
    shell.dataset.cuffSession='';
    current=projects.get('bp');step=0;closeup=true;choice=undefined;
    home.setPhase('leaving');change('entering');
    binding().onMeasure('bp');
    lastState=route();
    if(lastState!=='prepare/bp' && !(lastState==='prerequisites' && state()?.pendingTest==='bp')){
      if(binding()){
        cuffSession=null;delete shell.dataset.cuffSession;
        current=null;home.setPhase('home');change('home');showOverview(overview,true);
      }else nativeView();
      return;
    }
    if(!fromHistory){
      const entry={prep:'bp',cuff:true};
      if(history.state?.prep)history.replaceState(entry,'',location.href);
      else history.pushState(entry,'',location.href);
    }
    return showCuffPreparation(turn);
  }
  async function startFromOverview(p,turn) {
    // Oxygen mounts its own shadow tree. Keep the overview visible until the
    // original Start action is available, then send this one explicit click.
    home.setPhase('leaving');change('handoff');
    const end=performance.now()+2200;
    while(turn===revision && performance.now()<end && route()==='prepare/'+p.id && !state()?.acq){
      const control=startControl();
      if(control && !control.disabled && !control.closest('[hidden],[inert]')){
        control.click();
        break;
      }
      await new Promise(resolve=>setTimeout(resolve,32));
    }
    if(turn!==revision)return;
    lastState=route();
    nativeView();
  }
  async function enter(id,alreadyOpen=false,fromHistory=false) {
    if(unified && id==='posture' && !alreadyOpen && phase==='home' && binding() && overview!==id)select(id);
    if(unified && id==='posture' && !alreadyOpen && phase==='home' && binding() && state()?.results.posture?.participantId===state()?.user?.id){
      pendingProject=null;if(overview!==id)select(id);showPostureReport();return;
    }
    if(id==='body' && !alreadyOpen && phase==='home' && binding()?.model.projects.some(p=>p.id===id && p.readable)){
      pendingProject=null;openNative('result','body');return;
    }
    if(unified && alreadyOpen && sceneReview?.has(id) && id!=='lung' && !state()?.acq &&
      (route()==='prepare/'+id || (route()==='prerequisites' && state()?.pendingTest===id))){
      pendingProject=null;
      if(!measureLayer && state()?.user && state()?.consent && !state()?.privacyLocked)openMeasurementGuide(id,!!sceneReview.recordFor(id),null);
      return;
    }
    if(id==='lung' && alreadyOpen && sceneReview?.has(id) && !state()?.acq &&
      (route()==='prepare/lung' || route()==='prerequisites' && state()?.pendingTest==='lung')){
      pendingProject=null;openLungGuideLink=false;await sceneReview.loaded;
      if(!lungGuide && !lungCapture)openLungPreparation(!!sceneReview.recordFor('lung'));
      return;
    }
    if(id==='balance' && sceneReview && !sceneRecordsReady && !alreadyOpen){pendingProject=id;return;}
    if(sceneReview?.has(id) && !alreadyOpen && phase==='home' && binding()){
      pendingProject=null;openSceneProject(id);return;
    }
    if(id==='balance' && !alreadyOpen && phase==='home' && canReviewBalance()){openStoredBalance();return;}
    pendingCuff=null;
    if(cuffSession && id!=='bp'){
      stage?.endCuffView({immediate:true});
      cuffSession=null;delete shell.dataset.cuffSession;
    }
    const direct=motionProjects.has(id) && phase==='home' && !fromHistory;
    if (!hostLoaded || ((!direct || id==='balance') && !stage && !stageFailed && needsStage(projects.get(id)))) {
      pendingProject=id; say('Opening the measurement studio…');return;
    }
    pendingProject=null; $('#notice').textContent='';
    if (!alreadyOpen) {
      if (phase!=='home' || !binding()) return;
      if(direct && id!==overview)select(id);
      if(id==='balance' && stage && motionHome){
        const entry=++balanceEntry;
        if(overview!==id)select(id);
        if(balanceHomeShot)await balanceHomeShot;
        if(entry!==balanceEntry || phase!=='home' || overview!==id || !binding())return;
      }
      binding().onMeasure(id);
    }
    const next=route();
    const waitingId = next==='prerequisites' && action('check-connection') ? state()?.pendingTest : null;
    if(!waitingId && !next?.startsWith('prepare/')) {if (!binding()) nativeView();return;}
    const p=projects.get(waitingId || next.split('/')[1]);
    if(!p){nativeView();return;}
    const turn=++revision; current=p; step=0; closeup=false; choice=readChoice(p);
    if(!fromHistory && !history.state?.prep) history.pushState({prep:p.id},'',location.href);
    else if(history.state?.prep && history.state.prep!==p.id) history.replaceState({prep:p.id},'',location.href);
    if(!waitingId && p.presentation==='static' && hostDoc()?.querySelector('[data-body-stage="guide"]')){openStatic();return;}
    if(!waitingId && p.presentation==='camera' && (!state()?.retakeView || unified && p.id==='posture')){openCamera(p);return;}
    if(!waitingId && p.id==='balance')return openBalanceGuide(turn,next);
    if(direct && id===p.id){
      if(!waitingId && (!p.device || state()?.settings.peripherals?.[p.device.key]===true))return startFromOverview(p,turn);
      if(!stage && !stageFailed){
        await ensureStage();
        if(turn!==revision)return;
      }
    }
    if(!waitingId && !stageFailed && p.presentation==='sport-stage'){
      lastState=next;
      stage.prepare(p.id);
      nativeView();
      return;
    }
    if(stageFailed || p.presentation){lastState=next;nativeView();return;}
    home.setPhase('leaving'); change('entering');
    paint(); $('#back').focus({preventScroll:true});
    const defaultChoice = p.id==='grip' ? 'left' : 'front';
    await (p.choices && choice!==defaultChoice ? stage.detail(p.id,choice) : stage.prepare(p.id));
    if(turn!==revision || phase!=='entering') return;
    if(canvas.dataset.r4Status==='error'){
      lastState=next;
      nativeView();
      return;
    }
    home.setPhase('away'); change('ready');refreshGate();
  }
  async function restore({nativeAtHome=false}={}) {
    if(shell.dataset.postureTransit!=='to-home')delete shell.dataset.postureTransit;
    if (!nativeAtHome && !binding()) {
      action('project-home')?.click();
      if(!binding() && !hostDoc()?.querySelector('atlas-device-home')) {
        action('skip')?.click();
        if(route()?.startsWith('result/')) action('project-home')?.click();
      }
      if(!binding() && !hostDoc()?.querySelector('atlas-device-home')) { nativeView();return; }
    }
    const turn=++revision, backId=current?.id;
    if(unified && backId==='posture' && binding() && binding().model.selected.id!=='posture')binding().onSelect('posture');
    const bodyReturn=motionHome && composition.isReturning();
    if(bodyReturn){
      overview='body';
      if(binding()?.model.selected.id!=='body')binding()?.onSelect('body');
      reflect();home.setOverview('body');
    }
    closeStatic();closeCamera();change('returning'); home.setPhase('returning');
    const cuff=cuffSession;
    if(cuff){
      overview=cuff.source;
      if(binding() && binding().model.selected.id!==overview)binding().onSelect(overview);
      home.setOverview(overview);
      if(stage)await stage.endCuffView();
      if(turn!==revision)return;
      if(stage && (canvas.dataset.project!==overview || (motionProjects.has(overview) && canvas.dataset.previewPhase!=='held'))){
        await showOverview(overview,true);
      }
      if(turn!==revision)return;
      shownPose=stage?overview:null;
      shell.toggleAttribute('data-static-pose',motionProjects.has(overview));
      shell.toggleAttribute('data-pose-visible',Boolean(shownPose));
    }else if(bodyReturn){
      await composition.finishReturn();
      if(turn!==revision)return;
      shownPose=stage?'body':null;
      shell.toggleAttribute('data-pose-visible',Boolean(shownPose));
    }else if(backId==='balance' && motionHome && stage && canvas.dataset.balanceHeld==='true' && (binding()?.model?.selected.id || overview)==='balance'){
      overview='balance';home.setOverview(overview);
      await stage.balanceView(false);
      if(turn!==revision)return;
      shownPose='balance';shell.dataset.poseVisible='true';shell.dataset.staticPose='';
    }else if(motionHome) {
      // Return control as soon as the grid is back; the body can settle while
      // the user browses another project.
      overview=binding()?.model?.selected.id || overview;
      home.setOverview(overview);
      if(stage)showOverview(overview);else ensureStage();
    }else if(stage)await stage.home(overview);else ensureStage();
    if(turn!==revision)return;
    current=null;home.setPhase('home');change('home');
    cuffSession=null;delete shell.dataset.cuffSession;
    reflect();
    if(cuff?.trigger?.isConnected)cuff.trigger.focus({preventScroll:true});
    else home.focusProject?.(backId || overview);
  }
  function back() {
    if(!['entering','ready','camera','static'].includes(phase))return;
    if(history.state?.prep){history.back();return;}
    restore();
  }
  addEventListener('popstate',e=>{
    if(phase==='balance-result' || phase==='balance-complete'){leaveBalanceHome();return;}
    if(measureLayer){returnSceneHome();return;}
    if(lungGuide){returnSceneHome();return;}
    if(sceneReview && (shoulderTransfer || ['result','sport'].includes(phase) || phase==='camera' && sceneRun)){
      returnSceneHome();return;
    }
    if(e.state?.scene && sceneReview?.has(e.state.scene) && phase==='home'){openSceneProject(e.state.scene);return;}
    if(e.state?.cuff && phase==='home')browsePressure(null,true);
    else if (e.state?.prep && phase==='home') enter(e.state.prep,false,true);
    else if (['ready','entering','camera','static','handoff'].includes(phase) || (phase==='native' && !state()?.acq && current && route()?.startsWith('prepare/'))) restore();
    else if (phase==='native' && state()?.acq) history.pushState({prep:current?.id},'',location.href);
  });
  $('#back').onclick=back;
  addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    if(phase==='balance-result' || phase==='balance-complete'){e.preventDefault();leaveBalanceHome();return;}
    if(measureLayer && !sceneEndDialog){e.preventDefault();returnSceneHome();return;}
    if(lungGuide && phase==='lung-prep'){e.preventDefault();returnSceneHome();return;}
    if(sceneReview && (shoulderTransfer || ['result','sport'].includes(phase) || phase==='camera' && sceneRun)){e.preventDefault();returnSceneHome();return;}
    if(['ready','entering','camera','static'].includes(phase)){e.preventDefault();back();}
  });
  $('#start').onclick=()=>{
    if(!['entering','ready'].includes(phase))return;
    refreshGate();if($('#start').disabled)return;
    const previous=route();
    startControl().click();
    if(current.id==='balance' && state()?.acq){showBalanceReading();return;}
    if(route()!==previous || state()?.acq || current.id==='oxygen')nativeView();
    else {refreshGate();say('Check the current preparation conditions.');}
  };
  home=ContinuityHome.mount($('#overview'),{variant,projects:catalog,motionProjects,onSelect:select,onMeasure:enter,
    onBrowsePressure:motionHome?browsePressure:undefined,
    onSettings:()=>openNative('settings'),onResult:id=>openNative('result',id)});
  if(resultScenes || lungOnly){
    sceneReview=window.mountProjectResults(shell,{
      lungOnly,unified,
      get:id=>hostWindow()?.sceneRecordStore?.get(id),
      ensureExamples:records=>hostWindow()?.sceneRecordStore?.ensureExamples(records),
      examples:scenario==='grid-review',
      home:returnSceneHome,continue:continueScene,retest:side=>startSceneCapture(current.id,true,side),end:openSceneEnd
    });
    sceneReview.loaded.then(()=>{sceneModulesReady=true;reflect();tryPending();});
  }
  async function openSceneProject(id){
    if(!binding()||state()?.acq||state()?.privacyLocked||state()?.assessmentClosing)return;
    if(overview!==id)select(id);
    if(!history.state?.scene) history.pushState({scene:id},'',location.href);
    else if(history.state.scene!==id)history.replaceState({scene:id},'',location.href);
    const turn=++revision;
    await sceneReview.loaded;
    if(turn!==revision || phase!=='home')return;
    const record=sceneReview.recordFor(id);
    if(id==='lung' && openLungGuideLink){
      openLungGuideLink=false;openLungPreparation(!!record);return;
    }
    if(record)showProjectResult(id,record);else startSceneCapture(id,false);
  }
  async function showProjectResult(id,record,outgoing=null){
    const turn=++revision;
    current=projects.get(id);home.setPhase('leaving');change('result');
    sceneReview.show(id,record,{focus:!outgoing});
    const result=$('#scene-result');
    const transition=outgoing?.revealResult(result);
    await ensureStage();
    if(turn!==revision||phase!=='result')return;
    await Promise.all([stage?.resultView(id),transition]);
    if(turn!==revision || phase!=='result')return;
    if(outgoing && lungCapture===outgoing){
      outgoing.close();lungCapture=null;
      result.tabIndex=-1;result.setAttribute('aria-label','Vital capacity result');
      result.focus({preventScroll:true});
    }
    home.setPhase('away');
    if(id==='lung' && params.get('lungLab')==='1' && parent!==window && document.referrer){
      const reviewer=new URL(document.referrer).origin;
      if(reviewer===location.origin){
        parent.postMessage({type:'lung-lab-result-ready'},reviewer);
      }
    }
  }
  const spirometerConnection=()=>hostWindow()?.sceneRecordStore?.spirometerConnection() ?? null;
  function disposeLungGuide(){lungGuide?.close();lungGuide=null;}
  canvas.addEventListener('prep-stage-lost',()=>{
    if(phase==='lung-prep')lungGuide?.settle(false);
  });
  canvas.addEventListener('prep-stage-restored',()=>{
    if(phase==='lung-prep' && stage && lungGuide)frameLungGuide(lungGuide);
  });
  async function frameLungGuide(guide){
    let framed=false;
    try{framed=!!stage && await stage.lungPreparation();}
    catch(error){console.warn('Lung preparation camera unavailable',error);}
    if(lungGuide!==guide)return;
    home.setPhase('away');guide.settle(framed);
  }
  async function openLungPreparation(retest){
    const turn=++revision;
    lungCapture?.close();lungCapture=null;sceneRun=null;
    disposeLungGuide();closeCamera();current=projects.get('lung');
    $('#notice').textContent='';
    if(phase==='result')sceneReview.retire();else sceneReview.hide();
    home.setPhase('leaving');change('lung-prep');
    const guide=window.LungResult.prepare(shell,{
      retest,connection:spirometerConnection,home:returnSceneHome,end:openSceneEnd,
      connect:()=>hostWindow()?.sceneRecordStore?.connectPeripheral('lung','spirometer'),
      cancel:()=>{
        const record=retest && sceneReview.recordFor('lung');
        if(!record){returnSceneHome();return;}
        disposeLungGuide();showProjectResult('lung',record);
      },
      check:()=>{
        if(phase!=='lung-prep')return;
        if(hostWindow()?.sceneRecordStore?.checkSpirometer()){
          guide.hide();home.setPhase('away');change('native');frame.focus({preventScroll:true});
        }else{guide.sync();say('Check that the spirometer is on, then try again.');}
      },
      start:beginLungBreath
    });
    lungGuide=guide;
    await ensureStage();
    if(turn!==revision || lungGuide!==guide)return;
    await frameLungGuide(guide);
  }
  function beginLungBreath(){
    if(phase!=='lung-prep' || !lungGuide || spirometerConnection()!==true)return;
    const token=hostWindow()?.sceneRecordStore?.begin('lung');
    if(!token){say('Open a measurement session to start this test.');returnSceneHome();return;}
    ++revision;sceneRun=token;lungGuide.hold();change('sport');
    const capture=window.LungResult.capture(shell,{
      onHome:returnSceneHome,onEnd:openSceneEnd,
      onReady:()=>{if(sceneRun===token)disposeLungGuide();},
      onRecord:receipt=>{
        if(phase!=='sport' || sceneRun!==token || lungCapture!==capture)return;
        if(spirometerConnection()!==true){openLungPreparation(!!sceneReview.recordFor('lung'));return;}
        const saved=hostWindow().sceneRecordStore.save('lung',receipt,{token});
        if(!saved){returnSceneHome();return;}
        sceneRun=null;
        return saved;
      },
      onConfirmed:saved=>window.MeasurementFinish.play('lung',saved),
      onResult:saved=>{
        if(phase==='sport' && lungCapture===capture)void showProjectResult('lung',saved,capture);
      }
    });
    lungCapture=capture;
  }
  function restoreLungPreparation(){
    if(!sceneModulesReady || !sceneReview?.has('lung') || !hostWindow()?.sceneRecordStore || lungGuide || lungCapture)return false;
    const page=route();
    if(!['prepare/lung','prerequisites','peripherals'].includes(page))return false;
    const s=state();
    if(s?.pendingTest!=='lung' || !s.user || !s.consent || s.acq || s.privacyLocked || s.assessmentClosing ||
      (page==='peripherals' && s.connectionTask?.device!=='spirometer'))return false;
    openingProjectLink=false;openLungGuideLink=false;pendingProject=null;
    openLungPreparation(!!sceneReview.recordFor('lung'));
    if(page==='peripherals'){
      lungGuide.hide();change('native');frame.focus({preventScroll:true});
    }
    return true;
  }
  function clearMeasureLayer(){
    const layer=measureLayer;measureLayer=null;layer?.exit();
  }
  function guideFor(id,side){
    if(id==='agility')return {title:'Reaction time',cue:'Stand within reach',instruction:'Rest the indicated index finger on its pad. Tap the lit tile, then return to the same pad.'};
    return window.SpecialtyContinuity.preparation(id,side) || window.EquipmentContinuity.preparation(id,side);
  }
  const gripInput=window.GripContinuity.defaultInput();
  async function openMeasurementGuide(id,retest,side){
    const turn=++revision,fromResult=phase==='result';
    sceneRun=null;clearMeasureLayer();closeCamera();current=projects.get(id);
    measureSide=side || null;measureRerun=retest;
    const spec=guideFor(id,measureSide);
    if(fromResult)sceneReview.retire();else sceneReview.hide();
    home.setPhase('leaving');change('measure-prep');
    const guide=window.MeasurementContinuity.preparation(shell,id,spec,{
      home:returnSceneHome,end:openSceneEnd,start:beginMeasurement,side:measureSide,
      previouslyMeasured:id==='grip' && sceneReview.recordFor(id)?.values?.some(v=>v.id===measureSide && !v.pending && Number.isFinite(v.value)),
      connected:()=>state()?.settings?.peripherals?.[spec.deviceKey] ?? null,
      connect:()=>hostWindow()?.sceneRecordStore?.connectPeripheral(id,spec.deviceKey)
    });
    measureLayer=guide;
    await ensureStage();
    if(turn!==revision||guide!==measureLayer)return;
    // A shoulder side retest holds its chosen result framing until the live camera takes over.
    if(!(id==='shoulder' && fromResult))await stage?.measurementPreparation(id);
    if(turn!==revision || guide!==measureLayer)return;
    home.setPhase('away');guide.settle();
  }
  function reactionReceipt(data){
    return window.ReactionTest.toRecord(data);
  }
  async function beginMeasurement(){
    if(phase!=='measure-prep'||!measureLayer||!current||sceneRun)return;
    const id=current.id,spec=guideFor(id,measureSide);
    if(spec.deviceKey && state()?.settings.peripherals?.[spec.deviceKey]!==true){measureLayer.sync();return;}
    sceneRun=hostWindow()?.sceneRecordStore?.begin(id);
    if(!sceneRun){say('Open a measurement session to start this test.');return;}
    const turn=++revision,token=sceneRun;
    if(id==='shoulder'){
      const guide=measureLayer;guide.panel.inert=true;
      loadCamera(current,measureRerun,measureSide);
      try{await window.ShoulderTransition.documentReady(camera,new AbortController().signal);}
      catch{if(turn===revision){sceneRun=null;closeCamera();guide.panel.inert=false;say('Camera unavailable. Tap Start to retry.');}return;}
      if(turn!==revision)return;
      change('camera');clearMeasureLayer();
      if(!reducedMotion.matches){
        shell.setAttribute('data-measure-camera','');
        const fade=camera.animate([{opacity:0},{opacity:1}],{duration:410,easing:'ease-in-out'});
        fade.finished.catch(()=>{}).finally(()=>shell.removeAttribute('data-measure-camera'));
      }
      camera.focus({preventScroll:true});return;
    }
    if(['pushups','jump'].includes(id)){
      change('sport');
      window.SceneSports.start(id,{device:shell,stage,record:sceneReview.recordFor(id),prepared:true,onHome:returnSceneHome,onExit:returnSceneHome,onEnd:openSceneEnd,
        onComplete:async record=>{
          if(turn!==revision || sceneRun!==token)return;
          const saved=hostWindow().sceneRecordStore.save(id,record,{token});
          if(!saved){returnSceneHome();return;}
          sceneRun=null;
          if(await window.MeasurementFinish.play(id,saved) && turn===revision && phase==='sport')void showProjectResult(id,saved);
        }});
      clearMeasureLayer();return;
    }
    const horizon=measureLayer.horizon;
    change('measure-active');clearMeasureLayer();
    const capture=window.MeasurementContinuity.capture(shell,id,spec,{
      home:returnSceneHome,end:openSceneEnd,side:measureSide,previous:sceneReview.recordFor(id),inputMode:gripInput,horizon,
      onHandRecord:data=>turn===revision && sceneRun===token && phase==='measure-active'
        ? hostWindow().sceneRecordStore.save(id,data,{token}) : null,
      isConnected:()=>!spec.deviceKey || state()?.settings.peripherals?.[spec.deviceKey]===true,
      onDisconnect:()=>{if(sceneRun===token && turn===revision)openMeasurementGuide(id,measureRerun,measureSide);},
      onVitalConfirmed:()=>{
        return turn===revision && phase==='measure-complete' && window.MeasurementFinish.play(id,sceneReview.recordFor(id));
      },
      onVitalHandoff:()=>{
        if(turn!==revision || phase!=='measure-complete')return;
        const saved=sceneReview.recordFor(id);
        if(!saved){returnSceneHome();return;}
        clearMeasureLayer();void showProjectResult(id,saved);
      },
      onComplete:data=>{
        if(turn!==revision || sceneRun!==token || phase!=='measure-active')return;
        const saved=id==='grip'?sceneReview.recordFor(id):hostWindow().sceneRecordStore.save(id,id==='agility'?reactionReceipt(data):data,{token});
        if(!saved){returnSceneHome();return;}
        if(id==='bp' || id==='oxygen'){sceneRun=null;change('measure-complete');return true;}
        sceneRun=null;
        window.MeasurementFinish.play(id,saved).then(finished=>{
          if(!finished || turn!==revision || phase!=='measure-active')return;
          clearMeasureLayer();void showProjectResult(id,saved);
        });
      }
    });measureLayer=capture;
  }
  async function startSceneCapture(id,retest,side){
    if(shoulderTransfer)return;
    if(id==='lung')return openLungPreparation(retest);
    if(unified && id!=='balance')return openMeasurementGuide(id,retest,side);
    const turn=++revision;
    current=projects.get(id);closeCamera();
    sceneRun=hostWindow()?.sceneRecordStore?.begin(id);
    if(!sceneRun){say('Open a measurement session to start this test.');returnSceneHome();return;}
    home.setPhase('away');
    if(id==='shoulder' && retest && phase==='result'){
      await crossShoulder('capture',side);return;
    }
    sceneReview.hide();
    if(id==='shoulder'){openCamera(current,retest,side);return;}
    change('sport');
    await ensureStage();
    if(turn!==revision||phase!=='sport')return;
    if(id==='pushups' && stage)await stage.preview(id,{immediate:true});
    if(turn!==revision||phase!=='sport')return;
    window.SceneSports.start(id,{device:shell,stage,record:sceneReview.recordFor(id),onHome:returnSceneHome,onExit:returnSceneHome,
      onComplete:async record=>{
        if(turn!==revision||!sceneRun)return;
        const saved=hostWindow().sceneRecordStore.save(id,record,{token:sceneRun});
        if(!saved){returnSceneHome();return;}
        sceneRun=null;
        if(await window.MeasurementFinish.play(id,saved) && turn===revision && phase==='sport')void showProjectResult(id,saved);
      }});
  }
  async function returnSceneHome(){
    if(!current || phase==='returning')return;
    const id=current.id, turn=++revision,fromResult=phase==='result',fromLung=!!(lungGuide||lungCapture);
    const fromMeasure=!!measureLayer;
    clearMeasureLayer();
    if(lungGuide && route()==='peripherals')action('back-to-connection-task')?.click();
    disposeLungGuide();
    lungCapture?.close();lungCapture=null;
    shoulderTransfer?.abort();shoulderTransfer=null;
    delete shell.dataset.shoulderHandoff;
    delete shell.dataset.shoulderSettled;
    closeCamera();window.SceneSports?.close();sceneRun=null;
    if(fromResult)sceneReview.retire();else sceneReview.hide();
    if(history.state?.scene)history.replaceState(null,'',location.href);
    shell.dataset.sceneReturn='true';
    change('returning');home.setPhase('returning');
    if(!binding())action('project-home')?.click();
    if(binding()?.model?.selected.id!==id)binding()?.onSelect(id);
    overview=id;home.setOverview(id);
    if(stage && (fromResult || fromLung || fromMeasure)){
      await stage.endResultView();
      if(turn!==revision)return;
      if((fromLung||fromMeasure) && (canvas.dataset.project!==id || canvas.dataset.mode!=='preview'))await showOverview(id,true);
    }
    else if(stage)await showOverview(id,true);
    if(turn!==revision)return;
    delete shell.dataset.sceneReturn;
    shownPose=id;shell.dataset.poseVisible='true';
    shell.toggleAttribute('data-static-pose',motionProjects.has(id));
    current=null;home.setPhase('home');change('home');reflect();home.focusProject?.(id);
  }
  async function continueScene(){
    if(phase!=='result')return;
    const next=hostWindow().sceneRecordStore?.next(current.id);
    await returnSceneHome();
    if(next && phase==='home')enter(next);
  }
  function openSceneEnd(){
    if(!hostWindow().sceneRecordStore?.end())return false;
    lungCapture?.pause();
    measureLayer?.pause?.();
    const source=phase;
    sceneEndDialog=true;shell.dataset.sceneEnd='';change('native');
    const doc=hostDoc();doc.documentElement.classList.add('static-body-exit');
    const dlg=doc.querySelector('.assessment-end-dialog[open]');
    dlg.addEventListener('close',()=>{
      sceneEndDialog=false;delete shell.dataset.sceneEnd;doc.documentElement.classList.remove('static-body-exit');
      if(dlg.returnValue==='end'){clearMeasureLayer();window.SceneSports?.close();disposeLungGuide();lungCapture?.close();lungCapture=null;sceneReview.hide();closeCamera();sceneRun=null;current=null;return;}
      change(source);
      if(source==='lung-prep')lungGuide?.show();
      lungCapture?.resume();
      measureLayer?.resume?.();
    },{once:true});
    return true;
  }
  function tryPending(){
    if(pendingCuff && hostLoaded && binding() && phase==='home'){
      browsePressure(pendingCuff.trigger,pendingCuff.fromHistory);return;
    }
    if(!pendingProject || !hostLoaded)return;
    const page=route();
    if(!page)return;
    if(pendingProject==='lung' && (phase==='home' || phase==='native') && restoreLungPreparation())return;
    if(unified && pendingProject==='posture' && (!sceneRecordsReady || (page==='home' && !binding())))return;
    if(pendingProject==='balance' && page==='home' && (!binding() || (sceneReview && !sceneRecordsReady)))return;
    if(sceneReview?.has(pendingProject) && (!sceneRecordsReady || (page==='home' && !binding())))return;
    const ready=stage || stageFailed || !needsStage(projects.get(pendingProject));
    const atPrepare=page==='prepare/'+pendingProject || (page==='prerequisites' && state()?.pendingTest===pendingProject);
    if(openingProjectLink){
      // A link may replace an idle preparation via the host's own Home action.
      // All other restored screens and locked sessions keep their native route.
      const atHome=!!binding();
      const goHome=action('project-home');
      const maySwitch=(page.startsWith('prepare/') || page==='prerequisites') && goHome && !goHome.disabled;
      if(state()?.acq || (!atHome && !atPrepare && !maySwitch)){
        openingProjectLink=false;pendingProject=null;return;
      }
      if(!ready)return;
      openingProjectLink=false;
      if(!atHome && !atPrepare)goHome.click();
    }
    if(ready && (binding() || atPrepare && !state()?.acq))enter(pendingProject,atPrepare);
  }
  frame.addEventListener('load',()=>{
    bindBodyRetest(hostDoc());
    composition.bind();
    hostWindow().addEventListener('continuity-home-model',reflect);
    hostLoaded=true;reflect();tryPending();
  });
  const hostUrl=new URL('/anovator-p-series-demo/8917/device/',location.href);
  hostUrl.search=new URLSearchParams({view:'360',navigation:'direct',scenario,variant:motionHome?'motion':variant});
  if(unified && scenario==='grid-review' && params.get('bodyCase')==='mixed')hostUrl.searchParams.set('bodyCase','mixed');
  if(unified && scenario==='grid-review' && params.get('vitalsInput')!=='device'){
    const selected=projectLink||params.get('overview');
    const example=selected==='bp'?params.get('bpReview'):params.get('oxygenReview');
    if(selected==='bp' && ['normal','high'].includes(example) || selected==='oxygen' && ['normal','low'].includes(example)){
      hostUrl.searchParams.set('vitalsCase',selected+'-'+example);
    }
  }
  if(resultScenes || lungOnly)hostUrl.searchParams.set('results','scene');
  if(motionHome && projectLink==='balance')hostUrl.searchParams.set('select','balance');
  frame.src=hostUrl.href;
  let stageLoading;
  function ensureStage(){
    if(!stageLoading){
      stageLoading=import('/anovator-p-series-demo/8917/stage/stage.js').then(()=>PrepStage.mount(canvas,{variant:motionHome?'motion':variant,resultScenes,balanceVersion:params.get('balance') || (motionHome?'refined':'baseline')})).then(async mounted=>{
        stage=mounted;
        if(motionHome)poster.hidden=true;
        if(phase==='home' || phase==='returning')await showOverview(overview,!motionProjects.has(overview));
        poster.hidden=true;tryPending();
      }).catch(e=>{
        stageFailed=true;console.error(e);
        if(phase==='home' && (pendingProject || overview)!=='lung')say('3D preview unavailable. Tests open in the measurement view.');
        tryPending();
      });
    }
    return stageLoading;
  }
  if(needsStage(projects.get(pendingProject)))ensureStage();
  setInterval(()=>{
    if(!hostLoaded)return;
    if(followLinkedOverview())return;
    if(sceneEndDialog)return;
    if(measureLayer){
      if(phase==='measure-prep')measureLayer.sync();
      return;
    }
    if(lungCapture && sceneRun && phase==='sport' && spirometerConnection()!==true){
      openLungPreparation(!!sceneReview.recordFor('lung'));return;
    }
    if(lungGuide){
      if(phase==='lung-prep')lungGuide.sync();
      else if(phase==='native'){
        const page=route();
        if(page==='prepare/lung' || page==='prerequisites' && state()?.pendingTest==='lung'){
          change('lung-prep');lungGuide.show();
        }else if(page==='home')returnSceneHome();
      }
      return;
    }
    if(openingProjectLink){tryPending();if(openingProjectLink)return;}
    if(!pendingProject && !binding() && (phase==='home' || phase==='native') && restoreLungPreparation())return;
    if(phase==='home' && !binding() && route() && !hostDoc()?.querySelector('atlas-device-home')) nativeView();
    if(syncBalanceRoute())return;
    if(phase==='ready' || phase==='entering') {refreshGate();return;}
    if(phase==='static'){
      if(route()!=='prepare/body' || state()?.acq){nativeView();return;}
      syncStatic();return;
    }
    if(phase!=='native')return;
    const page=route();
    if(current?.presentation==='sport-stage') syncSportArt();
    if(bodyExitDialog){
      if(hostDoc()?.querySelector('.assessment-end-dialog'))return;
      bodyExitDialog=false;
    }
    if(current?.id==='body' && page==='prepare/body' && hostDoc()?.querySelector('[data-body-stage="guide"]') && !hostDoc()?.querySelector('.assessment-end-dialog')){openStatic();return;}
    if(cameraDialog && page==='prepare/'+cameraProject && !hostDoc()?.querySelector('.assessment-end-dialog')){
      cameraDialog=false;openCamera(projects.get(cameraProject));return;
    }
    if(binding() && !nativeReturning){
      nativeReturning=true;
      if(history.state?.prep) history.replaceState(null,'',location.href);
      restore({nativeAtHome:true}).finally(()=>nativeReturning=false);
    } else if(page!==lastState && !state()?.acq && (page?.startsWith('prepare/') ||
        page==='prerequisites' && current?.device && state()?.pendingTest===current.id && action('check-connection'))) {
      const id=page==='prerequisites'?state().pendingTest:page.split('/')[1];
      if(cuffSession && id==='bp'){
        current=projects.get('bp');change('entering');showCuffPreparation(++revision);
      }else if(!stageFailed)enter(id,true);
    }
    lastState=page;
  },180);
})();
