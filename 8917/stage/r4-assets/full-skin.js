import {ShaderChunk} from '../three/three.module.js';

// glTF permits multiple four-influence sets. The v25 donor uses up to seven.
// Transform normals with the same weighted matrix that deforms positions.
export function fullSkinPlugin() {
  return {
    name: 'R4_full_skin',
    afterRoot(gltf) {
      const patched = new Set();
      gltf.scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh || !mesh.geometry.hasAttribute('weights_1')) return;
        const material = mesh.material;
        if (patched.has(material)) return;
        patched.add(material);
        const previous = material.onBeforeCompile.bind(material);
        const key = material.customProgramCacheKey();
        material.customProgramCacheKey = () => key+'-full-skin';
        material.onBeforeCompile = (shader, renderer) => {
          previous(shader, renderer);
          const extra = [
            'attribute vec4 joints_1;',
            'attribute vec4 weights_1;'
          ].join('\n');
          const matrix = `
            mat4 secondaryBoneInfluence =
              weights_1.x * getBoneMatrix(joints_1.x) +
              weights_1.y * getBoneMatrix(joints_1.y) +
              weights_1.z * getBoneMatrix(joints_1.z) +
              weights_1.w * getBoneMatrix(joints_1.w);
          `;
          shader.vertexShader = extra+'\n'+shader.vertexShader
            .replace('#include <skinbase_vertex>', ShaderChunk.skinbase_vertex+'\n'+matrix)
            .replace('#include <skinnormal_vertex>', ShaderChunk.skinnormal_vertex.replace('mat4( 0.0 )','secondaryBoneInfluence'))
            .replace('#include <skinning_vertex>', ShaderChunk.skinning_vertex.replace('vec4 skinned = vec4( 0.0 );','vec4 skinned = secondaryBoneInfluence * skinVertex;'));
        };
      });
    }
  };
}
