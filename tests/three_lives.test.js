import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { initGame } from "../game.js";
import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import { OBSTACLE_TYPES, createObstacle } from "../src/obstacles.js";
import {
  checkPlayerTrafficCollisions,
  stepPredictionMechanics,
} from "../src/prediction.js";
import {
  STARTING_LIVES,
  formatLivesHearts,
  getHudSnapshot,
  syncHud,
} from "../src/systems.js";
import { GAME_STATES } from "../src/gameStates.js";
import { SCREENS } from "../src/navigation.js";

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
      add(cls) { classes.add(cls); },
      remove(cls) { classes.delete(cls); },
      contains(cls) { return classes.has(cls); },
    },
    setAttribute(name, val) {
      this.attributes.set(name, String(val));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) ?? []) {
        fn({ target: this, preventDefault() {}, ...event });
      }
    },
    click() {
      this.dispatch("click");
    },
  };
}

describe("Three-Lives System, Heart Icons HUD, Traffic/Obstacle Collisions, and Game Over", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("displays 3 heart icons initially and steps down ❤️❤️❤️ -> ❤️❤️ -> ❤️ -> empty", () => {
    assert.equal(STARTING_LIVES, 3);
    assert.equal(formatLivesHearts(3), "❤️❤️❤️");
    assert.equal(formatLivesHearts(2), "❤️❤️");
    assert.equal(formatLivesHearts(1), "❤️");
    assert.equal(formatLivesHearts(0), "");

    const els = new Map(
      ["hud-lives", "hud-hearts", "hud-score", "hud-level", "hud-time", "hud-predictions", "hud-accuracy", "hud-status"]
        .map((id) => [id, createMockElement(id)])
    );
    const doc = { getElementById: (id) => els.get(id) ?? null };

    const state = { currentLevel: 1, status: "playing", score: 0, lives: 3, time: 0, predictionCount: 0, successfulPredictions: 0 };
    syncHud(state, doc);
    assert.equal(els.get("hud-hearts").textContent, "❤️❤️❤️");
    assert.equal(els.get("hud-lives").textContent, "3");

    state.lives = 2;
    syncHud(state, doc);
    assert.equal(els.get("hud-hearts").textContent, "❤️❤️");

    state.lives = 1;
    syncHud(state, doc);
    assert.equal(els.get("hud-hearts").textContent, "❤️");

    state.lives = 0;
    syncHud(state, doc);
    assert.equal(els.get("hud-hearts").textContent, "");
    assert.equal(getHudSnapshot(state).hearts, "");
  });

  it("deducts strictly one life per collision (obstacles and traffic cars) and never skips lives", () => {
    const player = createPlayer({ trackConfig: track, lane: 1 });

    // Simultaneous overlapping obstacles still remove only 1 life
    const obsA = createObstacle({ type: OBSTACLE_TYPES.ROAD_BARRIER, targetLane: 1, y: player.y + 8, trackConfig: track });
    const obsB = createObstacle({ type: OBSTACLE_TYPES.TRAFFIC_CONE, targetLane: 1, y: player.y + 12, trackConfig: track });
    obsA.visible = true;
    obsB.visible = true;

    const state = {
      currentLevel: 1,
      status: "playing",
      score: 300,
      lives: 3,
      time: 1,
      player,
      obstacles: [obsA, obsB],
      warningIndicators: [],
      predictionCount: 3,
      successfulPredictions: 3,
    };

    stepPredictionMechanics(state, [], 0.016, track);
    assert.equal(state.lives, 2);
    assert.equal(state.status, "playing");

    // Repeated frame on same collided obstacles removes 0 lives
    stepPredictionMechanics(state, [], 0.016, track);
    assert.equal(state.lives, 2);

    // Traffic car collision detects bounding-box overlap once per passKey
    const collidedKeys = new Set();
    const trafficCar = {
      id: "traffic-1",
      passKey: "1-0",
      lane: 1,
      x: player.x + 4,
      y: player.y + 10,
      width: 34,
      height: 60,
    };

    const hit1 = checkPlayerTrafficCollisions(player, [trafficCar], collidedKeys);
    assert.equal(hit1.hit, true);

    const hit2 = checkPlayerTrafficCollisions(player, [trafficCar], collidedKeys);
    assert.equal(hit2.hit, false);
  });

  it("reduces lives across 3 collisions (❤️❤️❤️ -> ❤️❤️ -> ❤️ -> GAME OVER / YOU FAILED!), and Restart restores 3 lives", async () => {
    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']hud-hearts["']/i);
    assert.match(html, /GAME OVER/i);
    assert.match(html, /YOU FAILED!/i);

    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    const elements = new Map();
    const ensureEl = (id) => {
      if (!elements.has(id)) elements.set(id, createMockElement(id));
      return elements.get(id);
    };

    const mockCtx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "", globalAlpha: 1,
      setTransform() {}, save() {}, restore() {}, translate() {}, clearRect() {}, fillRect() {}, strokeRect() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, roundRect() {},
      fill() {}, stroke() {}, fillText() {}, setLineDash() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };

    const canvas = ensureEl("gameCanvas");
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    canvas.parentElement = { clientWidth: 480 };
    canvas.getContext = (type) => (type === "2d" ? mockCtx : null);

    for (const id of [
      "screen-menu", "screen-game", "screen-levels", "screen-instructions", "screen-settings",
      "screen-victory", "screen-gameover", "overlay-pause", "btn-play", "btn-pause",
      "btn-restart", "btn-menu", "btn-gameover-restart", "btn-gameover-menu",
      "hud-lives", "hud-hearts", "hud-score", "hud-time", "hud-level",
      "hud-predictions", "hud-accuracy", "hud-status", "gameover-score", "gameover-predictions",
    ]) {
      ensureEl(id);
    }

    const windowTarget = {
      innerWidth: 900, innerHeight: 900, devicePixelRatio: 1,
      listeners: new Map(),
      addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn); },
      removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn); },
    };

    const rafCallbacks = new Map();
    let nextRafId = 1;
    let clock = 1000;

    globalThis.window = windowTarget;
    globalThis.document = { readyState: "complete", getElementById: (id) => elements.get(id) ?? null };
    globalThis.requestAnimationFrame = (cb) => { const id = nextRafId++; rafCallbacks.set(id, cb); return id; };
    globalThis.cancelAnimationFrame = (id) => { rafCallbacks.delete(id); };

    const stepMs = (ms = 40) => {
      clock += ms;
      const pending = Array.from(rafCallbacks.values());
      rafCallbacks.clear();
      for (const cb of pending) cb(clock);
    };

    let game;
    try {
      game = initGame({ spawnObstacles: false });
      ensureEl("btn-play").click();
      stepMs(0);

      assert.equal(game.state.lives, 3);
      assert.equal(ensureEl("hud-hearts").textContent, "❤️❤️❤️");
      game.state.score = 350;

      // Helper to inject a visible obstacle right on the player
      const spawnDirectHit = () => {
        const obs = createObstacle({
          type: OBSTACLE_TYPES.ROAD_BARRIER,
          targetLane: game.state.player.currentLane,
          y: game.state.player.y + 8,
          trackConfig: track,
        });
        obs.visible = true;
        obs.visibilityState = "visible";
        game.state.obstacles.push(obs);
      };

      // First collision: 3 -> 2 (❤️❤️), stays PLAYING
      spawnDirectHit();
      stepMs(40);
      assert.equal(game.state.lives, 2);
      assert.equal(ensureEl("hud-hearts").textContent, "❤️❤️");
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);

      // Second collision: 2 -> 1 (❤️), stays PLAYING
      spawnDirectHit();
      stepMs(40);
      assert.equal(game.state.lives, 1);
      assert.equal(ensureEl("hud-hearts").textContent, "❤️");
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);

      // Third collision: 1 -> 0, immediate GAME_OVER
      spawnDirectHit();
      stepMs(40);
      assert.equal(game.state.lives, 0);
      assert.equal(ensureEl("hud-hearts").textContent, "");
      assert.equal(game.getGameState(), GAME_STATES.GAME_OVER);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.GAME_OVER);
      assert.equal(ensureEl("gameover-score").textContent, String(game.state.score));

      // Restart restores all 3 lives (❤️❤️❤️)
      ensureEl("btn-gameover-restart").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(game.state.lives, 3);
      assert.equal(ensureEl("hud-hearts").textContent, "❤️❤️❤️");
    } finally {
      game?.stop?.();
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
    }
  });
});
