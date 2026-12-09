import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { initGame } from "../game.js";
import { GAME_STATES,
  createGameStateManager,
  getGameOverSummary,
  getLevelVictorySummary,
  syncGameOverScreen,
  syncPauseOverlay,
  syncVictoryResultScreen,
} from "../src/gameStates.js";
import { SCREENS, createNavigationController } from "../src/navigation.js";
import { createGameTimer, pauseTimer, resetTimer, resumeTimer, startTimer, stopTimer, tickTimer } from "../src/systems.js";
import { createInputController } from "../src/input.js";
import { getVisibleTrafficCars } from "../src/renderer.js";
import { createTrackConfig } from "../src/lanes.js";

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
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    click() {
      for (const handler of listeners.get("click") ?? []) {
        handler({ target: this });
      }
    },
  };
}

function createMockDoc(ids) {
  const map = new Map();
  for (const id of ids) {
    map.set(id, createMockElement(id));
  }
  return {
    getElementById(id) {
      return map.get(id) ?? null;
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
        fn(event);
      }
    },
  };
}

describe("Phase 18 - Game State Manager and Single-State Enforcement", () => {
  it("defines all six required game states", () => {
    assert.deepEqual(GAME_STATES, {
      MAIN_MENU: "main_menu",
      PLAYING: "playing",
      PAUSED: "paused",
      LEVEL_COMPLETED: "level_completed",
      GAME_OVER: "game_over",
      GAME_COMPLETED: "game_completed",
    });
  });

  it("manages valid transitions cleanly and prevents multiple states simultaneously", () => {
    const history = [];
    const manager = createGameStateManager({
      initialState: GAME_STATES.MAIN_MENU,
      onStateChange: ({ previousState, currentState }) => {
        history.push(`${previousState}->${currentState}`);
      },
    });

    assert.equal(manager.getState(), GAME_STATES.MAIN_MENU);
    assert.equal(manager.isLoopActive(), false);
    assert.equal(manager.isInputActive(), false);

    // Pause/resume/gameover are blocked from MAIN_MENU
    assert.equal(manager.pause(), false);
    assert.equal(manager.resume(), false);
    assert.equal(manager.gameOver(), false);
    assert.equal(manager.getState(), GAME_STATES.MAIN_MENU);

    // MAIN_MENU -> PLAYING
    assert.equal(manager.startLevel(1), true);
    assert.equal(manager.getState(), GAME_STATES.PLAYING);
    assert.equal(manager.isLoopActive(), true);
    assert.equal(manager.isInputActive(), true);

    // PLAYING -> PAUSED
    assert.equal(manager.pause(), true);
    assert.equal(manager.getState(), GAME_STATES.PAUSED);
    assert.equal(manager.isLoopActive(), false);
    assert.equal(manager.isInputActive(), false);
    // Double pause or completing level while paused is blocked
    assert.equal(manager.pause(), false);
    assert.equal(manager.completeLevel(1), false);
    assert.equal(manager.getState(), GAME_STATES.PAUSED);

    // PAUSED -> PLAYING (Resume)
    assert.equal(manager.resume(), true);
    assert.equal(manager.getState(), GAME_STATES.PLAYING);

    // PLAYING -> LEVEL_COMPLETED (Levels 1-4)
    assert.equal(manager.completeLevel(1), true);
    assert.equal(manager.getState(), GAME_STATES.LEVEL_COMPLETED);
    assert.equal(manager.isLoopActive(), false);
    assert.equal(manager.pause(), false);

    // LEVEL_COMPLETED -> PLAYING (Next Level / Replay)
    assert.equal(manager.startLevel(2), true);
    assert.equal(manager.getState(), GAME_STATES.PLAYING);

    // PLAYING -> GAME_OVER
    assert.equal(manager.gameOver(), true);
    assert.equal(manager.getState(), GAME_STATES.GAME_OVER);
    assert.equal(manager.pause(), false);
    assert.equal(manager.completeLevel(2), false);

    // GAME_OVER -> PLAYING (Restart)
    assert.equal(manager.restartLevel(2), true);
    assert.equal(manager.getState(), GAME_STATES.PLAYING);

    // PLAYING (Level 5) -> GAME_COMPLETED
    assert.equal(manager.completeLevel(5), true);
    assert.equal(manager.getState(), GAME_STATES.GAME_COMPLETED);
    assert.equal(manager.isLoopActive(), false);

    // GAME_COMPLETED -> MAIN_MENU
    assert.equal(manager.enterMainMenu(), true);
    assert.equal(manager.getState(), GAME_STATES.MAIN_MENU);

    assert.deepEqual(history, [
      "main_menu->playing",
      "playing->paused",
      "paused->playing",
      "playing->level_completed",
      "level_completed->playing",
      "playing->game_over",
      "game_over->playing",
      "playing->game_completed",
      "game_completed->main_menu",
    ]);
  });

  it("rejects unknown state names and disallowed direct transitions", () => {
    const manager = createGameStateManager({ initialState: GAME_STATES.MAIN_MENU });
    assert.throws(() => manager.transitionTo("unknown_state"), RangeError);
    assert.throws(() => manager.transitionTo(GAME_STATES.GAME_COMPLETED), Error);
  });
});

describe("Phase 18 - Pause, Game Over, and Victory Result Screens", () => {
  it("toggles pause overlay strictly when state is PAUSED", () => {
    const doc = createMockDoc(["overlay-pause", "pause-level"]);

    syncPauseOverlay(GAME_STATES.PAUSED, doc, 3);
    assert.equal(doc.getElementById("overlay-pause").hidden, false);
    assert.equal(doc.getElementById("overlay-pause").classList.contains("is-active"), true);
    assert.match(doc.getElementById("pause-level").textContent, /Level 3/i);

    syncPauseOverlay(GAME_STATES.PLAYING, doc, 3);
    assert.equal(doc.getElementById("overlay-pause").hidden, true);
    assert.equal(doc.getElementById("overlay-pause").classList.contains("is-active"), false);
  });

  it("populates Game Over screen with final score and completed predictions", () => {
    const doc = createMockDoc([
      "gameover-level",
      "gameover-score",
      "gameover-predictions",
      "gameover-accuracy",
      "gameover-time",
    ]);
    const state = {
      currentLevel: 2,
      score: 650,
      predictionCount: 8,
      successfulPredictions: 5,
      time: 24.4,
    };

    const summary = getGameOverSummary(state, 2);
    assert.equal(summary.finalScore, 650);
    assert.equal(summary.successfulPredictions, 5);
    assert.equal(summary.predictionCount, 8);

    syncGameOverScreen(state, doc, 2);
    assert.match(doc.getElementById("gameover-level").textContent, /Level 2/i);
    assert.equal(doc.getElementById("gameover-score").textContent, "650");
    assert.equal(doc.getElementById("gameover-predictions").textContent, "5/8");
    assert.equal(doc.getElementById("gameover-accuracy").textContent, "62.5%");
    assert.equal(doc.getElementById("gameover-time").textContent, "24.4s");
  });

  it("populates Victory screen with Next Level for Levels 1-4 and hides Next Level on Game Completed", () => {
    const ids = [
      "victory-eyebrow",
      "victory-message",
      "victory-level",
      "victory-score",
      "victory-predictions",
      "victory-accuracy",
      "victory-time",
      "btn-victory-next",
      "btn-victory-restart",
    ];
    const doc = createMockDoc(ids);

    const lvl2State = {
      currentLevel: 2,
      score: 1450,
      predictionCount: 10,
      successfulPredictions: 9,
      time: 31.5,
    };
    const lvl2Summary = getLevelVictorySummary(lvl2State, 2, 31.5);
    assert.equal(lvl2Summary.isFinalGameCompletion, false);
    assert.equal(lvl2Summary.nextLevelNumber, 3);

    syncVictoryResultScreen(lvl2State, doc, 2, 31.5);
    assert.match(doc.getElementById("victory-message").textContent, /LEVEL 2 COMPLETED/i);
    assert.match(doc.getElementById("victory-level").textContent, /Level 2/i);
    assert.equal(doc.getElementById("victory-score").textContent, "1450");
    assert.equal(doc.getElementById("victory-accuracy").textContent, "90%");
    assert.equal(doc.getElementById("btn-victory-next").hidden, false);
    assert.equal(doc.getElementById("btn-victory-next").disabled, false);
    assert.match(doc.getElementById("btn-victory-next").textContent, /NEXT LEVEL/i);
    assert.match(doc.getElementById("btn-victory-restart").textContent, /REPLAY LEVEL/i);

    const lvl5State = {
      currentLevel: 5,
      score: 5400,
      predictionCount: 14,
      successfulPredictions: 13,
      time: 41.2,
    };
    syncVictoryResultScreen(lvl5State, doc, 5, 41.2);
    assert.match(doc.getElementById("victory-message").textContent, /GAME COMPLETED/i);
    assert.match(doc.getElementById("victory-level").textContent, /Level 5/i);
    assert.equal(doc.getElementById("victory-score").textContent, "5400");
    assert.equal(doc.getElementById("victory-accuracy").textContent, "92.9%");
    assert.equal(doc.getElementById("btn-victory-next").hidden, true);
    assert.equal(doc.getElementById("btn-victory-next").disabled, true);
  });
});

describe("Phase 18 - Navigation, Timer, and Input Behavior Across Transitions", () => {
  it("routes Pause Menu, Game Over Restart/Menu, and Victory Next/Replay/Menu buttons accurately", () => {
    const screens = {
      [SCREENS.MENU]: createMockElement("screen-menu"),
      [SCREENS.GAME]: createMockElement("screen-game"),
      [SCREENS.VICTORY]: createMockElement("screen-victory"),
      [SCREENS.GAME_OVER]: createMockElement("screen-gameover"),
    };
    const buttons = {
      play: createMockElement("btn-play"),
      pauseMenu: createMockElement("btn-pause-menu"),
      gameoverRestart: createMockElement("btn-gameover-restart"),
      gameoverMenu: createMockElement("btn-gameover-menu"),
      victoryNext: createMockElement("btn-victory-next"),
      victoryRestart: createMockElement("btn-victory-restart"),
      victoryMenu: createMockElement("btn-victory-menu"),
    };

    const launched = [];
    let currentLevel = 1;
    const nav = createNavigationController({
      screens,
      buttons,
      onPlay: (lvl) => {
        currentLevel = lvl;
        launched.push(lvl);
      },
      onNextLevel: () => currentLevel + 1,
      onReplayLevel: () => currentLevel,
    });

    // Play -> Level 1
    buttons.play.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.GAME);
    assert.deepEqual(launched, [1]);

    // Pause Menu -> Main Menu
    buttons.pauseMenu.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);
    assert.equal(screens[SCREENS.MENU].hidden, false);
    assert.equal(screens[SCREENS.GAME].hidden, true);

    // Game Over -> Restart Level -> Game Over -> Main Menu
    nav.navigateTo(SCREENS.GAME_OVER);
    assert.equal(screens[SCREENS.GAME_OVER].hidden, false);
    assert.equal(screens[SCREENS.MENU].hidden, true);
    buttons.gameoverRestart.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.GAME);
    assert.deepEqual(launched, [1, 1]);

    nav.navigateTo(SCREENS.GAME_OVER);
    buttons.gameoverMenu.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);

    // Victory -> Next Level (2) -> Victory -> Replay Level (2) -> Victory -> Main Menu
    nav.navigateTo(SCREENS.VICTORY);
    buttons.victoryNext.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.GAME);
    assert.deepEqual(launched, [1, 1, 2]);

    nav.navigateTo(SCREENS.VICTORY);
    buttons.victoryRestart.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.GAME);
    assert.deepEqual(launched, [1, 1, 2, 2]);

    nav.navigateTo(SCREENS.VICTORY);
    buttons.victoryMenu.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);

    nav.destroy();
  });

  it("freezes timer and ignores movement input while paused, and resets cleanly on restart", () => {
    const manager = createGameStateManager({ initialState: GAME_STATES.PLAYING });
    const timer = createGameTimer();
    startTimer(timer);
    const keyboard = createMockEventTarget();
    const moves = [];

    const input = createInputController({
      keyboardTarget: keyboard,
      isEnabled: () => manager.isInputActive(),
      onMove: (dir) => {
        moves.push(dir);
      },
    });

    // Active play accepts input and ticks timer
    keyboard.dispatch("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
    tickTimer(timer, 1.5);
    assert.deepEqual(moves, ["left"]);
    assert.equal(timer.elapsed, 1.5);

    // Pause blocks input, clears active keys, and freezes timer
    manager.pause();
    pauseTimer(timer);
    input.clearActiveKeys();
    keyboard.dispatch("keydown", { key: "ArrowRight", code: "ArrowRight" });
    tickTimer(timer, 2.0);
    assert.deepEqual(moves, ["left"]);
    assert.equal(timer.elapsed, 1.5);

    // Resume restores timer and allows new keypresses cleanly
    manager.resume();
    resumeTimer(timer);
    keyboard.dispatch("keydown", { key: "ArrowRight", code: "ArrowRight" });
    tickTimer(timer, 0.5);
    assert.deepEqual(moves, ["left", "right"]);
    assert.equal(timer.elapsed, 2.0);

    // Stop on game over prevents timer resumption
    manager.gameOver();
    stopTimer(timer);
    resumeTimer(timer);
    tickTimer(timer, 3.0);
    assert.equal(timer.elapsed, 2.0);

    // Restart resets timer and re-enables play
    manager.restartLevel(1);
    resetTimer(timer);
    input.clearActiveKeys();
    assert.equal(manager.getState(), GAME_STATES.PLAYING);
    assert.equal(timer.elapsed, 0);
    tickTimer(timer, 0.25);
    assert.equal(timer.elapsed, 0.25);

    input.destroy();
  });
});

describe("Phase 18 - Result Screens & Pause Overlay HTML Structure", () => {
  it("includes pause overlay, game-over screen, victory controls, and styles", async () => {
    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    const css = await readFile(path.join(projectRoot, "style.css"), "utf8");

    // Pause overlay
    assert.match(html, /id=["']overlay-pause["']/i);
    assert.match(html, /id=["']btn-pause-resume["']/i);
    assert.match(html, /id=["']btn-pause-restart["']/i);
    assert.match(html, /id=["']btn-pause-menu["']/i);

    // Game Over screen
    assert.match(html, /id=["']screen-gameover["']/i);
    assert.match(html, /id=["']gameover-score["']/i);
    assert.match(html, /id=["']gameover-predictions["']/i);
    assert.match(html, /id=["']btn-gameover-restart["']/i);
    assert.match(html, /id=["']btn-gameover-menu["']/i);

    // Victory screen controls
    assert.match(html, /id=["']victory-level["']/i);
    assert.match(html, /id=["']victory-score["']/i);
    assert.match(html, /id=["']victory-accuracy["']/i);
    assert.match(html, /id=["']btn-victory-next["']/i);
    assert.match(html, /id=["']btn-victory-restart["']/i);
    assert.match(html, /id=["']btn-victory-menu["']/i);

    // Styles for pause overlay and game-over screen
    assert.match(css, /\.pause-overlay/i);
    assert.match(css, /\.gameover-screen/i);
  });
});

describe("Phase 18 - End-to-End Runtime State Loop, Pause, Restart, Game Over & Victory Integration", () => {
  it("coordinates loop frames, timer, keyboard input, pause overlay, result screens, and menu navigation in initGame", () => {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    const elements = new Map();
    const getOrMakeEl = (id) => {
      if (!elements.has(id)) {
        elements.set(id, createMockElement(id));
      }
      return elements.get(id);
    };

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
      save() {},
      restore() {},
      translate() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      ellipse() {},
      roundRect() {},
      fill() {},
      stroke() {},
      fillText() {},
      setLineDash() {},
      createLinearGradient() {
        return { addColorStop() {} };
      },
      createRadialGradient() {
        return { addColorStop() {} };
      },
    };

    const canvasEl = getOrMakeEl("gameCanvas");
    canvasEl.width = 480;
    canvasEl.height = 640;
    canvasEl.parentElement = { clientWidth: 500 };
    canvasEl.getContext = (type) => (type === "2d" ? mockCtx : null);

    // Pre-create key UI elements
    for (const id of [
      "screen-menu",
      "screen-game",
      "screen-levels",
      "screen-instructions",
      "screen-settings",
      "screen-victory",
      "screen-gameover",
      "overlay-pause",
      "pause-level",
      "btn-play",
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
      "gameover-score",
      "gameover-predictions",
      "victory-message",
      "victory-score",
      "victory-accuracy",
    ]) {
      getOrMakeEl(id);
    }

    const windowTarget = createMockEventTarget();
    windowTarget.innerWidth = 900;
    windowTarget.innerHeight = 900;
    windowTarget.devicePixelRatio = 1;

    const rafCallbacks = new Map();
    let nextRafId = 1;

    globalThis.window = windowTarget;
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

    const flushFrame = (timestamp) => {
      const pending = Array.from(rafCallbacks.values());
      rafCallbacks.clear();
      for (const cb of pending) {
        cb(timestamp);
      }
    };

    let game;
    let simTime = 1000;
    const stepMs = (ms = 40) => {
      simTime += ms;
      flushFrame(simTime);
    };

    try {
      game = initGame({ spawnObstacles: true });

      // Boots in MAIN_MENU; frames should not advance time or accept lane moves
      assert.equal(game.getGameState(), GAME_STATES.MAIN_MENU);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.MENU);
      stepMs(0);
      stepMs(40);
      windowTarget.dispatch("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
      assert.equal(game.state.time, 0);
      assert.equal(game.state.player.currentLane, 1);

      // Play -> PLAYING
      getOrMakeEl("btn-play").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.GAME);
      assert.equal(getOrMakeEl("overlay-pause").hidden, true);

      // Movement & timer active during PLAYING
      windowTarget.dispatch("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
      assert.equal(game.state.player.currentLane, 0);
      stepMs(40);
      assert.ok(game.state.time > 0);
      const timeBeforePause = game.state.time;

      // Pause via Escape -> PAUSED; timer & movement frozen, overlay visible
      windowTarget.dispatch("keydown", { key: "Escape", code: "Escape" });
      assert.equal(game.getGameState(), GAME_STATES.PAUSED);
      assert.equal(getOrMakeEl("overlay-pause").hidden, false);
      stepMs(40);
      windowTarget.dispatch("keydown", { key: "ArrowRight", code: "ArrowRight" });
      assert.equal(game.state.time, timeBeforePause);
      assert.equal(game.state.player.currentLane, 0);

      // Resume via Pause overlay Resume button -> PLAYING
      getOrMakeEl("btn-pause-resume").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(getOrMakeEl("overlay-pause").hidden, true);
      stepMs(40);
      assert.ok(game.state.time > timeBeforePause);
      windowTarget.dispatch("keydown", { key: "ArrowRight", code: "ArrowRight" });
      assert.equal(game.state.player.currentLane, 1);

      // Restart via Pause overlay Restart button resets time & lane
      getOrMakeEl("btn-pause").click();
      assert.equal(game.getGameState(), GAME_STATES.PAUSED);
      getOrMakeEl("btn-pause-restart").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(getOrMakeEl("overlay-pause").hidden, true);
      assert.equal(game.state.time, 0);

      // Trigger real Game Over by steering INTO warned lanes until 0 lives
      for (let i = 0; i < 600 && game.getGameState() === GAME_STATES.PLAYING; i += 1) {
        const activeWarn = game.state.warningIndicators[0];
        if (activeWarn) {
          const dangerousLane = activeWarn.targetLanes?.[0] ?? activeWarn.targetLane;
          while (game.state.player.currentLane < dangerousLane) {
            windowTarget.dispatch("keydown", { key: "ArrowRight", code: "ArrowRight" });
            windowTarget.dispatch("keyup", { key: "ArrowRight", code: "ArrowRight" });
          }
          while (game.state.player.currentLane > dangerousLane) {
            windowTarget.dispatch("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
            windowTarget.dispatch("keyup", { key: "ArrowLeft", code: "ArrowLeft" });
          }
        }
        stepMs(50);
      }
      assert.equal(game.getGameState(), GAME_STATES.GAME_OVER);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.GAME_OVER);
      assert.equal(getOrMakeEl("gameover-score").textContent, String(game.state.score));
      assert.equal(
        getOrMakeEl("gameover-predictions").textContent,
        `${game.state.successfulPredictions}/${game.state.predictionCount}`
      );

      // Restart from Game Over -> PLAYING
      getOrMakeEl("btn-gameover-restart").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.GAME);

      // Play safely through Level 1 to reach LEVEL_COMPLETED Victory screen
      const trackCfg = createTrackConfig();
      for (let i = 0; i < 1200 && game.getGameState() === GAME_STATES.PLAYING; i += 1) {
        const unsafe = new Set();
        for (const w of game.state.warningIndicators) {
          for (const lane of w.targetLanes ?? [w.targetLane]) {
            unsafe.add(lane);
          }
        }
        for (const o of game.state.obstacles) {
          if (o.visible && o.y < game.state.player.y + game.state.player.height) {
            unsafe.add(o.lane);
          }
        }
        const traffic = getVisibleTrafficCars(trackCfg, {
          animationTime: game.state.time,
          obstacles: game.state.obstacles,
          warningIndicators: game.state.warningIndicators,
        });
        for (const car of traffic) {
          if (car.y + car.height > game.state.player.y - 190 && car.y < game.state.player.y + game.state.player.height + 60) {
            unsafe.add(car.lane);
          }
        }
        const cur = game.state.player.currentLane;
        const immediateUnsafe = new Set();
        for (const o of game.state.obstacles) {
          if (o.visible && o.y + o.height > game.state.player.y - 40 && o.y < game.state.player.y + game.state.player.height + 20) {
            immediateUnsafe.add(o.lane);
          }
        }
        for (const car of traffic) {
          if (car.y + car.height > game.state.player.y - 50 && car.y < game.state.player.y + game.state.player.height + 30) {
            immediateUnsafe.add(car.lane);
          }
        }
        if (unsafe.has(cur) && !game.state.player.isMoving) {
          const candidates = [0, 1, 2]
            .filter((lane) => !unsafe.has(lane))
            .sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur));
          const reachable = candidates.find((target) => {
            const stepDir = target > cur ? 1 : -1;
            for (let l = cur + stepDir; l !== target + stepDir; l += stepDir) {
              if (immediateUnsafe.has(l)) return false;
            }
            return true;
          }) ?? candidates[0];
          if (reachable !== undefined) {
            while (game.state.player.currentLane < reachable) {
              windowTarget.dispatch("keydown", { key: "ArrowRight", code: "ArrowRight" });
              windowTarget.dispatch("keyup", { key: "ArrowRight", code: "ArrowRight" });
            }
            while (game.state.player.currentLane > reachable) {
              windowTarget.dispatch("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
              windowTarget.dispatch("keyup", { key: "ArrowLeft", code: "ArrowLeft" });
            }
          }
        }
        stepMs(50);
      }
      assert.equal(game.getGameState(), GAME_STATES.LEVEL_COMPLETED);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.VICTORY);
      assert.equal(getOrMakeEl("btn-victory-next").hidden, false);

      // Next Level -> Level 2 PLAYING
      getOrMakeEl("btn-victory-next").click();
      assert.equal(game.getGameState(), GAME_STATES.PLAYING);
      assert.equal(game.state.currentLevel, 2);

      // Pause -> Main Menu returns cleanly to MAIN_MENU
      getOrMakeEl("btn-pause").click();
      getOrMakeEl("btn-pause-menu").click();
      assert.equal(game.getGameState(), GAME_STATES.MAIN_MENU);
      assert.equal(game.navigation.getCurrentScreen(), SCREENS.MENU);
    } finally {
      game?.stop?.();
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
    }
  });
});
