import {mountPressureFallback} from './sheet-fallback.js';

const pigmentURL = new URL('./pearl-material.webp',import.meta.url).href;
const cycleSeconds=7.2;
const clamp = (v,min,max)=>Math.max(min,Math.min(max,v));
const smooth = (lo,hi,v)=>{const t=clamp((v-lo)/(hi-lo),0,1);return t*t*(3-2*t);};
// The crease is digitised along the open S09 project membrane. Coordinates are
// in its square material study, measured from the top. It never closes into a ring.
const crease = [.457,.451,.436,.417,.401,.392,.394,.403,.416,.422,.415,.399,.368,.356,.362,.372,.390];
function creaseAt(u) {
  const s=clamp(u,0,1)*(crease.length-1),i=Math.floor(s),t=s-i;
  const a=crease[Math.max(i-1,0)],b=crease[i],c=crease[Math.min(i+1,16)],d=crease[Math.min(i+2,16)];
  return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*b-a-3*c+d)));
}
function makeSheet(THREE) {
  const columns=100,rows=46,position=[],uv=[],seam=[],index=[];
  for(let j=0;j<=rows;j++){
    for(let i=0;i<=columns;i++){
      const u=.014+.972*i/columns, c=creaseAt(u);
      // More material lies in front of the crease. Both open ends roll back and taper.
      const taper=Math.pow(Math.sin(Math.PI*i/columns),.42);
      const y=c+((j/rows)*(.49+.24*(1-u))-.16)*taper;
      position.push(u-.5,.50-y,0);
      uv.push(u,1-y);
      seam.push(c);
      if(i<columns && j<rows){
        const n=j*(columns+1)+i;
        index.push(n,n+columns+1,n+1,n+1,n+columns+1,n+columns+2);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('seam',new THREE.Float32BufferAttribute(seam,1));
  g.setIndex(index);
  return g;
}
const vertexShader=`
  attribute float seam;
  uniform float tension, age, impulse, settle, lightAngle, drift, focus;
  varying vec2 pigmentUV;
  varying vec3 surface;
  varying float creaseDistance, strain, ripple, travellingLight, turning;
  void main(){
    float u=uv.x, v=1.0-uv.y, d=v-seam;
    float pin=sin(3.141593*clamp(u,0.,1.));
    float shoulder=exp(-pow((u-.76)/.24,2.));
    float transverse=exp(-pow(d/.16,2.));
    float rightFold=shoulder*transverse;
    float front=smoothstep(-.045,.27,d);
    float movingFront=.78-age*.60;
    float arrival=exp(-pow((u-movingFront)/.18,2.))*exp(-2.15*age)*transverse;
    ripple=impulse*arrival;
    // Light travels along the material, independently of cuff telemetry. The
    // two harmonics match in position and slope at the end of every orbit.
    // The upper lip takes the load first; the apron rolls behind it. Both ends
    // remain tethered. Rotation and the travelling pressure packet have separate clocks.
    float wave=6.2831853*(u-.26)-lightAngle;
    float flex=drift*pow(max(0.,pin),.78);
    float lip=exp(-pow((d+.01)/.145,2.));
    float sheetWave=sin(wave+.36*front);
    float gather=cos(wave-.8*front);
    float under=sin(wave-1.24);
    turning=flex*gather;
    travellingLight=flex*pow(max(0.,.5+.5*cos(wave-.60)),mix(2.,3.2,focus));
    vec3 p=position;
    // Rear lip rolls away, while the lower foreground curls towards the viewer.
    p.z=pin*(.092*sin(14.0*d+.65)+.058*sin(5.1*u-.4))+.063*rightFold;
    p.z+=tension*(.125*rightFold-.038*front*pin)+ripple*.038;
    p.z+=flex*(.112*gather*(.42+.58*lip)+.067*under*front);
    p.x+=pin*(.026*tension*(u-.31)-.009*rightFold*tension);
    p.y+=tension*pin*(.105*shoulder*transverse-.054*exp(-pow((u-.38)/.27,2.))*transverse
      +front*(.040+.040*u)) + ripple*.022;
    p.y-=.014*settle;
    p.x+=flex*(.025*gather*lip-.014*under*front);
    p.y+=flex*((.056+.028*lip)*sheetWave
               +.028*under*front+.012*sin(2.*wave+.64)*lip);
    surface=p;
    pigmentUV=uv;
    creaseDistance=d;
    strain=rightFold;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`;
const fragmentShader=`
  uniform sampler2D pigment;
  uniform float tension, exposure, settle;
  varying vec2 pigmentUV;
  varying vec3 surface;
  varying float creaseDistance, strain, ripple, travellingLight, turning;
  void main(){
    // The source provides the warm transmitted pigment and the micro-folds.
    // Current normals set the refraction and the grazing response of those folds.
    vec3 n=normalize(cross(dFdx(surface),dFdy(surface)));
    if(n.z<0.) n=-n;
    vec2 uv=pigmentUV;
    vec2 bend=n.xy*(.002+tension*.005)*strain;
    float radius=.0004+.009*settle;
    vec3 c=texture2D(pigment,uv+bend).rgb*.44;
    c+=(texture2D(pigment,uv+bend+vec2(radius,0.)).rgb+
        texture2D(pigment,uv+bend-vec2(radius,0.)).rgb+
        texture2D(pigment,uv+bend+vec2(0.,radius)).rgb+
        texture2D(pigment,uv+bend-vec2(0.,radius)).rgb)*.14;
    float high=max(max(c.r,c.g),c.b);
    float fresnel=pow(clamp(1.-n.z,0.,1.),.8);
    float key=dot(n,normalize(vec3(-.52,.68,.72)));
    float sheen=(.18*tension*max(.0,key)+.12*fresnel)*strain;
    float highlight=exp(-pow((creaseDistance+.004+.012*tension)/(.009+.013*(1.-tension)),2.));
    vec3 transmitted=mix(vec3(.92,.94,1.09),vec3(1.055,.994,.925),tension*strain);
    vec3 colour=c*transmitted*(1.+sheen);
    colour+=vec3(.92,.73,.61)*(.10*tension*strain+.12*abs(ripple))*highlight*smoothstep(.03,.4,high);
    float ridge=exp(-pow((creaseDistance+.004)/.036,2.));
    float roll=dot(n,normalize(vec3(-.40,.61,.69)));
    colour*=1.+.17*turning*roll;
    colour+=vec3(.34,.27,.29)*travellingLight*(.22+.78*ridge)*smoothstep(.026,.30,high);
    colour*=exposure;
    float a=smoothstep(.003,.055,high);
    gl_FragColor=vec4(colour,a);
  }
`;
const closed = new Set(['locked','pair','saving','released','result','saved','complete','completed']);
function targetFor(phase,pressure) {
  if(closed.has(phase))return {load:.055,light:phase==='locked'||phase==='pair'?.60:.47,soft:1};
  if(['disconnected','stopping','stopped','error'].includes(phase))return {load:.02,light:.37,soft:.68};
  if(['measuring','live','acquiring','pressure','sample'].includes(phase)){
    if(!Number.isFinite(pressure))return {load:.18,light:.76,soft:.14};
    // Transfer curve for optical travel only; the text uses the device value verbatim.
    const load=.13*smooth(0,100,pressure)+.76*smooth(96,157,pressure)+.11*smooth(157,236,pressure);
    return {load,light:.84+.24*load,soft:.04*(1-load)};
  }
  return {load:.02,light:phase==='connecting'?.48:.64,soft:.26};
}
export function mountPressureOptics(canvas) {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let scene=null,camera=null,backup=null;
  const values={load:.02,light:.54,soft:.25};
  let target={...values},speed=0,age=8,impulse=0,previous=null,phase='waiting';
  let angle=0,drift=0,concentration=0;
  let renderer=null,geometry=null,material=null,pigment=null;
  let frame=0,last=0,disposed=false,paused=false,lost=false,quality=1.6,slowFrames=0;
  let fallback=false,initialized=false;
  function clearBackup(){backup?.destroy();backup=null;}
  const uniforms={tension:{value:0},exposure:{value:1},settle:{value:0},age:{value:8},impulse:{value:0},
    lightAngle:{value:0},drift:{value:0},focus:{value:0},pigment:{value:null}};
  function resize(){
    if(disposed || !renderer || lost)return;
    const width=canvas.clientWidth||360,height=canvas.clientHeight||360;
    // Square material coordinates give the curve the same radius in x and y,
    // including when the surrounding portrait layout changes its height.
    const sheetWidth=Math.min(width*.998,height*1.91);
    const halfHeight=height/(2*sheetWidth);
    camera.aspect=width/height;
    camera.fov=2*Math.atan(halfHeight/camera.position.z)*180/Math.PI;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,quality));
    renderer.setSize(width,height,false);
    schedule();
  }
  function apply(){
    Object.assign(canvas.dataset,{pressurePhase:phase,pressureTension:values.load.toFixed(3),
      pressureExposure:values.light.toFixed(3),pressureBlur:values.soft.toFixed(3),
      pressureLightPhase:(angle/(2*Math.PI)).toFixed(4)});
    if(!initialized || fallback || lost){
      if(!backup)backup=mountPressureFallback(canvas,pigmentURL,creaseAt);
      backup.draw(angle,drift,values);
      return;
    }
    uniforms.tension.value=values.load;uniforms.exposure.value=values.light;
    uniforms.settle.value=values.soft;uniforms.age.value=age;uniforms.impulse.value=impulse;
    uniforms.lightAngle.value=angle;uniforms.drift.value=drift;uniforms.focus.value=concentration;
    renderer.render(scene,camera);
  }
  function tick(now) {
    frame=0;
    if(disposed || paused || document.hidden)return;
    const elapsed=last?Math.max(0,(now-last)/1000):1/60;
    if(last && (lost || fallback) && !reduced.matches && elapsed<1/18){schedule();return;}
    last=now;
    if(elapsed>.065 && initialized && !lost && !fallback && quality>1 && ++slowFrames>=12){
      quality=1;resize();
    }
    const dt=Math.min(.09,elapsed);
    const circulating=!closed.has(phase) && !['unavailable','disconnected','stopped','error'].includes(phase);
    const goal=circulating ? (phase==='connecting'?.42:.94) : 0;
    if(reduced.matches){
      Object.assign(values,target);speed=0;age=8;drift=0;
    }else{
      // Integrate the same sheet through incoming packets; a new sample can
      // interrupt relaxation without resetting the mesh or its velocity.
      let remain=dt;
      while(remain>0){
        const h=Math.min(1/120,remain);
        speed+=h*((target.load-values.load)*105-speed*18);
        values.load+=h*speed;
        remain-=h;
      }
      const catchup=1-Math.exp(-8*dt);
      values.light+=(target.light-values.light)*catchup;
      values.soft+=(target.soft-values.soft)*catchup;
      age+=dt;
      drift+=(goal-drift)*(1-Math.exp(-4.5*dt));
      if(drift>.001)angle=(angle+elapsed*(2*Math.PI/cycleSeconds))%(2*Math.PI);
    }
    const moving=Math.abs(values.load-target.load)>.0005 || Math.abs(speed)>.003 ||
      Math.abs(values.light-target.light)>.001 || Math.abs(values.soft-target.soft)>.001 ||
      (age<1.55 && Math.abs(impulse)>.015);
    const play=!reduced.matches && (initialized || fallback || lost) && (circulating || drift>.001);
    if(!moving){Object.assign(values,target);speed=0;age=8;if(!play)last=0;}
    apply();if(moving || play)schedule();
  }
  function schedule(){if(!disposed && !paused && !document.hidden && !frame)frame=requestAnimationFrame(tick);}
  function stopFrames(){cancelAnimationFrame(frame);frame=last=0;}
  function visible(){if(document.hidden)stopFrames();else schedule();}
  function onLoss(e){
    e.preventDefault();lost=true;canvas.dataset.pressureRenderer='fallback-context';apply();
  }
  function onRestore(){
    // Three also handles this DOM event; wait for its renderer state to be rebuilt.
    queueMicrotask(()=>{
      if(disposed || !renderer)return;
      lost=false;
      if(!initialized)return;
      canvas.dataset.pressureRenderer='three';clearBackup();
      resize();apply();schedule();
    });
  }
  async function start(){
    canvas.dataset.pressureRenderer='loading';apply();
    try{
      const THREE=await import('/anovator-p-series-demo/8917/stage/three/three.module.js');
      if(disposed)return false;
      scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(18,1,.1,9);
      camera.position.z=3.25;
      renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,depth:true,stencil:false,
        powerPreference:'low-power',premultipliedAlpha:true});
      renderer.setClearColor(0x000000,0);
      geometry=makeSheet(THREE);
      material=new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms,side:THREE.DoubleSide,
        transparent:true,depthWrite:false,toneMapped:false});
      material.forceSinglePass=true;
      const sheet=new THREE.Mesh(geometry,material);sheet.position.y=-.054;scene.add(sheet);
      const loaded=await new THREE.TextureLoader().loadAsync(pigmentURL);
      if(disposed){loaded.dispose();return false;}
      pigment=loaded;
      uniforms.pigment.value=pigment;
      initialized=true;
      if(!lost)clearBackup();
      canvas.dataset.pressureRenderer=lost?'fallback-context':'three';
      resize();schedule();return !lost;
    }catch{
      if(!disposed){fallback=true;canvas.dataset.pressureRenderer='fallback-canvas';apply();schedule();}
      return false;
    }
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);
  reduced.addEventListener('change',schedule);
  document.addEventListener('visibilitychange',visible);
  const ready=start();
  canvas.addEventListener('webglcontextlost',onLoss);
  canvas.addEventListener('webglcontextrestored',onRestore);
  return {
    ready,
    setProgress(value){if(Number.isFinite(value))concentration=clamp(value,0,1);},
    update(input={}){
      if(disposed)return;
      phase=input.phase || phase;
      const sample=Number.isFinite(input.pressure) && input.pressure>=0 ? input.pressure : null;
      const next=targetFor(phase,sample);
      if(sample!==null && !closed.has(phase)){
        if(previous!==sample){
          impulse=clamp((next.load-target.load)*2.3,-1,1);
          age=0;previous=sample;
        }
      }else{previous=null;impulse=0;age=8;}
      target=next;schedule();
    },
    pause(){paused=true;stopFrames();},
    resume(){paused=false;last=0;schedule();},
    destroy(){
      if(disposed)return;
      disposed=true;stopFrames();observer.disconnect();
      document.removeEventListener('visibilitychange',visible);reduced.removeEventListener('change',schedule);
      canvas.removeEventListener('webglcontextlost',onLoss);canvas.removeEventListener('webglcontextrestored',onRestore);
      geometry?.dispose();material?.dispose();pigment?.dispose();
      if(renderer){renderer.dispose();renderer.forceContextLoss();}
      clearBackup();
      for(const key of ['pressurePhase','pressureTension','pressureExposure','pressureBlur','pressureRenderer','pressureLightPhase'])delete canvas.dataset[key];
    }
  };
}
