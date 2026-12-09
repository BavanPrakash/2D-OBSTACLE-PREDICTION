import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { renderRacingEnvironment } from "../src/renderer.js";
import {
  WARNING_TYPES,
  DEFAULT_WARNING_DURATION,
  createWarningIndicator,
  getWarningLanes,
  stepWarningIndicator,
  updateWarningIndicators,
  findWarningByHazardId,
  getWarningsForLane,
  doesWarningMatchHazard,
  computeWarningAnimationState,
  renderWarningIndicator,
  renderWarningIndicators,
} from "../src/warnings.js";

function createWarningMockContext() {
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

describe("Phase 6 - Warning Creation and Required Properties", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("creates single-lane warnings with all required fields", () => {
    const leftWarn = createWarningIndicator({
      id: "warn-left-1",
      targetLane: "left",
      createdAt: 1.5,
      duration: 2.0,
      hazardId: "haz-101",
      trackConfig: track,
    });

    assert.equal(leftWarn.id, "warn-left-1");
    assert.equal(leftWarn.targetLane, 0);
    assert.equal(leftWarn.type, WARNING_TYPES.LEFT_LANE);
    assert.equal(leftWarn.createdAt, 1.5);
    assert.equal(leftWarn.duration, 2.0);
    assert.equal(leftWarn.hazardId, "haz-101");
    assert.equal(leftWarn.remaining, 2.0);
    assert.equal(leftWarn.expired, false);
    assert.deepEqual(getWarningLanes(leftWarn), [0]);

    const centerWarn = createWarningIndicator({
      targetLane: 1,
      hazardId: "haz-102",
      trackConfig: track,
    });
    assert.equal(centerWarn.type, WARNING_TYPES.CENTER_LANE);
    assert.equal(centerWarn.duration, DEFAULT_WARNING_DURATION);

    const rightWarn = createWarningIndicator({
      targetLane: "right",
      hazardId: "haz-103",
      trackConfig: track,
    });
    assert.equal(rightWarn.type, WARNING_TYPES.RIGHT_LANE);
  });

  it("supports multiple-lane warnings and special hazard warnings", () => {
    const multiWarn = createWarningIndicator({
      id: "warn-multi-1",
      type: WARNING_TYPES.MULTI_LANE,
      targetLanes: ["left", "right"],
      hazardId: "haz-multi-1",
      trackConfig: track,
    });

    assert.equal(multiWarn.type, WARNING_TYPES.MULTI_LANE);
    assert.deepEqual(getWarningLanes(multiWarn), [0, 2]);
    assert.equal(multiWarn.hazardId, "haz-multi-1");

    const specialWarn = createWarningIndicator({
      id: "warn-spec-1",
      type: WARNING_TYPES.SPECIAL_HAZARD,
      targetLane: 1,
      hazardId: "haz-special-1",
      duration: 1.8,
      trackConfig: track,
    });

    assert.equal(specialWarn.type, WARNING_TYPES.SPECIAL_HAZARD);
    assert.equal(specialWarn.targetLane, 1);
    assert.equal(specialWarn.duration, 1.8);
  });

  it("rejects invalid lanes, types, or non-positive durations", () => {
    assert.throws(() => createWarningIndicator({ targetLane: 5, hazardId: "h1" }), /lane/i);
    assert.throws(() => createWarningIndicator({ targetLanes: [], hazardId: "h1" }), /lane/i);
    assert.throws(
      () => createWarningIndicator({ targetLane: 0, type: "unknown-type", hazardId: "h1" }),
      /warning type/i
    );
    assert.throws(
      () => createWarningIndicator({ targetLane: 0, duration: 0, hazardId: "h1" }),
      /duration/i
    );
  });
});

describe("Phase 6 - Warning Timers and Warning-to-Hazard Association", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("advances warning countdown timers and expires warnings cleanly when duration elapses", () => {
    const w1 = createWarningIndicator({
      id: "w1",
      targetLane: 0,
      duration: 1.2,
      hazardId: "h1",
      trackConfig: track,
    });
    const w2 = createWarningIndicator({
      id: "w2",
      targetLane: 2,
      duration: 2.0,
      hazardId: "h2",
      trackConfig: track,
    });

    const stepped = stepWarningIndicator(w1, 0.6);
    assert.equal(stepped.elapsed, 0.6);
    assert.ok(Math.abs(stepped.remaining - 0.6) < 1e-6);
    assert.ok(Math.abs(stepped.progress - 0.5) < 1e-6);
    assert.equal(stepped.expired, false);

    const firstUpdate = updateWarningIndicators([w1, w2], 1.2);
    assert.equal(firstUpdate.active.length, 1);
    assert.equal(firstUpdate.expired.length, 1);
    assert.equal(firstUpdate.expired[0].id, "w1");
    assert.equal(firstUpdate.active[0].id, "w2");
    assert.ok(Math.abs(firstUpdate.active[0].remaining - 0.8) < 1e-6);
  });

  it("accurately associates warnings with lanes and future hazard IDs", () => {
    const wLeft = createWarningIndicator({
      id: "w-left",
      targetLane: "left",
      hazardId: "haz-A",
      trackConfig: track,
    });
    const wMulti = createWarningIndicator({
      id: "w-multi",
      type: WARNING_TYPES.MULTI_LANE,
      targetLanes: [1, 2],
      hazardId: "haz-B",
      trackConfig: track,
    });

    const warnings = [wLeft, wMulti];

    assert.strictEqual(findWarningByHazardId(warnings, "haz-A"), wLeft);
    assert.strictEqual(findWarningByHazardId(warnings, "haz-B"), wMulti);
    assert.equal(findWarningByHazardId(warnings, "haz-missing"), null);

    assert.deepEqual(getWarningsForLane(warnings, "left"), [wLeft]);
    assert.deepEqual(getWarningsForLane(warnings, "center"), [wMulti]);
    assert.deepEqual(getWarningsForLane(warnings, 2), [wMulti]);

    assert.equal(doesWarningMatchHazard(wLeft, { id: "haz-A", lane: 0 }), true);
    assert.equal(doesWarningMatchHazard(wLeft, { id: "haz-A", lane: 2 }), false);
    assert.equal(doesWarningMatchHazard(wLeft, { id: "haz-B", lane: 0 }), false);
    assert.equal(doesWarningMatchHazard(wMulti, { id: "haz-B", lane: 2 }), true);
  });
});

describe("Phase 6 - Warning Animations and Rendering", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("computes flashing pulse, arrow offset, and countdown ring values", () => {
    const warning = createWarningIndicator({
      targetLane: 1,
      duration: 2.0,
      hazardId: "haz-anim",
      trackConfig: track,
    });
    const halfElapsed = stepWarningIndicator(warning, 1.0);

    const anim0 = computeWarningAnimationState(warning, 0);
    const animHalf = computeWarningAnimationState(halfElapsed, 0.2);

    assert.ok(anim0.flashAlpha > 0 && anim0.flashAlpha <= 1);
    assert.equal(anim0.countdownRatio, 1);
    assert.ok(Math.abs(animHalf.countdownRatio - 0.5) < 1e-6);
    assert.notEqual(anim0.arrowOffsetY, animHalf.arrowOffsetY);
  });

  it("renders lane highlights, warning triangles, flashing arrows, and countdowns onto Canvas", () => {
    const ctx = createWarningMockContext();
    const special = createWarningIndicator({
      type: WARNING_TYPES.SPECIAL_HAZARD,
      targetLane: 1,
      hazardId: "haz-render",
      trackConfig: track,
    });

    renderWarningIndicator(ctx, special, track, 0.25);

    assert.equal(ctx.calls[0][0], "save");
    assert.equal(ctx.calls[ctx.calls.length - 1][0], "restore");
    assert.ok(ctx.calls.some(([name]) => name === "fillRect"), "Should draw colored lane highlight");
    assert.ok(ctx.calls.some(([name]) => name === "arc"), "Should draw countdown ring");
    assert.ok(
      ctx.calls.filter(([name]) => name === "moveTo").length >= 3 &&
        ctx.calls.filter(([name]) => name === "lineTo").length >= 6,
      "Should draw warning triangle and flashing directional arrows"
    );
    assert.ok(
      ctx.calls.some(([name, text]) => name === "fillText" && text === "!"),
      "Should draw warning exclamation symbol"
    );
  });

  it("integrates warning indicator rendering into renderRacingEnvironment", () => {
    const ctx = createWarningMockContext();
    const w1 = createWarningIndicator({
      targetLane: "left",
      hazardId: "h-env-1",
      trackConfig: track,
    });
    const w2 = createWarningIndicator({
      type: WARNING_TYPES.MULTI_LANE,
      targetLanes: [1, 2],
      hazardId: "h-env-2",
      trackConfig: track,
    });

    renderWarningIndicators(ctx, [w1, w2], track, 0.1);
    const standaloneCalls = ctx.calls.length;
    assert.ok(standaloneCalls > 0);

    const envCtx = createWarningMockContext();
    renderRacingEnvironment(envCtx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scrollOffset: 20,
      warningIndicators: [w1, w2],
      animationTime: 0.1,
    });
    assert.ok(envCtx.calls.some(([name, text]) => name === "fillText" && text === "!"));
  });
});
