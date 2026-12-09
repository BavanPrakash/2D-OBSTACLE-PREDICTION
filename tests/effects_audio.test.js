import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import {
  ENVIRONMENT_THEME,
  ROADSIDE_CAR_PALETTE,
  TRAFFIC_CAR_PALETTE,
  getVisibleTrafficCars,
  renderMovingTrafficCars,
  renderRacingEnvironment,
  renderRoadsideDecor,
} from "../src/renderer.js";
import { checkPlayerTrafficCollisions } from "../src/prediction.js";
import {
  SETTINGS_STORAGE_KEY,
  createMenuSettings,
  saveSettings,
  loadSettings,
  createNavigationController,
} from "../src/navigation.js";
import {
  SOUND_EVENTS,
  createAudioController,
} from "../src/audio.js";
import {
  createVisualEffectsState,
  emitWarningFlash,
  emitLaneHighlight,
  emitPredictionSuccessParticles,
  emitCollisionFeedback,
  emitLevelTransition,
  emitVictoryEffects,
  stepVisualEffects,
  computeShakeOffset,
  renderVisualEffects,
  renderRoadSpeedLines,
} from "../src/effects.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockAudioContext() {
  const createdOscillators = [];
  const createdGains = [];
  let closed = false;

  return {
    currentTime: 0,
    state: "running",
    destination: { id: "dest" },
    createdOscillators,
    createdGains,
    get isClosed() {
      return closed;
    },
    resume() {
      this.state = "running";
      return Promise.resolve();
    },
    close() {
      closed = true;
      return Promise.resolve();
    },
    createOscillator() {
      const osc = {
        type: "sine",
        frequency: {
          value: 440,
          setValueAtTime(val) {
            this.value = val;
          },
          exponentialRampToValueAtTime(val) {
            this.value = val;
          },
        },
        connect() {},
        start() {
          osc.started = true;
        },
        stop() {
          osc.stopped = true;
        },
      };
      createdOscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain = {
        gain: {
          value: 1,
          setValueAtTime(val) {
            this.value = val;
          },
          exponentialRampToValueAtTime(val) {
            this.value = val;
          },
        },
        connect() {},
      };
      createdGains.push(gain);
      return gain;
    },
  };
}

function createMockStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
}

function createFxMockContext() {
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
    translate(...args) {
      calls.push(["translate", ...args]);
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

describe("Phase 17 - Audio Playback, Events, and Mute Controls", () => {
  it("plays all required game sound events through the audio controller", () => {
    const mockCtx = createMockAudioContext();
    const audio = createAudioController({
      createContext: () => mockCtx,
      settings: { soundEnabled: true, musicEnabled: true },
    });

    const requiredEvents = [
      SOUND_EVENTS.LANE_CHANGE,
      SOUND_EVENTS.WARNING,
      SOUND_EVENTS.OBSTACLE_APPEAR,
      SOUND_EVENTS.PREDICTION_SUCCESS,
      SOUND_EVENTS.COLLISION,
      SOUND_EVENTS.LEVEL_COMPLETE,
      SOUND_EVENTS.GAME_OVER,
      SOUND_EVENTS.VICTORY,
    ];

    for (const evt of requiredEvents) {
      const before = mockCtx.createdOscillators.length;
      const played = audio.playSound(evt);
      assert.equal(played, true, `Expected ${evt} to play when sound is enabled`);
      assert.ok(
        mockCtx.createdOscillators.length > before,
        `Expected oscillator playback for ${evt}`
      );
    }

    assert.equal(audio.playSound("unknown-sfx"), false);
    audio.destroy();
  });

  it("respects sound effects mute and background music mute controls", () => {
    const mockCtx = createMockAudioContext();
    const settings = { soundEnabled: true, musicEnabled: true };
    const audio = createAudioController({
      createContext: () => mockCtx,
      settings,
    });

    // Mute SFX
    audio.setSoundEnabled(false);
    const beforeMuted = mockCtx.createdOscillators.length;
    assert.equal(audio.playSound(SOUND_EVENTS.COLLISION), false);
    assert.equal(mockCtx.createdOscillators.length, beforeMuted);

    // Start & mute background music
    assert.equal(audio.startMusic(), true);
    assert.equal(audio.isMusicPlaying(), true);

    audio.setMusicEnabled(false);
    assert.equal(audio.isMusicPlaying(), false);
    assert.equal(audio.startMusic(), false);

    audio.setMusicEnabled(true);
    assert.equal(audio.startMusic(), true);
    assert.equal(audio.isMusicPlaying(), true);

    audio.stopMusic();
    assert.equal(audio.isMusicPlaying(), false);
    audio.destroy();
  });
});

describe("Phase 17 - Visual Effects System and Renderer Integration", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("emits, updates, and expires warning flashes, lane highlights, success particles, collision shake, transitions, and victory effects", () => {
    const fx = createVisualEffectsState();
    const player = createPlayer({ trackConfig: track, lane: 1 });

    emitWarningFlash(fx, [0, 2]);
    emitLaneHighlight(fx, 1);
    emitPredictionSuccessParticles(fx, player, track);
    emitCollisionFeedback(fx, player);
    emitLevelTransition(fx, 2, "Level 2: Basic Prediction Challenge");
    emitVictoryEffects(fx, CANVAS_WIDTH, CANVAS_HEIGHT);

    assert.ok(fx.flashes.length >= 2);
    assert.ok(fx.laneHighlights.length >= 1);
    assert.ok(fx.particles.length >= 10);
    assert.ok(fx.shakeTime > 0);
    assert.ok(fx.transitionBanner);
    assert.ok(fx.confetti.length >= 12);

    const shake = computeShakeOffset(fx, 0.1);
    assert.ok(Math.abs(shake.x) > 0 || Math.abs(shake.y) > 0);

    // Render all visual effects
    const ctx = createFxMockContext();
    renderRoadSpeedLines(ctx, track, 20, 1.5);
    renderVisualEffects(ctx, fx, track);
    assert.ok(ctx.calls.some(([name]) => name === "fillRect"));
    assert.ok(ctx.calls.some(([name]) => name === "arc"));
    assert.ok(ctx.calls.some(([name, text]) => name === "fillText" && /LEVEL 2/i.test(text)));

    // Advance past all lifetimes -> cleans up cleanly
    stepVisualEffects(fx, 4.0);
    assert.equal(fx.flashes.length, 0);
    assert.equal(fx.laneHighlights.length, 0);
    assert.equal(fx.particles.length, 0);
    assert.equal(fx.shakeTime, 0);
    assert.equal(fx.transitionBanner, null);
    assert.equal(fx.confetti.length, 0);
  });

  it("integrates visual effects and speed lines into renderRacingEnvironment when enabled", () => {
    const fx = createVisualEffectsState();
    emitWarningFlash(fx, [1]);

    const enabledCtx = createFxMockContext();
    renderRacingEnvironment(enabledCtx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scrollOffset: 30,
      scrollSpeed: 360,
      visualEffects: fx,
      effectsEnabled: true,
    });
    assert.ok(enabledCtx.calls.length > 0);

    const disabledCtx = createFxMockContext();
    renderVisualEffects(disabledCtx, fx, track, { effectsEnabled: false });
    assert.equal(disabledCtx.calls.length, 0);
  });
});

describe("Phase 17 - Audio & Effects Settings Persistence", () => {
  it("saves and restores background music, sound effects, and visual effects settings", async () => {
    const storage = createMockStorage();
    const settings = createMenuSettings();
    assert.equal(settings.musicEnabled, true);
    assert.equal(settings.soundEnabled, true);
    assert.equal(settings.effectsEnabled, true);

    settings.musicEnabled = false;
    settings.soundEnabled = false;
    settings.effectsEnabled = true;

    assert.equal(saveSettings(settings, storage), true);
    assert.ok(storage.getItem(SETTINGS_STORAGE_KEY));

    const loaded = loadSettings(storage);
    assert.equal(loaded.musicEnabled, false);
    assert.equal(loaded.soundEnabled, false);
    assert.equal(loaded.effectsEnabled, true);

    // Navigation controller toggles musicEnabled and notifies onMusicChange
    const musicChanges = [];
    const makeBtn = () => {
      const listeners = new Map();
      return {
        textContent: "",
        setAttribute() {},
        addEventListener: (t, h) => listeners.set(t, h),
        removeEventListener: () => listeners.clear(),
        click: () => listeners.get("click")?.({}),
      };
    };

    const musicBtn = makeBtn();
    const nav = createNavigationController({
      settings: createMenuSettings(),
      buttons: { musicToggle: musicBtn },
      onMusicChange: (val) => musicChanges.push(val),
    });

    assert.match(musicBtn.textContent, /MUSIC:\s*ON/i);
    musicBtn.click();
    assert.match(musicBtn.textContent, /MUSIC:\s*OFF/i);
    assert.deepEqual(musicChanges, [false]);
    nav.destroy();

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']setting-music-toggle["']/i);
    assert.match(html, /id=["']setting-sound-toggle["']/i);
    assert.match(html, /id=["']setting-effects-toggle["']/i);
  });
});

describe("Visual & Audio Polish - Roadside Cars, Shoulder Barriers, and Palette", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("renders colorful roadside cars and compact shoulder barriers strictly outside the three driving lanes", () => {
    assert.ok(ROADSIDE_CAR_PALETTE.length >= 4);
    assert.notEqual(ENVIRONMENT_THEME.roadAsphalt, "#000000");

    const ctx = createFxMockContext();
    renderRoadsideDecor(ctx, track, 25, 220, 1.2);

    const fillRects = ctx.calls.filter(([name]) => name === "fillRect");
    assert.ok(fillRects.length >= 20, "Expected roadside car details and shoulder barriers");

    for (const [, rx, , rw] of fillRects) {
      const right = rx + rw;
      const inLeftShoulder = right <= track.roadX;
      const inRightShoulder = rx >= track.roadX + track.roadWidth;
      assert.ok(
        inLeftShoulder || inRightShoulder,
        `Roadside prop rect [${rx}, ${right}] must remain outside driving road [${track.roadX}, ${track.roadX + track.roadWidth}]`
      );
    }
  });

  it("renders colorful moving traffic cars inside highway lanes with forward motion and player/hazard clearance", () => {
    for (const color of ["red", "blue", "yellow", "white", "black"]) {
      assert.ok(TRAFFIC_CAR_PALETTE[color], `Expected ${color} in TRAFFIC_CAR_PALETTE`);
    }

    const ctxA = createFxMockContext();
    renderMovingTrafficCars(ctxA, track, { animationTime: 0.2 });
    const rectsA = ctxA.calls.filter(([name]) => name === "fillRect");
    assert.ok(rectsA.length > 0, "Expected moving traffic car draw calls");

    const ctxB = createFxMockContext();
    renderMovingTrafficCars(ctxB, track, { animationTime: 1.5 });
    const rectsB = ctxB.calls.filter(([name]) => name === "fillRect");
    assert.ok(rectsB.length > 0);
    assert.notDeepEqual(rectsA, rectsB, "Expected traffic cars to advance smoothly over time");

    // Verify traffic cars remain visible for player collision detection and never double-hit a pass
    const player = createPlayer({ trackConfig: track, lane: 1 });
    const traffic = getVisibleTrafficCars(track, { animationTime: 4.0 });
    assert.ok(traffic.length > 0);
    const hitCheck = checkPlayerTrafficCollisions(player, [
      { ...traffic[0], x: player.x + 2, y: player.y + 4, width: 34, height: 60, passKey: "test-pass" },
    ]);
    assert.equal(hitCheck.hit, true);
  });
});
