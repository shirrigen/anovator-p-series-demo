import * as T from './three/three.module.js';

// The v25 Blender armatures use Preserve Volume on all five dressed surfaces.
// Store one rigid dual quaternion per joint. Linear matrix blending would shrink a
// forearm cross section as the radius rotates, and crease the thigh at the seat.
export function makeVolumeSkin(skeleton) {
  const data = new Float32Array(skeleton.bones.length * 8);
  const texture = new T.DataTexture(data, 2, skeleton.bones.length, T.RGBAFormat, T.FloatType);
  texture.needsUpdate = true;
  const matrix = new T.Matrix4(), rotation = new T.Quaternion(), translation = new T.Vector3();
  const dual = new T.Quaternion();
  function update() {
    skeleton.bones.forEach((bone, index) => {
      matrix.multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[index]);
      rotation.setFromRotationMatrix(matrix).normalize();
      translation.setFromMatrixPosition(matrix);
      dual.set(translation.x * .5, translation.y * .5, translation.z * .5, 0).multiply(rotation);
      rotation.toArray(data, index * 8);
      dual.toArray(data, index * 8 + 4);
    });
    texture.needsUpdate = true;
  }
  function attach(material) {
    const original = material.onBeforeCompile.bind(material);
    const cacheKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () => cacheKey + '/v25-volume';
    material.onBeforeCompile = (shader, renderer) => {
      original(shader, renderer);
      shader.uniforms.v25Palette = { value: texture };
      shader.vertexShader = shader.vertexShader.replace('#include <skinning_pars_vertex>', `
        #include <skinning_pars_vertex>
        uniform highp sampler2D v25Palette;
        vec3 v25Rotate(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
        vec4 v25Mul(vec4 a, vec4 b) {
          return vec4(a.w*b.xyz + b.w*a.xyz + cross(a.xyz,b.xyz), a.w*b.w - dot(a.xyz,b.xyz));
        }
      `).replace('#include <skinbase_vertex>', `
        vec4 v25Real=vec4(0.0), v25Dual=vec4(0.0);
        vec4 reference=texelFetch(v25Palette, ivec2(0,int(skinIndex.x)), 0);
        for (int n=0;n<4;n++) {
          int j=int(skinIndex[n]);
          vec4 qr=texelFetch(v25Palette,ivec2(0,j),0);
          float w=skinWeight[n] * (dot(qr,reference)<0.0 ? -1.0 : 1.0);
          v25Real+=qr*w;
          v25Dual+=texelFetch(v25Palette,ivec2(1,j),0)*w;
        }
        float invNorm=inversesqrt(max(dot(v25Real,v25Real),1.e-10));
        v25Real*=invNorm;
        v25Dual*=invNorm;
        v25Dual-=v25Real*dot(v25Real,v25Dual);
      `).replace('#include <skinnormal_vertex>', `
        objectNormal=v25Rotate(v25Real,objectNormal);
        #ifdef USE_TANGENT
          objectTangent=v25Rotate(v25Real,objectTangent);
        #endif
      `).replace('#include <skinning_vertex>', `
        transformed=v25Rotate(v25Real,transformed)+2.0*v25Mul(v25Dual,vec4(-v25Real.xyz,v25Real.w)).xyz;
      `);
    };
  }
  update();
  return { update, attach, dispose: () => texture.dispose() };
}
