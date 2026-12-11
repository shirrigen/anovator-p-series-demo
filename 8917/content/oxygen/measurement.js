(() => {
  'use strict';
  const validOxygen=v=>Number.isFinite(v) && v>0 && v<=100;
  const validPulse=v=>Number.isFinite(v) && v>0;
  const el=(tag,name,copy='')=>{const n=document.createElement(tag);n.className=name;n.textContent=copy;return n;};
  let session=0;
  function metric(label,unit){
    const box=el('div','ox-metric'),line=el('dd',''),value=el('strong','');
    box.append(el('dt','',label),line);line.append(value,el('small','',unit));box.setAttribute('aria-hidden','true');
    return {box,value};
  }
  function mount(container,actions){
    const root=el('section','eq-capture ox-instrument');root.dataset.kind='oxygen';
    root.setAttribute('aria-label','Oxygen and pulse measurement');
    const acquisitionId=crypto.randomUUID?.() ?? 'ox-'+Date.now()+'-'+(++session);
    root.dataset.acquisitionId=acquisitionId;
    const field=el('div','ox-field'),canvas=el('canvas','ox-grain');field.setAttribute('aria-hidden','true');field.append(canvas);
    const focus=el('div','ox-focus'),wait=el('h2','eq-cue ox-wait'),readings=el('div','eq-readings');
    const pair=el('dl','ox-pair'),sat=metric('Oxygen saturation','%'),pulse=metric('Pulse rate','bpm');
    pair.append(sat.box,pulse.box);readings.append(pair);
    const hint=el('p','ox-hint');hint.setAttribute('role','status');
    focus.append(wait,readings,hint);root.append(field,focus);container.append(root);
    const clock=window.VitalsProgress.mount(root,{kind:'oxygen',horizon:actions.horizon});
    const query=new URLSearchParams(location.search),external=query.get('vitalsInput')==='device';
    const reviewCase=external?null:window.VitalsReviewCases.oxygen(query);
    const trend=[];
    let paused=false,disposed=false,raf=0,last=performance.now(),elapsed=0;
    let spo2=null,bpm=null,recorded=false,contact=true;
    let queuedContact=null,contactLostWhilePaused=false,queuedResult=null;
    let sand=null,waitingForMaterial=[],sampleCount=0,lastOxygenAt=null,lastPulseAt=null;
    const receiptSource=external?'oximeter-receipt':'8916-equipment-review';
    function material(method,...args){
      if(sand)sand[method](...args);
      else if(waitingForMaterial)waitingForMaterial.push([method,args]);
    }
    import('./optics.js').then(({createSand})=>{
      if(disposed)return;
      sand=createSand(canvas);
      for(const [method,args] of waitingForMaterial)sand[method](...args);
      waitingForMaterial=null;
    }).catch(()=>{waitingForMaterial=null;canvas.dataset.renderer='unavailable';});
    function view(step,heading,copy){
      root.dataset.step=step;
      const hasValue=spo2!==null || bpm!==null;
      root.dataset.readout=hasValue?'pair':'wait';
      pair.setAttribute('aria-hidden',String(!hasValue));wait.setAttribute('aria-hidden',String(hasValue));
      if(wait.textContent!==heading)wait.textContent=heading;
      if(hint.textContent!==copy)hint.textContent=copy;
    }
    function setValue(metric,value){
      metric.box.setAttribute('aria-hidden',String(value===null));
      const copy=value===null?'':String(value);
      if(metric.value.textContent!==copy)metric.value.textContent=copy;
    }
    function signal(type,value,at){
      if(!contact||recorded)return;
      if(type==='sample' && validOxygen(value)){
        lastOxygenAt=at;sampleCount++;spo2=value;setValue(sat,value);material('sample',at);
      }else if(type==='beat' && validPulse(value)){
        lastPulseAt=at;bpm=value;setValue(pulse,value);trend.push({at,bpm});
        material('beat',at);
      }else return;
      view('measuring','Reading the signal',spo2===null?'Acquiring oxygen signal…':
        bpm===null?'Acquiring pulse…':'Keep the clip in place.');
    }
    function snapshotResult(p){
      const details=window.OxygenResultData.read({pulseTrend:p.pulseTrend,exerciseReference:p.exerciseReference,values:p.values});
      return {spo2:p.spo2,pulse:p.pulse,rating:p.rating,overviewFlag:p.overviewFlag,
        pulseTrend:details.trend,exerciseReference:{...details.reference,legacyZone:details.legacyZone}};
    }
    function acceptResult(packet){
      if(recorded || !validOxygen(packet.spo2) || !validPulse(packet.pulse) || !contact)return;
      const record={testId:'oxygen',source:receiptSource,values:[
        {id:'spo2',label:'Oxygen saturation',value:packet.spo2,unit:'%'},
        {id:'pulse',label:'Pulse rate',value:packet.pulse,unit:'bpm'}
      ],pulseTrend:packet.pulseTrend?.length ? packet.pulseTrend : trend.slice(),exerciseReference:packet.exerciseReference};
      if(typeof packet.rating==='string')record.rating=packet.rating;
      if(['high','normal','low'].includes(packet.overviewFlag))record.overviewFlag=packet.overviewFlag;
      if(!actions.onComplete(record))return;
      recorded=true;spo2=packet.spo2;bpm=packet.pulse;
      setValue(sat,spo2);setValue(pulse,bpm);
      material('finish',elapsed);clock.finish();
      view('finishing','','Readings captured.');
    }
    function updateContact(present){
      if(contact===present)return;
      contact=present;material('contact',contact);
      if(!contact){
        spo2=bpm=null;lastOxygenAt=lastPulseAt=null;trend.length=0;setValue(sat,null);setValue(pulse,null);
        view('interrupted','Check finger contact','Place your finger fully inside the clip.');
      }else view('contact','Acquiring signal','Keep your finger still.');
    }
    function flushPending(){
      if(contactLostWhilePaused){updateContact(false);contactLostWhilePaused=false;}
      if(queuedContact!==null){updateContact(queuedContact);queuedContact=null;}
      if(queuedResult){const p=queuedResult;queuedResult=null;acceptResult(p);}
    }
    function sourceEvent({detail:p}){
      if(disposed||recorded||p?.acquisitionId!==acquisitionId||!actions.isConnected())return;
      if(paused||document.hidden){
        // Only retain the latest contact and the first valid final receipt in this attempt.
        // An interruption must clear the stale live pair even if contact returned while paused.
        if(queuedResult)return;
        if(p.event==='contact' && typeof p.present==='boolean'){
          queuedContact=p.present;
          if(!p.present)contactLostWhilePaused=true;
        }
        if(p.event==='result' && (queuedContact??contact) && validOxygen(p.spo2) && validPulse(p.pulse)){
          queuedResult=snapshotResult(p);
        }
        return;
      }
      flushPending();if(recorded)return;
      switch(p.event){
        case 'contact':
          if(typeof p.present!=='boolean')return;
          updateContact(p.present);
          break;
        case 'sample':signal('sample',p.spo2,elapsed);break;
        case 'beat':signal('beat',p.bpm,elapsed);break;
        case 'result':acceptResult(snapshotResult(p));break;
      }
    }
    // The E02 review stream uses independent sample and beat arrivals. Completion is a separate receipt.
    const rates=window.OxygenResultData.rates;
    let nextOxygen=1450,nextBeat=1850,beatNumber=0;
    function review(){
      const until=Math.min(elapsed,clock.reviewReceiptMs);
      while(Math.min(nextOxygen,nextBeat)<=until){
        if(nextOxygen<=nextBeat){signal('sample',reviewCase.spo2,nextOxygen);nextOxygen+=1060;}
        else{
          const nextRate=rates[beatNumber++ % rates.length];
          const rate=nextBeat+60000/nextRate>clock.reviewReceiptMs ? reviewCase.pulse : nextRate;
          signal('beat',rate,nextBeat);nextBeat+=60000/rate;
        }
      }
      if(elapsed>=clock.reviewReceiptMs && sampleCount && bpm!==null){
        acceptResult({spo2,pulse:bpm,rating:reviewCase.rating,exerciseReference:window.OxygenResultData.reference});
      }
    }
    function sync(){last=performance.now();}
    function frame(now){
      if(disposed)return;
      if(!paused && !document.hidden){
        if(!recorded && !actions.isConnected()){actions.onDisconnect();return;}
        const dt=Math.max(0,now-last);elapsed+=dt;clock.tick(dt);
        flushPending();
        if(!recorded){
          if(!external)review();
          else if(contact && (lastOxygenAt!==null || lastPulseAt!==null) &&
              elapsed-Math.max(lastOxygenAt??0,lastPulseAt??0)>4500){
            view('measuring','','Waiting for a stable signal.');
          }
        }
        if(recorded && clock.finished){
          if(root.dataset.step!=='complete')view('complete','','Measurement complete');
          if(actions.holdResult(root,elapsed))return;
        }
        sand?.draw(elapsed);
      }
      last=now;if(!disposed)raf=requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange',sync);
    if(external)window.addEventListener('vitals-oxygen-observation',sourceEvent);
    view('contact','Acquiring signal','Keep your finger still.');
    raf=requestAnimationFrame(frame);
    return {
      pause(){paused=true;sync();},
      resume(){paused=false;sync();},
      destroy(){disposed=true;waitingForMaterial=null;queuedResult=null;cancelAnimationFrame(raf);
        document.removeEventListener('visibilitychange',sync);
        window.removeEventListener('vitals-oxygen-observation',sourceEvent);sand?.destroy();clock.destroy();root.remove();}
    };
  }
  window.OxygenMeasurement={mount};
})();
