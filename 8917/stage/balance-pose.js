import * as T from './three/three.module.js';
import {balanceClip,palmCorrection} from './balance-clip.js';

const clips=new WeakMap();
const skinMap=new WeakMap();
export function applyPalmContact(figure,amount=0){
  if(!skinMap.has(figure)){
    if(amount<=0)return;
    const skin=figure.actor.getObjectByName('Gold mannequin');
    const raw=Uint8Array.from(atob(palmCorrection),c=>c.charCodeAt(0)),rows=new DataView(raw.buffer);
    const delta=new Float32Array(skin.geometry.attributes.position.count*3);
    for(let off=0;off<raw.length;off+=8){
      const at=rows.getUint16(off,true)*3;
      for(let axis=0;axis<3;axis++)delta[at+axis]=rows.getInt16(off+2+axis*2,true)/100000;
    }
    const morph=new T.BufferAttribute(delta,3);
    morph.name='V25_PalmContact';
    const attributes=skin.geometry.morphAttributes.position || [];
    if(attributes.length && !skin.geometry.morphTargetsRelative){
      const base=skin.geometry.attributes.position.array;
      for(let i=0;i<delta.length;i++)delta[i]+=base[i];
    }else if(!attributes.length)skin.geometry.morphTargetsRelative=true;
    const previous=skin.morphTargetInfluences?.slice() || [];
    skin.geometry.morphAttributes.position=[...attributes,morph];
    skin.updateMorphTargets();
    previous.forEach((v,i)=>skin.morphTargetInfluences[i]=v);
    skinMap.set(figure,{skin,index:attributes.length});
  }
  const {skin,index}=skinMap.get(figure);
  skin.morphTargetInfluences[index]=amount;

}
export function balancePose(figure,time,pose=figure.blank()){
  let clip=clips.get(figure);
  if(!clip){
    const track=figure.balanceClip || balanceClip;
    clip={root:track.offsets.map(v=>new T.Vector3(...v)),bones:[]};
    figure.bones.forEach((bone,i)=>{
      const keys=track.rotations[bone.name];
      if(keys)clip.bones.push([i,keys.map(k=>new T.Quaternion(...k))]);
    });
    clips.set(figure,clip);
  }
  const x=T.MathUtils.clamp(time,0,1)*(clip.root.length-1);
  const a=Math.min(Math.floor(x),clip.root.length-2),s=x-a;
  pose.offset.lerpVectors(clip.root[a],clip.root[a+1],s);
  for(const [i,keys] of clip.bones)pose.rotations[i].slerpQuaternions(keys[a],keys[a+1],s);
  pose.palmContact=T.MathUtils.smoothstep(time,.45,.67);
  return pose;
}





