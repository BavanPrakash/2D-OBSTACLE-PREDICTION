import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { initGame } from "../game.js";
import { GAME_STATES } from "../src/gameStates.js";
import { TOTAL_LEVELS, LEVEL_CATALOG } from "../src/progression.js";
import { SCREENS } from "../src/navigation.js";
import { getVisibleTrafficCars, renderRacingEnvironment } from "../src/renderer.js";
import { createTrackConfig } from "../src/lanes.js";
import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockElement(id = "") {
  const listeners = new Map();
  const classes = new Set();
  return {
    id,
    hidden: false,
    disabled: false,
    textContent: "",
    attributes: new Map(),
    style: {},
    classList: {
      add(cls) {
        classes.add(cls);
      },
      remove(cls) {
        classes.delete(cls);
      },
      contains(cls) {
        return classes.has(cls);
      },
    },
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    dispatch(type, event = {}) {
      for (const handler of listeners.get(type) ?? []) {
        handler({ target: this, preventDefault() {}, ...event });
      }
    },
    click() {
      this.dispatch("click");
    },
  };
}

function createMockEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) ?? []) {
        fn({ preventDefault() {}, ...event });
      }
    },
  };
}

function createMockStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, val) {
      store.set(key, String(val));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

function createFullDomEnvironment() {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevStorage = globalThis.localStorage;

  const elements = new Map();
  const ensureEl = (id) => {
    if (!elements.has(id)) {
      elements.set(id, createMockElement(id));
    }
    return elements.get(id);
  };

  let drawCalls = 0;
  const mockCtx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    globalAlpha: 1,
    shadowColor: "",
    shadowBlur: 0,
    setTransform() {},
    save() { drawCalls += 1; },
    restore() {},
    translate() {},
    clearRect() {},
    fillRect() { drawCalls += 1; },
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    fill() { drawCalls += 1; },
    stroke() { drawCalls += 1; },
    fillText() {},
    setLineDash() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
  };

  const canvas = ensureEl("gameCanvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  canvas.parentElement = { clientWidth: 480 };
  canvas.getContext = (type) => (type === "2d" ? mockCtx : null);

  const ids = [
    "screen-menu",
    "screen-game",
    "screen-levels",
    "screen-instructions",
    "screen-settings",
    "screen-victory",
    "screen-gameover",
    "overlay-pause",
    "pause-level",
    "campaign-status",
    "btn-play",
    "btn-levels",
    "btn-instructions",
    "btn-settings",
    "btn-sound-toggle",
    "setting-sound-toggle",
    "setting-music-toggle",
    "setting-effects-toggle",
    "btn-levels-play",
    "btn-levels-play-2",
    "btn-levels-play-3",
    "btn-levels-play-4",
    "btn-levels-play-5",
    "btn-levels-back",
    "btn-instructions-back",
    "btn-settings-back",
    "btn-next-level",
    "btn-pause",
    "btn-pause-resume",
    "btn-pause-restart",
    "btn-pause-menu",
    "btn-restart",
    "btn-menu",
    "btn-gameover-restart",
    "btn-gameover-menu",
    "btn-victory-next",
    "btn-victory-restart",
    "btn-victory-menu",
    "btn-move-left",
    "btn-move-right",
    "hud-status",
    "hud-score",
    "hud-time",
    "hud-lives",
    "hud-level",
    "hud-predictions",
    "hud-accuracy",
    "level-title",
    "level-progress-text",
    "level-progress-fill",
    "tutorial-text",
    "victory-eyebrow",
    "victory-message",
    "victory-level",
    "victory-score",
    "victory-accuracy",
    "victory-predictions",
    "victory-time",
    "gameover-level",
    "gameover-score",
    "gameover-predictions",
    "gameover-accuracy",
    "gameover-time",
    "card-level-1",
    "card-level-2",
    "card-level-3",
    "card-level-4",
    "card-level-5",
    "level-1-status",
    "level-2-status",
    "level-3-status",
    "level-4-status",
    "level-5-status",
  ];
  for (const id of ids) {
    ensureEl(id);
  }

  const windowTarget = createMockEventTarget();
  windowTarget.innerWidth = 960;
  windowTarget.innerHeight = 900;
  windowTarget.devicePixelRatio = 2;

  const rafCallbacks = new Map();
  let nextRafId = 1;
  const storage = createMockStorage();

  globalThis.window = windowTarget;
  globalThis.localStorage = storage;
  globalThis.document = {
    readyState: "complete",
    getElementById(id) {
      return elements.get(id) ?? null;
    },
  };
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafCallbacks.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafCallbacks.delete(id);
  };

  let clock = 1000;
  const stepMs = (ms = 50) => {
    clock += ms;
    const pending = Array.from(rafCallbacks.values());
    rafCallbacks.clear();
    for (const cb of pending) {
      cb(clock);
    }
  };

  return {
    elements,
    ensureEl,
    windowTarget,
    storage,
    stepMs,
    getDrawCalls: () => drawCalls,
    restore() {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      globalThis.localStorage = prevStorage;
    },
  };
}

describe("Phase 20 - Complete Game Verification Across All Five Levels & Systems", () => {
  it("completes the full 5-level campaign through initGame verifying predictions, safety, controls, progression, menus, settings, and victory", async () => {
    assert.equal(TOTAL_LEVELS, 5);
    assert.equal(LEVEL_CATALOG.length, 5);

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.doesNotMatch(html, /level-6|card-level-6/i);

    const env = createFullDomEnvironment();
    let game;

    try {
      game = initGame();

      // 1. Initial menu, settings toggles, and level lock verification
      assert.equal(game.getGameState(), GAME_STATES.MAIN_MENU);
      assert.equal(env.ensureEl("btn-levels-play").disabled, false);
      assert.equal(env.ensureEl("btn-levels-play-2").disabled, true);
      assert.equal(env.ensureEl("btn-levels-play-5").disabled, true);

      // Menus & settings verification
      env.ensureEl("btn-instructions").click();
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.INSTRUCTIONS);
      env.ensureEl("btn-instructions-back").click();

      env.ensureEl("btn-settings").click();
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.SETTINGS);
      env.ensureEl("setting-music-toggle").click();
      env.ensureEl("setting-sound-toggle").click();
      env.ensureEl("setting-effects-toggle").click();
      assert.equal(game.navigation.getSettings().musicEnabled, false);
      assert.equal(game.navigation.getSettings().soundEnabled, false);
      assert.equal(game.navigation.getSettings().effectsEnabled, false);
      // Re-enable for campaign verification
      env.ensureEl("setting-music-toggle").click();
      env.ensureEl("setting-sound-toggle").click();
      env.ensureEl("setting-effects-toggle").click();
      env.ensureEl("btn-settings-back").click();

      // 2. Launch Level 1 from Main Menu & test keyboard + touch bounds
      env.ensureEl("btn-play").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(game.state.player.currentLane, 1);

      // Keyboard Left / Right + boundary clamping
      env.windowTarget.dispatch("keydown", { key: "a", code: "KeyA" });
      env.windowTarget.dispatch("keyup", { key: "a", code: "KeyA" });
      assert.equal(game.state.player.currentLane, 0);
      env.windowTarget.dispatch("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
      env.windowTarget.dispatch("keyup", { key: "ArrowLeft", code: "ArrowLeft" });
      assert.equal(game.state.player.currentLane, 0);

      // Touch controls work too
      env.ensureEl("btn-move-right").click();
      assert.equal(game.state.player.currentLane, 1);

      // 3. Play Levels 1 through 5 sequentially
      const trackCfg = createTrackConfig();
      for (let expectedLevel = 1; expectedLevel <= 5; expectedLevel += 1) {
        assert.equal(game.state.currentLevel, expectedLevel);
        assert.equal(game.getGameState(), GAME_STATES.PLAYING);

        const botTrafficKeys = new Set();
        let frames = 0;
        const maxFrames = 1800;

        while (game.getGameState() === GAME_STATES.PLAYING && frames < maxFrames) {
          const unsafe = new Set();

          for (const warn of game.state.warningIndicators) {
            const warnedLanes = warn.targetLanes ?? [warn.targetLane];
            for (const lane of warnedLanes) {
              unsafe.add(lane);
            }
            // Verify linked hidden obstacle shares warning lane
            const linkedObs = game.state.obstacles.find((o) => o.hazardId === warn.hazardId || o.id === warn.hazardId);
            if (linkedObs) {
              assert.ok(warnedLanes.includes(linkedObs.lane));
            }
          }

          for (const obs of game.state.obstacles) {
            if (obs.visible && obs.y < game.state.player.y + game.state.player.height) {
              unsafe.add(obs.lane);
            }
          }

          const traffic = getVisibleTrafficCars(trackCfg, {
            animationTime: game.state.time,
            obstacles: game.state.obstacles,
            warningIndicators: game.state.warningIndicators,
            collidedKeys: botTrafficKeys,
          });
          for (const car of traffic) {
            if (
              car.y + car.height > game.state.player.y - 190 &&
              car.y < game.state.player.y + game.state.player.height + 60
            ) {
              unsafe.add(car.lane);
            }
          }

          // Fairness check: at least one safe lane must exist for active threats
          assert.ok(unsafe.size < 3, `Expected safe lane in level ${expectedLevel}, frame ${frames}`);

          const cur = game.state.player.currentLane;
          const immediateUnsafe = new Set();
          for (const o of game.state.obstacles) {
            if (
              o.visible &&
              o.y + o.height > game.state.player.y - 40 &&
              o.y < game.state.player.y + game.state.player.height + 20
            ) {
              immediateUnsafe.add(o.lane);
            }
          }
          for (const car of traffic) {
            if (
              car.y + car.height > game.state.player.y - 50 &&
              car.y < game.state.player.y + game.state.player.height + 30
            ) {
              immediateUnsafe.add(car.lane);
            }
          }

          if (unsafe.has(cur)) {
            const candidates = [0, 1, 2]
              .filter((lane) => !unsafe.has(lane))
              .sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur));
            const reachable = candidates.find((target) => {
              const stepDir = target > cur ? 1 : -1;
              for (let l = cur + stepDir; l !== target + stepDir; l += stepDir) {
                if (immediateUnsafe.has(l)) return false;
              }
              return true;
            });
            const safeLane =
              reachable !== undefined
                ? reachable
                : immediateUnsafe.has(cur)
                  ? candidates[0]
                  : cur;
            assert.notEqual(safeLane, undefined);
            while (game.state.player.currentLane < safeLane) {
              env.windowTarget.dispatch("keydown", { key: "d", code: "KeyD" });
              env.windowTarget.dispatch("keyup", { key: "d", code: "KeyD" });
            }
            while (game.state.player.currentLane > safeLane) {
              env.windowTarget.dispatch("keydown", { key: "a", code: "KeyA" });
              env.windowTarget.dispatch("keyup", { key: "a", code: "KeyA" });
            }
          }

          env.stepMs(50);
          frames += 1;
        }

        const expectedEndState =
          expectedLevel === 5 ? GAME_STATES.GAME_COMPLETED : GAME_STATES.LEVEL_COMPLETED;
        assert.equal(
          game.getGameState(),
          expectedEndState,
          `Expected level ${expectedLevel} to complete (finished with ${game.getGameState()})`
        );
        assert.equal(game.navigation.getCurrentScreen(), SCREENS.VICTORY);
        assert.ok(game.state.score > 0);
        assert.ok(game.state.successfulPredictions > 0);
        assert.ok(env.getDrawCalls() > 0);

        if (expectedLevel < 5) {
          assert.equal(env.ensureEl("btn-victory-next").hidden, false);
          assert.equal(env.ensureEl(`btn-levels-play-${expectedLevel + 1}`).disabled, false);
          env.ensureEl("btn-victory-next").click();
        } else {
          assert.equal(env.ensureEl("btn-victory-next").hidden, true);
          assert.match(env.ensureEl("victory-message").textContent, /GAME COMPLETED/i);
          assert.match(env.ensureEl("campaign-status").textContent, /ALL 5 LEVELS COMPLETED/i);
        }
      }

      // 4. Verify completed levels remain replayable via Level Selection
      env.ensureEl("btn-victory-menu").click();
      assert.equal(game.getGameState(), GAME_STATES.MAIN_MENU);
      env.ensureEl("btn-levels").click();
      env.ensureEl("btn-levels-play-3").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(game.state.currentLevel, 3);
    } finally {
      game?.stop?.();
      env.restore();
    }
  });

  it("renders frames cleanly within performance budget with zero console/runtime errors", () => {
    const calls = [];
    const ctx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      font: "",
      textAlign: "",
      textBaseline: "",
      save() {},
      restore() {},
      translate() {},
      clearRect() {},
      fillRect() { calls.push(1); },
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      fill() {},
      stroke() {},
      fillText() {},
      setLineDash() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };

    const start = performance.now();
    for (let i = 0; i < 600; i += 1) {
      renderRacingEnvironment(ctx, {
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
        scrollOffset: (i * 4) % 120,
        animationTime: i / 60,
        effectsEnabled: true,
      });
    }
    const elapsedMs = performance.now() - start;

    assert.ok(calls.length > 0);
    assert.ok(elapsedMs < 1500, `Expected 600 render frames under 1.5s, got ${elapsedMs.toFixed(1)}ms`);
  });
});
