import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig, getLaneCoordinates, isObjectInValidLane } from "../src/lanes.js";
import {
  PLAYER_WIDTH,
  PLAYER_HEIGHT,
  DEFAULT_PLAYER_SPEED,
  createPlayer,
  getPlayerCollisionBounds,
  computeCarAnimationState,
  renderPlayerCar,
} from "../src/player.js";
import { initGame } from "../game.js";

function createPlayerMockContext() {
  const calls = [];
  const makeGradient = (kind) => ({
    kind,
    stops: [],
    addColorStop(offset, color) {
      this.stops.push([offset, color]);
    },
  });

  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    lineDashOffset: 0,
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
    roundRect(...args) {
      calls.push(["roundRect", ...args]);
    },
    arc(...args) {
      calls.push(["arc", ...args]);
    },
    fill() {
      calls.push(["fill"]);
    },
    stroke() {
      calls.push(["stroke"]);
    },
    createLinearGradient(...args) {
      calls.push(["createLinearGradient", ...args]);
      return makeGradient("linear");
    },
    createRadialGradient(...args) {
      calls.push(["createRadialGradient", ...args]);
      return makeGradient("radial");
    },
  };
}

describe("Phase 4 - Player Initialization and Default Properties", () => {
  it("creates a player object with all required properties", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const player = createPlayer({ trackConfig: track });

    assert.equal(typeof player.x, "number");
    assert.equal(typeof player.y, "number");
    assert.equal(player.width, PLAYER_WIDTH);
    assert.equal(player.height, PLAYER_HEIGHT);
    assert.equal(player.currentLane, 1);
    assert.equal(player.laneId, "center");
    assert.equal(player.speed, DEFAULT_PLAYER_SPEED);
    assert.ok(player.speed > 0);
    assert.ok(player.collision && typeof player.collision === "object");
    assert.equal(player.collision.collidable, true);
    assert.ok(player.collision.width > 0 && player.collision.width <= player.width);
    assert.ok(player.collision.height > 0 && player.collision.height <= player.height);
  });

  it("positions the player initially in the center lane near the bottom of the screen", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const centerLane = getLaneCoordinates("center", track);
    const player = createPlayer({ trackConfig: track });

    assert.equal(player.currentLane, 1);
    assert.equal(player.centerX, centerLane.centerX);
    assert.equal(player.x, centerLane.centerX - player.width / 2);
    assert.ok(player.y > CANVAS_HEIGHT * 0.7, "Player should start near the bottom of the screen");
    assert.ok(player.y + player.height < CANVAS_HEIGHT, "Player should fit cleanly inside the canvas");
    assert.equal(isObjectInValidLane(player, track), true);
  });

  it("computes accurate collision bounds relative to player position", () => {
    const player = createPlayer();
    const bounds = getPlayerCollisionBounds(player);

    assert.equal(bounds.x, player.x + player.collision.offsetX);
    assert.equal(bounds.y, player.y + player.collision.offsetY);
    assert.equal(bounds.width, player.collision.width);
    assert.equal(bounds.height, player.collision.height);
  });
});

describe("Phase 4 - Player Car Animation and Rendering", () => {
  it("computes subtle visual animation values over time without mutating player position", () => {
    const animA = computeCarAnimationState(0);
    const animB = computeCarAnimationState(0.25);

    assert.ok(animA.exhaustPulse >= 0 && animA.exhaustPulse <= 1);
    assert.ok(animB.exhaustPulse >= 0 && animB.exhaustPulse <= 1);
    assert.ok(animA.headlightAlpha > 0 && animA.headlightAlpha <= 1);
    assert.notEqual(animA.chassisOffsetY, animB.chassisOffsetY);
  });

  it("renders the top-down car body, wheels, windshield, and headlights onto the canvas", () => {
    const ctx = createPlayerMockContext();
    const player = createPlayer();

    renderPlayerCar(ctx, player, 0.15);

    assert.equal(ctx.calls[0][0], "save");
    assert.equal(ctx.calls[ctx.calls.length - 1][0], "restore");

    const rectPrimitives = ctx.calls.filter(
      ([name]) => name === "fillRect" || name === "roundRect"
    );
    const fillCalls = ctx.calls.filter(([name]) => name === "fill");

    assert.ok(rectPrimitives.length >= 6, "Expected wheels, body, trim, and headlights");
    assert.ok(fillCalls.length >= 2, "Expected headlight beams and windshield/chassis polygons");
  });

  it("initializes game.state.player in the center lane during initGame", () => {
    const ctx = createPlayerMockContext();
    const canvas = {
      width: 0,
      height: 0,
      getContext: (type) => (type === "2d" ? ctx : null),
    };

    const game = initGame({ canvas, animate: false });

    assert.ok(game.state.player, "Expected initGame to create the player object");
    assert.equal(game.state.player.currentLane, 1);
    assert.equal(game.state.player.laneId, "center");
    assert.equal(isObjectInValidLane(game.state.player), true);
  });
});
