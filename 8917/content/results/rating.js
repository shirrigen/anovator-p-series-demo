/* Ratings belong to a specific saved receipt and scope. Display categories never
   compute device assessments from scores, angles, or measurement thresholds. */
(() => {
  'use strict';
  const sides=['left','right'];
  const bodyLabels={fat:'Body fat',musclePercent:'Muscle',weight:'Weight',visceral:'Visceral fat'};
  const strip=text=>typeof text==='string'?text.trim():'';
  const mark=(scope,label,text)=>({scope,label,text});
  const title=text=>text.charAt(0).toUpperCase()+text.slice(1);
  const positivePerformance = new Set(['good','excellent','strong']);
  const starCount=text=>Number(/^([1-5]) stars?$/i.exec(text)?.[1] || 0);
  const words=(scope,text,id)=>{
    const word=text.toLowerCase();
    if(id==='posture' && word==='low')return 'steady';
    if(['within','good','normal','excellent','optimal','strong'].includes(word))return 'steady';
    if(['serious','severe','very high','too high','poor','very poor'].includes(word))return 'alert';
    if(['above','high','abnormal','fair','mild','moderate','weak','risk'].includes(word))return 'attention';
    if(['below','low','too low'].includes(word))return id==='body'?'below':'attention';
    return 'neutral';
  };
  function normalize(id,list){
    return list.filter(g=>g && strip(g.text) && !window.ResultRatingPolicy.isNormal(id,g.text) && !/^(?:not (?:provided|graded|rated)|pending|value only|n\/a)$/i.test(g.text))
      .map(g=>({...g,text:g.text.trim(),tone:words(g.scope,g.text.trim(),id)}));
  }
  function read(id,r,host=window){
    if(!r || r.needsReview)return [];
    const values=(r.values||[]).filter(v=>!v.pending && v.value!=null);
    const field=(key)=>values.find(v=>v.id===key);
    if(id==='body'){
      return normalize(id,values.map(v=>{
        const source=strip(r.ratings?.[v.id]) || strip(v.rating);
        const band=host.bodyBandForReview?.(r,v.id);
        const text=source || (['above','within','below'].includes(band)?title(band):'');
        return mark(v.id,bodyLabels[v.id]||v.label,text);
      }));
    }
    if(id==='posture'){
      const api=window.PostureReport || host.PostureReport;
      if(api?.ratings)return normalize(id,api.ratings(r));
      return normalize(id,values.filter(v=>/Risk$/.test(v.id)).map(v=>mark(v.id,v.label,strip(v.value))));
    }
    if(id==='grip' || id==='shoulder'){
      return normalize(id,sides.map(s=>{
        const valid=id==='grip'?Number(field(s)?.value)>0:
          ['side','forward'].every((m,i)=>Number.isFinite(r.sides?.[s]?.[m]??field(s[0]+['a','f'][i])?.value));
        return valid?mark(s,title(s),strip(r.ratings?.[s])||strip(field(s)?.rating)):null;
      }));
    }
    if(id==='jump'){
      return normalize(id,values.map(v=>{
        const stars=v.stars;
        return mark(v.id,v.label,strip(v.rating) || (Number.isInteger(stars)&&stars>=1&&stars<=5?stars+(stars===1?' star':' stars'):''));
      }).concat(mark('overall','Rating',strip(r.rating))));
    }
    const flag=(id==='bp'||id==='oxygen') && ['high','low','normal'].includes(r.overviewFlag)?title(r.overviewFlag):'';
    return normalize(id,[mark('overall','Rating',strip(r.rating)||strip(field(id)?.rating)||flag)]);
  }
  function token(g,label=''){
    const wrapper=document.createElement('span');
    wrapper.className='ui-rating';
    wrapper.dataset.ratingTone=g.tone;
    wrapper.dataset.ratingScope=g.scope;
    wrapper.setAttribute('aria-label',(label || g.label || 'Rating')+', '+g.text);
    if(label){
      const key=document.createElement('span');
      key.className='ui-rating-key';key.textContent=label;wrapper.append(key);
    }
    const value=document.createElement('span');
    value.className='ui-rating-value';value.textContent=g.text;wrapper.append(value);
    return wrapper;
  }
  function result(id,record,content){
    const grades=read(id,record);
    const by=scope=>grades.find(g=>g.scope===scope);
    const g=by('overall');
    if(id==='balance' && g){
      const data=content.querySelector('.balance-result-data') || content;
      data.append(token(g,'Rating'));
    } else if(id==='grip'){
      for(const col of content.querySelectorAll('.grip-stat')){
        const grade=by(col.dataset.side);
        const slot=col.querySelector('.grip-stat-rating');
        if(grade)slot?.replaceChildren(token(grade,'Rating'));
        else if(slot && col.querySelector('.grip-stat-value'))slot.remove();
      }
    } else if(id==='shoulder'){
      const row=content.querySelector('.rs-assessment-row');
      if(row && !grades.length){row.remove();content.querySelector('.rs-shoulder')?.classList.remove('with-rating');}
      else if(row){
        row.querySelector('th').textContent='Rating';
        sides.forEach((side,i)=>{
          const cell=row.cells[i+1],grade=by(side);
          if(grade)cell.replaceChildren(token(grade));else if(cell.classList.contains('rated'))cell.replaceChildren();
        });
      }
    } else if(id==='jump'){
      for(const l of content.querySelectorAll('.rs-sport-reading')){
        const grade=by(l.dataset.field), count=grade && starCount(grade.text);
        const existing=l.querySelector('.rs-sport-stars');
        if(count){
          const stars=existing || document.createElement('span');
          stars.className='rs-sport-stars';
          stars.setAttribute('role','img');
          stars.setAttribute('aria-label',grade.label+', '+grade.text);
          stars.textContent='★'.repeat(count);
          if(!existing)l.querySelector('.rs-sport-label').append(stars);
        }else{
          existing?.remove();
          if(grade)l.querySelector('.rs-sport-label').append(token(grade));
        }
      }
      if(g)content.append(token(g,'Rating'));
    } else if(['bp','oxygen'].includes(id)){
      const row=content.querySelector('.eq-grade');
      const word=g?.text.toLowerCase(),label=id==='oxygen'?'Blood oxygen':'Blood pressure';
      if(!g || ['normal','within','optimal'].includes(word)){row?.remove();return;}
      const direction=['high','above','very high','too high'].includes(word)?'up':
        ['low','below','very low','too low'].includes(word)?'down':null;
      const unit=content.querySelector(id==='oxygen'?'.eq-hero [data-field=spo2] small':'.eq-hero > :last-child small');
      if(direction && unit){
        const button=homeMark(id,g,label),icon=document.createElement('img');
        icon.src='/anovator-p-series-demo/8917/content/oxygen/result-low-mark.svg';icon.alt='';
        button.classList.add('vital-direction');button.dataset.direction=direction;
        button.title=label+', '+g.text;button.replaceChildren(icon);unit.append(button);row?.remove();
      }else row?.replaceChildren(token(g,label));
    } else if(id==='lung'){
      const box=content.querySelector('.lung-grade');
      if(g)box?.querySelector('dd')?.replaceChildren(token(g));else box?.remove();
    } else if(id==='agility'){
      const slot=content.querySelector('.rt-res-assessment');
      if(g)slot?.replaceChildren(token(g,'Rating'));else slot?.remove();
    }
  }
  function postureHighlights(grades){
    const featured=grades.filter(g=>['forwardHeadRisk','oLegRisk'].includes(g.scope));
    const byGrade=new Map();
    for(const g of grades){
      if(featured.includes(g))continue;
      const key=g.text.toLowerCase();
      if(!byGrade.has(key))byGrade.set(key,[]);
      byGrade.get(key).push(g);
    }
    for(const peers of byGrade.values()){
      if(peers.length===1){featured.push(peers[0]);continue;}
      featured.push({...peers[0],scope:peers.map(g=>g.scope).join(' '),
        label:peers.length+' other risks',members:peers.map(g=>g.label).join(', ')});
    }
    return featured;
  }
  function overview(container,fields,id,grades){
    const group=container.querySelector('.ch-ratings');
    group.replaceChildren();
    const heading=container.querySelector('h1');
    const firstWord=heading.querySelector('.ch-rated-start');
    if(firstWord)firstWord.replaceWith(document.createTextNode(firstWord.lastChild.textContent));
    const highlights=grades.filter(g=>!window.ResultRatingPolicy.isNormal(id,g.text) && !positivePerformance.has(g.text.toLowerCase()));
    for(const g of id==='posture'?postureHighlights(highlights):highlights){
      const rows=[...fields.querySelectorAll('.ch-field')];
      const row=rows.find(el=>el.dataset.fieldId===g.scope || el.querySelector('dt').textContent.toLowerCase()===g.label.toLowerCase());
      const isScore=id==='balance' && g.scope==='overall';
      const target=row || (isScore?rows.find(el=>el.querySelector('dt').textContent==='Balance score'):null);
      if(target){
        target.querySelector('dd').prepend(homeMark(id,g,target.querySelector('dt').textContent));
      }else if(id==='body'){
        // The overview only carries the four highlighted measurements.
        continue;
      }else if(g.scope==='overall'){
        const name=heading.textContent,cut=name.includes(' ')?name.indexOf(' '):name.length;
        const start=document.createElement('span');start.className='ch-rated-start';
        start.append(homeMark(id,g,id==='pushups'?'Strength assessment':name),document.createTextNode(name.slice(0,cut)));
        heading.replaceChildren(start,document.createTextNode(name.slice(cut)));
      }else{
        const item=document.createElement('div');item.className='ch-scoped-rating';
        const label=document.createElement('span');label.textContent=g.label;
        item.append(label,homeMark(id,g,g.members || g.label));group.append(item);
      }
    }
  }
  const paths={
    up:'M8 13V3M3.5 7.5 8 3l4.5 4.5', 'up-two':'M8 14V3m-5 4 5-5 5 5m-10 4 5-5 5 5',
    down:'M8 3v10m-4.5-4.5L8 13l4.5-4.5','down-two':'M8 2v11m-5-4 5 5 5-5m-10-4 5 5 5-5',
    middle:'M3 8h10',attention:'M8 2v7m0 3v.3',note:'M2 4h12v8H7l-3 2v-2H2z',
    star:'m8 1.5 2 4.3 4.8.5-3.5 3.2.9 4.7L8 11.8l-4.2 2.4.9-4.7-3.5-3.2 4.8-.5z'
  };
  function homeSymbol(id,text){
    const word=text.toLowerCase();
    const stars=id==='jump'?starCount(text):0;
    if(stars)return ['star','ordinal',stars];
    if(id==='posture'){
      if(['serious','severe','very high','too high'].includes(word))return ['up','alert'];
      if(['mild','moderate','high','risk','abnormal','above'].includes(word))return ['up','attention'];
    }
    if(['above','high','too high','very high'].includes(word))return [word.includes(' ')?'up-two':'up',word.includes(' ')?'alert':'attention'];
    if(['below','low','too low','very low'].includes(word))return [word.includes(' ')?'down-two':'down',id==='body'?'below':'attention'];
    if(['poor','very poor','weak'].includes(word))return ['attention',word==='weak'?'attention':'alert'];
    if(['abnormal','risk','serious','severe'].includes(word))return ['attention','alert'];
    if(['general','fair','average'].includes(word))return ['middle','ordinal'];
    return ['note','ordinal'];
  }
  function homeMark(id,g,label){
    const [shape,tone,count=1]=homeSymbol(id,g.text), mark=document.createElement('button');
    mark.type='button';mark.className='ch-report-mark';
    Object.assign(mark.dataset,{symbol:shape,ratingScope:g.scope,ratingTone:tone,grade:g.text});
    mark.setAttribute('aria-label',label+', '+g.text);mark.setAttribute('aria-expanded','false');
    for(let i=0;i<count;i++){
      const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
      svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('aria-hidden','true');
      path.setAttribute('d',paths[shape]);svg.append(path);mark.append(svg);
    }
    mark.addEventListener('click',()=>mark.setAttribute('aria-expanded',String(mark.getAttribute('aria-expanded')!=='true')));
    mark.addEventListener('blur',()=>mark.setAttribute('aria-expanded','false'));
    mark.addEventListener('keydown',event=>{if(event.key==='Escape'){mark.setAttribute('aria-expanded','false');mark.blur();}});
    return mark;
  }
  window.ResultRating={read,token,result,overview};
})();
