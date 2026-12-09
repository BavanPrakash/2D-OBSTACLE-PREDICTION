import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { createInitialGameState, initGame } from "../game.js";
import { setupCanvas, renderInitialTrack, CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockContext() {
  const calls = [];
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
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
    setLineDash(segments) {
      calls.push(["setLineDash", segments]);
    },
    moveTo(...args) {
      calls.push(["moveTo", ...args]);
    },
    lineTo(...args) {
      calls.push(["lineTo", ...args]);
    },
    stroke() {
      calls.push(["stroke"]);
    },
  };
}

function createMockCanvas(ctx = createMockContext()) {
  return {
    width: 0,
    height: 0,
    getContext(type) {
      return type === "2d" ? ctx : null;
    },
  };
}

describe("Phase 1 - Initial Game State", () => {
  it("creates the exact initial game state required for Phase 1", () => {
    const state = createInitialGameState();

    assert.deepEqual(state, {
      currentLevel: 1,
      status: "playing",
      score: 0,
      lives: 3,
      time: 0,
      player: null,
      obstacles: [],
      warningIndicators: [],
      predictionCount: 0,
      successfulPredictions: 0,
    });
  });

  it("returns fresh array instances on each call to createInitialGameState", () => {
    const stateA = createInitialGameState();
    const stateB = createInitialGameState();

    assert.notStrictEqual(stateA, stateB);
    assert.notStrictEqual(stateA.obstacles, stateB.obstacles);
    assert.notStrictEqual(stateA.warningIndicators, stateB.warningIndicators);

    stateA.obstacles.push({ lane: 1 });
    assert.equal(stateB.obstacles.length, 0);
  });
});

describe("Phase 1 - Canvas Initialization", () => {
  it("configures canvas dimensions and returns a 2D context", () => {
    const mockCtx = createMockContext();
    const mockCanvas = createMockCanvas(mockCtx);

    const result = setupCanvas(mockCanvas);

    assert.equal(mockCanvas.width, CANVAS_WIDTH);
    assert.equal(mockCanvas.height, CANVAS_HEIGHT);
    assert.strictEqual(result.canvas, mockCanvas);
    assert.strictEqual(result.ctx, mockCtx);
    assert.equal(result.width, CANVAS_WIDTH);
    assert.equal(result.height, CANVAS_HEIGHT);
  });

  it("throws when canvas element is missing or does not support 2D context", () => {
    assert.throws(() => setupCanvas(null), /canvas/i);
    assert.throws(() => setupCanvas({ getContext: () => null }), /2d/i);
  });

  it("renders the three-lane track foundation onto the canvas context", () => {
    const mockCtx = createMockContext();

    renderInitialTrack(mockCtx, CANVAS_WIDTH, CANVAS_HEIGHT);

    const fillRectCalls = mockCtx.calls.filter(([name]) => name === "fillRect");
    const strokeCalls = mockCtx.calls.filter(([name]) => name === "stroke");
    const dashCalls = mockCtx.calls.filter(([name]) => name === "setLineDash");

    assert.ok(fillRectCalls.length >= 2, "Expected background and road fillRect calls");
    assert.ok(dashCalls.length >= 1, "Expected dashed lane divider styling");
    assert.ok(strokeCalls.length >= 4, "Expected outer track borders and two lane dividers");
  });
});

describe("Phase 1 - Game Initialization", () => {
  it("initializes canvas, renders track foundation, and returns initial state", () => {
    const mockCtx = createMockContext();
    const mockCanvas = createMockCanvas(mockCtx);

    const game = initGame({ canvas: mockCanvas });

    assert.equal(mockCanvas.width, CANVAS_WIDTH);
    assert.equal(mockCanvas.height, CANVAS_HEIGHT);
    assert.strictEqual(game.canvas, mockCanvas);
    assert.strictEqual(game.ctx, mockCtx);
    assert.deepEqual(game.state, {
      ...createInitialGameState(),
      player: game.state.player,
    });
    assert.ok(game.state.player && game.state.player.currentLane === 1);
    assert.ok(mockCtx.calls.length > 0, "Expected initGame to draw the initial track");
  });

  it("throws a clear error when initGame cannot find a canvas element", () => {
    assert.throws(() => initGame({ canvas: null }), /canvas/i);
  });
});

describe("Phase 1 - Entry Point Files", () => {
  it("configures index.html with stylesheet, canvas element, and ES module game.js", async () => {
    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");

    assert.match(html, /<link[^>]+href=["']\.?\/?style\.css["']/i);
    assert.match(html, /<canvas[^>]+id=["']gameCanvas["']/i);
    assert.match(html, /<script[^>]+type=["']module["'][^>]+src=["']\.?\/?game\.js["']/i);
  });

  it("provides style.css with dark racing theme styling", async () => {
    const css = await readFile(path.join(projectRoot, "style.css"), "utf8");

    assert.match(css, /#gameCanvas|canvas/i);
    assert.ok(css.trim().length > 0, "style.css should not be empty");
  });
});
