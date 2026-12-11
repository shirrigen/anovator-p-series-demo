import * as T from './three/three.module.js';

// All overview cameras share this world-space floor. Each pose supplies its own
// area shadow; the light pool and the receiver stay in place during a camera move.
export function makeOverviewGround(scene){
  const blank=new T.DataTexture(new Uint8Array([0,0,0,255]),1,1);
  blank.needsUpdate=true;
  const loader=new T.TextureLoader(),maps=new Map(),pending=new Map();
  const shadowBounds={value:new T.Vector3()};
  const material=new T.MeshBasicMaterial({color:0x484238,map:blank,transparent:true,depthWrite:false,toneMapped:false});
  material.onBeforeCompile=shader=>{
    shader.uniforms.shadowBounds=shadowBounds;
    shader.fragmentShader='uniform vec3 shadowBounds;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 ground=(vMapUv-.5)*vec2(9.,-9.);
      vec2 shadowUV=(ground+shadowBounds.xy)*shadowBounds.z;
      float blocked=texture2D(map,shadowUV).r;
      float direct=1.-smoothstep(0.,.90,blocked);
      diffuseColor.rgb*=.012+.988*direct;
      vec2 spread=(ground-vec2(-.32,-.48))*vec2(.79,.53);
      float light=exp(-.64*dot(spread,spread));
      float fade=1.-smoothstep(3.2,4.47,max(abs(ground.x),abs(ground.y)));
      diffuseColor.a*=.92*light*fade;
      if(diffuseColor.a<.003)discard;
    `);
  };
  const floor=new T.Mesh(new T.PlaneGeometry(9,9),material);
  floor.name='Overview contact floor';
  floor.rotation.x=-Math.PI/2;
  floor.renderOrder=-1;
  floor.visible=false;
  scene.add(floor);
  let disposed=false;
  function prepare(id){
    if(maps.has(id))return;
    if(pending.has(id))return pending.get(id);
    const file=id==='pushups'?'push-ground.png':'ground-'+id+'.png';
    const task=loader.loadAsync(id==='balance'?'/anovator-p-series-demo/8917/content/balance-score/held-ground.png':new URL('./r4-assets/'+file,import.meta.url).href)
      .then(texture=>{
        if(disposed){texture.dispose();return;}
        texture.flipY=false;
        maps.set(id,texture);
      })
      .catch(error=>console.warn('Overview shadow unavailable',id,error))
      .finally(()=>pending.delete(id));
    pending.set(id,task);
    return task;
  }
  function show(id){
    if(id==='pushups')shadowBounds.value.set(1.6,2,1/3.2);
    else shadowBounds.value.set(3.2,3.4,1/6.4);
    // The spirometer source has its sole plane 16.85 mm above the rig origin.
    floor.position.y=id==='lung'?.01685:0;
    material.map=maps.get(id)||blank;
    floor.visible=true;
  }
  return {prepare,show,hide(){floor.visible=false;},dispose(){
    disposed=true;
    scene.remove(floor);
    for(const map of maps.values())map.dispose();
    maps.clear();blank.dispose();floor.geometry.dispose();material.dispose();
  }};
}
