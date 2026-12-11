import * as T from './three/three.module.js';

const up=new T.Vector3(0,1,0);
const axis=(a,b)=>new T.Vector3().subVectors(b,a).normalize();
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);

export function makeEquipment(scene,figure){
  const groups={};
  function graspAt(key,side,center,direction) {
    const fit=figure.grasp[key], hand=figure.bone(side+'Hand');
    center.fromArray(fit.center);hand.localToWorld(center);
    direction.fromArray(fit.direction).transformDirection(hand.matrixWorld);
  }
  const material=(hex,metal=.25,rough=.53)=>new T.MeshStandardMaterial({color:hex,metalness:metal,roughness:rough});
  function part(name,build){
    const root=new T.Group();root.name=name;
    const graphite=material(0x383c3d,.14,.70), metal=material(0x909291,.74,.35), accent=material(0x997d51,.51,.48), rubber=material(0x262725,.06,.89);
    const kit={graphite,metal,accent,rubber};
    function mesh(g,m,x,y,z){const obj=new T.Mesh(g,m);obj.position.set(x,y,z);root.add(obj);return obj;}
    function cube(w,h,d,m,x,y,z,bevel=.005){
      const shape=new T.Shape(),r=Math.min(bevel,w/2-.00001,h/2-.00001);
      shape.moveTo(-w*.5+r,-h*.5);
      shape.lineTo(w*.5-r,-h*.5);shape.quadraticCurveTo(w*.5,-h*.5,w*.5,-h*.5+r);
      shape.lineTo(w*.5,h*.5-r);shape.quadraticCurveTo(w*.5,h*.5,w*.5-r,h*.5);
      shape.lineTo(-w*.5+r,h*.5);shape.quadraticCurveTo(-w*.5,h*.5,-w*.5,h*.5-r);
      shape.lineTo(-w*.5,-h*.5+r);shape.quadraticCurveTo(-w*.5,-h*.5,-w*.5+r,-h*.5);
      const g=new T.ExtrudeGeometry(shape,{depth:d,bevelEnabled:true,bevelSegments:2,bevelThickness:Math.min(r*.35,d*.22),bevelSize:r*.35,curveSegments:3});
      g.translate(0,0,-d*.5);return mesh(g,m,x,y,z);
    }
    function rod(a,b,r,m){
      const delta=vec().subVectors(b,a),center=vec().addVectors(a,b).multiplyScalar(.5);
      const obj=mesh(new T.CylinderGeometry(r,r,delta.length(),16),m,center.x,center.y,center.z);
      obj.quaternion.setFromUnitVectors(up,delta.normalize());return obj;
    }
    const update=build(root,{...kit,mesh,cube,rod});
    scene.add(root);root.visible=false;
    groups[name]={root,update,materials:Object.values(kit)};
  }
  part('chair',(root,{cube,rod,graphite,metal})=>{
    // The seat is registered to the end of the foot-planted sit, in room space.
    root.position.z = -.342;
    cube(.42,.041,.435,graphite,0,.432,-.055,.026);
    const back=cube(.398,.34,.040,graphite,0,.69,-.275,.033);back.rotation.x=-.095;
    for(const side of [-1,1]){
      rod(vec(side*.17,.435,.12),vec(side*.194,.014,.155),.012,metal);
      rod(vec(side*.17,.45,-.227),vec(side*.19,.014,-.264),.012,metal);
      rod(vec(side*.17,.435,-.225),vec(side*.168,.80,-.286),.009,metal);
    }
  });
  part('table',(root,{cube,rod,graphite,metal})=>{
    // Keep the arm rest fixed while the arm settles on the top. Extending it
    // under the hand leaves room for the upper arm and avoids the torso.
    root.position.set(.279, .763, -.208);
    cube(.226,.029,.35,graphite,0,0,0,.016);
    rod(vec(.065,-.018,.03),vec(.065,-.742,.03),.014,metal);
    cube(.205,.017,.19,graphite,.055,-.747,.03,.018);
  });
  part('cuff',(_,{mesh,cube,graphite,metal,accent})=>{
    const rings=figure.fit.cuffRings, width=rings[0].length;
    const geometry=new T.BufferGeometry(), triangles=[];
    for(let k=0;k<rings.length-1;k++)for(let j=0;j<width;j++){
      const a=k*width+j, b=k*width+(j+1)%width;
      triangles.push(a,b,a+width,b,b+width,a+width);
    }
    geometry.setAttribute('position',new T.Float32BufferAttribute(rings.flat(2),3));
    geometry.setIndex(triangles);geometry.computeVertexNormals();graphite.side=T.DoubleSide;
    mesh(geometry,graphite,0,0,0);
    const edge=vec(...rings[2][0]);
    cube(.007,.069,.025,metal,edge.x+.003,edge.y,edge.z,.003);
    cube(.004,.012,.012,accent,edge.x+.008,edge.y+.016,edge.z,.002);
    return root=>{
      const bone=figure.bone('LeftArm');
      bone.getWorldPosition(root.position);
      bone.getWorldQuaternion(root.quaternion);
    };
  });
  part('clip',(_,{cube,graphite,metal,accent})=>{
    cube(.033,.017,.051,graphite,0,.012,0,.006);
    cube(.030,.009,.050,metal,0,-.006,0,.004);
    cube(.018,.002,.019,accent,0,.022,-.004,.003);
    return root=>{
      const base=figure.point('LeftHandIndex2'),tip=figure.point('LeftHandIndex4');root.position.copy(base).lerp(tip,.76);
      const forward=axis(base,tip),right=vec().crossVectors(up,forward).normalize(),top=vec().crossVectors(forward,right).normalize();
      root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(right,top,forward));
    };
  });
  part('electrodes',(root,{rod,mesh,cube,rubber,metal,graphite,accent})=>{
    const grips=[];
    for(const side of ['Left','Right']){
      const handle=new T.Group();root.add(handle);
      const length=.126;
      const shaft=rod(vec(0,0,-length/2),vec(0,0,length/2),.020,rubber);
      const fingerPad=rod(vec(.004,0,-.052),vec(.004,0,.049),.0202,metal);
      const thumbPad=rod(vec(0,0,.063),vec(0,0,.066),.017,metal);
      for(const p of [shaft,fingerPad,thumbPad])handle.add(p);
      grips.push({side,handle});
    }
    // Four separate contact surfaces, indexed to the source figure heel and forefoot.
    const platform=cube(.48,.345,.018,graphite,0,-.016,.030,.034);
    platform.rotation.x=-Math.PI/2;
    const feet=[];
    for(const side of ['Left','Right']){
      const back=cube(.109,.090,.002,metal,0,-.001,0,.020);
      const front=cube(.129,.093,.002,metal,0,-.001,0,.020);
      back.rotation.x=front.rotation.x=-Math.PI/2;
      feet.push({side,back,front});
    }
    return ()=>{
      for(const {side,handle} of grips){
        const middle=figure.point(side+'HandMiddle1'),distal=figure.point(side+'HandMiddle3');
        const tip=figure.point(side+'HandThumb4').add(vec(side==='Left'?-.003:.003,-.003,-.003));
        handle.position.copy(middle).lerp(distal,.48);
        const across=vec().subVectors(tip,handle.position);
        handle.scale.z=across.length()/.066;
        handle.quaternion.setFromUnitVectors(vec(0,0,1),across.normalize());
      }
      for(const {side,back,front} of feet){
        const heel=figure.point(side+'Foot'),toe=figure.point(side+'ToeBase');
        const sign=side==='Left'?1:-1;
        back.position.x=heel.x+sign*.020;back.position.z=heel.z+.026;
        front.position.x=toe.x+sign*.038;front.position.z=toe.z+.057;
      }
    };
  });
  for(const side of ['Left','Right']){
    part('grip'+side,(_,{rod,cube,graphite,metal,accent,rubber})=>{
      cube(.040,.029,.073,graphite,0,.013,.014,.009);
      cube(.024,.003,.030,accent,0,.030,.013,.003);
      for(const z of [-.043,.059]){
        rod(vec(0,-.003,z),vec(0,-.086,z),.006,metal);
      }
      rod(vec(0,-.074,-.044),vec(0,-.074,.059),.010,rubber);
      rod(vec(0,-.031,-.040),vec(0,-.031,.055),.012,metal);
      const center=vec(),across=vec(),normal=vec(),vertical=vec();
      return root=>{
        graspAt('grip'+side.toLowerCase(),side,center,across);
        normal.crossVectors(up,across).normalize();
        vertical.crossVectors(across,normal).normalize();
        root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(normal,vertical,across));
        root.position.copy(center).addScaledVector(vertical,.031);
      };
    });
  }
  part('mouthpiece',(_,{rod,graphite,metal})=>{
    // Seat the body of the demonstration device across the pocket formed by
    // the fingers. Its angled mouth stem leaves the back of the hand clear.
    const barrel=rod(vec(0,0,0),vec(0,1,0),.014,graphite);
    const stem=rod(vec(0,0,0),vec(0,1,0),.012,graphite);
    const tip=rod(vec(0,0,0),vec(0,1,0),.009,metal);
    const hand=vec(),along=vec(),front=vec(),back=vec(),lip=vec(),join=vec(),delta=vec();
    const mouthOffset=vec(...figure.fit.headToMouth);
    function segment(part,a,b) {
      delta.subVectors(b,a);
      part.position.copy(a).lerp(b,.5);
      part.scale.y=delta.length();
      part.quaternion.setFromUnitVectors(up,delta.normalize());
    }
    return ()=>{
      graspAt('lungleft','Left',hand,along);
      front.copy(hand).addScaledVector(along,.050);back.copy(hand).addScaledVector(along,-.042);
      lip.copy(mouthOffset);figure.bone('Head').localToWorld(lip);
      lip.addScaledVector(delta.subVectors(front,lip).normalize(),.016);
      join.copy(lip).lerp(front,.22);
      segment(barrel,back,front);segment(stem,front,join);segment(tip,join,lip);
    };
  });
  return {ids:Object.keys(groups),update(weights){
    for(const [key,item] of Object.entries(groups)){
      const a=weights[key]||0;
      item.root.visible=a>.008;
      if(!item.root.visible)continue;
      for(const m of item.materials){
        const transparent=a<.996;
        if(m.transparent!==transparent){m.transparent=transparent;m.depthWrite=!transparent;m.needsUpdate=true}
        m.opacity=a;
      }
      item.update?.(item.root);
    }
  },dispose(){for(const group of Object.values(groups)){
    group.root.traverse(o=>o.geometry?.dispose());group.materials.forEach(m=>m.dispose());
  }}};
}
