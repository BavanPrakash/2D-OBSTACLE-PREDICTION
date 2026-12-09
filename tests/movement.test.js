import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig, getLaneCoordinates, isObjectInValidLane } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import {
  canMoveLeft,
  canMoveRight,
  movePlayerLeft,
  movePlayerRight,
  movePlayerToLane,
  movePlayerByDirection,
  updatePlayerMovement,
} from "../src/movement.js";
import { mapKeyToDirection, createInputController } from "../src/input.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    dispatch(type, event = {}) {
      const evt = {
        preventDefault() {
          evt.defaultPrevented = true;
        },
        defaultPrevented: false,
        ...event,
      };
      for (const handler of listeners.get(type) ?? []) {
        handler(evt);
      }
      return evt;
    },
  };
}

describe("Phase 5 - Player Lane Movement and Boundary Restrictions", () => {
  it("moves left and right across the three lanes and stops at track boundaries", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const player = createPlayer({ trackConfig: track });

    assert.equal(player.currentLane, 1);
    assert.equal(canMoveLeft(player), true);
    assert.equal(canMoveRight(player), true);

    // Move left: center (1) -> left (0)
    const moveLeft1 = movePlayerLeft(player, track);
    assert.equal(moveLeft1.moved, true);
    assert.equal(player.currentLane, 0);
    assert.equal(player.laneId, "left");
    assert.equal(canMoveLeft(player), false);

    // Attempt to move past left boundary -> blocked
    const moveLeftBlocked = movePlayerLeft(player, track);
    assert.equal(moveLeftBlocked.moved, false);
    assert.equal(moveLeftBlocked.reason, "left-boundary");
    assert.equal(player.currentLane, 0);

    // Move right twice: left (0) -> center (1) -> right (2)
    assert.equal(movePlayerRight(player, track).moved, true);
    assert.equal(player.currentLane, 1);
    assert.equal(movePlayerRight(player, track).moved, true);
    assert.equal(player.currentLane, 2);
    assert.equal(player.laneId, "right");
    assert.equal(canMoveRight(player), false);

    // Attempt to move past right boundary -> blocked
    const moveRightBlocked = movePlayerRight(player, track);
    assert.equal(moveRightBlocked.moved, false);
    assert.equal(moveRightBlocked.reason, "right-boundary");
    assert.equal(player.currentLane, 2);
  });

  it("rejects invalid lanes and invalid movement directions safely", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const player = createPlayer({ trackConfig: track });

    assert.equal(movePlayerToLane(player, -1, track).moved, false);
    assert.equal(movePlayerToLane(player, 3, track).moved, false);
    assert.equal(movePlayerToLane(player, "shoulder", track).moved, false);
    assert.equal(movePlayerByDirection(player, "up", track).moved, false);
    assert.equal(movePlayerByDirection(player, null, track).moved, false);

    assert.equal(player.currentLane, 1);
    assert.equal(isObjectInValidLane(player, track), true);
  });

  it("animates lane switching smoothly toward targetX without leaving the playable road", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const player = createPlayer({ trackConfig: track });
    const leftLane = getLaneCoordinates("left", track);
    const expectedLeftX = leftLane.centerX - player.width / 2;

    movePlayerLeft(player, track);
    assert.equal(player.isMoving, true);
    assert.equal(player.targetX, expectedLeftX);

    // Partial frame step moves horizontally toward left lane and sets tilt
    updatePlayerMovement(player, 0.05, track);
    assert.ok(player.x < getLaneCoordinates("center", track).centerX - player.width / 2);
    assert.ok(player.x >= expectedLeftX);
    assert.ok(player.tiltAngle < 0, "Expected slight left banking tilt while moving left");
    assert.ok(player.x >= track.roadX && player.x + player.width <= track.roadX + track.roadWidth);

    // Finish transition
    updatePlayerMovement(player, 1.0, track);
    assert.equal(player.x, expectedLeftX);
    assert.equal(player.centerX, leftLane.centerX);
    assert.equal(player.isMoving, false);
    assert.equal(player.tiltAngle, 0);
  });
});

describe("Phase 5 - Independent Input Controller (Keyboard & Mobile Touch)", () => {
  it("maps ArrowLeft, ArrowRight, A, and D keys accurately and ignores invalid keys", () => {
    assert.equal(mapKeyToDirection({ key: "ArrowLeft" }), "left");
    assert.equal(mapKeyToDirection({ key: "ArrowRight" }), "right");
    assert.equal(mapKeyToDirection({ key: "a" }), "left");
    assert.equal(mapKeyToDirection({ key: "A" }), "left");
    assert.equal(mapKeyToDirection({ key: "d" }), "right");
    assert.equal(mapKeyToDirection({ key: "D" }), "right");
    assert.equal(mapKeyToDirection({ key: "w" }), null);
    assert.equal(mapKeyToDirection({ key: "Space" }), null);
    assert.equal(mapKeyToDirection(null), null);
  });

  it("prevents accidental repeated keyboard input when a key is held down", () => {
    const keyboardTarget = createMockEventTarget();
    const moves = [];

    const controller = createInputController({
      keyboardTarget,
      onMove: (dir) => moves.push(dir),
    });

    const first = keyboardTarget.dispatch("keydown", { key: "ArrowLeft", repeat: false });
    const repeated = keyboardTarget.dispatch("keydown", { key: "ArrowLeft", repeat: true });
    const heldDuplicate = keyboardTarget.dispatch("keydown", { key: "ArrowLeft", repeat: false });
    keyboardTarget.dispatch("keyup", { key: "ArrowLeft" });
    keyboardTarget.dispatch("keydown", { key: "a", repeat: false });
    keyboardTarget.dispatch("keydown", { key: "w", repeat: false });

    assert.equal(first.defaultPrevented, true);
    assert.equal(repeated.defaultPrevented, true);
    assert.equal(heldDuplicate.defaultPrevented, true);
    assert.deepEqual(moves, ["left", "left"]);

    controller.destroy();
  });

  it("handles mobile touch/pointer controls and prevents accidental double triggers", () => {
    const keyboardTarget = createMockEventTarget();
    const leftButton = createMockEventTarget();
    const rightButton = createMockEventTarget();
    const moves = [];
    let currentTime = 1000;

    const controller = createInputController({
      keyboardTarget,
      leftButton,
      rightButton,
      now: () => currentTime,
      touchDebounceMs: 80,
      onMove: (dir) => moves.push(dir),
    });

    // Touchstart followed immediately by synthetic click -> should trigger once
    leftButton.dispatch("touchstart");
    leftButton.dispatch("click");
    assert.deepEqual(moves, ["left"]);

    // Accidental immediate second tap within debounce -> ignored
    currentTime += 30;
    leftButton.dispatch("touchstart");
    assert.deepEqual(moves, ["left"]);

    // Deliberate tap after debounce window -> triggers right
    currentTime += 120;
    rightButton.dispatch("pointerdown");
    rightButton.dispatch("click");
    assert.deepEqual(moves, ["left", "right"]);

    controller.destroy();
  });

  it("includes mobile left and right control buttons in index.html", async () => {
    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']btn-move-left["']/i);
    assert.match(html, /id=["']btn-move-right["']/i);
  });
});
