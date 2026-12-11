/* Shoulder AR preview. The camera event stream and receipts are local to this review. */
import {shoulderReviewSample} from './review-sample.js';
(() => {
  'use strict';
  const $=sel=>document.querySelector(sel), el=(tag,copy)=>Object.assign(document.createElement(tag),{textContent:copy});
  const sides=['left','right'], directions=['Side','Forward'];
  const titleSide=s=>s==='left'?'Left':'Right';
  const opposite=s=>s==='left'?'right':'left';
  const permittedSide=s=>sides.includes(s);
  const validAngle=a=>Number.isFinite(a)&&a>=0&&a<=180;
  const url=new URL(location.href);
  const sceneResults=url.searchParams.get('results')==='scene';
  const retest=sceneResults&&url.searchParams.get('retest')==='1';
  const chosenSide=retest&&permittedSide(url.searchParams.get('side'))?url.searchParams.get('side'):null;
  const session=sceneResults && window.frameElement?.shoulderSession;
  const unified=session?.unified===true;
  const baseline=session?.baseline || {left:{},right:{}};
  const replacing=session?session.mode==='retest':retest;
  let choosingRetest=false, retestSide=null, lastSaved=null,ratings={},completing=false,completionTimer;
  let manual=url.searchParams.get('mode')==='manual';
  if(parent!==window && document.referrer && new URL(document.referrer).origin===location.origin)
    manual ||= new URL(parent.location.href).searchParams.get('shoulder')==='manual';
  let automatic=url.searchParams.get('source')!=='events',hostActive=!url.searchParams.has('handoff'),timer,phase,side,direction,angle,results,preferred,pausedReading;
  const count=s=>directions.filter(d=>results[s][d]!=null).length;
  const total=()=>count('left')+count('right');
  const previous=(s,d)=>baseline[s]?.[d.toLowerCase()];
  // Only receipts from this run are published. A complete-side retest starts
  // fresh; a partial side skips the movements already present in the session.
  const recorded=(s,d)=>results[s][d] ?? (replacing&&s===retestSide?null:previous(s,d));
  const nextDirection=s=>directions.find(d=>recorded(s,d)==null);
  const openSide=()=>sides.find(s=>nextDirection(s));
  const closed=()=>!hostActive||$('#panel').open||document.hidden;
  function change(p){phase=p;render();schedule();}
  function reset(){
    clearTimeout(timer);
    clearTimeout(completionTimer);completing=false;ratings={};
    delete $('main').dataset.completion;
    lastSaved=null;
    choosingRetest=retest&&!chosenSide;retestSide=chosenSide;
    results={left:{},right:{}};
    side=null;angle=null;preferred=chosenSide||(manual?openSide():null);pausedReading=null;
    direction=preferred?nextDirection(preferred)||'Side':'Side';
    change('position');
  }
  function publish(type){
    const observed={};
    for(const s of sides){
      if(!count(s))continue;
      observed[s]={};
      for(const d of directions)if(validAngle(results[s][d]))observed[s][d.toLowerCase()]=results[s][d];
    }
    parent.postMessage({type,sides:observed,ratings:{...ratings},lastReading:lastSaved,runId:session?.id},location.origin);
  }
  function showResults(){
    if(!total()||completing)return;
    if(sceneResults&&parent!==window){
      if(replacing&&(!retestSide||nextDirection(retestSide)))return;
      clearTimeout(timer);window.shoulderArt.active(false);
      window.shoulderArt.snapshot();
      if(!unified){hostActive=false;publish('shoulder-result');return;}
      completing=true;
      $('main').dataset.completion='holding';
      $('#tracking').textContent='Saved';
      $('#cue').textContent=!openSide() || retestSide&&!nextDirection(retestSide)
        ? 'Measurement complete' : 'Collected readings saved';
      $('#results-link').hidden=true;
      const deliver=()=>{
        if(!completing)return;
        if(closed()){completionTimer=setTimeout(deliver,150);return;}
        hostActive=false;
        publish('shoulder-result');
      };
      completionTimer=setTimeout(deliver,120);
    }else change('results');
  }
  function intent(type) {
    if(type==='camera-home'){clearTimeout(completionTimer);completing=false;}
    clearTimeout(timer);hostActive=false;
    window.shoulderArt.active(false);
    if(parent!==window)parent.postMessage({type,runId:session?.id},location.origin);
    else location.href='/?variant=arc';
  }
  function drawResult(){
    $('#count').textContent=total()+' of 4 recorded';
    $('#table').replaceChildren(...['Forward','Side'].map(d=>{
      const row=el('div',''), values=el('div','');row.className='result-row';values.className='degrees';
      for(const s of sides){
        const a=results[s][d],val=el('span',a==null?'Not measured':Math.round(a)+'°');
        if(a==null)val.className='missing';values.append(val);
      }
      row.append(el('h3',d+' raise'),values);return row;
    }));
    const missing=openSide();$('#complete-side').hidden=!missing;
    if(missing)$('#complete-side').textContent='Measure '+missing+' side';
  }
  function render() {
    const screen=$('main'), locked=['confirm','tracking','paused','saved'].includes(phase);
    const selected=side || retestSide || (sceneResults?preferred:(manual?preferred||'left':null)), artSide=selected || preferred;
    screen.dataset.phase=phase;screen.dataset.selection=manual?'manual':'auto';
    screen.dataset.side=selected||'';screen.dataset.direction=direction;
    $('#task').hidden=phase==='results';$('#result').hidden=phase!=='results';
    window.shoulderArt.update({phase,direction,side:artSide,angle});
    if(phase==='results'){drawResult();return;}
    if(choosingRetest){
      $('#movement').textContent='Choose a shoulder';
      $('#title').textContent='Retest';
      $('#cue').textContent='Select the shoulder to measure again.';
      $('#reading-label').textContent='';$('#angle').textContent='';$('#signal').hidden=true;
      $('#results-link').hidden=true;
      for(const s of sides){
        const b=$('#'+s+'-slot button');
        b.disabled=false;b.dataset.strong='false';b.querySelector('small').textContent='Select';
        b.querySelector('em').hidden=true;
        b.onclick=()=>{
          choosingRetest=false;retestSide=s;preferred=s;side=null;direction=nextDirection(s)||'Side';
          change('position');
        };
      }
      return;
    }
    const movement=direction==='Side'?'out to the side':'forward and up';
    const lift='Lift your arm '+movement+'.';
    const selectedName=selected?titleSide(selected)+' shoulder':'Shoulder recognition';
    $('#movement').textContent=direction+' raise';
    $('#title').textContent=phase==='confirm'?selectedName+' recognised':selectedName+' · Movement '+(direction==='Side'?'1':'2')+' of 2';
    const cues={
      position:'Step onto the floor marker and face the screen.',
      detect:manual?lift:preferred?'Lift your '+preferred+' arm '+movement+'.':'Lift one arm to recognise your shoulder.',
      confirm:'Keep lifting with the recognised arm. Lower both arms to retry.',
      tracking:lift,
      saved:nextDirection(side||'left')==='Forward'?'Lower your arm. Forward raise is next.':'Lower your arm before continuing.',
      switch:'Lower both arms. Then lift your '+preferred+' arm out to the side.',
      unclear:retestSide?'Lower both arms. Then lift your '+retestSide+' arm.':'Lower both arms and retry, or tap a shoulder below.',
      paused:'Bring your whole arm back into view.'
    };
    $('#cue').textContent=cues[phase];
    const draft=replacing && retestSide && !!nextDirection(retestSide);
    const status={position:'Positioning',detect:manual?'':'Waiting for lift',confirm:'Recognised',tracking:'Tracking',saved:draft?'Captured':'Recorded',paused:'Tracking paused',unclear:'Side unclear',switch:'Waiting for lift'}[phase];
    $('#tracking').textContent=status;$('#signal').hidden=!status;$('#signal').dataset.state=phase==='paused'?'pause':phase;
    $('#reading-label').textContent=phase==='paused'?'Last valid angle':phase==='saved'?(draft?'Captured angle':'Recorded angle'):'Live angle';
    $('#angle').textContent=angle!=null?Math.round(angle)+'°':manual&&phase==='detect'?'0°':'—';
    $('#results-link').hidden=!total()||replacing;
    for(const s of sides){
      const button=$('#'+s+'-slot button'), active=selected===s,n=count(s);
      const canSelect=(!retestSide||s===retestSide) && !!nextDirection(s) && (phase==='unclear'||manual&&!locked&&s!==selected);
      button.dataset.strong=String(active);button.disabled=!canSelect;
      const countLabel=button.querySelector('em');
      const small=button.querySelector('small');
      if(sceneResults){
        const motions=directions.filter(d=>recorded(s,d)!=null);
        const lines=motions.map(d=>d+' '+recorded(s,d)+'°');
        if(!active || motions.length===2){
          small.textContent=lines[0] || (canSelect?'Select':'Not measured');
          countLabel.textContent=lines[1] || (lines.length?'1/2 recorded':'');
        }else{
          const mode={retest:'Retesting',resume:'Resuming'}[session?.mode] || 'Ready';
          small.textContent=({tracking:'Measuring',paused:'Paused',confirm:'Recognised',saved:draft?'Retesting':'Recorded',
            unclear:'Retry lift',detect:'Ready',switch:'Ready'}[phase] || mode);
          countLabel.textContent=motions.length+'/2 '+(replacing?'captured':'recorded');
        }
        countLabel.hidden=!countLabel.textContent;
        button.setAttribute('aria-label',[titleSide(s)+' shoulder',small.textContent,countLabel.textContent,canSelect&&small.textContent!=='Select'?'Select':''].filter(Boolean).join(', '));
      }else{
        small.textContent=canSelect?'Select':active?({tracking:'Measuring',paused:'Paused',confirm:'Recognised',saved:'Recorded'}[phase]||'Selected'):n?n+'/2 recorded':selected?'Pending':'Waiting';
        countLabel.textContent=n+'/2 recorded';countLabel.hidden=!active||!locked;
      }
      button.onclick=()=>{if(phase==='unclear')send({type:'choose',side:s});else if(manual&&canSelect){preferred=s;direction=nextDirection(s);change(phase);}};
    }
  }
  // Events are accepted only in the phase they belong to. Side and direction remain
  // fixed after confirmation. Recorded results change only on a save receipt.
  function send(event){
    if(!event||typeof event!=='object'||choosingRetest||completing)return false;
    const {type}=event;
    if(type==='positioned'&&phase==='position'){change('detect');return true;}
    if(type==='unclear'&&['detect','confirm'].includes(phase)){side=null;change('unclear');return true;}
    if(type==='lowered'&&['confirm','unclear'].includes(phase)){
      if(!total()){preferred=retestSide || (manual?preferred:null);direction=preferred?nextDirection(preferred)||'Side':'Side';}
      side=null;angle=null;change('detect');return true;
    }
    if(type==='choose'&&phase==='unclear'&&permittedSide(event.side)&&(!retestSide||event.side===retestSide)&&nextDirection(event.side)){
      preferred=event.side;side=null;angle=null;direction=nextDirection(preferred);change('position');return true;
    }
    if(type==='raise'&&['detect','switch'].includes(phase)){
      const s=event.side;
      if(manual && s!==preferred)return false;
      if(!permittedSide(s)||!nextDirection(s)||(preferred && preferred!==s)||
          (event.direction && nextDirection(s)!==event.direction)){change('unclear');return true;}
      side=s;direction=nextDirection(s);angle=null;change(manual?'tracking':'confirm');return true;
    }
    if(type==='angle'&&['confirm','tracking'].includes(phase)&&event.side===side&&event.direction===direction&&validAngle(event.value)){
      angle=event.value;change('tracking');return true;
    }
    if(type==='lost'&&phase==='tracking'){pausedReading=angle;change('paused');return true;}
    if(type==='resumed'&&phase==='paused'&&event.side===side&&event.direction===direction){
      angle=pausedReading;change('tracking');return true;
    }
    if(type==='saved'&&phase==='tracking'&&event.side===side&&event.direction===direction&&validAngle(event.value)){
      results[side][direction]=event.value;angle=event.value;
      if(!nextDirection(side) && typeof event.rating==='string' && event.rating.trim()){
        ratings[side]=event.rating.trim().slice(0,60);
      }
      lastSaved={side,direction:direction.toLowerCase(),value:angle};
      if(sceneResults&&parent!==window){
        if(!openSide()||(retestSide&&!nextDirection(retestSide))){
          change('saved');
          // Freeze the received reading and notify the host before another navigation event.
          showResults();
          return true;
        }
        if(!replacing)publish('shoulder-progress');
      }
      change('saved');return true;
    }
    if(type==='lowered'&&phase==='saved'){
      if(!openSide() || retestSide&&!nextDirection(retestSide)){showResults();return true;}
      const next=nextDirection(side);preferred=next?side:opposite(side);side=null;angle=null;
      direction=next||'Side';change(next?'detect':'switch');return true;
    }
    return false;
  }
  function schedule(){
    if(completing)return;
    clearTimeout(timer);window.shoulderArt.active(!closed());
    if(!automatic||closed()||choosingRetest)return;
    let next,after;
    if(phase==='position'){next={type:'positioned'};after=3600;}
    if(phase==='detect'||phase==='switch'){const s=preferred||openSide();next={type:'raise',side:s,direction:nextDirection(s)};after=3100;}
    if(phase==='confirm'){next={type:'angle',side,direction,value:direction==='Forward'?45:90};after=2600;}
    if(phase==='tracking'){
      if(angle==null || direction==='Forward'&&angle===45){next={type:'angle',side,direction,value:angle==null&&direction==='Forward'?45:90};after=2200;}
      else{
        next={type:'saved',side,direction,value:shoulderReviewSample.sides[side][direction.toLowerCase()]};
        // The reviewed fixture supplies a per-side assessment with its second receipt.
        if(unified && direction==='Forward')next.rating=shoulderReviewSample.ratings[side];
        after=3100;
      }
    }
    if(phase==='saved'){next={type:'lowered'};after=2500;}
    if(phase==='paused'){next={type:'resumed',side,direction};after=4500;}
    if(phase==='unclear'){next={type:'lowered'};after=12000;}
    if(next)timer=setTimeout(()=>send(next),after);
  }
  $('#stop').onclick=()=>intent('camera-end');$('#home').onclick=()=>intent('camera-home');
  $('#next').onclick=()=>intent('camera-home');$('#results-link').onclick=showResults;
  $('#complete-side').onclick=()=>{preferred=openSide();if(!preferred)return;side=null;angle=null;direction=nextDirection(preferred);change('position');};
  $('#example').onclick=()=>{
    clearTimeout(timer);$('#play').textContent=automatic?'Pause example':'Play example';
    $('#mode').textContent=manual?'Use automatic shoulder recognition':'Use manual shoulder selection';
    $('#retry-event').disabled=manual || !['confirm','detect','unclear'].includes(phase);
    $('#lost-event').disabled=phase!=='tracking';$('#panel').showModal();
    window.shoulderArt.active(false);
  };
  $('#play').onclick=()=>{automatic=!automatic;$('#panel').close();};
  $('#mode').onclick=()=>{
    manual=!manual;
    preferred=retestSide||openSide()||'left';side=null;angle=null;direction=nextDirection(preferred)||'Side';
    if(!manual&&!total()&&!retestSide)preferred=null;
    if(total()<4)change('position');
    $('#panel').close();
  };
  $('#retry-event').onclick=()=>{send({type:'unclear'});$('#panel').close();};
  $('#lost-event').onclick=()=>{send({type:'lost'});$('#panel').close();};
  $('#restart').onclick=()=>{automatic=true;reset();$('#panel').close();};
  $('#panel').addEventListener('close',schedule);
  document.addEventListener('visibilitychange',schedule);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#panel').open){e.preventDefault();intent('camera-home');}});
  addEventListener('message',e=>{
    if(e.origin!==location.origin||e.source!==parent)return;
    if(e.data?.type==='camera-visibility'){
      hostActive=e.data.active===true;
      if(hostActive && sceneResults && phase==='saved' && (!openSide() || retestSide&&!nextDirection(retestSide)))showResults();
      else schedule();
      return;
    }
    if(e.data?.type!=='shoulder-preview-event'||!hostActive)return;
    automatic=false;clearTimeout(timer);send(e.data.event);
  });
  if(sceneResults){
    const oldHeader=$('.device-nav'),guide=$('.angle-row'),copy=document.createElement('div');
    $('main').dataset.sceneGuide='true';
    if(session?.id)$('main').dataset.shoulderRun=session.id;
    $('#example').remove();
    copy.className='shoulder-guide-copy';
    copy.append($('#signal'),$('#cue'),$('#results-link'));
    guide.prepend(copy);
    guide.querySelector('.angle-meta').parentElement.hidden=true;
    import('/anovator-p-series-demo/8917/content/results/project-header.js').then(()=>{
      const header=window.createProjectHeader({
        title:'Shoulder mobility',onHome:()=>intent('camera-home'),
        onNext:()=>intent('camera-end'),nextLabel:'End measurement session'
      });
      oldHeader.replaceWith(header);
    });
  }else $('#example').hidden=false;
  reset();
})();
