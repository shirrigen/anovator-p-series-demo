/* G01 film comparison. The film's reflected light and transmission are
 * independent. Two traced fold curves carry the narrow reflected crests.
 */
(() => {
  'use strict';
  const { knots, states, folds } = window.GoldGeometry;
  const TAU = Math.PI * 2;
  const ANGULAR = 288;
  const RADIAL = 144;
  const MAX_POINTS = states.M00.points.length+8;
  const MAX_CONTACTS = 4;
  const DEFAULT_COLOR = '#e5c69a';
  // Optical depth references from the original M00 lighting study, in paint order.
  // The soft upper-left pearl passes behind the lip; the lower-right one sits in front.
  const depthReferences = {
    2: { opacity:.65, orbit:.76, size:.96 },
    7: { opacity:.84, orbit:.98, size:.90 },
    11:{ opacity:.52, orbit:1.03, size:.91, keepAboveStatus:true },
  };

  const vertexShader = /* glsl */ `
    attribute float lightResponse;
    attribute float inset;
    attribute vec2 upperFold;
    attribute vec2 lowerFold;
    attribute vec3 upperReflection;
    attribute vec3 lowerReflection;
    uniform vec4 breathShape;
    varying vec2 opticalPosition;
    uniform vec4 foldBend;
    uniform vec2 foldSlide;
    uniform vec4 contacts[${MAX_CONTACTS}];
    uniform int contactCount;
    varying float contactLight;
    varying float radiance;
    varying float rimInset;
    varying vec2 upperRidge;
    varying vec2 lowerRidge;
    varying vec3 upperLight;
    varying vec3 lowerLight;

    float localWeight(vec2 p, vec2 anchor, vec2 spread) {
      vec2 relative = (p - anchor) / spread;
      return exp(-.5 * dot(relative, relative));
    }

    vec2 bendFolds(vec2 p) {
      float upper = localWeight(p, vec2(.11,.43), vec2(.27,.16));
      float left = localWeight(p, vec2(-.43,.12), vec2(.18,.24));
      float lower = localWeight(p, vec2(-.12,-.40), vec2(.30,.18));
      float right = localWeight(p, vec2(.46,-.10), vec2(.16,.24));
      vec2 pull = upper * vec2(foldSlide.x, foldBend.x)
        + left * vec2(-foldBend.y, foldSlide.y)
        + lower * vec2(-.26,-.97) * foldBend.z
        + right * vec2(.97,.24) * foldBend.w;
      return pull * smoothstep(.17,.36,length(p));
    }

    void main() {
      vec3 bent = position;
      vec2 shear = vec2(position.y,position.x)*breathShape.zw;
      float edgeFade = 1.-smoothstep(.70,1.64,length(position.xy));
      bent.xy = position.xy*breathShape.xy + shear*edgeFade + bendFolds(position.xy);
      vec2 resting = bent.xy;
      contactLight = 0.;
      for (int i=0; i<${MAX_CONTACTS}; i++) {
        if (i>=contactCount) break;
        vec4 hit=contacts[i];
        vec2 d=(resting-hit.xy)/hit.w;
        float response=exp(-.5*dot(d,d));
        bent.xy+=normalize(hit.xy)*hit.z*response;
        contactLight+=response*max(0.,hit.z/hit.w);
      }
      opticalPosition = bent.xy;
      radiance = lightResponse;
      rimInset = inset;
      upperRidge = upperFold;
      lowerRidge = lowerFold;
      upperLight = upperReflection;
      lowerLight = lowerReflection;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(bent,1.);
    }
  `;
  const fragmentShader = /* glsl */ `
    precision highp float;
    uniform vec4 points[${MAX_POINTS}];
    uniform vec4 pointShapes[${MAX_POINTS}];
    uniform float sourceUnit;
    uniform float strengths[${MAX_POINTS}];
    uniform float visibility[${MAX_POINTS}];
    uniform int pointCount;
    uniform int referenceCount;
    uniform float depthField;
    uniform bool showFilm;
    uniform bool showPoints;
    uniform vec3 tint;
    uniform bool customColor;
    uniform bool balanceMagenta;
    uniform float airflow;
    uniform bool optical;
    uniform int backing;
    uniform vec3 backingColor;
    uniform float exposure;
    uniform float breathing;
    varying float contactLight;
    varying vec2 opticalPosition;
    varying float radiance;
    varying float rimInset;
    varying vec2 upperRidge;
    varying vec2 lowerRidge;
    varying vec3 upperLight;
    varying vec3 lowerLight;

    vec3 toLinear(vec3 c) {
      return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
    }
    vec3 toDisplay(vec3 c) {
      return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
    }
    vec4 over(vec4 front, vec4 back) {
      return front+back*(1.-front.a);
    }
    vec3 gold(float intensity) {
      float i = clamp(intensity,0.,1.);
      float cream = smoothstep(.78,1.0,i);
      vec3 tone = vec3(1.,.779+.071*i+.103*cream,
                         .418+.210*pow(i,.91)+.24*cream);
      if (customColor) {
        vec3 mixed = tint / max(.05,max(tint.r,max(tint.g,tint.b)));
        tone = mix(mixed,vec3(1.),.64*cream);
      }
      return tone;
    }
    vec4 film() {
      float response = clamp(radiance,0.,1.);
      float r = response*smoothstep(.002,.023,response);
      float alpha = pow(r,.79);
      if (alpha < .0001) return vec4(0.);
      vec3 pigment = clamp(gold(r)*r/alpha,0.,1.);
      return vec4(toLinear(pigment)*alpha,alpha);
    }

    vec3 canvasBacking() {
      if (backing != 2) return backingColor;
      // A generated grid behind the film reveals its light transmission.
      vec2 coordinate = opticalPosition * 7.5;
      vec2 stripe = abs(fract(coordinate + .5) - .5);
      vec2 width = fwidth(coordinate);
      vec2 lines = 1. - smoothstep(vec2(.013), vec2(.013) + width, stripe);
      return mix(backingColor, vec3(.40, .43, .47), max(lines.x, lines.y)*.8);
    }

    vec3 filmTone(float light) {
      // Approximate the relationship of color and brightness measured on
      // the dark G01 artwork, before computing transmission.
      float high = smoothstep(.77, .999, light);
      return vec3(1.,
        .735 + .11*sqrt(light) + .128*high,
        .287 + .355*sqrt(light) + .250*high);
    }

    float ridgeStrength(vec2 ridge, float width) {
      float pixel = fwidth(ridge.x);
      float core = sqrt(width*width + .20*pixel*pixel);
      float distance = ridge.x/core;
      float crest = min(1., width*1.5/core)*exp(-.5*distance*distance);
      return ridge.y*crest;
    }

    // The Balance finish uses a rose dye with a neutral strip light and a
    // cool side reflection. Tint the light that the film actually reflects.
    vec3 roseReflection(float light, float coolSide, float strip) {
      float level = clamp(light,0.,1.);
      vec3 dye = mix(vec3(.58,.075,.36), vec3(.937,.039,.416),
                     smoothstep(.035,.50,level));
      vec3 hue = mix(dye, vec3(.28,.18,.98), clamp(coolSide,0.,.91));
      float satin = smoothstep(.34,.80,level);
      hue = mix(hue, vec3(1.,.38,.67), satin*(1.-coolSide)*.34);
      float gloss = smoothstep(.52,.94,level) * (.30+.70*strip);
      return level * mix(hue, vec3(1.,.945,.975), gloss);
    }

    // Grade the measured light in linear space. Using only the red maximum
    // of the gold sample loses both its broad fold and its neutral softbox.
    vec3 roseCoating(vec3 measured, float coolSide, float strip) {
      const vec3 luma = vec3(.2126,.7152,.0722);
      float peak = max(measured.r,max(measured.g,measured.b));
      float baseY = dot(toLinear(measured),luma);
      vec3 dye = toLinear(roseReflection(peak,coolSide,strip));
      vec3 hue = dye / max(.000001,dot(dye,luma));
      float shoulder = smoothstep(.20,.86,peak);
      float neutral = .065 + shoulder*(.16+.18*strip) + .17*smoothstep(.72,1.,peak);
      float y = baseY * mix(.53,.84,smoothstep(.13,.96,peak));
      vec3 color = y*mix(hue,vec3(1.),neutral);
      float top = max(color.r,max(color.g,color.b));
      // A soft roll-off keeps a change in exposure readable along the crest.
      float ceiling = mix(.88,.974,smoothstep(.55,.99,peak))
        + .024*strip*smoothstep(.84,.98,peak);
      float headroom = ceiling-y;
      float saturation = max(0.,top-y)/max(.001,headroom);
      return vec3(y) + (color-vec3(y))*pow(1.+pow(saturation,4.),-.25);
    }

    vec3 reflectedFilm() {
      float light = clamp(radiance,0.,1.);
      float r = light*smoothstep(.003,.023,light);
      vec3 diffuse = r*filmTone(r);
      vec3 upper = mix(diffuse, max(diffuse, upperLight), ridgeStrength(upperRidge,1.45));
      vec3 faceted = mix(upper, max(upper, lowerLight), ridgeStrength(lowerRidge,1.5));
      if (balanceMagenta) {
        float crest = max(ridgeStrength(upperRidge,3.1),ridgeStrength(lowerRidge,3.4));
        vec2 p = opticalPosition;
        float side = smoothstep(.03,.47,p.x-.22*p.y);
        float rim = exp(-pow((rimInset-7.)/24.,2.))*smoothstep(.018,.19,light);
        float sideBox = side*(.32+.68*exp(-pow((p.y+.01)/.30,2.)));
        float cold = sideBox*(.62+.30*rim) + .23*smoothstep(.32,.50,-p.y);
        vec3 reflected = roseCoating(clamp(faceted*(1.+.045*airflow*crest),0.,1.),cold,crest);
        return reflected + (1.-reflected)*vec3(.004,.002,.028)*sideBox*rim;
      }
      if (customColor) {
        vec3 dye = tint / max(.05,max(tint.r,max(tint.g,tint.b)));
        float peak = max(faceted.r,max(faceted.g,faceted.b));
        faceted = peak * mix(dye,vec3(1.),.74*smoothstep(.78,1.,peak));
      }
      return toLinear(faceted);
    }

    float filmDensity() {
      float support = smoothstep(-1.5,21.,rimInset);
      float shoulder = exp(-max(rimInset,0.)/81.);
      float upper = upperRidge.y * exp(-.5*pow(abs(upperRidge.x)/15.,2.));
      float lower = lowerRidge.y * exp(-.5*pow(abs(lowerRidge.x)/19.,2.));
      return support*(.013 + .179*shoulder + .131*max(upper,lower));
    }

    vec4 sphere(vec2 p, float focus, float strength, bool incoming, float joining) {
      float r = length(p);
      float width = focus*.86 + .59*fwidth(r) + .002;
      float coverage = 1.-smoothstep(1.-width,1.+width,r);
      if (coverage < .0001) return vec4(0.);
      // Orthographic sphere normal. The softer lit shape on far spheres is
      // made from a broad analytic highlight and a wider optical footprint.
      vec3 n = normalize(vec3(p, sqrt(max(.002,1.-min(r*r,.998)))));
      vec3 boxKey = normalize(vec3(-.47,.48,.75));
      vec3 boxFill = normalize(vec3(.57,-.59,.60));
      float key = max(0.,dot(n,boxKey));
      float fill = max(0.,dot(n,boxFill));
      float wide = pow(key,2.5);
      float glint = pow(key,mix(15.,5.8,clamp(focus*2.4,0.,1.)));
      float bounce = pow(fill,7.5);
      float red = clamp(strength*(.43 + .32*wide + .43*glint + .30*bounce),0.,1.);
      if (optical) {
        float brightness = clamp(strength*(.48 + .31*wide + .43*glint + .39*bounce),0.,1.);
        float veil = focus > .105 ? clamp(.15 + .51*brightness, .23, .51) : .988;
        if (incoming) {
          // A curved reflection runs around the shoulder. The film below an
          // arriving pearl becomes visible through it when their skins meet.
          float grazing = pow(1.-n.z,2.2);
          float lip = grazing*smoothstep(-.2,.8,dot(n.xy,vec2(-.78,.63)));
          brightness = clamp(brightness*(.91+.09*n.z)+.15*strength*lip,0.,1.);
          float focusMix = smoothstep(.04,.19,focus);
          veil = mix(.85,.45,focusMix)*(1.-.47*joining)+.10*grazing;
        }
        vec3 measured = brightness * (customColor ? gold(brightness) : filmTone(brightness));
        vec3 reflected = toLinear(measured);
        if (balanceMagenta) {
          float coolRim = .91*smoothstep(-.19,.91,n.x)*(.59+.41*pow(1.-n.z,2.));
          reflected = roseCoating(measured,coolRim,glint);
        }
        return vec4(reflected*coverage,veil*coverage);
      }
      float density = clamp(.99-.75*focus, .42,.998);
      float alpha = coverage*density;
      vec3 surface = clamp(gold(red)*red/density,0.,1.);
      return vec4(toLinear(surface)*alpha,alpha);
    }
    // Smooth union of the incoming drop and the traced film silhouette.
    // Only render the short neck between the two interfaces.
    vec4 meniscus(vec2 p, float radius, float join) {
      float filmDistance=-rimInset*sourceUnit;
      float dropDistance=(length(p)-1.)*radius;
      float width=radius*(.62+1.28*join);
      float overlap=max(0.,1.-abs(filmDistance-dropDistance)/width);
      float boundary=min(filmDistance,dropDistance)-.25*width*overlap*overlap;
      float aa=.6*fwidth(boundary)+.012*radius;
      float bridge=overlap*overlap*(1.-smoothstep(-aa,aa,boundary))
        *smoothstep(-.8*radius,.04*radius,min(filmDistance,dropDistance))*join;
      float light=.32+.55*exp(-abs(boundary)/(.19*radius+aa));
      vec3 measured=light*filmTone(light);
      vec3 tone=balanceMagenta ? roseCoating(measured,.15,.90) : toLinear(measured);
      return vec4(tone*bridge,.78*bridge);
    }
    void main() {
      vec4 far = vec4(0.);
      vec4 near = vec4(0.);
      vec4 joined = vec4(0.);
      if (showPoints) {
        for (int i=0; i<${MAX_POINTS}; ++i) {
          if (i>=pointCount) break;
          vec4 at = points[i];
          if (visibility[i]<.001) continue;
          // All fragments must reach the derivative in sphere() together.
          // Its radial coverage rejects pixels outside the pearl.
          vec2 relative=opticalPosition-at.xy;
          if (showFilm && depthField>0. && i<referenceCount && at.w>.105) {
            // A rear reflection shifts slightly where it is seen through the curved lip.
            float lens=smoothstep(-.5,14.,rimInset)*exp(-max(0.,rimInset)/42.);
            relative-=opticalPosition*(7.0*sourceUnit*depthField*lens/max(.12,length(opticalPosition)));
          }
          vec2 p=relative/at.z;
          vec4 shape=pointShapes[i];
          vec2 axis=shape.xy, across=vec2(-axis.y,axis.x);
          p=axis*dot(p,axis)/shape.z + across*dot(p,across)*shape.z;
          vec4 light = sphere(p,at.w,strengths[i],i>=referenceCount,shape.w)*visibility[i];
          if (shape.w>.001) joined=over(meniscus(p,at.z,shape.w)*visibility[i],joined);
          if (at.w>.105) far=over(light,far);
          else near=over(light,near);
        }
      }
      vec3 backdrop = canvasBacking();
      if (!optical) {
        vec4 paint=over(near,over(showFilm ? film() : vec4(0.),far));
        vec3 pigment = toDisplay(clamp(paint.rgb/max(paint.a,.0001),0.,1.));
        if (backing > 0) gl_FragColor=vec4(mix(backdrop,pigment,paint.a),1.);
        else if (paint.a<.5/255.) gl_FragColor=vec4(0.);
        else gl_FragColor=vec4(pigment*paint.a,paint.a);
        return;
      }

      vec3 reflection = showFilm ? clamp(reflectedFilm()*exposure*breathing,0.,1.) : vec3(0.);
      if (showFilm && contactLight>.001) {
        float glint=contactLight*exp(-.5*pow((rimInset-4.)/10.,2.));
        vec3 echo=balanceMagenta ? vec3(.93,.50,.72) : vec3(1.,.74,.40);
        reflection+=(1.-reflection)*toLinear(echo)*min(.68,1.45*glint);
      }
      float density = showFilm ? filmDensity() : 0.;
      vec3 transmittance = exp(-density*vec3(.46,.72,1.));
      if (balanceMagenta) transmittance = exp(-density*vec3(.35,1.72,.68));
      vec3 behind = far.rgb*exposure + (1.-far.a)*toLinear(backdrop);
      // Keep bright speculars within the display range. Coverage and glow
      // are handled independently from absorption of the backing.
      vec3 through = behind*transmittance;
      vec3 viewed = reflection + (1.-reflection)*through;
      viewed=joined.rgb*exposure + (1.-joined.a)*viewed;
      vec3 combined = near.rgb*exposure + (1.-near.a)*viewed;
      if (backing > 0) {
        gl_FragColor=vec4(toDisplay(clamp(combined,0.,1.)),1.);
      } else {
        vec3 onBlack = toDisplay(clamp(combined,0.,1.));
        float coverage = 1.-(1.-near.a)*(1.-joined.a)*(1.-far.a)*exp(-density);
        // onBlack is the film's contribution in display space. Store it directly
        // in the premultiplied drawing buffer; the page adds background*(1-a).
        // Coverage must accommodate the brightest channel, including the specular.
        float a = max(coverage,max(onBlack.r,max(onBlack.g,onBlack.b)));
        gl_FragColor = a < .5/255. ? vec4(0.) : vec4(onBlack,a);
      }
    }
  `;

  function clamp(value, min, max) {
    return Math.max(min,Math.min(max,value));
  }

  function periodicCubic(array, index) {
    const n = array.length;
    const i = Math.floor(index);
    const t = index-i;
    const [a,b,c,d] = [-1,0,1,2].map(offset => array[(i+offset+n)%n]);
    const value = b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*b-a-3*c+d)));
    return clamp(value,Math.min(b,c),Math.max(b,c));
  }

  function weights(depth) {
    const x = clamp(depth,knots[3],knots[knots.length-4] - .000001);
    let span = 3;
    while (span < knots.length-5 && knots[span+1] <= x) span++;
    const w = [1,0,0,0];
    const left = [0,0,0,0];
    const right = [0,0,0,0];
    for (let j=1; j<=3; j++) {
      left[j]=x-knots[span+1-j];
      right[j]=knots[span+j]-x;
      let carry=0;
      for (let k=0;k<j;k++) {
        const ratio=w[k]/(right[k+1]+left[j-k]);
        w[k]=carry+right[k+1]*ratio;
        carry=left[j-k]*ratio;
      }
      w[j]=carry;
    }
    return {base:span-3, w};
  }

  function response(row, b) {
    return row[b.base]*b.w[0]+row[b.base+1]*b.w[1]+row[b.base+2]*b.w[2]+row[b.base+3]*b.w[3];
  }

  function foldLookup(points) {
    const curve = new THREE.SplineCurve(points.map(([x,y]) => new THREE.Vector2(x,y)));
    const outline = curve.getPoints(512);
    const start = points[0][0];
    const end = points.at(-1)[0];
    const samples = [];
    let edge = 0;
    let colorEdge = 0;
    for (let x=start;x<=end;x++) {
      while (edge < outline.length-2 && outline[edge+1].x < x) edge++;
      while (colorEdge < points.length-2 && points[colorEdge+1][0] < x) colorEdge++;
      const a = outline[edge];
      const b = outline[edge+1];
      const slope = (b.y-a.y)/(b.x-a.x);
      const mix = (x-points[colorEdge][0])/(points[colorEdge+1][0]-points[colorEdge][0]);
      const rgb = points[colorEdge].slice(2).map((v,i) =>
        (v+(points[colorEdge+1][i+2]-v)*mix)/255);
      const fade = clamp(Math.min(x-start, end-x)/23.,0,1);
      samples.push({ y:a.y+(x-a.x)*slope, normalY:1./Math.hypot(1.,slope),
        weight:fade*fade*(3.-2.*fade), rgb });
    }
    return { start, end, samples };
  }

  const upper = foldLookup(folds.upper);
  const lower = foldLookup(folds.lower);

  function writeRidge(lookup, x, y, index, ridge, rgb) {
    const column = clamp(x,lookup.start,lookup.end)-lookup.start;
    const left = Math.floor(column);
    const t = column-left;
    const a = lookup.samples[left];
    const b = lookup.samples[Math.min(left+1,lookup.samples.length-1)];
    const yOnRidge = a.y+(b.y-a.y)*t;
    ridge[index*2]=(y-yOnRidge)*(a.normalY+(b.normalY-a.normalY)*t);
    ridge[index*2+1]=a.weight+(b.weight-a.weight)*t;
    for (let channel=0;channel<3;channel++) rgb[index*3+channel]=
      a.rgb[channel]+(b.rgb[channel]-a.rgb[channel])*t;
  }

  function createFilm(state, fullField) {
    const extraRing=fullField ? 1 : 0;
    const stride = RADIAL+2+extraRing;
    const total = (ANGULAR+1)*stride;
    const xyz = new Float32Array(total*3);
    const energy = new Float32Array(total);
    const inset = new Float32Array(total);
    const upperFold = new Float32Array(total*2);
    const lowerFold = new Float32Array(total*2);
    const upperReflection = new Float32Array(total*3);
    const lowerReflection = new Float32Array(total*3);
    const triangles = new Uint32Array(ANGULAR*(stride-1)*6);
    const depths = Array.from({length:RADIAL+1}, (_,i) => -64 + (444+64) * i / RADIAL);
    const basis = depths.map(weights);
    const normalizer = 2/state.extent;
    const dataStride = state.radius.length;
    // Evaluate the cubic light functions at the mesh rings. This generates
    // continuous bands in geometric coordinates, independent of pixel density.
    const columns = basis.map(b => state.coefficients.map(row => response(row,b)));

    for (let i=0;i<=ANGULAR;i++) {
      const fraction=(i%ANGULAR)/ANGULAR;
      const theta = TAU*fraction;
      const r24=periodicCubic(state.radius,fraction*dataStride);
      const c=Math.cos(theta), s=-Math.sin(theta);
      for (let j=0;j<stride;j++) {
        const index=i*stride+j;
        const ring=j-extraRing;
        const d=ring<=0 ? -1000 : depths[ring-1];
        const r=ring<=0 ? state.extent*(ring<0 ? 3:1) : Math.max(0,r24-d);
        const foil = clamp((r24-r)/r24,0,1);
        const bending = (1.-foil)*foil;
        // The membrane has shallow continuous depth and two opposing folds.
        const z = ring<=0 ? 0 : .23*foil+.46*bending*(.54+.46*Math.sin(2*theta+.55));
        xyz[index*3]=r*c*normalizer;
        xyz[index*3+1]=r*s*normalizer;
        xyz[index*3+2]=z;
        energy[index]=ring<=0||r<26 ? 0 : Math.max(0,periodicCubic(columns[ring-1],fraction*dataStride));
        inset[index] = d;
        const x = state.center[0]+r*c;
        const y = state.center[1]-r*s;
        writeRidge(upper,x,y,index,upperFold,upperReflection);
        writeRidge(lower,x,y,index,lowerFold,lowerReflection);
      }
    }
    let at=0;
    for (let i=0;i<ANGULAR;i++) {
      for (let j=0;j<stride-1;j++) {
        const a=i*stride+j, b=a+stride;
        triangles[at++]=a; triangles[at++]=b; triangles[at++]=a+1;
        triangles[at++]=b; triangles[at++]=b+1; triangles[at++]=a+1;
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position',new THREE.BufferAttribute(xyz,3));
    mesh.setAttribute('lightResponse',new THREE.BufferAttribute(energy,1));
    mesh.setAttribute('inset',new THREE.BufferAttribute(inset,1));
    mesh.setAttribute('upperFold',new THREE.BufferAttribute(upperFold,2));
    mesh.setAttribute('lowerFold',new THREE.BufferAttribute(lowerFold,2));
    mesh.setAttribute('upperReflection',new THREE.BufferAttribute(upperReflection,3));
    mesh.setAttribute('lowerReflection',new THREE.BufferAttribute(lowerReflection,3));
    mesh.setIndex(new THREE.BufferAttribute(triangles,1));
    return mesh;
  }

  // Sample the traced silhouette once. A folded volume indicator should not
  // appear to lose capacity when an idle crease rolls across its edge.
  function sampleSilhouette(state) {
    const contour = [];
    for (let i=0; i<ANGULAR; i++) {
      const theta = TAU*i/ANGULAR;
      const radius = 2*periodicCubic(state.radius,i*state.radius.length/ANGULAR)/state.extent;
      const x = radius*Math.cos(theta), y = -radius*Math.sin(theta);
      const weight = (cx,cy,sx,sy) => Math.exp(-.5*(((x-cx)/sx)**2 + ((y-cy)/sy)**2));
      const smooth = t => { t = clamp(t,0,1); return t*t*(3-2*t); };
      const fold = smooth((radius-.17)/.19);
      contour.push({x,y,shear:1-smooth((radius-.70)/.94),
        upper:fold*weight(.11,.43,.27,.16), left:fold*weight(-.43,.12,.18,.24),
        lower:fold*weight(-.12,-.40,.30,.18), right:fold*weight(.46,-.10,.16,.24)});
    }
    return contour;
  }

  function projectContour(contour, shape, bend, slide, xy) {
    for (let i=0; i<contour.length; i++) {
      const p=contour[i];
      xy[2*i]=p.x*shape.x+p.y*shape.z*p.shear+p.upper*slide.x-p.left*bend.y
        -.26*p.lower*bend.z+.97*p.right*bend.w;
      xy[2*i+1]=p.y*shape.y+p.x*shape.w*p.shear+p.upper*bend.x+p.left*slide.y
        -.97*p.lower*bend.z+.24*p.right*bend.w;
    }
  }

  function equivalentDiameter(xy) {
    let area2=0,prev=xy.length-2;
    for(let i=0;i<xy.length;i+=2) {
      area2+=xy[prev]*xy[i+1]-xy[i]*xy[prev+1];
      prev=i;
    }
    return 2*Math.sqrt(Math.abs(area2)/(2*Math.PI));
  }

  function socketAt(xy,angle) {
    const u=((1-angle/TAU)%1+1)%1*ANGULAR;
    const i=Math.floor(u)%ANGULAR, j=(i+1)%ANGULAR, t=u-Math.floor(u);
    const dx=xy[2*j]-xy[2*i],dy=xy[2*j+1]-xy[2*i+1], len=Math.hypot(dx,dy);
    return {x:xy[2*i]+t*dx,y:xy[2*i+1]+t*dy,nx:-dy/len,ny:dx/len};
  }

  function deformContacts(xy,hits,count) {
    for(let i=0;i<xy.length;i+=2) {
      const x=xy[i], y=xy[i+1];
      for(let j=0;j<count;j++) {
        const h=hits[j], dx=(x-h.x)/h.w, dy=(y-h.y)/h.w;
        const force=h.z*Math.exp(-.5*(dx*dx+dy*dy))/Math.hypot(h.x,h.y);
        xy[i]+=h.x*force; xy[i+1]+=h.y*force;
      }
    }
  }

  // Follow the live contour, including the liquid neck, all the way inside.
  // Screen-space control points stay anchored to the four edges at any volume.
  function placeIncoming(b,xy,view,unit,point,shape) {
    const e=b.event, s=socketAt(xy,e.angle), nx=s.nx, ny=-s.ny;
    const inset=e.radius*(.86-1.58*b.uptake);
    const tx=view.x+s.x/unit+nx*inset, ty=view.y-s.y/unit+ny*inset;
    const u=b.flight*(.49+.51*b.flight), v=1-u;
    const p0=v*v*v, p1=3*v*v*u, p2=3*v*u*u, p3=u*u*u;
    let x=p0*e.x+p1*e.cx+p2*(tx+nx*e.lead-ny*e.bend)+p3*tx;
    const y=p0*e.y+p1*e.cy+p2*(ty+ny*e.lead+nx*e.bend)+p3*ty;
    if(e.side==='top') {
      const w=clamp((183-y)/44,0,1);
      const lane=14.5+1.5*Math.sin(Math.PI*b.flight);
      const safe=e.x<view.x ? Math.min(x,lane) : Math.max(x,view.width-lane);
      x+=(safe-x)*w*w*(3-2*w);
    }
    point.set((x-view.x)*unit,(view.y-y)*unit,b.radius*unit,e.softness);
    shape.set(s.nx,s.ny,b.aspect,b.merge);
  }

  function makeRenderer(canvas, preserve=false) {
    const renderer = new THREE.WebGLRenderer({
      canvas, alpha:true, antialias:false, premultipliedAlpha:true,
      preserveDrawingBuffer:preserve, powerPreference:'high-performance',
    });
    renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      throw Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vertex),gl.getShaderInfoLog(fragment)].join('\n'));
    };
    renderer.setClearColor(0,0);
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.NoToneMapping;
    renderer.setPixelRatio(1);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,12);
    camera.position.z = 4;
    const pointParams = Array.from({length:MAX_POINTS},() => new THREE.Vector4());
    const pointShapes = Array.from({length:MAX_POINTS},() => new THREE.Vector4(1,0,1,0));
    const contacts = Array.from({length:MAX_CONTACTS},() => new THREE.Vector4());
    const projected = new Float32Array(ANGULAR*2);
    const strengths = new Float32Array(MAX_POINTS);
    const visibility = new Float32Array(MAX_POINTS);
    const uniforms = {
      points:{value:pointParams}, strengths:{value:strengths}, visibility:{value:visibility}, pointCount:{value:0},
      referenceCount:{value:0},depthField:{value:0},
      pointShapes:{value:pointShapes},contacts:{value:contacts},contactCount:{value:0},sourceUnit:{value:1},
      showFilm:{value:true},showPoints:{value:true},
      tint:{value:new THREE.Vector3(1,.79,.57)},customColor:{value:false},
      balanceMagenta:{value:false},airflow:{value:0},
      optical:{value:true},backing:{value:0},backingColor:{value:new THREE.Vector3()},
      exposure:{value:1},
      breathShape:{value:new THREE.Vector4(1,1,0,0)},breathing:{value:1},
      foldBend:{value:new THREE.Vector4()},foldSlide:{value:new THREE.Vector2()},
    };
    const material = new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader,
      depthWrite:false, depthTest:false, side:THREE.DoubleSide,
      transparent:false, blending:THREE.NoBlending, toneMapped:false,
    });
    let mesh, active, contour, hasFullField;
    function draw(stateId, options={}) {
      const key = stateId;
      const state = states[key];
      const view = options.viewport, fullField=!!view;
      if (!state) throw Error('缺少 '+stateId+' 状态');
      if (renderer.getContext().isContextLost()) throw Error('GPU 上下文已断开');
      if (key !== active || fullField !== hasFullField) {
        if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
        mesh = new THREE.Mesh(createFilm(state,fullField),material);
        hasFullField=fullField;
        contour = undefined;
        mesh.frustumCulled=false;
        scene.add(mesh);
        uniforms.pointCount.value=state.points.length;
        active=key;
      }
      const frame = AirflowLoop.sample(options.time ?? 0);
      const n = 2/state.extent;
      const airflow = options.airflow ?? 0;
      const filled = options.filled ?? 0;
      uniforms.airflow.value = airflow;
      uniforms.balanceMagenta.value = options.finish === 'balance-magenta';
      if (options.localDeformation) {
        const fold = AirflowLoop.deform(frame.phase);
        uniforms.breathShape.value.set(.95+.042*frame.breath,.939+.046*frame.breath,frame.shearX,frame.shearY);
        uniforms.foldBend.value.set(fold.upper,fold.left,fold.lower,fold.right);
        uniforms.foldSlide.value.set(fold.upperSlide,fold.leftSlide);
      } else {
        uniforms.breathShape.value.set(frame.scaleX,frame.scaleY,frame.shearX,frame.shearY);
        uniforms.foldBend.value.set(0,0,0,0);
        uniforms.foldSlide.value.set(0,0);
      }
      uniforms.breathing.value=.98+.045*frame.breath;
      const inflow=options.inflow;
      const bubbles=inflow?.bubbles ?? [];
      let contactCount=0;
      camera.zoom=options.zoom || 1;
      if (options.diameterFraction>0) {
        contour ??= sampleSilhouette(state);
        projectContour(contour,uniforms.breathShape.value,uniforms.foldBend.value,
          uniforms.foldSlide.value,projected);
        camera.zoom=2*options.diameterFraction/equivalentDiameter(projected);
        if (bubbles.length && view) {
          const unit=2/(view.width*camera.zoom);
          for (const b of bubbles) {
            if (Math.abs(b.lift)<.005 || contactCount===MAX_CONTACTS) continue;
            const s=socketAt(projected,b.event.angle);
            contacts[contactCount++].set(s.x,s.y,b.lift*unit,b.spread*unit);
          }
          if (contactCount) {
            deformContacts(projected,contacts,contactCount);
            camera.zoom=2*options.diameterFraction/equivalentDiameter(projected);
          }
        }
      }
      uniforms.contactCount.value=contactCount;
      uniforms.sourceUnit.value=n;
      const ambient=inflow?.ambient ?? 1;
      const depthField=inflow?.depthField ?? 0;
      uniforms.depthField.value=depthField;
      let visiblePoints=0, depthCues=0, count=0;
      if (ambient>.001 || depthField>.001) state.points.forEach(([x,y,r,softness,peak],i) => {
        const ref=depthReferences[i];
        if (ambient<=.001 && !ref) return;
        const p=AirflowLoop.pointAt(i,frame);
        const nx=(x-state.center[0])*n;
        const ny=(state.center[1]-y)*n;
        let travel = p.travel - .035*airflow;
        let growth = p.growth;
        let alpha=p.alpha*ambient;
        if (ref && depthField>0) {
          travel+=depthField*(ref.orbit+.025*(p.travel-1.)-travel);
          growth+=depthField*(ref.size+.05*frame.breath-growth);
          alpha+=depthField*ref.opacity*(.89+.11*p.alpha);
          if (depthField*ref.opacity>.05) depthCues++;
        }
        growth*=1.+.17*filled;
        const point=pointParams[count];
        point.set(nx*travel-ny*p.tangent,ny*travel+nx*p.tangent,r*n*growth,softness);
        if (ref?.keepAboveStatus && view?.depthBottom && depthField>0) {
          const unit=2/(view.width*camera.zoom);
          const lowest=(view.y-view.depthBottom)*unit;
          const blurredRadius=point.z*(1.+1.1*softness);
          point.y+=depthField*Math.max(0,lowest-(point.y-blurredRadius));
        }
        pointShapes[count].set(1,0,1,0);
        strengths[count]=peak;
        visibility[count]=alpha;
        if(visibility[count]>.05) visiblePoints++;
        count++;
      });
      uniforms.referenceCount.value=count;
      if (view) {
        const unit=2/(view.width*camera.zoom);
        for (const b of bubbles) {
          if(b.alpha<.001 || count>=MAX_POINTS) continue;
          placeIncoming(b,projected,view,unit,pointParams[count],pointShapes[count]);
          visibility[count]=b.alpha;
          strengths[count]=b.event.peak;
          if (b.alpha>.05) visiblePoints++;
          count++;
        }
      }
      uniforms.pointCount.value=count;
      uniforms.showFilm.value=options.layer !== 'points';
      uniforms.showPoints.value=options.layer !== 'film';
      if (options.tint) {
        const v = Number.parseInt(options.tint.slice(1),16);
        uniforms.tint.value.set((v>>>16)/255,((v>>>8)&255)/255,(v&255)/255);
      }
      uniforms.customColor.value=!!options.tint;
      uniforms.optical.value=options.material !== 'legacy';
      uniforms.exposure.value=options.exposure ?? 1;
      uniforms.backing.value=options.backdrop === 'grid' ? 2 : options.backdrop ? 1 : 0;
      const hex = options.backdrop === 'grid' ? 'd5d7d9' : options.backdrop?.slice(1);
      const back = hex ? Number.parseInt(hex,16) : 0;
      uniforms.backingColor.value.set((back>>>16)/255,((back>>>8)&255)/255,(back&255)/255);
      const aspect=view ? view.height/view.width : 1;
      camera.top=aspect; camera.bottom=-aspect;
      camera.position.x=view ? (1-2*view.x/view.width)/camera.zoom : options.center?.[0] || 0;
      camera.position.y=view ? (2*view.y-view.height)/(view.width*camera.zoom) : options.center?.[1] || 0;
      camera.updateProjectionMatrix();
      const width=options.size || 1024, height=Math.round(width*aspect);
      if (canvas.width!==width || canvas.height!==height) renderer.setSize(width,height,false);
      renderer.render(scene,camera);
      return { size:[canvas.width,canvas.height],
        vertices:mesh.geometry.attributes.position.count, points:count, visiblePoints, contactCount, depthCues,
        draws:renderer.info.render.calls, textures:renderer.info.memory.textures };
    }
    return { draw, renderer };
  }
  window.ThreeGold = { makeRenderer, defaultColor:DEFAULT_COLOR, states:Object.keys(states) };
})();
