import { instrument } from './breath.mjs?v=8d139d0d288d';

// Keep the complete soft silhouette just above the status line at y=519.
export const field = Object.freeze({width:360, height:640, x:180, y:325, depthBottom:512});
export const tailDuration = 2.2;
const packetMl = 172;
const spacingSeconds = .235;
const clamp = n => Math.max(0, Math.min(1,n));
const smooth = (lo,hi,n) => { const t=clamp((n-lo)/(hi-lo)); return t*t*(3-2*t); };

function variation(i, channel) {
  let n = Math.imul(i+11,0x9e3779b1) ^ Math.imul(channel+3,0x85ebca6b);
  n = Math.imul(n ^ n>>>16,0x21f0aaad);
  n = Math.imul(n ^ n>>>15,0x735a2d97);
  return ((n ^ n>>>15)>>>0)/4294967296;
}

const sides = [['right','left','top','bottom'],['left','bottom','right','top'],
  ['bottom','right','top','left'],['top','left','bottom','right']];

function makePacket(index, start, startMl, flow) {
  const v = channel => variation(index,channel);
  const side = sides[Math.floor(index/4)%sides.length][index%4];
  const depth = v(0);
  const radius = 4.1+6.9*depth**1.3;
  const border = 13 + 17*v(1);
  const vertical = side === 'top' || side === 'bottom';
  let x,y,cx,cy;
  if (vertical) {
    // The routes along the top and bottom shoulder past the instructions
    // and status before turning in. No opaque mask is needed around the text.
    const fromLeft = v(2)<.5;
    x = fromLeft ? border+11 : field.width-border-11;
    y = side==='top' ? 33+27*v(3) : 577+28*v(3);
    cx = fromLeft ? 13+13*v(4) : 334+12*v(4);
    cy = side==='top' ? 166+15*v(5) : 480-18*v(5);
  } else {
    x = side==='left' ? border : field.width-border;
    y = index===0 ? 288 : 170+307*v(2);
    const shoulder=y<field.y ? 188+34*v(3) : 432+38*v(3);
    y+=(shoulder-y)*smooth(4300,8500,startMl);
    cx = x+(side==='left' ? 1 : -1)*(24+31*v(3));
    cy = y+(v(4)-.5)*67;
  }
  const angle = Math.atan2(field.y-y,x-field.x)+(v(6)-.5)*.58;
  const drive = flow/(flow+600);
  const flight = index===0 ? .72 : .83+.44*(1-drive)+.18*v(7)+(vertical?.09:0);
  return {index, side, x,y,cx,cy,angle, radius, flight, start,startMl,
    bend:(v(8)-.5)*43, lead:19+18*v(9),
    softness:.035+.17*(1-depth)**2, peak:.65+.34*depth,
    uptake:.20+.075*depth, share:.27+.085*depth};
}

// Emission frequency is Q / (packetMl + Q * spacingSeconds). It grows
// continuously with flow, leaves space between silhouettes at peak flow,
// and stops wherever the input trace is flat. Precompute once per sample.
export function buildInflow(sampleAt, endTime) {
  const events=[];
  const limit = Math.min(instrument.maxMl,sampleAt(endTime).volume);
  let previous=sampleAt(0), passages=0, next=4/packetMl;
  const steps=Math.ceil(endTime*75);
  for(let step=1; step<=steps && previous.volume<limit; step++) {
    const s=sampleAt(endTime*step/steps);
    const volume=Math.min(s.volume,limit)-previous.volume;
    const meanFlow=(s.volume-previous.volume)/(s.t-previous.t);
    const increment=volume/(packetMl+spacingSeconds*meanFlow);
    if (increment>0 && passages+increment>=next) {
      const crossing=(next-passages)*(packetMl+spacingSeconds*meanFlow)/meanFlow;
      const start=previous.t+crossing, birth=sampleAt(start);
      events.push(makePacket(events.length,start,birth.volume,birth.flow));
      next=events.length+.30*(variation(events.length,10)-.5);
    }
    passages+=increment;
    previous=s;
  }
  events.forEach((event,i)=>{event.endMl=events[i+1]?.startMl ?? limit;});

  function frame(elapsed, volume, tail=0) {
    const bubbles=[];
    let inTransit=0;
    for (const e of events) {
      if (e.start>elapsed) break; // The tail finishes existing flights only.
      const age=elapsed+tail-e.start, fromTouch=age-e.flight;
      if (fromTouch>.65) continue;
      const uptake=smooth(0,e.uptake,fromTouch);
      const parcel=Math.max(0,Math.min(volume,e.endMl)-e.startMl);
      inTransit+=parcel*e.share*(1-uptake);
      const flight=clamp(age/e.flight);
      const nearing=smooth(.66,1,flight);
      const pull=smooth(-.16,.09,fromTouch)*(1-smooth(.10,.36,fromTouch));
      const recovery=smooth(.16,.34,fromTouch)*(1-smooth(.34,.63,fromTouch));
      bubbles.push({event:e, flight, uptake, merge:nearing*(1-uptake),
        alpha:smooth(0,.145,age)*(1-smooth(.51,1,uptake)),
        radius:e.radius*(.58+.42*smooth(0,.26,age))*(1-.82*uptake),
        aspect:1+.25*nearing*(1-uptake)-.22*smooth(.18,.80,uptake),
        lift:e.radius*(.64*pull-.17*recovery),
        spread:e.radius*(1.75+1.15*smooth(0,.42,fromTouch))+4});
    }
    const depthField=smooth(0,.75,elapsed+tail);
    return {bubbles, visualMl:Math.max(0,Math.min(volume,instrument.maxMl)-inTransit),
      ambient:1-depthField, depthField};
  }
  return {frame};
}
