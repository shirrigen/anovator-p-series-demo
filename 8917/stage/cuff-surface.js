import * as T from './three/three.module.js';

const vec=()=>new T.Vector3();
export async function loadCuffPattern(){
  // bp.glb's Tailored cuff, expressed in upper-arm cylindrical coordinates.
  // Both shells share the original sewing stations, thickness and triangle indices.
  const response=await fetch(new URL('./r4-assets/cuff-pattern.bin',import.meta.url));
  if(!response.ok)throw Error('Cuff pattern unavailable');
  const bytes=await response.arrayBuffer(),[count,indices]=new Uint32Array(bytes,0,2);
  return {count,cut:new Float32Array(bytes,8,count*4),faces:new Uint16Array(bytes,8+count*16,indices)};
}

// Evaluate only the skinned surface near this arm, once per frozen pose.
// Each ray crosses the actual skin at its own height, so a bent elbow or
// rotated bicep does not emerge through a rigid cylinder from a different rig.
export function fitSleeve(scene,subject,pattern){
  const {root,bone}=subject;
  const start=bone('LeftArm').getWorldPosition(vec()),end=bone('LeftForeArm').getWorldPosition(vec());
  const axis=end.clone().sub(start),length=axis.length();axis.normalize();
  const side=start.clone().sub(bone('RightArm').getWorldPosition(vec()));
  side.addScaledVector(axis,-side.dot(axis));
  if(side.lengthSq()<.001){side.set(0,0,1);side.addScaledVector(axis,-side.dot(axis));}
  side.normalize();
  const across=vec().crossVectors(axis,side);
  const skin=[],cloth=[];
  root.traverse(obj=>{
    if(!obj.isSkinnedMesh)return;
    const mat=Array.isArray(obj.material)?obj.material[0]:obj.material;
    const isSkin=obj.name==='Gold mannequin'||/Gold_Satin/.test(mat.name);
    if(!isSkin && obj.name!=='Native Tops' && !/Charcoal_Top/.test(mat.name))return;
    const g=obj.geometry,idx=g.index.array,jo=g.attributes.skinIndex,we=g.attributes.skinWeight;
    const relevant=obj.skeleton.bones.map(b=>/Left(?:Fore)?Arm/i.test(b.name));
    const local=new Uint8Array(jo.count),points=[];
    for(let i=0;i<local.length;i++){
      for(let c=0;c<4;c++)if(we.getComponent(i,c)>.015 && relevant[jo.getComponent(i,c)]){local[i]=1;break;}
    }
    const world=i=>points[i]??(points[i]=obj.getVertexPosition(i,vec()).applyMatrix4(obj.matrixWorld));
    const axial=p=>(p.x-start.x)*axis.x+(p.y-start.y)*axis.y+(p.z-start.z)*axis.z;
    const triangles=isSkin?skin:cloth;
    for(let i=0;i<idx.length;i+=3){
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      if(!local[a]&&!local[b]&&!local[c])continue;
      const p=world(a),q=world(b),r=world(c),h=[axial(p),axial(q),axial(r)];
      const lo=Math.min(...h),hi=Math.max(...h);
      if(hi>.49*length && lo<.85*length)triangles.push({p,q,r,lo,hi});
    }
  });
  const hit=vec(),ray=new T.Ray();
  function surface(triangles,z){
    let nearest=Infinity;
    for(const {p,q,r,lo,hi} of triangles){
      if(z<lo||z>hi||!ray.intersectTriangle(p,q,r,false,hit))continue;
      const d=ray.origin.distanceTo(hit);
      if(d>.012 && d<nearest)nearest=d;
    }
    return nearest;
  }
  const {cut,count,faces}=pattern;
  const xyz=new Float32Array(count*6),colors=new Float32Array(count*6),vertex=vec();
  for(let i=0;i<count;i++){
    const t=cut[i*4],z=t*length;
    ray.origin.copy(start).addScaledVector(axis,z);
    ray.direction.copy(side).multiplyScalar(cut[i*4+1]).addScaledVector(across,cut[i*4+2]).normalize();
    const rawSkin=surface(skin,z),fabric=surface(cloth,z);
    let radius=Number.isFinite(rawSkin)?rawSkin:.061;
    if(fabric<radius+.018)radius=Math.max(radius,fabric);
    for(let k=0;k<2;k++){
      const j=i+count*k;
      ray.at(radius+.0036+(k?0:cut[i*4+3]),vertex).toArray(xyz,j*3);
      // The turned fabric edges catch light on a shallow, soft welt.
      const station=Math.floor(i/80);
      const dye=k?.67:station===0||station===14?.83:station===1||station===13?.92:1;
      colors[j*3]=colors[j*3+1]=colors[j*3+2]=dye;
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(xyz,3));
  geometry.setAttribute('color',new T.BufferAttribute(colors,3));
  geometry.setIndex(new T.BufferAttribute(faces,1));
  geometry.computeVertexNormals();
  const material=new T.MeshStandardMaterial({name:'Textured cuff · fitted',color:0xf6f6f6,roughness:.84,
    metalness:.09,side:T.DoubleSide,vertexColors:true});
  const band=new T.Mesh(geometry,material);band.name='Blood pressure cuff';band.visible=false;scene.add(band);
  return {show(alpha){
    band.visible=alpha>.001;material.opacity=alpha;
    const transparent=alpha<.995;
    if(material.transparent!==transparent){material.transparent=transparent;material.depthWrite=!transparent;material.needsUpdate=true;}
  },dispose(){band.removeFromParent();geometry.dispose();material.dispose();}};
}