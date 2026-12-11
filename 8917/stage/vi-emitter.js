import * as T from './three/three.module.js';

// Place the fixture in the subject's space at an overview cut. During a dolly
// or a cuff close-up the camera travels independently of the fixture.
export async function makeVIEmitter(scene,camera){
  const source=new URL('../home/assets/vi-emitter.svg',import.meta.url);
  const map=await new T.TextureLoader().loadAsync(source.href);
  map.colorSpace=T.SRGBColorSpace;
  const material=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false});
  const panel=new T.Mesh(new T.PlaneGeometry(1,1),material);
  panel.name='VI luminous hexagon';
  panel.renderOrder=-2;
  const lights=[new T.PointLight(0xfff2d9,.82,4),new T.PointLight(0xfff8e9,.68,4)];
  scene.add(panel,...lights);
  const up=new T.Vector3(0,1,0);
  // The light frames the upper body and clears the two centred text columns.
  const layouts={
    body:[169,120,.76],posture:[178,110,.68],bp:[181,122,.68],
    shoulder:[184,139,.68],agility:[151,109,.59],pushups:[184,178,.63],jump:[182,121,.67],
  };
  let overviewHeight=1;
  function place(shot,id){
    const [x,y,scale]=layouts[id] || [183,126,.68];
    overviewHeight=shot.height;
    const yaw=T.MathUtils.degToRad(shot.yaw),pitch=T.MathUtils.degToRad(shot.pitch);
    const normal=new T.Vector3(-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    const right=new T.Vector3().crossVectors(up,normal).normalize();
    const top=new T.Vector3().crossVectors(normal,right);
    const depth=.85;
    const height=shot.height+2*depth*Math.tan(T.MathUtils.degToRad(camera.fov/2));
    const width=height*camera.aspect;
    const pixel=height/640*scale;
    panel.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(right,top,normal));
    panel.position.copy(shot.target)
      .addScaledVector(right,(.5-shot.x)*shot.height*camera.aspect)
      .addScaledVector(top,(shot.y-.5)*shot.height)
      .addScaledVector(normal,-depth)
      .addScaledVector(right,(x/360-.5)*width)
      .addScaledVector(top,(.5-y/640)*height);
    panel.scale.set(336*pixel,321*pixel,1);
    lights.forEach((light,i)=>{
      light.position.copy(panel.position).addScaledVector(right,(i===0?-91:91)*pixel)
        .addScaledVector(top,(i===0?39:19)*pixel).addScaledVector(normal,.06);
    });
  }
  // A close view is exposed for the white instrument. Let the cropped
  // out-of-focus practical fall back while keeping its light on the subject.
  function expose(height){
    material.opacity=.26+.74*T.MathUtils.smoothstep(height/overviewHeight,.38,.92);
  }
  return {place,expose,dim(factor){material.opacity*=factor;},dispose(){
    scene.remove(panel,...lights);
    panel.geometry.dispose();material.dispose();map.dispose();
    for(const light of lights)light.dispose();
  }};
}
