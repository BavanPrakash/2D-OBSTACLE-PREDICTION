import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  getViewportLayoutProfile,
} from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import {
  WARNING_STYLE_MAP,
  WARNING_TYPES,
  createWarningIndicator,
  renderWarningIndicator,
} from "../src/warnings.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createWarningCtx() {
  const calls = [];
  const texts = [];
  return {
    calls,
    texts,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    save() {
      calls.push(["save"]);
    },
    restore() {
      calls.push(["restore"]);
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
    setLineDash(dash) {
      calls.push(["setLineDash", dash]);
    },
    fillText(text, ...rest) {
      texts.push(text);
      calls.push(["fillText", text, ...rest]);
    },
  };
}

describe("Phase 19 - Responsive Viewport Canvas Sizing Across Devices", () => {
  const baseRatio = CANVAS_WIDTH / CANVAS_HEIGHT;

  it("scales canvas proportionally without overflow on phones, tablets, and desktops", () => {
    const scenarios = [
      { name: "small-mobile", vw: 360, vh: 640, stageW: 336, expectedType: "mobile" },
      { name: "modern-mobile", vw: 390, vh: 844, stageW: 360, expectedType: "mobile" },
      { name: "landscape-mobile", vw: 667, vh: 375, stageW: 520, expectedType: "tablet" },
      { name: "tablet", vw: 768, vh: 1024, stageW: 580, expectedType: "tablet" },
      { name: "desktop", vw: 1440, vh: 900, stageW: 540, expectedType: "desktop" },
    ];

    for (const scenario of scenarios) {
      const profile = getViewportLayoutProfile(scenario.vw, scenario.vh, scenario.stageW);
      assert.equal(profile.deviceType, scenario.expectedType, scenario.name);
      assert.ok(profile.availableWidth > 0 && profile.availableWidth <= scenario.vw, scenario.name);
      assert.ok(profile.availableHeight >= 180 && profile.availableHeight <= scenario.vh, scenario.name);
      assert.ok(profile.dimensions.cssWidth <= scenario.stageW, scenario.name);
      assert.ok(profile.dimensions.cssHeight <= profile.availableHeight, scenario.name);
      const renderedRatio = profile.dimensions.cssWidth / profile.dimensions.cssHeight;
      assert.ok(
        Math.abs(renderedRatio - baseRatio) < 0.02,
        `${scenario.name} aspect ratio drifted: ${renderedRatio}`
      );
    }
  });
});

describe("Phase 19 - Warning Type Visual Contrast and Accessibility", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("provides visually distinct styles, symbols, shapes, and badges across warning types", () => {
    const singleStyle = WARNING_STYLE_MAP[WARNING_TYPES.CENTER_LANE];
    const multiStyle = WARNING_STYLE_MAP[WARNING_TYPES.MULTI_LANE];
    const specialStyle = WARNING_STYLE_MAP[WARNING_TYPES.SPECIAL_HAZARD];

    assert.notEqual(singleStyle.accent, multiStyle.accent);
    assert.notEqual(multiStyle.accent, specialStyle.accent);
    assert.notEqual(singleStyle.accent, specialStyle.accent);

    assert.notEqual(singleStyle.shape, multiStyle.shape);
    assert.notEqual(singleStyle.symbol, multiStyle.symbol);
    assert.notEqual(singleStyle.label, specialStyle.label);
    assert.ok(specialStyle.chevronCount > singleStyle.chevronCount);

    const ctxSingle = createWarningCtx();
    const ctxMulti = createWarningCtx();
    const ctxSpecial = createWarningCtx();

    renderWarningIndicator(
      ctxSingle,
      createWarningIndicator({ targetLane: 1, type: WARNING_TYPES.CENTER_LANE, hazardId: "h-1", trackConfig: track }),
      track,
      0.3
    );
    renderWarningIndicator(
      ctxMulti,
      createWarningIndicator({ targetLanes: [0, 2], type: WARNING_TYPES.MULTI_LANE, hazardId: "h-2", trackConfig: track }),
      track,
      0.3
    );
    renderWarningIndicator(
      ctxSpecial,
      createWarningIndicator({ targetLane: 1, type: WARNING_TYPES.SPECIAL_HAZARD, hazardId: "h-3", trackConfig: track }),
      track,
      0.3
    );

    assert.ok(ctxSingle.texts.includes(singleStyle.symbol));
    assert.ok(ctxMulti.texts.includes(multiStyle.symbol));
    assert.ok(ctxSpecial.texts.includes(specialStyle.symbol));
    assert.ok(ctxMulti.texts.includes(multiStyle.label));
    assert.ok(ctxSpecial.texts.includes(specialStyle.label));
  });
});

describe("Phase 19 - Responsive Layout, Polish, Touch Ergonomics, and Accessibility in CSS/HTML", () => {
  it("defines breakpoints for mobile and tablet, balanced level grid, focus-visible rings, reduced motion, and touch target sizing", async () => {
    const css = await readFile(path.join(projectRoot, "style.css"), "utf8");
    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");

    // Viewport meta & core interactive controls intact
    assert.match(html, /name=["']viewport["']/i);
    assert.match(html, /id=["']btn-play["']/i);
    assert.match(html, /id=["']btn-move-left["']/i);
    assert.match(html, /id=["']btn-move-right["']/i);
    assert.match(html, /id=["']btn-pause["']/i);

    // Multi-device media queries (mobile phones + tablets/desktop + short viewports + reduced motion)
    assert.match(css, /@media\s*\(max-width:\s*599px\)|@media\s*\(max-width:\s*520px\)/i);
    assert.match(css, /@media\s*\(min-width:\s*600px\)/i);
    assert.match(css, /@media\s*\(max-height:/i);
    assert.match(css, /prefers-reduced-motion/i);

    // Touch target minimums & accessibility focus styles
    assert.match(css, /:focus-visible/i);
    assert.match(css, /\.control-btn[\s\S]*min-height:\s*(5[0-9]|6[0-9])px/i);
    assert.match(css, /#card-level-5[\s\S]*grid-column:\s*1\s*\/\s*-1/i);
    assert.match(css, /\.screen\.is-active/i);
  });
});
