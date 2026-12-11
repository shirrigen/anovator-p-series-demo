"use strict";

function createFloorRing(onReady, lightInnerBands = false) {
  const center = 272;
  const outerRadius = 1.68;
  const textureDiameter = 540;
  const bandEdges = [115.5, 126, 141, 155.5, 164.5, 174.5, 185.5, 200.5, 218.5, 230, 244, 257, 270];
  const innerBandCount = 7;
  const handoffBand = 2;
  const bandBleed = .22;
  const minBreath = .994;
  const maxBreath = 1.015;
  const tau = Math.PI * 2;
  const turnRates = [-.59, .45, -.48, .39, -.41, .36, -.35, .30, -.29, .26, -.24, .21];
  // Bright segment bearings measured in the five outer bands of the atlas.
  const atlasHighlights = [[331, 151], [7, 187], [359, 179], [339, 152], [336, 155]]
    .map(pair => pair.map(degrees => degrees * Math.PI / 180));
  const glowStops = [[0, .38], [.12, .35], [.43, .61], [.63, .94], [.73, 1], [.88, .64], [1, .38]];
  const image = new Image();
  let inner = [];
  let outer = [];

  function illuminatedTextures() {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const bitmap = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = bitmap.data;
    const sensedBitmap = context.createImageData(canvas.width, canvas.height);
    const sensed = sensedBitmap.data;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const peak = Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
      const light = peak * pixels[offset + 3] / 255;
      const amount = Math.min(1, Math.max(0, (light - 14) / 66));
      const transmission = amount * amount * (3 - 2 * amount);
      if (transmission > 0) {
        const gain = 255 / peak;
        pixels[offset] *= gain;
        pixels[offset + 1] *= gain;
        pixels[offset + 2] *= gain;
      }
      const alpha = light * transmission;
      pixels[offset + 3] = alpha;

      // The same light shapes pick up blue-cyan faces and ice-white highlights.
      const energy = soften((light - 21) / 104);
      const glint = soften((light - 58) / 133);
      const tint = .30 + .68 * energy;
      sensed[offset] = pixels[offset] + (39 + 188 * glint - pixels[offset]) * tint;
      sensed[offset + 1] = pixels[offset + 1] + (154 + 96 * glint - pixels[offset + 1]) * tint;
      sensed[offset + 2] = pixels[offset + 2] + (255 - pixels[offset + 2]) * tint;
      sensed[offset + 3] = alpha * (2.08 + .68 * energy);
    }
    context.putImageData(bitmap, 0, 0);
    const sensedCanvas = document.createElement("canvas");
    sensedCanvas.width = canvas.width;
    sensedCanvas.height = canvas.height;
    sensedCanvas.getContext("2d").putImageData(sensedBitmap, 0, 0);
    return { resting: canvas, sensed: sensedCanvas };
  }

  function band(texture, start, end, index, sensing = false) {
    const canvas = document.createElement("canvas");
    const textureScale = .77;
    const pixels = Math.ceil((end + 2) * 2 * textureScale);
    const extent = pixels / (2 * textureScale);
    canvas.width = pixels;
    canvas.height = pixels;
    const context = canvas.getContext("2d");
    context.setTransform(textureScale, 0, 0, textureScale, pixels / 2, pixels / 2);
    context.beginPath();
    context.arc(0, 0, end + bandBleed, 0, tau);
    context.arc(0, 0, start - bandBleed, 0, tau);
    context.clip("evenodd");
    context.drawImage(texture, -center, -center);
    // The softer part of each band trails the bright sections as the texture turns.
    const falloff = context.createConicGradient(.38 + .81 * index, 0, 0);
    for (const [offset, alpha] of glowStops) {
      const transmission = sensing ? .47 + .53 * alpha : alpha;
      falloff.addColorStop(turnRates[index] > 0 ? offset : 1 - offset, "rgba(0,0,0," + transmission + ")");
    }
    context.globalCompositeOperation = "destination-in";
    context.fillStyle = falloff;
    context.fillRect(-extent, -extent, extent * 2, extent * 2);
    return { texture: canvas, extent, radius: (start + end) / 2 };
  }

  image.addEventListener("load", () => {
    const textures = illuminatedTextures();
    const bands = bandEdges.slice(1).map((end, index) => {
      const start = bandEdges[index];
      const layer = band(textures.resting, start, end, index);
      if (lightInnerBands || index >= innerBandCount) {
        layer.sensedTexture = band(textures.sensed, start, end, index, true).texture;
      }
      return layer;
    });
    inner = bands.slice(0, innerBandCount);
    outer = bands.slice(innerBandCount);
    onReady();
  });
  image.src = "assets/blue-reference-atlas.png";

  function plane({ project }, lift = 0) {
    const height = .019 + lift;
    const near = project(0, -outerRadius, height);
    const far = project(0, outerRadius, height);
    const left = project(-outerRadius, 0, height);
    const right = project(outerRadius, 0, height);
    const perspective = (near[2] - far[2]) / (near[2] + far[2]);
    return {
      x: (left[0] + right[0]) / 2,
      y: project(0, 0, height)[1],
      width: (right[0] - left[0]) / Math.sqrt(1 - perspective * perspective),
      depth: near[1] - far[1],
    };
  }

  function soften(value) {
    const t = Math.min(1, Math.max(0, value));
    return t * t * (3 - 2 * t);
  }

  function bandMotion(time, index) {
    const cycle = .5 - .5 * Math.cos(tau * time / (4.35 + index * .07) - .48 * index);
    return {
      angle: turnRates[index] * .46 * time,
      opacity: .65 + .33 * cycle,
      size: minBreath + (maxBreath - minBreath) * cycle,
    };
  }

  function drawFlat(ctx, layout, layer, { size, angle, opacity, highlight = 0 }) {
    const { texture, extent, sensedTexture } = layer;
    const factor = size / textureDiameter;
    ctx.save();
    ctx.globalAlpha = opacity * (1 - highlight);
    ctx.transform(layout.width * factor, 0, 0, layout.depth * factor, layout.x, layout.y);
    ctx.rotate(angle);
    ctx.drawImage(texture, -extent, -extent, 2 * extent, 2 * extent);
    if (highlight > .003) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = opacity * highlight;
      ctx.drawImage(sensedTexture, -extent, -extent, 2 * extent, 2 * extent);
    }
    ctx.restore();
  }

  function alignmentBearing(index, source) {
    return Math.PI / 2 + (index - source) * .034;
  }

  function alignmentDrift(time, alignedAt) {
    return .085 * (time - alignedAt);
  }

  function alignedAngle(index, ambientAngle, time, alignedAt, amount, source) {
    const anchor = turnRates[index + innerBandCount] * .46 * alignedAt;
    const target = alignmentBearing(index, source);
    const offsets = atlasHighlights[index].map(bearing => {
      const offset = target - bearing - anchor;
      return Math.atan2(Math.sin(offset), Math.cos(offset));
    });
    const nearest = Math.abs(offsets[0]) <= Math.abs(offsets[1]) ? offsets[0] : offsets[1];
    const aligned = anchor + nearest + alignmentDrift(time, alignedAt);
    return ambientAngle + (aligned - ambientAngle) * amount;
  }

  return {
    innerBandCount,
    bandCount: bandEdges.length - 1,
    centerY(view) {
      return plane(view).y;
    },
    scanFootprint(view) {
      const { x, y, width, depth } = plane(view);
      const innerEdge = (bandEdges[innerBandCount] + bandBleed) * maxBreath / textureDiameter;
      // Leave room for the scan rim's glow outside the inner bands' full breath.
      const clearance = 4;
      return { x, y, rx: width * innerEdge + clearance, ry: depth * innerEdge + clearance };
    },
    markerFootprint(view) {
      const { x, y, width, depth } = plane(view);
      const edge = (bandEdges.at(-1) + bandBleed) * maxBreath / textureDiameter;
      return { x, y, rx: width * edge, ry: depth * edge };
    },
    drawInner(view, time) {
      const floor = plane(view);
      for (const [index, layer] of inner.entries()) {
        drawFlat(view.ctx, floor, layer, bandMotion(time, index));
      }
    },
    drawResponse(view, time, {
      dissolve = 0, recognition = 0, alignedAt = time, wave = null, includeInner = false,
    } = {}) {
      const floor = plane(view);
      const last = outer.length - 1;
      const source = wave ? last : handoffBand;
      const layers = includeInner ? [...inner, ...outer] : outer;
      const first = includeInner ? 0 : innerBandCount;
      const bands = layers.map((layer, index) => ({ layer, index: first + index }));
      if (wave) bands.sort((a, b) => wave[a.index].lift - wave[b.index].lift);
      let handoff = null;
      for (const { layer, index } of bands) {
        const response = wave?.[index];
        const motion = bandMotion(time, index);
        const outerIndex = index - innerBandCount;
        let layout = floor;
        let visibility = 1;
        if (response) {
          const { lift, spread } = response;
          layout = lift > 0 ? plane(view, lift) : floor;
          if (spread > 0) {
            layout = {
              ...layout,
              width: layout.width * (1 + .082 * spread),
              depth: layout.depth * (1 + .027 * spread),
            };
          }
          motion.highlight = response.highlight;
        }
        if (outerIndex >= 0) {
          const alignment = response?.alignment ?? soften((recognition - .018 * outerIndex) / (1 - .018 * outerIndex));
          if (alignment > 0) {
            motion.angle = alignedAngle(outerIndex, motion.angle, time, alignedAt, alignment, source);
          }
          motion.highlight = response?.highlight ?? soften((recognition - .104 * outerIndex) / .31);
          const delay = (last - outerIndex) * .04;
          visibility = 1 - soften((dissolve - delay) / .84);
        }
        motion.opacity += (1 - motion.opacity) * motion.highlight;
        motion.opacity *= visibility;
        if (motion.opacity > .003) {
          drawFlat(view.ctx, layout, layer, motion);
        }
        if (outerIndex === source) {
          const radius = layer.radius * motion.size / textureDiameter;
          handoff = {
            ellipse: {
              x: layout.x, y: layout.y,
              rx: layout.width * radius, ry: layout.depth * radius,
            },
            bearing: alignmentBearing(outerIndex, source) + alignmentDrift(time, alignedAt),
          };
        }
      }
      return handoff;
    },
  };
}

function scanEllipse([y, x, diameter, far, near]) {
  return { x, y: y + (near - far) / 2, rx: diameter / 2, ry: (near + far) / 2 };
}

const scanColors = [
  [0, [93, 125, 228], [117, 166, 250]],
  [.23, [133, 216, 255], [143, 226, 255]],
  [.51, [214, 243, 255], [226, 250, 255]],
  [.75, [157, 167, 255], [174, 200, 255]],
  [1, [104, 88, 220], [144, 132, 244]],
];
const turnColor = [230, 245, 250];
const turnHead = new Path2D("M -7 -4.3 Q -3.7 -2.6 -0.5 -0.35 Q 0 0 -0.5 0.35 Q -3.9 1.8 -7 2.2");

function ringSegment({ x, y, rx, ry }, angle, span) {
  const path = new Path2D();
  path.ellipse(x, y, rx, ry, 0, angle - span / 2, angle + span / 2);
  return path;
}

const countdownMargin = .36;
const countdownGlow = [112, 173, 255];
const countdownCore = [230, 247, 255];

function countdownAngle(index, step) {
  return Math.PI - countdownMargin - (index + .5) * step;
}

function countdownSpan(active, step) {
  return .06 + (step - .22) * active;
}

function drawCountdownRim(context, ellipse, opacity, { total, remaining, outgoing, weight, merge }, step) {
  const visibility = weight * (1 - merge);
  if (visibility <= .003) return;
  context.save();
  context.lineCap = "round";
  for (let i = 0; i < total; i++) {
    if (i === 0 && merge > 0) continue;
    const active = i < remaining ? 1 : i === remaining ? outgoing : 0;
    const arc = ringSegment(ellipse, countdownAngle(i, step), countdownSpan(active, step));
    context.strokeStyle = "#70adff";
    context.globalAlpha = opacity * visibility * .24 * active;
    context.lineWidth = 6.3;
    context.stroke(arc);
    context.strokeStyle = "#e6f7ff";
    context.globalAlpha = opacity * visibility * (.24 + .76 * active);
    context.lineWidth = 1.45 + 1.25 * active;
    context.stroke(arc);
  }
  context.restore();
}

function drawTurnLead(context, { x, y, rx, ry }, angle, opening, opacity) {
  if (opacity <= .003) return;
  const from = Math.max(opening, angle - .47);
  const tipX = x + rx * Math.cos(angle);
  const tipY = y + ry * Math.sin(angle);
  const tail = new Path2D();
  tail.ellipse(x, y, rx, ry, 0, from, angle);
  const light = context.createLinearGradient(x + rx * Math.cos(from), y + ry * Math.sin(from), tipX, tipY);
  light.addColorStop(0, "rgba(176,220,255,0)");
  light.addColorStop(.68, "#b9e2ff");
  light.addColorStop(1, "#f8fcff");

  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = light;
  context.lineWidth = 4.8;
  context.globalAlpha = opacity * .20;
  context.stroke(tail);
  context.lineWidth = 1.9;
  context.globalAlpha = opacity;
  context.stroke(tail);
  // Attach the arrow tip to the lit arc and turn it with the ellipse tangent.
  context.translate(tipX, tipY);
  context.rotate(Math.atan2(ry * Math.cos(angle), -rx * Math.sin(angle)));
  context.strokeStyle = "#f8fcff";
  context.lineWidth = 1.45;
  context.stroke(turnHead);
  context.restore();
}

function rimColor(context, { x, y, rx }, bodyScan, turn, tint = turnColor, blend = 0) {
  const chroma = context.createLinearGradient(x - rx, y, x + rx, y);
  for (const [offset, base, lifted] of scanColors) {
    const color = base.map((channel, i) => {
      const scan = channel + (lifted[i] - channel) * bodyScan;
      const shade = scan + (turnColor[i] - scan) * turn;
      return shade + (tint[i] - shade) * blend;
    });
    chroma.addColorStop(offset, "rgb(" + color.join(",") + ")");
  }
  return chroma;
}

function strokeRimArc(context, arc, isNear, { opacity, energy, bodyScan, turn, chroma, glow = chroma, emphasis = 0 }) {
  if (opacity <= .003) return;
  context.save();
  context.lineCap = "round";
  const haloWidth = isNear ? 4 + 2.2 * bodyScan : 2.6 + .7 * bodyScan;
  const haloAlpha = isNear ? .14 + .09 * energy + .065 * bodyScan : .07 + .028 * bodyScan;
  context.strokeStyle = glow;
  context.lineWidth = haloWidth + (6.3 - haloWidth) * emphasis;
  context.globalAlpha = opacity * (haloAlpha + (.24 - haloAlpha) * emphasis);
  context.stroke(arc);

  // A narrow dark edge separates the luminous core from pale fabric.
  if (bodyScan > .003) {
    context.strokeStyle = "#101b2b";
    context.lineWidth = isNear ? 3 + 1.8 * bodyScan : 1.7 + .9 * bodyScan;
    context.globalAlpha = opacity * bodyScan * (isNear ? .90 : .46);
    context.stroke(arc);
  }

  const coreWidth = isNear ? 1.16 + .24 * energy + 1.28 * bodyScan : .79 + .32 * bodyScan;
  const coreAlpha = isNear ? .91 - .23 * turn + .07 * bodyScan : .64 - .32 * turn + .06 * bodyScan;
  context.strokeStyle = chroma;
  context.lineWidth = coreWidth + (2.7 - coreWidth) * emphasis;
  context.globalAlpha = opacity * (coreAlpha + (1 - coreAlpha) * emphasis);
  context.stroke(arc);
  context.restore();
}

function drawRimClosure(context, ellipse, {
  opacity, energy, progress, angle, initialSpan,
  coreTint = countdownCore, glowTint = countdownGlow, strength = 1,
}) {
  if (opacity <= .003) return;
  const cycle = 2 * Math.PI;
  const bearing = (angle % cycle + cycle) % cycle;
  const travel = (cycle - initialSpan) * progress;
  const from = bearing - initialSpan / 2 - .43 * travel;
  const to = bearing + initialSpan / 2 + .57 * travel;
  const blend = 1 - progress;
  const chroma = rimColor(context, ellipse, 0, 0, coreTint, blend);
  const glow = rimColor(context, ellipse, 0, 0, glowTint, blend);
  const visibleArcs = progress >= 1 ? [[0, cycle]]
    : [-cycle, 0, cycle].map(wrap => [from + wrap, to + wrap]);
  for (const isNear of [false, true]) {
    const start = isNear ? 0 : Math.PI;
    for (const [visibleStart, visibleEnd] of visibleArcs) {
      const begin = Math.max(start, visibleStart);
      const end = Math.min(start + Math.PI, visibleEnd);
      if (end <= begin) continue;
      const arc = ringSegment(ellipse, (begin + end) / 2, end - begin);
      strokeRimArc(context, arc, isNear, {
        opacity, energy, bodyScan: 0, turn: 0, chroma, glow, emphasis: blend * strength,
      });
    }
  }
}

function drawMeasurementRing(context, ellipse, { opacity, energy = 0, bodyScan = 0, turn = 0, lead, countdown }) {
  if (opacity <= .003) return;
  const opening = .165 * turn;
  const merge = countdown?.merge ?? 0;
  const chroma = rimColor(context, ellipse, bodyScan, turn);
  for (const isNear of [false, true]) {
    const middle = isNear ? Math.PI / 2 : Math.PI * 1.5;
    const arc = ringSegment(ellipse, middle, Math.PI - 2 * opening);
    const quiet = 1 - (isNear ? .68 : .32) * (countdown?.weight ?? 0);
    strokeRimArc(context, arc, isNear, { opacity: opacity * quiet * (1 - merge), energy, bodyScan, turn, chroma });
  }
  if (lead) {
    const angle = opening + (Math.PI - 2 * opening) * lead.progress;
    drawTurnLead(context, ellipse, angle, opening, opacity * turn * lead.opacity);
  }
  if (countdown) {
    const step = (Math.PI - 2 * countdownMargin) / countdown.total;
    drawCountdownRim(context, ellipse, opacity, countdown, step);
    if (merge > 0) {
      drawRimClosure(context, ellipse, {
        opacity: opacity * countdown.weight, energy, progress: merge,
        angle: countdownAngle(0, step), initialSpan: countdownSpan(1, step),
      });
    }
  }
}
