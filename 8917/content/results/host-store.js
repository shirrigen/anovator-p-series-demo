import '../oxygen/result-data.js';

// Overlay measurements publish into the same per-tab session used by the
// native project grid, report generator and end-session confirmation.
const projects = new Set(['shoulder','pushups','jump','lung','bp','oxygen','grip','agility','balance']);
const shoulderFields = [
  ['left','side','la','Left side raise'], ['left','forward','lf','Left forward raise'],
  ['right','side','ra','Right side raise'], ['right','forward','rf','Right forward raise'],
];
const copy = value => structuredClone(value);
const fields = record => (record?.values || []).filter(v =>
  typeof v.id === 'string' && !v.pending && typeof v.value === 'number' && Number.isFinite(v.value));

function shoulderAngles(record, previous) {
  const sides = {left:{},right:{}}, values = [];
  const observedSides=new Set();
  for (const [side,motion,id,label] of shoulderFields) {
    const angle = item => {
      const raw = item?.sides?.[side]?.[motion] ?? item?.values?.find(v=>v.id===id&&!v.pending)?.value;
      if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
      const n = Number(raw);
      return Number.isFinite(n) && n>=0 && n<=180 ? n : null;
    };
    const incoming = angle(record);
    if (incoming!==null) observedSides.add(side);
    const value = incoming ?? angle(previous);
    if (value===null) continue;
    sides[side][motion] = value;
    values.push({id,label,value,unit:'°'});
  }
  const ratings={};
  for(const side of ['left','right']){
    if(Object.keys(sides[side]).length!==2)continue;
    const grade=record.ratings?.[side] ?? (observedSides.has(side)?null:previous?.ratings?.[side]);
    if(typeof grade==='string' && grade.trim())ratings[side]=grade.trim().slice(0,60);
  }
  return observedSides.size ? {sides,values,ratings,partial:values.length<4} : null;
}

function gripReadings(record,previous) {
  const readings = ['left','right'], values=[], ratings={};
  const incoming=fields(record).filter(row=>readings.includes(row.id) && row.value>0);
  if(!incoming.length)return null;
  for(const side of readings){
    const fresh=incoming.find(v=>v.id===side);
    const row=fresh || fields(previous).find(v=>v.id===side && v.value>0);
    if(!row)continue;
    values.push({id:side,label:side==='left'?'Left hand':'Right hand',value:row.value,unit:'kg'});
    const rating=(fresh?record:previous)?.ratings?.[side] ?? row.rating;
    if(typeof rating==='string' && rating.trim())ratings[side]=rating.trim().slice(0,60);
  }
  const order=[...(previous?.handOrder || fields(previous).map(v=>v.id)),...(record.handOrder || incoming.map(v=>v.id))];
  return {values,ratings,handOrder:[...new Set(order.filter(s=>readings.includes(s)))],partial:values.length<2};
}

export function makeSceneRecordStore({state,act,engine,scenario}) {
  const tokens = new WeakMap(), currentTokens = new Map();
  const seedBatch = {};
  const available = s => s?.user?.id!=null && s.consent && !s.privacyLocked && !s.selectedHistory;
  function owned(s,id) {
    const item = s?.results?.[id];
    return available(s) && projects.has(id) && !item?.needsReview && item?.participantId===s.user.id ? item : null;
  }
  function get(id) {
    const item = owned(state(),id);
    if (!item) return null;
    const snapshot=copy(item);
    // Older device records carry la/lf/ra/rf fields without a sides object.
    if(id==='shoulder')snapshot.sides=shoulderAngles(item)?.sides ?? {left:{},right:{}};
    return snapshot;
  }
  function begin(id) {
    const s = state();
    if (!available(s) || !projects.has(id) || !engine.allowed(s,id) || s.assessmentClosing) return null;
    const token = {};
    tokens.set(token,{state:s,owner:s.user,id,baseRevision:owned(s,id)?.revision});
    currentTokens.set(id,token);
    return token;
  }
  function save(id,record,options={}) {
    const s = state();
    if (!available(s) || !projects.has(id) || !engine.allowed(s,id) || s.assessmentClosing || s.stop ||
        (s.acq && s.acq.testId!==id) || !record || (record.testId && record.testId!==id) ||
        (record.participantId!=null && record.participantId!==s.user.id)) return null;
    const token = tokens.has(options) ? options : options?.token;
    const run = token && tokens.get(token);
    if (token && (!run || currentTokens.get(id)!==token || run.state!==s || run.owner!==s.user || run.id!==id)) return null;
    const previous = owned(s,id);
    if (run && previous?.revision !== (run.revision ?? run.baseRevision)) return null;
    const observed = id==='shoulder' ? shoulderAngles(record,previous) :
      id==='grip' ? gripReadings(record,previous) : {values:copy(fields(record)),partial:false};
    if (!observed?.values.length) return null;
    if (typeof record.rating==='string' && record.rating.trim())observed.rating=record.rating.trim().slice(0,60);
    if (['low','high','normal'].includes(record.overviewFlag))observed.overviewFlag=record.overviewFlag;
    if(id==='oxygen'){
      const oxygen=observed.values.find(v=>v.id==='spo2')?.value,pulse=observed.values.find(v=>v.id==='pulse')?.value;
      if(!(oxygen>0 && oxygen<=100 && pulse>0))return null;
      const data=globalThis.OxygenResultData.read(record);
      observed.pulseTrend=data.trend;
      observed.exerciseReference={...data.reference,legacyZone:data.legacyZone};
    }
    if(id==='grip' && ['left','right'].includes(record.hand))observed.hand=record.hand;
    if(id==='agility' && Array.isArray(record.trials))observed.trials=record.trials.filter(t=>['left','right'].includes(t?.hand) && ['response','release','movement'].every(k=>Number.isFinite(t[k]) && t[k]>=0)).slice(0,20).map(({hand,response,release,movement})=>({hand,response,release,movement}));
    if (id==='lung') {
      const ml=observed.values.find(v=>v.id==='capacity')?.value;
      if(!Number.isFinite(ml) || ml<=0)return null;
      // A device assessment belongs to this receipt. A new ungraded result clears the previous grade.
      observed.rating=typeof record.rating==='string' && record.rating.trim()
        ? record.rating.trim().slice(0,60) : null;
      observed.samples=Array.isArray(record.samples) ? record.samples.filter(p=>
        Number.isFinite(p?.t) && p.t>=0 && Number.isFinite(p.ml) && p.ml>=0).map(({t,ml})=>({t,ml})).slice(0,128) : [];
    }
    if (id==='pushups' && Array.isArray(record.samples)) {
      observed.samples = record.samples.filter(p=>Number.isFinite(p?.t) && ['total','left','right'].some(k=>Number.isFinite(p[k])))
        .map(p=>Object.fromEntries(['t','total','left','right'].filter(k=>Number.isFinite(p[k])).map(k=>[k,p[k]])));
    }
    const signature = JSON.stringify(observed);
    if (run && run.signature===signature && previous?.revision===run.revision) return copy(previous);
    const at = new Date().toISOString();
    const attempts = s.attempts[id] ??= [];
    const attempt = run?.attempt ?? {number:attempts.length+1};
    if (!run?.attempt) attempts.push(attempt);
    const observedSource={grip:'grip-device',agility:'8916-touch-review',pushups:'capture-events',jump:'capture-events',lung:'spirometer-receipt'};
    const recordedInput=Object.hasOwn(observedSource,id) && (record.sample===false || observedSource[id]===record.source);
    const sample=!(recordedInput || (id==='oxygen' && record.source==='oximeter-receipt') || (id==='bp' && record.source==='bp-device'));
    Object.assign(attempt,{at,values:copy(observed.values),sample,quality:'valid',participantId:s.user.id});
    if(id==='shoulder' || id==='grip')attempt.ratings=copy(observed.ratings);
    if(observed.rating)attempt.rating=observed.rating;else delete attempt.rating;
    if(observed.overviewFlag)attempt.overviewFlag=observed.overviewFlag;else delete attempt.overviewFlag;
    if(id==='oxygen')Object.assign(attempt,{pulseTrend:copy(observed.pulseTrend),exerciseReference:copy(observed.exerciseReference)});
    const item = {...observed,testId:id,source:record.source || 'scene-review-simulation',participantId:s.user.id,
      at,revision:++s.revision,attempt:attempt.number,sample,priorRevision:previous?.revision ?? null};
    if (options===seedBatch) {
      item.example = true;
      attempt.example = true;
    }
    if (run) Object.assign(run,{attempt,signature,revision:item.revision});
    s.results[id] = item;
    s.status[id] = item.partial ? 'partial' : 'done';
    if (options!==seedBatch) s.completedResultRevision = item.revision;
    if (!item.partial) s.skipped = s.skipped.filter(project=>project!==id);
    if (s.report && !s.report.historyId) s.report.stale = true;
    if (s.reports?.current) s.reports.current.stale = true;
    s.events.push({at,event:options===seedBatch?'评审示例':recordedInput?'已收到测量结果':'有效结果模拟',detail:id+' / v'+item.revision});
    if (s.events.length>120) s.events.shift();
    // Refresh the current device view, including its persistence and home adapter.
    if (options!==seedBatch) act('tab',{id:'experience'});
    return copy(item);
  }
  function ensureExamples(records) {
    const s = state();
    if (scenario!=='grid-review' || !available(s) || s.user.id!=='DEMO-001' ||
        s.acq || s.stop || s.assessmentClosing || s.report?.saved) return [];
    const missing = [...projects].filter(id=>!s.results[id] && records?.[id]);
    // Only loadHomeScenario('grid') writes this pair of explicit flags onto the
    // original six demo receipts. A participant can reuse the demo ID after exit.
    const original = ['body','bp','oxygen','posture','grip','agility'];
    const oxygen=s.results.oxygen;
    const previousGrid=oxygen?.overviewFlag==='low' && !oxygen.source;
    const currentGrid=oxygen?.source==='8916-oxygen-grid-example';
    const bp=s.results.bp;
    const originalPressure=bp?.overviewFlag==='high'&&!bp.source || bp?.source==='8917-pressure-grid-example';
    if (!originalPressure || !(previousGrid||currentGrid) ||
        !original.every(id=>s.results[id]?.participantId===s.user.id && s.results[id].sample)) return [];
    const added = missing.filter(id=>save(id,records[id],seedBatch));
    for(const [id,legacySources] of [['balance',['8916-balance-grid-example','8917-balance-M-BA07']],['shoulder',['P-1128-557-4700']]]){
      const item=s.results[id],attempts=s.attempts[id],sample=records[id];
      if(!sample || !legacySources.includes(item?.source) || !item.example || !item.sample || item.participantId!==s.user.id ||
         item.attempt!==1 || item.priorRevision || attempts?.length!==1 || !attempts[0].example || s.reports?.current)continue;
      const details=id==='shoulder'?shoulderAngles(sample):{rating:sample.rating,values:sample.values};
      Object.assign(item,copy(details),{source:sample.source});
      Object.assign(attempts[0],copy(details));
      added.push(id);
    }
    for(const id of ['agility','grip','pushups','lung']){
      const item=s.results[id],attempts=s.attempts[id],detail=records[id];
      if(!detail || !item?.sample || item.participantId!==s.user.id || item.attempt!==1 ||
          attempts?.length!==1 || attempts[0].acqId!==item.acqId || s.reports?.current || item.priorRevision)continue;
      const originalGridValues=id==='grip'?{left:28.4,right:27.1}:id==='agility'?{reaction:534,count:5}:null;
      const gridSeed=originalGridValues ? !item.source && !item.acqId &&
        Object.entries(originalGridValues).every(([key,value])=>item.values.some(row=>row.id===key && row.value===value)) :
        item.example && attempts[0].example && (id==='pushups'?item.source==='8915-review-simulation':item.source==='s02-simulated-breath');
      if(!gridSeed)continue;
      const extra={source:detail.source,values:detail.values};
      if(id==='grip')extra.ratings=detail.ratings;else extra.rating=detail.rating??null;
      if(detail.trials){extra.trials=detail.trials;extra.screen={...item.screen,times:detail.trials.map(trial=>trial.response)};}
      if(detail.samples)extra.samples=detail.samples;
      if(Object.entries(extra).every(([key,value])=>JSON.stringify(item[key])===JSON.stringify(value)))continue;
      Object.assign(item,copy(extra));
      Object.assign(attempts[0],copy(extra));
      added.push(id);
    }
    // Migrate only the unretaken, unsaved artificial grid seed. Retests, imported
    // records and actual session receipts keep the details they owned at capture.
    for(const [id,item] of [['bp',bp],['oxygen',oxygen]]){
      const sample=records?.[id],attempts=s.attempts[id];
      if(!sample?.rating || item.attempt!==1 || !item.acqId || attempts?.length!==1 ||
         attempts[0].acqId!==item.acqId || item.priorRevision || s.reports?.current)continue;
      const sampleFields=id==='oxygen'?['spo2','pulse']:['systolic','diastolic'];
      if(item.rating===sample.rating && item.overviewFlag===sample.rating.toLowerCase() &&
        sampleFields.every(key=>item.values?.some(v=>v.id===key && v.value===sample[key])) &&
        (id!=='oxygen'||item.exerciseReference&&item.pulseTrend?.length))continue;
      const values=item.values.map(v=>Object.hasOwn(sample,v.id)?{...v,value:sample[v.id]}:v);
      const detail={values,rating:sample.rating,overviewFlag:sample.rating.toLowerCase()};
      if(id==='oxygen'){
        const data=globalThis.OxygenResultData;
        Object.assign(detail,{source:'8916-oxygen-grid-example',exampleDetail:true,exerciseReference:{...data.reference},pulseTrend:data.exampleTrend()});
      }else detail.source='8917-pressure-grid-example';
      Object.assign(item,detail);
      Object.assign(attempts[0],copy(detail));
      added.push(id);
    }
    if (added.length) act('tab',{id:'experience'});
    return added;
  }
  function end() {
    const s = state();
    if (!available(s) || s.acq || s.stop) return false;
    act('project-end',{},document.querySelector('.device [data-action="project-end"]'));
    return !!document.querySelector('dialog.assessment-end-dialog[open]');
  }
  function next(id) {
    const s = state();
    return available(s) && s.scopeMode!=='free' ? engine.nextAfter(s,id) : null;
  }
  function spirometerConnection(){
    const s=state();
    const connected=available(s) ? s.settings?.peripherals?.spirometer : null;
    return typeof connected==='boolean' ? connected : null;
  }
  function checkSpirometer(){
    const s=state();
    if(!available(s) || s.acq || s.stop || s.assessmentClosing || !engine.allowed(s,'lung') || spirometerConnection()===true)return false;
    if(s.route==='home')act(owned(s,'lung')?'retest':'open-test',{id:'lung',returnRoute:'home'});
    if(s.pendingTest!=='lung' || !['prerequisites','prepare/lung'].includes(s.route))return false;
    act('check-connection');
    return s.route==='peripherals' && s.connectionTask?.device==='spirometer';
  }
  function connectPeripheral(id,key){
    const s=state();
    if(!available(s)||s.acq||s.stop||s.assessmentClosing||!engine.allowed(s,id)||({bp:'cuff',oxygen:'oximeter',grip:'dynamometer',lung:'spirometer'})[id]!==key)return false;
    // The preview's owner action updates the same per-session connection flag
    // that the device settings and acquisition gate both read.
    act('connect',{id:key,value:true});
    return s.settings.peripherals[key]===true;
  }
  return {get,begin,save,ensureExamples,end,next,spirometerConnection,checkSpirometer,connectPeripheral};
}
