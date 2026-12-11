import * as T from './three/three.module.js';
import {makeVolumeSkin} from './volume-skin.js';
import {finishGold,finishWeave} from './surface-finish.js';

const asset = name => new URL(name, import.meta.url);
const v = values => new T.Vector3(...values);
const identity = () => new T.Quaternion();

function clothMaterial(color, fabric, badge, printed) {
  const material = new T.MeshStandardMaterial({color, metalness:.035, roughness:.88});
  material.customProgramCacheKey = () => printed ? 'shirt-print' : 'trouser-weave';
  material.onBeforeCompile = s => {
    s.uniforms.fabricMap={value:fabric};
    s.uniforms.chestPrint={value:badge};
    const artwork = printed ? 'attribute vec2 printUv; attribute float printPanel; varying vec2 vPrint; varying float vPanel;' : '';
    s.vertexShader = artwork + 'attribute vec2 frontUv; attribute vec2 backUv; varying vec2 vFront; varying vec2 vBack; varying float vSide;\n' + s.vertexShader;
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFront=frontUv; vBack=backUv; vSide=smoothstep(-.35,.35,normal.z);' + (printed?'vPrint=printUv;vPanel=printPanel;':''));
    s.fragmentShader = 'uniform sampler2D fabricMap; uniform sampler2D chestPrint; varying vec2 vFront; varying vec2 vBack; varying float vSide;\n'+(printed?'varying vec2 vPrint; varying float vPanel;\n':'')+s.fragmentShader;
    const mark=printed ? 'if(vPanel>.98 && min(vPrint.x,vPrint.y)>=0. && max(vPrint.x,vPrint.y)<=1.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.79,.79,.75),texture2D(chestPrint,vPrint).r);' : '';
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nfloat yarn=mix(texture2D(fabricMap,vBack).r,texture2D(fabricMap,vFront).r,vSide); diffuseColor.rgb*=clamp(.81+yarn*.45,.64,1.25);'+mark);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nvec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);vec3 sx=cross(dy,normal),sy=cross(normal,dx);float det=dot(dx,sx);vec3 weave=sign(det)*(dFdx(yarn)*sx+dFdy(yarn)*sy);normal=normalize(abs(det)*normal-.0016*weave);');
  };
  return material;
}

export async function makeFigure(variant) {
  const loader=new T.TextureLoader();
  async function download(name,type) {
    const response=await fetch(asset(name));
    if(!response.ok) throw Error('Missing v25 resource: '+name+' '+response.status);
    return response[type]();
  }
  const [data,buffer,badge,fabric,trousers,fit,grasp,shirtHem,uniform]=await Promise.all([
    download('v25.json','json'),download('v25.bin','arrayBuffer'),
    loader.loadAsync(asset('badge.png').href),loader.loadAsync(asset('fabric.png').href),
    download('trouser-skin.bin','arrayBuffer'),download('accessory-fit.json','json'),download('grasp-fit.json','json'),download('shirt-hem-skin.bin','arrayBuffer'),
    download('v25-uniform-r4.bin','arrayBuffer')
  ]);
  const actor=new T.Group(), skeletonRoot=new T.Group();
  const rest=data.bones.map(b=>v(b.rest));
  const bones=data.bones.map(b=>Object.assign(new T.Bone(),{name:b.name}));
  const byName=Object.fromEntries(bones.map((b,i)=>[b.name,i]));
  data.bones.forEach(({parent},i)=>{
    const p=parent<0?skeletonRoot:bones[parent];
    bones[i].position.copy(rest[i]); if(parent>=0)bones[i].position.sub(rest[parent]);
    p.add(bones[i]);
  });
  actor.add(skeletonRoot);
  actor.updateMatrixWorld(true);
  const skeleton=new T.Skeleton(bones);
  const plane=variant==='plane';
  const skin=new T.MeshStandardMaterial({color:plane?0xbdad96:0xa08b70,metalness:plane?.76:.72,roughness:plane?.43:.49,envMapIntensity:1.12});
  if(variant==='motion')finishGold(skin);
  const shirt=clothMaterial(plane?0xab9e87:0x454544,fabric,badge,true);
  const pants=clothMaterial(plane?0x9b8c73:0x373937,fabric,badge,false);
  if(variant==='motion'){finishWeave(shirt);finishWeave(pants);}
  const collar=new T.MeshStandardMaterial({color:plane?0x9c917c:0x434340,roughness:.95});
  // The evaluated balance mesh uses the same fabrics and metal, without a second skin deformation.
  const heldMaterials=new Map([skin,shirt,pants,collar].map(source=>{
    const copy=source.clone(), key=source.customProgramCacheKey();
    copy.onBeforeCompile=source.onBeforeCompile.bind(source);
    copy.customProgramCacheKey=()=>key+'/held';
    return [source,copy];
  }));
  const volume = makeVolumeSkin(skeleton);
  for(const m of [skin,shirt,pants,collar]) volume.attach(m);
  for(const part of data.meshes){
    const geo=new T.BufferGeometry();
    const attr=(key,field,Type,size,unit=false)=>{
      const [off,num]=part[field];
      geo.setAttribute(key,new T.BufferAttribute(new Type(buffer,off,num),size,unit));
    };
    attr('position','position',Float32Array,3);attr('normal','normal',Float32Array,3);
    attr('skinIndex','joints',Uint8Array,4);attr('skinWeight','weights',Uint8Array,4,true);
    if(part.name.includes('trousers') || part.name==='Native Tops'){
      const garment=part.name==='Native Tops'?shirtHem:trousers;
      const count=part.position[1]/3*4;
      if(garment.byteLength!==count*2) throw Error('v25 garment weights do not match the geometry');
      geo.setAttribute('skinIndex',new T.BufferAttribute(new Uint8Array(garment,0,count),4));
      geo.setAttribute('skinWeight',new T.BufferAttribute(new Uint8Array(garment,count,count),4,true));
    }
    if(part.front){attr('frontUv','front',Float32Array,2);attr('backUv','back',Float32Array,2);}
    if(part.name==='Native Tops'){
      const count=part.vertices;
      if(uniform.byteLength!==count*9*4)throw Error('R4 shirt does not match the v25 topology');
      const revised=(name,first,width)=>geo.setAttribute(name,new T.BufferAttribute(new Float32Array(uniform,first*count*4,width*count),width));
      revised('position',0,3);revised('normal',3,3);revised('printUv',6,2);revised('printPanel',8,1);
    }
    const [off,num]=part.indices;
    geo.setIndex(new T.BufferAttribute(new Uint16Array(buffer,off,num),1));
    const material=part.name.includes('Tops')?shirt:part.name.includes('trousers')?pants:part.name.includes('band')?collar:skin;
    const mesh=new T.SkinnedMesh(geo,material);
    mesh.name=part.name;mesh.frustumCulled=false;
    actor.add(mesh);mesh.bind(skeleton,new T.Matrix4());
  }
  const bone=name=>bones[byName[name]];
  const point=name=>bone(name).getWorldPosition(new T.Vector3());
  const blank=()=>({offset:new T.Vector3(),rotations:bones.map(identity)});
  function compute(poseFn){
    const p=blank();
    const parentRot=i=>{
      const parent=data.bones[i].parent;
      if(parent<0)return identity();
      return parentRot(parent).multiply(p.rotations[parent]);
    };
    function aim(name,child,direction){
      const i=byName[name],j=byName[child],parent=parentRot(i);
      const from=rest[j].clone().sub(rest[i]).normalize();
      const target=v(direction).normalize().applyQuaternion(parent.clone().invert());
      p.rotations[i].setFromUnitVectors(from,target);
    }
    function twist(name,child,acrossA,acrossB,width,amount){
      const i=byName[name],pWorld=parentRot(i),q=pWorld.clone().multiply(p.rotations[i]);
      const forward=rest[byName[child]].clone().sub(rest[i]).normalize().applyQuaternion(q);
      const lateral=rest[byName[acrossA]].clone().sub(rest[byName[acrossB]]).normalize().applyQuaternion(q);
      const desired=v(width);
      lateral.addScaledVector(forward,-lateral.dot(forward)).normalize();
      desired.addScaledVector(forward,-desired.dot(forward)).normalize();
      const angle=Math.atan2(forward.dot(lateral.clone().cross(desired)),lateral.dot(desired));
      const rotation=new T.Quaternion().setFromAxisAngle(forward,angle*amount);
      p.rotations[i].copy(pWorld.invert().multiply(rotation).multiply(q));
    }
    function turn(name,x=0,y=0,z=0){
      p.rotations[byName[name]].setFromEuler(new T.Euler(x,y,z));
    }
    function keep(name){const i=byName[name];p.rotations[i].copy(parentRot(i)).invert();}
    function basis(name,child,direction,width,secondA,secondB){
      const i=byName[name],parent=parentRot(i);
      const frame=(f,a)=>{
        f.normalize();a.addScaledVector(f,-a.dot(f)).normalize();
        return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(a,f.clone().cross(a).normalize(),f));
      };
      const start=frame(rest[byName[child]].clone().sub(rest[i]), rest[byName[secondA]].clone().sub(rest[byName[secondB]]));
      const target=frame(v(direction),v(width));
      p.rotations[i].copy(parent.invert().multiply(target).multiply(start.invert()));
    }
    poseFn({aim,turn,keep,basis,twist,p});
    return p;
  }
  const ankleLeft = byName.LeftFoot, ankleRight = byName.RightFoot;
  const support = rest[ankleLeft].clone().lerp(rest[ankleRight], .5);
  const feet = new T.Vector3(), oppositeFoot = new T.Vector3();
  let shoulderLoading, applyShoulderSurface;
  function prepareShoulderSurface(){
    if(!shoulderLoading)shoulderLoading=import('./shoulder-surface.js')
      .then(module=>module.loadShoulderSurface(actor))
      .then(apply=>{applyShoulderSurface=apply;})
      .catch(error=>{shoulderLoading=null;throw error;});
    return shoulderLoading;
  }
  function apply(p){
    skeletonRoot.position.copy(p.offset);
    bones.forEach((b,i)=>b.quaternion.copy(p.rotations[i]));
    actor.updateMatrixWorld(true);
    if (p.footPlant) {
      feet.setFromMatrixPosition(bones[ankleLeft].matrixWorld);
      oppositeFoot.setFromMatrixPosition(bones[ankleRight].matrixWorld);
      feet.lerp(oppositeFoot, .5);
      skeletonRoot.position.add(support).sub(feet);
      actor.updateMatrixWorld(true);
    }
    volume.update();
    applyShoulderSurface?.(p.shoulderSample||0,p.shoulderStrength||0);
  }
  return {heldMaterials,actor,bones,bone,point,blank,compute,apply,prepareShoulderSurface,fit,grasp,dispose(){
    for(const m of heldMaterials.values())m.dispose();
    actor.traverse(obj=>obj.geometry?.dispose());
    [volume,skeleton,skin,shirt,pants,collar,badge,fabric].forEach(x=>x.dispose());
  }};
}

export function studio(renderer,scene,variant='arc') {
  const motion=variant==='motion';
  const room=new T.Scene();
  room.background=new T.Color(motion?0x343a40:0x49484a);
  const panels=[];
  function panel(x,y,z,w,h,power,green=.98,blue=.95){
    const m=new T.MeshBasicMaterial({color:new T.Color().setRGB(power,power*green,power*blue),side:T.DoubleSide});
    const rect=new T.Mesh(new T.PlaneGeometry(w,h),m);
    rect.position.set(x,y,z);rect.lookAt(0,0,0);room.add(rect);panels.push(rect);
  }
  panel(-2.3,3.7,3.6,motion?3.3:5.1,4.7,motion?4.5:3.5);
  // A strip behind the shoulder gives the satin metal an elongated reflection.
  if(motion){
    panel(4,2,-3,1.45,5.4,3.4,.92,.80);
    panel(-3.2,1.1,-1.5,.72,4.7,1.65,1.07,1.19);
  }
  else panel(4,2,-3,3.9,5,.72);
  panel(3,.7,4,2.8,4,motion?.87:.56);
  panel(0,6,-.8,5,4,motion?1.46:1.25);
  const pmrem=new T.PMREMGenerator(renderer), env=pmrem.fromScene(room,.025,.1,20,{size:128});
  scene.environment=env.texture;pmrem.dispose();panels.forEach(p=>{p.geometry.dispose();p.material.dispose()});
  const key=new T.DirectionalLight(0xfff3dc,motion?1.85:1.60);key.position.set(-2.3,4.5,3.1);
  const fill=new T.DirectionalLight(motion?0xe0e9f2:0xe4e2df,motion?.50:.38);fill.position.set(2,.9,3);
  const rim=new T.DirectionalLight(0xffedcf,.84);rim.position.set(2.5,3,-2.2);
  scene.add(key,fill,rim,new T.HemisphereLight(0xfffbef,0x43423e,motion?.70:.56));
  return env;
}


