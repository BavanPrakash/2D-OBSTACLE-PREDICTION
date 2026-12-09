import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig, isObjectInValidLane } from "../src/lanes.js";
import { renderRacingEnvironment } from "../src/renderer.js";
import { doesWarningMatchHazard } from "../src/warnings.js";
import {
  OBSTACLE_TYPES,
  OBSTACLE_SPECS,
  createObstacle,
  hasSafePath,
  selectFairObstacleLanes,
  createWarningAndObstacles,
  stepObstacleSystem,
  updateObstaclePositions,
  renderObstacle,
  renderObstacles,
} from "../src/obstacles.js";

function createObstacleMockContext() {
  const calls = [];
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save() {
      calls.push(["save"]);
    },
    restore() {
      calls.push(["restore"]);
    },
    clearRect(...args) {
      calls.push(["clearRect", ...args]);
    },
    fillRect(...args) {
      calls.push(["fillRect", ...args]);
    },
    strokeRect(...args) {
      calls.push(["strokeRect", ...args]);
    },
    beginPath() {
      calls.push(["beginPath"]);
    },
    closePath() {
      calls.push(["closePath"]);
    },
    setLineDash(segments) {
      calls.push(["setLineDash", segments]);
    },
    moveTo(...args) {
      calls.push(["moveTo", ...args]);
    },
    lineTo(...args) {
      calls.push(["lineTo", ...args]);
    },
    arc(...args) {
      calls.push(["arc", ...args]);
    },
    roundRect(...args) {
      calls.push(["roundRect", ...args]);
    },
    fill() {
      calls.push(["fill"]);
    },
    stroke() {
      calls.push(["stroke"]);
    },
  };
}

describe("Phase 7 - Obstacle Types and Required Properties", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("supports all five required obstacle types with complete properties", () => {
    const requiredTypes = [
      OBSTACLE_TYPES.ROAD_BARRIER,
      OBSTACLE_TYPES.TRAFFIC_CONE,
      OBSTACLE_TYPES.ROADBLOCK,
      OBSTACLE_TYPES.DAMAGED_ROAD,
      OBSTACLE_TYPES.MOVING_OBSTACLE,
    ];

    requiredTypes.forEach((type, index) => {
      const lane = index % 3;
      const obstacle = createObstacle({
        id: `obs-${type}`,
        type,
        targetLane: lane,
        warningId: `warn-${index}`,
        trackConfig: track,
      });

      assert.equal(obstacle.id, `obs-${type}`);
      assert.equal(obstacle.type, type);
      assert.equal(obstacle.targetLane, lane);
      assert.equal(obstacle.lane, lane);
      assert.equal(typeof obstacle.x, "number");
      assert.equal(typeof obstacle.y, "number");
      assert.equal(obstacle.width, OBSTACLE_SPECS[type].width);
      assert.equal(obstacle.height, OBSTACLE_SPECS[type].height);
      assert.equal(obstacle.visible, false);
      assert.equal(obstacle.visibilityState, "hidden");
      assert.equal(obstacle.speed, OBSTACLE_SPECS[type].speed);
      assert.ok(obstacle.speed > 0);
      assert.equal(obstacle.warningId, `warn-${index}`);
      assert.equal(isObjectInValidLane(obstacle, track), true);
    });
  });

  it("rejects unknown obstacle types and invalid target lanes", () => {
    assert.throws(
      () => createObstacle({ type: "meteor", targetLane: 1, warningId: "w1", trackConfig: track }),
      /obstacle type/i
    );
    assert.throws(
      () =>
        createObstacle({
          type: OBSTACLE_TYPES.TRAFFIC_CONE,
          targetLane: 4,
          warningId: "w1",
          trackConfig: track,
        }),
      /lane/i
    );
  });
});

describe("Phase 7 - Fairness Rules (Always Maintain a Safe Path)", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("detects fair vs impossible three-lane combinations", () => {
    assert.equal(hasSafePath([0]), true);
    assert.equal(hasSafePath([0, 2]), true);
    assert.equal(hasSafePath([1, 2]), true);
    assert.equal(hasSafePath([0, 1, 2]), false);
    assert.equal(hasSafePath(["left", "center", "right"]), false);
  });

  it("always leaves at least one safe lane during random or constrained selection", () => {
    for (let i = 0; i < 40; i += 1) {
      const lanes = selectFairObstacleLanes({ count: 2 });
      assert.ok(lanes.length >= 1 && lanes.length <= 2);
      assert.equal(hasSafePath(lanes), true);
    }

    // Even if two lanes are already blocked, selecting a new wave keeps at least 1 safe lane
    const constrained = selectFairObstacleLanes({
      count: 2,
      occupiedLanes: [0, 2],
    });
    assert.equal(hasSafePath([...constrained, 0, 2]), true);
  });

  it("throws when explicitly asked to generate an unfair 3-lane obstacle wave", () => {
    assert.throws(
      () =>
        createWarningAndObstacles({
          lanes: [0, 1, 2],
          trackConfig: track,
        }),
      /safe/i
    );
  });
});

describe("Phase 7 - Hidden State, Warning Timing, and Movement", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("keeps obstacles hidden until their associated warning completes, then reveals and moves them", () => {
    const { warning, obstacles } = createWarningAndObstacles({
      lanes: ["left", "right"],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.5,
      trackConfig: track,
    });

    assert.equal(obstacles.length, 2);
    for (const obs of obstacles) {
      assert.equal(obs.visible, false);
      assert.equal(obs.visibilityState, "hidden");
      assert.equal(obs.warningId, warning.id);
      assert.equal(doesWarningMatchHazard(warning, obs), true);
    }

    let warningIndicators = [warning];
    let activeObstacles = obstacles;
    const initialY = activeObstacles[0].y;

    // Halfway through warning: warning still active, obstacles stay hidden & stationary
    ({ warningIndicators, obstacles: activeObstacles } = stepObstacleSystem(
      { warningIndicators, obstacles: activeObstacles },
      0.75,
      track
    ));
    assert.equal(warningIndicators.length, 1);
    assert.equal(activeObstacles[0].visible, false);
    assert.equal(activeObstacles[0].visibilityState, "hidden");
    assert.equal(activeObstacles[0].y, initialY);

    // Warning completes: warning expires, obstacles become visible and begin moving down
    ({ warningIndicators, obstacles: activeObstacles } = stepObstacleSystem(
      { warningIndicators, obstacles: activeObstacles },
      0.75,
      track
    ));
    assert.equal(warningIndicators.length, 0);
    for (const obs of activeObstacles) {
      assert.equal(obs.visible, true);
      assert.equal(obs.visibilityState, "visible");
    }

    // Advance visible obstacles down the lane
    ({ warningIndicators, obstacles: activeObstacles } = stepObstacleSystem(
      { warningIndicators, obstacles: activeObstacles },
      0.5,
      track
    ));
    assert.ok(activeObstacles[0].y > initialY, "Visible obstacle should move down the track");
  });

  it("removes obstacles cleanly once they exit the bottom of the canvas", () => {
    const obs = createObstacle({
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      targetLane: 1,
      warningId: "w-exit",
      y: CANVAS_HEIGHT - 10,
      trackConfig: track,
    });
    obs.visible = true;
    obs.visibilityState = "visible";

    const remaining = updateObstaclePositions([obs], 1.0, track);
    assert.equal(remaining.length, 0);
  });
});

describe("Phase 7 - Obstacle Rendering Visibility Gate", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("does not draw hidden obstacles and renders visible obstacles across all 5 types", () => {
    const hiddenCtx = createObstacleMockContext();
    const hiddenObs = createObstacle({
      type: OBSTACLE_TYPES.ROADBLOCK,
      targetLane: 1,
      warningId: "w-hidden",
      y: 120,
      trackConfig: track,
    });

    renderObstacle(hiddenCtx, hiddenObs);
    assert.equal(hiddenCtx.calls.length, 0, "Hidden obstacle must not be drawn");

    for (const type of Object.values(OBSTACLE_TYPES)) {
      const visCtx = createObstacleMockContext();
      const visObs = createObstacle({
        type,
        targetLane: 1,
        warningId: `w-${type}`,
        y: 180,
        trackConfig: track,
      });
      visObs.visible = true;
      visObs.visibilityState = "visible";

      renderObstacles(visCtx, [visObs]);
      assert.ok(visCtx.calls.length > 0, `Expected visible ${type} obstacle to draw`);
    }

    const envCtx = createObstacleMockContext();
    const visibleBarrier = createObstacle({
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      targetLane: 0,
      warningId: "w-env",
      y: 200,
      trackConfig: track,
    });
    visibleBarrier.visible = true;
    visibleBarrier.visibilityState = "visible";

    renderRacingEnvironment(envCtx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scrollOffset: 0,
      obstacles: [hiddenObs, visibleBarrier],
    });
    assert.ok(envCtx.calls.some(([name]) => name === "fillRect"));
  });
});
