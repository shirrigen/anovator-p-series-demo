(() => {
  'use strict';
  const headerModule=import('./project-header.js');
  const base = '/anovator-p-series-demo/8917/content/results/';
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = base + 'sports.css';
  document.head.append(style);

  const make = (tag, cls, value) => {
    const result = document.createElement(tag);
    if (cls) result.className = cls;
    if (value !== undefined) result.textContent = value;
    return result;
  };
  const number = new Intl.NumberFormat('en-US', {maximumFractionDigits:2});
  const clamp = value => Math.min(1, Math.max(0, value));
  const clock = t => Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const field = (id,label,value,unit='') => ({id,label,value,unit});
  const forceSteps = [[0,214,217],[.19,208,212],[.40,227,231],[.56,233,237],[.69,240,246],[.87,220,224],[1,214,217]];
  const pushDuration = 10;
  const demonstrationCycle = 2.48;
  const demonstrationReps = 4;
  function samplePush(t) {
    const pose = t>=demonstrationReps*demonstrationCycle?1:(t/demonstrationCycle)%1;
    const i = Math.max(1,forceSteps.findIndex(k=>k[0]>=pose));
    const a=forceSteps[i-1], b=forceSteps[i], k=clamp((pose-a[0])/(b[0]-a[0]));
    const left=Math.round(a[1]+k*(b[1]-a[1])), right=Math.round(a[2]+k*(b[2]-a[2]));
    return {t,left,right,total:left+right,pose};
  }
  function pushRecord(count,attempts,samples,preview){
    const values=[field('reps','Valid reps',count),field('duration','Duration',pushDuration,'s')];
    if(attempts!=null)values.push(field('totalReps','Total reps',attempts));
    if(preview)values.push(field('strengthScore','Strength assessment',42,'pts'));
    for(const [key,id,label] of [['left','leftForce','Left'],['right','rightForce','Right'],['total','combinedForce','Final combined']]){
      const last=samples.findLast(sample=>Number.isFinite(sample[key]));
      if(last)values.push(field(id,label,last[key],'N'));
    }
    return {testId:'pushups',source:preview?'8917-pushups-poor-example':'capture-events',values,
      ...(preview?{rating:'Poor'}:{}),samples:samples.map(({t,total,left,right})=>({t,total,left,right}))};
  }
  const examples = {
    pushups:pushRecord(demonstrationReps,demonstrationReps,Array.from({length:201},(_,i)=>samplePush(i/20)),true),
    jump:{testId:'jump',source:'leg-power-motion-v04-preview',values:[
      field('jumpHeight','Jump height',23,'cm'),field('peakPower','Peak power',2600,'W'),
      {...field('relativePower','Relative power',36,'W/kg'),stars:2},
      {...field('absoluteStrength','Absolute strength',112,'kg'),stars:1}
    ]}
  };
  // LP04–LP06 Motion v04, measured on the matching 30 fps camera clip.
  const jumpCues = {
    position:{at:.64,event:'position-ready'},
    go:{at:1.82,event:'takeoff'},
    airborne:{at:2.40,event:'landed'},
    landing:{at:2.48,event:'landing-valid'},
    release:{at:2.48,event:'saved'}
  };
  const simulatedArrivalSeconds=.95;
  function read(record,id){
    return record?.values?.find(v=>v.id===id && !v.pending && Number.isFinite(v.value));
  }
  function reading(label,metric,format=number.format) {
    const group=make('div','rs-sport-reading'), caption=make('span','rs-sport-label',label);
    const line=make('div','rs-sport-value');
    if(metric) {
      group.dataset.field=metric.id;
      line.append(make('strong','',format(metric.value)));
      if(metric.unit && format!==clock)line.append(make('small','',metric.unit));
      if(Number.isInteger(metric.stars)&&metric.stars>0&&metric.stars<=5) {
        const stars=make('small','rs-sport-stars','★'.repeat(metric.stars));
        stars.setAttribute('aria-label',metric.stars+' stars');
        caption.append(stars);
      }
    } else line.append(make('span','rs-sport-missing','Not recorded'));
    group.append(caption,line);
    return group;
  }
  function svgNode(tag,attrs,text){
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function curve(samples) {
    const graph=svgNode('svg',{viewBox:'0 0 312 69',role:'img','aria-label':'Combined force over time in newtons',class:'rs-sport-curve'});
    const points=samples.filter(s=>Number.isFinite(s.t)&&Number.isFinite(s.total));
    const end=Math.max(10,points.at(-1)?.t||0),start=end-10;
    const max=points.reduce((n,p)=>Math.max(n,p.total),0);
    const hi=Math.max(600,Math.ceil(max/100)*100);
    const x=t=>25+283*(t-start)/(end-start),y=v=>49-43*v/hi;
    for(const v of [0,hi/2,hi]){
      graph.append(svgNode('path',{d:'M25 '+y(v)+'H308',class:'rs-chart-rule'}),svgNode('text',{x:19,y:y(v)+3,'text-anchor':'end'},number.format(v)));
    }
    graph.append(svgNode('text',{x:25,y:65},number.format(start)+' s'),svgNode('text',{x:308,y:65,'text-anchor':'end'},number.format(end)+' s'));
    const trace=svgNode('path',{class:'rs-chart-trace'});
    graph.append(trace);
    function draw(data){trace.setAttribute('d',data.filter(s=>s.t>=start && Number.isFinite(s.total)).map((s,i)=>(i?'L':'M')+x(s.t).toFixed(1)+' '+y(s.total).toFixed(1)).join(' '));}
    draw(points);
    return {graph,draw};
  }
  function forceChartScale(min,max,baseStep,divisions){
    const lower=Math.min(0,min),upper=Math.max(baseStep*divisions,max);
    const needed=(upper-lower)/divisions;
    const decade=10**Math.floor(Math.log10(needed));
    const step=[1,2,2.5,5,10].map(n=>n*decade).find(n=>n>=needed);
    const first=Math.floor(lower/step),last=Math.ceil(upper/step);
    return {min:first*step,max:last*step,ticks:Array.from({length:last-first+1},(_,i)=>(first+i)*step)};
  }
  function forceResultChart(samples,duration){
    const plot=make('figure','rs-result-chart'),caption=make('figcaption','');
    caption.append(make('strong','','Combined force over time'));
    plot.append(caption);
    const points=(samples||[]).filter(p=>Number.isFinite(p?.t)&&Number.isFinite(p?.total)).sort((a,b)=>a.t-b.t);
    if(!points.length){
      plot.append(make('div','rs-sport-missing','Force trace not recorded'));
      return plot;
    }
    const first=points[0],last=points.at(-1);
    const low=points.reduce((v,p)=>Math.min(v,p.total),first.total);
    const high=points.reduce((v,p)=>Math.max(v,p.total),first.total);
    const range=(low===high?number.format(low):number.format(low)+'–'+number.format(high))+' N';
    caption.append(make('span','rs-force-domain',range));
    const time=forceChartScale(first.t,Math.max(last.t,duration||0),1,10);
    const force=forceChartScale(low,high,200,6);
    const graph=svgNode('svg',{viewBox:'0 0 312 140',role:'img',class:'rs-sport-curve rs-force-grid',
      'aria-label':'Combined force from '+number.format(first.t)+' to '+number.format(last.t)+' seconds, '+range});
    const left=37,right=297,top=16,bottom=112;
    const x=t=>left+(right-left)*(t-time.min)/(time.max-time.min);
    const y=v=>bottom-(bottom-top)*(v-force.min)/(force.max-force.min);
    const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
    const tickText=v=>Math.abs(v)<10000?String(v):compact.format(v);
    graph.append(svgNode('text',{x:0,y:10,class:'rs-axis-title'},'Unit/N'));
    for(const v of force.ticks){
      const pos=y(v);
      graph.append(svgNode('path',{d:'M'+left+' '+pos+'H'+right,class:'rs-force-gridline'}),
        svgNode('text',{x:left-6,y:pos+3.5,'text-anchor':'end','data-force-tick':v},tickText(v)));
    }
    for(const t of time.ticks){
      const pos=x(t);
      graph.append(svgNode('path',{d:'M'+pos+' '+top+'V'+bottom,class:'rs-force-gridline'}),
        svgNode('text',{x:pos,y:bottom+13,'text-anchor':'middle','data-time-tick':t},tickText(t)));
    }
    graph.append(svgNode('text',{x:(left+right)/2,y:138,'text-anchor':'middle',class:'rs-axis-title'},'Time/s'),
      svgNode('rect',{x:left,y:top,width:right-left,height:bottom-top,class:'rs-force-frame'}));
    const line=points.map((p,i)=>(i?'L':'M')+x(p.t).toFixed(2)+' '+y(p.total).toFixed(2)).join(' ');
    graph.append(svgNode('path',{d:line,class:'rs-chart-trace'}),
      svgNode('circle',{cx:x(last.t),cy:y(last.total),r:3,class:'rs-chart-end'}));
    plot.append(graph);
    return plot;
  }
  function pushups(record,container){
    const observed=record?.source==='capture-events';
    const plot=!observed||record.samples?.some(p=>Number.isFinite(p?.total))?forceResultChart(record?.samples,read(record,'duration')?.value):null;
    const count=reading('Valid reps',read(record,'reps')),duration=reading('Duration',read(record,'duration'),clock);
    const force=(label,id)=>!observed||read(record,id)?reading(label,read(record,id)):null;
    const left=force('Left hand','leftForce'),right=force('Right hand','rightForce'),combined=force('Final combined','combinedForce');
    if(!window.SpecialtyContinuity || new URLSearchParams(location.search).get('results')!=='scene'){
      const hero=make('div','rs-result-hero'),forces=make('div','rs-result-forces');
      hero.append(count,duration);forces.append(...[left,right,combined].filter(Boolean));
      container.replaceChildren(...[hero,forces.childElementCount&&forces,plot].filter(Boolean));return;
    }
    const summary=make('div','rs-push-summary'),context=make('div','rs-push-context');
    summary.append(count);
    const score=read(record,'strengthScore'),grade=window.ResultRating.read('pushups',record)[0];
    if(score || grade){
      const assessment=reading('Strength assessment',score),line=assessment.querySelector('.rs-sport-value');
      if(!score)line.replaceChildren();
      if(grade)line.append(window.ResultRating.token(grade));
      summary.append(assessment);
    }
    const attempts=read(record,'totalReps');
    if(attempts)context.append(reading('Total reps',attempts));
    if(read(record,'duration'))context.append(duration);
    const forces=make('div','rs-push-forces'),hands=make('div','rs-push-hands');
    hands.append(...[left,right].filter(Boolean));
    forces.append(...[combined,hands.childElementCount&&hands].filter(Boolean));
    container.replaceChildren(...[summary,context,forces.childElementCount&&forces,plot].filter(Boolean));
  }
  function jump(record,container){
    const hero=make('div','rs-result-hero');
    hero.append(reading('Jump height',read(record,'jumpHeight')));
    const row=make('div','rs-result-specs');
    for(const [id,label] of [['peakPower','Peak power'],['relativePower','Relative power'],['absoluteStrength','Absolute strength']]){
      row.append(reading(label,read(record,id)));
    }
    container.replaceChildren(hero,row);
  }

  function control(text,act,cls) {
    const btn=make('button',cls,text);
    btn.type='button';
    btn.addEventListener('click',act);
    return btn;
  }
  let active=null;
  function close(){
    if(!active)return;
    const {panel,frame,retireTimer,completionTimer}=active;
    active.releasePush?.();
    active=null;
    cancelAnimationFrame(frame);
    clearTimeout(retireTimer);
    clearTimeout(completionTimer);
    panel.querySelector('video')?.pause();
    panel.remove();
  }
  function start(id,options) {
    if(!['pushups','jump'].includes(id))return false;
    close();
    const {device,stage,onComplete,onHome,onExit}=options;
    const isPush=id==='pushups', prepared=options.prepared===true, panel=make('section','rs-sport-capture');
    panel.toggleAttribute('data-unified',prepared);
    panel.dataset.sport=id;
    panel.dataset.step=isPush?'ready':'empty';
    panel.tabIndex=-1;
    const session={panel,frame:0};
    active=session;
    const head=document.createComment('Project navigation');
    function mountHeader(){
      if(active!==session)return;
      head.replaceWith(window.createProjectHeader({
        title:isPush?'Push-ups':'Leg power',
        onHome:()=>{close();onHome?.();},
        onNext:options.onNext||options.onEnd||leave,
        nextLabel:options.nextLabel||(options.onEnd?'End session':'Exit measurement')
      }));
    }
    const foot=make('footer','rs-capture-footer');
    const main=make('section','rs-capture-main');
    const status=make('h1','rs-capture-status',isPush?(prepared?'Measuring':'Ready to measure'):'Step into the ring');
    status.setAttribute('role','status');
    panel.append(head,main,status,foot);
    const leave=()=>{close();(onExit||onHome)?.();};
    if(window.createProjectHeader)mountHeader();else headerModule.then(mountHeader);
    const begin=isPush&&!prepared?control('Start',beginAttempt):null;
    if(begin)foot.append(control('Exit',leave),begin);
    else foot.hidden=true;
    device.append(panel);
    panel.focus({preventScroll:true});
    const shot=isPush?stage?.pushups:null;
    const tally=make('div','rs-capture-tally');
    const forces=make('div','rs-capture-forces');
    const traceHost=make('div','rs-capture-chart');
    const plot=isPush?curve([]):null;
    let repsText,timeText,leftText,rightText,totalText,feed,feedVideo;
    let jumpEngine,jumpAttempt,jumpMetrics,jumpCaption,jumpEmpty;
    let waitingTime=0;
    const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(isPush){
      function liveItem(target,label,unit){
        const metric=reading(label,field('',label,0,unit));
        const val=metric.querySelector('strong');
        val.textContent='–';
        target.append(metric);
        return val;
      }
      repsText=liveItem(tally,'Valid reps','');
      timeText=liveItem(tally,'Time left','');
      leftText=liveItem(forces,'Left hand','N');
      rightText=liveItem(forces,'Right hand','N');
      totalText=liveItem(prepared?forces:traceHost,prepared?'Combined':'Combined force','N');
      if(prepared)traceHost.append(make('p','rs-curve-caption','Combined force over time (N)'));
      traceHost.append(plot.graph);
      main.append(tally,forces,traceHost);
      if(shot) {
        if(begin)begin.disabled=true;
        Promise.resolve(shot.view(true)).then(()=>{
          if(active!==session)return;
          shot.sample(1);
          if(begin)begin.disabled=false;
          else beginAttempt();
        });
      } else if(prepared)beginAttempt();
    } else {
      session.external=new URLSearchParams(location.search).get('camera')==='manual';
      jumpEmpty=make('img','rs-jump-empty');
      jumpEmpty.src=base+'jump-camera/empty-ring.svg';jumpEmpty.alt='';
      feed=make('img','rs-jump-feed');feed.src=base+'jump-camera/position.png';feed.alt='Camera positioning area';
      feed.hidden=true;
      feedVideo=make('video','rs-jump-feed');feedVideo.preload='auto';feedVideo.muted=true;feedVideo.playsInline=true;
      feedVideo.src=base+'jump-camera/capture-v04.mp4';feedVideo.poster=feed.src;feedVideo.hidden=true;
      jumpCaption=make('p','rs-jump-caption');jumpCaption.hidden=true;
      main.append(jumpEmpty,feed,feedVideo,jumpCaption);
      if(!prepared)main.append(make('p','rs-jump-sim','Simulated camera'));
      openJumpCamera();
    }
    function openJumpCamera(){
      jumpEngine=device.querySelector('#host')?.contentWindow?.ANOVATOR_MOTION_TESTS || window.ANOVATOR_MOTION_TESTS;
      if(jumpEngine){beginAttempt();return;}
      const script=document.createElement('script');
      script.src='/anovator-p-series-demo/8917/device/motion-tests.js';
      function ready(){
        script.remove();
        if(active!==session)return;
        jumpEngine=window.ANOVATOR_MOTION_TESTS;
        if(jumpEngine)beginAttempt();
        else showJumpRecovery('Camera preview unavailable',openJumpCamera);
      }
      script.addEventListener('load',ready,{once:true});
      script.addEventListener('error',ready,{once:true});
      document.head.append(script);
    }
    function finish(record){
      if(active!==session || session.finishing)return;
      session.finishing=true;
      panel.inert=true;
      feedVideo?.pause();
      if(prepared){
        foot.hidden=true;
        if(jumpCaption)jumpCaption.hidden=true;
        panel.dataset.step='complete';
        status.textContent='Measurement complete';
      }
      // Keep the final capture pose and last readings visible while the result is acknowledged.
      const present=async ()=>{
        if(active!==session)return;
        if(device.hasAttribute('data-scene-end')){
          session.completionTimer=setTimeout(present,120);
          return;
        }
        if(device.dataset.phase!=='sport'){close();return;}
        await onComplete?.(record);
        if(active!==session)return;
        if(reduceMotion || device.dataset.phase!=='result'){close();return;}
        panel.dataset.step='handoff';
        session.retireTimer=setTimeout(()=>{if(active===session)close();},330);
      };
      present();
    }
    function setJumpCopy(title,hint=''){
      if(status.textContent===title && jumpCaption.textContent===hint)return;
      status.textContent=title;
      jumpCaption.textContent=hint;
      jumpCaption.hidden=!hint;
      if(!reduceMotion)status.animate([{opacity:.4},{opacity:1}],{duration:140,easing:'ease-out'});
    }
    function showJumpStill(name){
      feedVideo.pause();
      feedVideo.hidden=true;
      feed.src=base+'jump-camera/'+name+'.png';
      feed.hidden=false;
    }
    function showJumpRecovery(title,retry=resetJumpAttempt){
      panel.dataset.step='invalid';
      jumpEmpty.hidden=true;
      showJumpStill('position');
      setJumpCopy(title);
      foot.hidden=false;
      const again=control('Try again',retry);
      foot.replaceChildren(...(prepared?[again]:[control('Exit',leave),again]));
    }
    function playJumpClip(at){
      if(at!==undefined){
        if(feedVideo.error)feedVideo.load();
        feedVideo.currentTime=at;
      }
      feedVideo.hidden=false;
      feed.hidden=true;
      const attempt=jumpAttempt;
      void feedVideo.play().catch(error=>{
        if(error.name==='AbortError'||active!==session||jumpAttempt!==attempt||session.finishing)return;
        if(session.external){showJumpStill('ready');return;}
        showJumpRecovery('Camera preview unavailable');
      });
    }
    function drawJumpPhase(){
      const phase=jumpAttempt.phase;
      jumpEmpty.hidden=true;
      if(phase==='invalid'){
        showJumpRecovery(jumpAttempt.note==='tracking-lost'?'Tracking lost':'Landing not recorded');
        return;
      }
      panel.dataset.step=phase;
      if(phase==='position')setJumpCopy('Checking position','Stand inside the ring.');
      else if(phase==='go')setJumpCopy('Ready to jump','Body detected');
      else setJumpCopy('Measuring');
      // A supplied camera event owns the capture state, including when the feet leave the floor.
      if(session.external){
        if(phase==='airborne')playJumpClip(jumpCues.go.at);
        else showJumpStill({position:'position',go:'ready',landing:'contact',release:'contact'}[phase]);
      }
    }
    function resetJumpAttempt(){
      jumpAttempt=jumpEngine.create('jump');
      jumpMetrics=null;
      waitingTime=0;
      foot.replaceChildren();
      foot.hidden=true;
      panel.dataset.step='empty';
      feedVideo.pause();
      feedVideo.hidden=true;
      feed.hidden=true;
      jumpEmpty.hidden=false;
      setJumpCopy('Step into the ring');
    }
    function seePerson(){
      drawJumpPhase();
      if(!session.external)playJumpClip(0);
    }
    function receiveJump(packet,demo=false){
      if(active!==session||session.finishing||panel.dataset.step==='invalid'||device.hasAttribute('data-scene-end')||
         !jumpAttempt||!packet)return false;
      if(!demo && jumpAttempt.phase==='position'){
        if(packet.event==='person-detected'&&panel.dataset.step==='empty'){
          session.external=true;
          seePerson();
          return true;
        }
        if(packet.event==='tracking-lost'&&panel.dataset.step==='position'){
          session.external=true;
          resetJumpAttempt();
          return true;
        }
      }
      if(!jumpEngine.receive(jumpAttempt,packet))return false;
      if(!demo)session.external=true;
      if(packet.event==='landing-valid'){
        const values=demo?examples.jump.values:packet.values;
        const extras=Array.isArray(values)?values.filter(v=>v&&v.id!=='jumpHeight'&&!v.pending&&Number.isFinite(v.value)):[];
        jumpMetrics=[field('jumpHeight','Jump height',jumpAttempt.done.jumpHeight,'cm'),...extras.map(v=>({...v}))];
      }
      if(jumpAttempt.complete){
        finish({testId:'jump',source:session.external?'capture-events':examples.jump.source,values:jumpMetrics||[]});
      }else drawJumpPhase();
      return true;
    }
    function advanceJumpClip(frameSeconds){
      if(session.external){
        if(jumpAttempt.phase==='airborne'&&!feedVideo.paused&&feedVideo.currentTime>=jumpCues.airborne.at){
          feedVideo.pause();
          feedVideo.currentTime=jumpCues.airborne.at-1/30;
        }
        return;
      }
      if(panel.dataset.step==='empty'){
        waitingTime+=frameSeconds;
        if(waitingTime>=simulatedArrivalSeconds)seePerson();
        return;
      }
      // Gates consume the media playhead, even if rendering misses one animation frame.
      let cue=jumpCues[jumpAttempt.phase];
      while(cue && feedVideo.currentTime>=cue.at){
        const packet={event:cue.event};
        if(cue.event==='landing-valid')packet.height=read(examples.jump,'jumpHeight').value;
        if(!receiveJump(packet,true))return;
        cue=jumpCues[jumpAttempt.phase];
      }
    }
    function beginPush(){
      const startAt=performance.now(),durationMs=pushDuration*1000;
      let pausedAt=null,pausedMs=0,deadlineTimer;
      let preview=new URLSearchParams(location.search).get('camera')!=='manual';
      let valid=0,rejected=0,totalKnown=true,tracking=null,samples=[],lastCountedTime=-1;
      const rejectedIds=new Set();
      const token=panel.dataset.attemptId=crypto.randomUUID();
      panel.dataset.step='measuring';
      if(!prepared)foot.replaceChildren(control('Stop',leave));
      status.textContent='Measuring';
      const elapsed=(now=performance.now())=>Math.max(0,(pausedAt??now)-startAt-pausedMs);
      const count=n=>{valid=n;if(repsText.textContent!==String(n))repsText.textContent=String(n);};
      function force(sample){
        if(!sample){leftText.textContent=rightText.textContent=totalText.textContent='–';return;}
        if(Number.isFinite(sample.left))leftText.textContent=sample.left;
        if(Number.isFinite(sample.right))rightText.textContent=sample.right;
        if(Number.isFinite(sample.total))totalText.textContent=sample.total;
      }
      function render(ms){
        const t=Math.min(pushDuration,ms/1000),pose=samplePush(t);
        const remaining=clock(Math.ceil(pushDuration-t));
        if(timeText.textContent!==remaining)timeText.textContent=remaining;
        if(preview){
          count(Math.min(demonstrationReps,Math.floor(t/demonstrationCycle)));
          const length=samples.length;
          while(samples.length<=Math.floor(t*20))samples.push(samplePush(samples.length/20));
          if(samples.length!==length){force(samples.at(-1));plot.draw(samples);}
        }
        const load=samples.at(-1)?.total;
        shot?.sample(pose.pose,Number.isFinite(load)?clamp((load-390)/104):0);
      }
      function expire(){
        if(active!==session||session.finishing||device.hasAttribute('data-scene-end'))return;
        const remaining=durationMs-elapsed();
        if(remaining>0){deadlineTimer=setTimeout(expire,Math.ceil(remaining));return;}
        cancelAnimationFrame(session.frame);
        render(durationMs);
        finish(pushRecord(valid,totalKnown?valid+rejected:null,samples,preview));
      }
      function holdDialog(){
        const now=performance.now();
        if(device.hasAttribute('data-scene-end')){
          if(pausedAt===null)pausedAt=now;
          clearTimeout(deadlineTimer);
        }else if(pausedAt!==null){
          pausedMs+=now-pausedAt;pausedAt=null;expire();
        }
      }
      const dialogObserver=new MutationObserver(holdDialog);
      dialogObserver.observe(device,{attributes:true,attributeFilter:['data-scene-end']});
      session.releasePush=()=>{clearTimeout(deadlineTimer);dialogObserver.disconnect();};
      session.receive=packet=>{
        const ms=elapsed();
        if(active!==session||session.finishing||!packet||pausedAt!==null||device.hasAttribute('data-scene-end')||ms>=durationMs)return false;
        if(packet.attemptId!=null && packet.attemptId!==token)return false;
        const stamp=packet.elapsedMs??ms;
        if(!Number.isFinite(stamp)||stamp<0||stamp>ms||stamp>=durationMs)return false;
        const priorCount=preview?0:valid;
        const counted=packet.event==='rep-counted' && tracking!==false && Number.isSafeInteger(packet.total) && packet.total>priorCount && stamp>=lastCountedTime;
        const missed=packet.event==='rep-rejected' && tracking!==false && (packet.repId==null || !rejectedIds.has(packet.repId));
        const previous=preview?null:samples.at(-1),t=stamp/1000;
        const sameFrame=previous?.t===t;
        const forceKeys=packet.event==='force-sample' && (!previous||t>=previous.t)?
          ['left','right','total'].filter(k=>Number.isFinite(packet[k]) && packet[k]>=0 && !(sameFrame && Number.isFinite(previous[k]))):[];
        const ready=packet.event==='position-ready' && tracking!==true;
        const lost=packet.event==='tracking-lost' && tracking!==false;
        if(!counted&&!missed&&!forceKeys.length&&!ready&&!lost)return false;
        if(preview){preview=false;count(0);samples=[];force(null);plot.draw(samples);}
        // G01 emits the camera's cumulative valid count. A repeated frame is idempotent.
        if(ready)tracking=true;
        if(lost)tracking=false;
        if(counted){lastCountedTime=stamp;count(packet.total);}
        if(missed){
          if(packet.repId==null)totalKnown=false;
          else{rejectedIds.add(packet.repId);rejected++;}
        }
        if(forceKeys.length){
          const sample=sameFrame?previous:{t};
          for(const key of forceKeys)sample[key]=packet[key];
          if(sample.total==null && Number.isFinite(sample.left) && Number.isFinite(sample.right))sample.total=sample.left+sample.right;
          if(!sameFrame)samples.push(sample);
          force(sample);plot.draw(samples);
        }
        return true;
      };
      function tick(now){
        if(active!==session||session.finishing)return;
        const t=elapsed(now);
        if(t>=durationMs&&!device.hasAttribute('data-scene-end')){expire();return;}
        if(pausedAt===null)render(t);
        session.frame=requestAnimationFrame(tick);
      }
      count(0);render(0);deadlineTimer=setTimeout(expire,durationMs);session.frame=requestAnimationFrame(tick);
    }
    function beginAttempt(){
      if(active!==session||session.frame)return;
      if(isPush){beginPush();return;}
      let lastAt=performance.now();
      session.receive=packet=>receiveJump(packet);
      resetJumpAttempt();
      function tick(now){
        if(active!==session||session.finishing)return;
        if(device.hasAttribute('data-scene-end')){
          lastAt=now;
          if(feedVideo && !feedVideo.paused){
            feedVideo.pause();
            session.resumeVideo=true;
          }
          session.frame=requestAnimationFrame(tick);
          return;
        }
        if(session.resumeVideo){
          session.resumeVideo=false;
          playJumpClip();
        }
        const frameSeconds=Math.min(.12,(now-lastAt)/1000);
        lastAt=now;
        advanceJumpClip(frameSeconds);
        if(active!==session||session.finishing)return;
        session.frame=requestAnimationFrame(tick);
      }
      session.frame=requestAnimationFrame(tick);
    }
    return true;
  }
  window.SceneSports={start,close,examples,receive:packet=>active?.receive?.(packet)??false};
  Object.assign(window.SceneResultContent??={}, {pushups,jump});
})();
