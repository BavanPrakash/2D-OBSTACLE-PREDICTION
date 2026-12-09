import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import { movePlayerLeft, movePlayerRight, updatePlayerMovement } from "../src/movement.js";
import { createWarningIndicator, WARNING_TYPES } from "../src/warnings.js";
import { OBSTACLE_TYPES, createObstacle, createWarningAndObstacles } from "../src/obstacles.js";
import { renderRacingEnvironment } from "../src/renderer.js";
import {
  boxesIntersect,
  getSafeLanesForWarning,
  isPlayerInSafeLane,
  recordLaneDecision,
  getPredictionAccuracy,
  evaluatePredictionForWarning,
  checkPlayerObstacleCollisions,
  stepPredictionMechanics,
  renderPredictionFeedback,
} from "../src/prediction.js";

function createPredictionMockContext() {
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
    fillText(...args) {
      calls.push(["fillText", ...args]);
    },
  };
}

describe("Phase 8 - Safe-Lane Calculations and Lane Decision Tracking", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("computes remaining safe lanes for single-lane and multi-lane warnings", () => {
    const centerWarn = createWarningIndicator({ targetLane: 1, trackConfig: track });
    const multiWarn = createWarningIndicator({
      type: WARNING_TYPES.MULTI_LANE,
      targetLanes: [0, 2],
      trackConfig: track,
    });

    assert.deepEqual(getSafeLanesForWarning(centerWarn), [0, 2]);
    assert.deepEqual(getSafeLanesForWarning(multiWarn), [1]);

    const player = createPlayer({ trackConfig: track, lane: 1 });
    assert.equal(isPlayerInSafeLane(player, centerWarn), false);
    assert.equal(isPlayerInSafeLane(player, multiWarn), true);
  });

  it("tracks player lane decisions and computes prediction accuracy", () => {
    const warn = createWarningIndicator({ targetLane: 1, trackConfig: track });
    const decisions = [];

    const entry = recordLaneDecision(decisions, {
      fromLane: 1,
      toLane: 0,
      activeWarnings: [warn],
      time: 1.2,
    });

    assert.equal(decisions.length, 1);
    assert.equal(entry.fromLane, 1);
    assert.equal(entry.toLane, 0);
    assert.equal(entry.safeForActiveWarnings, true);

    assert.equal(getPredictionAccuracy({ predictionCount: 0, successfulPredictions: 0 }), 0);
    assert.equal(getPredictionAccuracy({ predictionCount: 4, successfulPredictions: 3 }), 75);
  });
});

describe("Phase 8 - Prediction Evaluation (Success and Incorrect Decisions)", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("rewards a successful prediction when player moves to a safe lane before obstacle reveals", () => {
    const state = {
      status: "playing",
      score: 0,
      lives: 3,
      time: 0,
      player: createPlayer({ trackConfig: track, lane: 1 }),
      obstacles: [],
      warningIndicators: [],
      predictionCount: 0,
      successfulPredictions: 0,
    };

    const { warning, obstacles } = createWarningAndObstacles({
      lanes: [1],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.0,
      trackConfig: track,
    });
    state.warningIndicators.push(warning);
    state.obstacles.push(...obstacles);

    // Player observes center warning and moves to left safe lane
    movePlayerLeft(state.player, track);
    updatePlayerMovement(state.player, 1.0, track);

    const result = stepPredictionMechanics(state, [], 1.0, track);

    assert.equal(state.predictionCount, 1);
    assert.equal(state.successfulPredictions, 1);
    assert.equal(state.lives, 3);
    assert.equal(state.obstacles[0].visible, true);
    assert.ok(result.feedbackEffects.some((fx) => fx.type === "success"));
  });

  it("applies warning feedback and penalty when player remains in the dangerous lane", () => {
    const state = {
      status: "playing",
      score: 50,
      lives: 3,
      time: 0,
      player: createPlayer({ trackConfig: track, lane: 1 }),
      obstacles: [],
      warningIndicators: [],
      predictionCount: 0,
      successfulPredictions: 0,
    };

    const warn = createWarningIndicator({ targetLane: 1, duration: 1.0, trackConfig: track });
    const evalResult = evaluatePredictionForWarning(state, warn);

    assert.equal(evalResult.success, false);
    assert.equal(state.predictionCount, 1);
    assert.equal(state.successfulPredictions, 0);
    assert.ok(state.score < 50, "Expected penalty to reduce score on wrong lane decision");
    assert.equal(evalResult.feedback.type, "warning");
  });
});

describe("Phase 8 - Bounding-Box Collision Detection", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("detects AABB overlap accurately and ignores hidden obstacles", () => {
    assert.equal(
      boxesIntersect({ x: 0, y: 0, width: 20, height: 20 }, { x: 10, y: 10, width: 20, height: 20 }),
      true
    );
    assert.equal(
      boxesIntersect({ x: 0, y: 0, width: 20, height: 20 }, { x: 25, y: 0, width: 20, height: 20 }),
      false
    );

    const player = createPlayer({ trackConfig: track, lane: 1 });
    const hiddenObs = createObstacle({
      type: OBSTACLE_TYPES.ROADBLOCK,
      targetLane: 1,
      warningId: "w-h",
      y: player.y,
      trackConfig: track,
    });

    // Hidden obstacles must never trigger collision
    const hiddenCheck = checkPlayerObstacleCollisions(player, [hiddenObs]);
    assert.equal(hiddenCheck.hit, false);

    // Visible overlapping obstacle triggers collision once
    const visibleObs = { ...hiddenObs, visible: true, visibilityState: "visible" };
    const hitCheck = checkPlayerObstacleCollisions(player, [visibleObs]);
    assert.equal(hitCheck.hit, true);
    assert.equal(hitCheck.collisions.length, 1);
    assert.equal(hitCheck.updatedObstacles[0].collided, true);

    // Same collided obstacle must not hit again on subsequent frames
    const secondCheck = checkPlayerObstacleCollisions(player, hitCheck.updatedObstacles);
    assert.equal(secondCheck.hit, false);
  });

  it("decrements lives and sets gameover when player collides with a visible obstacle", () => {
    const player = createPlayer({ trackConfig: track, lane: 1 });
    const obs = createObstacle({
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      targetLane: 1,
      warningId: "w-hit",
      y: player.y + 10,
      trackConfig: track,
    });
    obs.visible = true;
    obs.visibilityState = "visible";

    const state = {
      status: "playing",
      score: 0,
      lives: 1,
      time: 0,
      player,
      obstacles: [obs],
      warningIndicators: [],
      predictionCount: 0,
      successfulPredictions: 0,
    };

    const result = stepPredictionMechanics(state, [], 0.016, track);

    assert.equal(state.lives, 0);
    assert.equal(state.status, "gameover");
    assert.ok(result.feedbackEffects.some((fx) => fx.type === "collision"));
  });
});

describe("Phase 8 - Prediction Feedback Rendering", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("renders positive green success feedback and warning/collision alerts on Canvas", () => {
    const ctx = createPredictionMockContext();
    const fxList = [
      {
        id: "fx-1",
        type: "success",
        message: "SAFE PREDICTION!",
        lane: 0,
        duration: 1.0,
        elapsed: 0.1,
      },
      {
        id: "fx-2",
        type: "warning",
        message: "DANGER LANE!",
        lane: 1,
        duration: 1.0,
        elapsed: 0.2,
      },
    ];

    renderPredictionFeedback(ctx, fxList, track);

    assert.ok(ctx.calls.some(([name]) => name === "fillRect"));
    assert.ok(ctx.calls.some(([name, text]) => name === "fillText" && text === "SAFE PREDICTION!"));

    const envCtx = createPredictionMockContext();
    renderRacingEnvironment(envCtx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scrollOffset: 0,
      feedbackEffects: fxList,
    });
    assert.ok(envCtx.calls.some(([name, text]) => name === "fillText" && text === "SAFE PREDICTION!"));
  });
});
