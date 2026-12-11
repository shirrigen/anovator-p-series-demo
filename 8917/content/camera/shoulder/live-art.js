/* Rendering layers from shoulder-ar-live-20261209. Events and results belong to shoulder.js. */
(() => {
const byId=id=>document.getElementById(id), clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi)), wrap=Math.PI*2;
const screen=document.querySelector('main'), rail=[...document.querySelectorAll('[data-shoulder]')];
const ctx=byId('view').getContext('2d'),guideCtx=byId('guide-canvas').getContext('2d');
const ui={'room-feed':byId('room-feed'),'motion-guide':byId('motion-guide'),'guide-caption':byId('guide-caption')};
const sceneReading = new URLSearchParams(location.search).get('results') === 'scene';
const stationaryEntry = sceneReading && new URLSearchParams(location.search).has('handoff');
const angleLabel = byId('angle');
if (sceneReading) {
  byId('view').after(angleLabel);
  angleLabel.className = 'side-reading';
  angleLabel.hidden = true;
  byId('reading-label').hidden = true;
}
const state={move:'side',t:0};
const images = {};
const guideFrameCount = 25;
const guideFrameId = (move, frame) => move + "-" + String(frame).padStart(2, "0");
const shots = {
  ready: { image: "side", crop: [306, 98, 218, 626], origin: [411, 716], scale: .395, joints: [[468, 238], [480, 349], [488, 442]] },
  side: { image: "side", crop: [908, 91, 397, 633], origin: [1007, 716], scale: .395, joints: [[1073, 230], [1163, 231], [1256, 225]] },
  high: { image: "side", crop: [1664, 0, 215, 724], origin: [1758, 716], scale: .395, joints: [[1805, 231], [1828, 135], [1835, 47]] },
  forward: { image: "front", crop: [615, 126, 315, 895], origin: [772, 1016], scale: .281, joints: [[823, 324], [833, 337], [849, 337]] }
};

function loadImage(name, source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => { images[name] = image; resolve(image); };
    image.onerror = () => reject(new Error("Missing image: " + source));
    image.src = "assets/" + source;
  });
}

function stroke(points, color, width = 1, dash = []) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function disc(x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, wrap);
  ctx.fillStyle = fill;
  ctx.fill();
}

function oval(x, y, rx, ry, a, b, color, width) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, a, b);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function marker(x, y, color, radius = 4) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, wrap);
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = color;
  ctx.stroke();
  disc(x, y, 1.7, color);
}

function ground(sample) {
  const color = sample.aligned ? "rgba(110,226,183," : "rgba(137,191,250,";
  const opacity = sample.aligned ? .73 : .50 + Math.sin(state.t * 3) * .07;
  ctx.fillStyle = color + ".07)";
  ctx.beginPath();
  ctx.ellipse(160, 302, 63, 11, 0, 0, wrap);
  ctx.fill();
  oval(160, 302, 68, 14, 0, wrap, "rgba(135,181,227,.26)", .75);
  oval(160, 302, 61, 11, .10, Math.PI - .12, color + opacity + ")", 1.6);
  oval(160, 302, 61, 11, Math.PI + .15, wrap - .12, color + ".44)", 1.15);
  stroke([[160, 290], [160, 297]], color + ".38)", .8);
  if (!sample.aligned) {
    const x = 118 + state.t * 31;
    stroke([[x - 22, 310], [x - 9, 305], [x - 19, 300]], "rgba(153,219,255,.56)", 1.5);
    stroke([[x - 12, 311], [x + 4, 305], [x - 7, 300]], "rgba(182,237,255,.88)", 1.6);
  }
}

function person(sample) {
  const shot = shots[sample.photo];
  const x = 160 + sample.position;
  const feet = 304;
  const dir = sample.side === "Left" ? -1 : 1;
  const [sx, sy, w, h] = shot.crop;
  const [ox, oy] = shot.origin;
  const k = shot.scale;
  ctx.save();
  ctx.translate(x, feet);
  ctx.scale(dir, 1);
  if (sample.recovering) ctx.globalAlpha = .57;
  ctx.drawImage(images[shot.image], sx, sy, w, h, (sx - ox) * k, (sy - oy) * k, w * k, h * k);
  ctx.restore();
  return shot.joints.map(([px, py]) => [x + dir * (px - ox) * k, feet + (py - oy) * k]);
}

function arcPoints(x, y, sign, rx, ry, extent, steps = 42) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const theta = extent * i / steps;
    return [x + sign * Math.sin(theta) * rx, y + Math.cos(theta) * ry];
  });
}

function pointOnArc(x, y, sign, rx, ry, theta) {
  return [x + sign * Math.sin(theta) * rx, y + Math.cos(theta) * ry];
}

function tipArrow(p, q, color) {
  const angle = Math.atan2(p[1] - q[1], p[0] - q[0]);
  const size = 7;
  const a = [p[0] - size * Math.cos(angle - .48), p[1] - size * Math.sin(angle - .48)];
  const b = [p[0] - size * Math.cos(angle + .48), p[1] - size * Math.sin(angle + .48)];
  stroke([a, p, b], color, 1.2);
}

// Only the length of the trace changes with the measured angle.
function measuredArc(sample, sx, sy, dir, rx, ry) {
  const theta = sample.angle * Math.PI / 180;
  const travel = arcPoints(sx, sy, dir, rx, ry, theta);
  const color = sample.recovering ? '#edc18a' : sample.finished ? '#96e3b6' : '#a5eefa';
  const ink = ctx.createLinearGradient(sx, sy + ry, sx, sy - ry);
  ink.addColorStop(0, 'rgba(140,207,224,.38)');
  ink.addColorStop(1, color);
  stroke(travel, ink, 2.1);
}

function sideGuide(sample, joint, time) {
  const [sx, sy] = joint;
  const dir = sample.side === "Left" ? -1 : 1;
  const radius = 94;
  const tint = sample.finished ? "#8be0b0" : "#a5eefa";
  const path = arcPoints(sx, sy, dir, radius, radius, Math.PI);
  stroke(path, "rgba(177,205,231,.46)", .9, [3, 5]);
  const fill = arcPoints(sx, sy, dir, radius - 7, radius - 7, Math.PI);
  if (!sample.recovering) {
    ctx.beginPath();
    for (const [i, xy] of [...path, ...fill.reverse()].entries()) {
      if (i === 0) ctx.moveTo(...xy); else ctx.lineTo(...xy);
    }
    ctx.closePath();
    const pane = ctx.createLinearGradient(sx, sy - radius, sx, sy + radius);
    pane.addColorStop(0, "rgba(110,194,232,.15)");
    pane.addColorStop(1, "rgba(108,123,209,.03)");
    ctx.fillStyle = pane;
    ctx.fill();
    if (!sample.hasReading) {
      const extent = sample.angle ? sample.angle * Math.PI / 180 : (.12 + (time % 2050) / 2050 * .89) * Math.PI;
      const travel = arcPoints(sx, sy, dir, radius, radius, extent, 44);
      const glow = ctx.createLinearGradient(sx, sy + radius, sx, sy - radius);
      glow.addColorStop(0, "rgba(117,128,207,.09)");
      glow.addColorStop(.54, "rgba(144,198,240,.55)");
      glow.addColorStop(1, tint);
      stroke(travel, glow, 2.15);
      const point = travel.at(-1);
      if (!sample.angle) tipArrow(point, travel.at(-3), tint);
      else disc(point[0], point[1], 2.15, tint);
    }
  }
  for (const [theta, label] of [[0, "0°"], [Math.PI / 2, "90°"], [Math.PI, "180°"]]) {
    const pin = pointOnArc(sx, sy, dir, radius, radius, theta);
    const tick = pointOnArc(sx, sy, dir, radius + 5, radius + 5, theta);
    stroke([pin, tick], "rgba(210,229,242,.65)", .8);
    if (sample.hasReading) continue;
    ctx.fillStyle = "#dde5f0";
    ctx.font = "9px MiSans";
    ctx.textAlign = dir < 0 ? "right" : "left";
    ctx.fillText(label, tick[0] + dir * 4, tick[1] + 3);
  }
  if (sample.hasReading) measuredArc(sample, sx, sy, dir, radius, radius);
}

function forwardGuide(sample, joint) {
  const [sx, sy] = joint;
  const dir = sample.side === "Left" ? -1 : 1;
  if (sceneReading) {
    const rx = 24, ry = 81;
    stroke(arcPoints(sx, sy, dir, rx, ry, Math.PI), 'rgba(157,225,247,.52)', 1, [3, 5]);
    if (sample.hasReading) measuredArc(sample, sx, sy, dir, rx, ry);
    return;
  }
  const key = [sx + 8 * dir, sy + 2];
  const top = [sx + 2 * dir, sy - 85];
  ctx.beginPath();
  ctx.moveTo(sx, sy + 74);
  ctx.quadraticCurveTo(key[0], sy + 25, key[0], key[1]);
  ctx.quadraticCurveTo(key[0], sy - 35, top[0], top[1]);
  ctx.strokeStyle = "rgba(157,225,247,.52)";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!sample.recovering) {
    oval(key[0], key[1], 13, 6, 0, wrap, "rgba(154,230,249,.44)", .9);
    oval(key[0], key[1], 19, 9, -.14, Math.PI - .14, "rgba(142,190,239,.23)", .8);
  }

}

function draw(sample, clock) {
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 320, 322);
  ground(sample);
  const points = person(sample);
  if (sceneReading) angleLabel.hidden = !sample.hasReading;
  if (sample.roomOpacity > 0) return;
  const activePoints = sample.hasSide || sample.angle > 0;
  if (!activePoints) return;
  if (state.move === "forward") forwardGuide(sample, points[0]);
  else sideGuide(sample, points[0], clock);
  if (sceneReading) return;
  if (!sample.recovering) {
    const tint = sample.finished ? "#92e3b0" : "#b2eff9";
    stroke(points, "rgba(13,36,49,.9)", 3.1);
    stroke(points, tint, 1.25);
    marker(...points[0], tint, 5.5);
    marker(...points[1], tint, 3);
    marker(...points[2], tint, 4.4);
  } else {
    marker(...points[0], "rgba(248,213,162,.75)", 5);
  }
}

function drawMotionGuide(sample, clock) {
  const visible = sceneReading || sample.roomOpacity === 0;
  ui["motion-guide"].hidden = !visible;
  screen.dataset.guide = String(visible);
  if (!visible) return;

  const cycle = clock % 3800;
  const rise = (cycle - 360) / 1370;
  const returnToStart = (3620 - cycle) / 1370;
  let pose = clamp(Math.min(rise, returnToStart), 0, 1);

  if (sample.recovering) pose = sample.angle / 180;
  if (sample.finished) pose = 1;
  const frame = Math.round(pose * (guideFrameCount - 1));
  const id = guideFrameId(state.move, frame);
  const { width, height } = guideCtx.canvas;
  guideCtx.clearRect(0, 0, width, height);
  guideCtx.save();
  if (sample.side === "Right") {
    guideCtx.translate(width, 0);
    guideCtx.scale(-1, 1);
  }
  guideCtx.drawImage(images[id], 0, 0, width, height);
  guideCtx.restore();
  ui["guide-caption"].textContent = state.move === "side" ? "Front-view guide" : "Side-view guide";
  ui["motion-guide"].dataset.frame = id;
}

function paintThumbs() {
  for (const button of rail) {
    const thumb = button.querySelector("canvas").getContext("2d");
    const right = button.dataset.shoulder === "Right";
    thumb.drawImage(images.side, right ? 432 : 318, 209, 73, 71, 0, 0, 124, 120);
    const fade = thumb.createLinearGradient(10, 4, 124, 115);
    fade.addColorStop(.16, "#11151c00");
    fade.addColorStop(1, "#11151cbb");
    thumb.fillStyle = fade;
    thumb.fillRect(0, 0, 124, 120);
  }
}

let data=null, ready=false, active=true, lastTime=null, raf=0, cutout=0, entry=0,clock=0;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function render(time,still=false){
  raf=0;
  if(!ready || (!active && !still) || !data || data.phase==='results' || document.hidden){lastTime=null;return}
  const dt=lastTime===null?0:Math.min(time-lastTime,90);
  lastTime=time;
  clock+=dt;
  if(data.phase==='position'){
    entry=Math.min(1,entry+dt/900);
  } else {
    entry=1;
    cutout=Math.min(1,cutout+(reduced.matches?1:dt/920));
  }
  const ease=n=>n*n*(3-2*n);
  const roomOpacity=1-(.26*ease(Math.min(cutout/.174,1))+.74*ease(cutout));
  const angle=data.angle??0;
  const photo=angle>=135?'high':angle>=60?state.move:'ready';
  const sample={aligned:entry>=1,position:stationaryEntry?0:-34*(1-ease(entry)),roomOpacity,photo,
    recovering:data.phase==='paused'||data.phase==='unclear',finished:data.phase==='saved',
    hasReading:sceneReading && !!data.side && Number.isFinite(data.angle) &&
      ['tracking','paused','saved'].includes(data.phase),
    hasSide:!!data.side,side:data.side==='right'?'Right':'Left',angle};
  state.t=clock/1000;
  ui['room-feed'].style.opacity=String(roomOpacity<=.0001?0:roomOpacity);
  draw(sample,reduced.matches?1100:clock);
  drawMotionGuide(sample,reduced.matches?1250:clock);
  if(active && !still)raf=requestAnimationFrame(render);
}
function wake(){if(!raf && active && ready)raf=requestAnimationFrame(render)}
function pause(){cancelAnimationFrame(raf);raf=0;lastTime=null}
window.shoulderArt={
  update(next){
    if(next.phase==='position' && data?.phase!=='position'){entry=0;cutout=0}
    data=next;state.move=next.direction==='Forward'?'forward':'side';wake();
  },
  active(value){active=value;if(value)wake();else pause()},
  snapshot(){pause();render(performance.now(),true);}
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else wake()});
Promise.all([ui['room-feed'].querySelector('img').decode(),loadImage('side','zero-side-poses.png'),
  loadImage('front','zero-forward-reference.png'),...['side','forward'].flatMap(m=>Array.from({length:25},(_,n)=>{
    const id=guideFrameId(m,n);return loadImage(id,'guide-frames/'+id+'.png');
  }))]).then(()=>{paintThumbs();ready=true;screen.dataset.art='ready';if(active)wake();else window.shoulderArt.snapshot()})
  .catch(error=>{byId('cue').textContent='Shoulder demonstration could not load.';console.error(error)});
})();
