import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import {
  LANE_COUNT,
  LANE_IDS,
  createTrackConfig,
  resolveLaneIndex,
  isValidLane,
  getLaneCoordinates,
  getLaneBoundaries,
  getTrackBoundaries,
  identifyLaneAtX,
  identifyObjectLane,
  isObjectInValidLane,
  positionObjectInLane,
} from "../src/lanes.js";
import {
  SCROLL_CYCLE_PX,
  advanceScrollOffset,
  computeTrackLayout,
  renderLaneMarkings,
} from "../src/renderer.js";

describe("Phase 3 - Reusable Lane Configuration", () => {
  it("defines exactly three driving lanes: left, center, and right", () => {
    assert.equal(LANE_COUNT, 3);
    assert.deepEqual(LANE_IDS, ["left", "center", "right"]);

    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    assert.equal(track.laneCount, 3);
    assert.equal(track.lanes.length, 3);
    assert.deepEqual(
      track.lanes.map((lane) => lane.id),
      ["left", "center", "right"]
    );
    assert.deepEqual(
      track.lanes.map((lane) => lane.index),
      [0, 1, 2]
    );
  });

  it("shares the same lane geometry between createTrackConfig and computeTrackLayout", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const layout = computeTrackLayout(CANVAS_WIDTH, CANVAS_HEIGHT);

    assert.equal(layout.roadX, track.roadX);
    assert.equal(layout.roadWidth, track.roadWidth);
    assert.equal(layout.laneWidth, track.laneWidth);
    assert.deepEqual(layout.lanes, track.lanes);
  });
});

describe("Phase 3 - Lane Coordinates and Boundaries", () => {
  const track = createTrackConfig({ width: 480, height: 640 });

  it("computes accurate coordinates for left, center, and right lanes", () => {
    const left = getLaneCoordinates("left", track);
    const center = getLaneCoordinates(1, track);
    const right = getLaneCoordinates("right", track);

    assert.equal(left.index, 0);
    assert.equal(left.id, "left");
    assert.equal(left.x, track.roadX);
    assert.equal(left.centerX, track.roadX + track.laneWidth / 2);

    assert.equal(center.index, 1);
    assert.equal(center.id, "center");
    assert.equal(center.x, track.roadX + track.laneWidth);
    assert.equal(center.centerX, track.roadX + track.laneWidth * 1.5);

    assert.equal(right.index, 2);
    assert.equal(right.id, "right");
    assert.equal(right.x, track.roadX + track.laneWidth * 2);
    assert.equal(right.centerX, track.roadX + track.laneWidth * 2.5);
  });

  it("returns contiguous, non-overlapping boundaries for all three lanes and road dividers", () => {
    const leftBounds = getLaneBoundaries(0, track);
    const centerBounds = getLaneBoundaries(1, track);
    const rightBounds = getLaneBoundaries(2, track);
    const trackBounds = getTrackBoundaries(track);

    assert.equal(leftBounds.left, track.roadX);
    assert.equal(leftBounds.right, centerBounds.left);
    assert.equal(centerBounds.right, rightBounds.left);
    assert.equal(rightBounds.right, track.roadX + track.roadWidth);
    assert.equal(leftBounds.top, 0);
    assert.equal(leftBounds.bottom, 640);

    assert.equal(trackBounds.roadLeft, track.roadX);
    assert.equal(trackBounds.roadRight, track.roadX + track.roadWidth);
    assert.deepEqual(trackBounds.dividerPositions, [leftBounds.right, centerBounds.right]);
  });

  it("throws when requesting coordinates or boundaries for an invalid lane", () => {
    assert.throws(() => getLaneCoordinates(-1, track), /lane/i);
    assert.throws(() => getLaneCoordinates(3, track), /lane/i);
    assert.throws(() => getLaneBoundaries("shoulder", track), /lane/i);
  });
});

describe("Phase 3 - Lane Identification and Validation", () => {
  const track = createTrackConfig({ width: 480, height: 640 });

  it("validates lane indices and names cleanly", () => {
    assert.equal(resolveLaneIndex(0), 0);
    assert.equal(resolveLaneIndex("left"), 0);
    assert.equal(resolveLaneIndex("center"), 1);
    assert.equal(resolveLaneIndex("right"), 2);
    assert.equal(resolveLaneIndex(3), null);
    assert.equal(resolveLaneIndex("invalid"), null);

    assert.equal(isValidLane(0), true);
    assert.equal(isValidLane(1), true);
    assert.equal(isValidLane(2), true);
    assert.equal(isValidLane("center"), true);
    assert.equal(isValidLane(-1), false);
    assert.equal(isValidLane(1.5), false);
    assert.equal(isValidLane(null), false);
  });

  it("identifies which lane an X coordinate or game object belongs to", () => {
    const leftLane = getLaneCoordinates("left", track);
    const centerLane = getLaneCoordinates("center", track);
    const rightLane = getLaneCoordinates("right", track);

    assert.equal(identifyLaneAtX(leftLane.centerX, track).id, "left");
    assert.equal(identifyLaneAtX(centerLane.centerX, track).id, "center");
    assert.equal(identifyLaneAtX(rightLane.centerX, track).id, "right");
    assert.equal(identifyLaneAtX(track.roadX + track.roadWidth, track).id, "right");
    assert.equal(identifyLaneAtX(track.roadX - 5, track), null);
    assert.equal(identifyLaneAtX(track.roadX + track.roadWidth + 5, track), null);

    const objInCenter = { x: centerLane.centerX - 20, y: 120, width: 40, height: 60 };
    const offRoadObj = { x: 4, y: 120, width: 40, height: 60 };

    assert.equal(identifyObjectLane(objInCenter, track).index, 1);
    assert.equal(isObjectInValidLane(objInCenter, track), true);
    assert.equal(identifyObjectLane(offRoadObj, track), null);
    assert.equal(isObjectInValidLane(offRoadObj, track), false);
    assert.equal(isObjectInValidLane({ lane: 2 }, track), true);
    assert.equal(isObjectInValidLane({ lane: 9 }, track), false);
  });
});

describe("Phase 3 - Object Positioning Inside a Lane", () => {
  const track = createTrackConfig({ width: 480, height: 640 });

  it("positions objects centered inside any target lane without mutating the input", () => {
    const obstacleStub = { id: "obs-1", width: 48, height: 64, y: 100 };

    const placedLeft = positionObjectInLane(obstacleStub, "left", track);
    const placedRight = positionObjectInLane(obstacleStub, 2, track, { y: 240 });

    const leftLane = getLaneCoordinates("left", track);
    const rightLane = getLaneCoordinates("right", track);

    assert.equal(placedLeft.lane, 0);
    assert.equal(placedLeft.laneId, "left");
    assert.equal(placedLeft.centerX, leftLane.centerX);
    assert.equal(placedLeft.x, leftLane.centerX - 24);
    assert.equal(placedLeft.y, 100);

    assert.equal(placedRight.lane, 2);
    assert.equal(placedRight.laneId, "right");
    assert.equal(placedRight.centerX, rightLane.centerX);
    assert.equal(placedRight.x, rightLane.centerX - 24);
    assert.equal(placedRight.y, 240);

    // Original object must remain untouched
    assert.equal(obstacleStub.lane, undefined);
    assert.equal(obstacleStub.y, 100);
    assert.equal(isObjectInValidLane(placedLeft, track), true);
    assert.equal(isObjectInValidLane(placedRight, track), true);
  });
});

describe("Phase 3 - Animated Road Markings", () => {
  it("updates lineDashOffset smoothly across frames within the scroll cycle", () => {
    const layout = computeTrackLayout(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = {
      strokeStyle: "",
      lineWidth: 1,
      lineDashOffset: 0,
      dashOffsetsObserved: [],
      save() {},
      restore() {},
      setLineDash() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {
        this.dashOffsetsObserved.push(this.lineDashOffset);
      },
    };

    const offsetA = advanceScrollOffset(0, 240, 0.1);
    const offsetB = advanceScrollOffset(offsetA, 240, 0.1);

    renderLaneMarkings(ctx, layout, offsetA);
    renderLaneMarkings(ctx, layout, offsetB);

    assert.equal(offsetA, 24);
    assert.equal(offsetB, 48);
    assert.deepEqual(ctx.dashOffsetsObserved, [-24, -24, -48, -48]);
    assert.ok(advanceScrollOffset(SCROLL_CYCLE_PX - 6, 120, 0.1) < SCROLL_CYCLE_PX);
  });
});
