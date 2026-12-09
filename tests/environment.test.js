import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  calculateResponsiveDimensions,
  resizeCanvas,
} from "../src/canvas.js";
import {
  SCROLL_CYCLE_PX,
  computeTrackLayout,
  advanceScrollOffset,
  renderBackgroundScenery,
  renderRoad,
  renderRoadBoundaries,
  renderLaneMarkings,
  renderLightingEffects,
  renderRacingEnvironment,
} from "../src/renderer.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createRichMockContext() {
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
    shadowColor: "",
    shadowBlur: 0,
    save() {
      calls.push(["save"]);
    },
    restore() {
      calls.push(["restore"]);
    },
    setTransform(...args) {
      calls.push(["setTransform", ...args]);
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
      const grad = makeGradient("linear");
      calls.push(["createLinearGradient", ...args]);
      return grad;
    },
    createRadialGradient(...args) {
      const grad = makeGradient("radial");
      calls.push(["createRadialGradient", ...args]);
      return grad;
    },
  };
}

describe("Phase 2 - Three-Lane Track Layout", () => {
  it("places a central racing road occupying the main portion of the canvas with three equal lanes", () => {
    const layout = computeTrackLayout(CANVAS_WIDTH, CANVAS_HEIGHT);

    assert.equal(layout.laneCount, 3);
    assert.equal(layout.lanes.length, 3);
    assert.ok(layout.roadWidth > CANVAS_WIDTH * 0.5, "Road should occupy the main portion of the canvas");
    assert.ok(layout.roadX > 0, "Should leave room for left boundary and background scenery");
    assert.equal(
      Math.round(layout.roadX + layout.roadWidth + layout.rightShoulderWidth),
      CANVAS_WIDTH
    );

    const expectedLaneWidth = layout.roadWidth / 3;
    assert.equal(layout.laneWidth, expectedLaneWidth);

    layout.lanes.forEach((lane, index) => {
      assert.equal(lane.index, index);
      assert.equal(lane.width, expectedLaneWidth);
      assert.equal(lane.x, layout.roadX + index * expectedLaneWidth);
      assert.equal(lane.centerX, lane.x + expectedLaneWidth / 2);
    });

    assert.deepEqual(layout.playArea, {
      x: layout.roadX,
      y: 0,
      width: layout.roadWidth,
      height: CANVAS_HEIGHT,
    });
  });
});

describe("Phase 2 - Responsive Canvas Dimensions", () => {
  it("preserves aspect ratio without distortion across desktop and mobile sizes", () => {
    const baseRatio = CANVAS_WIDTH / CANVAS_HEIGHT;

    const wide = calculateResponsiveDimensions(1200, 800);
    assert.ok(wide.cssWidth <= 1200 && wide.cssHeight <= 800);
    assert.ok(Math.abs(wide.cssWidth / wide.cssHeight - baseRatio) < 0.01);

    const narrow = calculateResponsiveDimensions(320, 700);
    assert.ok(narrow.cssWidth <= 320 && narrow.cssHeight <= 700);
    assert.ok(Math.abs(narrow.cssWidth / narrow.cssHeight - baseRatio) < 0.01);

    const shortViewport = calculateResponsiveDimensions(800, 400);
    assert.ok(shortViewport.cssWidth <= 800 && shortViewport.cssHeight <= 400);
    assert.ok(Math.abs(shortViewport.cssWidth / shortViewport.cssHeight - baseRatio) < 0.01);
  });

  it("resizes canvas CSS dimensions and backing store with DPR transform without distortion", () => {
    const ctx = createRichMockContext();
    const canvas = {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      style: {},
      getContext: (type) => (type === "2d" ? ctx : null),
    };

    const result = resizeCanvas(canvas, ctx, 360, 640, 2);

    assert.equal(result.cssWidth, 360);
    assert.equal(result.cssHeight, 480);
    assert.equal(canvas.style.width, "360px");
    assert.equal(canvas.style.height, "480px");
    assert.equal(canvas.width, 720);
    assert.equal(canvas.height, 960);

    const transformCall = ctx.calls.find(([name]) => name === "setTransform");
    assert.ok(transformCall, "Expected setTransform to scale logical coordinates to DPR backing buffer");
    assert.equal(transformCall[1], 720 / CANVAS_WIDTH);
    assert.equal(transformCall[4], 960 / CANVAS_HEIGHT);
  });
});

describe("Phase 2 - Smooth Scrolling and Rendering Functions", () => {
  it("wraps scroll offset cleanly within the repeating cycle", () => {
    const next = advanceScrollOffset(SCROLL_CYCLE_PX - 10, 200, 0.1);
    assert.ok(next >= 0 && next < SCROLL_CYCLE_PX);
    assert.equal(next, 10);

    assert.equal(advanceScrollOffset(20, 200, 0), 20);
  });

  it("renders background scenery, road, boundaries, white lane markings, and lighting effects", () => {
    const ctx = createRichMockContext();
    const layout = computeTrackLayout(CANVAS_WIDTH, CANVAS_HEIGHT);

    renderBackgroundScenery(ctx, layout, 24);
    assert.ok(ctx.calls.some(([name]) => name === "fillRect"), "Scenery should paint verges and elements");

    const beforeRoad = ctx.calls.length;
    renderRoad(ctx, layout);
    assert.ok(ctx.calls.slice(beforeRoad).some(([name]) => name === "fillRect"), "Road should paint asphalt");

    const beforeBounds = ctx.calls.length;
    renderRoadBoundaries(ctx, layout, 24);
    assert.ok(ctx.calls.slice(beforeBounds).some(([name]) => name === "stroke"), "Boundaries should draw edge rails");

    const beforeLanes = ctx.calls.length;
    renderLaneMarkings(ctx, layout, 24);
    const laneStrokeCalls = ctx.calls.slice(beforeLanes).filter(([name]) => name === "stroke");
    assert.ok(laneStrokeCalls.length >= 2, "Should draw markings dividing the three lanes");

    const beforeLights = ctx.calls.length;
    renderLightingEffects(ctx, layout, 24);
    assert.ok(ctx.calls.length > beforeLights, "Should render subtle lighting effects");
  });

  it("orchestrates the full Phase 2 racing environment cleanly", () => {
    const ctx = createRichMockContext();

    renderRacingEnvironment(ctx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scrollOffset: 40,
    });

    assert.equal(ctx.calls[0][0], "save");
    assert.equal(ctx.calls[ctx.calls.length - 1][0], "restore");
    assert.ok(ctx.calls.some(([name]) => name === "clearRect"));
    assert.ok(ctx.calls.some(([name]) => name === "setLineDash"));
  });

  it("maintains aspect-ratio preservation in style.css for responsive canvas display", async () => {
    const css = await readFile(path.join(projectRoot, "style.css"), "utf8");
    assert.match(css, /aspect-ratio:\s*3\s*\/\s*4/i);
  });
});
