(function(root){
  'use strict';

  let selected=0;
  // Reference projection, measured as centres on the 360 × 640 device canvas.
  const stops=[
    [96,-20,-41,.97], [157,89,-29,.99], [193,204,-15,1], [209,320,0,1],
    [193,438,15,1], [155,555,29,.99], [96,665,41,.97]
  ];
  const readingOffsets=[-20,-18,-16,0,16,18,20];
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const wrap=(value,count)=>((value%count)+count)%count;

  function cardMarkup(card,index,esc,fillIcons){
    const number=String(index+1).padStart(2,'0');
    const data=card.fields.map(({label,value,unit,missing})=>{
      const content=value==null?(missing?'<span>Not tested</span>':''):`<strong>${esc(value)}<small>${esc(unit)}</small></strong>`;
      return `<div><span>${esc(label)}</span>${content}</div>`;
    }).join('');
    const action=card.locked?'':card.note||card.action;
    const control=card.locked?'':`<button type="button" class="deck-open" aria-label="${esc(card.action+' · '+card.name)}" data-action="open-direct-project" data-payload="${esc(JSON.stringify({id:card.id}))}"></button>`;
    const icon=fillIcons
      ? `<span class="deck-icon" style="--deck-icon-mask: url('${esc(card.icon)}')" aria-hidden="true"></span>`
      : `<img class="deck-icon" src="${esc(card.icon)}" alt="" draggable="false" width="34" height="34">`;
    return `<article class="deck-card" data-deck-card="${esc(card.id)}" aria-hidden="true">
      <div class="deck-face">
        <h2 dir="auto">${esc(card.name)}</h2>
        <div class="deck-meta">
          <span class="deck-number" aria-hidden="true">${number}</span>
          <p class="deck-status">${esc(card.status)}</p>
        </div>
        <div class="deck-fields">${data}</div>
        ${action?`<span class="deck-action">${esc(action)}</span>`:''}
        ${icon}
      </div>
      <button class="deck-turn" type="button" data-deck-select="${index}" tabindex="-1" aria-label="${esc('Preview '+card.name)}"></button>
      ${control}
    </article>`;
  }

  function render({selectedId,cards,fillIcons=false},esc){
    selected=Math.max(0,cards.findIndex(card=>card.id===selectedId));
    return `<section class="hub-stage deck-stage" lang="en" aria-label="Measurement home">
      <div class="deck-stack" role="region" aria-label="Project previews. Use the up and down arrow keys to browse." tabindex="0">
        ${cards.map((card,i)=>cardMarkup(card,i,esc,fillIcons)).join('')}
      </div>
      <span class="gn-sr-only" data-deck-announcement aria-live="polite"></span>
    </section>`;
  }

  function fitTitles(cards,minSize){
    for(const card of cards){
      const title=card.querySelector('h2');
      title.style.removeProperty('font-size');
      const preferredSize=parseInt(getComputedStyle(title).fontSize,10);
      for(let size=preferredSize-1;size>=minSize&&title.scrollWidth>title.clientWidth;size--){
        title.style.fontSize=size+'px';
      }
      if(title.scrollWidth>title.clientWidth)card.title=title.textContent;
      else card.removeAttribute('title');
    }
  }

  function mount(device,onSelect){
    const stack=device?.querySelector('.deck-stack');
    if(!stack)return;
    const cards=[...stack.querySelectorAll('.deck-card')];
    const announcement=device.querySelector('[data-deck-announcement]');
    if(!cards.length)return;
    const open=cards.map(card=>card.querySelector('.deck-open'));
    const turn=cards.map(card=>card.querySelector('.deck-turn'));
    const count=cards.length;
    const cardWidth=cards[0].offsetWidth;
    const cardHeight=cards[0].offsetHeight;
    const fittedTitles=device.classList.contains('home-deck-color-line');
    const shift=device.classList.contains('home-deck-left')?-28:0;
    const minSize=device.classList.contains('home-deck-compact')?14:15;
    const positions=fittedTitles?stops.map(([x,y,angle,scale],i)=>[x+shift,y+readingOffsets[i],angle,scale]):stops;
    if(fittedTitles){
      fitTitles(cards,minSize);
      document.fonts?.ready.then(()=>{
        if(stack.isConnected)fitTitles(cards,minSize);
      });
    }

    function place(index){
      cards.forEach((card,i)=>{
        const relative=wrap(i-index+count/2,count)-count/2;
        const slot=clamp(relative+3,0,positions.length-1);
        const left=positions[Math.floor(slot)],right=positions[Math.ceil(slot)];
        const [x,y,angle,scale]=left.map((value,j)=>value+(right[j]-value)*(slot%1));
        const top=y-cardHeight/2;
        card.style.transform=`translate3d(${x-cardWidth/2}px,${top}px,0) rotate(${angle}deg) scale(${scale})`;
        card.style.zIndex=String(Math.round((relative+count)*100));
        const opacity=clamp((3.25-Math.abs(relative))*4,0,1);
        card.style.opacity=String(opacity);
        card.classList.toggle('is-outside',opacity<.25);
      });
    }
    function settle(index){
      selected=wrap(index,count);
      place(selected);
      cards.forEach((card,i)=>{
        const current=i===selected;
        card.classList.toggle('is-current',current);
        card.setAttribute('aria-hidden',String(!current));
        if(open[i])open[i].hidden=!current;
        turn[i].hidden=current;
      });
      const card=cards[selected];
      announcement.textContent=`${card.querySelector('.deck-number').textContent}, ${card.querySelector('h2').textContent}, ${card.querySelector('.deck-status').textContent}`;
      onSelect(card.dataset.deckCard);
    }

    settle(selected);
    requestAnimationFrame(()=>requestAnimationFrame(()=>stack.classList.add('is-mounted')));
    stack.addEventListener('keydown',event=>{
      if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
      const previous=selected;
      event.preventDefault();
      settle(selected+(event.key==='ArrowDown'?1:-1));
      if(selected!==previous)(open[selected]||stack).focus({preventScroll:true});
    });

    let gesture=null,suppressClick=false,wheelAt=0;
    stack.addEventListener('pointerdown',event=>{
      if(event.button!==0||!event.isPrimary)return;
      gesture={id:event.pointerId,x:event.clientX,y:event.clientY,dragging:false};
      suppressClick=false;
    });
    stack.addEventListener('pointermove',event=>{
      if(gesture?.id!==event.pointerId)return;
      const y=event.clientY-gesture.y;
      if(!gesture.dragging){
        if(Math.abs(y)<8)return;
        if(Math.abs(event.clientX-gesture.x)>Math.abs(y)){gesture=null;return;}
        gesture.dragging=true;
        stack.setPointerCapture(event.pointerId);
        stack.classList.add('is-dragging');
      }
      const scale=stack.getBoundingClientRect().width/stack.offsetWidth||1;
      place(clamp(selected-y/(114*scale),selected-.9,selected+.9));
    });
    function end(event){
      if(gesture?.id!==event.pointerId)return;
      const {dragging,y}=gesture;
      gesture=null;
      if(!dragging)return;
      suppressClick=true;
      stack.classList.remove('is-dragging');
      if(stack.hasPointerCapture(event.pointerId))stack.releasePointerCapture(event.pointerId);
      const delta=event.clientY-y;
      settle(selected+(event.type==='pointerup'&&Math.abs(delta)>=32?(delta<0?1:-1):0));
    }
    stack.addEventListener('pointerup',end);
    stack.addEventListener('pointercancel',end);
    stack.addEventListener('lostpointercapture',event=>{if(event.target===stack)end(event);});
    stack.addEventListener('click',event=>{
      if(suppressClick&&event.detail){
        event.preventDefault();event.stopPropagation();
      }else{
        const card=event.target.closest('[data-deck-select]');
        if(card){
          settle(Number(card.dataset.deckSelect));
          (open[selected]||stack).focus({preventScroll:true});
        }
      }
      suppressClick=false;
    },true);
    stack.addEventListener('wheel',event=>{
      if(!event.deltaY||event.ctrlKey)return;
      event.preventDefault();
      if(Date.now()-wheelAt<420)return;
      wheelAt=Date.now();
      settle(selected+Math.sign(event.deltaY));
    },{passive:false});
  }
  root.ANOVATOR_HOME_DECK={render,mount};
})(window);
