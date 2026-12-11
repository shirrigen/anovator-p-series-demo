import * as T from './three/three.module.js';

const base=new URL('./shoulder-surface/',import.meta.url);
async function read(file,format) {
  const response=await fetch(new URL(file,base));
  if(!response.ok)throw Error('Could not load shoulder surface '+file);
  return response[format]();
}

// These samples are in actor space, after Blender's cloth and skin correctives.
// Substitute them after skinning so the arm is not rotated a second time.
function attach(material,weight) {
  const compile=material.onBeforeCompile.bind(material);
  const cacheKey=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>cacheKey+'/fitted-shoulder-v1';
  material.defaultAttributeValues={...material.defaultAttributeValues,
    shoulderTarget:[0,0,0,0],shoulderNormal:[0,0,0]};
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.shoulderWeight=weight;
    shader.vertexShader='attribute vec4 shoulderTarget; attribute vec3 shoulderNormal; uniform float shoulderWeight;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader
      .replace('#include <defaultnormal_vertex>',
        'objectNormal=mix(objectNormal,shoulderNormal,shoulderWeight*shoulderTarget.w);\n#include <defaultnormal_vertex>')
      .replace('#include <project_vertex>',
        'transformed=mix(transformed,shoulderTarget.xyz,shoulderWeight*shoulderTarget.w);\n#include <project_vertex>');
  };
  material.needsUpdate=true;
}

export async function loadShoulderSurface(actor) {
  const [meta,buffer]=await Promise.all([read('manifest.json','json'),read('surface.bin','arrayBuffer')]);
  const frames=meta.frames.length;
  const parts=meta.parts.map(part=>{
    const mesh=actor.getObjectByName(part.name);
    if(mesh?.geometry.attributes.position.count!==part.vertices)throw Error('Shoulder topology mismatch: '+part.name);
    const ids=new Uint16Array(buffer,part.indicesByteOffset,part.count);
    const components=frames*part.count*3;
    const positions=new Int16Array(buffer,part.positionsByteOffset,components);
    const normals=new Int16Array(buffer,part.normalsByteOffset,components);
    const target=new T.BufferAttribute(new Float32Array(part.vertices*4),4).setUsage(T.DynamicDrawUsage);
    const normal=new T.BufferAttribute(new Float32Array(part.vertices*3),3).setUsage(T.DynamicDrawUsage);
    for(const id of ids){
      if(id>=part.vertices)throw Error('Invalid shoulder surface vertex for '+part.name);
      target.array[id*4+3]=1;
    }
    return {mesh,ids,positions,normals,target,normal};
  });
  const weight={value:0};
  for(const part of parts){
    part.mesh.geometry.setAttribute('shoulderTarget',part.target);
    part.mesh.geometry.setAttribute('shoulderNormal',part.normal);
  }
  for(const mat of new Set(parts.map(p=>p.mesh.material)))attach(mat,weight);

  let previous=-1;
  return function apply(sample,strength){
    weight.value=strength;
    if(!strength || sample===previous)return;
    previous=sample;
    const f=T.MathUtils.clamp(sample,0,1)*(frames-1);
    const lo=Math.floor(f),hi=Math.min(frames-1,lo+1),b=f-lo,a=1-b;
    for(const {ids,positions,normals,target,normal} of parts){
      const stride=ids.length*3;
      for(let i=0;i<ids.length;i++){
        const id=ids[i],lower=lo*stride+i*3,upper=hi*stride+i*3;
        for(let k=0;k<3;k++){
          target.array[id*4+k]=meta.positionUnit*(a*positions[lower+k]+b*positions[upper+k]);
          normal.array[id*3+k]=meta.normalUnit*(a*normals[lower+k]+b*normals[upper+k]);
        }
      }
      target.needsUpdate=true;normal.needsUpdate=true;
    }
  };
}
