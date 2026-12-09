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
  LEVEL_1_CONFIG,
  createLevel1Runner,
  getLevel1Progress,
  stepLevel1,
  syncLevel1Hud,
} from "../src/level1.js";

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

describe("Phase 11 - Level 1 Configuration and Beginner-Friendly Design", () => {
  it("defines Level 1 title, easy difficulty, level-specific scoring, and safe waves", () => {
    assert.equal(LEVEL_1_CONFIG.levelNumber, 1);
    assert.match(LEVEL_1_CONFIG.title, /Level 1:\s*Prediction Training/i);
    assert.equal(LEVEL_1_CONFIG.difficulty, "easy");
    assert.ok(LEVEL_1_CONFIG.waves.length >= 5, "Level 1 should include a multi-wave training sequence");
    assert.ok(LEVEL_1_CONFIG.targetSuccessfulPredictions >= 4);

    // First wave must be a gentle single-lane warning with generous reaction time
    const firstWave = LEVEL_1_CONFIG.waves[0];
    assert.equal(firstWave.lanes.length, 1);
    assert.ok(firstWave.warningDuration >= 2.0, "First warning should allow ample reaction time");
    assert.ok(firstWave.instruction.length > 0);

    // Every curated wave must leave at least one safe lane
    for (const wave of LEVEL_1_CONFIG.waves) {
      assert.equal(hasSafePath(wave.lanes), true);
      assert.ok(wave.instruction.length > 0);
    }

    // Later waves introduce slightly more complex multi-lane patterns
    assert.ok(
      LEVEL_1_CONFIG.waves.some((wave) => wave.lanes.length === 2),
      "Level 1 should gradually introduce two-lane warning patterns"
    );
  });
});

describe("Phase 11 - Level 1 Progression, Tutorial, and Completion", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("spawns waves gradually, updates tutorial instructions, and completes with bonus", () => {
    const state = {
      currentLevel: 1,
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

    const runner = createLevel1Runner({ trackConfig: track });
    let feedbackEffects = [];

    assert.equal(getLevel1Progress(runner, state).percent, 0);
    assert.match(runner.currentInstruction, /welcome|warning/i);

    // Simulate Level 1 frame-by-frame, moving the player to a safe lane whenever a warning appears
    const dt = 0.1;
    for (let step = 0; step < 450 && state.status === "playing"; step += 1) {
      state.time += dt;

      if (state.warningIndicators.length > 0) {
        const activeWarning = state.warningIndicators[0];
        const safeLanes = getSafeLanesForWarning(activeWarning);
        if (!safeLanes.includes(state.player.currentLane)) {
          movePlayerToLane(state.player, safeLanes[0], track);
        }
      }

      updatePlayerMovement(state.player, dt, track);
      const stepResult = stepLevel1(runner, state, feedbackEffects, dt);
      feedbackEffects = stepResult.feedbackEffects;
    }

    assert.equal(state.status, "completed");
    assert.equal(state.lives, 3);
    assert.ok(state.successfulPredictions >= LEVEL_1_CONFIG.targetSuccessfulPredictions);
    assert.ok(
      state.score >=
        LEVEL_1_CONFIG.targetSuccessfulPredictions * LEVEL_1_CONFIG.scoreConfig.avoidancePoints +
          LEVEL_1_CONFIG.scoreConfig.levelCompletionBonus
    );
    assert.equal(getLevel1Progress(runner, state).percent, 100);
    assert.match(runner.currentInstruction, /complete/i);
  });

  it("issues reinforcement wave if sequence finishes before reaching target safe predictions", () => {
    const state = {
      currentLevel: 1,
      status: "playing",
      score: 0,
      lives: 3,
      time: 0,
      player: createPlayer({ trackConfig: track, lane: 1 }),
      obstacles: [],
      warningIndicators: [],
      predictionCount: 5,
      successfulPredictions: 2, // below target of 4
    };

    const runner = createLevel1Runner({ trackConfig: track });
    runner.waveIndex = LEVEL_1_CONFIG.waves.length; // scripted waves exhausted
    runner.spawnCooldown = 0;

    stepLevel1(runner, state, [], 0.1);

    assert.equal(state.status, "playing");
    assert.equal(state.warningIndicators.length, 1, "Should spawn a reinforcement warning wave");
    assert.match(runner.currentInstruction, /reinforcement|safe/i);
  });
});

describe("Phase 11 - Level 1 UI and HUD Integration", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("synchronizes Level 1 title, tutorial text, and progress indicator in DOM", async () => {
    const runner = createLevel1Runner({ trackConfig: track });
    runner.wavesCompleted = 3;
    runner.currentInstruction = "Move to a safe lane!";

    const state = {
      currentLevel: 1,
      status: "playing",
      score: 300,
      lives: 3,
      time: 12.0,
      predictionCount: 3,
      successfulPredictions: 3,
    };

    const mockDoc = createMockDoc([
      "level-title",
      "tutorial-text",
      "level-progress-text",
      "level-progress-fill",
    ]);

    syncLevel1Hud(runner, state, mockDoc);

    assert.match(mockDoc.getElementById("level-title").textContent, /Level 1:\s*Prediction Training/i);
    assert.equal(mockDoc.getElementById("tutorial-text").textContent, "Move to a safe lane!");
    assert.match(mockDoc.getElementById("level-progress-text").textContent, /3\s*\/\s*6/);
    assert.equal(mockDoc.getElementById("level-progress-fill").style.width, "50%");

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']level-title["']/i);
    assert.match(html, /id=["']tutorial-text["']/i);
    assert.match(html, /id=["']level-progress-text["']/i);
    assert.match(html, /id=["']level-progress-fill["']/i);
  });
});
