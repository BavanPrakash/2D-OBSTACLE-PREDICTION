import { createTrackConfig, getLaneCoordinates } from "./lanes.js";
import { getPlayerCollisionBounds } from "./player.js";
import { getWarningLanes } from "./warnings.js";
import { stepObstacleSystem } from "./obstacles.js";
import {
  DEFAULT_SCORE_CONFIG,
  applyCollisionPenalty,
  applyLifeLoss,
  applyWrongPredictionPenalty,
  awardSuccessfulPrediction,
  createScoreTracker,
  getPredictionAccuracy,
} from "./systems.js";

export { getPredictionAccuracy };
export const WRONG_LANE_SCORE_PENALTY = DEFAULT_SCORE_CONFIG.wrongLanePenalty;
// Display lifetime in seconds for on-screen prediction and collision feedback banners
export const FEEDBACK_DURATION_SECONDS = 1.1;

export const FEEDBACK_STYLES = Object.freeze({
  success: {
    accent: "#00ff9d",
    glowRgba: "rgba(0, 255, 157, 0.16)",
    bg: "rgba(6, 28, 20, 0.9)",
  },
  warning: {
    accent: "#ffbe0b",
    glowRgba: "rgba(255, 190, 11, 0.16)",
    bg: "rgba(28, 20, 6, 0.9)",
  },
  collision: {
    accent: "#ff3366",
    glowRgba: "rgba(255, 51, 102, 0.24)",
    bg: "rgba(34, 8, 16, 0.92)",
  },
});

let nextFeedbackSequence = 1;

/**
 * Axis-aligned bounding-box (AABB) intersection test.
 * @param {{ x: number, y: number, width: number, height: number }} rectA
 * @param {{ x: number, y: number, width: number, height: number }} rectB
 * @returns {boolean}
 */
export function boxesIntersect(rectA, rectB) {
  if (!rectA || !rectB) {
    return false;
  }

  return (
    rectA.x < rectB.x + rectB.width &&
    rectA.x + rectA.width > rectB.x &&
    rectA.y < rectB.y + rectB.height &&
    rectA.y + rectA.height > rectB.y
  );
}

/**
 * Computes world-space collision bounds for an obstacle.
 * @param {object} obstacle Obstacle object.
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function getObstacleCollisionBounds(obstacle) {
  const collision = obstacle.collision ?? {
    offsetX: 0,
    offsetY: 0,
    width: obstacle.width,
    height: obstacle.height,
  };

  return {
    x: obstacle.x + collision.offsetX,
    y: obstacle.y + collision.offsetY,
    width: collision.width,
    height: collision.height,
  };
}

/**
 * Returns the safe lane indices (0..2) not threatened by the given warning.
 * @param {object} warning Warning indicator object.
 * @returns {number[]}
 */
export function getSafeLanesForWarning(warning) {
  const dangerous = new Set(getWarningLanes(warning));
  return [0, 1, 2].filter((laneIndex) => !dangerous.has(laneIndex));
}

/**
 * Checks whether the player currently occupies a safe lane relative to a warning.
 * @param {object} player Player object.
 * @param {object} warning Warning indicator object.
 * @returns {boolean}
 */
export function isPlayerInSafeLane(player, warning) {
  if (!player || !warning) {
    return false;
  }
  return getSafeLanesForWarning(warning).includes(player.currentLane);
}

/**
 * Records a player lane-switch decision while warnings are active.
 * @param {object[]} decisions Decision history array.
 * @param {{ fromLane: number, toLane: number, activeWarnings?: object[], time?: number }} details
 * @returns {object} Recorded decision entry.
 */
export function recordLaneDecision(
  decisions,
  { fromLane, toLane, activeWarnings = [], time = 0 }
) {
  const safeForActiveWarnings = activeWarnings.every((warning) =>
    getSafeLanesForWarning(warning).includes(toLane)
  );

  const entry = {
    fromLane,
    toLane,
    time,
    safeForActiveWarnings,
  };

  if (Array.isArray(decisions)) {
    decisions.push(entry);
  }
  return entry;
}

export function createFeedbackEffect(type, message, lane) {
  return {
    id: `fx-${nextFeedbackSequence++}`,
    type,
    message,
    lane,
    duration: FEEDBACK_DURATION_SECONDS,
    elapsed: 0,
  };
}

/**
 * Evaluates the player's lane choice when a warning completes and its obstacle reveals.
 * Updates state.predictionCount, state.successfulPredictions, score, and feedback.
 * @param {object} state Game state.
 * @param {object} warning Expired warning indicator.
 * @param {object} [options] Optional scoreTracker and scoreConfig.
 * @returns {{ success: boolean, warningId: string, lane: number|null, feedback: object, pointsAwarded?: number }}
 */
export function evaluatePredictionForWarning(
  state,
  warning,
  { scoreTracker = createScoreTracker(), scoreConfig = DEFAULT_SCORE_CONFIG } = {}
) {
  state.predictionCount = (state.predictionCount || 0) + 1;
  const playerLane = state.player ? state.player.currentLane : null;
  const success = isPlayerInSafeLane(state.player, warning);

  if (success) {
    state.successfulPredictions = (state.successfulPredictions || 0) + 1;
    const award = awardSuccessfulPrediction(state, scoreTracker, scoreConfig);
    const label =
      award.bonusPoints > 0
        ? `SAFE PREDICTION! +${award.pointsAwarded} (x${award.streak})`
        : `SAFE PREDICTION! +${award.pointsAwarded}`;
    const feedback = createFeedbackEffect("success", label, playerLane);
    return {
      success: true,
      warningId: warning.id,
      lane: playerLane,
      pointsAwarded: award.pointsAwarded,
      feedback,
    };
  }

  applyWrongPredictionPenalty(state, scoreTracker, scoreConfig);
  const feedback = createFeedbackEffect("warning", "DANGER LANE! WATCH OUT!", playerLane);
  return {
    success: false,
    warningId: warning.id,
    lane: playerLane,
    feedback,
  };
}

/**
 * Checks bounding-box collisions between the player car and visible, uncollided obstacles.
 * @param {object} player Player object.
 * @param {object[]} obstacles Obstacles array.
 * @returns {{ hit: boolean, collisions: object[], updatedObstacles: object[] }}
 */
export function checkPlayerObstacleCollisions(player, obstacles) {
  if (!player || !Array.isArray(obstacles) || obstacles.length === 0) {
    return { hit: false, collisions: [], updatedObstacles: obstacles || [] };
  }

  const playerBounds = getPlayerCollisionBounds(player);
  const collisions = [];

  const updatedObstacles = obstacles.map((obs) => {
    if (!obs.visible || obs.collided || obs.collision?.collidable === false) {
      return obs;
    }

    const obstacleBounds = getObstacleCollisionBounds(obs);
    if (boxesIntersect(playerBounds, obstacleBounds)) {
      const hitObs = { ...obs, collided: true };
      collisions.push(hitObs);
      return hitObs;
    }

    return obs;
  });

  return {
    hit: collisions.length > 0,
    collisions,
    updatedObstacles,
  };
}

/**
 * Checks bounding-box collisions between the player car and visible ambient traffic cars,
 * ensuring each traffic car pass can trigger at most a single collision.
 * @param {object} player Player object.
 * @param {object[]} trafficCars Visible traffic car descriptors with bounding coordinates.
 * @param {Set<string>} [collidedKeys] Set of passKey strings already collided.
 * @returns {{ hit: boolean, collision: object|null }}
 */
export function checkPlayerTrafficCollisions(player, trafficCars, collidedKeys = new Set()) {
  if (!player || !Array.isArray(trafficCars) || trafficCars.length === 0) {
    return { hit: false, collision: null };
  }

  const playerBounds = getPlayerCollisionBounds(player);
  for (const car of trafficCars) {
    if (!car || (car.passKey && collidedKeys.has(car.passKey))) {
      continue;
    }
    const carBounds = {
      x: car.x + 2,
      y: car.y + 3,
      width: Math.max(1, car.width - 4),
      height: Math.max(1, car.height - 6),
    };
    if (boxesIntersect(playerBounds, carBounds)) {
      if (car.passKey && collidedKeys) {
        collidedKeys.add(car.passKey);
      }
      return { hit: true, collision: car };
    }
  }

  return { hit: false, collision: null };
}

/**
 * Advances active visual feedback timers and drops expired ones.
 * @param {object[]} feedbackEffects Active feedback array.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @returns {object[]}
 */
export function advanceFeedbackEffects(feedbackEffects, deltaSeconds) {
  if (!Array.isArray(feedbackEffects) || feedbackEffects.length === 0) {
    return [];
  }

  const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  return feedbackEffects
    .map((fx) => ({ ...fx, elapsed: (fx.elapsed || 0) + dt }))
    .filter((fx) => fx.elapsed < fx.duration);
}

/**
 * Steps warnings, obstacle reveals/movement, prediction evaluation, collisions, and feedback.
 * @param {object} state Game state.
 * @param {object[]} [feedbackEffects=[]] Current active visual feedback effects.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {{ feedbackEffects: object[], evaluations: object[], collisions: object[] }}
 */
export function stepPredictionMechanics(
  state,
  feedbackEffects = [],
  deltaSeconds,
  trackConfig = createTrackConfig(),
  { scoreTracker = createScoreTracker(), scoreConfig = DEFAULT_SCORE_CONFIG } = {}
) {
  const stepped = stepObstacleSystem(
    {
      warningIndicators: state.warningIndicators,
      obstacles: state.obstacles,
    },
    deltaSeconds,
    trackConfig
  );

  state.warningIndicators = stepped.warningIndicators;
  state.obstacles = stepped.obstacles;

  const nextFeedback = advanceFeedbackEffects(feedbackEffects, deltaSeconds);
  const evaluations = [];

  for (const expiredWarning of stepped.expiredWarnings) {
    const evalResult = evaluatePredictionForWarning(state, expiredWarning, {
      scoreTracker,
      scoreConfig,
    });
    evaluations.push(evalResult);
    nextFeedback.push(evalResult.feedback);
  }

  const collisionResult = checkPlayerObstacleCollisions(state.player, state.obstacles);
  state.obstacles = collisionResult.updatedObstacles;

  if (collisionResult.hit) {
    // Deduct strictly 1 life per collision event so a single crash never removes multiple lives.
    applyLifeLoss(state, 1);
    applyCollisionPenalty(state, scoreTracker, scoreConfig, 1);
    nextFeedback.push(
      createFeedbackEffect(
        "collision",
        "COLLISION! -1 LIFE",
        state.player ? state.player.currentLane : null
      )
    );
  }

  return {
    feedbackEffects: nextFeedback,
    evaluations,
    collisions: collisionResult.collisions,
  };
}

/**
 * Renders positive prediction success indicators and warning/collision feedback banners.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object[]} feedbackEffects Active feedback effects.
 * @param {object} [trackConfig] Track configuration.
 */
export function renderPredictionFeedback(
  ctx,
  feedbackEffects,
  trackConfig = createTrackConfig()
) {
  if (!ctx || !Array.isArray(feedbackEffects) || feedbackEffects.length === 0) {
    return;
  }

  ctx.save();

  for (let i = 0; i < feedbackEffects.length; i += 1) {
    const fx = feedbackEffects[i];
    const style = FEEDBACK_STYLES[fx.type] ?? FEEDBACK_STYLES.warning;
    const progress = fx.duration > 0 ? Math.min(1, (fx.elapsed || 0) / fx.duration) : 0;
    const alpha = Math.max(0.15, 1 - progress * 0.85);

    // Highlight lane glow for positive safe-lane prediction or impact feedback
    if (fx.lane !== null && fx.lane !== undefined) {
      const lane = getLaneCoordinates(fx.lane, trackConfig);
      ctx.globalAlpha = alpha * 0.55;
      ctx.fillStyle = style.glowRgba;
      ctx.fillRect(lane.x + 2, trackConfig.height - 170, lane.width - 4, 150);

      if (fx.type === "success" && typeof ctx.arc === "function") {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = style.accent;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(lane.centerX, trackConfig.height - 78, 36 + progress * 14, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Crisp feedback banner near upper-mid track
    const bannerW = Math.min(trackConfig.roadWidth - 20, 260);
    const bannerH = 34;
    const bannerX = trackConfig.roadX + (trackConfig.roadWidth - bannerW) / 2;
    const bannerY = 172 + i * 42 - progress * 12;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = style.bg;
    if (typeof ctx.roundRect === "function" && typeof ctx.fill === "function") {
      ctx.beginPath();
      ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 8);
      ctx.fill();
    } else {
      ctx.fillRect(bannerX, bannerY, bannerW, bannerH);
    }

    ctx.strokeStyle = style.accent;
    ctx.lineWidth = 2;
    if (typeof ctx.strokeRect === "function") {
      ctx.strokeRect(bannerX, bannerY, bannerW, bannerH);
    }

    if (typeof ctx.fillText === "function") {
      ctx.fillStyle = style.accent;
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fx.message, trackConfig.width / 2, bannerY + bannerH / 2);
    }
  }

  ctx.restore();
}
