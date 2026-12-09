import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import { movePlayerToLane, updatePlayerMovement } from "../src/movement.js";
import { hasSafePath, OBSTACLE_TYPES } from "../src/obstacles.js";
import { getSafeLanesForWarning } from "../src/prediction.js";
import { LEVEL_1_CONFIG } from "../src/level1.js";
import {
  LEVEL_2_CONFIG,
  createLevelProgression,
  isLevelUnlocked,
  unlockNextLevel,
  canStartLevel,
  createLevel2Runner,
  getLevel2Progress,
  stepLevel2,
  syncLevel2Hud,
} from "../src/level2.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockDoc(ids) {
  const map = new Map(ids.map((id) => [id, { id, textContent: "", style: {} }]));
  return {
    getElementById(id) {
      return map.get(id) ?? null;
    },
  };
}

describe("Phase 12 - Level 2 Configuration and Difficulty Scaling", () => {
  it("configures Level 2 with easy-to-medium difficulty, higher speed, and shorter warnings than Level 1", () => {
    assert.equal(LEVEL_2_CONFIG.levelNumber, 2);
    assert.match(LEVEL_2_CONFIG.title, /Level 2:\s*Basic Prediction Challenge/i);
    assert.equal(LEVEL_2_CONFIG.difficulty, "easy-medium");
    assert.ok(LEVEL_2_CONFIG.scrollSpeed > 220, "Level 2 should increase racing scroll speed");
    assert.ok(LEVEL_2_CONFIG.obstacleSpeedMultiplier > 1);
    assert.ok(LEVEL_2_CONFIG.waves.length >= 8);

    const avgLevel1Warning =
      LEVEL_1_CONFIG.waves.reduce((sum, w) => sum + w.warningDuration, 0) /
      LEVEL_1_CONFIG.waves.length;
    const avgLevel2Warning =
      LEVEL_2_CONFIG.waves.reduce((sum, w) => sum + w.warningDuration, 0) /
      LEVEL_2_CONFIG.waves.length;

    assert.ok(
      avgLevel2Warning < avgLevel1Warning,
      "Level 2 should have shorter warning intervals than Level 1"
    );
  });

  it("covers all three lane warnings, sequential hazards, multiple obstacle types, and safe paths", () => {
    const coveredLanes = new Set();
    const usedTypes = new Set();
    let hasMultiLane = false;
    let hasSequential = false;

    for (const wave of LEVEL_2_CONFIG.waves) {
      assert.equal(hasSafePath(wave.lanes), true, "Every wave must keep at least one safe lane");
      for (const lane of wave.lanes) {
        coveredLanes.add(lane);
      }
      usedTypes.add(wave.type);
      if (wave.lanes.length > 1) {
        hasMultiLane = true;
      }
      if (wave.allowOverlap) {
        hasSequential = true;
      }
    }

    assert.deepEqual([...coveredLanes].sort(), [0, 1, 2]);
    assert.ok(usedTypes.size >= 4, "Expected diverse obstacle types in Level 2");
    assert.equal(hasMultiLane, true);
    assert.equal(hasSequential, true);
    assert.ok(usedTypes.has(OBSTACLE_TYPES.MOVING_OBSTACLE));
  });
});

describe("Phase 12 - Level 2 Unlocking Progression", () => {
  it("keeps Level 2 locked until Level 1 is successfully completed", () => {
    const progression = createLevelProgression();

    assert.equal(isLevelUnlocked(progression, 1), true);
    assert.equal(isLevelUnlocked(progression, 2), false);
    assert.equal(canStartLevel(progression, 1), true);
    assert.equal(canStartLevel(progression, 2), false);

    // Completing Level 1 unlocks Level 2 (and not Levels 3-5)
    unlockNextLevel(progression, 1);
    assert.equal(isLevelUnlocked(progression, 2), true);
    assert.equal(canStartLevel(progression, 2), true);
    assert.equal(isLevelUnlocked(progression, 3), false);
  });
});

describe("Phase 12 - Level 2 Sequential Gameplay and Completion", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("spawns sequential hazards safely, applies speed multiplier, and completes with target", () => {
    const state = {
      currentLevel: 2,
      status: "playing",
      score: 0,
      lives: 3,
      time: 0,
      player: createPlayer({ trackConfig: track, lane: 1 }),
      obstacles: [],
      warningIndicators: [],
      predictionCount: 0,
      successfulPredictions: 0,
    };

    const runner = createLevel2Runner({ trackConfig: track });
    let feedbackEffects = [];
    let observedConcurrentWarnings = 0;

    const dt = 0.1;
    for (let step = 0; step < 500 && state.status === "playing"; step += 1) {
      state.time += dt;

      if (state.warningIndicators.length > 1) {
        observedConcurrentWarnings = Math.max(
          observedConcurrentWarnings,
          state.warningIndicators.length
        );
      }

      // Compute lanes unsafe across ALL active warnings and near-entry obstacles
      const threatened = new Set();
      for (const w of state.warningIndicators) {
        for (const lane of w.targetLanes ?? [w.targetLane]) {
          threatened.add(lane);
        }
      }
      for (const obs of state.obstacles) {
        if (obs.visible && obs.y + obs.height >= state.player.y - 80) {
          threatened.add(obs.lane);
        }
      }

      // Verify fairness: never all 3 lanes threatened simultaneously
      assert.ok(threatened.size < 3, "Concurrent Level 2 hazards must still leave >= 1 safe lane");

      const safeLane = [0, 1, 2].find((lane) => !threatened.has(lane));
      if (safeLane !== undefined && state.player.currentLane !== safeLane) {
        movePlayerToLane(state.player, safeLane, track);
      } else if (state.warningIndicators.length > 0 && safeLane === undefined) {
        const fallbackSafe = getSafeLanesForWarning(state.warningIndicators[0])[0];
        movePlayerToLane(state.player, fallbackSafe, track);
      }

      updatePlayerMovement(state.player, dt, track);
      const stepResult = stepLevel2(runner, state, feedbackEffects, dt);
      feedbackEffects = stepResult.feedbackEffects;
    }

    assert.equal(state.status, "completed");
    assert.ok(state.successfulPredictions >= LEVEL_2_CONFIG.targetSuccessfulPredictions);
    assert.ok(observedConcurrentWarnings >= 2, "Expected sequential overlapping warnings");
    assert.equal(getLevel2Progress(runner, state).percent, 100);
    assert.ok(
      state.score >=
        LEVEL_2_CONFIG.targetSuccessfulPredictions * LEVEL_2_CONFIG.scoreConfig.avoidancePoints +
          LEVEL_2_CONFIG.scoreConfig.levelCompletionBonus
    );
  });
});

describe("Phase 12 - Level 2 UI Integration", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("synchronizes Level 2 title and progress in DOM and includes Level 2 launch control in HTML", async () => {
    const runner = createLevel2Runner({ trackConfig: track });
    runner.wavesCompleted = 4;

    const state = {
      currentLevel: 2,
      status: "playing",
      score: 480,
      lives: 3,
      time: 10.5,
      predictionCount: 4,
      successfulPredictions: 4,
    };

    const mockDoc = createMockDoc([
      "level-title",
      "tutorial-text",
      "level-progress-text",
      "level-progress-fill",
    ]);

    syncLevel2Hud(runner, state, mockDoc);

    assert.match(
      mockDoc.getElementById("level-title").textContent,
      /Level 2:\s*Basic Prediction Challenge/i
    );
    assert.match(mockDoc.getElementById("level-progress-text").textContent, /4\s*\/\s*8/);
    assert.equal(mockDoc.getElementById("level-progress-fill").style.width, "50%");

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']btn-levels-play-2["']/i);
    assert.match(html, /id=["']level-2-status["']/i);
  });
});
