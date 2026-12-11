(() => {
  'use strict';
  const specs = {
    bp: { title:'Blood pressure', cue:'Fit the cuff.', instruction:'Sit with your back and arm supported. Keep the cuff on your bare upper arm at heart level and both feet flat.', status:'Rest for 5 minutes before starting.', deviceKey:'cuff', deviceLabel:'Monitor' },
    oxygen: { title:'Oxygen & pulse', cue:'Fit the finger clip.', instruction:'Place your finger fully inside the clip. Rest your hand on your thigh and keep it still.', status:'Keep the clip in place until the reading is saved.', deviceKey:'oximeter', deviceLabel:'Oximeter' },
    grip: { title:'Grip strength', cue:'Adjust the grip to fit.', instruction:'Stand with feet hip-width apart. Keep your arm straight and the meter clear of your leg.', deviceKey:'dynamometer', deviceLabel:'Grip meter' }
  };
  const metrics = {
    bp:[['systolic','Systolic','mmHg'],['diastolic','Diastolic','mmHg']],
    oxygen:[['spo2','Oxygen saturation','%'],['pulse','Pulse rate','bpm']],
    grip:[['left','Left hand','kg'],['right','Right hand','kg']]
  };
  const mark = (id,value) => {
    const [,label,unit]=Object.values(metrics).flat().find(item=>item[0]===id);
    return {id,label,unit,value};
  };
  function node(tag, name, value) {
    const e=document.createElement(tag);
    if(name)e.className=name;
    if(value!==undefined)e.textContent=String(value);
    return e;
  }
  function validFields(id,record) {
    return metrics[id].flatMap(([key])=>{
      const item=record?.values?.find(v=>v.id===key && !v.pending && Number.isFinite(v.value));
      return item ? [mark(key,item.value)] : [];
    });
  }
  function pair(fields,listClass) {
    const row=node('dl',listClass);
    for(const f of fields){
      const metric=node('div'); metric.dataset.field=f.id;metric.append(node('dt','',f.label));
      const dd=node('dd');dd.append(node('strong','',f.value),node('small','',f.unit));metric.append(dd);row.append(metric);
    }
    return row;
  }
  function trendGraphic(samples,average){
    const svgNS='http://www.w3.org/2000/svg';
    function shape(tag,attrs){
      const el=document.createElementNS(svgNS,tag);
      for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
      return el;
    }
    const w=312,h=39,margin=4,first=samples[0],last=samples.at(-1);
    const rates=samples.map(point=>point.bpm);
    if(Number.isFinite(average))rates.push(average);
    const low=Math.min(...rates),high=Math.max(...rates);
    const y=rate=>high===low?20:Math.round(34-29*(rate-low)/(high-low));
    const x=at=>Math.round(margin+(w-margin*2)*(at-first.at)/(last.at-first.at));
    const points=samples.map(p=>x(p.at)+' '+y(p.bpm));
    const line='M'+points.join(' L');
    const svg=shape('svg',{viewBox:'0 0 '+w+' '+h,preserveAspectRatio:'none',role:'img',
      'aria-label':'Heart rate trend, from '+first.bpm+' to '+last.bpm+' bpm'});
    const defs=shape('defs',{}),gradient=shape('linearGradient',{id:'ox-trend-wash',x2:'0',y2:'1'});
    gradient.append(shape('stop',{'stop-color':'#d1b999','stop-opacity':'.24'}),
      shape('stop',{offset:1,'stop-color':'#d1b999','stop-opacity':'.015'}));
    defs.append(gradient);svg.append(defs);
    svg.append(shape('path',{class:'ox-trend-area',d:line+' V'+h+' H'+margin+' Z',fill:'url(#ox-trend-wash)'}));
    if(Number.isFinite(average))svg.append(shape('line',{class:'ox-trend-mean',x1:margin,x2:w-margin,y1:y(average),y2:y(average)}));
    svg.append(shape('path',{class:'ox-trend-line',d:line}),shape('circle',{class:'ox-trend-end',cx:x(last.at),cy:y(last.bpm),r:3}));
    return svg;
  }
  function heartRateTrend({trend,average}){
    const figure=node('figure','eq-trend'),cap=node('figcaption','ox-section-title');
    cap.append(node('strong','','Heart rate trend'));
    if(Number.isFinite(average)){
      const summary=node('span','ox-trend-summary');
      summary.append('Avg ',node('b','',average),' bpm');cap.append(summary);
    }
    figure.append(cap);
    if(trend.length>=2 && trend.at(-1).at>trend[0].at){
      const axis=node('div','ox-trend-axis');axis.setAttribute('aria-hidden','true');
      axis.append(node('span','','Start'),node('span','','End'));
      figure.append(trendGraphic(trend,average),axis);
    }else figure.append(node('p','ox-missing','Trend unavailable for this measurement.'));
    return figure;
  }
  function exerciseReference({reference,legacyZone}){
    const section=node('section','ox-exercise'),title=node('h2','ox-section-title');
    title.append(node('strong','','Exercise heart rate reference'),node('span','','bpm'));
    section.append(title);
    const fields=[
      ['Maximum heart rate',reference.maximum],['Aerobic exercise',reference.aerobic],
      ['Physical endurance',reference.endurance],['Anaerobic exercise',reference.anaerobic]
    ];
    if(legacyZone)fields.push(['Exercise heart-rate range',legacyZone]);
    const grid=node('dl','eq-reference');
    for(const [label,value] of fields){
      if(value==null)continue;
      const slot=node('div',label==='Exercise heart-rate range'?'ox-legacy-zone':''),dd=node('dd','');
      dd.append(node('strong','',value));slot.append(node('dt','',label),dd);grid.append(slot);
    }
    if(grid.childElementCount)section.append(grid);
    else section.append(node('p','ox-missing','No exercise reference supplied.'));
    return section;
  }
  function renderResult(id,record,content){
    const root=node('div','eq-result');root.dataset.kind=id;
    const values=validFields(id,record);
    if(id==='oxygen')for(const f of values)f.label=f.id==='spo2'?'Blood oxygen':'Resting heart rate';
    root.append(pair(values,'eq-hero'));
    const labels={high:'High',low:'Low',normal:'Normal'};
    const flag=Object.hasOwn(labels,record.overviewFlag)?labels[record.overviewFlag]:null;
    const supplied=typeof record.rating==='string' && record.rating.trim() || flag;
    if(supplied){
      const row=node('div','eq-grade');row.append(node('span','','Device assessment'),node('strong','',supplied));root.append(row);
    }
    if(id==='oxygen'){
      const details=window.OxygenResultData.read(record);
      root.append(heartRateTrend(details),exerciseReference(details));
    }
    content.replaceChildren(root);
  }
  function mount(id,container,actions) {
    if(id==='bp')return window.PressureMeasurement.mount(container,actions);
    if(id==='oxygen')return window.OxygenMeasurement.mount(container,actions);
    throw Error('Unknown equipment '+id);
  }
  window.EquipmentContinuity={preparation:id=>specs[id],mount,renderResult,summary:validFields};
})();
