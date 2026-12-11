import * as T from './three/three.module.js';

// The authored touch plane stays in world space as the overview camera orbits.
// Only the tiles project light; the space between them is completely open.
function tileMaterial(active){
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    uniforms:{
      face:{value:new T.Color(active?0xf52d83:0x9597a1)},
      glint:{value:new T.Color(active?0xffd2dc:0xc0bcc0)},
      lit:{value:active?1:0},
    },
    vertexShader:`
      varying vec2 tileUV;
      void main(){
        tileUV=uv-.5;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 face, glint;
      uniform float lit;
      varying vec2 tileUV;
      void main(){
        vec2 q=abs(tileUV)-vec2(.305);
        float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.033;
        float aa=max(fwidth(d),.002);
        float inside=1.-smoothstep(-aa*.5,aa*.5,d);
        float lip=1.-smoothstep(.0,aa*1.25,abs(d+.026));
        float rake=clamp(.48+tileUV.y*.80-tileUV.x*.46,0.,1.);
        float halo=lit*.40*exp(-max(d,0.)*26.)*(1.-inside);
        float alpha=inside*mix(.15+.24*rake+.28*lip*rake,.95,lit)+halo;
        if(alpha < .004) discard;
        vec3 color=mix(face,glint,rake*(.15+.65*lip));
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`,
  });
}

export function createReactionGrid(asset,propMaterials){
  const equipment=asset.children.filter(o=>o.isMesh&&propMaterials.has(o.material));
  const cue=equipment.find(o=>o.material.name==='Grid target lit');
  if(!cue)throw Error('Missing reference for the reaction target');
  const grid=new T.Group();
  grid.name='Reaction overview floating grid';
  grid.position.copy(cue.position);
  grid.visible=false;
  const geometry=new T.PlaneGeometry(.166,.166);
  const idle=tileMaterial(false),lit=tileMaterial(true);
  for(let row=-1;row<=1;row++){
    for(let col=-1;col<=1;col++){
      const active=row===0&&col===0;
      const tile=new T.Mesh(geometry,active?lit:idle);
      tile.name=active?'Reaction contact tile':'Reaction idle tile';
      tile.position.set(col*.143,row*.143,0);
      grid.add(tile);
    }
  }
  // A little spill on the fingertip connects the projected cue to the gold skin.
  const light=new T.PointLight(0xff6da6,.014,.12,2);
  light.position.z=-.025;
  grid.add(light);
  asset.add(grid);
  return function showGrid(visible){
    grid.visible=visible;
    for(const mesh of equipment)mesh.visible=!visible;
  };
}
