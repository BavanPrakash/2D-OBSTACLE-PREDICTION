import { createTrackConfig, getLaneCoordinates, resolveLaneIndex } from "./lanes.js";

export const WARNING_TYPES = Object.freeze({
  LEFT_LANE: "left-lane",
  CENTER_LANE: "center-lane",
  RIGHT_LANE: "right-lane",
  MULTI_LANE: "multi-lane",
  SPECIAL_HAZARD: "special-hazard",
});

// Default countdown duration (in seconds) before a hidden obstacle reveals
export const DEFAULT_WARNING_DURATION = 1.5;

const SINGLE_LANE_TYPE_BY_INDEX = [
  WARNING_TYPES.LEFT_LANE,
  WARNING_TYPES.CENTER_LANE,
  WARNING_TYPES.RIGHT_LANE,
];

const VALID_WARNING_TYPE_SET = new Set(Object.values(WARNING_TYPES));

export const WARNING_STYLE_MAP = Object.freeze({
  [WARNING_TYPES.LEFT_LANE]: {
    accent: "#ffbe0b",
    glowRgba: "rgba(255, 190, 11, 0.16)",
    badgeBg: "rgba(18, 15, 6, 0.94)",
    chevronCount: 1,
    shape: "triangle",
    symbol: "!",
    label: "WARN",
  },
  [WARNING_TYPES.CENTER_LANE]: {
    accent: "#ffbe0b",
    glowRgba: "rgba(255, 190, 11, 0.16)",
    badgeBg: "rgba(18, 15, 6, 0.94)",
    chevronCount: 1,
    shape: "triangle",
    symbol: "!",
    label: "WARN",
  },
  [WARNING_TYPES.RIGHT_LANE]: {
    accent: "#ffbe0b",
    glowRgba: "rgba(255, 190, 11, 0.16)",
    badgeBg: "rgba(18, 15, 6, 0.94)",
    chevronCount: 1,
    shape: "triangle",
    symbol: "!",
    label: "WARN",
  },
  [WARNING_TYPES.MULTI_LANE]: {
    accent: "#ff7a1a",
    glowRgba: "rgba(255, 122, 26, 0.2)",
    badgeBg: "rgba(26, 11, 6, 0.94)",
    chevronCount: 2,
    shape: "diamond",
    symbol: "!!",
    label: "MULTI",
  },
  [WARNING_TYPES.SPECIAL_HAZARD]: {
    accent: "#ff2a85",
    glowRgba: "rgba(255, 42, 133, 0.24)",
    badgeBg: "rgba(30, 6, 20, 0.96)",
    chevronCount: 3,
    shape: "octagon",
    symbol: "!",
    label: "SPECIAL",
  },
});

let nextWarningSequence = 1;

function normalizeTargetLanes(targetLane, targetLanes) {
  const rawList = Array.isArray(targetLanes)
    ? targetLanes
    : Array.isArray(targetLane)
      ? targetLane
      : targetLane !== undefined && targetLane !== null
        ? [targetLane]
        : [];

  if (rawList.length === 0) {
    throw new RangeError("At least one valid target lane is required for a warning indicator.");
  }

  const resolved = [];
  const seen = new Set();

  for (const item of rawList) {
    const idx = resolveLaneIndex(item);
    if (idx === null) {
      throw new RangeError(`Invalid target lane for warning indicator: ${String(item)}`);
    }
    if (!seen.has(idx)) {
      seen.add(idx);
      resolved.push(idx);
    }
  }

  return resolved;
}

/**
 * Creates a reusable warning indicator linked to a future hazard and one or more lanes.
 * @param {object} [options] Warning configuration options.
 * @returns {object} Warning indicator object.
 */
export function createWarningIndicator({
  id,
  targetLane,
  targetLanes,
  type,
  createdAt = 0,
  duration = DEFAULT_WARNING_DURATION,
  hazardId,
  trackConfig = createTrackConfig(),
  y = 84,
} = {}) {
  const lanes = normalizeTargetLanes(targetLane, targetLanes);

  if (!Number.isFinite(duration) || duration <= 0) {
    throw new RangeError(`Warning duration must be a positive number; received ${String(duration)}`);
  }

  const resolvedType =
    type ?? (lanes.length > 1 ? WARNING_TYPES.MULTI_LANE : SINGLE_LANE_TYPE_BY_INDEX[lanes[0]]);

  if (!VALID_WARNING_TYPE_SET.has(resolvedType)) {
    throw new Error(`Invalid warning type: ${String(resolvedType)}`);
  }

  const seq = nextWarningSequence++;
  const resolvedId = id ?? `warn-${seq}`;
  const resolvedHazardId = hazardId ?? `hazard-${seq}`;
  const safeCreatedAt = Number.isFinite(createdAt) ? createdAt : 0;

  const laneCoords = lanes.map((laneIndex) => getLaneCoordinates(laneIndex, trackConfig));

  return {
    id: resolvedId,
    targetLane: lanes.length === 1 ? lanes[0] : [...lanes],
    targetLanes: [...lanes],
    type: resolvedType,
    createdAt: safeCreatedAt,
    duration,
    elapsed: 0,
    remaining: duration,
    progress: 0,
    expired: false,
    active: true,
    hazardId: resolvedHazardId,
    y,
    x: laneCoords[0].centerX,
    laneBounds: laneCoords.map((lane) => ({
      index: lane.index,
      x: lane.x,
      centerX: lane.centerX,
      width: lane.width,
    })),
  };
}

/**
 * Returns the array of numeric lane indices targeted by a warning indicator.
 * @param {object} warning Warning indicator object.
 * @returns {number[]}
 */
export function getWarningLanes(warning) {
  if (!warning || typeof warning !== "object") {
    return [];
  }
  if (Array.isArray(warning.targetLanes)) {
    return warning.targetLanes;
  }
  const idx = resolveLaneIndex(warning.targetLane);
  return idx === null ? [] : [idx];
}

/**
 * Advances a single warning timer immutably by deltaSeconds.
 * @param {object} warning Warning indicator object.
 * @param {number} deltaSeconds Elapsed frame time in seconds.
 * @returns {object} Updated warning indicator object.
 */
export function stepWarningIndicator(warning, deltaSeconds) {
  if (!warning) {
    return warning;
  }

  const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  const elapsed = Math.min(warning.duration, (warning.elapsed || 0) + dt);
  const remaining = Math.max(0, warning.duration - elapsed);
  const progress = Math.min(1, elapsed / warning.duration);
  const expired = remaining <= 0;

  return {
    ...warning,
    elapsed,
    remaining,
    progress,
    expired,
    active: !expired,
  };
}

/**
 * Updates all warning indicators and separates active warnings from expired ones.
 * @param {object[]} warnings Array of warning indicator objects.
 * @param {number} deltaSeconds Elapsed frame time in seconds.
 * @returns {{ active: object[], expired: object[] }}
 */
export function updateWarningIndicators(warnings, deltaSeconds) {
  const active = [];
  const expired = [];

  for (const warning of warnings || []) {
    const updated = stepWarningIndicator(warning, deltaSeconds);
    if (updated.expired) {
      expired.push(updated);
    } else {
      active.push(updated);
    }
  }

  return { active, expired };
}

/**
 * Finds the warning indicator associated with a future hazard identifier.
 * @param {object[]} warnings Warning indicators list.
 * @param {string} hazardId Future hazard ID.
 * @returns {object|null}
 */
export function findWarningByHazardId(warnings, hazardId) {
  if (!hazardId || !Array.isArray(warnings)) {
    return null;
  }
  return warnings.find((warning) => warning.hazardId === hazardId) ?? null;
}

/**
 * Returns all warnings currently targeting the specified lane.
 * @param {object[]} warnings Warning indicators list.
 * @param {number|string} laneOrId Lane index or name.
 * @returns {object[]}
 */
export function getWarningsForLane(warnings, laneOrId) {
  const targetIndex = resolveLaneIndex(laneOrId);
  if (targetIndex === null || !Array.isArray(warnings)) {
    return [];
  }
  return warnings.filter((warning) => getWarningLanes(warning).includes(targetIndex));
}

/**
 * Verifies whether a warning matches a hazard's ID and lane placement.
 * @param {object} warning Warning indicator object.
 * @param {object} hazard Future hazard object with id and lane.
 * @returns {boolean}
 */
export function doesWarningMatchHazard(warning, hazard) {
  if (!warning || !hazard) {
    return false;
  }
  const hazardKey = hazard.hazardId ?? hazard.id;
  if (warning.hazardId !== hazardKey) {
    return false;
  }
  const hazardLane = resolveLaneIndex(hazard.lane);
  return hazardLane !== null && getWarningLanes(warning).includes(hazardLane);
}

/**
 * Computes flashing pulse, arrow motion, and countdown ring values for rendering.
 * @param {object} warning Warning indicator object.
 * @param {number} [timeSeconds=0] Visual animation clock in seconds.
 * @returns {{ flashAlpha: number, arrowOffsetY: number, countdownRatio: number, countdownArcAngle: number }}
 */
export function computeWarningAnimationState(warning, timeSeconds = 0) {
  const t = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  const countdownRatio =
    warning && warning.duration > 0
      ? Math.max(0, 1 - (warning.elapsed || 0) / warning.duration)
      : 1;

  // Urgency speeds up pulse as remaining countdown approaches zero
  const urgencyFactor = 1 + (1 - countdownRatio) * 1.4;
  const pulse = 0.5 + 0.5 * Math.sin(t * 9 * urgencyFactor);

  return {
    flashAlpha: 0.45 + pulse * 0.55,
    arrowOffsetY: Math.sin(t * 10) * 5,
    countdownRatio,
    countdownArcAngle: countdownRatio * Math.PI * 2,
  };
}

function drawChevronArrow(ctx, cx, y, halfWidth, height, strokeStyle, lineWidth) {
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(cx - halfWidth, y);
  ctx.lineTo(cx, y + height);
  ctx.lineTo(cx + halfWidth, y);
  ctx.stroke();
}

/**
 * Renders a single warning indicator (lane highlight, countdown, warning triangle, flashing arrows).
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} warning Warning indicator object.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @param {number} [animationTime=0] Elapsed visual time in seconds.
 */
export function renderWarningIndicator(
  ctx,
  warning,
  trackConfig = createTrackConfig(),
  animationTime = 0
) {
  if (!ctx || !warning || warning.expired) {
    return;
  }

  const lanes = getWarningLanes(warning);
  if (lanes.length === 0) {
    return;
  }

  const style = WARNING_STYLE_MAP[warning.type] ?? WARNING_STYLE_MAP[WARNING_TYPES.CENTER_LANE];
  const anim = computeWarningAnimationState(warning, animationTime);
  const badgeY = Number.isFinite(warning.y) ? warning.y : 84;

  ctx.save();

  for (const laneIndex of lanes) {
    const lane = getLaneCoordinates(laneIndex, trackConfig);
    const cx = lane.centerX;

    // 1. Colored lane highlight + high-contrast lane edge markers
    ctx.fillStyle = style.glowRgba;
    ctx.globalAlpha = 0.48 + anim.flashAlpha * 0.35;
    ctx.fillRect(lane.x + 2, 0, lane.width - 4, trackConfig.height);
    ctx.fillRect(lane.x + 2, 0, lane.width - 4, 165);

    if (style.shape === "diamond" || style.shape === "octagon") {
      ctx.strokeStyle = style.accent;
      ctx.lineWidth = style.shape === "octagon" ? 3 : 2;
      ctx.setLineDash(style.shape === "diamond" ? [10, 8] : [14, 6]);
      ctx.beginPath();
      ctx.moveTo(lane.x + 4, 0);
      ctx.lineTo(lane.x + 4, 190);
      ctx.moveTo(lane.x + lane.width - 4, 0);
      ctx.lineTo(lane.x + lane.width - 4, 190);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. High-contrast dark backing + countdown ring
    ctx.globalAlpha = 0.96;
    if (typeof ctx.arc === "function" && typeof ctx.fill === "function") {
      ctx.fillStyle = style.badgeBg;
      ctx.beginPath();
      ctx.arc(cx, badgeY, 28, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#060a12";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, badgeY, 30, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = style.accent;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(
        cx,
        badgeY,
        30,
        -Math.PI / 2,
        -Math.PI / 2 + anim.countdownArcAngle
      );
      ctx.stroke();

      if (style.shape === "octagon") {
        ctx.strokeStyle = style.accent;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, badgeY, 35, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = style.accent;
      ctx.fillRect(cx - 24, badgeY + 26, 48 * anim.countdownRatio, 4);
    }

    // 3. Distinct Warning Shape + high-contrast symbol + accessibility tag
    ctx.globalAlpha = anim.flashAlpha;
    ctx.fillStyle = style.accent;
    ctx.strokeStyle = style.accent;
    ctx.lineWidth = 2.5;

    if (style.shape === "diamond") {
      ctx.beginPath();
      ctx.moveTo(cx, badgeY - 19);
      ctx.lineTo(cx + 18, badgeY);
      ctx.lineTo(cx, badgeY + 19);
      ctx.lineTo(cx - 18, badgeY);
    } else if (style.shape === "octagon") {
      ctx.beginPath();
      ctx.moveTo(cx - 10, badgeY - 17);
      ctx.lineTo(cx + 10, badgeY - 17);
      ctx.lineTo(cx + 18, badgeY - 7);
      ctx.lineTo(cx + 18, badgeY + 7);
      ctx.lineTo(cx + 10, badgeY + 17);
      ctx.lineTo(cx - 10, badgeY + 17);
      ctx.lineTo(cx - 18, badgeY + 7);
      ctx.lineTo(cx - 18, badgeY - 7);
    } else {
      const triTopY = badgeY - 16;
      const triBottomY = badgeY + 13;
      const triHalfW = 17;
      ctx.beginPath();
      ctx.moveTo(cx, triTopY);
      ctx.lineTo(cx + triHalfW, triBottomY);
      ctx.lineTo(cx - triHalfW, triBottomY);
    }
    if (typeof ctx.closePath === "function") {
      ctx.closePath();
    }
    if (typeof ctx.fill === "function") {
      ctx.fill();
    }
    ctx.stroke();

    if (typeof ctx.fillText === "function") {
      ctx.fillStyle = "#090d16";
      ctx.font = "bold 17px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(style.symbol ?? "!", cx, badgeY + 2);

      if (style.label && style.shape !== "triangle") {
        ctx.fillStyle = style.badgeBg;
        ctx.fillRect(cx - 26, badgeY - 47, 52, 13);
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(style.label, cx, badgeY - 40);
      }
    }

    // 4. Flashing downward chevron arrow(s) indicating incoming hazard lane
    for (let i = 0; i < style.chevronCount; i += 1) {
      const arrowY = badgeY + 34 + i * 11 + anim.arrowOffsetY;
      drawChevronArrow(ctx, cx, arrowY, 13, 8, style.accent, 3.2);
    }
  }

  // Optional multi-lane link bar when multiple lanes are threatened simultaneously
  if (lanes.length > 1) {
    const firstLane = getLaneCoordinates(lanes[0], trackConfig);
    const lastLane = getLaneCoordinates(lanes[lanes.length - 1], trackConfig);
    const startX = Math.min(firstLane.centerX, lastLane.centerX);
    const endX = Math.max(firstLane.centerX, lastLane.centerX);
    ctx.globalAlpha = anim.flashAlpha * 0.85;
    ctx.strokeStyle = style.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(startX, badgeY - 36);
    ctx.lineTo(endX, badgeY - 36);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders all active warning indicators onto the 2D canvas.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object[]} warnings Array of warning indicators.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @param {number} [animationTime=0] Elapsed visual time in seconds.
 */
export function renderWarningIndicators(
  ctx,
  warnings,
  trackConfig = createTrackConfig(),
  animationTime = 0
) {
  if (!ctx || !Array.isArray(warnings) || warnings.length === 0) {
    return;
  }

  for (const warning of warnings) {
    renderWarningIndicator(ctx, warning, trackConfig, animationTime);
  }
}
