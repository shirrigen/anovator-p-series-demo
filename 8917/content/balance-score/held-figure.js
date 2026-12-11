import * as T from '/anovator-p-series-demo/8917/stage/three/three.module.js';

export async function loadHeldBalance(figure) {
  const load = async (name, method) => {
    const response = await fetch(new URL(name, import.meta.url));
    if (!response.ok) throw Error('Balance posture unavailable: ' + name);
    return response[method]();
  };
  const [manifest, data] = await Promise.all([load('held-pose.json','json'),load('held-pose.bin','arrayBuffer')]);
  const group = new T.Group();
  group.name = 'V25 balance · terminal pose';
  const projects = new Map(figure.actor.children.filter(m=>m.isMesh).map(m=>[m.name,m]));
  for (const part of manifest.parts) {
    const source = projects.get(part.name);
    if (!source) throw Error('Missing V25 material for ' + part.name);
    const geometry = new T.BufferGeometry();
    for (const attr of ['position','normal']) {
      geometry.setAttribute(attr,new T.BufferAttribute(new Float32Array(data,...part[attr]),3));
    }
    geometry.setIndex(new T.BufferAttribute(new Uint32Array(data,...part.index),1));
    for(const key of ['frontUv','backUv','printUv','printPanel']) {
      const attribute=source.geometry.getAttribute(key);
      if(attribute && attribute.count===part.count) geometry.setAttribute(key,attribute);
    }
    const mesh=new T.Mesh(geometry,figure.heldMaterials.get(source.material));
    mesh.name=part.name;
    group.add(mesh);
  }
  group.visible=false;
  return group;
}
