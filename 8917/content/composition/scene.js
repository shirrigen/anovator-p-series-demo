// The iframe remains the authority for report data, focus gestures, and acquisition.
// Reveal its controls directly over the existing Three.js scene.
window.createCompositionScene=function({frame,shell,getStage,ensureStage,returnHome}){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let view='',ticket=0,returning=false,replayHome=false,returnMotion,capture=null;
  const moving=new Set();
  function animate(node,frames,duration,delay=0){
    if(!node || reduced.matches)return null;
    const animation=node.animate(frames,{duration,delay,easing:'cubic-bezier(.26,.05,.24,1)',fill:'both'});
    moving.add(animation);
    return animation;
  }
  function release(tracks){for(const track of tracks){track.cancel();moving.delete(track);}}
  reduced.addEventListener('change',()=>{if(reduced.matches)for(const track of moving)track.finish();});
  function clearCapture(){
    if(!capture)return;
    release(capture.tracks);capture=null;
    frame.contentDocument.documentElement.classList.remove('composition-capture-exit');
    if(shell.dataset.compositionTravel==='from-capture')delete shell.dataset.compositionTravel;
  }
  async function releaseCapture(record){
    const doc=frame.contentDocument,screen=doc.querySelector('.body-screen[data-body-stage=measure]');
    if(!screen)return;
    const stillCurrent=()=>{
      const state=frame.contentWindow.ANOVATOR_REVIEW.getState(),saved=state.results.body;
      return state.route==='result/body' && !!saved && saved.revision===record.revision && saved.acqId===record.acqId &&
        state.user?.id===record.participantId && !state.selectedHistory && !state.privacyLocked && screen.isConnected && shell.dataset.phase==='native';
    };
    if(!getStage())await ensureStage();
    if(!getStage() || !stillCurrent())return;
    if(reduced.matches){
      await getStage().bodyReportCamera('overview');
      if(stillCurrent())capture={tracks:[]};
      return;
    }
    await getStage().bodyReportCamera('capture-hold');
    if(!stillCurrent())return;
    clearCapture();
    const run=capture={tracks:[]};
    shell.dataset.compositionTravel='from-capture';
    doc.documentElement.classList.add('composition-capture-exit');
    // The existing actor starts reframing behind the original, still-playing acquisition film.
    void getStage().bodyReportCamera('overview');
    const fade=(node,frames,duration,delay)=>{const track=animate(node,frames,duration,delay);if(track)run.tracks.push(track);};
    for(const node of screen.querySelectorAll('.body-measure-copy,.review-capture-status,.review-capture-hint'))fade(node,[{opacity:1},{opacity:0}],145);
    for(const control of doc.querySelectorAll('.device .device-top :is(button,.gn-logo)'))fade(control,[{opacity:1},{opacity:0}],140);
    fade(screen.querySelector('.body-capture-cue'),[{opacity:1},{opacity:0,translate:'0 4px'}],185);
    fade(screen.querySelector('.body-measure-media'),[{filter:'brightness(1)'},{filter:'brightness(.52)'}],260);
    // Retire the centered filmed outline before exposing the standing actor on the right.
    // Each screen region belongs to a single figure outside the short feathered edge.
    fade(frame,[{maskPosition:'100% 0%'},{maskPosition:'100% 0%',offset:.12},{maskPosition:'0% 0%'}],375);
    await Promise.allSettled(run.tracks.map(a=>a.finished));
    if(capture===run&&!stillCurrent())clearCapture();
  }
  function decorate(doc){
    const device=doc.querySelector('.device'),logo=device?.querySelector('.gn-logo');
    if(logo && !logo.querySelector('.composition-project-title')){
      const title=doc.createElement('span');title.className='composition-project-title';
      title.textContent='Body composition';logo.replaceChildren(title);
      for(const [selector,src] of [['.gn-project-home','home'],['.gn-project-exit','next']]){
        const image=device.querySelector(selector+' img');
        if(image)image.src='/anovator-p-series-demo/8917/content/results/header-'+src+'.svg';
      }
    }
    const next=device?.querySelector('.task-arc-actions .gn-forward');
    if(next){
      const copy=next.querySelector('.gn-action-caption'), previous=next.getAttribute('aria-label');
      if(copy && copy.textContent!=='Continue'){
        copy.textContent='Continue';
        next.setAttribute('aria-label',previous?.replace(/^Next/,'Continue') || 'Continue');
      }
    }
  }
  async function sync(){
    const doc=frame.contentDocument,api=frame.contentWindow?.ANOVATOR_REVIEW;
    if(!doc||!api)return;
    const screen=doc.querySelector('.device .body-screen[data-body-stage]'),
      page=api.getPage(),stageName=screen?.dataset.bodyStage;
    const next=(page==='result/body'||page==='metric') && ['overview','focus'].includes(stageName) ? stageName : '';
    if(!next){
      if(stageName==='measure' && !getStage())void ensureStage();
      if(capture && stageName!=='measure')clearCapture();
      if(view){++ticket;view='';doc.documentElement.classList.remove('composition-studio');if(!returning)delete shell.dataset.compositionScene;}
      return;
    }
    decorate(doc);
    if(view===next)return;
    const first=!view;
    view=next;const stamp=++ticket;
    doc.documentElement.classList.add('composition-studio');
    shell.dataset.compositionScene=next;
    const fromCapture=Boolean(capture);
    if(first && !reduced.matches){
      const panel=screen.closest('.device');
      panel.dataset.compositionEntry=fromCapture?'capture':'overview';
      screen.querySelectorAll('.body-metric-list > li').forEach((row,i)=>row.style.setProperty('--body-row-delay',(36+i*14)+'ms'));
    }
    clearCapture();
    if(!getStage())await ensureStage();
    if(stamp!==ticket)return;
    if(!getStage()){
      doc.documentElement.classList.remove('composition-studio');delete shell.dataset.compositionScene;return;
    }
    if(!fromCapture)void getStage().bodyReportCamera(next);
  }
  function bind(){
    const doc=frame.contentDocument;
    frame.contentWindow.releaseBodyCaptureView=async record=>{
      try{await releaseCapture(record);}
      catch(error){clearCapture();console.warn('Body report scene could not be framed',error);}
    };
    doc.addEventListener('click',async event=>{
      if(!view || replayHome || doc.querySelector('dialog[open]'))return;
      const button=event.target.closest('button:not(:disabled)');
      if(returning){event.preventDefault();event.stopImmediatePropagation();return;}
      if(!['continue-natural','project-home'].includes(button?.dataset.action))return;
      const home=doc.querySelector('.device button[data-action="project-home"]');
      if(!home || home.disabled)return;
      event.preventDefault();event.stopImmediatePropagation();returning=true;
      shell.dataset.compositionTravel='home-lens';
      frame.inert=true;
      returnMotion=getStage()?.bodyReportCamera('home');
      const device=home.closest('.device'),screen=device.querySelector('.body-screen');
      // The native result screen is transparent: fading it removes *all* report graphics
      // including a focused metric’s chart and its index, while the Three.js actor stays lit.
      const tracks=[screen,device.querySelector('.device-bottom'),device.querySelector('.device-top')]
        .filter(Boolean).map(node=>animate(node,[{opacity:1},{opacity:0}],node===screen?195:145)).filter(Boolean);
      await Promise.allSettled(tracks.map(a=>a.finished));
      const liveHome=doc.querySelector('.device button[data-action="project-home"]');
      if(!liveHome || !view || !returning){release(tracks);returning=false;delete shell.dataset.compositionTravel;frame.inert=shell.dataset.phase!=='native';return;}
      shell.dataset.compositionTravel='home-ui';
      try{
        replayHome=true;liveHome.click();replayHome=false;
        await returnHome(button.dataset.action==='continue-natural');
      }finally{
        replayHome=false;release(tracks);returning=false;returnMotion=null;
        delete shell.dataset.compositionTravel;
        if(!view)delete shell.dataset.compositionScene;
      }
    },true);
    sync();
  }
  async function finishReturn(){
    if(!returning)return false;
    const nodes=shell.querySelectorAll('.ch-header,.ch-summary,.ch-field,.ch-tests,.ch-nav');
    const arriving=[...nodes].flatMap(node=>node.getAnimations()).filter(a=>a.animationName?.startsWith('composition-home'));
    await Promise.allSettled([returnMotion,...arriving.map(a=>a.finished)]);return true;
  }
  window.addEventListener('composition-view-change',()=>queueMicrotask(sync));
  return {bind,sync,finishReturn,isReturning:()=>returning};
};
