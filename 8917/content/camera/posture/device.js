// Run the project's own embedded AR positioning preview in the device viewport.
(() => {
  const view=window.standGuidePreview;
  if(!view) return;
  const params=new URLSearchParams(location.search);
  const runId=params.get('run');
  let running=!runId, raf=0, elapsed=0, last=0, walked=false, complete=false;
  const send=(type,body={})=>parent.postMessage({type,runId,...body},location.origin);
  function nav(id,type,label) {
    const button=document.getElementById(id);
    button.disabled=false;button.setAttribute('aria-label',label);
    button.addEventListener('click',event=>{event.stopImmediatePropagation();send(type);},true);
  }
  nav('home','camera-home','Back to overview');
  nav('end','camera-end','End session');
  // Review input follows the original inward walking path. No camera permission or measurement write.
  const recorded=params.get('feed')!=='manual';
  if(recorded)view.setPosition('left');
  function draw(now) {
    if(!running||complete)return;
    if(last)elapsed+=Math.min(now-last,100);
    last=now;
    if(recorded && !walked && elapsed>=1100){walked=true;view.walk();}
    const result=view.frame(elapsed,Math.random);
    complete=result.complete;
    if(!complete)raf=requestAnimationFrame(draw);
    else if(runId)send('posture-complete',{views:result.views});
  }
  window.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();send('camera-home');}});
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin || event.source!==parent || event.data?.type!=='camera-visibility')return;
    running=!!event.data.active;cancelAnimationFrame(raf);last=0;
    if(running&&!complete)raf=requestAnimationFrame(draw);
  });
  if(!recorded){
    const canvas=document.getElementById('stage');
    canvas.style.pointerEvents='auto';
    canvas.tabIndex=0;canvas.setAttribute('aria-label','Simulate stepping onto the marker');
    canvas.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();view.walk();}});
  }
  if(runId){
    if(params.get('retake'))document.querySelectorAll('#capture-strip > *').forEach((node,i)=>{
      node.hidden=i!==(params.get('retake')==='side'?1:0);
    });
    Promise.all(Array.from(document.images,img=>img.decode().catch(()=>{}))).then(()=>{
      view.frame(0,Math.random);
      send('posture-ready');
    });
  }else raf=requestAnimationFrame(draw);
})();
