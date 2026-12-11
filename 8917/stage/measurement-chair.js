import * as T from './three/three.module.js';

// Dimensions in metres. The two seated clips share the same seat datum.
const centerX=.014;
const originalPart=/^(Seat|Chair back|Chair foot(?:\.\d+)?|Back rest post(?:\.\d+)?)$/;
const vec=(x,y,z)=>new T.Vector3(x,y,z);

// Rounded rectangular sections sampled in the plane of the pad. Rolling the
// perimeter into the underside gives the upholstery a continuous edge highlight.
function cushion(exponent,profile,surface){
  const pos=[],uv=[],indices=[],segments=72;
  function vertex(x,y,depth){
    pos.push(...surface(x,y,depth));
    uv.push(x*.5+.5,y*.5+.5);
  }
  vertex(0,0,profile[0][1]);
  for(const [radius,depth] of profile){
    for(let i=0;i<segments;i++){
      const angle=i*2*Math.PI/segments,c=Math.cos(angle),s=Math.sin(angle);
      const k=radius/Math.pow(Math.abs(c)**exponent+Math.abs(s)**exponent,1/exponent);
      vertex(c*k,s*k,depth);
    }
  }
  const bottom=pos.length/3;
  vertex(0,0,profile.at(-1)[1]);
  for(let i=0;i<segments;i++){
    const j=(i+1)%segments;
    indices.push(0,1+i,1+j);
    for(let ring=1;ring<profile.length;ring++){
      const inner=1+(ring-1)*segments,outer=inner+segments;
      indices.push(inner+i,outer+i,outer+j,inner+i,outer+j,inner+j);
    }
    const last=bottom-segments;
    indices.push(last+i,bottom,last+j);
  }
  return geometry(pos,indices,uv);
}

function geometry(pos,indices,uv){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  if(uv)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();return g;
}

// Oval, tapered metal sections follow the bend under the seat and into the shell.
// The principal axis stays across the chair through the whole bend.
function rail(points,width,depth,steps=24){
  const path=new T.CatmullRomCurve3(points),pos=[],indices=[],sides=16;
  for(let i=0;i<=steps;i++){
    const t=i/steps,p=path.getPointAt(t),tangent=path.getTangentAt(t);
    const across=vec(1,0,0).addScaledVector(tangent,-tangent.x).normalize();
    const normal=vec(0,0,0).crossVectors(tangent,across);
    for(let j=0;j<sides;j++){
      const a=j*2*Math.PI/sides;
      pos.push(...p.clone().addScaledVector(across,width(t)*Math.cos(a))
        .addScaledVector(normal,depth(t)*Math.sin(a)).toArray());
      if(i===steps)continue;
      const k=i*sides+j,n=i*sides+(j+1)%sides;
      indices.push(k,n,n+sides,k,n+sides,k+sides);
    }
  }
  for(let j=1;j<sides-1;j++)indices.push(0,j+1,j,steps*sides,steps*sides+j,steps*sides+j+1);
  return geometry(pos,indices);
}

function upholstery(){
  const size=64,pixels=new Uint8Array(size*size*4);
  let seed=34;
  for(let i=0;i<pixels.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const pore=seed>>>24;
    pixels.set([84+(pore>>1),209+(pore>>3),0,255],i);
  }
  const grain=new T.DataTexture(pixels,size,size);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.repeat.set(5,4);grain.generateMipmaps=true;
  grain.magFilter=T.LinearFilter;grain.minFilter=T.LinearMipmapLinearFilter;
  grain.needsUpdate=true;
  return new T.MeshStandardMaterial({name:'Warm mineral upholstery',color:0x74716d,
    roughness:.71,roughnessMap:grain,metalness:0,bumpMap:grain,bumpScale:.00052});
}

export function fitMeasurementChair(scene){
  for(const o of scene.children)if(originalPart.test(o.userData.name))o.visible=false;
  const chair=new T.Group();chair.name='Measurement chair';scene.add(chair);
  const pad=upholstery();
  const shell=new T.MeshStandardMaterial({name:'Smoked moulded shell',color:0x554e45,roughness:.41,metalness:.24});
  const alloy=new T.MeshStandardMaterial({name:'Satin smoke titanium',color:0x756d61,roughness:.36,metalness:.77});
  const foot=new T.MeshStandardMaterial({name:'Charcoal foot glides',color:0x302e2c,roughness:.87});
  function part(name,g,mat){const o=new T.Mesh(g,mat);o.name=name;chair.add(o);}
  const soft=[[.29,0],[.57,0],[.78,-.0007],[.90,-.0018],[.96,-.004],[.993,-.009],
    [1,-.014],[.997,-.020],[.976,-.025],[.91,-.028],[.62,-.028],[.31,-.028]];
  const rigid=[[.29,0],[.58,0],[.83,0],[.956,0],[.988,-.001],[1,-.004],
    [.997,-.008],[.975,-.012],[.92,-.013],[.65,-.013],[.32,-.013]];

  function seat(x,y,d){
    const thighRoll=.009*Math.exp(-((y+.68)**2)/.085)*(1-.45*x*x);
    const rise=thighRoll+.017*Math.abs(x)**3+.003*Math.max(0,y)**2-.011*Math.max(0,-y)**5;
    return [centerX+x*(.247-.009*y),.420+rise+d,-.411-y*.221];
  }
  part('Contoured seat cushion',cushion(3.5,soft,seat),pad);
  part('Tapered seat carrier',cushion(3.5,rigid,(x,y,d)=>seat(x*1.012,y*1.016,d-.027)),shell);

  function back(x,y,d){
    const width=.204+.051*T.MathUtils.smoothstep(y,-.90,.24);
    const z=-.632+.011*T.MathUtils.smoothstep(y,-.5,.56)-.018*Math.min(y,0)**2
      -.005*Math.max(y,0)**3+.074*Math.abs(x)**3.2;
    return [centerX+x*width,.812+y*.211-.020*x*x*Math.max(y,0),z+d];
  }
  part('Wraparound back shell',cushion(3.15,rigid,(x,y,d)=>back(x,y,d-.027)),shell);
  part('Inset lumbar cushion',cushion(3.15,soft,(x,y,d)=>back(x*.961,y*.958,d)),pad);

  for(const side of [-1,1]){
    const at=(x,y,z)=>vec(centerX+side*x,y,z);
    // The carrier's flattened tang terminates inside a shaped mounting boss.
    // Its end face sits within the rear shell, including at the outer corners.
    part('Recessed carrier mount',cushion(3.1,rigid,(x,y,d)=>
      back(side*.52-x*.106,-.115+y*.25,-.048-d*.76)),shell);
    const support=[at(.146,.380,-.457),at(.157,.374,-.544),at(.156,.411,-.625),
      at(.143,.504,-.659),at(.124,.628,-.684),
      vec(...back(side*.52,-.32,-.060)),vec(...back(side*.52,.025,-.032))];
    part('Bent back carrier',rail(support,t=>.021-.005*t-.005*T.MathUtils.smoothstep(t,.80,1),
      t=>.0105+.0015*Math.sin(Math.PI*t)-.007*T.MathUtils.smoothstep(t,.78,1)),alloy);
    for(const front of [true,false]){
      // The glides retain the four contact locations of the authored chair.
      const base=vec(side*.211,.001,front?-.209:-.621);
      const top=at(.181,.389,front?-.250:-.562);
      const path=[base,base.clone().lerp(top,.64),top];
      part('Tapered leg',rail(path,t=>.0105+.006*t,t=>.009+.006*t,3),alloy);
      const heel=base.clone().lerp(top,.043);
      part('Inset floor glide',rail([base,heel],()=>.0111,()=>.0098,1),foot);
    }
  }
}
