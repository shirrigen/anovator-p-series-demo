import * as T from './three/three.module.js';

const position=bone=>bone.getWorldPosition(new T.Vector3());
const copy=c=>({...c,target:c.target.clone()});
const mix=T.MathUtils.lerp;
const attributes=['mode','project','step','cameraPhase','previewPhase','r4Frame','r4Status','r4Project','previewProgress'];

// The overview owns the skeleton. This shot only writes the camera and the
// accessory's visibility, including during camera changes and the return.
export function makeCuffShot({canvas,getCamera,setCamera,paint,freeze,subject,makeBand,reduced}){
  let session=null,trip=null,raf=0;
  function stop(){
    cancelAnimationFrame(raf);raf=0;
    if(trip){trip.resolve(false);trip=null;}
  }
  function restore(){
    if(!session)return;
    session.band?.dispose();
    for(const key of attributes){
      const value=session.previous[key];
      if(value===undefined)delete canvas.dataset[key];else canvas.dataset[key]=value;
    }
    if(canvas.dataset.cameraPhase==='framing')canvas.dataset.cameraPhase='settled';
    session=null;
  }
  function cancel(){stop();restore();}
  function finish(){
    const a=trip;
    if(!a)return;
    cancelAnimationFrame(raf);raf=0;trip=null;
    setCamera(copy(a.to));
    session.alpha=a.toAlpha;
    session.band?.show(session.alpha);
    canvas.dataset.cameraPhase='settled';
    if(a.returning)restore();
    paint();
    a.resolve(true);
  }
  function frame(now){
    const a=trip;
    if(!a)return;
    const t=Math.min(1,(now-a.begin)/a.duration);
    if(t>=1){finish();return;}
    const u=t*t*t*(t*(6*t-15)+10);
    const c=getCamera();
    c.target.lerpVectors(a.from.target,a.to.target,u);
    for(const k of ['x','y','pitch'])c[k]=mix(a.from[k],a.to[k],u);
    c.yaw=a.from.yaw+a.angle*u;
    c.height=a.from.height*Math.pow(a.to.height/a.from.height,u);
    session.alpha=mix(a.fromAlpha,a.toAlpha,T.MathUtils.smoothstep(t,.12,.74));
    session.band?.show(session.alpha);
    paint();
    raf=requestAnimationFrame(frame);
  }
  function travel(to,duration,returning=false,immediate=false){
    stop();
    const from=copy(getCamera());
    const angle=((to.yaw-from.yaw+540)%360)-180;
    return new Promise(resolve=>{
      trip={begin:performance.now(),duration,from,to,angle,fromAlpha:session.alpha,toAlpha:returning?0:1,returning,resolve};
      if(immediate||reduced.matches){finish();return;}
      canvas.dataset.cameraPhase='framing';
      raf=requestAnimationFrame(frame);
    });
  }
  function view(closeup=true){
    const first=!session;
    if(first){
      const previous=Object.fromEntries(attributes.map(k=>[k,canvas.dataset[k]]));
      freeze();
      const currentSubject=subject();
      const {bone,alreadyCuffed}=currentSubject;
      const upper=bone('LeftArm'),elbow=bone('LeftForeArm');
      const arm=position(upper),forearm=position(elbow);
      const cuff=arm.clone().lerp(forearm,.72);
      // Face the exposed left arm. Keep some of the chest visible when the
      // measurement starts from the side, a sitting pose, or a horizontal pose.
      const left=arm.clone().sub(position(bone('RightArm')));
      const yaw=-T.MathUtils.radToDeg(Math.atan2(left.x,left.z))+33;
      // At the neutral standing pose, a level side shot sees both hems edge-on.
      // Lift the camera slightly until the band reads as a wrapped surface.
      const armAxis=forearm.clone().sub(arm).normalize();
      const heading=T.MathUtils.degToRad(yaw);
      const lateral=-Math.sin(heading)*armAxis.x+Math.cos(heading)*armAxis.z;
      let pitch=9;
      while(pitch<27 && Math.abs(lateral*Math.cos(T.MathUtils.degToRad(pitch))+
                                 armAxis.y*Math.sin(T.MathUtils.degToRad(pitch)))<.22)pitch+=2;
      const band=alreadyCuffed?null:makeBand(currentSubject);
      band?.show(0);
      session={origin:copy(getCamera()),previous,cuff,forearm,head:position(bone('Head')),
               hip:position(bone('Hips')),yaw,pitch,band,alpha:0};
    }
    const s=session;
    const view=closeup
      ? {target:s.cuff.clone(),height:.72,yaw:s.yaw,pitch:s.pitch,x:.63,y:.46}
      : {target:s.hip.clone().lerp(s.head,.47).lerp(s.forearm,.24),height:2.05,yaw:s.yaw+18,pitch:8,x:.62,y:.43};
    Object.assign(canvas.dataset,{mode:'cuff',project:'bp',step:closeup?'contact':'position',moving:'false'});
    return travel(view,first?900:540);
  }
  function end({immediate=false}={}){
    if(!session)return Promise.resolve(true);
    return travel(session.origin,660,true,immediate);
  }
  function preferenceChanged(){if(reduced.matches)finish();}
  reduced.addEventListener('change',preferenceChanged);
  return {view,end,cancel,pause:stop,active:()=>!!session,dispose(){cancel();reduced.removeEventListener('change',preferenceChanged);}};
}