import {reviewReceipt} from './exhale/receipt.mjs';
import {prepareSpirometer} from './preparation.js';

const sheet=document.createElement('link');
sheet.rel='stylesheet';sheet.href=new URL('./result.css',import.meta.url).href;document.head.append(sheet);
const fmt=new Intl.NumberFormat('en-US');
const field=(record,id)=>record.values?.find(item=>item.id===id && !item.pending && Number.isFinite(item.value));
function element(tag,cls,text){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
}
function metric(label,value,unit,cls){
  const group=element('div',cls);
  group.append(element('dt','',label));
  const line=element('dd','',value);
  if(unit)line.append(element('small','',unit));
  group.append(line);
  return group;
}
function trace(samples){
  const figure=element('figure','lung-trace');
  const caption=element('figcaption','','Exhaled volume over time');
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 312 35');svg.setAttribute('aria-hidden','true');
  const end=samples.at(-1);
  function path(d,cls){
    const node=document.createElementNS(ns,'path');node.setAttribute('d',d);node.setAttribute('class',cls);svg.append(node);
  }
  const x=s=>2+308*s.t/end.t, y=s=>32-28*s.ml/end.ml;
  path('M2 32H310','lung-guide');
  path(samples.map((s,i)=>(i?'L':'M')+x(s).toFixed(1)+' '+y(s).toFixed(1)).join(' '),'lung-line');
  const endpoint=document.createElementNS(ns,'circle');endpoint.setAttribute('cx','310');endpoint.setAttribute('cy','4');endpoint.setAttribute('r','2');svg.append(endpoint);
  const range=element('div','lung-axis');
  range.append(element('span','','0 s'),element('span','',end.t.toFixed(1)+' s'));
  figure.append(caption,svg,range);
  return figure;
}
function render(record,container){
  const ml=field(record,'capacity'), time=field(record,'duration');
  const hero=element('dl','lung-hero');
  hero.append(metric('Vital capacity',ml?fmt.format(ml.value):'Not recorded',ml?'mL':'',ml?'lung-volume':'lung-volume missing'));
  if(record.rating && !window.ResultRatingPolicy.isNormal('lung',record.rating))hero.append(metric('Rating',record.rating,'','lung-grade'));
  const meta=element('dl','lung-meta');
  if(time)meta.append(metric('Exhalation time',time.value.toFixed(1),'s','lung-exhalation'));
  if(Number.isInteger(record.attempt))meta.append(metric('Recorded attempt',String(record.attempt).padStart(2,'0'),'','lung-attempt'));
  container.replaceChildren(hero,meta);
  const samples=record.samples;
  if(samples?.length>1 && samples.at(-1).t>0 && samples.at(-1).ml>0)container.append(trace(samples));
}
function summary(record){
  const ml=field(record,'capacity');
  return [...(ml?[{label:'Vital capacity',value:fmt.format(ml.value),unit:'mL'}]:[]),
    ...(record.rating && !window.ResultRatingPolicy.isNormal('lung',record.rating)?[{label:'Rating',value:record.rating,unit:''}]:[])];
}
function capture(device,actions){
  const panel=element('section','lung-capture');
  panel.dataset.mount='loading';panel.inert=true;
  panel.setAttribute('aria-label','Vital capacity measurement');
  const ground=element('div','lung-capture-ground');
  ground.setAttribute('aria-hidden','true');
  const frame=element('iframe');frame.title='Vital capacity · breathing';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const animations=new Set();
  let paused=false,closed=false,saved=null,pendingReceipt=null,resultDue=false;
  let destination=null;
  const destinationURL=new URL('./exhale/index.html?device=8916&armed=1',import.meta.url);
  const requestedExample=new URLSearchParams(location.search).get('lungReview');
  destinationURL.searchParams.set('example',requestedExample==='old-p-09'?'reference':requestedExample || 'low');
  frame.src=destinationURL.href;
  panel.append(ground,frame);
  device.append(panel);

  function post(type,extra={}){frame.contentWindow?.postMessage({type,...extra},location.origin);}
  function animate(node,keys,duration,delay=0){
    if(!node)return;
    const track=node.animate(keys,{duration,delay,easing:'cubic-bezier(.34,0,.18,1)',fill:'both'});
    animations.add(track);
    if(paused || document.hidden)track.pause();
  }
  function fade(node,from,to,duration,delay=0){animate(node,[{opacity:from},{opacity:to}],duration,delay);}
  function clearTracks(){for(const track of animations)track.cancel();animations.clear();}
  function finished(){return Promise.all([...animations].map(a=>a.finished.catch(()=>{})));}
  function syncPlayback(){
    const suspended=paused || document.hidden;
    for(const track of animations){
      if(suspended && track.playState==='running')track.pause();
      else if(!suspended && track.playState==='paused')track.play();
    }
    post('lung-paused',{paused:suspended});
    if(!suspended)flush();
  }
  async function enter(){
    const doc=frame.contentDocument;
    if(location.pathname.startsWith('/anovator-p-series-demo/8917/') && new URLSearchParams(location.search).get('results')==='scene')doc.documentElement.classList.add('lung-unified-capture');
    const guide=device.querySelector('.lung-preparation');
    doc.documentElement.classList.add('lung-optical-bridge');
    panel.dataset.mount='entering';
    if(reduced.matches){
      fade(panel,0,1,160);
    }else{
      // In the 360 × 640 guide the rim is at (180,145); the live optical field is centred at (180,325).
      const membrane=doc.getElementById('membrane');
      membrane.style.transformOrigin='50% 50.78125%';
      animate(membrane,[
        {opacity:0,transform:'translateY(-180px) scale(.12)'},
        {offset:.16,opacity:1,transform:'translateY(-158px) scale(.32)'},
        {offset:.60,opacity:1,transform:'translateY(-38px) scale(.85)'},
        {opacity:1,transform:'none'}
      ],800);
      animate(ground,[{opacity:0},{offset:.24,opacity:.08},{offset:.73,opacity:.90},{opacity:1}],800);
      fade(guide?.querySelector('.lung-prep-copy'),1,0,225);
      fade(guide?.querySelector('.lung-prep-link'),1,0,205);
      fade(guide?.querySelector('footer'),1,0,175);
      fade(guide?.querySelector('header'),1,0,220,170);
      fade(doc.querySelector('header'),0,1,270,170);
      for(const selector of ['h2','#guidance','.status'])fade(doc.querySelector(selector),0,1,300,395);
      fade(doc.getElementById('readout'),0,1,235,535);
    }
    await finished();
    if(closed)return;
    actions.onReady();
    panel.dataset.mount='ready';panel.inert=false;
    doc.documentElement.classList.remove('lung-optical-bridge');
    clearTracks();
    post('lung-start',{paused:paused || document.hidden});
    if(!paused && !document.hidden)frame.focus({preventScroll:true});
  }
  async function revealResult(result){
    destination=result;result.inert=true;
    const doc=frame.contentDocument;
    doc.documentElement.classList.add('lung-optical-bridge');
    if(reduced.matches){
      fade(panel,1,0,160);
    }else{
      const number=doc.getElementById('number'), numeral=number.getBoundingClientRect();
      const line=result.querySelector('.lung-volume dd');
      const range=document.createRange();range.selectNodeContents(line.firstChild);
      const target=range.getBoundingClientRect(), outer=frame.getBoundingClientRect();
      const scale=outer.width/frame.clientWidth;
      const dx=(target.x+target.width/2-outer.x)/scale-(numeral.x+numeral.width/2);
      const dy=(target.y+target.height/2-outer.y)/scale-(numeral.y+numeral.height/2);
      const end='translate('+dx+'px,'+dy+'px) scale('+target.width/(scale*numeral.width)+')';
      animate(number,[{opacity:1,transform:'none'},{offset:.28,opacity:1,transform:'none'},
        {offset:.85,opacity:1,transform:end},{opacity:0,transform:end}],820);
      const membrane=doc.getElementById('membrane');
      membrane.style.transformOrigin='50% 50.78125%';
      animate(membrane,[{opacity:1,transform:'none'},
        {opacity:0,transform:'translate('+dx*.70+'px,'+dy*.70+'px) scale(.48)'}],675);
      fade(ground,1,0,700);
      for(const selector of ['h2','#guidance','.status','#quantity','#unit'])fade(doc.querySelector(selector),1,0,175);
      fade(doc.querySelector('header'),1,0,230);
      fade(result.querySelector('header'),0,1,270);
      fade(result.querySelector('.lung-volume dt'),0,1,255,395);
      fade(line,0,1,160,660);
      fade(result.querySelector('.lung-grade'),0,1,300,430);
      for(const selector of ['.lung-meta','.lung-trace','footer'])fade(result.querySelector(selector),0,1,280,490);
    }
    await finished();
  }
  function flush(){
    if(closed || paused || document.hidden || panel.dataset.mount!=='ready')return;
    if(pendingReceipt && !saved){
      const receipt=pendingReceipt;pendingReceipt=null;
      saved=actions.onRecord(receipt);
      if(saved){
        post('lung-recorded');
        if(actions.onConfirmed){
          actions.onConfirmed(saved).then(finished=>{if(finished && !closed){confirmed=true;flush();}});
        }else confirmed=true;
      }
    }
    if(saved && confirmed && resultDue && !closed){
      resultDue=false;panel.inert=true;panel.dataset.mount='leaving';
      device.dataset.lungHandoff='result';
      actions.onResult(saved);
    }
  }
  let confirmed=false;
  function receive(event){
    if(closed || event.source!==frame.contentWindow || event.origin!==location.origin)return;
    const type=event.data?.type;
    if(type==='lung-view-ready' && panel.dataset.mount==='loading')void enter();
    if(panel.dataset.mount!=='ready')return;
    if(type==='lung-home')actions.onHome();
    if(type==='lung-end')actions.onEnd();
    if(type==='lung-record' && !saved){pendingReceipt=event.data.receipt;flush();}
    if(type==='lung-result-ready'){resultDue=true;flush();}
  }
  addEventListener('message',receive);
  document.addEventListener('visibilitychange',syncPlayback);
  return {revealResult,pause(){paused=true;syncPlayback();},resume(){paused=false;syncPlayback();},
    close(){
      closed=true;removeEventListener('message',receive);document.removeEventListener('visibilitychange',syncPlayback);
      clearTracks();panel.remove();delete device.dataset.lungHandoff;
      if(destination && !destination.hidden)destination.inert=false;
    }};
}
Object.assign(window.SceneResultContent??={}, {lung:render});
window.LungResult={prepare:prepareSpirometer,capture,summary,example:reviewReceipt};
