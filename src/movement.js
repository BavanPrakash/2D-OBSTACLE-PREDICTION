import {
  LANE_COUNT,
  createTrackConfig,
  getLaneCoordinates,
  isValidLane,
  resolveLaneIndex,
} from "./lanes.js";

// Tuning constants for crisp lane-change responsiveness and subtle car tilt
export const LANE_SWITCH_SPEED_MULTIPLIER = 2.1;
export const MAX_LANE_TILT_RADIANS = 0.11;

/**
 * Checks whether the player can move one lane to the left.
 * @param {object} player Player object.
 * @returns {boolean}
 */
export function canMoveLeft(player) {
  return Boolean(player && isValidLane(player.currentLane) && player.currentLane > 0);
}

/**
 * Checks whether the player can move one lane to the right.
 * @param {object} player Player object.
 * @returns {boolean}
 */
export function canMoveRight(player) {
  return Boolean(
    player && isValidLane(player.currentLane) && player.currentLane < LANE_COUNT - 1
  );
}

/**
 * Moves the player target to a specific valid lane inside the track.
 * @param {object} player Player object.
 * @param {number|string} targetLane Target lane index or name.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {{ moved: boolean, reason?: string, lane: number|null, laneId?: string, targetX?: number }}
 */
export function movePlayerToLane(player, targetLane, trackConfig = createTrackConfig()) {
  if (!player || !isValidLane(player.currentLane)) {
    return { moved: false, reason: "invalid-player", lane: null };
  }

  const targetIndex = resolveLaneIndex(targetLane);
  if (targetIndex === null) {
    return { moved: false, reason: "invalid-lane", lane: player.currentLane };
  }

  if (targetIndex === player.currentLane) {
    return { moved: false, reason: "same-lane", lane: player.currentLane };
  }

  const lane = getLaneCoordinates(targetIndex, trackConfig);
  const targetX = lane.centerX - player.width / 2;

  player.currentLane = lane.index;
  player.laneId = lane.id;
  player.targetX = targetX;
  player.isMoving = player.x !== targetX;

  return {
    moved: true,
    lane: lane.index,
    laneId: lane.id,
    targetX,
  };
}

/**
 * Moves the player one lane to the left, stopping at the left track boundary.
 * @param {object} player Player object.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object}
 */
export function movePlayerLeft(player, trackConfig = createTrackConfig()) {
  if (!player || !isValidLane(player.currentLane)) {
    return { moved: false, reason: "invalid-player", lane: null };
  }

  if (!canMoveLeft(player)) {
    return { moved: false, reason: "left-boundary", lane: 0 };
  }

  return movePlayerToLane(player, player.currentLane - 1, trackConfig);
}

/**
 * Moves the player one lane to the right, stopping at the right track boundary.
 * @param {object} player Player object.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object}
 */
export function movePlayerRight(player, trackConfig = createTrackConfig()) {
  if (!player || !isValidLane(player.currentLane)) {
    return { moved: false, reason: "invalid-player", lane: null };
  }

  if (!canMoveRight(player)) {
    return { moved: false, reason: "right-boundary", lane: LANE_COUNT - 1 };
  }

  return movePlayerToLane(player, player.currentLane + 1, trackConfig);
}

/**
 * Moves the player one lane left or right based on a direction string.
 * @param {object} player Player object.
 * @param {"left"|"right"|string} direction Movement direction.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object}
 */
export function movePlayerByDirection(player, direction, trackConfig = createTrackConfig()) {
  if (direction === "left") {
    return movePlayerLeft(player, trackConfig);
  }
  if (direction === "right") {
    return movePlayerRight(player, trackConfig);
  }
  return {
    moved: false,
    reason: "invalid-direction",
    lane: player && isValidLane(player.currentLane) ? player.currentLane : null,
  };
}

/**
 * Smoothly updates the player's horizontal position and banking tilt during lane transitions,
 * clamping strictly inside the playable road boundaries.
 * @param {object} player Player object.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 */
export function updatePlayerMovement(player, deltaSeconds, trackConfig = createTrackConfig()) {
  if (!player || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return;
  }

  const targetX = Number.isFinite(player.targetX)
    ? player.targetX
    : getLaneCoordinates(player.currentLane, trackConfig).centerX - player.width / 2;

  const minX = trackConfig.roadX;
  const maxX = trackConfig.roadX + trackConfig.roadWidth - player.width;
  const clampedTargetX = Math.min(maxX, Math.max(minX, targetX));
  const diff = clampedTargetX - player.x;

  if (Math.abs(diff) <= 0.5) {
    player.x = clampedTargetX;
    player.centerX = player.x + player.width / 2;
    player.isMoving = false;
    player.tiltAngle = 0;
    return;
  }

  const moveSpeed = Math.max(0, player.speed || 0) * LANE_SWITCH_SPEED_MULTIPLIER;
  const step = moveSpeed * deltaSeconds;

  if (step >= Math.abs(diff)) {
    player.x = clampedTargetX;
    player.centerX = player.x + player.width / 2;
    player.isMoving = false;
    player.tiltAngle = 0;
    return;
  }

  const directionSign = Math.sign(diff);
  player.x = Math.min(maxX, Math.max(minX, player.x + directionSign * step));
  player.centerX = player.x + player.width / 2;
  player.isMoving = true;

  const progressRatio = Math.min(1, Math.abs(clampedTargetX - player.x) / trackConfig.laneWidth);
  player.tiltAngle = directionSign * MAX_LANE_TILT_RADIANS * Math.max(0.35, progressRatio);
}
