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
import { WARNING_TYPES } from "../src/warnings.js";
import {
  createLevelProgression,
  isLevelUnlocked,
  canStartLevel,
  unlockNextLevel,
} from "../src/level2.js";
import { LEVEL_3_CONFIG } from "../src/level3.js";
import {
  LEVEL_4_CONFIG,
  createLevel4Runner,
  getLevel4Progress,
  stepLevel4,
  syncLevel4Hud,
} from "../src/level4.js";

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

describe("Phase 14 - Level 4 Configuration, Reaction Reduction, and Patterns", () => {
  it("configures Level 4 as hard difficulty with higher speed and gradually reduced reaction times", () => {
    assert.equal(LEVEL_4_CONFIG.levelNumber, 4);
    assert.match(LEVEL_4_CONFIG.title, /Level 4:\s*Advanced Prediction/i);
    assert.equal(LEVEL_4_CONFIG.difficulty, "hard");
    assert.ok(LEVEL_4_CONFIG.scrollSpeed > LEVEL_3_CONFIG.scrollSpeed);
    assert.ok(LEVEL_4_CONFIG.obstacleSpeedMultiplier > LEVEL_3_CONFIG.obstacleSpeedMultiplier);

    const firstDuration = LEVEL_4_CONFIG.waves[0].warningDuration;
    const lastDuration = LEVEL_4_CONFIG.waves[LEVEL_4_CONFIG.waves.length - 1].warningDuration;
    assert.ok(
      lastDuration < firstDuration,
      "Level 4 should gradually reduce reaction time across the level"
    );
    assert.ok(lastDuration >= 1.0, "Reaction time must remain fair and humanly readable");
  });

  it("includes special hazard patterns, changing obstacle types, and achievable safe paths", () => {
    const usedTypes = new Set();
    let specialCount = 0;
    let twoStageCount = 0;

    for (const wave of LEVEL_4_CONFIG.waves) {
      assert.equal(hasSafePath(wave.lanes), true);
      usedTypes.add(wave.type);
      if (wave.specialWarning) {
        specialCount += 1;
      }
      if (wave.followUp) {
        twoStageCount += 1;
        usedTypes.add(wave.followUp.type);
        assert.equal(hasSafePath([...wave.lanes, ...wave.followUp.lanes]), true);
      }
    }

    assert.equal(usedTypes.size, 5, "Level 4 should combine all 5 obstacle types");
    assert.ok(specialCount >= 2, "Level 4 should feature special hazard warning patterns");
    assert.ok(twoStageCount >= 3, "Level 4 should feature rapid two-stage warning sequences");
  });
});

describe("Phase 14 - Level 4 Unlocking Progression", () => {
  it("unlocks Level 4 only after Level 3 is completed and keeps Level 5 locked", () => {
    const progression = createLevelProgression();

    assert.equal(isLevelUnlocked(progression, 4), false);
    assert.equal(canStartLevel(progression, 4), false);

    unlockNextLevel(progression, 1);
    unlockNextLevel(progression, 2);
    assert.equal(isLevelUnlocked(progression, 3), true);
    assert.equal(isLevelUnlocked(progression, 4), false);

    unlockNextLevel(progression, 3);
    assert.equal(isLevelUnlocked(progression, 4), true);
    assert.equal(canStartLevel(progression, 4), true);
    assert.equal(isLevelUnlocked(progression, 5), false);
  });
});

describe("Phase 14 - Level 4 Achievability, Special Warnings, and Completion", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("executes all advanced sequences fairly with special warnings and completes with bonus", () => {
    const state = {
      currentLevel: 4,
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

    const runner = createLevel4Runner({ trackConfig: track });
    let feedbackEffects = [];
    let observedSpecialWarning = false;

    const dt = 0.05;
    for (let step = 0; step < 1200 && state.status === "playing"; step += 1) {
      state.time += dt;

      const threatened = new Set();
      for (const w of state.warningIndicators) {
        if (w.type === WARNING_TYPES.SPECIAL_HAZARD) {
          observedSpecialWarning = true;
        }
        for (const lane of w.targetLanes ?? [w.targetLane]) {
          threatened.add(lane);
        }
      }
      for (const obs of state.obstacles) {
        if (obs.visible && obs.y + obs.height >= state.player.y - 90) {
          threatened.add(obs.lane);
        }
      }

      assert.ok(threatened.size < 3, "Every Level 4 moment must leave at least one safe lane");

      const safeLane = [0, 1, 2].find((lane) => !threatened.has(lane));
      if (safeLane !== undefined && state.player.currentLane !== safeLane) {
        movePlayerToLane(state.player, safeLane, track);
      } else if (state.warningIndicators.length > 0 && safeLane === undefined) {
        const fallbackSafe = getSafeLanesForWarning(state.warningIndicators[0])[0];
        movePlayerToLane(state.player, fallbackSafe, track);
      }

      updatePlayerMovement(state.player, dt, track);
      const stepResult = stepLevel4(runner, state, feedbackEffects, dt);
      feedbackEffects = stepResult.feedbackEffects;
    }

    assert.equal(state.status, "completed");
    assert.equal(observedSpecialWarning, true);
    assert.ok(state.successfulPredictions >= LEVEL_4_CONFIG.targetSuccessfulPredictions);
    assert.equal(getLevel4Progress(runner, state).percent, 100);
    assert.ok(
      state.score >=
        LEVEL_4_CONFIG.targetSuccessfulPredictions * LEVEL_4_CONFIG.scoreConfig.avoidancePoints +
          LEVEL_4_CONFIG.scoreConfig.levelCompletionBonus
    );
  });
});

describe("Phase 14 - Level 4 UI Integration", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("synchronizes Level 4 title and progress in DOM and includes Level 4 UI controls in HTML", async () => {
    const runner = createLevel4Runner({ trackConfig: track });
    runner.wavesCompleted = 6;

    const state = {
      currentLevel: 4,
      status: "playing",
      score: 1200,
      lives: 3,
      time: 18.0,
      predictionCount: 6,
      successfulPredictions: 6,
    };

    const mockDoc = createMockDoc([
      "level-title",
      "tutorial-text",
      "level-progress-text",
      "level-progress-fill",
    ]);

    syncLevel4Hud(runner, state, mockDoc);

    assert.match(
      mockDoc.getElementById("level-title").textContent,
      /Level 4:\s*Advanced Prediction/i
    );
    assert.match(mockDoc.getElementById("level-progress-text").textContent, /6\s*\/\s*12/);
    assert.equal(mockDoc.getElementById("level-progress-fill").style.width, "50%");

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']btn-levels-play-4["']/i);
    assert.match(html, /id=["']level-4-status["']/i);
  });
});
