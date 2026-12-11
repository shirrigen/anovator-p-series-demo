(() => {
  'use strict';
  const screen = document.querySelector('#screen');
  const cue = document.querySelector('#cue');
  const counter = document.querySelector('#count');
  const image = document.querySelector('#art');
  const track = document.querySelector('.track i');
  const buttons = [...document.querySelectorAll('.steps button')];
  const skip = document.querySelector('#skip');
  const start = document.querySelector('#start');
  const slides = [
    {text:'Thumbs on\nround pads.',art:'thumb',duration:6000},
    {text:'4 fingers on\nlong pads.',art:'fingers',duration:6000},
    {text:'Arms off\nyour body.',art:'arms',duration:8000},
    {text:'Feet flat.',art:'feet',duration:8000}
  ];
  const standingImage = document.querySelector('.overall').src;
  const src = name => name==='arms'||name==='feet' ? standingImage : '/anovator-p-series-demo/8917/device/assets/body-ui/guide-'+name+'.png';
  const hosted = parent !== window && new URLSearchParams(location.search).get('hosted') === '1';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0, manual = false, active = true, timer, progress;
  let receivedState = false;
  const post = (type, data={}) => parent.postMessage({type,...data},location.origin);

  function paint() {
    screen.dataset.index = index;
    counter.textContent = 'Guide '+(index+1)+' / '+slides.length;
    cue.textContent = slides[index].text;
    const art=src(slides[index].art);
    if(image.getAttribute('src')!==art)image.src=art;
    buttons.forEach((button,i) => {
      if (i === index) button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    });
  }
  function syncPlayback() {
    clearTimeout(timer);
    progress?.cancel();
    if (manual || reduced.matches || !active || document.hidden) return;
    progress = track.animate(
      [{ transform:'scaleX(0)' },{ transform:'scaleX(1)' }],
      { duration:slides[index].duration,easing:'linear',fill:'forwards' }
    );
    if (!hosted) timer = setTimeout(() => select((index+1)%slides.length,false),slides[index].duration);
  }
  function select(next, byHand) {
    if (!Number.isInteger(next) || !slides[next]) return;
    if (hosted && byHand) {post('body-guide-step',{index:next});return;}
    manual = byHand;
    index = next;
    paint();
    syncPlayback();
  }
  if(hosted)window.prepareBodyGuidePreview=async next=>{
    active=false;
    select(slides[next]?next:0,false);
    await Promise.all([document.fonts.ready,...[document.querySelector('.overall'),image].map(img=>img.decode())]);
  };
  buttons.forEach((button,i) => button.addEventListener('click',()=>select(i,true)));
  const guide = document.querySelector('.guide');
  let origin;
  guide.addEventListener('pointerdown',event=>{origin={x:event.clientX,y:event.clientY};});
  guide.addEventListener('pointercancel',()=>{origin=null;});
  guide.addEventListener('pointerup',event=>{
    if (!origin) return;
    const dx=event.clientX-origin.x,dy=event.clientY-origin.y;
    origin=null;
    if (Math.abs(dx)>34 && Math.abs(dx)>Math.abs(dy)*1.5 && !event.target.closest('.steps')) {
      select((index+(dx<0?1:-1)+slides.length)%slides.length,true);
    }
  });
  document.addEventListener('keydown',e=>{
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();select((index+(e.key==='ArrowRight'?1:-1)+slides.length)%slides.length,true);
    }
  });
  function runStandalone(actionName) {
    if(start.disabled || skip.disabled)return;
    const host=document.createElement('iframe');
    host.title='Measurement session';
    host.hidden=true;
    start.disabled=skip.disabled=true;
    host.addEventListener('load',()=>{
      const session=host.contentWindow;
      const action=name=>host.contentDocument.querySelector('.device button[data-action="'+name+'"]:not(:disabled)');
      if(actionName==='start-measure'){
        if(session.ANOVATOR_REVIEW?.getPage()==='result/body')action('retest')?.click();
        session.startStaticBodyMeasurement();
      }else if(session.ANOVATOR_REVIEW?.getPage()==='prepare/body')action(actionName)?.click();
      if(session.continuityHomeBinding){location.assign('/');return;}
      active=false;syncPlayback();
      screen.hidden=true;host.hidden=false;host.focus();
    },{once:true});
    host.src='/anovator-p-series-demo/8917/device/?view=360&navigation=direct&scenario=grid-review&open=body';
    document.body.append(host);
  }
  function intent(type) {
    if (parent !== window) {post(type);return;}
    if (type==='body-guide-skip') runStandalone('skip');
    else if (type==='body-guide-start') runStandalone('start-measure');
    else location.assign('/');
  }
  document.querySelector('#home').onclick=()=>intent('body-guide-home');
  skip.onclick=()=>intent('body-guide-skip');
  start.onclick=()=>intent('body-guide-start');
  document.querySelector('#exit').onclick=()=>intent('body-guide-exit');
  addEventListener('message',event=>{
    if (!hosted || event.source!==parent || event.origin!==location.origin) return;
    const data=event.data;
    if (data?.type==='body-guide-visibility') {
      if (active!==Boolean(data.active)) {active=Boolean(data.active);syncPlayback();}
      return;
    }
    if (data?.type!=='body-guide-state' || !Number.isInteger(data.index) || !slides[data.index]) return;
    skip.disabled = !data.canSkip;
    start.disabled = !data.canStart;
    const stopped = Boolean(data.manual);
    if (!receivedState || data.index!==index || manual!==stopped) {
      receivedState=true;index=data.index;manual=stopped;paint();syncPlayback();
    }
  });
  for (const slide of slides.slice(1)) {const preload=new Image();preload.src=src(slide.art);}
  reduced.addEventListener('change',syncPlayback);
  document.addEventListener('visibilitychange',syncPlayback);
  paint();
  if (hosted) {start.disabled=skip.disabled=true;post('body-guide-ready');}
  else syncPlayback();
})();
