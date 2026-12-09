import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CANVAS_WIDTH, CANVAS_HEIGHT } from "../src/canvas.js";
import { createTrackConfig } from "../src/lanes.js";
import { createPlayer } from "../src/player.js";
import { movePlayerToLane, updatePlayerMovement } from "../src/movement.js";
import { hasSafePath } from "../src/obstacles.js";
import { getSafeLanesForWarning } from "../src/prediction.js";
import {
  LEVEL_2_CONFIG,
  createLevelProgression,
  isLevelUnlocked,
  canStartLevel,
  unlockNextLevel,
} from "../src/level2.js";
import {
  LEVEL_3_CONFIG,
  TWO_STAGE_BONUS_POINTS,
  createLevel3Runner,
  getLevel3Progress,
  stepLevel3,
  syncLevel3Hud,
} from "../src/level3.js";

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

describe("Phase 13 - Level 3 Configuration, Speed, and Two-Stage Patterns", () => {
  it("configures Level 3 as medium difficulty with faster speed and higher prediction bonuses than Level 2", () => {
    assert.equal(LEVEL_3_CONFIG.levelNumber, 3);
    assert.match(LEVEL_3_CONFIG.title, /Level 3:\s*Multiple Hazard Challenge/i);
    assert.equal(LEVEL_3_CONFIG.difficulty, "medium");
    assert.ok(LEVEL_3_CONFIG.scrollSpeed > LEVEL_2_CONFIG.scrollSpeed);
    assert.ok(LEVEL_3_CONFIG.obstacleSpeedMultiplier > LEVEL_2_CONFIG.obstacleSpeedMultiplier);
    assert.ok(
      LEVEL_3_CONFIG.scoreConfig.streakBonus > LEVEL_2_CONFIG.scoreConfig.streakBonus,
      "Level 3 should increase consecutive prediction bonus scoring"
    );
    assert.ok(TWO_STAGE_BONUS_POINTS > 0);
  });

  it("includes two-stage warning sequences that always maintain at least one safe lane", () => {
    const twoStageWaves = LEVEL_3_CONFIG.waves.filter((wave) => Boolean(wave.followUp));
    assert.ok(twoStageWaves.length >= 2, "Level 3 should feature multiple two-stage sequences");

    for (const wave of LEVEL_3_CONFIG.waves) {
      assert.equal(hasSafePath(wave.lanes), true);
      if (wave.followUp) {
        assert.equal(
          hasSafePath([...wave.lanes, ...wave.followUp.lanes]),
          true,
          "Combined two-stage warning lanes must still leave >= 1 safe lane"
        );
      }
    }
  });
});

describe("Phase 13 - Level 3 Unlocking Progression", () => {
  it("keeps Level 3 locked until Level 2 is completed and leaves Levels 4-5 locked", () => {
    const progression = createLevelProgression();

    assert.equal(isLevelUnlocked(progression, 3), false);
    assert.equal(canStartLevel(progression, 3), false);

    unlockNextLevel(progression, 1);
    assert.equal(isLevelUnlocked(progression, 2), true);
    assert.equal(isLevelUnlocked(progression, 3), false);

    unlockNextLevel(progression, 2);
    assert.equal(isLevelUnlocked(progression, 3), true);
    assert.equal(canStartLevel(progression, 3), true);
    assert.equal(isLevelUnlocked(progression, 4), false);
    assert.equal(isLevelUnlocked(progression, 5), false);
  });
});

describe("Phase 13 - Level 3 Two-Stage Execution, Bonus Scoring, and Completion", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("triggers concurrent two-stage warnings, awards prediction bonuses, and completes Level 3", () => {
    const state = {
      currentLevel: 3,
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

    const runner = createLevel3Runner({ trackConfig: track });
    let feedbackEffects = [];
    let maxConcurrentWarnings = 0;

    const dt = 0.05;
    for (let step = 0; step < 1000 && state.status === "playing"; step += 1) {
      state.time += dt;

      if (state.warningIndicators.length > maxConcurrentWarnings) {
        maxConcurrentWarnings = state.warningIndicators.length;
      }

      const threatened = new Set();
      for (const w of state.warningIndicators) {
        for (const lane of w.targetLanes ?? [w.targetLane]) {
          threatened.add(lane);
        }
      }
      for (const obs of state.obstacles) {
        if (obs.visible && obs.y + obs.height >= state.player.y - 90) {
          threatened.add(obs.lane);
        }
      }

      assert.ok(threatened.size < 3, "Level 3 must never block all 3 lanes simultaneously");

      const safeLane = [0, 1, 2].find((lane) => !threatened.has(lane));
      if (safeLane !== undefined && state.player.currentLane !== safeLane) {
        movePlayerToLane(state.player, safeLane, track);
      } else if (state.warningIndicators.length > 0 && safeLane === undefined) {
        const fallbackSafe = getSafeLanesForWarning(state.warningIndicators[0])[0];
        movePlayerToLane(state.player, fallbackSafe, track);
      }

      updatePlayerMovement(state.player, dt, track);
      const stepResult = stepLevel3(runner, state, feedbackEffects, dt);
      feedbackEffects = stepResult.feedbackEffects;
    }

    assert.equal(state.status, "completed");
    assert.ok(maxConcurrentWarnings >= 2, "Expected two-stage warnings active simultaneously");
    assert.ok(state.successfulPredictions >= LEVEL_3_CONFIG.targetSuccessfulPredictions);
    assert.ok(runner.twoStageBonusesAwarded >= 1, "Expected two-stage bonus scoring to trigger");
    assert.equal(getLevel3Progress(runner, state).percent, 100);
    assert.ok(
      state.score >=
        LEVEL_3_CONFIG.targetSuccessfulPredictions * LEVEL_3_CONFIG.scoreConfig.avoidancePoints +
          LEVEL_3_CONFIG.scoreConfig.levelCompletionBonus
    );
  });
});

describe("Phase 13 - Level 3 UI Integration", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("synchronizes Level 3 title and progress in DOM and includes Level 3 UI controls in HTML", async () => {
    const runner = createLevel3Runner({ trackConfig: track });
    runner.wavesCompleted = 5;

    const state = {
      currentLevel: 3,
      status: "playing",
      score: 900,
      lives: 3,
      time: 15.2,
      predictionCount: 5,
      successfulPredictions: 5,
    };

    const mockDoc = createMockDoc([
      "level-title",
      "tutorial-text",
      "level-progress-text",
      "level-progress-fill",
    ]);

    syncLevel3Hud(runner, state, mockDoc);

    assert.match(
      mockDoc.getElementById("level-title").textContent,
      /Level 3:\s*Multiple Hazard Challenge/i
    );
    assert.match(mockDoc.getElementById("level-progress-text").textContent, /5\s*\/\s*10/);
    assert.equal(mockDoc.getElementById("level-progress-fill").style.width, "50%");

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']btn-levels-play-3["']/i);
    assert.match(html, /id=["']level-3-status["']/i);
  });
});
