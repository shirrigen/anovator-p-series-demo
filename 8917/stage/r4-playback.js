import * as T from './three/three.module.js';
import {GLTFLoader} from './r4-assets/GLTFLoader.js';
import {createReactionGrid} from './reaction-grid.js';
import {fitMeasurementChair} from './measurement-chair.js';
import {finishGold,finishWeave} from './surface-finish.js';

const files={bp:'bp',oxygen:'oxygen',lung:'lung',agility:'agility',jump:'jump',pushups:'push'};
export const hasR4=id=>Object.hasOwn(files,id);
const url=name=>new URL('./r4-assets/'+name,import.meta.url).href;
const vec=()=>new T.Vector3();
const point=o=>o.getWorldPosition(vec());
const smooth=t=>T.MathUtils.smoothstep(t,0,1);
const clamp=T.MathUtils.clamp;
function frameAxes(long,wide){
  const y=long.normalize(),x=wide.addScaledVector(y,-wide.dot(y));
  if(x.lengthSq()<1e-10)return null;
  x.normalize();
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,vec().crossVectors(x,y)));
}

// Register the native rig to the visible overview stance. The FBX is T-bound;
// the overview skeleton is bound with arms down, so copying bone rotations would twist both wrists.
function overviewPose(bones,home){
  const mapping=new Map();
  for(const [name,b] of bones)if(home.has(name))mapping.set(b,name);
  const source=new Map(),worldQ=new Map();
  for(const [b,name] of mapping){
    source.set(name,point(b));worldQ.set(name,b.getWorldQuaternion(new T.Quaternion()));
  }
  const sourcePose=new Map();
  for(const [b,name] of mapping){
    const child=b.children.find(k=>mapping.has(k));
    if(!child)continue;
    let axis=mapping.get(child),wide;
    const side=name.startsWith('Right')?'Right':'Left';
    if(name==='Hips'||name.startsWith('Spine')){
      axis=name==='Hips'?'Spine':name==='Spine'?'Spine1':name==='Spine1'?'Spine2':'Neck';wide=['LeftArm','RightArm'];
    }else if(name.endsWith('Hand')||name.endsWith('ForeArm')||name.endsWith('Arm')){
      if(name.endsWith('Hand'))axis=side+'HandMiddle1';
      wide=[side+'HandIndex1',side+'HandThumb1'];
    }
    if(!home.has(axis))continue;
    const a=source.get(axis).clone().sub(source.get(name)),c=home.get(axis).clone().sub(home.get(name));
    let alignment;
    if(wide&&home.has(wide[0])&&home.has(wide[1])){
      const src=frameAxes(a.clone(),source.get(wide[0]).clone().sub(source.get(wide[1])));
      const dst=frameAxes(c.clone(),home.get(wide[0]).clone().sub(home.get(wide[1])));
      if(src&&dst)alignment=dst.multiply(src.invert());
    }
    if(!alignment)alignment=new T.Quaternion().setFromUnitVectors(a.normalize(),c.normalize());
    sourcePose.set(b,alignment.multiply(worldQ.get(name)));
  }
  // Evaluate in hierarchy order, keeping the native rest segment lengths, including all fingers.
  const local=new Map();
  for(const [b,name] of mapping){
    if(name==='Hips')b.position.copy(b.parent.worldToLocal(home.get(name).clone()));
    if(sourcePose.has(b))b.quaternion.copy(b.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(sourcePose.get(b)));
    b.updateMatrixWorld(true);
    local.set(b,{position:b.position.clone(),rotation:b.quaternion.clone()});
  }
  return local;
}

function dress(material,variant){
  const name=material.name;
  // Both instrument housings are white; the screen and skin-contact liners keep their own materials.
  if(name==='Textured cuff'){
    material.color.setHex(0xf6f6f6);
    material.roughness=variant==='motion'?.71:.84;
    if(variant==='motion')finishWeave(material,true);
  }else if(name==='血氧仪 / 石墨灰细纹外壳'){
    material.color.setHex(0xf9f9f9);
    material.roughness=variant==='motion'?.34:.46;
  }else if(name==='血氧仪 / 下夹壳'){
    material.color.setHex(0xe5e5e5);
  }else if(name==='血氧仪 / 转轴端盖'){
    material.color.setHex(0xeaeaea);
  }
  if(name.includes('Gold_Satin')){
    material.color.set(variant==='plane'?0xbdad96:0xa08b70);
    material.metalness=variant==='plane'?.76:.72;
    material.roughness=variant==='plane'?.43:.49;
    if(variant==='motion')finishGold(material);
  }
  // The light outfit keeps the source weave and the embedded white ink.
  if(variant==='motion' && /Charcoal_Top|chest.print|Training_Trousers/i.test(name))finishWeave(material);
  if(variant!=='plane')return;
  if(name.includes('Crew_Neck'))material.color.set(0x9c917c);
  const shirt=/Charcoal_Top|chest.print/i.test(name),pants=name.includes('Training_Trousers');
  if(!shirt&&!pants)return;
  const tint=new T.Color(shirt?0xab9e87:0x9b8c73);
  const compile=material.onBeforeCompile.bind(material),priorKey=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>priorKey+(shirt?'|r4-light-shirt':'|r4-light-trousers');
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.garmentTint={value:tint};
    shader.fragmentShader='uniform vec3 garmentTint;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\nfloat dye=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));'+
      'diffuseColor.rgb=mix(garmentTint*clamp(.88+dye,.77,1.16),diffuseColor.rgb,smoothstep(.20,.62,dye));');
  };
}

function dispose(group){
  const geometries=new Set(),materials=new Set(),textures=new Set(),skeletons=new Set();
  group.traverse(o=>{
    if(o.geometry)geometries.add(o.geometry);
    if(o.skeleton)skeletons.add(o.skeleton);
    for(const mat of [].concat(o.material||[]))materials.add(mat);
  });
  for(const m of materials){for(const value of Object.values(m))if(value?.isTexture)textures.add(value);m.dispose();}
  for(const t of textures){t.dispose();t.source?.data?.close?.();}
  for(const g of geometries)g.dispose();
  for(const s of skeletons)s.dispose();
  group.removeFromParent();
}

export function makeR4(scene,figure,variant){
  const cache=new Map(),loader=new GLTFLoader();
  const homeJoints=new Map(figure.bones.map(b=>[b.name,point(b)]));
  let manifest,dead=false;
  async function load(id){
    if(cache.has(id)){
      const cached=cache.get(id);cache.delete(id);cache.set(id,cached);
    }else cache.set(id,read(id).catch(error=>{cache.delete(id);throw error;}));
    return cache.get(id);
  }
  async function read(id){
    if(!manifest)manifest=fetch(url('manifest.json')).then(r=>{if(!r.ok)throw Error('Missing R4 manifest');return r.json();}).catch(e=>{manifest=null;throw e;});
    const key=files[id], info=(await manifest)[key];
    if(!info)throw Error('Missing R4 project '+id);
    const gltf=await loader.loadAsync(url(info.file));
    if(dead){dispose(gltf.scene);throw Error('Stage closed');}
    const group=gltf.scene,mixer=new T.AnimationMixer(group);
    if(variant==='motion'&&(id==='bp'||id==='oxygen'))fitMeasurementChair(group);
    const materials=new Set(),props=new Map(),bones=new Map();
    const known=figure.bones.map(b=>b.name).sort((a,b)=>b.length-a.length);
    group.traverse(o=>{
      if(o.isBone&&!o.name.startsWith('R4Roll_')){
        const name=known.find(n=>o.name.endsWith(n));
        if(name&&!bones.has(name))bones.set(name,o);
      }
      if(!o.isMesh)return;
      o.frustumCulled=false;
      for(const m of [].concat(o.material)){
        if(!materials.has(m)){dress(m,variant);materials.add(m);}
        if(!/V25/i.test(m.name))props.set(m,{opacity:m.opacity,transparent:m.transparent,depthWrite:m.depthWrite});
      }
    });
    if(!bones.has('Hips')||!gltf.animations.length){dispose(group);throw Error('Incomplete R4 rig for '+id);}
    const showReactionGrid=id==='agility'&&variant==='motion'?createReactionGrid(group,props):null;
    const actions=gltf.animations.map(clip=>mixer.clipAction(clip));
    actions.forEach(a=>{a.setLoop(T.LoopOnce,1);a.clampWhenFinished=true;a.play();});
    // Jump preparation only shows how to stand before entering the camera ring.
    // Its capture screen advances through the jump poses on its own events.
    const duration=id==='jump'?0:info.duration;
    const bridge=id==='jump'?1.15:id==='pushups'?.94:.45;
    const authoredPose=new Map();
    function animate(time){
      // Three.js skips writing unchanged tracks. Undo the last bridge blend
      // before sampling, including when the cursor remains on frame one.
      for(const [bone,p] of authoredPose){bone.position.copy(p.position);bone.quaternion.copy(p.rotation);}
      for(const a of actions){a.paused=false;a.enabled=true;}
      mixer.setTime(clamp(time,0,info.duration));
      for(const b of bones.values()){
        if(!authoredPose.has(b))authoredPose.set(b,{position:vec(),rotation:new T.Quaternion()});
        const p=authoredPose.get(b);p.position.copy(b.position);p.rotation.copy(b.quaternion);
      }
      group.updateMatrixWorld(true);
    }
    animate(0);
    const neutral=overviewPose(bones,homeJoints);
    group.visible=false;
    scene.add(group);
    function snapshot(){
      const pose=new Map();
      for(const [name,b] of bones)pose.set(name,{position:b.position.clone(),rotation:b.quaternion.clone()});
      return pose;
    }
    function blendPose(pose,weight){
      for(const [name,p] of pose){
        const b=bones.get(name);
        if(b){b.position.lerp(p.position,weight);b.quaternion.slerp(p.rotation,weight);}
      }
    }
    let takeoff,descent;
    function flight(time){
      // Keep the measured clip's launch / landing and replace the tucked apex.
      // The two bounding poses are sampled from this rig in the same camera.
      const begin=40/info.fps,end=57/info.fps;
      if(time<=begin||time>=end)return;
      if(!takeoff){
        animate(begin);takeoff=snapshot();
        animate(end);descent=snapshot();
      }
      const t=(time-begin)/(end-begin);
      blendPose(takeoff,1);blendPose(descent,t);
      const hip=bones.get('Hips');
      const p=point(hip);p.y+=.5*9.81*(end-begin)**2*t*(1-t);
      hip.position.copy(hip.parent.worldToLocal(p));
      group.updateMatrixWorld(true);
    }
    function sample(cursor,homeBlend=0,preview=null){
      showReactionGrid?.(Boolean(preview));
      const clipTime=clamp(cursor-bridge,0,preview?info.duration:duration);
      animate(clipTime);
      if(preview&&id==='jump')flight(clipTime);
      const authored=(1-homeBlend)*smooth(cursor/bridge);
      if(preview?.entry && preview.mix<1){
        blendPose(preview.entry,1-preview.mix);
        group.updateMatrixWorld(true);
      }
      if(authored<1){
        for(const [b,ref] of neutral){
          b.position.lerp(ref.position,1-authored);b.quaternion.slerp(ref.rotation,1-authored);
        }
        group.updateMatrixWorld(true);
      }
      const alpha=smooth(authored)*(preview?.opacity??1);
      for(const [m,original] of props){
        const transparent=original.transparent||alpha<.999;
        if(m.transparent!==transparent){m.transparent=transparent;m.needsUpdate=true;}
        m.opacity=original.opacity*alpha;m.depthWrite=original.depthWrite&&alpha>.01;
      }
      return Math.min(info.frames,Math.round(clipTime*info.fps)+1);
    }
    function preparationCamera(detail){
      animate(duration);
      const world=name=>point(bones.get(name));
      const camera=info.camera;
      const forward=vec().fromArray(camera.forward).normalize();
      const position=vec().fromArray(camera.position);
      const at=position.clone().addScaledVector(forward,world('Hips').sub(position).dot(forward));
      const dir=forward.negate(),deg=T.MathUtils.radToDeg;
      const result={target:at,yaw:deg(Math.atan2(-dir.x,dir.z)),pitch:deg(Math.asin(clamp(dir.y,-1,1))),height:camera.height*1.5,x:.60,y:.423};
      if(id==='jump'||id==='pushups'){result.x=.51;result.y=.46;result.height=camera.height*1.15;}
      if(id==='agility'){result.x=.56;result.y=.43;}
      if(id==='lung'){result.target=world('Neck');result.height=1.70;result.x=.64;result.y=.46;}
      if(id==='oxygen'){
        // From the index-finger side, the clip remains visible even in the seated overview.
        Object.assign(result,{yaw:22,pitch:15,height:camera.height*1.34,x:.49,y:.388});
      }
      if(detail==='contact'){
        if(id==='bp'){result.target=world('LeftArm').lerp(world('LeftForeArm'),.68);Object.assign(result,{height:.88,yaw:-62,pitch:10,x:.67,y:.51});}
        if(id==='oxygen'){
          // Use the camera from the reviewed R4 close-up. In Blender space it
          // looks from (-.88,-1.70,.12), facing the display on the fingernail side.
          let windowMesh;
          group.traverse(o=>{if(o.isMesh&&[].concat(o.material).some(m=>m.name.includes('熄屏观测窗')))windowMesh=o;});
          result.target=windowMesh?new T.Box3().setFromObject(windowMesh,true).getCenter(vec()):world('LeftHandIndex3');
          Object.assign(result,{height:.35,yaw:27.37,pitch:3.59,x:.565,y:.47});
        }
        if(id==='lung'){result.target=world('LeftHand').lerp(world('Head'),.40);Object.assign(result,{height:.80,yaw:-37,pitch:8,x:.63,y:.49});}
      }
      return result;
    }
    return {group,id,bone:name=>bones.get(name),duration:bridge+duration,bridge,clipLength:info.duration,fps:info.fps,snapshot,sample,preparationCamera,dispose(){mixer.stopAllAction();mixer.uncacheRoot(group);dispose(group);}};
  }
  return {load,trim(active,previous){
    for(const [id,pending] of cache){
      if(cache.size<=2)break;
      if(id===active||id===previous)continue;
      cache.delete(id);pending.then(asset=>asset.dispose(),()=>{});
    }
  },dispose(){dead=true;for(const value of cache.values())value.then(asset=>asset.dispose(),()=>{});cache.clear();}};
}
