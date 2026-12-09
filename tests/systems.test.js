import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import { createWarningIndicator } from "../src/warnings.js";
import { OBSTACLE_TYPES, createObstacle } from "../src/obstacles.js";
import { stepPredictionMechanics } from "../src/prediction.js";
import {
  DEFAULT_SCORE_CONFIG,
  STARTING_LIVES,
  createScoreTracker,
  awardSuccessfulPrediction,
  applyWrongPredictionPenalty,
  applyCollisionPenalty,
  awardLevelCompletionBonus,
  applyLifeLoss,
  createGameTimer,
  startTimer,
  pauseTimer,
  resumeTimer,
  stopTimer,
  resetTimer,
  tickTimer,
  getFailedPredictions,
  getHudSnapshot,
  formatElapsedTime,
  syncHud,
  resetGameplayState,
} from "../src/systems.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockDocument(ids) {
  const elements = new Map(ids.map((id) => [id, { id, textContent: "" }]));
  return {
    elements,
    getElementById(id) {
      return elements.get(id) ?? null;
    },
  };
}

describe("Phase 9 - Configurable Score System", () => {
  it("awards +100 points for successful avoidance and bonus points for consecutive streaks", () => {
    const state = {
      score: 0,
      predictionCount: 0,
      successfulPredictions: 0,
    };
    const tracker = createScoreTracker();

    const first = awardSuccessfulPrediction(state, tracker);
    assert.equal(first.pointsAwarded, DEFAULT_SCORE_CONFIG.avoidancePoints);
    assert.equal(first.streak, 1);
    assert.equal(state.score, 100);

    const second = awardSuccessfulPrediction(state, tracker);
    assert.equal(second.streak, 2);
    assert.ok(second.bonusPoints > 0, "Consecutive predictions should grant bonus points");
    assert.equal(second.pointsAwarded, 100 + DEFAULT_SCORE_CONFIG.streakBonus);
    assert.equal(state.score, 200 + DEFAULT_SCORE_CONFIG.streakBonus);

    // Custom scoring configuration overrides defaults
    const customState = { score: 0 };
    const customTracker = createScoreTracker();
    const customAward = awardSuccessfulPrediction(customState, customTracker, {
      avoidancePoints: 250,
      streakBonus: 50,
    });
    assert.equal(customAward.pointsAwarded, 250);
    assert.equal(customState.score, 250);
  });

  it("resets streak and applies configurable penalties for collisions and wrong decisions", () => {
    const state = { score: 200 };
    const tracker = createScoreTracker();
    awardSuccessfulPrediction(state, tracker);
    assert.equal(tracker.streak, 1);

    applyWrongPredictionPenalty(state, tracker);
    assert.equal(tracker.streak, 0);
    assert.equal(state.score, 300 - DEFAULT_SCORE_CONFIG.wrongLanePenalty);

    applyCollisionPenalty(state, tracker);
    assert.equal(
      state.score,
      300 - DEFAULT_SCORE_CONFIG.wrongLanePenalty - DEFAULT_SCORE_CONFIG.collisionPenalty
    );

    // Never drops below zero
    state.score = 10;
    applyCollisionPenalty(state, tracker);
    assert.equal(state.score, 0);
  });

  it("supports awarding a configurable level completion bonus", () => {
    const state = { score: 400 };
    const awarded = awardLevelCompletionBonus(state);
    assert.equal(awarded, DEFAULT_SCORE_CONFIG.levelCompletionBonus);
    assert.equal(state.score, 400 + DEFAULT_SCORE_CONFIG.levelCompletionBonus);
  });
});

describe("Phase 9 - Lives System and Collision Integration", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("starts with 3 lives, reduces lives on collision, and triggers gameover at zero", () => {
    assert.equal(STARTING_LIVES, 3);
    const state = { lives: STARTING_LIVES, status: "playing", score: 150 };

    applyLifeLoss(state, 1);
    assert.equal(state.lives, 2);
    assert.equal(state.status, "playing");

    applyLifeLoss(state, 2);
    assert.equal(state.lives, 0);
    assert.equal(state.status, "gameover");
  });

  it("integrates scoring and life reduction through stepPredictionMechanics", () => {
    const player = createPlayer({ trackConfig: track, lane: 0 });
    const warn = createWarningIndicator({ targetLane: 2, duration: 0.5, trackConfig: track });
    const obstacleHit = createObstacle({
      type: OBSTACLE_TYPES.ROADBLOCK,
      targetLane: 0,
      warningId: "w-hit",
      y: player.y - 90,
      trackConfig: track,
    });
    obstacleHit.visible = true;
    obstacleHit.visibilityState = "visible";

    const state = {
      currentLevel: 1,
      status: "playing",
      score: 0,
      lives: 3,
      time: 0,
      player,
      obstacles: [obstacleHit],
      warningIndicators: [warn],
      predictionCount: 0,
      successfulPredictions: 0,
    };

    stepPredictionMechanics(state, [], 0.5, track);

    assert.equal(state.successfulPredictions, 1);
    // +100 for safe prediction, then -50 for collision with visible obstacle in lane 0
    assert.equal(state.score, 100 - DEFAULT_SCORE_CONFIG.collisionPenalty);
    assert.equal(state.lives, 2);
  });
});

describe("Phase 9 - Game Timer Lifecycle", () => {
  it("starts, pauses, resumes, stops, and resets elapsed gameplay time accurately", () => {
    const timer = createGameTimer();
    assert.equal(timer.elapsed, 0);
    assert.equal(timer.running, false);

    startTimer(timer);
    tickTimer(timer, 2.5);
    assert.equal(timer.elapsed, 2.5);

    pauseTimer(timer);
    assert.equal(timer.paused, true);
    tickTimer(timer, 5.0);
    assert.equal(timer.elapsed, 2.5, "Timer must not advance while paused");

    resumeTimer(timer);
    tickTimer(timer, 1.5);
    assert.equal(timer.elapsed, 4.0);

    stopTimer(timer);
    assert.equal(timer.stopped, true);
    tickTimer(timer, 3.0);
    assert.equal(timer.elapsed, 4.0, "Timer must stay stopped after game ends");

    // Cannot resume a stopped timer until reset
    resumeTimer(timer);
    tickTimer(timer, 1.0);
    assert.equal(timer.elapsed, 4.0);

    resetTimer(timer);
    assert.equal(timer.elapsed, 0);
    assert.equal(timer.stopped, false);
    assert.equal(timer.paused, false);
    assert.equal(timer.running, true);
  });

  it("resets score, lives, timer, predictions, and player position on restart", () => {
    const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
    const state = {
      currentLevel: 1,
      status: "gameover",
      score: 450,
      lives: 0,
      time: 32.4,
      player: createPlayer({ trackConfig: track, lane: 0 }),
      obstacles: [{ id: "obs-1" }],
      warningIndicators: [{ id: "warn-1" }],
      predictionCount: 8,
      successfulPredictions: 5,
    };

    resetGameplayState(state, track);

    assert.equal(state.status, "playing");
    assert.equal(state.score, 0);
    assert.equal(state.lives, 3);
    assert.equal(state.time, 0);
    assert.equal(state.predictionCount, 0);
    assert.equal(state.successfulPredictions, 0);
    assert.deepEqual(state.obstacles, []);
    assert.deepEqual(state.warningIndicators, []);
    assert.equal(state.player.currentLane, 1);
  });
});

describe("Phase 9 - Prediction Accuracy and Dynamic HUD", () => {
  it("tracks failed predictions, accuracy, and updates all required HUD elements", async () => {
    const state = {
      currentLevel: 1,
      status: "playing",
      score: 225,
      lives: 2,
      time: 14.36,
      predictionCount: 4,
      successfulPredictions: 3,
    };

    assert.equal(getFailedPredictions(state), 1);

    const snapshot = getHudSnapshot(state);
    assert.equal(snapshot.score, 225);
    assert.equal(snapshot.lives, 2);
    assert.equal(snapshot.level, 1);
    assert.equal(snapshot.formattedTime, formatElapsedTime(14.36));
    assert.equal(snapshot.successfulPredictions, 3);
    assert.equal(snapshot.failedPredictions, 1);
    assert.equal(snapshot.accuracy, 75);

    const mockDoc = createMockDocument([
      "hud-level",
      "hud-score",
      "hud-lives",
      "hud-time",
      "hud-predictions",
      "hud-accuracy",
      "hud-status",
    ]);

    syncHud(state, mockDoc);

    assert.equal(mockDoc.getElementById("hud-level").textContent, "1");
    assert.equal(mockDoc.getElementById("hud-score").textContent, "225");
    assert.equal(mockDoc.getElementById("hud-lives").textContent, "2");
    assert.equal(mockDoc.getElementById("hud-time").textContent, "14.4s");
    assert.equal(mockDoc.getElementById("hud-predictions").textContent, "3/4");
    assert.equal(mockDoc.getElementById("hud-accuracy").textContent, "75%");
    assert.equal(mockDoc.getElementById("hud-status").textContent, "PLAYING");

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']hud-accuracy["']/i);
    assert.match(html, /id=["']hud-predictions["']/i);
    assert.match(html, /id=["']hud-score["']/i);
    assert.match(html, /id=["']hud-lives["']/i);
    assert.match(html, /id=["']hud-time["']/i);
    assert.match(html, /id=["']hud-level["']/i);
  });
});
