// E02's silver ridge is carried by oxygen packets; each received beat slips the front grains.
// A completed packet's displacement is retained, so a long reading never rewinds the material.
const sampleSpacing=1060;
const clamp=value=>Math.max(0,Math.min(1,value));
const smooth=t=>t*t*(3-2*t);
const carry=t=>t-Math.sin(2*Math.PI*t)/(2*Math.PI);
let materialSource;

async function loadSource(){
  if(!materialSource)materialSource=Promise.all([
    import('/anovator-p-series-demo/8917/device/oxygen/artwork.js'),import('/anovator-p-series-demo/8917/device/oxygen/material.js'),import('/anovator-p-series-demo/8917/stage/three/three.module.js')
  ]).then(async([,,three])=>{
    const art=window.ANOVATOR_OXYGEN_ART, api=window.ANOVATOR_OXYGEN_MATERIAL;
    return {api,three,surface:new api.SandSurface(art.opticalProfile,await api.loadSandPlate(art.plate))};
  }).catch(err=>{materialSource=null;throw err;});
  return materialSource;
}

function transport(duration,distance,envelope){
  let settled=0;
  const arrivals=[];
  return {
    add(at){arrivals.push(at);},
    at(time){
      while(arrivals.length && time-arrivals[0]>=duration){arrivals.shift();settled+=distance;}
      let partial=settled;
      for(const at of arrivals)partial+=distance*envelope(clamp((time-at)/duration));
      return partial;
    }
  };
}

export function createSand(canvas){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const stream=transport(2*sampleSpacing,64,carry), beats=transport(560,3.4,smooth);
  let lastSample=null,lastBeat=null,firstSample=null,count=0,seal=null,signal=true;
  let node=canvas,painter=null,source=null,closed=false,lastPaint=-Infinity,priorFrame='';
  function replaceCanvas(){
    const fresh=canvas.cloneNode(false);
    node.removeEventListener('webglcontextlost',lost);
    node.replaceWith(fresh);node=fresh;
  }
  function initialise(useGpu){
    if(closed)return;
    if(useGpu){
      try{painter=source.api.buildThreeGrain(node,source.three,source.surface);}
      catch{replaceCanvas();}
    }
    if(!painter)painter=source.api.buildFallbackGrain(node,source.surface);
    painter.resize(Math.round(360*Math.min(1.5,devicePixelRatio)));
    node.dataset.renderer=painter.kind;
    if(painter.kind==='webgl2')node.addEventListener('webglcontextlost',lost,{once:true});
    priorFrame='';lastPaint=-Infinity;
  }
  function lost(e){
    e.preventDefault();if(closed)return;
    replaceCanvas();
    painter?.dispose?.();painter=null;initialise(false);
  }
  loadSource().then(data=>{if(!closed){source=data;initialise(true);}})
    .catch(()=>{if(!closed)node.dataset.renderer='unavailable';});
  return {
    sample(at){if(firstSample===null)firstSample=at;lastSample=at;count++;stream.add(at);},
    beat(at){lastBeat=at;if(firstSample!==null)beats.add(at);},
    contact(value){signal=value;},
    finish(at){seal=at;},
    draw(at){
      if(!painter || closed || at-lastPaint<1000/30)return;
      const reduce=reduced.matches, age=firstSample===null?0:Math.max(0,at-firstSample);
      const birth=firstSample===null?0:reduce?1:smooth(clamp(age/1450));
      const capture=reduce?0:(.81+.19*Math.min(1,count/6))*smooth(clamp(birth*6));
      const settle=seal===null?0:smooth(clamp((at-seal)/1100));
      const frame={
        birth, capture, gain:(signal?1:.72)*(1-.19*settle),oxygenCohesion:Math.min(1,count/6),
        oxygenAge:lastSample===null?1.2:Math.min(1.2,(at-lastSample)/1000),
        pulseAge:lastBeat===null?1.2:Math.min(1.2,(at-lastBeat)/1000),
        current:reduce?0:stream.at(at),accent:reduce?0:beats.at(at)
      };
      const key=[frame.birth,frame.capture,frame.gain,frame.current,frame.accent].map(n=>n.toFixed(3)).join('/');
      lastPaint=at;if(key===priorFrame)return;
      priorFrame=key;painter.draw(frame);
      node.dataset.current=frame.current.toFixed(3);node.dataset.accent=frame.accent.toFixed(3);
    },
    destroy(){closed=true;node.removeEventListener('webglcontextlost',lost);painter?.dispose?.();painter=null;}
  };
}
