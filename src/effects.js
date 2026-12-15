import { createTrackConfig, getLaneCoordinates, resolveLaneIndex } from "./lanes.js";

/**
 * Creates a mutable container for transient visual effects.
 * @returns {object}
 */
export function createVisualEffectsState() {
  return {
    flashes: [],
    laneHighlights: [],
    particles: [],
    confetti: [],
    shakeTime: 0,
    shakeDuration: 0,
    shakeIntensity: 0,
    transitionBanner: null,
  };
}

/**
 * Emits warning flash overlays on one or more lanes.
 * @param {object} fx Visual effects state.
 * @param {number[]|number} lanes Target lane(s).
 * @param {string} [color="#ffbe0b"] Flash color.
 */
export function emitWarningFlash(fx, lanes, color = "#ffbe0b") {
  if (!fx) {
    return;
  }
  const list = Array.isArray(lanes) ? lanes : [lanes];
  for (const raw of list) {
    const lane = resolveLaneIndex(raw);
    if (lane !== null) {
      fx.flashes.push({
        lane,
        color,
        elapsed: 0,
        duration: 0.42,
      });
    }
  }
}

/**
 * Emits a smooth lane highlight pulse when the player switches lanes or predicts safely.
 * @param {object} fx Visual effects state.
 * @param {number|string} laneTarget Target lane.
 * @param {string} [color="#00e5ff"] Highlight color.
 */
export function emitLaneHighlight(fx, laneTarget, color = "#00e5ff") {
  if (!fx) {
    return;
  }
  const lane = resolveLaneIndex(laneTarget);
  if (lane !== null) {
    fx.laneHighlights.push({
      lane,
      color,
      elapsed: 0,
      duration: 0.38,
    });
  }
}

/**
 * Emits celebratory particles when a prediction succeeds.
 * @param {object} fx Visual effects state.
 * @param {object} player Player object.
 * @param {object} [trackConfig] Track configuration.
 */
export function emitPredictionSuccessParticles(
  fx,
  player,
  trackConfig = createTrackConfig()
) {
  if (!fx || !player) {
    return;
  }
  const cx = player.centerX ?? player.x + player.width / 2;
  const cy = player.y + player.height / 2;
  const colors = ["#00ff9d", "#00e5ff", "#f1f5ff"];

  emitLaneHighlight(fx, player.currentLane, "#00ff9d");

  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI * 2 * i) / 12;
    const speed = 75 + (i % 3) * 35;
    fx.particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 40,
      radius: 3 + (i % 2),
      color: colors[i % colors.length],
      elapsed: 0,
      duration: 0.55,
    });
  }
  return trackConfig;
}

/**
 * Emits collision impact shockwave particles and camera shake.
 * @param {object} fx Visual effects state.
 * @param {object} player Player object.
 */
export function emitCollisionFeedback(fx, player) {
  if (!fx) {
    return;
  }
  fx.shakeDuration = 0.35;
  fx.shakeTime = 0.35;
  fx.shakeIntensity = 7;

  if (!player) {
    return;
  }
  const cx = player.centerX ?? player.x + player.width / 2;
  const cy = player.y + player.height / 2;
  const colors = ["#ff3366", "#ffbe0b", "#ffffff"];

  for (let i = 0; i < 14; i += 1) {
    const angle = (Math.PI * 2 * i) / 14;
    const speed = 95 + (i % 4) * 35;
    fx.particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 3.5 + (i % 2),
      color: colors[i % colors.length],
      elapsed: 0,
      duration: 0.5,
    });
  }
}

/**
 * Emits a level transition banner animation on the track.
 * @param {object} fx Visual effects state.
 * @param {number} levelNumber Level number.
 * @param {string} title Level title.
 */
export function emitLevelTransition(fx, levelNumber, title) {
  if (!fx) {
    return;
  }
  fx.transitionBanner = {
    text: `LEVEL ${levelNumber}`,
    subtitle: title || `Level ${levelNumber}`,
    elapsed: 0,
    duration: 1.8,
  };
}

/**
 * Emits celebratory confetti particles for Level 5 championship victory.
 * @param {object} fx Visual effects state.
 * @param {number} [width=480] Canvas width.
 * @param {number} [height=640] Canvas height.
 */
export function emitVictoryEffects(fx, width = 480, height = 640) {
  if (!fx) {
    return;
  }
  const colors = ["#ffbe0b", "#00ff9d", "#00e5ff", "#ff2a85"];
  for (let i = 0; i < 24; i += 1) {
    fx.confetti.push({
      x: ((i + 0.5) / 24) * width,
      y: height * 0.2 + (i % 4) * 20,
      vx: ((i % 5) - 2) * 28,
      vy: 70 + (i % 4) * 35,
      size: 6 + (i % 3) * 2,
      color: colors[i % colors.length],
      elapsed: 0,
      duration: 2.2,
    });
  }
}

// Compact expired effects in place to avoid per-frame array allocations
function compactTimedList(items, deltaSeconds, advanceMotion = false) {
  let writeIdx = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    item.elapsed += deltaSeconds;
    if (item.elapsed < item.duration) {
      if (advanceMotion) {
        item.x += item.vx * deltaSeconds;
        item.y += item.vy * deltaSeconds;
      }
      items[writeIdx] = item;
      writeIdx += 1;
    }
  }
  items.length = writeIdx;
}

/**
 * Advances all visual effects and drops expired elements in place without per-frame allocations.
 * @param {object} fx Visual effects state.
 * @param {number} deltaSeconds Elapsed frame time in seconds.
 */
export function stepVisualEffects(fx, deltaSeconds) {
  if (!fx || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return;
  }

  fx.shakeTime = Math.max(0, fx.shakeTime - deltaSeconds);

  compactTimedList(fx.flashes, deltaSeconds);
  compactTimedList(fx.laneHighlights, deltaSeconds);
  compactTimedList(fx.particles, deltaSeconds, true);
  compactTimedList(fx.confetti, deltaSeconds, true);

  if (fx.transitionBanner) {
    fx.transitionBanner.elapsed += deltaSeconds;
    if (fx.transitionBanner.elapsed >= fx.transitionBanner.duration) {
      fx.transitionBanner = null;
    }
  }
}

/**
 * Computes damped camera shake offset during collision feedback.
 * @param {object} fx Visual effects state.
 * @param {number} [clock=0] Visual animation clock.
 * @returns {{ x: number, y: number }}
 */
export function computeShakeOffset(fx, clock = 0) {
  if (!fx || fx.shakeTime <= 0 || fx.shakeDuration <= 0) {
    return { x: 0, y: 0 };
  }
  const ratio = fx.shakeTime / fx.shakeDuration;
  const mag = fx.shakeIntensity * ratio;
  return {
    x: Math.sin(clock * 65 + 0.7) * mag,
    y: Math.cos(clock * 78 + 1.3) * mag * 0.7,
  };
}

/**
 * Renders subtle road movement speed lines along the outer track edges.
 * @param {CanvasRenderingContext2D|object} ctx 2D context.
 * @param {object} layout Track layout.
 * @param {number} [scrollOffset=0] Scroll offset.
 * @param {number} [speedRatio=1] Relative speed multiplier.
 * @param {{ effectsEnabled?: boolean }} [options] Render options.
 */
export function renderRoadSpeedLines(
  ctx,
  layout,
  scrollOffset = 0,
  speedRatio = 1,
  { effectsEnabled = true } = {}
) {
  if (!ctx || !layout || !effectsEnabled) {
    return;
  }

  const lineCount = 6;
  const step = layout.height / lineCount;
  const lineHeight = 16 + Math.min(24, speedRatio * 10);

  ctx.save();
  ctx.fillStyle = "rgba(244, 247, 255, 0.16)";
  for (let i = -1; i <= lineCount; i += 1) {
    const y = (i * step + scrollOffset * 1.4) % (layout.height + step);
    ctx.fillRect(layout.roadX + 6, y, 2, lineHeight);
    ctx.fillRect(layout.roadX + layout.roadWidth - 8, y + step * 0.5, 2, lineHeight);
  }
  ctx.restore();
}

/**
 * Renders all active Phase 17 visual effects onto the Canvas.
 * @param {CanvasRenderingContext2D|object} ctx 2D context.
 * @param {object} fx Visual effects state.
 * @param {object} [layout] Track layout.
 * @param {{ effectsEnabled?: boolean }} [options] Render options.
 */
export function renderVisualEffects(
  ctx,
  fx,
  layout = createTrackConfig(),
  { effectsEnabled = true } = {}
) {
  if (!ctx || !fx || !effectsEnabled) {
    return;
  }

  ctx.save();

  // 1. Lane highlight effects
  for (const hl of fx.laneHighlights) {
    const lane = getLaneCoordinates(hl.lane, layout);
    const alpha = Math.max(0, 1 - hl.elapsed / hl.duration) * 0.24;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = hl.color;
    ctx.fillRect(lane.x + 2, 0, lane.width - 4, layout.height);
  }

  // 2. Warning flashes
  for (const flash of fx.flashes) {
    const lane = getLaneCoordinates(flash.lane, layout);
    const alpha = Math.max(0, 1 - flash.elapsed / flash.duration) * 0.35;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = flash.color;
    ctx.fillRect(lane.x, 0, lane.width, 130);
  }

  // 3. Success & collision particles
  for (const p of fx.particles) {
    const alpha = Math.max(0, 1 - p.elapsed / p.duration);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    if (typeof ctx.arc === "function" && typeof ctx.fill === "function") {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2);
    }
  }

  // 4. Victory confetti
  for (const c of fx.confetti) {
    const alpha = Math.max(0, 1 - c.elapsed / c.duration);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = c.color;
    ctx.fillRect(c.x, c.y, c.size, c.size * 0.6);
  }

  // 5. Level transition banner
  if (fx.transitionBanner) {
    const banner = fx.transitionBanner;
    const progress = banner.elapsed / banner.duration;
    const alpha = progress < 0.2 ? progress / 0.2 : Math.max(0, 1 - (progress - 0.2) / 0.8);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(9, 13, 22, 0.88)";
    ctx.fillRect(layout.roadX + 12, layout.height * 0.42 - 34, layout.roadWidth - 24, 68);
    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = 2;
    if (typeof ctx.strokeRect === "function") {
      ctx.strokeRect(layout.roadX + 12, layout.height * 0.42 - 34, layout.roadWidth - 24, 68);
    }
    if (typeof ctx.fillText === "function") {
      ctx.fillStyle = "#00e5ff";
      ctx.font = "bold 20px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(banner.text, layout.width / 2, layout.height * 0.42 - 8);
      ctx.fillStyle = "#f1f5ff";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText(banner.subtitle, layout.width / 2, layout.height * 0.42 + 16);
    }
  }

  ctx.restore();
}
