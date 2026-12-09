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
import { renderRacingEnvironment, FINAL_STAGE_THEME } from "../src/renderer.js";
import { SCREENS } from "../src/navigation.js";
import {
  createLevelProgression,
  isLevelUnlocked,
  canStartLevel,
  unlockNextLevel,
} from "../src/level2.js";
import { LEVEL_4_CONFIG } from "../src/level4.js";
import {
  LEVEL_5_CONFIG,
  FINAL_CHALLENGE_BONUS,
  createLevel5Runner,
  getLevel5Progress,
  stepLevel5,
  syncLevel5Hud,
  getVictorySummary,
  syncVictoryScreen,
} from "../src/level5.js";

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

describe("Phase 15 - Level 5 Configuration and Expert Challenge", () => {
  it("configures Level 5 as hard/expert difficulty combining all obstacle types at peak speed", () => {
    assert.equal(LEVEL_5_CONFIG.levelNumber, 5);
    assert.match(LEVEL_5_CONFIG.title, /Level 5:\s*Final Prediction Challenge/i);
    assert.match(LEVEL_5_CONFIG.difficulty, /hard|expert/i);
    assert.ok(LEVEL_5_CONFIG.scrollSpeed > LEVEL_4_CONFIG.scrollSpeed);
    assert.ok(LEVEL_5_CONFIG.obstacleSpeedMultiplier > LEVEL_4_CONFIG.obstacleSpeedMultiplier);

    const usedTypes = new Set();
    let finalChallengeCount = 0;

    for (const wave of LEVEL_5_CONFIG.waves) {
      assert.equal(hasSafePath(wave.lanes), true);
      assert.ok(wave.warningDuration >= 0.9, "Reaction window must remain fair and achievable");
      usedTypes.add(wave.type);
      if (wave.isFinalChallenge) {
        finalChallengeCount += 1;
      }
      if (wave.followUp) {
        usedTypes.add(wave.followUp.type);
        assert.equal(hasSafePath([...wave.lanes, ...wave.followUp.lanes]), true);
      }
    }

    assert.equal(usedTypes.size, 5, "Level 5 must combine all 5 obstacle types");
    assert.ok(finalChallengeCount >= 2, "Level 5 should include a final challenge sequence");
    assert.ok(FINAL_CHALLENGE_BONUS > 0);
  });
});

describe("Phase 15 - Level 5 Unlocking Progression", () => {
  it("unlocks Level 5 only after completing Level 4 and does not create a Level 6", () => {
    const progression = createLevelProgression();

    assert.equal(isLevelUnlocked(progression, 5), false);
    assert.equal(canStartLevel(progression, 5), false);

    unlockNextLevel(progression, 1);
    unlockNextLevel(progression, 2);
    unlockNextLevel(progression, 3);
    assert.equal(isLevelUnlocked(progression, 4), true);
    assert.equal(isLevelUnlocked(progression, 5), false);

    unlockNextLevel(progression, 4);
    assert.equal(isLevelUnlocked(progression, 5), true);
    assert.equal(canStartLevel(progression, 5), true);

    unlockNextLevel(progression, 5);
    assert.equal(isLevelUnlocked(progression, 6), false);
  });
});

describe("Phase 15 - Level 5 Final Challenge Gameplay and Victory Summary", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("completes the final challenge fairly and produces accurate victory summary stats", () => {
    const state = {
      currentLevel: 5,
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

    const runner = createLevel5Runner({ trackConfig: track });
    let feedbackEffects = [];

    const dt = 0.05;
    for (let step = 0; step < 1400 && state.status === "playing"; step += 1) {
      state.time += dt;

      const threatened = new Set();
      for (const w of state.warningIndicators) {
        for (const lane of w.targetLanes ?? [w.targetLane]) {
          threatened.add(lane);
        }
      }
      for (const obs of state.obstacles) {
        if (obs.visible && obs.y <= state.player.y + state.player.height) {
          threatened.add(obs.lane);
        }
      }

      assert.ok(threatened.size < 3, "Level 5 must always keep at least one safe lane open");

      const safeLane = [0, 1, 2].find((lane) => !threatened.has(lane));
      if (safeLane !== undefined && state.player.currentLane !== safeLane) {
        movePlayerToLane(state.player, safeLane, track);
      } else if (state.warningIndicators.length > 0 && safeLane === undefined) {
        const fallbackSafe = getSafeLanesForWarning(state.warningIndicators[0])[0];
        movePlayerToLane(state.player, fallbackSafe, track);
      }

      updatePlayerMovement(state.player, dt, track);
      const stepResult = stepLevel5(runner, state, feedbackEffects, dt);
      feedbackEffects = stepResult.feedbackEffects;
    }

    assert.equal(state.status, "completed");
    assert.ok(state.successfulPredictions >= LEVEL_5_CONFIG.targetSuccessfulPredictions);
    assert.equal(getLevel5Progress(runner, state).percent, 100);

    const summary = getVictorySummary(state, state.time);
    assert.match(summary.message, /completed|victory/i);
    assert.equal(summary.finalScore, state.score);
    assert.equal(summary.successfulPredictions, state.successfulPredictions);
    assert.ok(summary.accuracy > 0 && summary.accuracy <= 100);
    assert.ok(summary.completionTimeSeconds > 0);
  });
});

describe("Phase 15 - Final-Stage Environment and Victory UI", () => {
  const track = createTrackConfig({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  it("renders the special final-stage visual theme onto the Canvas", () => {
    const fillsSeen = [];
    const ctx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      lineDashOffset: 0,
      save() {},
      restore() {},
      clearRect() {},
      fillRect() {
        fillsSeen.push(this.fillStyle);
      },
      beginPath() {},
      setLineDash() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
    };

    renderRacingEnvironment(ctx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scrollOffset: 20,
      environmentMode: "final",
    });

    assert.ok(FINAL_STAGE_THEME && FINAL_STAGE_THEME.vergeBg);
    assert.ok(fillsSeen.includes(FINAL_STAGE_THEME.vergeBg));
  });

  it("syncs Level 5 HUD and Victory screen elements and includes Victory screen in index.html", async () => {
    const runner = createLevel5Runner({ trackConfig: track });
    runner.wavesCompleted = 7;

    const state = {
      currentLevel: 5,
      status: "completed",
      score: 5400,
      lives: 2,
      time: 41.2,
      predictionCount: 14,
      successfulPredictions: 13,
    };

    const mockDoc = createMockDoc([
      "level-title",
      "tutorial-text",
      "level-progress-text",
      "level-progress-fill",
      "victory-message",
      "victory-score",
      "victory-predictions",
      "victory-accuracy",
      "victory-time",
    ]);

    syncLevel5Hud(runner, state, mockDoc);
    assert.match(
      mockDoc.getElementById("level-title").textContent,
      /Level 5:\s*Final Prediction Challenge/i
    );

    syncVictoryScreen(state, mockDoc, 41.2);
    assert.match(mockDoc.getElementById("victory-message").textContent, /complete/i);
    assert.equal(mockDoc.getElementById("victory-score").textContent, "5400");
    assert.equal(mockDoc.getElementById("victory-predictions").textContent, "13/14");
    assert.equal(mockDoc.getElementById("victory-accuracy").textContent, "92.9%");
    assert.equal(mockDoc.getElementById("victory-time").textContent, "41.2s");

    assert.equal(SCREENS.VICTORY, "victory");

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']screen-victory["']/i);
    assert.match(html, /id=["']btn-levels-play-5["']/i);
    assert.match(html, /id=["']btn-victory-restart["']/i);
    assert.match(html, /id=["']btn-victory-menu["']/i);
  });
});
