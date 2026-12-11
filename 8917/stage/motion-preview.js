import * as T from './three/three.module.js';
import {hasR4} from './r4-playback.js';
import {balancePose} from './balance-pose.js';
import {makeHomePose} from './motion-special.js';

const settings={
  // Target, vertical field at target, orbit yaw, orbit pitch, screen anchor.
  bp:[[.04,.72,-.24],3.19,-41,9,.49,.329],
  oxygen:[[.01,.72,-.21],3.18,22,13,.635,.329],
  shoulder:[[0,1.11,0],4.45,-5,2,.52,.324],
  lung:[[.02,.90,.025],3.99,-41,5,.594,.336],
  grip:[[.04,.91,.02],4.09,-32,5,.581,.336],
  balance:[[0,.91,-.015],3.74,-12,3,.51,.331],
  agility:[[-.045,.91,.16],3.99,145,7,.561,.327],
  // Frame the four supports on the same screen floor as the standing shots.
  pushups:[[0,.32,-.19],3.75,-30,12,.629,.438],
  jump:[[0,1.02,-.04],4.52,-48,4,.565,.337],
};
const resultSettings={
  bp:[[.04,.74,-.24],3.35,-39,8,.50,.306],
  oxygen:[[.01,.73,-.21],4.00,26,11,.53,.259],
  grip:[[.04,.91,.02],4.10,-35,4,.5,.31],
  agility:[[-.045,.91,.16],4.05,142,6,.54,.306],
  lung:[[.02,.92,.025],4.00,-48,4,.52,.304],
  shoulder:[[0,1.11,0],4.84,2,1.8,.5,.325],
  pushups:[[0,.32,-.19],4.06,-66,13,.5,.215],
  jump:[[0,1.02,-.04],4.62,-64,5,.5,.353],
};
const preparationSettings={
  bp:[[.04,1.01,-.13],2.60,-48,7,.54,.33],
  oxygen:[[.035,.83,-.16],2.76,33,14,.55,.32],
  grip:[[.05,.89,.02],3.65,-36,5,.53,.34],
  agility:[[-.045,.97,.16],3.73,140,7,.52,.34],
  shoulder:[[0,1.11,0],4.64,2,2,.50,.335],
  jump:[[0,1.02,-.04],4.52,-53,4,.50,.335],
  pushups:[[0,.32,-.19],3.68,-54,13,.51,.36],
};
function shotCamera([target,height,yaw,pitch,x,y]){
  return {target:new T.Vector3(...target),height,yaw,pitch,x,y};
}
function cameraFor(id){return shotCamera(settings[id]);}
// At the end of a measurement, align the returning scene to the subject in the finder.
function shoulderCamera(side){
  const yaw=side==='left'?-9:side==='right'?9:0;
  return shotCamera([[0,1.11,0],4.72,yaw,2,.50,.42]);
}
// Closed-loop clips pass through the measurement pose before returning to rest.
// Frames are one-based in the authored clips.
const displayFrame={agility:44,jump:49};

// How much space the incoming shot needs for the device, raised limb or floor.
// Orbit is limited around the target's authored view even across front/back cuts.
const approaches={
  bp:{orbit:13,wide:.08,tilt:2},
  oxygen:{orbit:12,wide:.07,tilt:3},
  shoulder:{orbit:8,wide:.065,tilt:1},
  lung:{orbit:10,wide:.065,tilt:1},
  grip:{orbit:12,wide:.075,tilt:2},
  balance:{orbit:10,wide:.07,tilt:1},
  agility:{orbit:14,wide:.065,tilt:2},
  pushups:{orbit:11,wide:.085,tilt:4},
  jump:{orbit:12,wide:.085,tilt:-2},
};
const limit=T.MathUtils.clamp,lerp=T.MathUtils.lerp;
function incomingCamera(id,previous,destination){
  const {orbit,wide,tilt}=approaches[id] || {orbit:9,wide:.045,tilt:1};
  const bearing=(previous.yaw-destination.yaw+540)%360-180;
  const target=previous.target.clone().sub(destination.target).clampLength(0,.04).add(destination.target);
  return {
    target,yaw:destination.yaw+limit(bearing,-orbit,orbit),
    pitch:destination.pitch+tilt,
    height:destination.height*(1+wide),
    x:destination.x+limit(previous.x-destination.x,-.014,.014),
    y:destination.y+limit(previous.y-destination.y,-.008,.008),
  };
}

export function makeMotionPreview({canvas,figure,library,get,set,copy,interrupt,valid,paint,paintCamera,placeOverview,prepareGround,reduced}){
  let active=false,heldId=null,resultId=null;
  let resultRequest=0;
  let travel=null, cameraFrame=0;
  function stopCamera(){
    cancelAnimationFrame(cameraFrame);cameraFrame=0;
    travel?.finish(false);travel=null;
    delete canvas.dataset.cameraPhase;
  }
  function settleCamera(){
    if(!travel)return;
    const {to,finish}=travel;
    get().camera=to;
    cancelAnimationFrame(cameraFrame);cameraFrame=0;travel=null;
    canvas.dataset.cameraPhase='settled';
    paintCamera();
    finish(true);
  }
  function tick(now){
    if(!travel)return;
    const {from,to,begin,duration}=travel;
    const t=limit((now-begin)/duration,0,1);
    if(t>=1){settleCamera();return;}
    // A short ease into the arc and a longer deceleration as the controls resolve.
    const u=1-(1-t)**3*(1+3*t);
    const camera=get().camera;
    camera.target.lerpVectors(from.target,to.target,u);
    for(const axis of ['yaw','pitch','height','x','y'])camera[axis]=lerp(from[axis],to[axis],u);
    paintCamera();
    cameraFrame=requestAnimationFrame(tick);
  }
  function frameCamera(from,to,duration,immediate=false){
    stopCamera();
    const state=get();
    // Updating the camera never samples or advances the held measurement pose.
    state.camera={...from,target:from.target.clone()};
    canvas.dataset.cameraPhase='framing';
    return new Promise(finish=>{
      travel={from,to,begin:performance.now(),duration,finish};
      if(immediate||reduced.matches)settleCamera();
      else cameraFrame=requestAnimationFrame(tick);
    });
  }
  function frameStill(id,previous,immediate=false){
    const to=get().camera;
    placeOverview(to,id);
    if(immediate||reduced.matches){
      stopCamera();
      canvas.dataset.cameraPhase='settled';
      paint();return;
    }
    const from=incomingCamera(id,previous,to);
    frameCamera(from,to,620);
    paint();
  }
  function onPreference(){if(reduced.matches)settleCamera();}
  reduced.addEventListener('change',onPreference);
  function dispose(){stopCamera();reduced.removeEventListener('change',onPreference);}
  function leave(){
    resultRequest++;resultId=null;heldId=null;
    stopCamera();
    if(!active)return;
    interrupt();
    active=false;
    const state=copy(get());
    state.r4=null;state.pose=figure.blank();state.balanceTime=0;state.seatTime=0;
    for(const key of Object.keys(state.equipment))state.equipment[key]=0;
    set(state);
    delete canvas.dataset.previewPhase;delete canvas.dataset.previewProgress;
  }
  function pause(){
    resultRequest++;
    stopCamera();
    if(!active)return;
    interrupt();
    canvas.dataset.previewPhase='paused';
  }
  async function preview(id,{beforePose,immediate=false}={}){
    if(!Object.hasOwn(settings,id))return false;
    if(resultId===id)return endResultView({immediate});
    resultRequest++;resultId=null;
    if(active&&canvas.dataset.project===id&&canvas.dataset.previewPhase==='held')return true;
    stopCamera();
    const token=interrupt();
    active=true;heldId=null;
    Object.assign(canvas.dataset,{project:id,mode:'preview',step:'',moving:'false',previewPhase:'loading'});
    delete canvas.dataset.previewProgress;delete canvas.dataset.r4Frame;
    const native=hasR4(id);
    if(native)Object.assign(canvas.dataset,{r4Project:id,r4Status:'loading'});
    else {delete canvas.dataset.r4Project;delete canvas.dataset.r4Status;}
    let asset;
    try{
      const shadow=prepareGround?.(id);
      if(native){
        const pending=library.load(id);
        library.trim(id,get().r4?.asset.id);
        asset=await pending;
      }else if(id==='shoulder')await figure.prepareShoulderSurface();
      await shadow;
    }catch(error){
      if(!valid(token))return false;
      canvas.dataset.previewPhase='error';
      if(native)canvas.dataset.r4Status='error';
      console.error('Home pose could not load',id,error);
      return false;
    }
    if(!valid(token))return false;
    if(beforePose){
      await beforePose();
      if(!valid(token))return false;
    }

    const previous=get().camera;
    const state=copy(get());
    state.camera=cameraFor(id);state.seatTime=null;state.balanceTime=0;
    for(const key of Object.keys(state.equipment))state.equipment[key]=0;
    let progress=1;
    if(asset){
      const time=displayFrame[id]?(displayFrame[id]-1)/asset.fps:asset.clipLength;
      progress=time/asset.clipLength;
      state.r4={asset,cursor:asset.bridge+time,homeBlend:0,preview:{opacity:1}};
      state.pose=figure.blank();
      canvas.dataset.r4Status='ready';
    }else{
      state.r4=null;
      if(id==='balance'){
        state.pose=balancePose(figure,1);
        state.balanceTime=1;
      }else{
        // The raised shoulder and closed grip are held at the middle of their loops.
        progress=.5;
        state.pose=makeHomePose(figure,id,progress);
      }
    }
    set(state);
    heldId=id;
    Object.assign(canvas.dataset,{previewProgress:progress.toFixed(3),previewPhase:'held'});
    frameStill(id,previous,immediate);
    return true;
  }
  let balanceShot=0;
  async function balanceView(open,{immediate=false}={}) {
    const shot=++balanceShot;
    if(!await ensureResultPose('balance') || shot!==balanceShot)return false;
    const ticket=++resultRequest;
    resultId=null;
    const state=get();
    const result=open==='result',capture=open==='capture';
    const target=capture?shotCamera([[-.08,.90,0],4.12,7,2,.785,.405]):
      result?shotCamera([[0,.91,-.015],4.16,-4,2,.50,.326]):
      open?shotCamera([[-.09,.90,0],3.43,0,0,.721,.434]):cameraFor('balance');
    Object.assign(canvas.dataset,{mode:capture?'balance-capture':result?'balance-result':open?'balance-guide':'preview',previewPhase:'held'});
    const arrived=await frameCamera(state.camera,target,capture?800:result?735:open?800:670,immediate);
    return arrived && ticket===resultRequest;
  }
  async function ensureResultPose(id){
    // The measurement can finish without this project's overview ever being opened.
    // Instantiate its normal overview pose once, before moving the review camera.
    if(!active || heldId!==id || canvas.dataset.project!==id || canvas.dataset.previewPhase==='loading'){
      const loading=preview(id,{immediate:true});
      const ticket=resultRequest;
      if(!await loading || ticket!==resultRequest)return false;
    }
    return true;
  }
  async function frameHeldPose(id,mode,shot,{immediate=false}={}){
    if(!shot)return false;
    const ready=ensureResultPose(id), ticket=resultRequest;
    if(!await ready || ticket!==resultRequest)return false;
    resultRequest++;resultId=id;
    Object.assign(canvas.dataset,{mode,previewPhase:'held'});
    const destination=typeof shot==='function'?shot(get().r4?.asset):shotCamera(shot);
    return frameCamera(get().camera,destination,730,immediate);
  }
  function resultView(id,options){
    if(id==='oxygen' || id==='bp'){
      return frameHeldPose(id,'result',asset=>{
        if(asset?.id!==id)return shotCamera(resultSettings[id]);
        // Reuse the authored cuff/clip contact point on the held R4 pose.
        // A little extra field around the instrument leaves the hand or upper arm readable.
        const shot=asset.preparationCamera('contact');
        const oxygen=id==='oxygen';
        return {...shot,height:shot.height*(oxygen?1.25:1.16),x:oxygen?.63:.64,y:oxygen?.275:.30};
      },options);
    }
    return frameHeldPose(id,'result',resultSettings[id],options);
  }
  function lungPreparation(options){
    // The held overview already has the real cup and hands in place. Move only the lens.
    return frameHeldPose('lung','lung-preparation',[[.025,1.30,.08],2.04,-52,5,.54,.355],options);
  }
  function measurementPreparation(id,options){
    return frameHeldPose(id,'measurement-preparation',preparationSettings[id],options);
  }
  async function shoulderHandoff(side,direction,{immediate=false}={}){
    if(!['capture','align','result'].includes(direction))return false;
    if(direction==='capture'){
      // A tap can interrupt the incoming result shot. Hold the exact painted frame.
      pause();
      return true;
    }
    const ready=ensureResultPose('shoulder'), ticket=resultRequest;
    if(!await ready || ticket!==resultRequest)return false;
    resultRequest++;resultId='shoulder';
    Object.assign(canvas.dataset,{mode:direction==='result'?'result':'shoulder-handoff',previewPhase:'held'});
    const to=direction==='result'?shotCamera(resultSettings.shoulder):shoulderCamera(side);
    return frameCamera(get().camera,to,720,immediate || direction==='align');
  }
  async function endResultView({immediate=false}={}){
    const ticket=++resultRequest,id=resultId;
    if(!id)return true;
    const arrived=await frameCamera(get().camera,cameraFor(id),670,immediate);
    if(!arrived||ticket!==resultRequest)return false;
    resultId=null;
    Object.assign(canvas.dataset,{mode:'preview',previewPhase:'held'});
    return true;
  }
  return {preview,balanceView,resultView,measurementPreparation,lungPreparation,endResultView,shoulderHandoff,overviewCamera:cameraFor,pause,leave,dispose,frameStill,frameCamera,isActive:()=>active||!!travel};
}
