"use strict";

const brandMagenta = "#EF0A6A";
const liquidFinishes = Object.freeze({ water: 0, gold: 1, magenta: 2 });
const vesselCamera = Object.freeze({ rise: .88, distance: 7.6 });
const standardFinish = "magenta";

function liquidFinish(name) {
  return Object.hasOwn(liquidFinishes, name) ? name : standardFinish;
}

function makeVesselFragment(level, radius) {
  return `
  out vec4 pixel;
  #define gl_FragColor pixel
  #include <common>

  uniform sampler2D heightField;
  uniform highp sampler3D paintDisplacement;
  uniform vec3 cameraOrigin;
  uniform vec2 projection;
  uniform vec2 surfaceBounds;
  uniform vec3 dyeExtinction;
  uniform int finish;
  uniform bool atRest;
  in vec2 screenUV;

  const float glassIOR = 1.515;
  const float lacquerIOR = 1.46;
  const float waterIOR = 1.333;
  const float inner = ${radius};
  const float level = ${level};
  const float meniscusHeight = .014;
  const float meniscusWidth = .035;
  const vec3 champagne = vec3(.67, .455, .248);
  const vec3 glassExtinction = vec3(.046, .024, .016);

  vec2 sphereSegment(vec3 origin, vec3 ray, float r) {
    float mid = -dot(origin, ray);
    float square = r*r - dot(origin,origin) + mid*mid;
    if (square < 0.) return vec2(-1.);
    float halfLength = sqrt(square);
    return vec2(mid-halfLength,mid+halfLength);
  }

  float fresnel(float cosAngle, float ratio) {
    float c = clamp(cosAngle, .00001, 1.);
    float s2 = (1. - c*c) / (ratio*ratio);
    if (s2 >= 1.) return 1.;
    float z = sqrt(1. - s2);
    float s = (c - ratio*z) / (c + ratio*z);
    float p = (ratio*c - z) / (ratio*c + z);
    return .5 * (s*s + p*p);
  }

  float softbox(vec3 ray, vec3 axis, vec2 extent, float angle, float softness) {
    axis = normalize(axis);
    vec3 side = normalize(cross(vec3(0.,1.,0.),axis));
    vec3 up = cross(axis,side);
    float forward = dot(ray,axis);
    vec2 st = vec2(dot(ray,side),dot(ray,up)) / max(.10, forward);
    float s = sin(angle), c = cos(angle);
    st = abs(mat2(c,-s,s,c) * st);
    vec2 seg = 1. - smoothstep(extent*.38, extent+softness, st);
    float size = extent.x * extent.y / ((extent.x+softness) * (extent.y+softness));
    return seg.x * seg.y * size * smoothstep(.04,.32,forward);
  }

  vec3 reflections(vec3 ray, float softness) {
    float key = softbox(ray, vec3(-.79,.64,-.58), vec2(.455,.115), -.44, softness);
    float right = softbox(ray, vec3(.86,.32,-.72), vec2(.038,.55), .195, softness);
    float ceiling = softbox(ray, vec3(-.12,.81,-1.), vec2(.64,.073), -.05, softness);
    float fill = softbox(ray, vec3(-.45,.11,.88), vec2(.59,.53), -.14, softness+.17);
    float foot = softbox(ray, vec3(.36,-.71,-.94), vec2(.51,.063), -.25, softness+.03);
    if (finish==2) {
      float ribbon=softbox(ray,vec3(-.70,.69,-.36),vec2(.43,.045),-.53,softness+.025);
      float satin=softbox(ray,vec3(.72,-.36,-.81),vec2(.45,.10),-.80,softness+.035);
      return vec3(.003,.003,.009)+key*vec3(7.3,6.2,6.6)
        + ribbon*vec3(12.3,10.65,11.2)+right*vec3(.38,.42,1.9)
        + ceiling*vec3(.47,.32,.60)+foot*vec3(.96,.35,.17)
        + satin*vec3(1.1,.21,.58)+fill*vec3(.10,.08,.13);
    }
    return vec3(.0034,.0046,.0058) + key*vec3(8.7,8.31,7.94) + right*vec3(1.43,1.60,1.78)
      + ceiling*vec3(.83,.94,1.10) + fill*vec3(.30,.34,.37) + foot*vec3(.48,.53,.57);
  }

  float softPanel(vec2 p, vec2 center, vec2 extents, float tilt, float edge) {
    vec2 uv = p-center;
    uv = abs(mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*uv);
    vec2 fill = 1. - smoothstep(extents*(1.-edge),extents*(1.+edge),uv);
    return fill.x*fill.y;
  }

  float gaussian(float x) { return exp(-x*x); }
  vec3 surfaceNormal(vec3 point);

  float stripReflection(vec3 ray,vec3 axis,vec2 size,float angle,float curve) {
    axis=normalize(axis);
    vec3 right=normalize(cross(vec3(0.,1.,0.),axis));
    float z=dot(ray,axis);
    vec2 uv=vec2(dot(ray,right),dot(ray,cross(axis,right)))/max(.12,z);
    uv=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*uv;
    float along=uv.x/size.x;
    float across=(uv.y-curve*uv.x*uv.x)/(size.y*(.75+.30*gaussian(along)));
    return gaussian(along*along)*gaussian(across*across*.7)*smoothstep(.1,.65,z);
  }

  // Rays see an off-camera studio through the vessel. The positions, sizes
  // and falloff describe light cards rather than colors painted onto the glass.
  vec3 setBehind(vec3 point, vec3 ray, bool throughLiquid) {
    vec3 light = .21 * reflections(ray,.27);
    if (ray.z >= -.035) return light;
    float travel = (-3.8-point.z)/ray.z;
    vec2 at = (point+travel*ray).xy;
    float opening = smoothstep(.055,.26,abs(ray.z));
    float silk = softPanel(at,vec2(-.32,.68),vec2(.79,.25),.48,.94);
    float blade = softPanel(at,vec2(-1.02,.34),vec2(.048,.48),-.27,.93);
    float returnCard = softPanel(at,vec2(1.19,.38),vec2(.070,.58),.23,.85);
    float low = softPanel(at,vec2(.15,-.81),vec2(1.08,.47),-.17,.93);
    float stage = exp(-dot(at*vec2(.55,.47), at*vec2(.55,.47)));
    if(finish==2) {
      vec3 shell = vec3(.005,.005,.014)*stage + vec3(.044,.035,.064)*silk
        + vec3(.16,.12,.20)*blade + vec3(.047,.057,.19)*returnCard;
      if(!throughLiquid) {
        float softViolet=gaussian((at.x-.75*at.y-.87)/.67)*gaussian((at.y-.59)/.69);
        float edgeBlush=gaussian((at.x+.81*at.y+.47)/.33)*gaussian((at.y-.69)/.65);
        return .71*light+opening*(shell+softViolet*vec3(.062,.017,.21)+edgeBlush*vec3(.15,.013,.080));
      }
      // The submerged lens also sees a low split-color diffuser through the rear wall.
      // A dark flag separates the wide rose light from its narrow amber return.
      vec2 panel=(point+ray*((-5.60-point.z)/ray.z)).xy;
      if(!atRest) {
        vec2 atCap=point.xz*.73;
        vec3 wetNormal=surfaceNormal(vec3(atCap.x,level,atCap.y));
        panel+=vec2(wetNormal.x,wetNormal.z)*1.85;
      }
      float u=.81*panel.x+.69*panel.y+.17*panel.x*panel.x-.11*panel.y*panel.y;
      float rose=gaussian((u-.18)/.41);
      float violet=gaussian((u-.90)/.34);
      float amber=gaussian((u+.54)/.23);
      float seam=gaussian((u+.65)/.064);
      float feather=gaussian((panel.x+.13)/2.3)*gaussian((panel.y-.40)/2.8);
      vec3 diffuser=rose*vec3(1.45,.018,.87)+violet*vec3(.13,.14,2.75)
        + amber*vec3(2.0,.78,.36)+seam*vec3(3.45,4.0,2.6);
      diffuser*=1.-.82*gaussian((u-.64)/.14);
      return light+opening*(shell+diffuser*feather+vec3(.065,.07,.10)*low);
    }
    return light + opening*(vec3(.015,.019,.021)*stage + vec3(.072,.089,.098)*silk
      + vec3(.40,.44,.45)*blade + vec3(.080,.102,.122)*returnCard
      + vec3(.19,.24,.27)*low*(throughLiquid ? 1.70 : .22));
  }

  vec3 wetSurfaceBox(vec3 p,vec3 ray) {
    if (ray.z > -.09) return vec3(0.);
    float t = (-2.8-p.z)/ray.z;
    vec2 xy = (p+ray*t).xy;
    float key = softPanel(xy,vec2(-.27,.12),vec2(1.03,.072),.078,.64);
    float edge = softPanel(xy,vec2(.87,.23),vec2(.43,.039),-.108,.46);
    if(finish==2) {
      float pink=softPanel(xy,vec2(.30,.05),vec2(.39,.075),-.26,.8);
      float seam=gaussian((xy.y-.127-.235*xy.x-.075*xy.x*xy.x)/.039)*gaussian((xy.x+.18)/.68);
      return key*vec3(1.93,1.26,1.83)+edge*vec3(.35,.48,1.12)+pink*vec3(1.16,.09,.55)+seam*vec3(3.5,2.75,3.1);
    }
    return key*vec3(1.4,1.46,1.50)+edge*vec3(.79,.91,1.07);
  }

  float rawHeight(vec2 xz) {
    if (atRest) return level;
    return texture(heightField, ((xz/(2.*inner)+.5)*32.+.5) / 33.).r;
  }

  float fluidHeight(vec2 xz) {
    float base = rawHeight(xz);
    float gap = inner - length(vec3(xz, base));
    return base + meniscusHeight * exp(-max(0.,gap) / meniscusWidth);
  }

  float signedSurface(vec3 p) {
    return p.y-fluidHeight(p.xz);
  }

  vec3 surfaceNormal(vec3 point) {
    const float step = .041;
    float dx = fluidHeight(point.xz + vec2(step,0.)) - fluidHeight(point.xz - vec2(step,0.));
    float dz = fluidHeight(point.xz + vec2(0.,step)) - fluidHeight(point.xz - vec2(0.,step));
    return normalize(vec3(-dx,2.*step,-dz));
  }

  float refineSurface(vec3 origin, vec3 ray, float lo, float hi, float side) {
    for (int j=0;j<7;j++) {
      float t = .5*(lo+hi);
      if (side*signedSurface(origin+t*ray) < 0.) hi=t;
      else lo=t;
    }
    return .5*(lo+hi);
  }

  float crossing(vec3 origin, vec3 ray, float limit, float side) {
    float end = origin.y + ray.y*limit;
    if (min(end,origin.y) > surfaceBounds.y || max(end,origin.y) < surfaceBounds.x) return limit;
    float lo = 0., hi = limit;
    if (abs(ray.y) > .0001) {
      vec2 ty = (surfaceBounds-origin.y)/ray.y;
      lo = max(0.,min(ty.x,ty.y));
      hi = min(limit,max(ty.x,ty.y));
    }
    if (atRest && side*ray.y < -.001 && side*signedSurface(origin+hi*ray) < 0.)
      return refineSurface(origin,ray,lo,hi,side);
    if (atRest && hi-lo > .20 && abs(ray.y) > .10 && side*ray.y > 0.) return limit;
    float previous=lo;
    for (int j=1;j<=15;j++) {
      float t=mix(lo,hi,float(j)/15.);
      if (side*signedSurface(origin+t*ray)<0.) return refineSurface(origin,ray,previous,t,side);
      previous=t;
    }
    return limit;
  }

  vec3 inLiquid(vec3 radiance, float distance) {
    vec3 absorption = finish == 2 ? dyeExtinction : vec3(.084,.046,.030);
    vec3 transmittance = exp(-absorption * max(0.,distance));
    return radiance * transmittance;
  }

  vec3 backWall(vec3 point,vec3 ray,float ior) {
    vec3 n=normalize(point);
    float innerReflectance=fresnel(dot(ray,n),glassIOR/ior);
    vec3 through=refract(ray,-n,ior/glassIOR);
    float thickness=max(0.,sphereSegment(point,through,1.).y);
    vec3 exit=point+through*thickness;
    vec3 outer=normalize(exit);
    vec3 bounce=.17*reflections(reflect(ray,-n),.19);
    vec3 outRay=refract(through,-outer,glassIOR);
    if(dot(outRay,outRay)<.5) return bounce;
    float outerReflectance=fresnel(dot(through,outer),1./glassIOR);
    vec3 transmitted=setBehind(exit,outRay,ior>1.05)*exp(-glassExtinction*thickness);
    return mix(transmitted,bounce,1.-(1.-innerReflectance)*(1.-outerReflectance));
  }

  vec3 cavityExit(vec3 origin,vec3 ray,bool wet) {
    float distance=max(0.,sphereSegment(origin,ray,inner).y);
    vec3 color=backWall(origin+ray*distance,ray,wet ? waterIOR : 1.);
    return wet ? inLiquid(color,distance) : color;
  }

  vec3 clearInterface(vec3 point,vec3 ray,bool wet) {
    vec3 normal=surfaceNormal(point)*(wet ? -1. : 1.);
    normal=faceforward(normal,ray,normal);
    float ratio=wet ? 1./waterIOR : waterIOR;
    float F=fresnel(-dot(ray,normal),ratio);
    vec3 mirror=reflect(ray,normal);
    vec3 reflected=cavityExit(point,mirror,wet);
    reflected += .11*reflections(mirror,.046)+(finish==2 ? .66 : .22)*wetSurfaceBox(point,mirror);
    vec3 through=refract(ray,normal,1./ratio);
    if(dot(through,through)<.5) return reflected;
    return mix(cavityExit(point,through,!wet),reflected,F);
  }

  vec3 randomCell(vec3 cell) {
    vec3 a=fract(cell*vec3(.1031,.1099,.0877));
    a+=dot(a,a.yxz+19.19);
    return fract((a.xxy+a.yzz)*a.zyx);
  }

  vec2 flake(vec3 p,vec3 view,vec3 normal) {
    vec3 texel=clamp(p*.48+.5,0.,1.);
    vec3 travel=(texture(paintDisplacement,texel).xyz*255.-128.)*(.9/127.);
    vec3 cell=(p-travel*.88)*121.;
    vec3 seed=randomCell(floor(cell));
    float area=1.-smoothstep(.15,.34,length(fract(cell)-(.24+.52*seed)));
    vec3 flakeNormal=normalize(normal+normalize(seed-.501)*.80);
    vec3 halfKey=normalize(vec3(-.48,.50,.71)+view);
    float glint=pow(max(dot(flakeNormal,halfKey),0.),22.);
    return vec2(seed.x-.5,glint*area);
  }

  vec3 metallicBody(vec3 point, vec3 ray, float path, vec3 normal) {
    vec3 view=-ray;
    float key=pow(max(dot(normal,vec3(-.61,.40,.684)),0.),2.8);
    float foot=pow(max(dot(normal,normalize(vec3(.34,-.87,.33))),0.),12.);
    float shallow=exp(-28.*max(0.,-signedSurface(point)));
    vec3 mirror=reflect(ray,normal);
    vec3 coat=reflections(mirror,.20);
    float lacquer=softbox(mirror,vec3(-.64,-.24,.77),vec2(.61,.32),-.20,.24);
    vec2 nearFlake=flake(point+ray*min(path*.50,.016),view,normal);
    vec2 deepFlake=flake(point+ray*min(path*.78,.048),view,normal);
    vec3 base=champagne*(.023+.23*key+.16*foot+.082*shallow+.61*lacquer);
    float variation=1.+nearFlake.x*.14+deepFlake.x*.07;
    vec3 silver=vec3(.96,.93,.87)*(nearFlake.y*.16+deepFlake.y*.075);
    return (base*variation+silver+coat*.086) * (1.-exp(-10.*path));
  }

  vec3 metallicSurface(vec3 point,vec3 ray) {
    vec3 n=surfaceNormal(point);
    float F=fresnel(abs(dot(ray,n)),lacquerIOR);
    vec3 mirror=reflect(ray,n);
    vec3 lit=reflections(mirror,.060)+wetSurfaceBox(point,mirror);
    vec2 grain=flake(point-n*.013,-ray,n);
    vec3 base=champagne*(.157+.11*reflections(mirror,.16))*(1.+.10*grain.x);
    base+=grain.y*vec3(.75,.77,.78)*.15;
    return mix(base,lit*.70,F);
  }

  vec3 cavity(vec3 point, vec3 shellRay, bool wet) {
    vec3 n=normalize(point);
    float liquidIOR=finish==1 ? lacquerIOR : waterIOR;
    float ior=wet ? liquidIOR : 1.;
    float faceReflectance=fresnel(-dot(shellRay,n),ior/glassIOR);
    vec3 glare=reflections(reflect(shellRay,n),.054)*(.31*faceReflectance);
    vec3 ray=refract(shellRay,n,glassIOR/ior);
    if(dot(ray,ray)<.5) return glare;

    float limit=max(0.,sphereSegment(point,ray,inner).y);
    float surface=crossing(point,ray,limit,wet ? -1. : 1.);
    vec3 hit=point+ray*surface;
    float coverage=smoothstep(.0005,.020,limit-surface);
    vec3 color;
    if(finish==1) {
      if(wet) {
        color=metallicBody(point,ray,surface,n);
        if(coverage>0.) color+=coverage*metallicSurface(hit,ray)*exp(-12.*surface);
      } else {
        color=backWall(point+ray*limit,ray,ior);
        if(coverage>0.) color=mix(color,metallicSurface(hit,ray),coverage);
      }
    } else {
      color=backWall(point+ray*limit,ray,ior);
      if(wet) color=inLiquid(color,limit);
      if(coverage>0.) {
        vec3 light=clearInterface(hit,ray,wet);
        if(wet) light=inLiquid(light,surface);
        color=mix(color,light,coverage);
      }
      if(finish==2 && wet) {
        // A broad, transmitted rear light fades with the optical depth of both paths.
        // Keep it below the free surface so the specular rim stays neutral.
        float path = mix(limit,surface,coverage);
        vec3 middle = point+.46*path*ray;
        vec3 lightDir=normalize(vec3(-.53,-.65,-.78));
        float incoming = max(0.,sphereSegment(middle,lightDir,inner).y);
        float aperture=.32+.68*exp(-dot(middle.xz-vec2(-.23,-.12),middle.xz-vec2(-.23,-.12))*1.40);
        vec3 dyeScatter=vec3(.027,.002,.029)*aperture;
        color+=dyeScatter * exp(-dyeExtinction*incoming*.66)
             * (1.-exp(-path*.64))*exp(-dyeExtinction*path*.24);
        // Project the illuminated surface through the liquid onto the inner wall.
        // Its slope comes from the solver, so light travels with the actual swell.
        vec3 cap = vec3(point.x*.73,0.,point.z*.67);
        cap.y=fluidHeight(cap.xz);
        vec3 incident=normalize(vec3(.45,-.86,.22));
        vec3 bent=refract(incident,surfaceNormal(cap),1./waterIOR);
        float depth=max(0., cap.y-middle.y);
        vec3 projected=middle-bent*depth/max(.2,-bent.y);
        float uv=point.x*.68+projected.x*.32+.87*projected.y+.26*projected.z;
        float foot=smoothstep(.04,.72,depth);
        float focus=gaussian((uv+.44)/.22);
        float reflection=gaussian((uv+.68)/.078);
        color+=foot*min(1.,path*3.)*exp(-dyeExtinction*.35*path)
          *(focus*vec3(.53,.050,.31)+reflection*vec3(.53,.27,.13));
      }
    }
    return glare+(1.-faceReflectance)*color;
  }

  vec3 vessel(vec3 ray,vec3 outer) {
    vec3 normal=normalize(outer);
    float F=fresnel(-dot(ray,normal),glassIOR);
    vec3 outerHighlight=reflections(reflect(ray,normal),.016)*F;
    if(finish==2) {
      vec3 mirror=reflect(ray,normal);
      float facing=clamp(-dot(ray,normal),0.,1.);
      float rim=pow(1.-facing,1.7);
      float violetSilk=stripReflection(mirror,vec3(.84,.34,-.13),vec2(.90,.115),.33,.22);
      float roseSilk=stripReflection(mirror,vec3(-.87,.41,.14),vec2(.88,.21),-.65,-.26);
      float penumbra=softbox(mirror,vec3(-.55,.81,-.29),vec2(.92,.25),-.60,.19);
      float longKey=stripReflection(mirror,vec3(-.82,.54,-.02),vec2(.60,.057),-.63,-.23);
      vec3 coat=violetSilk*vec3(.28,.22,3.1)+roseSilk*vec3(1.78,.030,.78)
        +penumbra*vec3(.49,.10,.30)+longKey*vec3(9.8,8.1,8.6);
      outerHighlight+=coat*(.23+1.15*rim);
    }
    vec3 inGlass=refract(ray,normal,1./glassIOR);
    float glassDepth=sphereSegment(outer,inGlass,inner).x;
    if(glassDepth <= 0.) return outerHighlight;
    vec3 entry=outer+inGlass*glassDepth;
    float gap=signedSurface(entry);
    float wet=1.-smoothstep(-.0036,.0036,gap);
    vec3 light=vec3(0.);
    if(wet>0.) light += wet*cavity(entry-vec3(0.,max(0.,gap),0.),inGlass,true);
    if(wet<1.) light += (1.-wet)*cavity(entry+vec3(0.,max(0.,-gap),0.),inGlass,false);
    vec3 thicknessTint=finish==2 ? vec3(.74,1.38,.33) : glassExtinction;
    return outerHighlight+(1.-F)*light*exp(-thicknessTint*glassDepth);
  }

  void main() {
    vec2 uv=2.*screenUV-1.;
    vec3 forward=normalize(-cameraOrigin);
    vec3 horizontal=normalize(cross(forward,vec3(0.,1.,0.)));
    vec3 up=cross(horizontal,forward);
    vec3 ray=normalize(forward+horizontal*(uv.x*projection.x)+up*(uv.y*projection.y));
    float mid=-dot(cameraOrigin,ray);
    float square=1.-dot(cameraOrigin,cameraOrigin)+mid*mid;
    vec3 color=vec3(0.);
    if(square > -.006) {
      vec3 outer=cameraOrigin+ray*(mid-sqrt(max(0.,square)));
      color=vessel(ray,outer)*smoothstep(-.006,.006,square);
    }
    pixel=vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
}

"use strict";

const fluidLine = -.148;
const fluidRadius = .976;
const heightSize = 33;
const clampFluid = (value, lower, upper) => Math.min(upper, Math.max(lower, value));


function heightAt(field, x, z) {
  const grid = heightSize - 1;
  const gx = clampFluid((x / fluidRadius + 1) * grid / 2, 0, grid - .0001);
  const gz = clampFluid((z / fluidRadius + 1) * grid / 2, 0, grid - .0001);
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const i = iz * heightSize + ix;
  const front = field[i] + (field[i + 1] - field[i]) * (gx - ix);
  const back = field[i + heightSize] + (field[i + heightSize + 1] - field[i + heightSize]) * (gx - ix);
  return front + (back - front) * (gz - iz);
}

function makePaintMotion(Three) {
  const side = 14;
  const channels = 4;
  const data = new Uint8Array(side ** 3 * channels).fill(128);
  const accum = new Float32Array(data.length);
  const texture = new Three.Data3DTexture(data, side, side, side);
  texture.format = Three.RGBAFormat;
  texture.minFilter = texture.magFilter = Three.LinearFilter;
  texture.needsUpdate = true;
  let restSamples = null;
  let wasMoving = false;

  function update(samples, quiet) {
    if (quiet || !restSamples) {
      restSamples = samples;
      if (wasMoving) {
        data.fill(128);
        texture.needsUpdate = true;
        wasMoving = false;
      }
      return;
    }
    // Scatter the displacement of the existing solver markers to a low-res 3-D field.
    wasMoving = true;
    accum.fill(0);
    for (let i = 0; i < samples.length; i += 3) {
      const fx = clampFluid((samples[i] * .48 + .5) * side - .5, 0, side - 1.001);
      const fy = clampFluid((samples[i + 1] * .48 + .5) * side - .5, 0, side - 1.001);
      const fz = clampFluid((samples[i + 2] * .48 + .5) * side - .5, 0, side - 1.001);
      const x = Math.floor(fx), y = Math.floor(fy), z = Math.floor(fz);
      const dx = fx - x, dy = fy - y, dz = fz - z;
      const tx = samples[i] - restSamples[i];
      const ty = samples[i + 1] - restSamples[i + 1];
      const tz = samples[i + 2] - restSamples[i + 2];
      for (let oz = 0; oz < 2; oz++) {
        for (let oy = 0; oy < 2; oy++) {
          for (let ox = 0; ox < 2; ox++) {
            const weight = (ox ? dx : 1 - dx) * (oy ? dy : 1 - dy) * (oz ? dz : 1 - dz);
            const k = ((z + oz) * side * side + (y + oy) * side + x + ox) * channels;
            accum[k] += tx * weight;
            accum[k + 1] += ty * weight;
            accum[k + 2] += tz * weight;
            accum[k + 3] += weight;
          }
        }
      }
    }
    for (let i = 0; i < accum.length; i += channels) {
      const factor = (127 / .9) / Math.max(.075, accum[i + 3]);
      for (let c = 0; c < 3; c++) data[i + c] = clampFluid(Math.round(128 + accum[i + c] * factor), 0, 255);
    }
    texture.needsUpdate = true;
  }
  return { texture, update };
}

function writeFluidReadout(canvas, {mesh, stats, quiet, count, roll, pitch}) {
  canvas.dataset.rest = String(quiet);
  canvas.dataset.capSpread = stats.spread.toFixed(7);
  canvas.dataset.residual = stats.residual.toFixed(7);
  canvas.dataset.roll = roll.toFixed(6);
  canvas.dataset.pitch = pitch.toFixed(6);
  canvas.dataset.speed = stats.velocity.toFixed(4);
  canvas.dataset.fill = stats.fill.toFixed(6);
  canvas.dataset.left = heightAt(mesh, -.55, 0).toFixed(5);
  canvas.dataset.right = heightAt(mesh, .55, 0).toFixed(5);
  canvas.dataset.front = heightAt(mesh, 0, .55).toFixed(5);
  canvas.dataset.back = heightAt(mesh, 0, -.55).toFixed(5);
  canvas.dataset.particles = String(count);
  canvas.dataset.frames = String(1 + Number(canvas.dataset.frames || 0));
}

function buildVesselView(Three, canvas, context) {
  const width = 262, height = 251;
  const renderer = new Three.WebGLRenderer({ canvas, context, alpha: false, preserveDrawingBuffer: true, antialias: false });
  renderer.debug.onShaderError = (gl, program) => {
    throw new Error(gl.getProgramInfoLog(program) || "The liquid shader could not be linked.");
  };
  renderer.setPixelRatio(2);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = Three.SRGBColorSpace;
  renderer.toneMapping = Three.AgXToneMapping;
  renderer.toneMappingExposure = 1.03;

  const heights = new Uint16Array(heightSize ** 2);
  const field = new Three.DataTexture(heights, heightSize, heightSize, Three.RedFormat, Three.HalfFloatType);
  field.minFilter = field.magFilter = Three.LinearFilter;
  const paint = makePaintMotion(Three);

  const cameraOrigin = new Three.Vector3(0, vesselCamera.rise, vesselCamera.distance);
  const cameraRadius = cameraOrigin.length();
  const baseElevation = Math.atan2(cameraOrigin.y, cameraOrigin.z);
  const cone = (height / 226) / Math.sqrt(cameraRadius ** 2 - 1);
  const bounds = new Three.Vector2(fluidLine - .002, fluidLine + .017);
  const brand = new Three.Color(brandMagenta);
  const absorption = channel => .095 - .65 * Math.log(.025 + .975 * channel) / 1.35;
  const uniforms = {
    heightField: { value: field },
    paintDisplacement: { value: paint.texture },
    atRest: { value: true },
    finish: { value: liquidFinishes[standardFinish] },
    dyeExtinction: { value: new Three.Vector3(absorption(brand.r),absorption(brand.g),absorption(brand.b)) },
    cameraOrigin: { value: cameraOrigin },
    projection: { value: new Three.Vector2(cone * width / height, cone) },
    surfaceBounds: { value: bounds },
  };
  const material = new Three.ShaderMaterial({
    uniforms,
    glslVersion: Three.GLSL3,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      out vec2 screenUV;
      void main() {
        screenUV = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: makeVesselFragment(fluidLine, fluidRadius),
  });
  const scene = new Three.Scene();
  scene.add(new Three.Mesh(new Three.PlaneGeometry(2, 2), material));
  const camera = new Three.Camera();
  canvas.dataset.engine = "three.js r" + Three.REVISION;
  function appearance(name) {
    renderer.toneMapping = name === "magenta" ? Three.NeutralToneMapping : Three.AgXToneMapping;
    uniforms.finish.value = liquidFinishes[name];
    canvas.dataset.material = name;
  }

  function renderView() {
    renderer.render(scene, camera);
  }

  function update(state) {
    const {mesh, grains, quiet} = state;
    let low = fluidLine, high = fluidLine;
    for (let i = 0; i < mesh.length; i++) {
      const surface = mesh[i];
      heights[i] = Three.DataUtils.toHalfFloat(surface);
      low = Math.min(low,surface);
      high = Math.max(high,surface);
    }
    bounds.set(low - .002, high + .017);
    field.needsUpdate = true;
    paint.update(grains, quiet);
    uniforms.atRest.value = quiet;
    renderView();
    writeFluidReadout(canvas, state);
  }

  function orbit(azimuth, elevation) {
    const height = baseElevation + elevation;
    const horizontal = cameraRadius * Math.cos(height);
    cameraOrigin.set(horizontal * Math.sin(azimuth), cameraRadius * Math.sin(height), horizontal * Math.cos(azimuth));
    canvas.dataset.azimuth = azimuth.toFixed(6);
    canvas.dataset.elevation = elevation.toFixed(6);
  }

  async function prepare() {
    appearance('magenta');
    await renderer.compileAsync(scene, camera);
  }
  function dispose() {
    scene.children[0].geometry.dispose();
    material.dispose();
    field.dispose();
    paint.texture.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return { update, orbit, appearance, renderView, prepare, dispose };
}


"use strict";

// Image-based shading for hosts without WebGL. The free surface is projected
// from the live 3-D solver; the atlas only supplies resting glass and liquid optics.
async function buildCompatibleVessel(canvas) {
  const w = 320, h = 306, azimuths = 8, slices = 17, samples = 89;
  const elevations = [-62, -36, -14, 0, 16, 40, 70];
  const degree = Math.PI / 180;
  const distance = Math.hypot(vesselCamera.distance, vesselCamera.rise);
  const baseElevation = Math.atan2(vesselCamera.rise, vesselCamera.distance);
  const radius = h * 113 / 251, focal = radius * Math.sqrt(distance * distance - 1);
  const capRadius = Math.sqrt(fluidRadius * fluidRadius - fluidLine * fluidLine);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", {alpha:false});
  if (!ctx) throw new Error("Canvas 2D unavailable");
  canvas.dataset.engine = "Canvas 2D";
  const tile = document.createElement("canvas");
  tile.width = w; tile.height = h;
  const tileCtx = tile.getContext("2d", {alpha:false, willReadFrequently:true});
  const base = ctx.createImageData(w, h), output = ctx.createImageData(w, h);
  const mask = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = Math.hypot(x + .5 - w / 2, y + .5 - h / 2) / radius;
    mask[y * w + x] = Math.min(1, Math.max(0, (1 - r) * 65));
  }

  function makeProfile() {
    return { rows: Array.from({length:slices}, () => new Float32Array(w)),
      top: new Float32Array(w), bottom: new Float32Array(w) };
  }
  function projectSurface(out, mesh, azimuth, elevation) {
    const ca = Math.cos(azimuth), sa = Math.sin(azimuth);
    const ce = Math.cos(baseElevation + elevation), se = Math.sin(baseElevation + elevation);
    out.top.fill(Infinity); out.bottom.fill(-Infinity);
    for (let layer = 0; layer < slices; layer++) {
      const row = out.rows[layer], depth = layer * 2 / (slices - 1) - 1;
      let column = 0, prevX = 0, prevY = 0;
      for (let i = 0; i < samples; i++) {
        const theta = Math.PI * i / (samples - 1);
        let side = -capRadius * Math.cos(theta), forward = depth * capRadius * Math.sin(theta);
        let level = fluidLine;
        if (mesh) {
          const worldX = side * ca + forward * sa, worldZ = forward * ca - side * sa;
          level = heightAt(mesh, worldX, worldZ);
          const edge = Math.sqrt(Math.max(.01, fluidRadius ** 2 - level ** 2)) / capRadius;
          side *= edge; forward *= edge;
          level = heightAt(mesh, worldX * edge, worldZ * edge);
        }
        const scale = focal / (distance - level * se - forward * ce);
        const sx = w / 2 + scale * side, sy = h / 2 - scale * (level * ce - forward * se);
        if (!i) { prevX = sx; prevY = sy; }
        while (column < w && column + .5 <= sx) {
          const t = Math.max(0, Math.min(1, (column + .5 - prevX) / Math.max(.0001, sx - prevX)));
          row[column++] = prevY + (sy - prevY) * t;
        }
        prevX = sx; prevY = sy;
      }
      row.fill(prevY, column);
      for (let x = 0; x < w; x++) {
        out.top[x] = Math.min(out.top[x], row[x]);
        out.bottom[x] = Math.max(out.bottom[x], row[x]);
      }
    }
  }

  const reference = elevations.map(elevation => {
    const shape = makeProfile();
    projectSurface(shape, null, 0, elevation * degree);
    return shape;
  });
  const levelView = makeProfile(), moving = makeProfile();
  async function loadAtlas(name) {
    try {
      const img = new Image();
      const loaded = new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
      img.src = new URL("/anovator-p-series-demo/8917/content/balance-score/" + name + ".webp", import.meta.url).href;
      await loaded;
      return img.naturalWidth === w * azimuths && img.naturalHeight === h * elevations.length ? img : null;
    } catch { return null; }
  }
  const names = ["magenta"];
  const images = await Promise.all(names.map(loadAtlas));
  const atlas = Object.fromEntries(names.map((name,i) => [name,images[i]]));
  const cache = new Map();
  canvas.dataset.optics = images.every(Boolean) ? "atlas" : "local";
  const gradients = {
    water: ["#74858d","#15232a","#273a44","#79888b","#90a0a5"],
    gold: ["#c8ad88","#6e5742","#554234","#97816a","#b7a087"],
    magenta: ["#e084a6","#6e062e","#2c081d","#8e1248","#ae6f8d"],
  };

  // Draw a neutral optical plate if the host also disables embedded images.
  function drawLocalPlate(name, column, row) {
    const c = tileCtx, cx = w / 2, cy = h / 2, shape = reference[row];
    const shift = Math.sin(column * 2 * Math.PI / azimuths);
    c.fillStyle = "#000"; c.fillRect(0, 0, w, h); c.save();
    c.beginPath(); c.arc(cx, cy, radius, 0, Math.PI * 2); c.clip();
    const glass = c.createRadialGradient(cx - .32 * radius + shift * 15, cy - .42 * radius, 0, cx, cy, radius);
    glass.addColorStop(0,"#222a2e"); glass.addColorStop(.74,"#060a0d");
    glass.addColorStop(.97,"#141a1e"); glass.addColorStop(1,"#8a8a85");
    c.fillStyle = glass; c.fillRect(0, 0, w, h);
    c.beginPath(); c.moveTo(0,h);
    for (let x=0;x<w;x++) c.lineTo(x,shape.top[x]);
    c.lineTo(w,h); c.closePath(); c.save(); c.clip();
    const bulk = c.createLinearGradient(0, cy - .2 * radius, 0, cy + radius);
    const colors = gradients[name];
    bulk.addColorStop(0, colors[0]);
    bulk.addColorStop(.36, colors[1]);
    bulk.addColorStop(.70, colors[2]);
    bulk.addColorStop(1, colors[3]);
    c.fillStyle = bulk; c.fillRect(0,0,w,h);
    c.beginPath();
    for (let x=0;x<w;x++) { if (x) c.lineTo(x,shape.top[x]); else c.moveTo(x,shape.top[x]); }
    for (let x=w-1;x>=0;x--) c.lineTo(x,shape.bottom[x]);
    c.closePath(); c.fillStyle=colors[4]; c.fill();
    c.restore(); c.strokeStyle="#a4a29c"; c.lineWidth=1;
    c.beginPath(); c.arc(cx,cy,radius-1,0,Math.PI*2); c.stroke(); c.restore();
  }
  function pixels(name, col, row) {
    const key = name + "/" + col + "/" + row;
    if (cache.has(key)) return cache.get(key);
    if (atlas[name]) tileCtx.drawImage(atlas[name], col*w, row*h, w, h, 0, 0, w, h);
    else drawLocalPlate(name, col, row);
    const data = tileCtx.getImageData(0,0,w,h).data;
    cache.set(key, data);
    if (cache.size > 12) cache.delete(cache.keys().next().value);
    return data;
  }
  function weightOutside(gap, fade) {
    const left = Math.max(0,1-gap/fade);
    return left * left;
  }
  function matchBand(y, top, bottom, refTop, refBottom) {
    if (y < top) return y + (refTop-top) * weightOutside(top-y, radius*.48);
    if (y > bottom) return y + (refBottom-bottom) * weightOutside(y-bottom, radius*.60);
    return refTop + (refBottom-refTop) * (y-top) / Math.max(.25,bottom-top);
  }

  let finish = standardFinish, az = 0, el = 0, state = null, dirty = true;
  function makeBase() {
    projectSurface(levelView, null, az, el);
    const longitude = ((az/(2*Math.PI) % 1 + 1) % 1) * azimuths;
    const c0 = Math.floor(longitude) % azimuths, c1 = (c0 + 1) % azimuths, fx = longitude % 1;
    const latitude = Math.max(elevations[0], Math.min(elevations.at(-1), el/degree));
    let r0 = 0;
    while (r0 < elevations.length - 2 && latitude >= elevations[r0+1]) r0++;
    const fy = (latitude-elevations[r0]) / (elevations[r0+1]-elevations[r0]);
    const plates = [[c0,r0,(1-fx)*(1-fy)],[c1,r0,fx*(1-fy)],[c0,r0+1,(1-fx)*fy],[c1,r0+1,fx*fy]]
      .filter(([, , a]) => a > .00001).map(([c,r,a])=>({data:pixels(finish,c,r), shape:reference[r], a}));
    if (plates.length === 1) { base.data.set(plates[0].data); dirty = false; return; }
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const p = y*w+x, i=p*4, rim=mask[p];
      let red=0,green=0,blue=0;
      for (const {data,shape,a} of plates) {
        const sy = matchBand(y,levelView.top[x],levelView.bottom[x],shape.top[x],shape.bottom[x]);
        const v = Math.max(0,Math.min(h-1.001,y+(sy-y)*rim)), y0=Math.floor(v), f=v-y0;
        const k=(y0*w+x)*4, j=k+w*4;
        red+=a*(data[k]+(data[j]-data[k])*f);green+=a*(data[k+1]+(data[j+1]-data[k+1])*f);
        blue+=a*(data[k+2]+(data[j+2]-data[k+2])*f);
      }
      base.data[i]=red; base.data[i+1]=green; base.data[i+2]=blue; base.data[i+3]=255;
    }
    dirty = false;
  }
  function renderView() {
    if (!state) return;
    if (dirty) makeBase();
    if (state.quiet) {ctx.putImageData(base,0,0);return;}
    projectSurface(moving,state.mesh,az,el);
    const src=base.data, dst=output.data;
    dst.set(src);
    for (let x=1;x<w-1;x++) {
      const top=moving.top[x], bottom=moving.bottom[x];
      const lo=Math.max(0,Math.floor(top-radius*.48)), hi=Math.min(h-1,Math.ceil(bottom+radius*.60));
      for (let y=lo;y<=hi;y++) {
        const p=y*w+x, rim=mask[p];
        if (!rim) continue;
        // Supersample the thin moving contact strip, where a coverage change
        // between adjacent rows otherwise looks stepped on the enlarged review.
        const taps = y > top-1 && y < bottom+1 ? 3 : 1;
        let red=0, green=0, blue=0;
        for (let tap=0;tap<taps;tap++) {
          const at=y+(tap+.5)/taps-.5;
          let sy=matchBand(at,top,bottom,levelView.top[x],levelView.bottom[x]), gloss=1;
          if (at>=top && at<=bottom) {
            // Nearer folds occlude farther ones when the observer orbits the tank.
            for (let z=slices-1;z>0;z--) {
              const near=moving.rows[z], a=near[x], b=moving.rows[z-1][x];
              if ((at-a)*(at-b)>0 || Math.abs(a-b)<.01) continue;
              const t=(at-a)/(b-a), level=levelView.rows[z];
              sy=level[x]+(levelView.rows[z-1][x]-level[x])*t;
              const slope=.5*((near[x+1]-near[x-1])-(level[x+1]-level[x-1]));
              gloss += Math.max(-.15,Math.min(.22,slope*.27))*rim;
              break;
            }
          }
          const v=Math.max(0,Math.min(h-1.001,at+(sy-at)*rim)), y0=Math.floor(v), f=v-y0;
          const k=(y0*w+x)*4,j=k+w*4;
          red+=(src[k]+(src[j]-src[k])*f)*gloss;
          green+=(src[k+1]+(src[j+1]-src[k+1])*f)*gloss;
          blue+=(src[k+2]+(src[j+2]-src[k+2])*f)*gloss;
        }
        const i=p*4;
        dst[i]=red/taps; dst[i+1]=green/taps; dst[i+2]=blue/taps;
      }
    }
    ctx.putImageData(output,0,0);
  }
  return {
    update(next) {state=next;renderView();writeFluidReadout(canvas,next);},
    orbit(azimuth,elevation) {
      dirty ||= az!==azimuth || el!==elevation;
      az=azimuth;el=elevation;
      canvas.dataset.azimuth=az.toFixed(6);canvas.dataset.elevation=el.toFixed(6);
    },
    appearance(name) {dirty ||= finish!==name;finish=name;canvas.dataset.material=name;},
    renderView,
  };
}

export { buildVesselView, buildCompatibleVessel };
