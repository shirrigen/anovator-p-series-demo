import * as T from '/anovator-p-series-demo/8917/stage/three/three.module.js';

// The receiver is fixed under the whole movement envelope in 8912's world.
// One continuous footprint works in either orientation.
function createFootprint(scene) {
  const uniforms = {visibility:{value:0}, load:{value:0}};
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, toneMapped:false, uniforms,
    vertexShader:`
      varying vec2 local;
      void main(){
        local=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 local;
      uniform float visibility,load;
      void main(){
        vec2 q=abs(local)-vec2(.53,1.045)+.13;
        float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.13;
        float edge=1.-smoothstep(.003,.014,abs(d));
        float interior=1.-smoothstep(-.025,0.,d);
        float softness=exp(-5.0*abs(local.x))*.30+.70;
        float a=visibility*(edge*(.48+load*.24)+interior*(.075+load*.06)*softness);
        vec3 ink=mix(vec3(.41,.34,.25),vec3(.85,.75,.59),edge);
        gl_FragColor=vec4(ink,a);
      }`
  });
  const area = new T.Mesh(new T.PlaneGeometry(1.13,2.16), material);
  area.name = 'Push-ups · shared floor footprint';
  area.rotation.x = -Math.PI / 2;
  area.position.set(0,.003,-.19);
  area.renderOrder = 0;
  area.visible = false;
  scene.add(area);
  return {
    weight(value){area.visible = value > 0; uniforms.visibility.value = value;},
    signal(value){uniforms.load.value = value;},
    dispose(){scene.remove(area); area.geometry.dispose(); material.dispose();}
  };
}

const capture = {
  target:new T.Vector3(0,.285,-.20), height:4.48, yaw:-64, pitch:20, x:.500, y:.537
};
const copyCamera = shot => ({...shot, target:shot.target.clone()});
const ease = t => t*t*t*(10+t*(-15+6*t));
const mix = T.MathUtils.lerp;
// In the 24 fps R4 take, frames 1–11 and 58–71 repeat the same supported plank.
// Loop the moving portion. Frames 11 and 58 share the same hand contacts and
// body pose, so the next descent can begin immediately after a full extension.
const pushFrames={extended:11, lowest:36, returned:58};

export function makePushupShot({scene, canvas, read, paint, paintCamera, reduced, homeCamera}) {
  const footprint = createFootprint(scene);
  let weight = 0, travel = 0, complete;
  function stop() {
    cancelAnimationFrame(travel);
    travel = 0;
    complete?.(false);
    complete = null;
  }
  function available(){return read().r4?.asset.id === 'pushups';}
  function view(open) {
    stop();
    if (!available()) return Promise.resolve(false);
    const state = read(), source = copyCamera(state.camera);
    const destination = open ? capture : homeCamera();
    const oldWeight = weight, endWeight = Number(open);
    const cursor = state.r4.cursor, upper = state.r4.asset.duration;
    const resetPose = !open && Math.abs(cursor - upper) > .001;
    const duration = open ? 850 : 880;
    const began = performance.now();
    canvas.dataset.pushupShot = open ? 'entering' : 'returning';
    canvas.dataset.cameraPhase = 'framing';
    function move(now) {
      const phase = reduced.matches ? 1 : Math.min(1,(now - began)/duration), k = ease(phase);
      state.camera.target.lerpVectors(source.target,destination.target,k);
      for (const axis of ['yaw','pitch','height','x','y']) state.camera[axis] = mix(source[axis],destination[axis],k);
      weight = mix(oldWeight,endWeight,k);
      footprint.weight(weight);
      canvas.dataset.pushupYaw = state.camera.yaw.toFixed(2);
      canvas.dataset.pushupHeight = state.camera.height.toFixed(2);
      if (resetPose) {
        state.r4.cursor = mix(cursor,upper,k);
        paint();
      } else paintCamera();
      if (phase < 1) {
        travel = requestAnimationFrame(move);
        return;
      }
      canvas.dataset.pushupShot = open ? 'measure' : 'home';
      canvas.dataset.cameraPhase = 'settled';
      if (!open) canvas.dataset.previewPhase = 'held';
      travel = 0;
      const resolve = complete;
      complete = null;
      resolve(true);
    }
    return new Promise(resolve => {
      complete = resolve;
      if (reduced.matches) move(began);
      else travel = requestAnimationFrame(move);
    });
  }
  function sample(progress, force = 0) {
    if (!available()) return;
    const media = read().r4, phase=T.MathUtils.clamp(progress,0,1);
    const frame = phase<.5 ? mix(pushFrames.extended,pushFrames.lowest,phase*2) :
      mix(pushFrames.lowest,pushFrames.returned,(phase-.5)*2);
    media.cursor = media.asset.bridge + (frame-1)/media.asset.fps;
    footprint.signal(T.MathUtils.clamp(force,0,1));
    paint();
  }
  function release(){
    if(!travel && weight===0 && !canvas.hasAttribute('data-pushup-shot'))return;
    stop();
    weight=0;
    footprint.weight(0);
    footprint.signal(0);
    delete canvas.dataset.pushupShot;
    delete canvas.dataset.pushupYaw;
    delete canvas.dataset.pushupHeight;
  }
  return {available,view,sample,release,weight:()=>weight,dispose(){release();footprint.dispose();}};
}
