/* Keep the shared header, left/right cards and the last recorded angle in device coordinates. */
(() => {
  'use strict';
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  function documentReady(frame,signal){
    return new Promise((resolve,reject)=>{
      let timer;
      const end=performance.now()+15000;
      function stop(){clearTimeout(timer);signal.removeEventListener('abort',abort);}
      function abort(){stop();reject(new DOMException('Cancelled','AbortError'));}
      function check(){
        if(signal.aborted){abort();return;}
        const doc=frame.contentDocument;
        const screen=doc?.querySelector('main[data-art="ready"]');
        if(screen && screen.dataset.shoulderRun===frame.shoulderSession?.id && doc.querySelector('.project-status-bar')){
          stop();resolve(doc);return;
        }
        if(performance.now()>end){stop();reject(new Error('Camera image did not become ready'));return;}
        timer=setTimeout(check,32);
      }
      signal.addEventListener('abort',abort,{once:true});
      check();
    });
  }

  async function play({shell,camera,doc,panel,side,reading,capture,signal,move,finish,home}){
    if(signal.aborted)return;
    if(motion.matches){await move?.();if(!signal.aborted)finish();return;}
    const layer=document.createElement('div');
    layer.className='shoulder-transit';
    const header=panel.querySelector('header').cloneNode(true);
    for(const item of header.querySelectorAll('[id]'))item.removeAttribute('id');
    header.querySelector('[data-service=home]').onclick=home;
    header.querySelector('[data-service=next]').disabled=true;
    layer.append(header);
    shell.append(layer);
    const animations=[], hidden=new Map();
    const bounds=shell.getBoundingClientRect(), scale=bounds.width/shell.offsetWidth;
    const local=(el,inCamera=false)=>{
      const r=el.getBoundingClientRect();
      return inCamera?{x:r.left,y:r.top,w:r.width,h:r.height}:
        {x:(r.left-bounds.left)/scale,y:(r.top-bounds.top)/scale,w:r.width/scale,h:r.height/scale};
    };
    function hide(el){if(el && !hidden.has(el)){hidden.set(el,el.style.visibility);el.style.visibility='hidden';}}
    function tween(el,frames,duration,delay=0,easing='cubic-bezier(.3,.05,.22,1)'){
      if(!el)return;
      const a=el.animate(frames,{duration,delay,easing,fill:'both'});
      animations.push(a);
    }
    function appear(el,enter,duration,delay,distance){
      const off={opacity:0,transform:'translateY('+distance+'px)'}, on={opacity:1,transform:'translateY(0px)'};
      tween(el,enter?[off,on]:[on,off],duration,delay);
    }
    const cancel=()=>{
      for(const a of animations)a.cancel();
      for(const [el,value] of hidden)el.style.visibility=value;
      hidden.clear();layer.remove();
    };
    const reduce=()=>{if(motion.matches)for(const a of animations)if(a.playState!=='idle')a.finish();};
    try{
      signal.addEventListener('abort',cancel,{once:true});motion.addEventListener('change',reduce);
      hide(panel.querySelector('header'));hide(doc.querySelector('.project-status-bar'));
      const dock=document.createElement('div');
      dock.className='shoulder-card-dock';dock.setAttribute('aria-hidden','true');layer.append(dock);
      for(const key of ['left','right']){
        const result=panel.querySelector('[data-retest-side="'+key+'"]');
        const live=doc.querySelector('#'+key+'-slot button');
        const from=capture?result:live, to=capture?live:result;
        const tile=document.createElement('div');tile.className='shoulder-card shoulder-travelling-card';
        const words=from.querySelector('.shoulder-card-copy').cloneNode(true);
        const status=words.querySelector('.shoulder-card-detail');
        const next=to.querySelector('.shoulder-card-detail').cloneNode(true);
        words.append(next);
        tile.append(result.querySelector('img').cloneNode(),words);dock.append(tile);
        hide(live);hide(result);
        const delay=key===side?0:44;
        tween(tile,[{borderColor:getComputedStyle(from).borderColor},
          {borderColor:getComputedStyle(to).borderColor}],380,delay);
        tween(status,[{opacity:1},{opacity:0}],160,90+delay);
        tween(next,[{opacity:0},{opacity:1}],220,285+delay);
      }
      if(!capture && reading){
        const label=doc.querySelector('#angle');
        const cell=panel.querySelector('td[data-side="'+side+'"][data-motion="'+
          (reading.direction==='forward'?'forward':'side')+'"]');
        const sameReading=label?.textContent===String(Math.round(reading.value))+'°' &&
          doc.querySelector('main').dataset.side===side &&
          doc.querySelector('main').dataset.direction?.toLowerCase()===reading.direction;
        if(cell && label && sameReading && !label.hidden && label.getBoundingClientRect().width){
          const range=document.createRange();range.selectNodeContents(cell);
          const a=local(label,true), b=local(range);
          const text=document.createElement('span');
          text.textContent=cell.textContent;text.className='shoulder-travelling-angle';
          text.setAttribute('aria-hidden','true');layer.append(text);
          const labelStyle=doc.defaultView.getComputedStyle(label), targetStyle=getComputedStyle(cell);
          text.style.left=a.x+'px';text.style.top=a.y+'px';
          tween(text,[{transform:'translate(0,0)',fontSize:labelStyle.fontSize,color:labelStyle.color},
            {transform:'translate('+(b.x-a.x)+'px,'+(b.y-a.y)+'px)',fontSize:targetStyle.fontSize,color:targetStyle.color}],645,52);
          hide(label);hide(cell);
          for(const sibling of panel.querySelectorAll('td[data-side="'+side+'"]')){
            if(sibling!==cell)tween(sibling,[{opacity:0},{opacity:1}],135,675);
          }
        }
      }
      if(capture){
        const out=[{opacity:1},{opacity:0}], into=[{opacity:0},{opacity:1}];
        tween(shell.querySelector('#subject'),out,300,0,'ease-in-out');
        tween(panel.querySelector('.rs-data'),out,215,0,'ease-out');
        tween(camera,into,345,100,'ease-in-out');
        tween(doc.querySelector('.heading'),into,195,195,'ease-out');
        tween(doc.querySelector('.angle-row'),into,220,230,'ease-out');
      }else{
        appear(doc.querySelector('.heading'),false,260,0,-7);
        appear(doc.querySelector('.angle-row'),false,260,14,-7);
        appear(panel.querySelector('.rs-data h1'),true,255,365,7);
        appear(panel.querySelector('.rs-shoulder'),true,300,395,10);
        tween(camera,[{opacity:1},{opacity:0}],510,97,'ease-in-out');
      }
      await Promise.all([move?.(),...animations.map(a=>a.finished.catch(()=>{}))]);
      if(!signal.aborted)finish();
    }finally{
      signal.removeEventListener('abort',cancel);motion.removeEventListener('change',reduce);
      cancel();
    }
  }
  window.ShoulderTransition={documentReady,play};
})();
