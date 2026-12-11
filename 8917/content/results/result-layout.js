/* Results are authored in a 360px logical viewport, including when the preview
   is scaled. Snap the origins of visible UI runs, never the recorded values. */
const latest=new WeakMap();
const numericNotes='.eq-trend figcaption > span,.rs-force-domain,.rs-force-time,.lung-axis,.rt-res-note';
const readingBoxes=[
  '.rs-data','.balance-result-data','.grip-result-copy',
  '.rs-data dl > div','.rs-data dt','.rs-data dd','.rs-data th','.rs-data td',
  '.rs-sport-reading','.rs-sport-value','.rs-data figure','.rs-data figcaption','.rs-data svg',
  '.br-metric','.br-metric dt','.br-metric dd',
  '.body-metric-row','.body-metric-value','.body-metric-value > *','.body-reading','.body-reading > *',
  '.pose-reading','.pose-reading dt','.pose-reading dd','.pose-reading-value','.pose-reading small'
].join(',');

function prepareRuns(panel){
  const walker=document.createTreeWalker(panel,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()){
    const text=walker.currentNode;
    if(text.textContent.trim() && text.parentElement?.namespaceURI==='http://www.w3.org/1999/xhtml'
      && !text.parentElement.closest('.result-run,script,style'))nodes.push(text);
  }
  for(const text of nodes){
    const mixed=text.parentElement.closest(numericNotes);
    const parts=mixed?text.data.split(/(\d+(?:[.,:–-]\d+)*)/g):[text.data];
    const runs=parts.filter(Boolean).map(part=>{
      const span=document.createElement('span');
      span.className=mixed && /^\d/.test(part)?'result-run result-note-number':'result-run';
      span.textContent=part;
      return span;
    });
    text.replaceWith(...runs);
  }
}

function fitPairedNumbers(panel,scale){
  const row=panel.querySelector('.eq-hero,.grip-result-stats');
  if(!row)return;
  row.style.removeProperty('--pair-size');
  const fields=Array.from(row.children).filter(field=>field.querySelector('strong'));
  // Test both complete number/unit pairs. Both sides use the same optical size.
  for(const size of [48,32]){
    row.style.setProperty('--pair-size',size+'px');
    const fits=fields.every(field=>{
      const line=field.querySelector('dd,.grip-stat-value'),unit=line.querySelector('small');
      return !unit || unit.getBoundingClientRect().right<=field.getBoundingClientRect().right+.25*scale;
    });
    if(fits)return;
  }
}

function fitPushupNumbers(panel,scale){
  const summary=panel.querySelector('.rs-push-summary');
  if(!summary)return;
  const forces=panel.querySelector('.rs-push-forces');
  const width=node=>node.getBoundingClientRect().width/scale;
  const hands=forces?.querySelector('.rs-push-hands');
  if(hands){
    forces.removeAttribute('data-columns');
    const wideHands=[...hands.children].some(hand=>width(hand.firstElementChild)+width(hand.lastElementChild)+8>width(hands));
    if(wideHands)forces.setAttribute('data-columns','');
  }
  for(const [id,sizes] of [['reps',[48,32,16]],['strengthScore',[32,16]],['combinedForce',[32,16]]]){
    const field=panel.querySelector('[data-field="'+id+'"]'),value=field?.querySelector('.rs-sport-value strong');
    if(!value)continue;
    const line=field.querySelector('.rs-sport-value'),unit=line.querySelector('small');
    for(const px of sizes){
      value.style.fontSize=px+'px';
      value.style.lineHeight=({48:54,32:38,16:20})[px]+'px';
      const group=width(value)+(unit?width(unit)+parseFloat(getComputedStyle(line).columnGap):0);
      if(group<=width(field)+.1)break;
    }
  }
}

function snap(panel){
  if(panel.hidden || !panel.isConnected)return;
  const screen=panel.getBoundingClientRect(),scale=screen.width/360;
  if(!scale)return;
  const runs=Array.from(panel.querySelectorAll('.result-run'));
  for(const run of runs){run.style.left='';run.style.top='';}
  const boxes=Array.from(panel.querySelectorAll(readingBoxes));
  for(const box of boxes)box.style.translate='';
  fitPairedNumbers(panel,scale);
  fitPushupNumbers(panel,scale);
  const sheet=panel.querySelector('.rs-data');
  const edge=sheet?.getBoundingClientRect();
  // Resolve nested cells against the same screen origin before moving any of them.
  const offsets=new Map();
  for(const box of boxes){
    const r=box.getBoundingClientRect();
    if(!r.width)continue;
    const x=(r.x-screen.x)/scale,y=(r.y-screen.y)/scale;
    const parent=offsets.get(box.parentElement.closest(readingBoxes));
    let anchor=Math.round(x);
    if(edge && box!==sheet && sheet.contains(box) && Math.abs(r.right-edge.right)<scale){
      anchor=Math.min(anchor,Math.floor((edge.right-screen.x-r.width)/scale+.00001));
    }
    const dx=anchor-x,dy=Math.round(y)-y;
    offsets.set(box,{dx,dy,left:dx-(parent?.dx||0),top:dy-(parent?.dy||0)});
  }
  for(const [box,{left,top}] of offsets)if(left||top)box.style.translate=left+'px '+top+'px';
  const shifts=[];
  const range=document.createRange();
  for(const run of runs){
    range.selectNodeContents(run);
    const r=range.getClientRects()[0];
    if(!r?.width)continue;
    const x=(r.x-screen.x)/scale,y=(r.y-screen.y)/scale;
    let anchor=Math.round(x);
    if(edge && sheet.contains(run) && Math.abs(r.right-edge.right)<scale){
      anchor=Math.min(anchor,Math.floor((edge.right-screen.x-r.width)/scale+.00001));
    }
    shifts.push([run,anchor-x,Math.round(y)-y]);
  }
  for(const [run,dx,dy] of shifts){
    if(dx)run.style.left=dx+'px';
    if(dy)run.style.top=dy+'px';
  }
}

export function alignResult(panel){
  if(panel.hidden)return;
  const token={};
  latest.set(panel,token);
  prepareRuns(panel);
  const settle=()=>{if(latest.get(panel)===token)snap(panel);};
  requestAnimationFrame(()=>{
    settle();
    const motions=panel.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime));
    Promise.allSettled([document.fonts.ready,...motions.map(a=>a.finished)]).then(settle);
  });
}
