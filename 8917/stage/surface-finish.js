// A shared satin finish for the native skinned figure and the imported R4 poses.
// Rest-space grain moves with the surface. Sub-pixel structure fades with distance.
export function finishGold(material){
  material.color.setHex(0xb69b75);
  material.metalness=.86;
  material.roughness=.36;
  material.envMapIntensity=1.08;
  const previous=material.onBeforeCompile.bind(material);
  const shaderKey=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>shaderKey+'|p-series-satin';
  material.onBeforeCompile=(shader,renderer)=>{
    previous(shader,renderer);
    shader.vertexShader='varying vec3 vFinishRest;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFinishRest=position;');
    shader.fragmentShader='varying vec3 vFinishRest;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      float strand=dot(vFinishRest,vec3(1254.,1620.,348.));
      float resolved=1.-smoothstep(.55,2.8,fwidth(strand));
      float satin=sin(strand+.85*sin(dot(vFinishRest,vec3(59.,73.,20.))));
      roughnessFactor=clamp(roughnessFactor+.025*resolved*satin,.27,.53);`);
  };
}

// A grazing fibre response keeps the garment matte front-on and separates its
// turned edges from the satin arm. Fade the yarn pattern below a display pixel.
export function finishWeave(material, cuff=false){
  const previous=material.onBeforeCompile.bind(material);
  const key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+(cuff?'|cuff-fibre':'|garment-fibre');
  material.onBeforeCompile=(shader,renderer)=>{
    previous(shader,renderer);
    shader.vertexShader='varying vec3 vWeaveRest;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvWeaveRest=position;');
    shader.fragmentShader='varying vec3 vWeaveRest;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      vec2 fibreAxis=vec2(vWeaveRest.x+.38*vWeaveRest.z,vWeaveRest.y-.25*vWeaveRest.z)*1800.;
      vec2 fibre=sin(fibreAxis)*(1.-smoothstep(vec2(.8),vec2(3.),fwidth(fibreAxis)));
      float basket=fibre.x*fibre.y;
      roughnessFactor=clamp(roughnessFactor+.05*basket,.52,.99);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float nap=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
      outgoingLight+=(.82+.18*basket)*nap*${cuff?'vec3(.018,.018,.019)':'vec3(.033,.034,.036)'};
      #include <opaque_fragment>`);
  };
}
