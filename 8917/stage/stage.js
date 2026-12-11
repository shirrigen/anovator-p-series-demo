import * as T from './three/three.module.js';
import {balancePose,applyPalmContact} from './balance-pose.js';
import {makeFigure,studio} from './figure.js';
import {makeEquipment} from './props.js';
import {seatedMotion} from './seated-motion.js';
import {projects,destination} from './poses.js';
import {hasR4,makeR4} from './r4-playback.js';
import {makeMotionPreview} from './motion-preview.js';
import {makeCuffShot} from './cuff-shot.js';
import {loadCuffPattern,fitSleeve} from './cuff-surface.js';
import {makeVIEmitter} from './vi-emitter.js';
import {loadHeldBalance} from '/anovator-p-series-demo/8917/content/balance-score/held-figure.js';
import {makeOverviewGround} from './overview-ground.js';

const clamp=T.MathUtils.clamp, rad=T.MathUtils.degToRad;
const ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
const mix=T.MathUtils.lerp;
const watches=new WeakMap();
const shortest=(a,b)=>a+(((b-a+540)%360)-180);
function clone(state){
  return {r4:state.r4?{...state.r4}:null,seatTime:state.seatTime,balanceTime:state.balanceTime,pose:{...state.pose,rotations:state.pose.rotations.map(q=>q.clone()),offset:state.pose.offset.clone()},
          camera:{...state.camera,target:state.camera.target.clone()},equipment:{...state.equipment}};
}

export async function mount(canvas,{variant='arc',balanceVersion='baseline',resultScenes=false}={}){
  if(!(canvas instanceof HTMLCanvasElement))throw new TypeError('v25 stage requires a canvas');
  watches.get(canvas)?.destroy();
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:false});
  renderer.setClearColor(0x000000,0);
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
  renderer.setSize(360,640,false);
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.88;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,360/640,.03,30);
  const room=studio(renderer,scene,variant);
  let figure, balanceRefinement, cuffPattern;
  try{
    [figure,cuffPattern]=await Promise.all([makeFigure(variant),variant==='motion'?loadCuffPattern():null]);
    if(balanceVersion==='refined'){
      const {loadBalanceRefinement}=await import('./balance-refined.js');
      balanceRefinement=await loadBalanceRefinement(figure);
      figure.balanceClip=balanceRefinement.clip;
    }
  }catch(error){figure?.dispose();room.dispose();renderer.dispose();throw error}
  canvas.dataset.balanceVersion=balanceRefinement?'blender-refined':'baseline';
  scene.add(figure.actor);
  const applySit=seatedMotion(figure);
  const equipment=makeEquipment(scene,figure);
  const weights=ids=>Object.fromEntries(equipment.ids.map(k=>[k,ids.includes(k)?1:0]));
  const noEquipment=weights([]),r4Library=makeR4(scene,figure,variant);
  const ground=variant==='motion'?makeOverviewGround(scene):null;
  const [emitter]=await Promise.all([
    variant==='motion'?makeVIEmitter(scene,camera).catch(error=>{
      console.warn('VI light texture unavailable',error);return null;
    }):null,
    ground?.prepare('body'),
  ]);
  function placeOverview(shot,id){
    emitter?.place(shot,id);
    ground?.show(id);
  }
  let visibleR4=null,request=0,pushCapture=null;
  let heldBalance=null, heldLoading=null;
  const traceBalance=new URLSearchParams(location.search).has('balanceTrace');
  async function prepareOverviewGround(id) {
    if(id!=='balance') return ground?.prepare(id);
    if(!heldLoading) heldLoading=loadHeldBalance(figure).then(group=>{
      if(dead)group.traverse(m=>m.geometry?.dispose());
      else { heldBalance=group;scene.add(group); }
    }).catch(err=>{heldLoading=null;throw err;});
    await Promise.all([ground?.prepare(id),heldLoading]);
  }
  function endpoint(mode,id,step){
    const e=destination(figure,variant,mode,projects.includes(id)?id:'body',step);
    e.seatTime=mode==='home'?0:['bp','oxygen'].includes(id)?1:null;
    e.balanceTime=mode==='home'?0:id==='balance'?1:null;
    e.equipment=weights(e.equipment);return e;
  }
  let current=endpoint('home','body',''),anim=null,raf=0,dead=false;
  placeOverview(current.camera,'body');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function draw(){
    const media=current.r4,show=media&&media.cursor>0&&media.homeBlend<1;
    if(visibleR4&&(!show||visibleR4!==media.asset))visibleR4.group.visible=false;
    visibleR4=show?media.asset:null;
    const held=Boolean(heldBalance && !show && current.balanceTime===1 && canvas.dataset.project==='balance');
    if(heldBalance)heldBalance.visible=held;
    canvas.dataset.balanceHeld=String(held);
    canvas.dataset.balanceVersion=held?'v25-83-held':(balanceRefinement?'blender-refined':'baseline');
    figure.actor.visible=!show && !held;
    if(show){
      visibleR4.group.visible=true;
      canvas.dataset.r4Frame=String(visibleR4.sample(media.cursor,media.homeBlend,media.preview));
      equipment.update(noEquipment);
    }else{
      if(!held)figure.apply(current.pose);
      applyPalmContact(figure,current.pose.palmContact);
      balanceRefinement?.applyKnee(current.balanceTime>0);
      equipment.update(current.equipment);
    }
    paintCamera();
  }
  function paintCamera(){
    const c=current.camera,yaw=rad(c.yaw),pitch=rad(c.pitch);
    const dir=new T.Vector3(-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    const right=new T.Vector3().crossVectors(new T.Vector3(0,1,0),dir).normalize();
    const top=new T.Vector3().crossVectors(dir,right).normalize();
    const at=c.target.clone().addScaledVector(right,(.50-c.x)*c.height*camera.aspect)
                             .addScaledVector(top,(c.y-.50)*c.height);
    const distance=c.height/(2*Math.tan(rad(camera.fov)*.5));
    camera.position.copy(at).addScaledVector(dir,distance);camera.lookAt(at);camera.updateMatrixWorld();
    emitter?.expose(c.height);
    if(pushCapture)emitter?.dim(1-.94*pushCapture.weight());
    if(heldBalance?.visible){
      const guideDim=(c.x-.51)/(.721-.51);
      const resultDim=(c.height-3.74)/(4.16-3.74)*.78;
      const blend=T.MathUtils.clamp(Math.max(guideDim,resultDim),0,1);
      emitter?.dim(1-.95*blend);
      if(traceBalance){
        canvas.dataset.balanceCamera=JSON.stringify([c.yaw,c.pitch,c.height,c.x,c.y]);
        canvas.dataset.balanceMesh=heldBalance.uuid;
        const floor=scene.getObjectByName('Overview contact floor');
        canvas.dataset.balanceFloor=floor?.visible?floor.uuid:'';
        canvas.dataset.balanceShadow=floor?.material.map?.uuid || '';
      }
    }
    renderer.render(scene,camera);
  }
  function frame(time){
    raf=0;if(dead||!anim)return;
    const a=anim, t=clamp((time-a.begin)/a.duration,0,1),u=ease(t);
    const ma=a.start.r4,mb=a.target.r4;
    if(ma||mb){
      const asset=mb?.asset||ma.asset;
      current.r4={asset,cursor:mix(ma?.asset===asset?ma.cursor:0,mb?.cursor||(a.poseReturn?ma.cursor:0),t),
        homeBlend:mix(ma?.homeBlend||0,a.poseReturn?1:0,u)};
    }else current.r4=null;
    current.pose.footPlant = a.start.pose.footPlant || a.target.pose.footPlant;
    current.pose.offset.lerpVectors(a.start.pose.offset,a.target.pose.offset,u);
    current.pose.rotations.forEach((q,i)=>q.slerpQuaternions(a.start.pose.rotations[i],a.target.pose.rotations[i],u));
    current.seatTime=a.target.seatTime===a.start.seatTime?a.start.seatTime:null;
    if(!current.r4)applySit(current,a.start,a.target,t,u);
    current.balanceTime=null;
    current.pose.palmContact=mix(a.start.pose.palmContact||0,a.target.pose.palmContact||0,u);
    if(a.start.balanceTime!=null && a.target.balanceTime!=null){
      current.balanceTime=mix(a.start.balanceTime,a.target.balanceTime,t);
      if(current.balanceTime>0)balancePose(figure,current.balanceTime,current.pose);
    }
    const from=a.start.camera,to=a.target.camera,c=current.camera;
    const dolly=mb&&!ma?ease(clamp(t*a.duration/1150,0,1)):u;
    c.target.lerpVectors(from.target,to.target,dolly);
    for(const k of ['height','pitch','x','y'])c[k]=mix(from[k],to[k],dolly);
    // A small retreat while a standing figure sits makes the shift of weight readable.
    if(a.seated)c.height+=Math.sin(Math.PI*t)*.18;
    c.yaw=mix(from.yaw,shortest(from.yaw,to.yaw),dolly);
    for(const k of equipment.ids){
      const isAppearing=a.target.equipment[k]>a.start.equipment[k];
      const settle = k==='table' || k==='clip' || k==='mouthpiece';
      const amount=isAppearing ? (settle ? ease(clamp((u-.78)/.22,0,1)) : ease(clamp((t-.16)/.74,0,1)))
                               : ease(clamp(t/(settle ? .22 : .58),0,1));
      current.equipment[k]=mix(a.start.equipment[k],a.target.equipment[k],amount);
    }
    draw();
    if(t<1){raf=requestAnimationFrame(frame);return}
    current=clone(a.target);anim=null;canvas.dataset.moving='false';draw();
    if(!current.r4)delete canvas.dataset.r4Frame;
    a.finish(true);
  }
  async function go(mode,id='body',step='',immediate=false){
    if(dead)return false;
    const turn=++request;
    if(anim){anim.finish(false);anim=null;}
    if(raf){cancelAnimationFrame(raf);raf=0;}
    if(ground && mode==='home'){
      await ground.prepare(id);
      if(turn!==request||dead)return false;
    }
    let asset=null;
    if(mode==='prepare'&&hasR4(id)){
      Object.assign(canvas.dataset,{r4Project:id,r4Status:'loading'});
      try{asset=await r4Library.load(id);}
      catch(error){
        if(turn!==request||dead)return false;
        canvas.dataset.r4Status='error';canvas.dataset.moving='false';
        console.error('R4 asset could not load',id,error);return false;
      }
      if(turn!==request||dead)return false;
      r4Library.trim(id,current.r4?.asset.id);
      canvas.dataset.r4Status='ready';
    }else{
      delete canvas.dataset.r4Status;delete canvas.dataset.r4Project;delete canvas.dataset.r4Frame;
    }
    const start=clone(current),target=endpoint(mode,id,step);
    if(id==='grip'&&mode==='prepare'){target.pose=figure.blank();target.equipment=noEquipment;}
    if(asset){
      target.r4={asset,cursor:asset.duration,homeBlend:0};
      target.camera=asset.preparationCamera(step);target.equipment=noEquipment;
      target.seatTime=null;target.balanceTime=null;
      if(step==='demonstrate'&&start.r4?.asset===asset)start.r4.cursor=.45;
    }
    current=clone(start);
    const reframeHome=variant==='motion' && mode==='home' && canvas.dataset.project!==id;
    Object.assign(canvas.dataset,{project:id,mode,step});
    if(mode==='home')ground?.show(id);
    else ground?.hide();
    if(immediate||reduced.matches){
      current=clone(target);canvas.dataset.moving='false';
      if(reframeHome)motion.frameStill(id,start.camera);
      else {if(mode==='home')emitter?.place(target.camera,id);draw();}
      return true;
    }
    const seated=Math.abs(start.pose.offset.y-target.pose.offset.y)>.25;
    const distance=Math.abs(shortest(start.camera.yaw,target.camera.yaw)-start.camera.yaw);
    const balanceTravel=start.balanceTime!=null && target.balanceTime!=null ? Math.abs(target.balanceTime-start.balanceTime) : 0;
    const seatTravel=start.seatTime!=null && target.seatTime!=null?Math.abs(start.seatTime-target.seatTime):0;
    const poseReturn=!asset&&start.r4&&['pushups','jump','agility'].includes(start.r4.asset.id);
    const mediaTravel=asset?Math.abs(asset.duration-(start.r4?.asset===asset?start.r4.cursor:0)):start.r4?.cursor||0;
    const duration=poseReturn?820:mediaTravel>.01?Math.max(300,mediaTravel*1000):seatTravel ? Math.max(360,1350*seatTravel) : balanceTravel>0 ? 620+800*balanceTravel : clamp(800+distance*1.9+(seated?170:0),820,1290);
    canvas.dataset.moving='true';
    figure.apply(current.pose);
    return new Promise(finish=>{
      anim={start,target,begin:performance.now(),duration,finish,seated:seated&&!asset&&!start.r4,poseReturn};raf=requestAnimationFrame(frame);
    });
  }
  const onLost=event=>{event.preventDefault();if(motion.isActive())motion.pause();else if(anim){anim.finish(false);anim=null;}canvas.dispatchEvent(new CustomEvent('prep-stage-lost',{bubbles:true}));};
  const onRestore=()=>{if(!dead){draw();canvas.dispatchEvent(new CustomEvent('prep-stage-restored',{bubbles:true}));}};
  canvas.addEventListener('webglcontextlost',onLost);canvas.addEventListener('webglcontextrestored',onRestore);
  const motion=makeMotionPreview({
    canvas,figure,library:r4Library,get:()=>current,set:s=>{current=s},copy:clone,paint:draw,paintCamera,reduced,
    placeOverview,prepareGround:prepareOverviewGround,
    interrupt(){
      ++request;
      if(anim){anim.finish(false);anim=null;}
      cancelAnimationFrame(raf);raf=0;
      return request;
    },
    valid:token=>!dead&&token===request
  });
  const cuff=makeCuffShot({
    canvas,getCamera:()=>current.camera,setCamera:c=>{current.camera=c;},paint:paintCamera,makeBand:s=>fitSleeve(scene,s,cuffPattern),reduced,
    freeze(){
      motion.pause();
      ++request;
      if(anim){anim.finish(false);anim=null;}
      cancelAnimationFrame(raf);raf=0;
    },
    subject(){return visibleR4
      ? {root:visibleR4.group,bone:visibleR4.bone,alreadyCuffed:visibleR4.id==='bp'}
      : {root:figure.actor,bone:figure.bone,alreadyCuffed:!!current.equipment.cuff};}
  });
  if(resultScenes && variant==='motion'){
    const {makePushupShot}=await import('../content/results/pushup-shot.js');
    pushCapture=makePushupShot({scene,canvas,read:()=>current,paint:draw,paintCamera,reduced,
      homeCamera:()=>motion.overviewCamera('pushups')});
  }
  function navigate(mode,id,step,immediate){
    pushCapture?.release();
    cuff.cancel();
    motion.leave();
    return go(mode,id,step,immediate);
  }
  const control={
    async bodyReportCamera(view){
      if(dead)return false;
      if(canvas.dataset.project!=='body' && !await navigate('home','body','',true))return false;
      motion.pause();
      const home=endpoint('home','body','').camera;
      const to={...home,target:home.target.clone()};
      if(view==='capture-hold'){
        Object.assign(to,{height:1.88,yaw:-13,pitch:4,x:.71,y:.62});
      }else if(view!=='home'){
        const detail=view==='focus';
        Object.assign(to,{height:detail?1.87:2.48,yaw:detail?-30:-21,pitch:detail?3:4,x:detail?.77:.845,y:detail?.61:.54});
      }
      Object.assign(canvas.dataset,{project:'body',mode:view==='home'?'home':'body-report',bodyCamera:view});
      return motion.frameCamera(current.camera,to,view==='home'?625:700,view==='capture-hold');
    },
    preview:(id,options)=>{pushCapture?.release();cuff.cancel();return dead?Promise.resolve(false):motion.preview(id,options);},
    resultView:(id,options)=>{pushCapture?.release();cuff.cancel();return dead?Promise.resolve(false):motion.resultView(id,options);},
    lungPreparation:()=>{pushCapture?.release();cuff.cancel();return dead?Promise.resolve(false):motion.lungPreparation();},
    measurementPreparation:id=>{pushCapture?.release();cuff.cancel();return dead?Promise.resolve(false):motion.measurementPreparation(id);},
    endResultView:motion.endResultView,
    balanceView:motion.balanceView,
    pausePreview:()=>cuff.active()?cuff.pause():motion.pause(),
    cuffView:(closeup=true)=>{pushCapture?.release();return dead?Promise.resolve(false):cuff.view(closeup);},endCuffView:cuff.end,
    home:(id='body',immediate=false)=>navigate('home',id,'',immediate),
    prepare:(id,immediate=false)=>navigate('prepare',id,id==='grip'?'left':'',immediate),
    detail:(id,key='',immediate=false)=>navigate('prepare',id,key,immediate),
    destroy(){
      if(dead)return;dead=true;cancelAnimationFrame(raf);if(anim)anim.finish(false);anim=null;
      pushCapture?.dispose();
      cuff.dispose();motion.dispose();emitter?.dispose();ground?.dispose();delete canvas.dataset.viEmitter;
      canvas.removeEventListener('webglcontextlost',onLost);canvas.removeEventListener('webglcontextrestored',onRestore);
      heldBalance?.traverse(m=>m.geometry?.dispose());
      r4Library.dispose();room.dispose();equipment.dispose();figure.dispose();renderer.dispose();watches.delete(canvas);
    }
  };
  if(resultScenes && variant==='motion'){
    control.shoulderHandoff=(side,direction,options)=>{
      pushCapture?.release();cuff.cancel();
      return dead?Promise.resolve(false):motion.shoulderHandoff(side,direction,options);
    };
  }
  if(pushCapture){
    control.pushups={
      available:pushCapture.available,sample:pushCapture.sample,release:pushCapture.release,
      async view(open){
        if(dead)return false;
        if(open){
          if(!pushCapture.available() && !await motion.preview('pushups',{immediate:true}))return false;
          motion.pause();
        }
        return pushCapture.view(open);
      },
    };
  }
  draw();if(emitter)canvas.dataset.viEmitter='ready';
  watches.set(canvas,control);Object.assign(canvas.dataset,{model:'v25',project:'body',mode:'home',moving:'false'});
  return control;
}
window.PrepStage={mount};
window.dispatchEvent(new Event('prep-stage-ready'));


