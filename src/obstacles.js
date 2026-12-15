import {
  LANE_COUNT,
  createTrackConfig,
  positionObjectInLane,
  resolveLaneIndex,
} from "./lanes.js";
import {
  DEFAULT_WARNING_DURATION,
  WARNING_TYPES,
  createWarningIndicator,
  getWarningLanes,
  updateWarningIndicators,
} from "./warnings.js";

// Supported hazard types spawned after warning countdowns complete
export const OBSTACLE_TYPES = Object.freeze({
  ROAD_BARRIER: "road-barrier",
  TRAFFIC_CONE: "traffic-cone",
  ROADBLOCK: "roadblock",
  DAMAGED_ROAD: "damaged-road",
  MOVING_OBSTACLE: "moving-obstacle",
});

export const OBSTACLE_SPECS = Object.freeze({
  [OBSTACLE_TYPES.ROAD_BARRIER]: {
    width: 78,
    height: 26,
    speed: 220,
    specialWarning: false,
  },
  [OBSTACLE_TYPES.TRAFFIC_CONE]: {
    width: 34,
    height: 34,
    speed: 220,
    specialWarning: false,
  },
  [OBSTACLE_TYPES.ROADBLOCK]: {
    width: 84,
    height: 42,
    speed: 220,
    specialWarning: false,
  },
  [OBSTACLE_TYPES.DAMAGED_ROAD]: {
    width: 76,
    height: 54,
    speed: 220,
    specialWarning: false,
  },
  [OBSTACLE_TYPES.MOVING_OBSTACLE]: {
    width: 46,
    height: 76,
    speed: 300,
    specialWarning: true,
  },
});

export const DEFAULT_WAVE_INTERVAL_SECONDS = 2.4;

const ALL_OBSTACLE_TYPES = Object.values(OBSTACLE_TYPES);
let nextObstacleSequence = 1;

/**
 * Checks whether a lane combination leaves at least one safe driving lane open.
 * @param {Array<number|string>} lanes Lanes in the candidate wave.
 * @param {Array<number|string>} [occupiedLanes=[]] Already-occupied lanes in the same zone.
 * @returns {boolean}
 */
export function hasSafePath(lanes, occupiedLanes = []) {
  const blocked = new Set();

  for (const lane of [...(lanes || []), ...(occupiedLanes || [])]) {
    const idx = resolveLaneIndex(lane);
    if (idx !== null) {
      blocked.add(idx);
    }
  }

  return blocked.size < LANE_COUNT;
}

/**
 * Selects 1 or 2 fair obstacle lanes while always keeping at least one safe lane clear.
 * @param {object} [options] Lane selection options.
 * @returns {number[]} Array of valid lane indices (0..2).
 */
export function selectFairObstacleLanes({
  count,
  occupiedLanes = [],
  random = Math.random,
} = {}) {
  const blocked = new Set();
  for (const lane of occupiedLanes) {
    const idx = resolveLaneIndex(lane);
    if (idx !== null) {
      blocked.add(idx);
    }
  }

  const available = [0, 1, 2].filter((idx) => !blocked.has(idx));
  if (available.length <= 1) {
    return [];
  }

  const maxAllowed = Math.min(2, available.length - 1);
  const desired = Number.isInteger(count)
    ? Math.max(1, Math.min(maxAllowed, count))
    : random() < 0.4 && maxAllowed >= 2
      ? 2
      : 1;

  const pool = [...available];
  const chosen = [];
  for (let i = 0; i < desired; i += 1) {
    const pickIndex = Math.floor(random() * pool.length);
    chosen.push(pool.splice(pickIndex, 1)[0]);
  }

  return chosen.sort((a, b) => a - b);
}

/**
 * Creates a hidden obstacle positioned accurately inside the target lane.
 * @param {object} options Obstacle properties.
 * @returns {object}
 */
export function createObstacle({
  id,
  type = OBSTACLE_TYPES.ROAD_BARRIER,
  targetLane,
  warningId,
  hazardId,
  y,
  speed,
  trackConfig = createTrackConfig(),
} = {}) {
  const spec = OBSTACLE_SPECS[type];
  if (!spec) {
    throw new Error(`Invalid obstacle type: ${String(type)}`);
  }

  const laneIndex = resolveLaneIndex(targetLane);
  if (laneIndex === null) {
    throw new RangeError(`Invalid target lane for obstacle: ${String(targetLane)}`);
  }

  const resolvedId = id ?? `obs-${nextObstacleSequence++}`;
  const resolvedY = Number.isFinite(y) ? y : -spec.height;
  const placed = positionObjectInLane({}, laneIndex, trackConfig, {
    width: spec.width,
    height: spec.height,
    y: resolvedY,
  });

  return {
    id: resolvedId,
    hazardId: hazardId ?? resolvedId,
    type,
    targetLane: laneIndex,
    lane: placed.lane,
    laneId: placed.laneId,
    x: placed.x,
    y: placed.y,
    centerX: placed.centerX,
    width: placed.width,
    height: placed.height,
    visible: false,
    visibilityState: "hidden",
    speed: Number.isFinite(speed) && speed > 0 ? speed : spec.speed,
    warningId: warningId ?? null,
    collision: {
      shape: "rect",
      offsetX: 3,
      offsetY: 3,
      width: placed.width - 6,
      height: placed.height - 6,
      collidable: true,
    },
  };
}

function collectEntryZoneOccupiedLanes(obstacles = [], warnings = []) {
  const occupied = new Set();

  for (const warning of warnings) {
    if (!warning?.expired) {
      for (const lane of getWarningLanes(warning)) {
        occupied.add(lane);
      }
    }
  }

  for (const obs of obstacles) {
    if (!obs.visible || obs.y < 160) {
      const idx = resolveLaneIndex(obs.targetLane ?? obs.lane);
      if (idx !== null) {
        occupied.add(idx);
      }
    }
  }

  return [...occupied];
}

/**
 * Generates a paired warning indicator and hidden obstacle(s), enforcing fairness rules.
 * Obstacles start hidden and only reveal once their warning expires.
 * @param {object} [options] Wave generation options.
 * @returns {{ warning: object|null, obstacles: object[] }}
 */
export function createWarningAndObstacles({
  lanes,
  count,
  type,
  warningType: explicitWarningType,
  warningDuration = DEFAULT_WARNING_DURATION,
  createdAt = 0,
  trackConfig = createTrackConfig(),
  random = Math.random,
  existingObstacles = [],
  existingWarnings = [],
} = {}) {
  let targetLanes;

  if (Array.isArray(lanes) && lanes.length > 0) {
    targetLanes = [];
    const seen = new Set();
    for (const raw of lanes) {
      const idx = resolveLaneIndex(raw);
      if (idx === null) {
        throw new RangeError(`Invalid target lane in wave: ${String(raw)}`);
      }
      if (!seen.has(idx)) {
        seen.add(idx);
        targetLanes.push(idx);
      }
    }
    if (!hasSafePath(targetLanes)) {
      throw new RangeError("Unfair obstacle wave: at least one safe lane must remain open.");
    }
  } else {
    const occupiedLanes = collectEntryZoneOccupiedLanes(existingObstacles, existingWarnings);
    targetLanes = selectFairObstacleLanes({ count, occupiedLanes, random });
  }

  if (targetLanes.length === 0) {
    return { warning: null, obstacles: [] };
  }

  const chosenType =
    type ?? ALL_OBSTACLE_TYPES[Math.floor(random() * ALL_OBSTACLE_TYPES.length)];
  const spec = OBSTACLE_SPECS[chosenType];
  if (!spec) {
    throw new Error(`Invalid obstacle type: ${String(chosenType)}`);
  }

  const warningType =
    explicitWarningType ??
    (targetLanes.length > 1
      ? WARNING_TYPES.MULTI_LANE
      : spec.specialWarning
        ? WARNING_TYPES.SPECIAL_HAZARD
        : undefined);

  const warning = createWarningIndicator({
    targetLane: targetLanes.length === 1 ? targetLanes[0] : undefined,
    targetLanes: targetLanes.length > 1 ? targetLanes : undefined,
    type: warningType,
    createdAt,
    duration: warningDuration,
    trackConfig,
  });

  const obstacles = targetLanes.map((laneIndex, i) =>
    createObstacle({
      id: targetLanes.length === 1 ? warning.hazardId : `${warning.hazardId}-${i}`,
      hazardId: warning.hazardId,
      type: chosenType,
      targetLane: laneIndex,
      warningId: warning.id,
      trackConfig,
    })
  );

  return { warning, obstacles };
}

/**
 * Reveals hidden obstacles whose associated warning indicators have just completed.
 * @param {object[]} obstacles Obstacle array.
 * @param {object[]} expiredWarnings Warnings that expired on this step.
 * @returns {object[]} Updated obstacles array.
 */
export function revealObstaclesForExpiredWarnings(obstacles, expiredWarnings) {
  if (!Array.isArray(obstacles) || obstacles.length === 0) {
    return [];
  }

  const expiredIds = new Set((expiredWarnings || []).map((warning) => warning.id));
  if (expiredIds.size === 0) {
    return obstacles;
  }

  return obstacles.map((obs) => {
    if (!obs.visible && obs.warningId && expiredIds.has(obs.warningId)) {
      return {
        ...obs,
        visible: true,
        visibilityState: "visible",
      };
    }
    return obs;
  });
}

/**
 * Advances visible obstacles downward along their lanes and removes off-screen obstacles.
 * Hidden obstacles stay stationary until their warning expires.
 * @param {object[]} obstacles Obstacle array.
 * @param {number} deltaSeconds Elapsed time in seconds.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object[]} Active obstacles still within the canvas.
 */
export function updateObstaclePositions(
  obstacles,
  deltaSeconds,
  trackConfig = createTrackConfig()
) {
  if (!Array.isArray(obstacles) || obstacles.length === 0) {
    return [];
  }

  const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  const updated = [];

  for (const obs of obstacles) {
    if (!obs.visible) {
      updated.push(obs);
      continue;
    }

    const nextY = obs.y + obs.speed * dt;
    if (nextY > trackConfig.height) {
      continue;
    }

    updated.push({
      ...obs,
      y: nextY,
    });
  }

  return updated;
}

/**
 * Steps warning timers, reveals obstacles whose warnings completed, and moves visible obstacles.
 * @param {{ warningIndicators: object[], obstacles: object[] }} stateSlice Warning & obstacle lists.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {object} [trackConfig] Track configuration.
 * @returns {{ warningIndicators: object[], obstacles: object[], expiredWarnings: object[] }}
 */
export function stepObstacleSystem(
  { warningIndicators = [], obstacles = [] } = {},
  deltaSeconds,
  trackConfig = createTrackConfig()
) {
  const { active, expired } = updateWarningIndicators(warningIndicators, deltaSeconds);
  const revealed = revealObstaclesForExpiredWarnings(obstacles, expired);
  const moved = updateObstaclePositions(revealed, deltaSeconds, trackConfig);

  return {
    warningIndicators: active,
    obstacles: moved,
    expiredWarnings: expired,
  };
}

function fillRounded(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function" && typeof ctx.fill === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    return;
  }
  ctx.fillRect(x, y, w, h);
}

/**
 * Renders a single visible obstacle onto the 2D canvas. Hidden obstacles are skipped.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} obstacle Obstacle object from createObstacle.
 */
export function renderObstacle(ctx, obstacle) {
  if (!ctx || !obstacle || !obstacle.visible) {
    return;
  }

  const { x, y, width: w, height: h, type } = obstacle;
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.save();

  switch (type) {
    case OBSTACLE_TYPES.ROAD_BARRIER: {
      ctx.fillStyle = "#ff3366";
      fillRounded(ctx, x, y, w, h, 5);
      ctx.fillStyle = "#f4f7ff";
      for (let sx = x + 8; sx < x + w - 12; sx += 22) {
        ctx.fillRect(sx, y + 3, 10, h - 6);
      }
      ctx.fillStyle = "#1b2436";
      ctx.fillRect(x, y, 6, h);
      ctx.fillRect(x + w - 6, y, 6, h);
      break;
    }

    case OBSTACLE_TYPES.TRAFFIC_CONE: {
      ctx.fillStyle = "#ff7b00";
      fillRounded(ctx, x + 2, y + 2, w - 4, h - 4, 6);
      if (typeof ctx.arc === "function" && typeof ctx.fill === "function") {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(cx, cy, w * 0.28, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#ff5400";
        ctx.beginPath();
        ctx.arc(cx, cy, w * 0.14, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 5, cy - 5, 10, 10);
      }
      break;
    }

    case OBSTACLE_TYPES.ROADBLOCK: {
      ctx.fillStyle = "#202a3d";
      fillRounded(ctx, x, y, w, h, 6);
      ctx.fillStyle = "#ffbe0b";
      for (let sx = x + 6; sx < x + w - 10; sx += 18) {
        ctx.fillRect(sx, y + 10, 10, h - 20);
      }
      ctx.fillStyle = "#ff2a55";
      ctx.fillRect(x + 4, y + 4, 8, 6);
      ctx.fillRect(x + w - 12, y + 4, 8, 6);
      break;
    }

    case OBSTACLE_TYPES.DAMAGED_ROAD: {
      ctx.fillStyle = "#060911";
      fillRounded(ctx, x + 2, y + 2, w - 4, h - 4, 12);
      ctx.strokeStyle = "#ffbe0b";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 10);
      ctx.lineTo(x + w - 10, y + 14);
      ctx.lineTo(x + w - 14, y + h - 10);
      ctx.lineTo(x + 12, y + h - 8);
      if (typeof ctx.closePath === "function") {
        ctx.closePath();
      }
      ctx.stroke();
      break;
    }

    case OBSTACLE_TYPES.MOVING_OBSTACLE: {
      ctx.fillStyle = "#ff2255";
      fillRounded(ctx, x + 2, y + 2, w - 4, h - 4, 10);
      ctx.fillStyle = "#161024";
      fillRounded(ctx, x + 8, y + h - 34, w - 16, 16, 4);
      // Downward-facing headlights toward the player
      ctx.fillStyle = "#ffe066";
      ctx.fillRect(x + 6, y + h - 7, 8, 4);
      ctx.fillRect(x + w - 14, y + h - 7, 8, 4);
      break;
    }

    default:
      break;
  }

  ctx.restore();
}

/**
 * Renders all visible obstacles onto the 2D canvas.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object[]} obstacles Obstacle array.
 */
export function renderObstacles(ctx, obstacles) {
  if (!ctx || !Array.isArray(obstacles) || obstacles.length === 0) {
    return;
  }

  for (const obstacle of obstacles) {
    renderObstacle(ctx, obstacle);
  }
}
