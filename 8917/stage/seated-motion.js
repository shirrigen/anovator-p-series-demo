import * as T from './three/three.module.js';
import {seatTracks} from './seat-tracks.js';

function sample(time) {
  const pos=Math.max(0,Math.min(1,time))*(seatTracks.length-1);
  const index=Math.floor(pos), next=seatTracks[Math.min(index+1,seatTracks.length-1)];
  return seatTracks[index].map((v,i)=>T.MathUtils.lerp(v,next[i],pos-index));
}
const axis=new T.Vector3(1,0,0);
const tilt=new T.Quaternion();
export function seatedMotion(figure){
  const joint=Object.fromEntries(figure.bones.map((bone,i)=>[bone.name,i]));
  const thighs=['LeftUpLeg','RightUpLeg'].map(n=>joint[n]);
  const knees=['LeftLeg','RightLeg'].map(n=>joint[n]);
  const feet=['LeftFoot','RightFoot'].map(n=>joint[n]);
  const back=[['Spine',.78],['Spine1',.15],['Spine2',.07]];
  function blend(target,start,end,indices,amount){
    for(const i of indices)target.rotations[i].slerpQuaternions(start.rotations[i],end.rotations[i],amount);
  }
  return (current,from,to,fraction,eased)=>{
    if (from.seatTime==null || to.seatTime==null || from.seatTime===to.seatTime)return;
    current.seatTime=T.MathUtils.lerp(from.seatTime,to.seatTime,fraction);
    const begin=sample(from.seatTime), end=sample(to.seatTime), now=sample(current.seatTime);
    const amount=i=>Math.abs(end[i]-begin[i])<.001?eased:T.MathUtils.clamp((now[i]-begin[i])/(end[i]-begin[i]),0,1);
    blend(current.pose,from.pose,to.pose,thighs,amount(0));
    blend(current.pose,from.pose,to.pose,knees,amount(1));
    // The target pose has level soles. Compensate for unequal hip and knee timing.
    for(let j=0;j<2;j++){
      current.pose.rotations[feet[j]].copy(current.pose.rotations[thighs[j]]).multiply(current.pose.rotations[knees[j]]).invert();
    }
    const residual=now[2]-T.MathUtils.lerp(begin[2],end[2],eased);
    for(const [name,share] of back)current.pose.rotations[joint[name]].multiply(tilt.setFromAxisAngle(axis,residual*share));
    current.pose.offset.lerpVectors(from.pose.offset,to.pose.offset,amount(3));
  };
}

