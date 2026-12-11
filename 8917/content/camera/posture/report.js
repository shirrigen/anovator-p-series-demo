// P-1128 / 53:6656 and 53:6688 supply the layout and dimensions.
// Flagged classifications belong only to the authored review example.
const regions=[
  {name:'Head & neck',icon:'head',items:[
    ['headLength','Head length','27.21','cm'],['occipitalSpacing','Occipital spacing','15.97','cm'],
    ['headBodyRatio','Head-to-body ratio','6.43',''],['forwardHeadRisk','Forward head','Very high',null],['headTiltRisk','Head tilt','Mild',null]]},
  {name:'Upper body',icon:'upper',items:[
    ['shoulderWidth','Shoulder width','49.90','cm'],['armSpan','Arm span','175.42','cm'],['armCircumference','Arm circumference','29.83','cm'],
    ['upperBodyLength','Upper body length','94.33','cm'],['unevenShouldersRisk','Uneven shoulders','Mild',null],['kyphosisRisk','Kyphosis','Mild',null]]},
  {name:'Waist & hips',icon:'waist',items:[
    ['waist','Waist circumference','87.45','cm'],['hip','Hip circumference','95.56','cm'],['waistHipRatio','Waist-to-hip ratio','0.92',''],
    ['lateralSpinalRisk','Lateral spinal curvature','Mild',null],['pelvicRisk','Pelvic risk','Mild',null]]},
  {name:'Legs & feet',icon:'legs',items:[
    ['lowerBodyLength','Lower body length','80.67','cm'],['legBodyRatio','Leg-to-body ratio','0.46',''],['thighLength','Thigh length','36.33','cm'],
    ['lowerLegLength','Lower leg length','44.34','cm'],['thighCircumference','Thigh circumference','50.99','cm'],['footLength','Foot length','25.00','cm'],
    ['oLegRisk','O-leg risk','Mild',null],['kneeHyperextensionRisk','Knee hyperextension','Mild',null]]}
];
const fields=regions.flatMap(group=>group.items);
const alignmentIds={headTiltRisk:'headTilt',unevenShouldersRisk:'unevenShoulders',lateralSpinalRisk:'spinalCurvature',oLegRisk:'kneeAlignment',
  forwardHeadRisk:'forwardHead',kyphosisRisk:'kyphosis',pelvicRisk:'pelvicAlignment',kneeHyperextensionRisk:'kneeHyperextension'};
const figure='/anovator-p-series-demo/8917/content/camera/posture/report-art/';
const img=(file,attributes='')=>'<img alt="" aria-hidden="true" '+attributes+' src="'+figure+file+'">';
function exampleFields(){return fields.map(([id,label,value,unit])=>({id,label,value,unit:unit??'',kind:unit===null?'risk':'measurement'}));}
function hasReading(field){
  if(!field||field.pending||field.value==null)return false;
  if(typeof field.value==='number')return Number.isFinite(field.value);
  if(typeof field.value!=='string')return false;
  const text=String(field.value).trim();
  return !!text && !['not graded','not rated','not provided','pending','unavailable','n/a'].includes(text.toLowerCase());
}
function recordFields(record) {
  if(!record)return [];
  if(Array.isArray(record.postureReport?.fields)){
    const saved=new Map((record.values||[]).map(v=>[v.id,v]));
    for(const v of record.postureReport.fields)saved.set(v.id,v);
    return [...saved.values()];
  }
  // The original grid uses a complete fictional receipt. Real imported records
  // keep their own values, including when they predate the A11 report format.
  if(record.sample && record.participantId==='DEMO-001' && !record.source)return exampleFields();
  return record.values||[];
}
function ratings(record){
  const data=new Map(recordFields(record).filter(hasReading).map(v=>[v.id,v]));
  return fields.flatMap(([scope,label,,unit])=>{
    if(unit!==null||!viewAvailable(record,fieldView.get(scope)))return [];
    const {grade}=indicator(data,scope);
    return grade?[{scope,label,text:grade}]:[];
  });
}
function indicator(data,id){
  const risk=data.get(id),measurement=data.get(alignmentIds[id]);
  const numerical=risk && (typeof risk.value==='number'||risk.unit||Number.isFinite(Number(risk.value)));
  const reading=numerical?risk:measurement;
  const text=risk?.rating || (risk&&!numerical?risk.value:'') || measurement?.rating;
  const grade=typeof text==='string' && hasReading({value:text}) && !window.ResultRatingPolicy?.isNormal('posture',text)?text.trim():'';
  return {reading,grade};
}
function viewAvailable(record,view){
  return record?.views?!!record.views[view]:!!record && (!record.partial||record.view===view);
}
function overview(record){
  const source=recordFields(record);
  return ['shoulderWidth','waist','hip'].map(id=>source.find(v=>v.id===id)).filter(Boolean).map(v=>({label:v.label,value:v.value,unit:v.unit}));
}
function gradeTone(value){
  const text=String(value).trim().toLowerCase();
  if(['very high','serious','severe'].includes(text))return 'high';
  if(['mild','moderate','high','risk','abnormal'].includes(text))return 'mild';
  return ['low','normal'].includes(text)?'low':'neutral';
}
// The positions are the reading and value baselines on P-1128 53:6656 / 53:6688.
const views={
  front:{
    risk:[['headTiltRisk',152,169],['unevenShouldersRisk',224,241],['lateralSpinalRisk',300,330],['oLegRisk',393,410]],
    metrics:[['occipitalSpacing',146],['armCircumference',210],['waist',277],['hip',344],['thighCircumference',411]]
  },
  side:{
    risk:[['forwardHeadRisk',152,169],['kyphosisRisk',224,241],['pelvicRisk',300,317],['kneeHyperextensionRisk',393,423]],
    metrics:[['headLength',137],['headBodyRatio',184],['upperBodyLength',231],['armSpan',278],['lowerBodyLength',325],['thighLength',372],['lowerLegLength',419],['footLength',466]]
  }
};
const labels={lateralSpinalRisk:'Lateral spinal<br>curvature',kneeHyperextensionRisk:'Knee<br>hyperextension',oLegRisk:'O-leg'};
const fieldView=new Map();
for(const [view,columns] of Object.entries(views)){
  for(const [key] of [...columns.risk,...columns.metrics])fieldView.set(key,view);
}
fieldView.set('shoulderWidth','front');
for(const [id,legacy] of Object.entries(alignmentIds))fieldView.set(legacy,fieldView.get(id));
// Imported records can predate per-field view metadata. Only values actually
// observed in this view supersede saved readings, including the home summaries.
function mergeObserved(prior,observed,view,owner){
  if(observed?.participantId!==owner || !Array.isArray(observed.fields))return null;
  const schema=new Map(exampleFields().map(f=>[f.id,f]));
  for(const [id,legacy] of Object.entries(alignmentIds))schema.set(legacy,{id:legacy,label:schema.get(id).label,unit:'',kind:'measurement'});
  const saved=new Map((view && prior && !prior.sample?recordFields(prior):[]).map(f=>[f.id,f]));
  const changed=new Set();
  for(const f of observed.fields){
    if(!schema.has(f?.id) || !hasReading(f) || (f.participantId && f.participantId!==owner))continue;
    const side=fieldView.get(f.id)||f.view;
    if(view && (side!==view || (f.view && f.view!==view)))continue;
    const base=schema.get(f.id);
    saved.set(f.id,{id:base.id,label:base.label,value:f.value,unit:f.unit??base.unit,kind:base.kind,
      ...(typeof f.rating==='string'&&f.rating.trim()?{rating:f.rating.trim().slice(0,60)}:{}),...(side?{view:side}:{})});
    changed.add(f.id);
  }
  // A new indicator value without an assessment is ungraded. A risk string
  // from the previous take must not be shown against this new measurement.
  for(const [risk,legacy] of Object.entries(alignmentIds)){
    if(changed.has(legacy)&&!changed.has(risk))saved.delete(risk);
    if(changed.has(risk)&&!changed.has(legacy)&&indicator(saved,risk).reading===saved.get(risk))saved.delete(legacy);
  }
  return changed.size?[...saved.values()]:null;
}
function renderReport(html,state,record,esc){
  const doc=document.createElement('template');doc.innerHTML=html;
  const screen=doc.content.querySelector('.pose-screen');
  if(!screen)return html;
  const view=state.selectedView==='side'?'side':'front',layout=views[view];
  const available=viewAvailable(record,view);
  const data=new Map(recordFields(record).filter(hasReading).map(v=>[v.id,v]));
  const indicators=new Map(layout.risk.map(([id])=>[id,indicator(data,id)]));
  const risks=layout.risk.filter(([id])=>{const v=indicators.get(id);return !!v.reading || !!v.grade;});
  const metrics=layout.metrics.filter(([id])=>data.has(id));
  const privacy=screen.querySelector('.pose-privacy');
  const dt=(id,v)=>labels[id]||esc(fields.find(f=>f[0]===id)?.[1]??v.label??id);
  function entry([id,top,valueTop],risk){
    const v=risk?indicators.get(id).reading:data.get(id),grade=risk?indicators.get(id).grade:'';
    const number=v?'<strong>'+esc(String(v.value))+'</strong>'+(v.unit?'<small>'+esc(v.unit)+'</small>':''):'';
    const tag=v?'span':'strong';
    const flag=grade?'<'+tag+' class="pose-indicator-grade" data-rating-scope="'+id+'" data-tone="'+gradeTone(grade)+'">'+esc(grade)+'</'+tag+'>':'';
    return '<div class="pose-result-field '+(risk?'risk':'dimension')+'" data-field="'+id+'" style="--y:'+top+'px;--offset:'+((valueTop||top+14)-top)+'px"><dt>'+dt(id,v||{})+'</dt><dd>'+number+flag+'</dd></div>';
  }
  const photo=record.sample && available;
  const grid=img('ar-grid.svg','class="pose-result-field-art"');
  const leaders=metrics.filter(([id])=>id===(view==='front'?'waist':'headLength')).concat(risks);
  const guides='<svg class="pose-result-field-art pose-result-guides" viewBox="0 0 360 610" fill="none" aria-hidden="true">'+
     leaders.map(([id])=>'<use data-tone="'+gradeTone(indicators.get(id)?.grade||'')+'" href="'+figure+view+'-lines.svg#'+id+'"></use>').join('')+'</svg>';
  const subject=photo?img('zero-'+view+'.png','class="pose-result-specimen"')+
     (state.faceHidden?'<i class="pose-result-mask" aria-label="Face hidden"></i>':'')+
     img(view+'-joints.svg','class="pose-result-field-art"')+guides:'';
  const ruler='<div class="pose-result-ruler" aria-hidden="true"><span>cm</span>'+Array.from({length:10},(_,i)=>'<b style="top:'+Math.round(21+i*38.4)+'px">'+(180-i*20)+'</b>').join('')+'</div>';
  screen.replaceChildren();screen.classList.add('pose-result');screen.dataset.view=view;
  screen.innerHTML='<div class="pose-result-canvas">'+grid+ruler+subject+
    '<h1>'+(view==='front'?'Front':'Side')+' results</h1>'+
    (available?(risks.length?'<h2 class="risk">'+(risks.some(([id])=>indicators.get(id).reading)?'Posture indicators':'Posture risk')+'</h2>':'')+(metrics.length?'<h2 class="dimension">Dimensions</h2>':'')+'<dl>'+risks.map(f=>entry(f,true)).join('')+metrics.map(f=>entry(f,false)).join('')+'</dl>':
     '<p class="pose-result-unavailable">'+(view==='front'?'Front':'Side')+' view not captured</p>')+'</div>';
  if(privacy && photo)screen.append(privacy);
  const tabs=['front','side'].map(v=>'<button type="button" data-action="view" aria-pressed="'+(view===v)+'" aria-label="'+(v==='front'?'Front':'Side')+' view" data-payload="'+esc(JSON.stringify({view:v}))+'">'+(v==='front'?'Front':'Side')+'</button>').join('');
  const retake=state.selectedHistory?'':'<button type="button" class="pose-result-retake" data-action="retest" aria-label="Retake '+view+' view" data-payload="'+esc(JSON.stringify({id:'posture',view,returnRoute:'result/posture'}))+'">'+img('camera.svg')+'<span>Retake</span></button>';
  screen.insertAdjacentHTML('beforeend','<template class="pose-result-navigation"><div class="pose-result-bottom">'+retake+'<div class="pose-result-tabs" role="group" aria-label="Result view">'+tabs+'</div></div></template>');
  return doc.innerHTML;
}
function mountReport(device,state){
  const screen=device.querySelector('.pose-result'),navigation=screen?.querySelector('.pose-result-navigation');
  if(!navigation)return false;
  const bottom=device.querySelector('.device-bottom'),header=device.querySelector('.gn-header');
  if(!bottom||!header)return false;
  if(state.selectedHistory && !header.classList.contains('gn-project-header')){
    header.classList.add('gn-project-header');
    header.innerHTML='<div class="gn-header-native"><button type="button" class="gn-service gn-project-home" data-action="return-history" aria-label="Return to session"><img src="assets/chrome-v04/home.svg" width="16" height="16" alt=""></button><div class="gn-logo"></div><button type="button" class="gn-service gn-project-exit"></button></div>';
  }
  const continuation=bottom.querySelector('button.primary:not([data-action="retest"]):not([disabled])');
  const right=header.querySelector('.gn-project-exit');
  if(right){
    const action=state.selectedHistory?'navigate':state.scopeMode==='free'?'project-home':continuation?.dataset.action;
    right.classList.add('pose-result-next');
    if(action){right.dataset.action=action;right.dataset.payload=state.selectedHistory?JSON.stringify({page:'history-record'}):action==='project-home'?'{}':continuation.dataset.payload||'{}';}
    right.setAttribute('aria-label',state.selectedHistory?'Back to record':action?'Continue':'End session');
    right.title=right.getAttribute('aria-label');
    right.innerHTML=img('next.svg','width="16" height="16"');
  }
  const center=header.querySelector('.gn-logo');if(center)center.textContent='Body dimensions & posture';
  device.classList.add('pose-report-device');
  bottom.replaceChildren(navigation.content.cloneNode(true));navigation.remove();
  return true;
}
export function installPosture({state,redraw,engine}) {
  let dispatchingExit=false;
  document.addEventListener('click',e=>{
    if(dispatchingExit || parent===window)return;
    const control=e.target.closest?.('button[data-action]');
    const screen=control?.closest('.device')?.querySelector('.pose-result');
    if(!screen || control.disabled || !['retest','project-home'].includes(control.dataset.action))return;
    const perform=()=>{
      if(!control.isConnected || control.disabled)return false;
      dispatchingExit=true;
      try{control.click();return true;}finally{dispatchingExit=false;}
    };
    const accepted=!parent.dispatchEvent(new parent.CustomEvent('posture-result-action',{
      cancelable:true,detail:{action:control.dataset.action,view:screen.dataset.view,perform}
    }));
    if(accepted){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  const original=window.ANOVATOR_POSTURE_UI.render;
  window.ANOVATOR_POSTURE_UI.render=function(s,kind,c){
    const html=original(s,kind,c);
    return (kind==='result' || kind==='detail') && c.record?renderReport(html,s,c.record,c.esc):html;
  };
  let active=null;
  function begin(id=crypto.randomUUID()){
    const s=state();
    if(!s?.user || s.privacyLocked || !s.consent || s.route!=='prepare/posture' || s.acq || s.stop || s.assessmentClosing)return null;
    const run={id,side:s.retakeView||null};
    active={session:s,owner:s.user,revision:s.results.posture?.revision,...run};return run;
  }
  function commit(id,views,observed){
    const run=active,s=state();
    if(!run || run.id!==id || run.session!==s || run.owner!==s?.user || s.privacyLocked||!s.consent||s.acq||s.stop||s.assessmentClosing||
       s.route!=='prepare/posture' || s.results.posture?.revision!==run.revision || (s.retakeView||null)!==run.side)return null;
    const expected=run.side?[run.side==='side'?'left':'front']:['front','left','back','right'];
    if(!Array.isArray(views) || expected.length!==views.length || expected.some((v,i)=>v!==views[i]))return null;
    const prior=s.results.posture;
    const measured=observed?mergeObserved(prior,observed,run.side,s.user.id):null;
    if((observed&&!measured) || (run.side && prior && !prior.sample && !measured))return null;
    // Only the complete set of receipts (or the selected retake) is committed.
    // Use the G01 acquisition, attempt, history and navigation lifecycle.
    active=null;
    engine.dispatch(s,'start-measure',{id:'posture',view:run.side,postureDetection:true});
    const a=s.acq;if(a?.testId!=='posture')return null;
    for(const i of a.sequence){
      if(s.acq!==a || a.step!==i)break;
      const packet={acqId:a.id,participantId:s.user.id,view:a.pose.view};
      if(a.pose.waiting)engine.dispatch(s,'posture-start-view',{});
      if(a.pose.detecting)engine.dispatch(s,'posture-detected',packet);
      engine.dispatch(s,'advance',{acqId:a.id});
    }
    const rec=s.results.posture;
    if(!rec || s.acq || rec.revision===run.revision || rec.participantId!==s.user.id)return null;
    const directions={...prior?.postureReport?.directions};
    for(const view of views)directions[view]={revision:rec.revision,at:rec.at};
    const report={version:'front-side',directions,fields:measured??(rec.partial?[]:exampleFields())};
    if(measured){rec.sample=false;rec.values=structuredClone(measured);}
    rec.postureReport=report;rec.acqId=a.id;
    if(report.fields.length){
      const canonical=new Map(report.fields.map(v=>[v.id,v]));
      rec.values=rec.values.filter(v=>!canonical.has(v.id)).concat(report.fields.map(v=>({...v})));
    }
    const attempt=s.attempts.posture.at(-1);
    Object.assign(attempt,{sample:rec.sample,participantId:rec.participantId,acqId:a.id,values:structuredClone(rec.values),postureReport:structuredClone(report)});
    redraw();return {revision:rec.revision,acqId:a.id,views};
  }
  return {begin,commit,ratings,overview,mountReport,cancel(){active=null;}};
}
