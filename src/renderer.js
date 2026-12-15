import { CANVAS_HEIGHT, CANVAS_WIDTH } from "./canvas.js";
import { createTrackConfig } from "./lanes.js";
import { renderObstacles } from "./obstacles.js";
import { renderPlayerCar } from "./player.js";
import { renderPredictionFeedback } from "./prediction.js";
import { renderWarningIndicators } from "./warnings.js";
import {
  computeShakeOffset,
  renderRoadSpeedLines,
  renderVisualEffects,
} from "./effects.js";

export const SCROLL_CYCLE_PX = 120;
export const DEFAULT_SCROLL_SPEED = 220;

export const ENVIRONMENT_THEME = {
  vergeBg: "#060b16",
  vergeBgBottom: "#0a1324",
  vergeAccent: "#0e1b30",
  vergeGrid: "rgba(56, 189, 248, 0.16)",
  roadEdgeShade: "#121d36",
  roadAsphalt: "#1d2c4d",
  roadCenterSheen: "#263a66",
  kerbPrimary: "#ff477e",
  kerbSecondary: "#f8fafc",
  neonRail: "#22d3ee",
  laneMarking: "#f8fafc",
  pylonBody: "#1e3252",
  pylonLight: "#38bdf8",
  foliageOuter: "#0f5c58",
  foliageInner: "#14b8a6",
  glowRgbaCore: "rgba(34, 211, 238, 0.25)",
  glowRgbaMid: "rgba(56, 189, 248, 0.09)",
};

export const ROADSIDE_CAR_PALETTE = Object.freeze([
  { body: "#ff5a76", roof: "#ff8fa3", trim: "#10192b" },
  { body: "#22d3a6", roof: "#6ee7b7", trim: "#10192b" },
  { body: "#ffbe3b", roof: "#fde68a", trim: "#10192b" },
  { body: "#818cf8", roof: "#c7d2fe", trim: "#10192b" },
]);

export const TRAFFIC_CAR_PALETTE = Object.freeze({
  red: { name: "red", body: "#e63946", roof: "#ff6b78", trim: "#111827", accent: "#ffb3ba" },
  blue: { name: "blue", body: "#2563eb", roof: "#60a5fa", trim: "#0f172a", accent: "#bfdbfe" },
  yellow: { name: "yellow", body: "#eab308", roof: "#fde047", trim: "#1c1917", accent: "#fef9c3" },
  white: { name: "white", body: "#f1f5f9", roof: "#ffffff", trim: "#1e293b", accent: "#cbd5e1" },
  black: { name: "black", body: "#1e293b", roof: "#334155", trim: "#090d16", accent: "#94a3b8" },
});

const HIGHWAY_TRAFFIC_CARS = Object.freeze([
  { lane: 0, baseY: 160, relSpeed: -56, colorKey: "red" },
  { lane: 0, baseY: 860, relSpeed: -56, colorKey: "white" },
  { lane: 1, baseY: 220, relSpeed: 54, colorKey: "yellow" },
  { lane: 2, baseY: 320, relSpeed: 84, colorKey: "blue" },
  { lane: 2, baseY: 1020, relSpeed: 84, colorKey: "black" },
]);

export const FINAL_STAGE_THEME = {
  vergeBg: "#0b0716",
  vergeAccent: "#160d2b",
  vergeGrid: "rgba(255, 190, 11, 0.12)",
  roadEdgeShade: "#120c24",
  roadAsphalt: "#19132e",
  roadCenterSheen: "#261d45",
  kerbPrimary: "#ffbe0b",
  kerbSecondary: "#ff2a85",
  neonRail: "#ffbe0b",
  laneMarking: "#fff7e6",
  pylonBody: "#261c42",
  pylonLight: "#ffbe0b",
  foliageOuter: "#2d1238",
  foliageInner: "#4a1d5e",
  glowRgbaCore: "rgba(255, 190, 11, 0.28)",
  glowRgbaMid: "rgba(255, 42, 133, 0.1)",
};

/**
 * Computes the three-lane track geometry and designated gameplay area using the shared lane config.
 * @param {number} [width=CANVAS_WIDTH] Logical canvas width.
 * @param {number} [height=CANVAS_HEIGHT] Logical canvas height.
 * @returns {object} Track layout geometry.
 */
export function computeTrackLayout(width = CANVAS_WIDTH, height = CANVAS_HEIGHT) {
  return createTrackConfig({ width, height });
}

/**
 * Advances the environment scroll offset smoothly within the repeating cycle.
 * @param {number} currentOffset Current scroll offset in pixels.
 * @param {number} speedPxPerSec Scroll speed in pixels per second.
 * @param {number} deltaSeconds Elapsed time in seconds.
 * @param {number} [cycleLength=SCROLL_CYCLE_PX] Repeating pattern cycle length.
 * @returns {number} Wrapped offset in [0, cycleLength).
 */
export function advanceScrollOffset(
  currentOffset,
  speedPxPerSec,
  deltaSeconds,
  cycleLength = SCROLL_CYCLE_PX
) {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return ((currentOffset % cycleLength) + cycleLength) % cycleLength;
  }
  const next = currentOffset + speedPxPerSec * deltaSeconds;
  return ((next % cycleLength) + cycleLength) % cycleLength;
}

/**
 * Renders the left and right circuit verges and scrolling roadside scenery.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {number} [scrollOffset=0] Scroll offset in [0, SCROLL_CYCLE_PX).
 */
export function renderBackgroundScenery(
  ctx,
  layout,
  scrollOffset = 0,
  theme = ENVIRONMENT_THEME
) {
  const { width, height, roadX, roadWidth, kerbWidth, leftShoulderWidth, rightShoulderWidth } =
    layout;
  const rightStart = roadX + roadWidth;
  const step = SCROLL_CYCLE_PX;

  // Clean, higher-contrast dark circuit background gradient
  if (typeof ctx.createLinearGradient === "function" && theme.vergeBgBottom) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, theme.vergeBg);
    bgGrad.addColorStop(0.55, theme.vergeBgBottom);
    bgGrad.addColorStop(1, theme.vergeBg);
    ctx.fillStyle = bgGrad;
  } else {
    ctx.fillStyle = theme.vergeBg;
  }
  ctx.fillRect(0, 0, width, height);

  // Subtle recessed shoulder bands adjacent to kerbs
  ctx.fillStyle = theme.vergeAccent;
  ctx.fillRect(Math.max(0, roadX - kerbWidth - 16), 0, 16, height);
  ctx.fillRect(rightStart + kerbWidth, 0, 16, height);

  // Scrolling verge grid lines and roadside scenery (pylons + stylized top-down foliage)
  const leftCenter = Math.max(14, (leftShoulderWidth - kerbWidth) * 0.45);
  const rightCenter = Math.min(width - 14, rightStart + kerbWidth + (rightShoulderWidth - kerbWidth) * 0.55);

  for (let y = -step + scrollOffset; y < height + step; y += step) {
    // Faint verge distance markers
    ctx.fillStyle = theme.vergeGrid;
    ctx.fillRect(0, y, Math.max(0, roadX - kerbWidth), 2);
    ctx.fillRect(rightStart + kerbWidth, y, Math.max(0, width - (rightStart + kerbWidth)), 2);

    // Trackside light pylons
    ctx.fillStyle = theme.pylonBody;
    ctx.fillRect(leftCenter - 5, y + 10, 10, 18);
    ctx.fillRect(rightCenter - 5, y + 10, 10, 18);

    ctx.fillStyle = theme.pylonLight;
    ctx.fillRect(leftCenter - 3, y + 15, 6, 8);
    ctx.fillRect(rightCenter - 3, y + 15, 6, 8);

    // Stylized top-down roadside foliage clusters offset mid-cycle
    const bushY = y + step * 0.55;
    if (typeof ctx.arc === "function" && typeof ctx.fill === "function") {
      for (const cx of [leftCenter - 4, rightCenter + 4]) {
        ctx.fillStyle = theme.foliageOuter;
        ctx.beginPath();
        ctx.arc(cx, bushY, 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = theme.foliageInner;
        ctx.beginPath();
        ctx.arc(cx - 2, bushY - 2, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = theme.foliageOuter;
      ctx.fillRect(leftCenter - 12, bushY - 8, 16, 16);
      ctx.fillRect(rightCenter - 4, bushY - 8, 16, 16);
    }
  }
}

/**
 * Renders the central dark asphalt road surface.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 */
export function renderRoad(
  ctx,
  layout,
  theme = ENVIRONMENT_THEME,
  scrollOffset = 0
) {
  const { roadX, roadWidth, height } = layout;

  if (typeof ctx.createLinearGradient === "function") {
    const roadGrad = ctx.createLinearGradient(roadX, 0, roadX + roadWidth, 0);
    roadGrad.addColorStop(0, theme.roadEdgeShade);
    roadGrad.addColorStop(0.22, theme.roadAsphalt);
    roadGrad.addColorStop(0.5, theme.roadCenterSheen);
    roadGrad.addColorStop(0.78, theme.roadAsphalt);
    roadGrad.addColorStop(1, theme.roadEdgeShade);
    ctx.fillStyle = roadGrad;
  } else {
    ctx.fillStyle = theme.roadAsphalt;
  }

  ctx.fillRect(roadX, 0, roadWidth, height);

  // Subtle multi-lane highway wear tracks & directional chevrons inside each lane
  const { laneCount, laneWidth } = layout;
  if (laneCount && laneWidth) {
    ctx.fillStyle = "rgba(8, 13, 24, 0.22)";
    for (let i = 0; i < laneCount; i += 1) {
      const cx = roadX + i * laneWidth + laneWidth / 2;
      ctx.fillRect(cx - 19, 0, 9, height);
      ctx.fillRect(cx + 10, 0, 9, height);
    }

    ctx.strokeStyle = "rgba(248, 250, 252, 0.14)";
    ctx.lineWidth = 2;
    const arrowCycle = SCROLL_CYCLE_PX * 2;
    const arrowOffset = scrollOffset % arrowCycle;
    for (let i = 0; i < laneCount; i += 1) {
      const cx = roadX + i * laneWidth + laneWidth / 2;
      for (let y = -arrowCycle + arrowOffset; y < height + arrowCycle; y += arrowCycle) {
        ctx.beginPath();
        ctx.moveTo(cx - 10, y + 12);
        ctx.lineTo(cx, y);
        ctx.lineTo(cx + 10, y + 12);
        ctx.stroke();
      }
    }
  }
}

/**
 * Renders the left and right racing kerbs and glowing neon boundary rails.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {number} [scrollOffset=0] Scroll offset in [0, SCROLL_CYCLE_PX).
 */
export function renderRoadBoundaries(
  ctx,
  layout,
  scrollOffset = 0,
  theme = ENVIRONMENT_THEME
) {
  const { roadX, roadWidth, kerbWidth, height } = layout;
  const rightEdge = roadX + roadWidth;
  const segmentHeight = SCROLL_CYCLE_PX / 4; // 30px alternating kerb blocks

  for (let i = -4, y = -SCROLL_CYCLE_PX + scrollOffset; y < height + segmentHeight; i += 1, y += segmentHeight) {
    const isPrimary = Math.abs(i) % 2 === 0;
    ctx.fillStyle = isPrimary ? theme.kerbPrimary : theme.kerbSecondary;
    ctx.fillRect(roadX - kerbWidth, y, kerbWidth, segmentHeight + 0.5);
    ctx.fillRect(rightEdge, y, kerbWidth, segmentHeight + 0.5);
  }

  // Continuous highway road-edge white boundary lines inside the kerbs
  ctx.fillStyle = theme.laneMarking;
  ctx.fillRect(roadX + 4, 0, 3, height);
  ctx.fillRect(rightEdge - 7, 0, 3, height);

  // Crisp neon boundary rails separating road from kerbs
  ctx.strokeStyle = theme.neonRail;
  ctx.lineWidth = 3;
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(roadX, 0);
  ctx.lineTo(roadX, height);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(rightEdge, 0);
  ctx.lineTo(rightEdge, height);
  ctx.stroke();

  // Roadside highway guardrails & evenly spaced support posts clearly outside playable road
  const safeWidth = layout.width ?? CANVAS_WIDTH;
  const leftRailX = Math.max(4, roadX - kerbWidth - 11);
  const rightRailX = Math.min(safeWidth - 8, rightEdge + kerbWidth + 7);
  ctx.fillStyle = "#64748b";
  ctx.fillRect(leftRailX, 0, 4, height);
  ctx.fillRect(rightRailX, 0, 4, height);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(leftRailX + 1, 0, 1.5, height);
  ctx.fillRect(rightRailX + 1, 0, 1.5, height);

  const postStep = SCROLL_CYCLE_PX / 2;
  ctx.fillStyle = "#334155";
  for (let y = -postStep + (scrollOffset % postStep); y < height + postStep; y += postStep) {
    ctx.fillRect(leftRailX - 3, y, 4, 6);
    ctx.fillRect(rightRailX + 3, y, 4, 6);
  }
}

/**
 * Renders clearly visible white dashed lane markings dividing the three lanes.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {number} [scrollOffset=0] Scroll offset in [0, SCROLL_CYCLE_PX).
 */
export function renderLaneMarkings(
  ctx,
  layout,
  scrollOffset = 0,
  theme = ENVIRONMENT_THEME
) {
  const { roadX, laneCount, laneWidth, height } = layout;

  ctx.save();
  ctx.strokeStyle = theme.laneMarking;
  ctx.lineWidth = 3;
  ctx.setLineDash([32, 28]);
  if ("lineDashOffset" in ctx || typeof ctx.lineDashOffset === "number") {
    ctx.lineDashOffset = -scrollOffset;
  }

  for (let laneIndex = 1; laneIndex < laneCount; laneIndex += 1) {
    const dividerX = roadX + laneIndex * laneWidth;
    ctx.beginPath();
    ctx.moveTo(dividerX, -SCROLL_CYCLE_PX);
    ctx.lineTo(dividerX, height + SCROLL_CYCLE_PX);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders subtle arcade lighting effects across the track edges and overhead light pools.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {number} [scrollOffset=0] Scroll offset in [0, SCROLL_CYCLE_PX).
 */
function drawLightGlow(ctx, lx, ly, coreColor, midColor) {
  const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 58);
  glow.addColorStop(0, coreColor);
  glow.addColorStop(0.5, midColor);
  glow.addColorStop(1, "rgba(0, 229, 255, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(lx, ly, 58, 0, Math.PI * 2);
  ctx.fill();
}

export function renderLightingEffects(
  ctx,
  layout,
  scrollOffset = 0,
  theme = ENVIRONMENT_THEME
) {
  const { width, height, roadX, roadWidth, kerbWidth, leftShoulderWidth, rightShoulderWidth } =
    layout;
  const rightStart = roadX + roadWidth;
  const leftLightX = Math.max(14, (leftShoulderWidth - kerbWidth) * 0.45);
  const rightLightX = Math.min(width - 14, rightStart + kerbWidth + (rightShoulderWidth - kerbWidth) * 0.55);

  ctx.save();

  if (typeof ctx.createRadialGradient === "function" && typeof ctx.arc === "function") {
    const coreColor = theme.glowRgbaCore ?? "rgba(0, 229, 255, 0.24)";
    const midColor = theme.glowRgbaMid ?? "rgba(0, 229, 255, 0.08)";
    for (let y = -SCROLL_CYCLE_PX + scrollOffset; y < height + SCROLL_CYCLE_PX; y += SCROLL_CYCLE_PX) {
      const ly = y + 19;
      drawLightGlow(ctx, leftLightX, ly, coreColor, midColor);
      drawLightGlow(ctx, rightLightX, ly, coreColor, midColor);
    }
  } else {
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = theme.neonRail;
    ctx.fillRect(roadX, 0, 6, height);
    ctx.fillRect(rightStart - 6, 0, 6, height);
  }

  // Subtle top/bottom horizon vignette on the track
  if (typeof ctx.createLinearGradient === "function") {
    const horizonShade = ctx.createLinearGradient(0, 0, 0, height);
    horizonShade.addColorStop(0, "rgba(5, 8, 17, 0.36)");
    horizonShade.addColorStop(0.16, "rgba(5, 8, 17, 0)");
    horizonShade.addColorStop(0.86, "rgba(5, 8, 17, 0)");
    horizonShade.addColorStop(1, "rgba(5, 8, 17, 0.28)");
    ctx.fillStyle = horizonShade;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

let cachedLayoutWidth = 0;
let cachedLayoutHeight = 0;
let cachedRenderLayout = null;

function drawRoadsideCar(ctx, x, y, width, height, colors) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
  ctx.fillRect(x + 2, y + 3, width, height);

  // Tires
  ctx.fillStyle = "#080d17";
  ctx.fillRect(x - 2, y + 6, 3, 9);
  ctx.fillRect(x + width - 1, y + 6, 3, 9);
  ctx.fillRect(x - 2, y + height - 15, 3, 9);
  ctx.fillRect(x + width - 1, y + height - 15, 3, 9);

  // Car body & roof highlight
  ctx.fillStyle = colors.body;
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = colors.roof;
  ctx.fillRect(x + 4, y + 12, width - 8, height - 24);

  // Windshield & rear window
  ctx.fillStyle = colors.trim;
  ctx.fillRect(x + 4, y + 7, width - 8, 7);
  ctx.fillRect(x + 5, y + height - 13, width - 10, 6);

  // Soft headlights & taillights
  ctx.fillStyle = "#fff6cc";
  ctx.fillRect(x + 3, y + 1, 5, 3);
  ctx.fillRect(x + width - 8, y + 1, 5, 3);
  ctx.fillStyle = "#ff4d6d";
  ctx.fillRect(x + 3, y + height - 3, 5, 2);
  ctx.fillRect(x + width - 8, y + height - 3, 5, 2);
}

function drawRoadsideBarrier(ctx, x, y, width, height) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
  ctx.fillRect(x + 1, y + 2, width, height);

  // Compact striped safety barrier along shoulder edge
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = "#ff477e";
  ctx.fillRect(x, y + 4, width, 7);
  ctx.fillRect(x, y + 17, width, 7);

  // Small amber warning reflector tip
  ctx.fillStyle = "#ffbe0b";
  ctx.fillRect(x + 1, y, width - 2, 3);
}

/**
 * Renders colorful roadside cars and small, visible shoulder barriers outside the driving lanes.
 * Purely decorative and spaced cleanly so driving lanes remain completely clear.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {number} [scrollOffset=0] Scroll offset.
 * @param {number} [scrollSpeed=DEFAULT_SCROLL_SPEED] Road scroll speed.
 * @param {number} [animationTime=0] Elapsed visual time in seconds.
 */
export function renderRoadsideDecor(
  ctx,
  layout,
  scrollOffset = 0,
  scrollSpeed = DEFAULT_SCROLL_SPEED,
  animationTime = 0
) {
  if (!ctx || !layout) {
    return;
  }

  const { width, height, roadX, roadWidth, kerbWidth } = layout;
  const span = Math.max(760, height + 160);
  const travel = animationTime > 0 ? animationTime * scrollSpeed : scrollOffset;
  const wrapY = (baseY) => ((baseY + travel) % span) - 80;

  const carW = 22;
  const carH = 42;
  const leftCarX = Math.max(4, roadX - kerbWidth - carW - 24);
  const rightCarX = Math.min(width - carW - 4, roadX + roadWidth + kerbWidth + 24);

  const barrierW = 7;
  const barrierH = 24;
  const leftBarrierX = Math.max(2, roadX - kerbWidth - barrierW - 14);
  const rightBarrierX = Math.min(width - barrierW - 2, roadX + roadWidth + kerbWidth + 14);

  ctx.save();

  // Four well-spaced colorful roadside cars (two per shoulder)
  drawRoadsideCar(ctx, leftCarX, wrapY(95), carW, carH, ROADSIDE_CAR_PALETTE[0]);
  drawRoadsideCar(ctx, leftCarX, wrapY(475), carW, carH, ROADSIDE_CAR_PALETTE[2]);
  drawRoadsideCar(ctx, rightCarX, wrapY(255), carW, carH, ROADSIDE_CAR_PALETTE[1]);
  drawRoadsideCar(ctx, rightCarX, wrapY(615), carW, carH, ROADSIDE_CAR_PALETTE[3]);

  // Small, minimal, clearly visible roadside safety barriers
  drawRoadsideBarrier(ctx, leftBarrierX, wrapY(235), barrierW, barrierH);
  drawRoadsideBarrier(ctx, leftBarrierX, wrapY(600), barrierW, barrierH);
  drawRoadsideBarrier(ctx, rightBarrierX, wrapY(110), barrierW, barrierH);
  drawRoadsideBarrier(ctx, rightBarrierX, wrapY(465), barrierW, barrierH);

  ctx.restore();
}

function drawPolishedTrafficCar(ctx, x, y, width, height, palette) {
  // Ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.44)";
  if (typeof ctx.roundRect === "function" && typeof ctx.fill === "function") {
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 4, width, height, 8);
    ctx.fill();
  } else {
    ctx.fillRect(x + 2, y + 4, width, height);
  }

  // Wheels
  ctx.fillStyle = "#090d16";
  ctx.fillRect(x - 2, y + 8, 3, 11);
  ctx.fillRect(x + width - 1, y + 8, 3, 11);
  ctx.fillRect(x - 2, y + height - 19, 3, 11);
  ctx.fillRect(x + width - 1, y + height - 19, 3, 11);

  // Side mirrors
  ctx.fillStyle = palette.body;
  ctx.fillRect(x - 2, y + 19, 2, 4);
  ctx.fillRect(x + width, y + 19, 2, 4);

  // Main rounded car body
  ctx.fillStyle = palette.body;
  if (typeof ctx.roundRect === "function" && typeof ctx.fill === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 9);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, width, height);
  }

  // Hood highlight & sculpted cabin roof
  ctx.fillStyle = palette.accent;
  ctx.fillRect(x + 6, y + 4, width - 12, 8);
  ctx.fillStyle = palette.roof;
  if (typeof ctx.roundRect === "function" && typeof ctx.fill === "function") {
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 16, width - 8, height - 28, 5);
    ctx.fill();
  } else {
    ctx.fillRect(x + 4, y + 16, width - 8, height - 28);
  }

  // Front panoramic windshield & rear glass
  ctx.fillStyle = palette.trim;
  ctx.fillRect(x + 5, y + 12, width - 10, 9);
  ctx.fillRect(x + 6, y + height - 14, width - 12, 6);

  // Front headlights (facing upward direction of travel)
  ctx.fillStyle = "#fff6cc";
  ctx.fillRect(x + 3, y + 1, 6, 3);
  ctx.fillRect(x + width - 9, y + 1, 6, 3);

  // Rear red taillights
  ctx.fillStyle = "#ff2e55";
  ctx.fillRect(x + 3, y + height - 3, 6, 3);
  ctx.fillRect(x + width - 9, y + height - 3, 6, 3);
}

/**
 * Computes active moving traffic cars along the three highway lanes for both
 * rendering and collision detection, avoiding obstacles, top warnings, and 3-lane walls.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {object} [options] Traffic state options.
 * @returns {object[]} Array of positioned traffic cars.
 */
export function getVisibleTrafficCars(
  layout,
  {
    scrollOffset = 0,
    animationTime = 0,
    obstacles = [],
    warningIndicators = [],
    collidedKeys = null,
  } = {}
) {
  if (!layout || !Array.isArray(layout.lanes) || layout.lanes.length < 3) {
    return [];
  }

  const carW = 34;
  const carH = 60;
  const span = Math.max(1400, layout.height + 640);
  const candidates = [];

  for (let idx = 0; idx < HIGHWAY_TRAFFIC_CARS.length; idx += 1) {
    const spec = HIGHWAY_TRAFFIC_CARS[idx];
    const lane = layout.lanes[spec.lane];
    if (!lane) {
      continue;
    }

    const motion =
      animationTime > 0
        ? animationTime * spec.relSpeed
        : (spec.relSpeed >= 0 ? 1 : -1) * scrollOffset * 0.4;
    const rawShift = spec.baseY + motion;
    const cycleCount = Math.floor(rawShift / span);
    const rawY = ((rawShift % span) + span) % span;
    const y = rawY - 120;
    const x = lane.centerX - carW / 2;
    const passKey = `${idx}-${cycleCount}`;

    if (y + carH < -10 || y > layout.height + 10) {
      continue;
    }
    if (collidedKeys && collidedKeys.has(passKey)) {
      continue;
    }

    // Keep clear of visible gameplay obstacles in the same lane
    let blocked = false;
    if (Array.isArray(obstacles)) {
      for (const obs of obstacles) {
        if (obs && obs.visible && obs.lane === spec.lane) {
          if (y < obs.y + obs.height + 44 && y + carH > obs.y - 44) {
            if (collidedKeys && y + carH > layout.height - 320) {
              collidedKeys.add(passKey);
            }
            blocked = true;
            break;
          }
        }
      }
    }

    // Keep top telegraph zone clear under active lane warnings
    if (!blocked && Array.isArray(warningIndicators) && y < 165) {
      for (const warn of warningIndicators) {
        const lanes = warn?.targetLanes ?? (warn?.targetLane !== undefined ? [warn.targetLane] : []);
        if (lanes.includes(spec.lane)) {
          blocked = true;
          break;
        }
      }
    }

    if (!blocked) {
      candidates.push({
        id: `traffic-${idx}`,
        passKey,
        lane: spec.lane,
        x,
        y,
        width: carW,
        height: carH,
        colorKey: spec.colorKey,
        palette: TRAFFIC_CAR_PALETTE[spec.colorKey] ?? TRAFFIC_CAR_PALETTE.blue,
      });
    }
  }

  // Never allow ambient traffic + active hazards/warnings to block all 3 lanes in the bottom drive zone
  const zoneTop = layout.height - 320;
  const hazardBlockedLanes = new Set();
  for (const warn of warningIndicators || []) {
    for (const l of warn?.targetLanes ?? (warn?.targetLane !== undefined ? [warn.targetLane] : [])) {
      hazardBlockedLanes.add(l);
    }
  }
  for (const obs of obstacles || []) {
    if (obs && obs.visible && obs.y < layout.height - 30) {
      hazardBlockedLanes.add(obs.lane);
    }
  }

  const occupiedBottomLanes = new Set(hazardBlockedLanes);
  const result = [];
  for (const car of candidates) {
    const inBottomZone = car.y + car.height > zoneTop;
    if (inBottomZone) {
      // Reserve at least 1 open lane if the other 2 lanes are already occupied
      if (occupiedBottomLanes.size >= 2 && !occupiedBottomLanes.has(car.lane)) {
        if (collidedKeys) {
          collidedKeys.add(car.passKey);
        }
        continue;
      }
      occupiedBottomLanes.add(car.lane);
    }
    result.push(car);
  }

  return result;
}

/**
 * Renders colorful moving ambient traffic travelling along the highway lanes.
 * Cars stay centered in their respective lanes and maintain safe spacing.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} layout Track layout from computeTrackLayout.
 * @param {object} [options] Traffic rendering options.
 */
export function renderMovingTrafficCars(
  ctx,
  layout,
  {
    scrollOffset = 0,
    animationTime = 0,
    obstacles = [],
    warningIndicators = [],
    trafficCars = null,
    collidedKeys = null,
  } = {}
) {
  if (!ctx || !layout || !Array.isArray(layout.lanes) || layout.lanes.length < 3) {
    return;
  }

  const cars = Array.isArray(trafficCars)
    ? trafficCars
    : getVisibleTrafficCars(layout, {
        scrollOffset,
        animationTime,
        obstacles,
        warningIndicators,
        collidedKeys,
      });

  if (cars.length === 0) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = 0.94;
  for (const car of cars) {
    drawPolishedTrafficCar(ctx, car.x, car.y, car.width, car.height, car.palette);
  }
  ctx.restore();
}

function getRenderLayout(width, height) {
  if (!cachedRenderLayout || cachedLayoutWidth !== width || cachedLayoutHeight !== height) {
    cachedLayoutWidth = width;
    cachedLayoutHeight = height;
    cachedRenderLayout = computeTrackLayout(width, height);
  }
  return cachedRenderLayout;
}

/**
 * Renders the complete Phase 2 top-down 2D racing environment.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} [options] Rendering options.
 * @param {number} [options.width=CANVAS_WIDTH] Logical canvas width.
 * @param {number} [options.height=CANVAS_HEIGHT] Logical canvas height.
 * @param {number} [options.scrollOffset=0] Current scroll offset in [0, SCROLL_CYCLE_PX).
 * @returns {object} Computed track layout.
 */
export function renderRacingEnvironment(
  ctx,
  {
    width = CANVAS_WIDTH,
    height = CANVAS_HEIGHT,
    scrollOffset = 0,
    scrollSpeed = DEFAULT_SCROLL_SPEED,
    player = null,
    warningIndicators = [],
    obstacles = [],
    trafficCars = null,
    feedbackEffects = [],
    visualEffects = null,
    effectsEnabled = true,
    animationTime = 0,
    environmentMode = "standard",
  } = {}
) {
  const layout = getRenderLayout(width, height);
  const theme = environmentMode === "final" ? FINAL_STAGE_THEME : ENVIRONMENT_THEME;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (effectsEnabled && visualEffects && typeof ctx.translate === "function") {
    const shake = computeShakeOffset(visualEffects, animationTime);
    if (shake.x !== 0 || shake.y !== 0) {
      ctx.translate(shake.x, shake.y);
    }
  }

  renderBackgroundScenery(ctx, layout, scrollOffset, theme);
  renderRoad(ctx, layout, theme, scrollOffset);
  renderRoadBoundaries(ctx, layout, scrollOffset, theme);
  renderRoadsideDecor(ctx, layout, scrollOffset, scrollSpeed, animationTime);
  renderLaneMarkings(ctx, layout, scrollOffset, theme);
  renderMovingTrafficCars(ctx, layout, {
    scrollOffset,
    animationTime,
    obstacles,
    warningIndicators,
    trafficCars,
  });
  renderRoadSpeedLines(ctx, layout, scrollOffset, scrollSpeed / DEFAULT_SCROLL_SPEED, {
    effectsEnabled,
  });
  renderLightingEffects(ctx, layout, scrollOffset, theme);
  if (obstacles && obstacles.length > 0) {
    renderObstacles(ctx, obstacles);
  }
  if (warningIndicators && warningIndicators.length > 0) {
    renderWarningIndicators(ctx, warningIndicators, layout, animationTime);
  }
  if (player) {
    renderPlayerCar(ctx, player, animationTime);
  }
  if (feedbackEffects && feedbackEffects.length > 0) {
    renderPredictionFeedback(ctx, feedbackEffects, layout);
  }
  if (visualEffects) {
    renderVisualEffects(ctx, visualEffects, layout, { effectsEnabled });
  }
  ctx.restore();

  return layout;
}
