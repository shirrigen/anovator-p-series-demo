import * as THREE from '/anovator-p-series-demo/8917/stage/three/three.module.js';
import { restRadii, squeezeRadii } from './contours.js';

const asset = name => new URL(name, import.meta.url).href;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const OUTER = 1.10;

function makeMembrane() {
  const rings = 52;
  const sectors = 180;
  const positions = [];
  const radii = [];
  const uv = [];
  const indices = [];
  for (let j = 0; j <= rings; j++) {
    for (let i = 0; i <= sectors; i++) {
      const a = i / sectors * Math.PI * 2;
      const k = Math.round(i / sectors * restRadii.length) % restRadii.length;
      const t = j / rings;
      positions.push(Math.cos(a), -Math.sin(a), 0);
      radii.push(restRadii[k], squeezeRadii[k]);
      uv.push(i / sectors, t);
      if (i === sectors || j === rings) continue;
      const p = j * (sectors + 1) + i;
      indices.push(p, p + 1, p + sectors + 1, p + sectors + 1, p + 1, p + sectors + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('radii', new THREE.Float32BufferAttribute(radii, 2));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

const vertexShader = `
  attribute vec2 radii;
  uniform sampler2D foldMap;
  uniform float load, recoil, peakFit;
  varying vec2 restUV, pressedUV;
  varying float rim, angular;
  void main() {
    float u = uv.x;
    float t = uv.y;
    float theta = u * 6.2831853;
    vec2 flowUV = vec2((u * 90. + .5) / 91., (t * 183. + .5) / 184.);
    float delta = (texture2D(foldMap, flowUV).r * 255. - 128.) / (8. * 183.);
    float pressedT = clamp(t + delta, 0., 1.);
    float base = t * radii.x;
    float pressed = pressedT * radii.y * peakFit;
    float r = mix(base, pressed, load) * ${OUTER.toFixed(2)};
    float body = 1. - smoothstep(.45, 1., t);
    float slide = sin(theta * 2. - .8) * sin(3.14159265 * clamp(load,0.,1.));
    vec3 surface = vec3(position.xy * r, 26. * body * (1. + .22 * load));
    surface.xy += vec2(-position.y, position.x) * (slide * 2.5 + recoil * sin(theta + .3)) * t;
    surface.z += 2.8 * sin(theta * 3. - t * 9.) * smoothstep(.38,.85,t);
    restUV = vec2((u * 360. + .5)/361., (t * 183. + .5)/184.);
    pressedUV = vec2(restUV.x, (pressedT * 183. + .5)/184.);
    angular = theta;
    rim = t;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(surface,1.);
  }
`;
const fragmentShader = `
  uniform sampler2D restMap, pressedMap;
  uniform float load, recoil;
  varying vec2 restUV, pressedUV;
  varying float rim, angular;
  void main() {
    vec3 loose = texture2D(restMap,restUV).rgb;
    vec3 tight = texture2D(pressedMap,pressedUV).rgb;
    float t = clamp(load,0.,1.);
    // Interpolate in linear radiance. The maps are authored in display gamma.
    vec3 light = sqrt(mix(loose*loose,tight*tight,t));
    float activeEdge = smoothstep(.34,.88,rim);
    light *= 1. + .034 * recoil * activeEdge * sin(angular - .8);
    float alpha = 1. - smoothstep(.974,1.,rim);
    gl_FragColor = vec4(light,alpha);
  }
`;

/** Render optical deformation only. Record keeping, recognition and prompts stay with the flow. */
export function mountGripOptics(canvas) {
  let renderer, mesh, material, geometry;
  let dead = false, lost = false, loaded = false, fallback = false;
  let frame = 0, lastTime = 0, position = 0, speed = 0, target = 0;
  let phase = 'ready', side = '', slowFrames = 0, lowResolution = false;
  let w = 360, h = 360, peakFit = 1;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-180,180,180,-180,.1,600);
  camera.position.z = 300;
  const textures = [];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const initialBackground = canvas.style.background;
  canvas.dataset.gripRenderer = 'loading';

  function renderFallback() {
    // Matching UI-free optical frames keep the force state visible without a GPU.
    const usePressed = position >= .56;
    const name = usePressed ? 'squeeze' : 'rest';
    const width = 306 + (234 * peakFit - 306) * position;
    const height = 282 + (342 * peakFit - 282) * position;
    const scale = Math.min(w / 360, h / 325);
    const sx = scale * 360 * width / (usePressed ? 234 : 306);
    const sy = scale * 360 * height / (usePressed ? 342 : 282);
    canvas.style.background = 'url("' + asset('grip-' + name + '.webp') + '") center / '
      + sx.toFixed(1) + 'px ' + sy.toFixed(1) + 'px no-repeat';
  }

  function fallbackOn(reason) {
    fallback = true;
    canvas.dataset.gripRenderer = reason;
    renderFallback();
  }

  function paint() {
    if (dead || document.hidden) return;
    canvas.dataset.gripLoad = position.toFixed(3);
    if (!loaded || lost || fallback) {
      renderFallback();
      return;
    }
    material.uniforms.load.value = position;
    material.uniforms.recoil.value = reduced.matches ? 0 : clamp(speed * .34, -1, 1);
    renderer.render(scene, camera);
  }

  function resize() {
    if (dead) return;
    // Device preview scales the entire 360 artboard; client dimensions stay in its logical pixels.
    w = canvas.clientWidth || 360;
    h = canvas.clientHeight || 360;
    const scale = Math.min(w / 360, h / 325);
    peakFit = Math.min(1, (h / scale - 7) / 342);
    if (material) material.uniforms.peakFit.value = peakFit;
    camera.left = -w / (2 * scale);
    camera.right = -camera.left;
    camera.top = h / (2 * scale);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    if (renderer && !lost) {
      renderer.setPixelRatio(lowResolution ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(w, h, false);
    }
    paint();
  }

  function tick(now) {
    frame = 0;
    if (dead || document.hidden) return;
    const elapsed = lastTime ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    if (elapsed > .052 && loaded && !lowResolution && ++slowFrames >= 10) {
      lowResolution = true;
      resize();
    }
    if (reduced.matches) {
      position = target;
      speed = 0;
    } else {
      // A slightly underdamped recovery gives a single quiet rebound on release.
      let dt = Math.min(elapsed, .08);
      while (dt > 0) {
        const step = Math.min(dt, 1 / 120);
        const stiffness = target < position ? 149 : 216;
        const damping = target < position ? 18.8 : 27;
        speed += ((target - position) * stiffness - speed * damping) * step;
        position = clamp(position + speed * step, -.024, 1.018);
        dt -= step;
      }
    }
    const moving = Math.abs(position - target) > .0007 || Math.abs(speed) > .007;
    if (!moving) {
      speed = 0;
      position = target;
      lastTime = 0;
    }
    paint();
    if (moving) requestFrame();
  }

  function requestFrame() {
    if (!dead && !frame && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function onHidden() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
    } else requestFrame();
  }
  function onContextLost(event) {
    event.preventDefault();
    if (dead) return;
    lost = true;
    fallbackOn('context-lost');
  }
  function onContextRestored() {
    if (dead) return;
    lost = false;
    fallback = false;
    if (!loaded) {
      canvas.dataset.gripRenderer = 'loading';
      return;
    }
    canvas.style.background = initialBackground;
    canvas.dataset.gripRenderer = 'three';
    resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  document.addEventListener('visibilitychange', onHidden);
  reduced.addEventListener('change', requestFrame);
  canvas.addEventListener('webglcontextlost', onContextLost);
  // Renderer restoration listener updates its internal resources first.
  async function start() {
    try {
      renderer = new THREE.WebGLRenderer({canvas, alpha:true, antialias:true,
        powerPreference:'low-power', premultipliedAlpha:false});
      renderer.setClearColor(0x000000,0);
      canvas.addEventListener('webglcontextrestored', onContextRestored);
      const loader = new THREE.TextureLoader();
      const [restMap, pressedMap, foldMap] = await Promise.all(
        ['grip-rest-optics.png','grip-squeeze-optics.png','grip-fold-flow.png'].map(async filename => {
          const tex = await loader.loadAsync(asset(filename));
          if (dead || fallback && !lost) { tex.dispose(); return; }
          tex.flipY = false;
          tex.generateMipmaps = false;
          tex.minFilter = tex.magFilter = THREE.LinearFilter;
          textures.push(tex);
          return tex;
        })
      );
      if (dead) return;
      geometry = makeMembrane();
      material = new THREE.ShaderMaterial({vertexShader,fragmentShader,
        uniforms:{restMap:{value:restMap},pressedMap:{value:pressedMap},foldMap:{value:foldMap},
          load:{value:position},recoil:{value:0},peakFit:{value:peakFit}},
        side:THREE.DoubleSide,transparent:true,depthWrite:false,toneMapped:false});
      mesh = new THREE.Mesh(geometry,material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      loaded = true;
      if (!lost) {
        fallback = false;
        canvas.style.background = initialBackground;
        canvas.dataset.gripRenderer = 'three';
      }
      resize();
    } catch {
      if (dead) return;
      fallbackOn('fallback');
      for (const tex of textures.splice(0)) tex.dispose();
    }
  }
  resize();
  const ready = start();
  function update(state = {}) {
    if (dead) return;
    phase = String(state.phase ?? phase);
    const nextSide = state.side ?? side;
    if (side && nextSide !== side) {
      target = position = speed = 0;
      lastTime = 0;
    }
    side = nextSide;
    // kg calibration controls visual travel only. Never scale to the running peak:
    // that would show maximum effort for every initial positive sample.
    const normalized = state.normalized;
    const kg = state.force;
    if (/release|relax|complete|idle|ready|pickup|recogn|countdown|select|result|reset/i.test(phase)) {
      target = 0;
    } else if (Number.isFinite(normalized)) {
      target = clamp(normalized, 0, 1);
    } else if (Number.isFinite(kg)) {
      target = clamp(kg / 45, 0, 1);
    } else if (/peak|hold/i.test(phase) && Number.isFinite(state.peak)) {
      target = clamp(state.peak / 45, 0, 1);
    }
    canvas.dataset.gripPhase = phase;
    requestFrame();
  }
  function destroy() {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener('visibilitychange', onHidden);
    reduced.removeEventListener('change', requestFrame);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    if (mesh) scene.remove(mesh);
    geometry?.dispose();
    material?.dispose();
    for (const texture of textures) texture.dispose();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
    canvas.style.background = initialBackground;
    delete canvas.dataset.gripLoad;
    delete canvas.dataset.gripPhase;
    delete canvas.dataset.gripRenderer;
  }
  return {update, destroy, ready};
}
