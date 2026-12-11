import * as T from './three/three.module.js';
import {balanceClip} from './balance-clip.js';

async function data(name, type) {
  const response = await fetch(new URL(name,import.meta.url));
  if (!response.ok) throw Error('Unable to load balance asset '+name+' ('+response.status+')');
  return response[type]();
}

function shapeNormals(positions, index) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normals=g.attributes.normal.array;
  g.dispose();
  return normals;
}

export async function loadBalanceRefinement(figure) {
  const [arms, packed] = await Promise.all([
    data('balance-refined-arms.json','json'),
    data('balance-refined-knee.bin','arrayBuffer')
  ]);
  const mesh=figure.actor.getObjectByName('Fitted training trousers');
  const g=mesh.geometry, base=g.attributes.position.array;
  if (base.length!==25522*3 || packed.byteLength%14) throw Error('Balance corrective and trousers do not match');
  const rows=new DataView(packed);
  const delta=new Float32Array(base.length);
  for (let offset=0;offset<rows.byteLength;offset+=14) {
    const id=rows.getUint16(offset,true);
    if (id>=base.length/3) throw Error('Out-of-range knee vertex');
    for (let a=0;a<3;a++) delta[3*id+a]=rows.getFloat32(offset+2+4*a,true);
  }
  const finalPositions=base.map((v,i)=>v+delta[i]);
  const restNormals=shapeNormals(base,g.index);
  const normals=shapeNormals(finalPositions,g.index).map((v,i)=>v-restNormals[i]);
  const posAttr=new T.BufferAttribute(delta,3), normalAttr=new T.BufferAttribute(normals,3);
  posAttr.name=normalAttr.name='Right knee flex fabric';
  if (g.morphAttributes.position?.length) throw Error('Unexpected existing trouser corrective');
  g.morphTargetsRelative=true;
  g.morphAttributes.position=[posAttr];
  g.morphAttributes.normal=[normalAttr];
  mesh.updateMorphTargets();
  const hip=new T.Vector3(), knee=new T.Vector3(), ankle=new T.Vector3();
  const bones=['RightUpLeg','RightLeg','RightFoot'].map(n=>figure.bone(n));
  const onset=T.MathUtils.degToRad(12), full=T.MathUtils.degToRad(78.24);
  return {
    clip:{...balanceClip,rotations:{...balanceClip.rotations,...arms}},
    applyKnee(active) {
      if (!active) {mesh.morphTargetInfluences[0]=0;return;}
      hip.setFromMatrixPosition(bones[0].matrixWorld);
      knee.setFromMatrixPosition(bones[1].matrixWorld);
      ankle.setFromMatrixPosition(bones[2].matrixWorld);
      const angle=ankle.sub(knee).angleTo(knee.sub(hip));
      mesh.morphTargetInfluences[0]=Math.pow(T.MathUtils.clamp((angle-onset)/(full-onset),0,1),1.5);
    }
  };
}

