// Bind the original G01 controls to the local review surfaces.
(() => {
  function loadStyles(root, href) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    root.append(link);
  }

  if (window.top === window) {
    document.documentElement.classList.add('web-preview');
    loadStyles(document.head, '/anovator-p-series-demo/8917/content/preview-background.css');
  }

  if (new URLSearchParams(location.search).get('navigation') !== 'direct') return;
  loadStyles(document.head,'/anovator-p-series-demo/8917/content/composition/report.css');
  if(location.pathname.startsWith('/anovator-p-series-demo/8917/'))loadStyles(document.head,'/anovator-p-series-demo/8917/content/results/scene-depth.css');
  let nativeResultLayout;
  if(location.pathname.startsWith('/anovator-p-series-demo/8917/') && new URLSearchParams(location.search).get('results')==='scene'){
    loadStyles(document.head,'/anovator-p-series-demo/8917/content/results/native-result-type.css');
    nativeResultLayout=import('/anovator-p-series-demo/8917/content/results/result-layout.js');
  }
  const taskArcStyles = '/anovator-p-series-demo/8917/content/task-arc.css';
  loadStyles(document.head, taskArcStyles);
  const requestedVariant=new URLSearchParams(location.search).get('variant');
  const variant=requestedVariant==='plane'?'plane':'arc';
  // The static preparation lives in another frame. Dispatch its Start through
  // the session instead of animating a snapshot of the host's hidden guide.
  const bodyUI=window.ANOVATOR_BODY_UI;
  const bodyFilmStill='/anovator-p-series-demo/8917/content/composition/measure-first-frame.webp';
  const bodyReducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  document.addEventListener('error',event=>{
    const img=event.target;
    if(img.matches?.('.body-measure-media img') && img.getAttribute('src')===bodyFilmStill)
      img.src='/anovator-p-series-demo/8917/device/assets/body-ui/mo-measuring-poster.png';
  },true);
  // Keep the matching first-frame still under the video until the media
  // compositor actually has a frame. Waiting for metadata is too early.
  document.addEventListener('playing',event=>{
    const film=event.target;
    if(!film.matches?.('.body-measure-media video') || film.hasAttribute('data-presented'))return;
    const show=()=>film.setAttribute('data-presented','');
    if(film.requestVideoFrameCallback)film.requestVideoFrameCallback(show);
    else if(film.readyState>=2)requestAnimationFrame(show);
  },true);
  let dispatchBodyAction,currentSceneState;
  const gateBodyReceipt=location.pathname.startsWith('/anovator-p-series-demo/8917/') && parent!==window && new URLSearchParams(location.search).get('results')==='scene';
  let bodyAttempt=null,bodyReceipt=null;
  function keepBodyCapture(s,kind,record){
    if(!gateBodyReceipt)return null;
    if(kind==='measure' && s.acq?.testId==='body' && bodyAttempt?.id!==s.acq.id){
      bodyAttempt={id:s.acq.id,owner:s.user?.id,previous:s.results.body?.revision||0,attempt:s.results.body?.attempt||0};
    }
    if(kind!=='result'||s.selectedHistory||!record||s.privacyLocked||s.assessmentClosing)return null;
    if(bodyReceipt?.record===record)return bodyReceipt.html;
    const run=bodyAttempt;
    if(!run || record.partial || record.participantId!==run.owner || s.user?.id!==run.owner ||
       (record.acqId!=null?record.acqId!==run.id:(record.revision<=run.previous||record.attempt<=run.attempt)))return null;
    const previous=document.querySelector('.device [data-body-stage="measure"]')?.closest('.body-wrap');
    if(!previous)return null;
    // Preserve the actual last measuring film and frame. The session's saved
    // receipt can already be read, while its result DOM is still withheld.
    bodyReceipt={record,html:previous.outerHTML,film:previous.querySelector('video'),started:false};
    bodyAttempt=null;
    return bodyReceipt.html;
  }
  if(location.pathname.startsWith('/anovator-p-series-demo/8917/') && new URLSearchParams(location.search).get('results')==='scene'){
    loadStyles(document.head,'/anovator-p-series-demo/8917/content/camera/posture/report.css');
    window.postureReady=import('/anovator-p-series-demo/8917/content/camera/posture/report.js').then(({installPosture})=>{
      window.PostureReport=installPosture({state:()=>currentSceneState,engine:window.ANOVATOR_ENGINE,
        redraw:()=>dispatchBodyAction?.('tab',{id:'experience'})});
      if(['result/posture','posture-summary'].includes(currentSceneState?.route))dispatchBodyAction?.('tab',{id:'experience'});
      window.dispatchEvent(new Event('continuity-home-model'));
      return window.PostureReport;
    });
  }
  if(new URLSearchParams(location.search).get('results')==='scene'){
    import('/anovator-p-series-demo/8917/content/results/host-store.js').then(({makeSceneRecordStore})=>{
      window.sceneRecordStore=makeSceneRecordStore({
        state:()=>currentSceneState,act:(...args)=>dispatchBodyAction(...args),engine:window.ANOVATOR_ENGINE,
        scenario:new URLSearchParams(location.search).get('scenario'),
      });
      window.dispatchEvent(new Event('continuity-home-model'));
    });
  }
  window.ANOVATOR_BODY_UI={
    ...bodyUI,
    render(state,kind,context){
      const held=keepBodyCapture(state,kind,context.record);
      if(held)return held;
      // Fresh sessions use the same positioning guide as a retest.
      const html=bodyUI.render(state,kind==='intro'?'prepare':kind,context);
      return kind==='measure' && !bodyReducedMotion.matches
        ? html.replace('src="assets/body-ui/mo-measuring-poster.png"','src="'+bodyFilmStill+'"')
        : html;
    },
    sync(state,act,previousVideo){
      dispatchBodyAction=act;
      currentSceneState=state;
      if(bodyReceipt){
        const held=bodyReceipt;
        if(state.route==='result/body' && !state.selectedHistory && !state.privacyLocked && !state.assessmentClosing && state.user?.id===held.record.participantId && state.results.body===held.record){
          const video=document.querySelector('.device [data-body-stage="measure"] video');
          if(video && held.film && video!==held.film)video.replaceWith(held.film);
          held.film?.play().catch(()=>{});
          if(!held.started){
            held.started=true;
            parent.MeasurementFinish.play('body',held.record).then(async finished=>{
              if(finished && bodyReceipt===held)await window.releaseBodyCaptureView?.(held.record);
              if(bodyReceipt!==held)return;
              bodyReceipt=null;
              if(finished && currentSceneState.route==='result/body' && currentSceneState.results.body===held.record)act('tab',{id:'experience'});
            });
          }
          return;
        }
        bodyReceipt=null;parent.MeasurementFinish.cancel();
      }
      if(state.route!=='measure/body')bodyAttempt=null;
      bodyUI.sync(state,act,previousVideo);
      if(parent!==window)parent.dispatchEvent(new CustomEvent('composition-view-change'));
    }
  };
  window.startStaticBodyMeasurement=()=>{
    const session=window.ANOVATOR_REVIEW;
    const button=document.querySelector('.device [data-action="start-measure"]');
    if(!dispatchBodyAction || session?.getPage()!=='prepare/body' || session.getState().acq ||
       !button || button.disabled || document.querySelector('.assessment-end-dialog[open]'))return false;
    dispatchBodyAction('start-measure',{id:'body'},button);
    return session.getPage()==='measure/body';
  };
  window.openPreparationDeviceSettings=id=>{
    const session=window.ANOVATOR_REVIEW,s=session?.getState();
    if(!dispatchBodyAction || !s || s.acq || s.pendingTest!==id ||
       !['prerequisites','prepare/'+id].includes(session.getPage()))return false;
    dispatchBodyAction('check-connection');
    return session.getPage()==='peripherals';
  };
  window.openLinkedSessionOverview=()=>{
    const s=currentSceneState;
    if(!s || !dispatchBodyAction)return 'loading';
    if(!s.user || !s.consent || s.acq || s.stop || s.privacyLocked || s.assessmentClosing)return 'protected';
    if(s.route==='home')return 'home';
    // Only leave a settled session screen. The report generation, claim and
    // exit workflows own their progress until they finish.
    const canLeave=route=>/^(prepare\/|result\/)/.test(route) || ['home','prerequisites','posture-summary','settings','peripherals','history','history-record','results'].includes(route);
    if(!canLeave(s.route) || s.selectedHistory && !canLeave(s.historyReturn?.route||'home'))return 'protected';
    if(s.selectedHistory)dispatchBodyAction('return-history');
    if(s.route!=='home')dispatchBodyAction('home',{direct:true});
    return s.route==='home'?'home':'protected';
  };
  const sportModules=new Map();
  function loadSport(id) {
    if(sportModules.has(id))return;
    const base='/anovator-p-series-demo/8917/content/sports-r5/'+(id==='pushups'?'push':'jump');
    if(id==='jump')loadStyles(document.head,base+'.css');
    const loaded=import(base+'.js').then(module=>{
      if(id==='pushups')module.mountPush(document,variant);
    }).catch(error=>{
      sportModules.delete(id);
      console.error('Could not load the sports demonstration',id,error);
    });
    sportModules.set(id,loaded);
  }
  const chrome = window.ANOVATOR_GLOBAL_CHROME;
  function usesArcFooter(state) {
    if(location.pathname.startsWith('/anovator-p-series-demo/8917/') && state.route==='result/posture' && requestedVariant==='motion')return true;
    const ids = chrome.currentIds(state).filter(Boolean);
    if (state.route === 'stop' && state.acq?.testId) ids.push(state.acq.testId);
    return ids.length > 0 && !ids.includes('posture');
  }
  window.ANOVATOR_GLOBAL_CHROME = {
    ...chrome,
    navigation(state, rules, button, overview, direct) {
      // The project header already leads back to the complete home grid.
      if (direct && usesArcFooter(state)) return '';
      return chrome.navigation(state, rules, button, overview, direct);
    },
    mount(state, rules) {
      chrome.mount(state, rules);
      if(nativeResultLayout){
        // A running native host may still serve the previous result template.
        document.querySelector('[data-motion-test=balance][data-motion-phase=result] .br-ruler')?.remove();
        const screen=document.querySelector('.body-screen:is([data-body-stage="overview"],[data-body-stage="focus"],[data-pose-stage="result"],[data-pose-stage="detail"])');
        screen?.querySelector('.pose-demo-caption')?.remove();
        const device=screen?.closest('.device');
        if(device)nativeResultLayout.then(({alignResult})=>{
          if(!screen.isConnected)return;
          // A long destination wraps onto two centered lines with distinct ink origins.
          const name=device.querySelector('.gn-forward-copy strong');
          if(name?.childNodes.length===1 && name.firstChild.nodeType===Node.TEXT_NODE){
            const words=name.textContent.match(/\S+\s*/g);
            if(words?.length>1)name.replaceChildren(...words.map(word=>{
              const run=document.createElement('span');run.className='result-run';run.textContent=word;return run;
            }));
          }
          alignResult(device);
        });
      }
      const sport=chrome.currentIds(state).find(id=>id==='pushups'||id==='jump');
      if(sport)loadSport(sport);
      const device = document.querySelector('#app .device');
      if((state.route==='result/posture'||state.route==='posture-summary') && device && window.PostureReport?.mountReport(device,state))return;
      if (!usesArcFooter(state)) return;
      const row = device?.querySelector('.device-bottom .gn-task-native > .task-actions');
      if (!row) return;
      row.classList.add('task-arc-actions');
      for (const next of row.querySelectorAll('button[aria-label^="Next · "]')) {
        next.title = next.getAttribute('aria-label');
      }
    },
  };

  const oxygenFooter = window.ANOVATOR_FOOTER_H10;
  const styledInstruments = new WeakSet();
  window.ANOVATOR_FOOTER_H10 = {
    ...oxygenFooter,
    oxygen(screen, options) {
      oxygenFooter.oxygen(screen, options);
      if(requestedVariant==='motion')screen.dataset.motionHome='true';
      const next = screen.querySelector('#actions-result .action-next');
      const destination = next.getAttribute('aria-label');
      if (destination && next.title !== destination) next.title = destination;
      if (styledInstruments.has(screen)) return;
      for (const row of screen.querySelectorAll('.actions, #branch-actions')) {
        row.classList.add('task-arc-actions');
      }
      loadStyles(screen.getRootNode(), taskArcStyles);
      styledInstruments.add(screen);
    },
  };
})();

window.AtlasHome = {
  mount(region, options) {
    const binding = {...options};
    window.continuityHomeBinding = binding;
    const notice = () => window.dispatchEvent(new Event('continuity-home-model'));
    queueMicrotask(notice);
    return {
      update(model) { binding.model = model; notice(); },
      destroy() { if (window.continuityHomeBinding === binding) window.continuityHomeBinding = null; }
    };
  }
};
