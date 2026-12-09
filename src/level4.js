import { createTrackConfig } from "./lanes.js";
import { OBSTACLE_TYPES, createWarningAndObstacles, hasSafePath } from "./obstacles.js";
import { stepPredictionMechanics } from "./prediction.js";
import { WARNING_TYPES, getWarningLanes } from "./warnings.js";
import { awardLevelCompletionBonus, createScoreTracker } from "./systems.js";

export const LEVEL_4_TWO_STAGE_BONUS = 150;

export const LEVEL_4_CONFIG = Object.freeze({
  levelNumber: 4,
  title: "Level 4: Advanced Prediction",
  difficulty: "hard",
  scrollSpeed: 355,
  obstacleSpeedMultiplier: 1.65,
  targetSuccessfulPredictions: 10,
  scoreConfig: Object.freeze({
    avoidancePoints: 200,
    streakBonus: 75,
    wrongLanePenalty: 50,
    collisionPenalty: 75,
    levelCompletionBonus: 1500,
  }),
  waves: Object.freeze([
    {
      lanes: [1, 2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.35,
      delayBeforeNext: 0.3,
      allowOverlap: false,
      specialWarning: false,
      instruction: "Level 4! High speed ahead — clear Center & Right into Left!",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.32,
      followUpDelay: 0.42,
      delayBeforeNext: 0.3,
      allowOverlap: false,
      specialWarning: true,
      instruction: "Special hazard on Left! Read the follow-up alert before committing!",
      followUp: {
        lanes: [2],
        type: OBSTACLE_TYPES.MOVING_OBSTACLE,
        warningDuration: 1.28,
        specialWarning: true,
        instruction: "Rapid flank on Right! Thread the narrow Center lane!",
      },
    },
    {
      lanes: [0, 1],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 1.28,
      delayBeforeNext: 0.25,
      allowOverlap: true,
      specialWarning: false,
      instruction: "Damaged asphalt across Left & Center — shift cleanly to Right!",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 1.22,
      delayBeforeNext: 0.28,
      allowOverlap: true,
      specialWarning: false,
      instruction: "Rapid cone sequence on Left — hold Right!",
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 1.22,
      followUpDelay: 0.4,
      delayBeforeNext: 0.3,
      allowOverlap: false,
      specialWarning: false,
      instruction: "Two-stage combo #2! Right warned — watch the next lane!",
      followUp: {
        lanes: [1],
        type: OBSTACLE_TYPES.ROADBLOCK,
        warningDuration: 1.18,
        specialWarning: true,
        instruction: "Special roadblock in Center! Escape to Left lane!",
      },
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.18,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: true,
      instruction: "Twin oncoming interceptors on outer lanes — hold Center!",
    },
    {
      lanes: [1],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.14,
      delayBeforeNext: 0.25,
      allowOverlap: true,
      specialWarning: false,
      instruction: "Barrier dropping in Center — pick an open outer lane fast!",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.12,
      followUpDelay: 0.38,
      delayBeforeNext: 0.28,
      allowOverlap: false,
      specialWarning: true,
      instruction: "Final two-stage test! Left interceptor incoming!",
      followUp: {
        lanes: [1],
        type: OBSTACLE_TYPES.TRAFFIC_CONE,
        warningDuration: 1.08,
        specialWarning: false,
        instruction: "Stage 2 cones in Center! Snap to the open Right lane!",
      },
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.05,
      delayBeforeNext: 0.3,
      allowOverlap: false,
      specialWarning: true,
      instruction: "Climax wave! Special outer roadblocks — hold Center to finish!",
    },
  ]),
});

const INITIAL_LEVEL_4_INSTRUCTION =
  "Level 4: Advanced Prediction — rapid reaction times and special hazard sequences!";

function countTotalChallenges(waves) {
  return waves.reduce((total, wave) => total + 1 + (wave.followUp ? 1 : 0), 0);
}

/**
 * Creates a mutable runtime runner for Level 4.
 * @param {object} [options] Runner options.
 * @returns {object}
 */
export function createLevel4Runner({
  trackConfig = createTrackConfig(),
  config = LEVEL_4_CONFIG,
} = {}) {
  return {
    config,
    trackConfig,
    waveIndex: 0,
    wavesCompleted: 0,
    totalWaves: countTotalChallenges(config.waves),
    spawnCooldown: 0.35,
    currentInstruction: INITIAL_LEVEL_4_INSTRUCTION,
    scoreTracker: createScoreTracker(),
    pendingFollowUp: null,
    activeTwoStage: null,
    twoStageBonusesAwarded: 0,
    completed: false,
    completionBonusAwarded: 0,
  };
}

/**
 * Resets a Level 4 runner back to its opening wave.
 * @param {object} runner Level 4 runner.
 * @returns {object}
 */
export function resetLevel4Runner(runner) {
  runner.waveIndex = 0;
  runner.wavesCompleted = 0;
  runner.spawnCooldown = 0.35;
  runner.currentInstruction = INITIAL_LEVEL_4_INSTRUCTION;
  runner.scoreTracker.streak = 0;
  runner.scoreTracker.bestStreak = 0;
  runner.pendingFollowUp = null;
  runner.activeTwoStage = null;
  runner.twoStageBonusesAwarded = 0;
  runner.completed = false;
  runner.completionBonusAwarded = 0;
  return runner;
}

/**
 * Computes Level 4 challenge progress and target completion status.
 * @param {object} runner Level 4 runner.
 * @param {object} state Game state.
 * @returns {{ current: number, total: number, percent: number, successfulPredictions: number, targetPredictions: number }}
 */
export function getLevel4Progress(runner, state) {
  const total = runner.totalWaves;
  const current = Math.min(total, runner.wavesCompleted);
  const percent =
    runner.completed || state?.status === "completed"
      ? 100
      : total > 0
        ? Math.min(100, Math.round((current / total) * 100))
        : 0;

  return {
    current,
    total,
    percent,
    successfulPredictions: state?.successfulPredictions ?? 0,
    targetPredictions: runner.config.targetSuccessfulPredictions,
  };
}

function collectActiveThreatenedLanes(state, runner) {
  const lanes = new Set();
  for (const warning of state.warningIndicators || []) {
    for (const lane of getWarningLanes(warning)) {
      lanes.add(lane);
    }
  }
  for (const obs of state.obstacles || []) {
    lanes.add(obs.lane);
  }
  if (runner.pendingFollowUp?.lanes) {
    for (const lane of runner.pendingFollowUp.lanes) {
      lanes.add(lane);
    }
  }
  return [...lanes];
}

function spawnAdvancedWave(runner, state, waveSpec) {
  const wave = createWarningAndObstacles({
    lanes: waveSpec.lanes,
    count: waveSpec.count,
    type: waveSpec.type,
    warningType: waveSpec.specialWarning ? WARNING_TYPES.SPECIAL_HAZARD : undefined,
    warningDuration: waveSpec.warningDuration,
    createdAt: state.time,
    trackConfig: runner.trackConfig,
    existingObstacles: state.obstacles,
    existingWarnings: state.warningIndicators,
  });

  if (wave.warning) {
    const multiplier = runner.config.obstacleSpeedMultiplier ?? 1;
    state.warningIndicators.push(wave.warning);
    state.obstacles.push(
      ...wave.obstacles.map((obs) => ({
        ...obs,
        speed: Math.round(obs.speed * multiplier),
      }))
    );
  }
  return wave.warning;
}

/**
 * Advances Level 4 rapid warning sequences, special hazards, and completion logic.
 * @param {object} runner Level 4 runner.
 * @param {object} state Game state.
 * @param {object[]} [feedbackEffects=[]] Active feedback effects.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {{ spawnWaves?: boolean }} [options] Step options.
 * @returns {{ feedbackEffects: object[], completed: boolean }}
 */
export function stepLevel4(
  runner,
  state,
  feedbackEffects = [],
  deltaSeconds,
  { spawnWaves = true } = {}
) {
  const predictionStep = stepPredictionMechanics(
    state,
    feedbackEffects,
    deltaSeconds,
    runner.trackConfig,
    {
      scoreTracker: runner.scoreTracker,
      scoreConfig: runner.config.scoreConfig,
    }
  );

  const nextFeedback = predictionStep.feedbackEffects;
  if (predictionStep.evaluations.length > 0) {
    runner.wavesCompleted += predictionStep.evaluations.length;

    if (runner.activeTwoStage) {
      for (const evaluation of predictionStep.evaluations) {
        if (runner.activeTwoStage.warningIds.has(evaluation.warningId)) {
          if (evaluation.success) {
            runner.activeTwoStage.succeeded += 1;
          } else {
            runner.activeTwoStage.failed += 1;
          }
        }
      }

      if (
        runner.activeTwoStage.succeeded === 2 &&
        runner.activeTwoStage.failed === 0
      ) {
        state.score = (state.score || 0) + LEVEL_4_TWO_STAGE_BONUS;
        runner.twoStageBonusesAwarded += 1;
        nextFeedback.push({
          id: `fx-l4-twostage-${Date.now()}`,
          type: "success",
          message: `ADVANCED CLEAR! +${LEVEL_4_TWO_STAGE_BONUS}`,
          lane: state.player ? state.player.currentLane : 1,
          duration: 1.4,
          elapsed: 0,
        });
        runner.activeTwoStage = null;
      } else if (
        runner.activeTwoStage.succeeded + runner.activeTwoStage.failed >= 2 ||
        runner.activeTwoStage.failed > 0
      ) {
        runner.activeTwoStage = null;
      }
    }
  }

  if (state.status === "gameover") {
    runner.currentInstruction = "Game Over! Press RESTART to retry Level 4.";
    return { feedbackEffects: nextFeedback, completed: false };
  }

  if (runner.completed || state.status === "completed") {
    return { feedbackEffects: nextFeedback, completed: true };
  }

  if (spawnWaves) {
    if (runner.pendingFollowUp) {
      runner.pendingFollowUp.delayRemaining -= deltaSeconds;
      if (runner.pendingFollowUp.delayRemaining <= 0) {
        const stage2Warning = spawnAdvancedWave(runner, state, runner.pendingFollowUp);
        if (stage2Warning && runner.activeTwoStage) {
          runner.activeTwoStage.warningIds.add(stage2Warning.id);
        }
        runner.currentInstruction = runner.pendingFollowUp.instruction;
        runner.pendingFollowUp = null;
      }
      return { feedbackEffects: nextFeedback, completed: false };
    }

    const trackClear =
      state.warningIndicators.length === 0 && state.obstacles.length === 0;

    if (runner.waveIndex < runner.config.waves.length) {
      const nextWave = runner.config.waves[runner.waveIndex];
      const occupiedLanes = collectActiveThreatenedLanes(state, runner);
      const canOverlapSafely =
        nextWave.allowOverlap &&
        state.warningIndicators.length < 2 &&
        hasSafePath(nextWave.lanes, occupiedLanes);

      if (trackClear || canOverlapSafely) {
        runner.spawnCooldown -= deltaSeconds;
        if (runner.spawnCooldown <= 0) {
          const stage1Warning = spawnAdvancedWave(runner, state, nextWave);
          runner.currentInstruction = nextWave.instruction;
          runner.waveIndex += 1;
          runner.spawnCooldown = nextWave.delayBeforeNext;

          if (nextWave.followUp && stage1Warning) {
            runner.activeTwoStage = {
              warningIds: new Set([stage1Warning.id]),
              succeeded: 0,
              failed: 0,
            };
            runner.pendingFollowUp = {
              ...nextWave.followUp,
              delayRemaining: nextWave.followUpDelay ?? 0.4,
            };
          }
        }
      }
    } else if (trackClear) {
      runner.spawnCooldown -= deltaSeconds;
      if (runner.spawnCooldown <= 0) {
        if (state.successfulPredictions < runner.config.targetSuccessfulPredictions) {
          const spawned = spawnAdvancedWave(runner, state, {
            count: 2,
            type: OBSTACLE_TYPES.MOVING_OBSTACLE,
            warningDuration: 1.1,
            specialWarning: true,
          });
          if (spawned) {
            runner.currentInstruction = `Final push! Reach ${runner.config.targetSuccessfulPredictions} safe predictions to clear Level 4.`;
          }
          runner.spawnCooldown = 0.35;
        } else {
          const bonus = awardLevelCompletionBonus(state, runner.config.scoreConfig);
          state.status = "completed";
          runner.completed = true;
          runner.completionBonusAwarded = bonus;
          runner.currentInstruction = `Level 4 Complete! Advanced Prediction mastered (+${bonus} bonus)!`;
          nextFeedback.push({
            id: `fx-level4-complete-${Date.now()}`,
            type: "success",
            message: `LEVEL 4 COMPLETE! +${bonus}`,
            lane: state.player ? state.player.currentLane : 1,
            duration: 2.4,
            elapsed: 0,
          });
        }
      }
    }
  }

  return { feedbackEffects: nextFeedback, completed: runner.completed };
}

/**
 * Synchronizes Level 4 title, instruction banner, and progress bar in the DOM.
 * @param {object} runner Level 4 runner.
 * @param {object} state Game state.
 * @param {Document|object} doc DOM document.
 */
export function syncLevel4Hud(runner, state, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const progress = getLevel4Progress(runner, state);

  const titleEl = doc.getElementById("level-title");
  if (titleEl) {
    titleEl.textContent = runner.config.title;
  }

  const tutorialEl = doc.getElementById("tutorial-text");
  if (tutorialEl) {
    tutorialEl.textContent = runner.currentInstruction;
  }

  const progressTextEl = doc.getElementById("level-progress-text");
  if (progressTextEl) {
    progressTextEl.textContent = `${progress.current} / ${progress.total} Hazards • Target: ${progress.successfulPredictions}/${progress.targetPredictions} Safe`;
  }

  const progressFillEl = doc.getElementById("level-progress-fill");
  if (progressFillEl && progressFillEl.style) {
    progressFillEl.style.width = `${progress.percent}%`;
  }
}
