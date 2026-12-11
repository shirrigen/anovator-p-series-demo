/* Keep one pressure field alive from the first monitor event through the saved acknowledgement. */
(() => {
  const text = (tag, cls, copy='') => {
    const el=document.createElement(tag);el.className=cls;el.textContent=copy;return el;
  };
  function metric(label) {
    const box=text('div','bp-metric'), name=text('dt','',label), line=text('dd','');
    const number=text('strong',''), unit=text('small','','mmHg');
    line.append(number,unit);box.append(name,line);
    return {box,number};
  }
  function mount(container,actions){
    const root=text('section','eq-capture bp-instrument');root.dataset.kind='bp';
    root.setAttribute('aria-label','Blood pressure measurement');
    const canvas=text('canvas','bp-membrane');canvas.setAttribute('aria-hidden','true');
    const focus=text('div','bp-focus'), waiting=text('h1','eq-cue bp-wait','Waiting for monitor'),
      readings=text('div','eq-readings bp-readings'), single=text('dl','bp-single'), pair=text('dl','bp-pair'),
      note=text('p','bp-status','Rest your arm. Keep still and quiet.');
    note.setAttribute('role','status');
    const press=metric('Cuff pressure'), sys=metric('Systolic'), dia=metric('Diastolic');
    single.append(press.box);pair.append(sys.box,dia.box);
    readings.append(single,pair);focus.append(waiting,readings,note);root.append(canvas,focus);container.append(root);
    const clock=window.VitalsProgress.mount(root,{kind:'bp',horizon:actions.horizon});
    const query=new URLSearchParams(location.search);
    const useDevice=query.get('vitalsInput')==='device';
    const reviewPair=useDevice?null:window.VitalsReviewCases.pressure(query);
    const acquisitionId=crypto.randomUUID();
    root.dataset.acquisitionId=acquisitionId;
    const engine=document.querySelector('#host')?.contentWindow?.ANOVATOR_ENGINE;
    const bp={phase:'connecting',pressure:null,pair:null,samples:0,
      telemetry:query.get('bpTelemetry')!=='off'};
    const run={acq:{bp}};
    let renderer=null,paused=false,closed=false,recorded=false,frame=0,last=performance.now(),remaining=0,next=null;
    let material={phase:'connecting',pressure:null}, assessment={};
    function paint(step,mode,message,standby='Waiting for monitor'){
      root.dataset.step=step;root.dataset.readout=mode;
      single.setAttribute('aria-hidden',String(mode!=='single'));
      pair.setAttribute('aria-hidden',String(mode!=='pair'));
      waiting.setAttribute('aria-hidden',String(mode!=='wait'));
      if(waiting.textContent!==standby)waiting.textContent=standby;
      if(note.textContent!==message)note.textContent=message;
      material={phase:step,pressure:step==='measuring'?bp.pressure:null};
      renderer?.update(material);
    }
    const deferred=[];
    const sync=()=>{
      last=performance.now();
      if(paused || document.hidden)renderer?.pause();else renderer?.resume();
      if(!closed && !paused && !document.hidden && actions.isConnected()){
        for(const packet of deferred.splice(0))receive(packet);
      }
    };
    import('./optics.js').then(({mountPressureOptics})=>{
      if(closed)return;
      renderer=mountPressureOptics(canvas);renderer.update(material);sync();
    }).catch(()=>{if(!closed)canvas.dataset.pressureRenderer='fallback-load';});
    function stopForDisconnect(){
      if(closed)return;
      next=null;renderer?.pause();actions.onDisconnect();
    }
    function schedule(ms,fn){remaining=ms;next=fn;}
    function readAssessment(packet){
      const text=packet.rating??packet.pair?.rating,flag=packet.overviewFlag??packet.pair?.overviewFlag;
      if(typeof text==='string' && text.trim())assessment.rating=text.trim().slice(0,60);
      if(['low','high','normal'].includes(flag))assessment.overviewFlag=flag;
    }
    function receive(packet){
      if(closed || recorded || !packet)return false;
      const collecting=bp.phase==='waiting' || bp.phase==='measuring';
      switch(packet.event){
        case 'connected':
          if(bp.phase!=='connecting')return false;
          bp.phase='waiting';paint('waiting','wait','Keep still. Do not talk.','Waiting for cuff pressure');
          break;
        case 'measuring':
          if(bp.phase!=='waiting')return false;
          bp.phase='measuring';paint('measuring','wait','Keep still. Do not talk.','Measuring blood pressure');
          break;
        case 'pressure':
          if(!collecting || !bp.telemetry || !Number.isFinite(packet.pressure) || packet.pressure<0)return false;
          bp.phase='measuring';bp.pressure=packet.pressure;bp.samples++;
          press.number.textContent=String(bp.pressure);
          paint('measuring','single','Keep still. Do not talk.');
          break;
        case 'pair':
          if(!collecting || ![packet.pair?.systolic,packet.pair?.diastolic].every(n=>Number.isFinite(n)&&n>0))return false;
          bp.phase='locked';bp.pair={systolic:packet.pair.systolic,diastolic:packet.pair.diastolic};
          readAssessment(packet);
          sys.number.textContent=String(bp.pair.systolic);dia.number.textContent=String(bp.pair.diastolic);
          clock.finish();
          paint('locked','pair','Reading captured. Wait for the cuff to release.');
          break;
        case 'released':
          if(bp.phase!=='locked')return false;
          bp.phase='saving';paint('released','pair','Cuff released. Saving reading…');
          break;
        case 'saved': {
          if(bp.phase!=='saving')return false;
          readAssessment(packet);
          const receipt={testId:'bp',source:useDevice?'bp-device':'8916-equipment-review',...assessment,values:[
            {id:'systolic',label:'Systolic',value:bp.pair.systolic,unit:'mmHg'},
            {id:'diastolic',label:'Diastolic',value:bp.pair.diastolic,unit:'mmHg'}
          ]};
          if(!actions.onComplete(receipt))return false;
          recorded=true;paint('complete','pair','Measurement complete');
          break;
        }
        default:return false;
      }
      return true;
    }
    // The fixture owns the four monitor samples and the paired result; the
    // independent duration estimate never creates a sample or writes a score.
    function advanceReview(){
      let packet=engine?.bpDemoEvent(run);
      if(!packet){paint('unavailable','wait','Return Home and reopen the test.','Monitor unavailable');return;}
      if(packet.event==='pair')packet={...packet,pair:reviewPair,rating:reviewPair.rating};
      let delay=packet.delay;
      if(packet.event==='pressure' && bp.samples>0){
        const at=[.28,.56,.84][bp.samples-1];
        if(at!==undefined)delay=Math.max(0,at*clock.reviewReceiptMs-clock.elapsedMs);
      }else if(packet.event==='pair')delay=Math.max(0,clock.reviewReceiptMs-clock.elapsedMs);
      schedule(delay,()=>{
        if(receive(packet) && !recorded)advanceReview();
      });
    }
    // A platform integration can dispatch observations on this capture root.
    // Detached capture nodes cannot feed a replacement run after Home or Retest.
    const externalPacket=e=>{
      if(closed || recorded || !root.isConnected || root.closest('[inert]') || !actions.isConnected())return;
      const packet=e.detail;
      if(!packet || (e.target!==root && e.target!==window))return;
      if((e.target===window || packet.acquisitionId!==undefined) && packet.acquisitionId!==acquisitionId)return;
      if(paused || document.hidden){
        // Preserve pairing, release and save order; replace unread telemetry with the latest sample.
        const copy={event:packet.event,pressure:packet.pressure,pair:packet.pair?{...packet.pair}:null,
          rating:packet.rating,overviewFlag:packet.overviewFlag};
        if(copy.event==='pressure' && deferred.at(-1)?.event==='pressure')deferred[deferred.length-1]=copy;
        else deferred.push(copy);
      }else receive(packet);
    };
    const windowPacket=e=>{if(e.target===window)externalPacket(e);};
    if(useDevice){
      root.addEventListener('vitals-bp-observation',externalPacket);
      window.addEventListener('vitals-bp-observation',windowPacket);
    }
    function tick(now){
      if(closed)return;
      if(!paused && !document.hidden){
        if(!recorded && !actions.isConnected()){stopForDisconnect();return;}
        const elapsed=Math.max(0,now-last);
        clock.tick(elapsed);renderer?.setProgress(clock.fraction);
        remaining-=elapsed;
        if(next && remaining<=0){const fn=next;next=null;fn();}
        if(recorded && clock.finished && actions.holdResult(root,clock.elapsedMs))return;
      }
      last=now;
      if(!closed)frame=requestAnimationFrame(tick);
    }
    document.addEventListener('visibilitychange',sync);
    paint('connecting','wait','Rest your arm. Keep still and quiet.');
    if(!useDevice)advanceReview();
    frame=requestAnimationFrame(tick);
    return {
      pause(){paused=true;sync();},
      resume(){paused=false;sync();},
      destroy(){
        closed=true;next=null;cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',sync);root.removeEventListener('vitals-bp-observation',externalPacket);
        window.removeEventListener('vitals-bp-observation',windowPacket);deferred.length=0;
        clock.destroy();renderer?.destroy();root.remove();
      }
    };
  }
  window.PressureMeasurement={mount};
})();
