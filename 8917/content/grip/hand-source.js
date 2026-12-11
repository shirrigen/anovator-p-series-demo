(() => {
  'use strict';
  const modes = ['review','device','camera'];
  const sides = ['left','right'];
  const base = '/anovator-p-series-demo/8917/content/grip/';
  const stableMs = 380;

  function create({onChange,mode='review'}={}) {
    if (!modes.includes(mode) || typeof onChange !== 'function') throw Error('Invalid grip hand source');
    let active=false, paused=false, disposed=false, run=0, preferred='left';
    let timer=0, quiet=0, stream=null, video=null, worker=null, model=null;
    let candidate='', since=0, count=0, last='', confirmed=null;
    function publish(status,side=null,confidence=null){
      if (!active || paused || disposed) return;
      const signature=status+'/'+side;
      if (signature===last) return;
      last=signature;
      confirmed=status==='recognized'?side:null;
      onChange({status,side,confidence,source:mode});
    }
    const live = ticket => active && !paused && !disposed && ticket===run;
    function resetEvidence(){
      candidate='';since=0;count=0;
    }
    function sample(observation) {
      const {status,side,confidence}=observation;
      const uncertain=status==='ambiguous';
      const key=status==='recognized'?side:status;
      const now=performance.now();
      if(key!==candidate){candidate=key;since=now;count=0;}
      count++;
      // Do not replace a stable side with an isolated frame, including a momentary occlusion.
      if(count<2 || now-since<stableMs)return;
      if(status==='recognized')publish(status,side,confidence);
      else if(uncertain)publish('ambiguous');
      else publish('lost');
    }
    function receive(receipt) {
      if(!active || paused || mode!=='device' || !receipt || typeof receipt!=='object')return false;
      const {status,side,confidence}=receipt;
      if(!['searching','recognized','ambiguous','lost','unavailable'].includes(status))return false;
      if(status==='recognized' && (!sides.includes(side) || (confidence!=null &&
        (!Number.isFinite(confidence)||confidence<0||confidence>1))))return false;
      clearTimeout(quiet);
      const ticket=run;
      if(status==='recognized' && confidence!=null && confidence<.76)publish('ambiguous');
      else publish(status,status==='recognized'?side:null,status==='recognized'?(confidence??null):null);
      // Device notifications represent resolved observations. Their ownership expires without a refresh.
      if(status==='recognized' && live(ticket))quiet=setTimeout(()=>publish('lost'),2400);
      return true;
    }
    function deviceEvent(e){receive(e.detail);}
    function message(e){
      if(e.origin!==location.origin || (e.source!==window && e.source!==window.parent))return;
      if(e.data?.type==='grip-hand-observation')receive(e.data.observation);
    }
    function cleanup(){
      ++run;clearTimeout(timer);clearTimeout(quiet);
      window.removeEventListener('grip-hand-observation',deviceEvent);
      window.removeEventListener('message',message);
      worker?.terminate();worker=null;
      model?.close();model=null;
      if(video){video.pause();video.srcObject=null;video=null;}
      if(stream){for(const track of stream.getTracks())track.stop();stream=null;}
      last='';confirmed=null;resetEvidence();
    }
    function failure(ticket,error){
      if(!live(ticket))return;
      const denied=['NotAllowedError','SecurityError'].includes(error?.name);
      cleanup();publish(denied?'denied':'unavailable');
    }
    async function camera(ticket){
      if(!navigator.mediaDevices?.getUserMedia){failure(ticket);return;}
      try{
        const incoming=await navigator.mediaDevices.getUserMedia({audio:false,video:{
          facingMode:{ideal:'user'},width:{ideal:640},height:{ideal:480},frameRate:{ideal:15,max:30}
        }});
        if(!live(ticket)){incoming.getTracks().forEach(t=>t.stop());return;}
        stream=incoming;
        for(const t of stream.getVideoTracks())t.addEventListener('ended',()=>failure(ticket),{once:true});
        video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=stream;
        await video.play();if(!live(ticket))return;
        let frameAt=-1;
        const schedule = (fn,delay=140) => {if(live(ticket))timer=setTimeout(fn,delay);};
        const nextFrame = fn => {
          if(!live(ticket))return false;
          if(document.hidden || video.readyState<2 || video.currentTime===frameAt){schedule(fn);return false;}
          frameAt=video.currentTime;return true;
        };
        async function fallback(){
          const engine=await import(base+'vision-engine.mjs');
          if(!live(ticket))return;
          const opened=await engine.openLandmarker(document.createElement('canvas'));
          if(!live(ticket)){opened.close();return;}
          model=opened;
          function tick(){
            if(!nextFrame(tick))return;
            try{sample(engine.observe(model,video,performance.now()));schedule(tick);}
            catch(error){failure(ticket,error);}
          }
          tick();
        }
        if(!window.Worker || !window.OffscreenCanvas || !window.createImageBitmap){await fallback();return;}
        worker=new Worker(base+'vision-worker.js');
        let hadFrames=false;
        async function workerFailed(){
          if(!live(ticket)||!worker)return;
          const current=worker;worker=null;current?.terminate();
          if(hadFrames){failure(ticket);return;}
          try{await fallback();}catch(error){failure(ticket,error);}
        }
        async function sendFrame(){
          if(!nextFrame(sendFrame))return;
          try{
            const pixels=await createImageBitmap(video);
            if(!live(ticket)||!worker){pixels.close();return;}
            worker.postMessage({type:'frame',frame:pixels,stamp:performance.now()},[pixels]);
          }catch(error){failure(ticket,error);}
        }
        worker.onerror=workerFailed;
        worker.onmessage=({data})=>{
          if(!live(ticket)||!worker)return;
          if(data.type==='ready'){sendFrame();return;}
          if(data.type==='error'){workerFailed();return;}
          if(data.type==='sample'){hadFrames=true;sample(data.sample);schedule(sendFrame);}
        };
        worker.postMessage({type:'open'});
      }catch(error){failure(ticket,error);}
    }
    function activate(){
      cleanup();
      if(!active || paused || disposed)return;
      const ticket=run;
      publish('searching');
      if(!live(ticket))return;
      if(mode==='review')timer=setTimeout(()=>publish('recognized',preferred),850);
      else if(mode==='camera'){if(!document.hidden)void camera(ticket);}
      else{
        window.addEventListener('grip-hand-observation',deviceEvent);
        window.addEventListener('message',message);
      }
    }
    function visibility(){
      if(!active || paused || mode!=='camera')return;
      if(document.hidden)cleanup();
      else activate();
    }
    document.addEventListener('visibilitychange',visibility);
    return {
      start(options={}){
        if(disposed)return;
        preferred=sides.includes(options.preferredSide)?options.preferredSide:'left';
        active=true;paused=false;activate();
      },
      setMode(next){if(!modes.includes(next)||disposed)return false;mode=next;activate();return true;},
      stop(){active=false;paused=false;cleanup();},
      pause(){if(active&&!paused){paused=true;cleanup();}},
      resume(){if(active&&paused){paused=false;activate();}},
      destroy(){disposed=true;active=false;cleanup();document.removeEventListener('visibilitychange',visibility);},
      receive,
      get mode(){return mode;},
      get side(){return confirmed;}
    };
  }
  window.GripHandSource={create};
})();
