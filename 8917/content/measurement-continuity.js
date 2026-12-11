/* Same-space controls for the 8916 device. The host owns the live scene and receipts. */
(() => {
  const make=(tag,cls,copy)=>{
    const n=document.createElement(tag);n.className=cls;
    if(copy)n.textContent=copy;
    return n;
  };
  function shell(device,id,spec,actions){
    const panel=make('section','mc-panel');
    panel.dataset.project=id;
    const header=window.createProjectHeader({title:spec.title,onHome:actions.home,onNext:actions.end,nextLabel:'End session'});
    panel.append(header);device.append(panel);
    function exit(){
      if(!panel.isConnected)return;
      panel.inert=true;panel.classList.add('mc-leave');
      if(matchMedia('(prefers-reduced-motion: reduce)').matches)panel.remove();
      else setTimeout(()=>panel.remove(),245);
    }
    return {panel,exit};
  }
  function preparation(device,id,spec,actions){
    const {panel,exit}=shell(device,id,spec,actions);
    panel.classList.add('mc-prepare');
    if(spec.poseImage){
      const image=make('img','mc-pose-image');image.alt='';image.src=spec.poseImage;panel.prepend(image);
    }
    const focus=make('div','mc-focus'),label=make('p','mc-label','Preparation');
    const title=make('h1','mc-title',spec.cue),detail=make('p','mc-instruction',spec.instruction);
    focus.append(label,title,detail);
    if(id==='grip'){
      const setup=make('div','grip-fit-setup'),words=make('div','grip-fit-copy');
      const detailView=make('figure','grip-fit-guide');
      const gripPhoto=make('img','grip-fit-photo');
      gripPhoto.src='/anovator-p-series-demo/8917/content/grip/grip-fit-detail.png';
      gripPhoto.alt='Four fingers wrap around the handle above the silver adjustment wheel.';
      detailView.append(gripPhoto);
      words.append(label,title,make('p','grip-fit-instruction','Turn the silver wheel to fit your hand.'));
      setup.append(words,detailView);
      focus.replaceChildren(setup,detail);
      if(actions.side)label.textContent=(actions.previouslyMeasured?'Retest':'Measure')+' · '+actions.side+' hand';
    }
    if(spec.status && !['grip'].includes(id))focus.append(make('p','mc-note',spec.status));
    const footer=make('footer','mc-footer'),start=make('button','mc-start','Start');
    const horizon=id==='bp' || id==='oxygen' ? window.VitalsProgress.prepare(footer,id) : null;
    start.type='button';start.onclick=actions.start;
    if(id==='grip')start.setAttribute('aria-label','Start grip measurement and identify the hand');
    footer.append(start);panel.append(focus,footer);
    let ready=false;
    let connection;
    if(spec.deviceKey){
      const container=make('div','mc-connection');focus.append(container);
      connection=window.createDeviceConnectionStatus(container,{label:spec.deviceLabel,deferEntry:true,
        onConnect:()=>{const accepted=actions.connect();sync();return accepted;},
        onChange:connected=>{start.disabled=!ready||!connected;}});
    }
    function sync(){
      const ok=!spec.deviceKey || actions.connected();
      connection?.update(ok);
      start.disabled=!ready||ok!==true;
    }
    sync();return {panel,exit(){connection?.destroy();exit();},sync,horizon,settle(){ready=true;sync();connection?.reveal();}};
  }
  // The instruments supply their active clock only after the final reading is saved.
  // The last part of the existing reading hold returns the seam to the result controls.
  function vitalResultHold(onConfirmed,onHandoff){
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let confirmed=false,awaiting=false,started=null;
    return (root,now)=>{
      if(!awaiting){
        awaiting=true;
        Promise.resolve(onConfirmed?.()).then(ok=>{confirmed=ok!==false;});
      }
      if(!confirmed)return false;
      if(started===null)started=now;
      const held=now-started;
      if(!reduced.matches){
        const t=Math.min(1,held/360);
        const dock=t*t*(3-2*t);
        root.dataset.vitalsDocking='';
        root.style.setProperty('--vitals-dock-offset',(76*dock).toFixed(2)+'px');
        root.style.setProperty('--vitals-dock-ink',(1-dock).toFixed(3));
      }
      if(held<(reduced.matches?100:360))return false;
      onHandoff();
      return true;
    };
  }
  function capture(device,id,spec,actions){
    const {panel,exit}=shell(device,id,spec,actions);panel.classList.add('mc-capture');
    const body=make('div',id==='agility'?'mc-reaction-body':'mc-equipment-body');
    panel.append(body);
    const view=id==='grip'?window.GripContinuity.mount(body,actions):
      id==='agility'?window.ReactionTest.mount(body,actions):window.EquipmentContinuity.mount(id,body,{
        ...actions,holdResult:vitalResultHold(actions.onVitalConfirmed,actions.onVitalHandoff)
      });
    return {panel,pause:()=>view.pause?.(),resume:()=>view.resume?.(),exit(){
      view.pause?.();exit();
      if(panel.isConnected)setTimeout(()=>view.destroy(),245);else view.destroy();
    }};
  }
  window.MeasurementContinuity={preparation,capture};
})();
