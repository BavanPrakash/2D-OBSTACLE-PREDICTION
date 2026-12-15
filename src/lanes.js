import { CANVAS_HEIGHT, CANVAS_WIDTH, LANE_COUNT } from "./canvas.js";

export { LANE_COUNT };
export const LANE_IDS = Object.freeze(["left", "center", "right"]);
// Fraction of canvas width reserved for the three-lane highway surface
export const DEFAULT_ROAD_WIDTH_RATIO = 0.7;
export const DEFAULT_KERB_WIDTH = 10;

/**
 * Creates a reusable three-lane track configuration for rendering, placement, and collision geometry.
 * @param {object} [options] Track configuration options.
 * @param {number} [options.width=CANVAS_WIDTH] Logical canvas width.
 * @param {number} [options.height=CANVAS_HEIGHT] Logical canvas height.
 * @param {number} [options.roadRatio=DEFAULT_ROAD_WIDTH_RATIO] Fraction of canvas width occupied by the road.
 * @param {number} [options.kerbWidth=DEFAULT_KERB_WIDTH] Width of each side kerb in logical pixels.
 * @returns {object} Reusable track and lane configuration.
 */
export function createTrackConfig({
  width = CANVAS_WIDTH,
  height = CANVAS_HEIGHT,
  roadRatio = DEFAULT_ROAD_WIDTH_RATIO,
  kerbWidth = DEFAULT_KERB_WIDTH,
} = {}) {
  const roadWidth = Math.round(width * roadRatio);
  const roadX = (width - roadWidth) / 2;
  const laneWidth = roadWidth / LANE_COUNT;

  const lanes = LANE_IDS.map((id, index) => {
    const x = roadX + index * laneWidth;
    const right = x + laneWidth;
    return {
      index,
      id,
      name: id,
      x,
      y: 0,
      centerX: x + laneWidth / 2,
      width: laneWidth,
      height,
      left: x,
      right,
      top: 0,
      bottom: height,
    };
  });

  return {
    width,
    height,
    roadX,
    roadY: 0,
    roadWidth,
    roadHeight: height,
    kerbWidth,
    laneCount: LANE_COUNT,
    laneWidth,
    lanes,
    leftShoulderWidth: roadX,
    rightShoulderWidth: width - (roadX + roadWidth),
    playArea: {
      x: roadX,
      y: 0,
      width: roadWidth,
      height,
    },
  };
}

/**
 * Resolves a numeric lane index (0, 1, 2) or lane identifier ("left", "center", "right").
 * Returns null if the input does not match a valid lane.
 * @param {number|string} laneOrId Lane index or name.
 * @returns {number|null}
 */
export function resolveLaneIndex(laneOrId) {
  if (typeof laneOrId === "number") {
    return Number.isInteger(laneOrId) && laneOrId >= 0 && laneOrId < LANE_COUNT ? laneOrId : null;
  }

  if (typeof laneOrId === "string") {
    const index = LANE_IDS.indexOf(laneOrId.trim().toLowerCase());
    return index === -1 ? null : index;
  }

  return null;
}

/**
 * Checks whether a lane index or name refers to one of the three valid driving lanes.
 * @param {number|string} laneOrId Lane index or name.
 * @returns {boolean}
 */
export function isValidLane(laneOrId) {
  return resolveLaneIndex(laneOrId) !== null;
}

/**
 * Returns full coordinate geometry for the specified lane.
 * @param {number|string} laneOrId Lane index or name.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object} Lane coordinate descriptor.
 */
export function getLaneCoordinates(laneOrId, trackConfig = createTrackConfig()) {
  const index = resolveLaneIndex(laneOrId);
  if (index === null || !trackConfig?.lanes?.[index]) {
    throw new RangeError(`Invalid lane identifier: ${String(laneOrId)}`);
  }
  return trackConfig.lanes[index];
}

/**
 * Returns the left, right, top, and bottom boundaries for a specific lane.
 * @param {number|string} laneOrId Lane index or name.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {{ index: number, id: string, left: number, right: number, top: number, bottom: number, width: number, height: number }}
 */
export function getLaneBoundaries(laneOrId, trackConfig = createTrackConfig()) {
  const lane = getLaneCoordinates(laneOrId, trackConfig);
  return {
    index: lane.index,
    id: lane.id,
    left: lane.left,
    right: lane.right,
    top: lane.top,
    bottom: lane.bottom,
    width: lane.width,
    height: lane.height,
  };
}

/**
 * Returns overall road boundaries, kerb edges, and internal lane divider X positions.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object}
 */
export function getTrackBoundaries(trackConfig = createTrackConfig()) {
  const roadLeft = trackConfig.roadX;
  const roadRight = trackConfig.roadX + trackConfig.roadWidth;
  return {
    roadLeft,
    roadRight,
    top: 0,
    bottom: trackConfig.height,
    kerbLeft: roadLeft - trackConfig.kerbWidth,
    kerbRight: roadRight + trackConfig.kerbWidth,
    dividerPositions: trackConfig.lanes.slice(1).map((lane) => lane.x),
  };
}

/**
 * Identifies the driving lane containing a given horizontal canvas X coordinate.
 * Returns null when X lies outside the road boundaries.
 * @param {number} x Horizontal canvas coordinate.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object|null}
 */
export function identifyLaneAtX(x, trackConfig = createTrackConfig()) {
  if (!Number.isFinite(x)) {
    return null;
  }

  const roadLeft = trackConfig.roadX;
  const roadRight = trackConfig.roadX + trackConfig.roadWidth;
  if (x < roadLeft || x > roadRight) {
    return null;
  }

  if (x === roadRight) {
    return trackConfig.lanes[LANE_COUNT - 1];
  }

  const index = Math.min(
    LANE_COUNT - 1,
    Math.max(0, Math.floor((x - roadLeft) / trackConfig.laneWidth))
  );
  return trackConfig.lanes[index];
}

/**
 * Identifies which lane a positioned game object currently belongs to.
 * Returns null if the object is outside road bounds or lacks valid lane data.
 * @param {object} obj Object with centerX, x (+ optional width), or lane property.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object|null}
 */
export function identifyObjectLane(obj, trackConfig = createTrackConfig()) {
  if (!obj || typeof obj !== "object") {
    return null;
  }

  if (Number.isFinite(obj.x) && Number.isFinite(obj.width) && obj.width > 0) {
    const roadLeft = trackConfig.roadX;
    const roadRight = trackConfig.roadX + trackConfig.roadWidth;
    if (obj.x < roadLeft || obj.x + obj.width > roadRight) {
      return null;
    }
  }

  const centerX = Number.isFinite(obj.centerX)
    ? obj.centerX
    : Number.isFinite(obj.x)
      ? obj.x + (Number.isFinite(obj.width) ? obj.width / 2 : 0)
      : null;

  if (centerX !== null) {
    return identifyLaneAtX(centerX, trackConfig);
  }

  if (obj.lane !== undefined) {
    return isValidLane(obj.lane) ? getLaneCoordinates(obj.lane, trackConfig) : null;
  }

  return null;
}

/**
 * Checks whether an object belongs to a valid lane on the track.
 * @param {object} obj Object to validate.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {boolean}
 */
export function isObjectInValidLane(obj, trackConfig = createTrackConfig()) {
  return identifyObjectLane(obj, trackConfig) !== null;
}

/**
 * Returns a new object positioned horizontally centered within the target lane.
 * @param {object} obj Object descriptor (e.g., future obstacle, indicator, or vehicle).
 * @param {number|string} laneOrId Target lane index or name.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @param {object} [options] Optional overrides for y, width, and height.
 * @returns {object} Positioned copy of the object.
 */
export function positionObjectInLane(
  obj,
  laneOrId,
  trackConfig = createTrackConfig(),
  options = {}
) {
  const lane = getLaneCoordinates(laneOrId, trackConfig);
  const width = Number.isFinite(options.width)
    ? options.width
    : Number.isFinite(obj?.width)
      ? obj.width
      : 0;
  const height = Number.isFinite(options.height)
    ? options.height
    : Number.isFinite(obj?.height)
      ? obj.height
      : 0;
  const y = Number.isFinite(options.y) ? options.y : Number.isFinite(obj?.y) ? obj.y : 0;

  return {
    ...(obj ?? {}),
    lane: lane.index,
    laneId: lane.id,
    x: lane.centerX - width / 2,
    y,
    centerX: lane.centerX,
    width,
    height,
  };
}
