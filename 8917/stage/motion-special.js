import {Quaternion, MathUtils} from './three/three.module.js';
import {motionClips} from './motion-special-keys.js';

// Normalised home loop. The held apex at .5 is also the reduced-motion pose.
// Each channel is a local rotation relative to the fitted v25 overview stance.
const prepared = new WeakMap();
function channels(figure, id, clip) {
  let byId = prepared.get(figure);
  if (!byId) {
    byId = new Map();
    prepared.set(figure, byId);
  }
  if (!byId.has(id)) {
    const indices = new Map(figure.bones.map((bone,i) => [bone.name, i]));
    byId.set(id, clip.bones.map((name, i) => {
      const index = indices.get(name);
      if (index === undefined) throw Error('Missing v25 pose channel: ' + name);
      const keys = clip.frames.map(row => new Quaternion().fromArray(row, i*4).normalize());
      return {index, keys};
    }));
  }
  return byId.get(id);
}

export function makeHomePose(figure, id, progress) {
  const pose = figure.blank(), clip = motionClips[id];
  if (!clip) return pose;
  const t = MathUtils.clamp(progress, 0, 1);
  const reach = MathUtils.smoothstep(Math.min(t / .44, (1-t) / .44), 0, 1);
  if(id==='shoulder'){
    pose.shoulderSample=reach;
    pose.shoulderStrength=MathUtils.smoothstep(reach,0,.05);
  }
  const key = (clip.frames.length-1) * reach;
  const lower = Math.floor(key), upper = Math.min(lower+1, clip.frames.length-1);
  for (const {index, keys} of channels(figure,id,clip)) {
    pose.rotations[index].slerpQuaternions(keys[lower], keys[upper], key-lower);
  }
  return pose;
}
