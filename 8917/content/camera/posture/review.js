"use strict";

// Ground contact measured in each cutout's design coordinates.
const directions = [
  { label: "Front", asset: "front", box: [65.856, 193.092, 228.547, 342.820], sole: [180.46, 531.00] },
  { label: "Left",  asset: "left",  box: [69.600, 192.250, 234.680, 352.020], sole: [176.63, 530.75] },
  { label: "Back",  asset: "back",  box: [65.050, 192.420, 229.920, 344.880], sole: [178.55, 531.01] },
  { label: "Right", asset: "right", box: [64.832, 194.288, 233.528, 350.292], sole: [188.67, 530.90] },
].map((direction) => {
  const photo = new Image();
  photo.src = "assets/" + direction.asset + ".png";
  return { ...direction, photo };
});

const get = (id) => document.getElementById(id);
const room = get("room");
const canvas = get("stage");
const screen = canvas.parentElement;
const footer = get("capture-strip");
const instruction = get("instruction");
const detail = get("detail");
const status = get("status");
const timeline = get("timeline");
const clock = get("clock");
const playButton = get("play");
const preferences = window.matchMedia("(prefers-reduced-motion: reduce)");
const query = new URLSearchParams(window.location.search);
const confirmationStyle = query.get("confirmation");
const innerWaveOnly = confirmationStyle === "inner-wave";
const wavePreview = innerWaveOnly || confirmationStyle === "lift";
const compareGuides = query.get("guide") === "compare";
const embeddedGuide = query.get("embed");
const requestedView = query.get("retake");
const singleDirection = requestedView === "side" ? 1 : requestedView === "front" ? 0 : null;
const guidePanel = embeddedGuide === "arc" || embeddedGuide === "pointer";
const guideOptions = get("guide-options");
const guideButtons = [...guideOptions.querySelectorAll("button")];
let guideStyle = guidePanel ? embeddedGuide : "arc";
if (guidePanel) {
  document.documentElement.classList.add("guide-panel");
  get("home").disabled = true;
  get("end").disabled = true;
}
if (innerWaveOnly) document.title += " · 内环人浪";
if (compareGuides) {
  document.title += " · 指引对照";
  guideOptions.hidden = false;
}
const positionButtons = [...get("positions").querySelectorAll("button")];
const viewButtons = [...get("views").querySelectorAll("button")];
const width = 360;
const height = 640;
const ground = 539;
const scale = 64;
const focal = 6.4;
const pitch = .36;
const standZone = .76;
const recognitionDelay = .18;
const fullWaveDuration = 1.24;
const waveDuration = innerWaveOnly ? .89 : fullWaveDuration;
const recognitionDuration = wavePreview ? waveDuration : .58;
const responseEnd = recognitionDuration + (wavePreview ? .025 : .11);
const floorCenter = { x: 0, depth: 0 };
const presets = {
  empty: null,
  left: { x: -1.87, depth: .14 },
  right: { x: 1.84, depth: -.12 },
  near: { x: .27, depth: -1.18 },
  far: { x: .31, depth: 1.96 },
};
const density = Math.min(window.devicePixelRatio || 1, 2);
const ringCanvas = document.createElement("canvas");
for (const target of [canvas, ringCanvas]) {
  target.width = Math.round(width * density);
  target.height = Math.round(height * density);
}
const surface = canvas.getContext("2d");
const ink = ringCanvas.getContext("2d");
const clamp = (value) => Math.max(0, Math.min(1, value));
const mix = (start, end, fraction) => start + (end - start) * fraction;
const ease = (value) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

const receipts = directions.map(({ label, asset, photo }) => {
  const tile = document.createElement("div");
  tile.className = "capture-view";
  const outline = new Image();
  outline.className = "outline";
  outline.src = "assets/" + asset + "-icon.svg";
  outline.alt = "";
  const thumbnail = photo.cloneNode();
  thumbnail.className = "thumbnail";
  thumbnail.alt = "";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = label;
  const check = document.createElement("span");
  check.className = "check";
  check.setAttribute("aria-hidden", "true");
  tile.append(outline, thumbnail, name, check);
  footer.append(tile);
  return tile;
});

const state = {
  mode: "positioning",
  index: 0,
  time: 0,
  turn: 0,
  ambient: 0,
  recognition: 0,
  recognitionAt: null,
  feedbackProgress: 0,
  feedbackHeights: [],
  markerSeconds: 0,
  steady: 0,
  position: compareGuides ? presets.left : null,
  preset: compareGuides ? "left" : "empty",
  walk: null,
  playing: false,
  runAll: true,
  saved: directions.map(() => false),
};

let request = 0;
let lastTick = 0;
const turnPromptDuration = 2.904;
const turnPoseDissolve = .16;
const turnLength = turnPromptDuration + turnPoseDissolve;
const floorRing = createFloorRing(render, wavePreview);

function viewAt(context, ringHeight, y) {
  return {
    ctx: context,
    scale,
    project(x, depth, z = ringHeight) {
      const localHeight = z - ringHeight;
      const perspective = focal / (focal + depth * Math.cos(pitch) - localHeight * Math.sin(pitch));
      return [width / 2 + x * scale * perspective,
        y - scale * perspective * (depth * Math.sin(pitch) + localHeight * Math.cos(pitch)),
        perspective];
    },
  };
}

const floorView = viewAt(surface, .019, ground);
const markerFootprint = floorRing.markerFootprint(floorView);

function floorDepthAt(y) {
  const screenDepth = ground - y;
  return focal * screenDepth / (scale * focal * Math.sin(pitch) - screenDepth * Math.cos(pitch));
}

function clear(context) {
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);
}

// Scan timings and arc geometry measured from the original four Figma capture flows.
// Each row stores seconds, center-line height, far-arc height and near-arc height.
const scanStages = [
  [0.3, 476, 10.02, 13.98],
  [0.466, 447, 9.19, 12.81],
  [0.832, 383, 8.35, 11.65],
  [1.16, 326, 6.68, 9.32],
  [1.333, 296, 7.1, 9.9],
  [1.482, 270, 7.85, 10.95],
  [1.753, 223, 5.59, 7.81],
  [1.907, 202, 4.38, 6.12],
];

// The front and side contours have different center lines and projected diameters.
const scanOutlines = {
  Front: [[180.6, 82.2], [180.55, 81.1], [179.7, 118.6], [179.9, 102.4], [179.9, 106.8], [180, 109], [180, 69], [180, 52]],
  Left: [[190.8, 46.6], [189, 47.4], [182.8, 69.6], [179.15, 51.9], [179.4, 68.6], [186, 72], [186, 70], [186, 54]],
  Back: [[178.7, 84.4], [179.15, 79.7], [179.55, 119.1], [179.8, 102], [179.8, 106.4], [180, 109], [180, 69], [180, 52]],
  Right: [[173.65, 46.5], [175.9, 47.2], [182.25, 67.1], [185.7, 49], [184.55, 67.5], [178, 70], [178, 68], [178, 54]],
};

const scanDuration = scanStages.at(-1)[0];
const scanRingGatherStart = .46;
const scanRingGatherEnd = 1.44;

function captureTiming(countdownStart, countdownSeconds) {
  const scanRise = countdownStart + countdownSeconds;
  const scanTop = scanRise + scanDuration;
  const scanLand = scanTop + scanDuration;
  return { countdownStart, countdownSeconds, scanRise, scanTop, scanLand, captureEnd: scanLand + .546 };
}

const standardCapture = captureTiming(1.60, 3);
const innerFrontCapture = captureTiming(.04, 5);
const innerTurnCapture = captureTiming(.28, 5);
const countdownReveal = innerWaveOnly ? .085 : .15;

function timingForView(index) {
  if (!innerWaveOnly) return standardCapture;
  return index === 0 ? innerFrontCapture : innerTurnCapture;
}

const scanFootprint = floorRing.scanFootprint(floorView);
const groundedScan = [0, scanFootprint.y, scanFootprint.x, scanFootprint.rx * 2, scanFootprint.ry, scanFootprint.ry];
const scanProfiles = Object.fromEntries(Object.entries(scanOutlines).map(([name, outline]) => [
  name,
  [groundedScan, ...scanStages.map(([at, y, far, near], i) => [at, y, ...outline[i], far, near])],
]));

function profileSlope(profile, index, column) {
  if (index === 0 || index === profile.length - 1) return 0;
  const [before, current, after] = profile.slice(index - 1, index + 2);
  const left = (current[column] - before[column]) / (current[0] - before[0]);
  const right = (after[column] - current[column]) / (after[0] - current[0]);
  // Keep each interval within its two measured sizes while softening the joins.
  return left * right > 0 ? (2 * left * right) / (left + right) : 0;
}

function sampleMotion(profile, seconds) {
  const index = profile.findIndex((key, i) => i > 0 && seconds <= key[0]);
  const end = index < 0 ? profile.length - 1 : index;
  const from = profile[end - 1], to = profile[end];
  const span = to[0] - from[0];
  const p = clamp((seconds - from[0]) / span);
  const p2 = p * p, p3 = p2 * p;
  return from.slice(1).map((value, i) => {
    const column = i + 1;
    return (2 * p3 - 3 * p2 + 1) * value + (p3 - 2 * p2 + p) * span * profileSlope(profile, end - 1, column) +
      (-2 * p3 + 3 * p2) * to[column] + (p3 - p2) * span * profileSlope(profile, end, column);
  });
}

function fittedScan(direction, time, { scanRise, scanTop, scanLand }) {
  const travel = scanDuration * clamp(Math.min(
    (time - scanRise) / (scanTop - scanRise),
    (scanLand - time) / (scanLand - scanTop),
  ));
  const [y, center, diameter, far, near] = sampleMotion(scanProfiles[direction.label], travel);
  const position = state.position ?? floorCenter;
  const [footX, footY, perspective] = floorView.project(position.x, position.depth);
  const [soleX, soleY] = direction.sole;
  const follow = ease(travel / .30);
  const zoom = mix(1, perspective, follow);
  // Lift off the fixed floor marker before following the detected stance.
  return [
    mix(y, footY + (y - soleY) * perspective, follow),
    mix(center, footX + (center - soleX) * perspective, follow),
    diameter * zoom, far * zoom, near * zoom,
  ];
}

const countdownFont = '700 104px MiSans, Arial, sans-serif';
const countdownGlyphs = new Map();

function countdownGlyph(digit) {
  if (!countdownGlyphs.has(digit)) {
    const board = document.createElement("canvas");
    const glyph = board.getContext("2d");
    glyph.font = countdownFont;
    const text = String(digit);
    const bounds = glyph.measureText(text);
    const bleed = 5;
    board.width = Math.ceil(bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight) + bleed * 2;
    board.height = Math.ceil(bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent) + bleed * 2;
    glyph.font = countdownFont;
    glyph.textBaseline = "alphabetic";
    glyph.lineJoin = "round";
    glyph.lineWidth = 5;
    glyph.strokeStyle = "#0a1428";
    glyph.fillStyle = "#f1faff";
    glyph.strokeText(text, bleed + bounds.actualBoundingBoxLeft, bleed + bounds.actualBoundingBoxAscent);
    glyph.fillText(text, bleed + bounds.actualBoundingBoxLeft, bleed + bounds.actualBoundingBoxAscent);
    countdownGlyphs.set(digit, board);
  }
  return countdownGlyphs.get(digit);
}

function drawCountdown(view, digit, beat) {
  const { ctx, project } = view;
  const face = countdownGlyph(digit);
  const columns = face.width * .0136;
  const centerDepth = floorDepthAt(floorRing.centerY(view));
  const depth = Math.min(1.04, face.height * .014);
  const back = centerDepth + depth / 2;
  const front = centerDepth - depth / 2;
  const mark = ease(beat / countdownReveal) * (1 - ease((beat - (digit === 1 ? .77 : .86)) /
    (digit === 1 ? .23 : .14)));
  const strips = 16;

  ctx.save();
  ctx.globalAlpha = mark;
  // Place the glyph inside the floor aperture; the actor is drawn above it.
  for (let i = 0; i < strips; i++) {
    const scanLine = mix(back, front, i / strips);
    const nextLine = mix(back, front, (i + 1) / strips);
    const centerLine = (scanLine + nextLine) / 2;
    const [x] = project(-columns / 2, centerLine, .019);
    const [right] = project(columns / 2, centerLine, .019);
    const y = Math.round(project(0, scanLine, .019)[1] * density) / density;
    const bottom = Math.round(project(0, nextLine, .019)[1] * density) / density;
    if (bottom <= y) continue;
    const band = face.height / strips;
    ctx.drawImage(face, 0, i * band, face.width, band, x, y, right - x, bottom - y);
  }
  ctx.restore();
}

function drawActor(direction, opacity = 1, context = surface) {
  if (!direction.photo.complete || !direction.photo.naturalWidth) return;
  const position = state.position ?? floorCenter;
  const [x, y, perspective] = floorView.project(position.x, position.depth);
  const [left, top, bodyWidth, bodyHeight] = direction.box;
  const [soleX, soleY] = direction.sole;
  context.save();
  context.globalAlpha = opacity;
  context.translate(x, y);
  context.scale(perspective, perspective);
  context.drawImage(direction.photo, left - soleX, top - soleY, bodyWidth, bodyHeight);
  context.restore();
}

function drawRingPart(top, bottom) {
  if (bottom <= top) return;
  surface.drawImage(ringCanvas, 0, top, ringCanvas.width, bottom - top,
    0, top / density, width, (bottom - top) / density);
}

function ringClock() {
  return preferences.matches ? .75 : state.ambient;
}

function scanRimBreath() {
  return .93 - .07 * Math.cos(ringClock() * 2 * Math.PI / 3.6);
}

function positionGuide() {
  if (!state.position || insideMarker()) return null;
  const { x, depth } = state.position;
  const distance = Math.hypot(x, depth);
  return {
    position: state.position,
    outwardX: x / distance,
    outwardDepth: depth / distance,
    opacity: ease((distance - standZone) / .24),
  };
}

function drawEntryArc({ position, opacity }, time) {
  const { x, y, rx, ry } = markerFootprint;
  const [feetX, feetY] = floorView.project(position.x, position.depth);
  const bearing = Math.atan2((feetY - y) / ry, (feetX - x) / rx);
  const tangent = Math.hypot(rx * Math.sin(bearing), ry * Math.cos(bearing));
  // Extend the front and back arcs past the shoes so their ends stay visible.
  const visibleWidth = 46 + 32 * Math.abs(Math.sin(bearing)) ** 3;
  const span = Math.max(.42, Math.min(1.15, visibleWidth / tangent));
  const edge = { x, y, rx: rx * .965, ry: ry * .965 };
  const from = bearing - span / 2;
  const to = bearing + span / 2;
  const paint = surface.createLinearGradient(x + edge.rx * Math.cos(from), y + edge.ry * Math.sin(from),
    x + edge.rx * Math.cos(to), y + edge.ry * Math.sin(to));
  paint.addColorStop(0, "rgba(187,235,255,0)");
  paint.addColorStop(.22, "#bce6ff");
  paint.addColorStop(.50, "#f2fbff");
  paint.addColorStop(.78, "#bce6ff");
  paint.addColorStop(1, "rgba(187,235,255,0)");
  const lip = ringSegment(edge, bearing, span);

  surface.save();
  surface.lineCap = "round";
  surface.strokeStyle = "#142638";
  surface.globalAlpha = .50 * opacity;
  surface.lineWidth = 4.8;
  surface.stroke(ringSegment(edge, bearing, .78 * span));
  surface.strokeStyle = paint;
  surface.globalAlpha = .28 * opacity;
  surface.lineWidth = 6;
  surface.stroke(lip);
  surface.globalAlpha = opacity;
  surface.lineWidth = 2.6;
  surface.stroke(lip);

  // A short glint moves inward from the point of entry.
  const phase = time % 1.78 / 1.78;
  const inward = 1 - .24 * smoothMotion(phase);
  const trace = { x, y, rx: edge.rx * inward, ry: edge.ry * inward };
  surface.strokeStyle = "#c8ecff";
  surface.globalAlpha = .70 * opacity * ease(phase / .19) * ease((1 - phase) / .53);
  surface.lineWidth = 1.4;
  surface.stroke(ringSegment(trace, bearing, span * (.74 - .18 * phase)));
  surface.restore();
}

function footBrackets({ x, depth }, width, length) {
  const p = (side, end) => floorView.project(x + side, depth + end, .022).slice(0, 2);
  const path = new Path2D();
  for (const side of [-1, 1]) {
    path.moveTo(...p(side * (width - .10), -length));
    path.quadraticCurveTo(...p(side * width, -length), ...p(side * width, -length / 2));
    path.lineTo(...p(side * width, length / 2));
    path.quadraticCurveTo(...p(side * width, length), ...p(side * (width - .10), length));
  }
  return path;
}

function drawFootAlignment({ position, opacity }, time) {
  const current = footBrackets(position, .49, .21);
  const target = footBrackets(floorCenter, .41, .31);
  surface.save();
  surface.lineCap = "round";
  surface.lineJoin = "round";
  surface.strokeStyle = "#142638";
  surface.globalAlpha = .64 * opacity;
  surface.lineWidth = 4.8;
  surface.stroke(current);
  surface.stroke(target);
  surface.strokeStyle = "#d3e5ed";
  surface.globalAlpha = .57 * opacity;
  surface.lineWidth = 1.4;
  surface.stroke(current);
  surface.strokeStyle = "#b6e6ff";
  surface.globalAlpha = (.18 + .12 * Math.sin(time * Math.PI)) * opacity;
  surface.lineWidth = 6.0;
  surface.stroke(target);
  surface.strokeStyle = "#f1fbff";
  surface.globalAlpha = .95 * opacity;
  surface.lineWidth = 2.3;
  surface.stroke(target);
  surface.restore();
}

function drawGroundPointer({ position, outwardX, outwardDepth, opacity }, time) {
  const breath = .5 - .5 * Math.cos(2 * Math.PI * time / 2.4);
  const visible = opacity * (preferences.matches ? 1 : mix(.15, 1, breath));
  if (visible < .003) return;

  const closeApproach = smoothMotion((-outwardDepth - .75) / .22);
  const distance = mix(.36, .28, closeApproach);
  // Use the starting foot position while the simulated user walks into the ring.
  const anchor = state.walk?.from ?? position;
  const [feetX] = floorView.project(anchor.x, anchor.depth);
  const p = (forward, side = 0) => {
    const radius = distance - forward;
    const [x, y, perspective] = floorView.project(
      outwardX * radius - outwardDepth * side, outwardDepth * radius + outwardX * side, .022,
    );
    // For a near user, keep the forward cue in the gap between the feet.
    const gapX = feetX - outwardDepth * side * scale * perspective * .52;
    return [mix(x, gapX, closeApproach), y];
  };

  // Two tapered bands meet at the leading edge and leave the center of the chevron open.
  const chevron = new Path2D();
  chevron.moveTo(...p(-.21, -.32));
  chevron.quadraticCurveTo(...p(.035, -.225), ...p(.31, -.026));
  chevron.quadraticCurveTo(...p(.352), ...p(.31, .026));
  chevron.quadraticCurveTo(...p(.035, .225), ...p(-.21, .32));
  chevron.lineTo(...p(-.178, .205));
  chevron.quadraticCurveTo(...p(.018, .112), ...p(.15));
  chevron.quadraticCurveTo(...p(.018, -.112), ...p(-.178, -.205));
  chevron.closePath();

  // A gap before each short tail repeats the breaks in the surrounding ring bands.
  for (const side of [-1, 1]) {
    chevron.moveTo(...p(-.335, .373 * side));
    chevron.lineTo(...p(-.255, .339 * side));
    chevron.lineTo(...p(-.225, .229 * side));
    chevron.lineTo(...p(-.304, .27 * side));
    chevron.closePath();
  }

  const light = surface.createLinearGradient(...p(-.335), ...p(.34));
  light.addColorStop(0, "rgba(119,98,248,.36)");
  light.addColorStop(.23, "rgba(112,102,246,.62)");
  light.addColorStop(.55, "#70adff");
  light.addColorStop(.84, "#98dcff");
  light.addColorStop(1, "#e6f7ff");
  const edge = surface.createLinearGradient(...p(-.335), ...p(.34));
  edge.addColorStop(0, "rgba(255,255,255,.08)");
  edge.addColorStop(.48, "rgba(255,255,255,.36)");
  edge.addColorStop(.86, "rgba(255,255,255,.9)");
  edge.addColorStop(1, "#fff");

  surface.save();
  surface.lineJoin = "round";
  surface.strokeStyle = "#70adff";
  surface.lineWidth = 4.2;
  surface.globalAlpha = .14 * visible;
  surface.stroke(chevron);
  surface.globalAlpha = visible;
  surface.fillStyle = light;
  surface.fill(chevron);
  surface.strokeStyle = edge;
  surface.lineWidth = .9;
  surface.stroke(chevron);
  surface.restore();
}

function drawPositionGuide(guide) {
  const time = ringClock();
  switch (guideStyle) {
    case "feet": drawFootAlignment(guide, time); break;
    case "pointer": drawGroundPointer(guide, time); break;
    default: drawEntryArc(guide, time);
  }
}

function smoothMotion(value) {
  const t = clamp(value);
  return t ** 3 * (10 + t * (-15 + 6 * t));
}

function sampleWaveHeights(random) {
  const count = floorRing.bandCount;
  return Array.from({ length: count }, (_, index) => {
    return mix(.43, .235, index / (count - 1)) * mix(.86, 1.14, random());
  });
}

function ringWave(progress, heights = [], strength = 1) {
  const count = floorRing.bandCount;
  const movement = preferences.matches ? 0 : strength;
  const phase = progress * (waveDuration / fullWaveDuration);
  return Array.from({ length: count }, (_, index) => {
    const outerIndex = index - floorRing.innerBandCount;
    const isOuter = outerIndex >= 0;
    if (innerWaveOnly && isOuter) return { lift: 0, spread: 0, highlight: 0, alignment: 0 };

    // Every ring follows the same gesture with a later start at a larger radius.
    const elapsed = phase - .63 * index / (count - 1);
    const crest = smoothMotion(elapsed / .14) * (1 - smoothMotion((elapsed - .164) / .20));
    const spread = smoothMotion((elapsed - .045) / .155) * (1 - smoothMotion((elapsed - .227) / .14));
    const light = smoothMotion(elapsed / .112) * (1 - smoothMotion((elapsed - .16) / .20));
    // After the crest passes, leave light on the outer arcs for the thin rim.
    const afterglow = isOuter
      ? mix(.25, .76, outerIndex / (count - floorRing.innerBandCount - 1)) * smoothMotion((elapsed - .145) / .165)
      : 0;
    return {
      lift: (heights[index] ?? 0) * crest * movement,
      spread: spread * movement,
      highlight: mix(afterglow, .90, light) * strength,
      alignment: isOuter ? smoothMotion((elapsed - .032) / .30) * strength : 0,
    };
  });
}

function innerEntryMotion(elapsed, strength) {
  const fade = .26 * smoothMotion(elapsed / .16) + .74 * smoothMotion(elapsed / .92);
  return {
    roomOpacity: 1 - fade * strength,
    outerDissolve: smoothMotion((elapsed - .62) / .34) * strength,
    rimReveal: smoothMotion((elapsed - .67) / .30) * strength,
  };
}

function drawPositioning(guide, strength, entry) {
  const time = ringClock();
  const wave = wavePreview ? ringWave(state.feedbackProgress, state.feedbackHeights, strength) : null;
  if (!wave) floorRing.drawInner(floorView, time);
  floorRing.drawResponse(floorView, time, {
    recognition: state.recognition, alignedAt: state.recognitionAt ?? time, wave, includeInner: Boolean(wave),
    dissolve: entry?.outerDissolve ?? 0,
  });
  if (entry) drawMeasurementRing(surface, scanFootprint, { opacity: scanRimBreath() * entry.rimReveal });
  if (state.position) {
    if (guide) drawPositionGuide(guide);
    drawActor(directions[singleDirection ?? 0]);
  }
}

function currentDigit(time, { countdownStart, countdownSeconds, scanRise }) {
  if (time < countdownStart || time >= scanRise) return 0;
  return Math.max(1, countdownSeconds - Math.floor(time - countdownStart + 1e-9));
}

function continuesWithTurn() {
  return state.runAll && state.index < directions.length - 1;
}

function drawCapture(direction, entry, timing) {
  const { countdownStart, countdownSeconds, scanRise, scanLand } = timing;
  const time = state.time;
  const cycle = ringClock();
  const digit = currentDigit(time, timing);
  const beat = clamp(time - countdownStart - (countdownSeconds - digit));
  const countdown = digit ? {
    total: countdownSeconds,
    remaining: digit,
    outgoing: 1 - ease(beat / .14),
    weight: ease((time - countdownStart) / (innerWaveOnly ? countdownReveal : .16)),
    merge: digit === 1 ? ease((beat - .54) / .46) : 0,
  } : null;
  let ellipse = scanEllipse(fittedScan(direction, time, timing));
  const firstView = state.index === 0;
  const recognition = firstView ? (state.runAll ? state.recognition : 1) : 0;
  const wave = wavePreview && !innerWaveOnly && firstView ? ringWave(recognition) : null;
  floorRing.drawInner(floorView, cycle);
  let handoff = null;
  if (firstView && time < scanRingGatherEnd) {
    const dissolve = entry?.outerDissolve ?? clamp((time - .06) / .86);
    const outerEdge = floorRing.drawResponse(floorView, cycle, {
      dissolve, recognition: innerWaveOnly ? 0 : recognition, alignedAt: state.recognitionAt ?? cycle, wave,
    });
    if (!innerWaveOnly) handoff = outerEdge;
    if (handoff) {
      const gatherStart = wave ? .30 : scanRingGatherStart;
      const settle = smoothMotion((time - gatherStart) / (scanRingGatherEnd - gatherStart));
      const edge = handoff.ellipse;
      ellipse = {
        x: mix(edge.x, ellipse.x, settle),
        y: mix(edge.y, ellipse.y, settle),
        rx: mix(edge.rx, ellipse.rx, settle),
        ry: mix(edge.ry, ellipse.ry, settle),
      };
    }
  }

  const energy = ease((time - scanRise + .22) / .22) * (1 - ease((time - scanRise) / .34));
  const bodyScan = ease((time - scanRise) / .22) * ease((scanLand - time) / .22);
  const frontJoin = entry?.rimReveal ?? ease((time - .30) / .65);
  const join = firstView ? frontJoin : state.runAll ? 1 : ease(time / .32);
  const exit = continuesWithTurn() ? 1 : 1 - ease((time - scanLand) / .55);
  const rimOpacity = join * scanRimBreath() * exit;
  clear(ink);
  if (handoff) {
    // Start the thin rim on the bright band while it is still visible.
    drawRimClosure(ink, ellipse, {
      opacity: scanRimBreath() * (wave ? smoothMotion(time / .31) : ease((time - .04) / .28)), energy,
      progress: wave ? smoothMotion((time - .07) / 1.24) : ease((time - .17) / 1.14),
      angle: handoff.bearing, initialSpan: .46,
      coreTint: [158, 235, 255], glowTint: [77, 180, 255], strength: .71,
    });
  } else {
    drawMeasurementRing(ink, ellipse, { opacity: rimOpacity, energy, bodyScan, countdown });
  }
  const onFloor = time <= scanRise || time >= scanLand;
  const split = onFloor ? ringCanvas.height : Math.round(density * ellipse.y);
  drawRingPart(0, split);
  if (digit) drawCountdown(floorView, digit, beat);
  drawActor(direction);
  drawRingPart(split, ringCanvas.height);
}

// The original turn timing drives the arrow along the shared near arc.
const turnArrowProfile = [
  [0, 82.68, 0],
  [.13, 79.79, .96],
  [.217, 67.19, .96],
  [.352, 45.1, .96],
  [.54, 13.02, .96],
  [.75, -23.06, .96],
  [.941, -55.43, .96],
  [1.059, -74.12, .96],
  [1.13, -82.06, .5568],
  [1.263, -83.5, 0],
];
const sourceTurnRadius = 83.56;
const turnArrowStart = .095;
const turnArrowRepeat = 1.416;
const miniTurnY = 126;
const miniTurnScale = .56;

function drawTurn() {
  const elapsed = state.turn;
  const dissolve = ease((elapsed - turnPromptDuration) / turnPoseDissolve);
  const turn = ease(elapsed / .28) * ease((turnLength - elapsed) / .38);
  const motionTime = elapsed >= turnArrowRepeat ? elapsed - turnArrowRepeat : elapsed - turnArrowStart;
  const hintTime = preferences.matches && elapsed < turnPromptDuration ? .75 : motionTime;
  const [arrowX, arrowOpacity] = sampleMotion(turnArrowProfile, hintTime);
  const horizontal = Math.max(-1, Math.min(1, arrowX / sourceTurnRadius));
  const lead = {
    progress: Math.acos(horizontal) / Math.PI,
    opacity: arrowOpacity,
  };
  const previous = directions[state.index];

  floorRing.drawInner(floorView, ringClock());
  drawMeasurementRing(surface, scanFootprint, { opacity: scanRimBreath(), turn, lead });
  if (dissolve === 0) {
    drawActor(previous);
  } else {
    // Match the native handoff between the two fixed-pivot cutouts.
    clear(ink);
    drawActor(previous, 1 - dissolve, ink);
    ink.save();
    ink.globalCompositeOperation = "lighter";
    drawActor(directions[state.index + 1], dissolve, ink);
    ink.restore();
    drawRingPart(0, ringCanvas.height);
  }
  // Render the nearby cue from the same turn frame as the floor ring.
  surface.save();
  surface.translate(width / 2, miniTurnY);
  surface.scale(miniTurnScale, miniTurnScale);
  drawMeasurementRing(surface, { ...scanFootprint, x: 0, y: 0 }, { opacity: .72 * turn, turn, lead });
  surface.restore();
}

function insideMarker(position = state.position) {
  return position !== null && Math.hypot(position.x, position.depth) <= standZone;
}

function phaseCopy(guide, timing) {
  const direction = directions[state.index].label;
  const { countdownStart, scanRise, scanTop, scanLand } = timing;
  switch (state.mode) {
    case "positioning":
      if (!state.position) return ["Step onto the marker", "Face the camera with your arms relaxed.", "等待入位"];
      if (!state.walk && insideMarker()) return ["Hold still", direction+" view captures automatically.", "等待站稳"];
      if (guide) {
        const { x, depth } = guide.position;
        const alongDepth = Math.abs(depth) > Math.max(.52, Math.abs(x) * 1.25);
        const detail = alongDepth ? (depth > 0 ? "Step toward the screen." : "Step away from the screen.")
          : "Move toward the center of the ring.";
        return ["Step onto the marker", detail, "站位指引"];
      }
      if (state.position.depth < -standZone) return ["Center your feet", "Step away from the screen.", "调整站位"];
      if (state.position.depth > standZone) return ["Center your feet", "Step toward the screen.", "调整站位"];
      return ["Center your feet", "Stand in the middle of the marker.", "调整站位"];
    case "turn":
      return ["Turn 90° to your right", directions[state.index + 1].label + " view captures automatically.", "原地转身"];
    case "complete":
      return state.saved.every(Boolean)
        ? ["Capture complete", "All four views captured.", "四向采集完成"]
        : [direction + " view captured", "", "已完成本视角"];
    default:
      if (state.time >= scanLand) return [direction + " view captured", "", "已保存"];
      if (state.time >= scanTop) return ["Analyzing " + direction.toLowerCase() + " view", "Stay inside the marker.", "向下扫描"];
      if (state.time >= scanRise) return ["Analyzing " + direction.toLowerCase() + " view", "Stay inside the marker.", "向上扫描"];
      if (state.time >= countdownStart) return [
        "Hold still", direction + " view captures automatically.", "贴地倒数 " + currentDigit(state.time, timing),
      ];
      return ["Hold still", direction + " view captures automatically.", "入位衔接"];
  }
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function setPressed(element, pressed) {
  const value = String(pressed);
  if (element.getAttribute("aria-pressed") !== value) element.setAttribute("aria-pressed", value);
}

function render() {
  clear(surface);
  const timing = timingForView(state.index);
  const positioning = state.mode === "positioning";
  const guide = positioning ? positionGuide() : null;
  screen.classList.toggle("is-positioning", positioning);
  const firstCapture = state.mode === "capture" && state.index === 0;
  const firstLock = firstCapture && state.runAll;
  // Keep the band's phase while the response fades if the user steps away.
  const strength = positioning ? smoothMotion(state.recognition / Math.max(state.feedbackProgress, .0001)) : 1;
  const elapsed = positioning
    ? Math.max(state.feedbackProgress * waveDuration, state.markerSeconds)
    : Math.max(state.markerSeconds, responseEnd) + state.time;
  const entry = innerWaveOnly && (positioning || firstCapture) ? innerEntryMotion(elapsed, strength) : null;
  const roomOpacity = String(entry && (positioning || firstLock) ? entry.roomOpacity
    : positioning ? 1 : firstLock ? 1 - ease(state.time / .37) : 0);
  if (room.style.opacity !== roomOpacity) room.style.opacity = roomOpacity;
  switch (state.mode) {
    case "positioning": drawPositioning(guide, strength, entry); break;
    case "turn": drawTurn(); break;
    case "complete": drawActor(directions[state.index]); break;
    default: drawCapture(directions[state.index], entry, timing);
  }
  const [title, description, event] = phaseCopy(guide, timing);
  setText(instruction, title);
  setText(detail, description);
  setText(status, event);
  setText(playButton, state.playing ? "暂停" : "播放");
  const playbackDisabled = positioning || state.mode === "complete";
  if (playButton.disabled !== playbackDisabled) playButton.disabled = playbackDisabled;
  if (timeline.disabled !== (state.mode === "turn")) timeline.disabled = state.mode === "turn";
  const progress = state.time.toFixed(2);
  const duration = timing.captureEnd.toFixed(2);
  if (timeline.max !== duration) timeline.max = duration;
  if (Number(timeline.value) !== Number(progress)) timeline.value = progress;
  setText(clock, progress + " / " + duration + " s");
  for (const button of positionButtons) setPressed(button, positioning && button.dataset.position === state.preset);
  const activeView = state.mode === "turn" ? state.index + 1 : state.index;
  for (const [index, receipt] of receipts.entries()) {
    const captured = state.saved[index] || (index === state.index && state.mode === "capture" && state.time >= timing.scanLand);
    receipt.classList.toggle("current", index === activeView);
    receipt.classList.toggle("saved", captured);
    setPressed(viewButtons[index], index === activeView);
  }
}

function schedule() {
  if (guidePanel) return;
  const trackPosition = state.mode === "positioning" && (state.walk || insideMarker() || state.recognition > 0);
  const breathing = state.mode !== "complete" && !preferences.matches;
  if (!request && (state.playing || trackPosition || breathing)) {
    request = requestAnimationFrame(tick);
  }
}

function updatePositioning(seconds, random) {
  const wasInside = innerWaveOnly && insideMarker();
  let steadyTime = seconds;
  if (state.walk) {
    const walk = state.walk;
    walk.time += seconds;
    const amount = ease(walk.time / .82);
    state.position = { x: mix(walk.from.x, 0, amount), depth: mix(walk.from.depth, 0, amount) };
    if (walk.time >= .82) {
      state.walk = null;
      steadyTime = walk.time - .82;
    }
  }
  const inside = insideMarker();
  const planted = !state.walk && inside;
  state.steady = planted ? state.steady + steadyTime : 0;
  if (innerWaveOnly) state.markerSeconds = inside && wasInside ? state.markerSeconds + seconds : 0;
  const recognizingFor = innerWaveOnly ? state.markerSeconds : state.steady - recognitionDelay;
  if (recognizingFor > 0) {
    const firstFrame = recognizingFor <= (innerWaveOnly ? seconds : steadyTime);
    if (state.recognitionAt === null || (wavePreview && firstFrame)) {
      state.recognitionAt = ringClock();
      if (wavePreview) state.feedbackHeights = sampleWaveHeights(random);
    }
    state.recognition = preferences.matches && !innerWaveOnly ? 1 : clamp(recognizingFor / recognitionDuration);
    state.feedbackProgress = state.recognition;
  } else {
    state.recognition = preferences.matches ? 0 : clamp(state.recognition - seconds / .20);
    if (state.recognition === 0) {
      state.recognitionAt = null;
      state.feedbackProgress = 0;
      state.feedbackHeights = [];
    }
  }
  // Entry feedback can begin during the step. Capture also needs a settled stance.
  if (recognizingFor >= responseEnd && state.steady >= recognitionDelay) {
    Object.assign(state, { mode: "capture", time: 0, playing: true });
  }
}

function tick(now, random = Math.random) {
  request = 0;
  const seconds = lastTick && !document.hidden ? (now - lastTick) / 1000 : 0;
  lastTick = now;
  state.ambient += seconds;
  if (state.mode === "positioning") {
    updatePositioning(seconds, random);
  } else if (state.playing && state.mode === "capture") {
    const { captureEnd } = timingForView(state.index);
    state.time = Math.min(captureEnd, state.time + seconds);
    if (state.time >= captureEnd) {
      state.saved[state.index] = true;
      state.mode = continuesWithTurn() ? "turn" : "complete";
      state.turn = 0;
      state.playing = state.mode === "turn";
    }
  } else if (state.playing && state.mode === "turn") {
    state.turn += seconds;
    if (state.turn >= turnLength) {
      state.mode = "capture";
      state.index++;
      state.time = 0;
    }
  }
  render();
  schedule();
}

function refresh() {
  render();
  schedule();
}

function place(position, preset, walk = null) {
  const recognition = state.mode === "positioning" && !walk ? state.recognition : 0;
  const markerSeconds = recognition && insideMarker() && insideMarker(position) ? state.markerSeconds : 0;
  const recognitionAt = recognition ? state.recognitionAt : null;
  const feedbackProgress = recognition ? state.feedbackProgress : 0;
  const feedbackHeights = recognition ? state.feedbackHeights : [];
  Object.assign(state, {
    mode: "positioning", position, preset, walk, steady: 0, markerSeconds, recognition, recognitionAt, feedbackProgress,
    feedbackHeights, time: 0, index: singleDirection ?? 0, playing: false, turn: 0, runAll: singleDirection === null,
  });
  state.saved.fill(false);
  lastTick = 0;
  refresh();
}

function seek(seconds, index = state.index) {
  const position = state.mode === "positioning" ? floorCenter : state.position ?? floorCenter;
  const time = Math.max(0, Math.min(timingForView(index).captureEnd, seconds));
  Object.assign(state, {
    mode: "capture", time, index, position, playing: false, runAll: false, recognitionAt: ringClock(),
  });
  state.saved.fill(false);
  refresh();
}

function walkIntoMarker() {
  const from = state.mode === "positioning" ? state.position ?? presets.left : presets.left;
  if (preferences.matches) place(floorCenter, null);
  else place(from, null, { from, time: 0 });
}

function placeFromView(event) {
  if (state.mode !== "positioning") return;
  const rectangle = canvas.getBoundingClientRect();
  const x = (event.clientX - rectangle.left) * width / rectangle.width - width / 2;
  const y = (event.clientY - rectangle.top) * height / rectangle.height;
  if (y < 480 || y > 579) return;
  // Invert the view projection so floor arrows react to the sampled foot position.
  const depth = floorDepthAt(y);
  const perspective = focal / (focal + depth * Math.cos(pitch));
  const limit = (width / 2 - 37 * perspective) / (scale * perspective);
  place({ x: Math.max(-limit, Math.min(limit, x / (scale * perspective))), depth }, null);
}

get("home").addEventListener("click", () => place(null, "empty"));
get("end").addEventListener("click", () => place(null, "empty"));
get("start").addEventListener("click", walkIntoMarker);
canvas.addEventListener("click", placeFromView);
playButton.addEventListener("click", () => {
  if (state.mode === "capture" && state.time >= timingForView(state.index).captureEnd) state.time = 0;
  state.playing = !state.playing;
  lastTick = 0;
  refresh();
});
timeline.addEventListener("input", () => seek(Number(timeline.value)));
for (const button of positionButtons) {
  button.addEventListener("click", () => place(presets[button.dataset.position], button.dataset.position));
}
for (const button of guideButtons) {
  button.addEventListener("click", () => {
    guideStyle = button.dataset.guide;
    for (const option of guideButtons) setPressed(option, option === button);
    if (state.mode !== "positioning" || !state.position || insideMarker()) place(presets.left, "left");
    else refresh();
  });
}
for (const button of viewButtons) {
  button.addEventListener("click", () => {
    const index = Number(button.dataset.view);
    const current = timingForView(state.index);
    const next = timingForView(index);
    const keepPhase = state.mode === "capture" && state.time > 0 && state.time < current.scanLand;
    const time = next.countdownStart + (keepPhase ? state.time - current.countdownStart : .45);
    seek(time, index);
  });
}
for (const button of document.querySelectorAll(".beats button")) {
  button.addEventListener("click", () => {
    const { countdownStart, scanRise, scanTop } = timingForView(state.index);
    const keyTime = {
      gather: Math.min(.44, countdownStart - .015),
      count: countdownStart + .45, rise: scanRise + .84, return: scanTop + .61,
    };
    seek(keyTime[button.dataset.beat]);
  });
}

for (const { photo } of directions) photo.addEventListener("load", render);
document.fonts.load(countdownFont, "54321").then(() => {
  countdownGlyphs.clear();
  render();
}, () => {});
preferences.addEventListener("change", refresh);
document.addEventListener("visibilitychange", () => { lastTick = 0; });
if (guidePanel) {
  window.standGuidePreview = {
    setPosition(preset) {
      state.ambient = 0;
      place(presets[preset], preset);
    },
    walk: walkIntoMarker,
    frame(now, random) {
      tick(now, random);
      return {phase:status.textContent,complete:state.mode==="complete",views:directions.filter((_,i)=>state.saved[i]).map(v=>v.asset)};
    },
  };
}
refresh();
