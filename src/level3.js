import { createTrackConfig } from "./lanes.js";
import { OBSTACLE_TYPES, createWarningAndObstacles, hasSafePath } from "./obstacles.js";
import { stepPredictionMechanics } from "./prediction.js";
import { getWarningLanes } from "./warnings.js";
import { awardLevelCompletionBonus, createScoreTracker } from "./systems.js";

export const TWO_STAGE_BONUS_POINTS = 100;

export const LEVEL_3_CONFIG = Object.freeze({
  levelNumber: 3,
  title: "Level 3: Multiple Hazard Challenge",
  difficulty: "medium",
  scrollSpeed: 310,
  obstacleSpeedMultiplier: 1.4,
  targetSuccessfulPredictions: 8,
  scoreConfig: Object.freeze({
    avoidancePoints: 150,
    streakBonus: 50,
    wrongLanePenalty: 40,
    collisionPenalty: 60,
    levelCompletionBonus: 1000,
  }),
  waves: Object.freeze([
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.55,
      delayBeforeNext: 0.35,
      allowOverlap: false,
      instruction: "Level 3! Analyze multi-lane barriers quickly — hold Center!",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.55,
      followUpDelay: 0.55,
      delayBeforeNext: 0.4,
      allowOverlap: false,
      instruction: "Two-stage alert! Left flagged — watch closely for Stage 2!",
      followUp: {
        lanes: [1],
        type: OBSTACLE_TYPES.MOVING_OBSTACLE,
        warningDuration: 1.5,
        instruction: "Stage 2 warning in Center! Left & Center blocked — take Right!",
      },
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.45,
      delayBeforeNext: 0.3,
      allowOverlap: true,
      instruction: "Fast oncoming hazard in Right lane! Stay alert for follow-ups.",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 1.45,
      delayBeforeNext: 0.35,
      allowOverlap: true,
      instruction: "Consecutive hazard on Left! Hold the safe Center lane.",
    },
    {
      lanes: [1, 2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.4,
      delayBeforeNext: 0.35,
      allowOverlap: false,
      instruction: "Center & Right locked down — shift cleanly to Left!",
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 1.45,
      followUpDelay: 0.5,
      delayBeforeNext: 0.4,
      allowOverlap: false,
      instruction: "Two-stage pattern #2! Right warned — anticipate Stage 2!",
      followUp: {
        lanes: [0],
        type: OBSTACLE_TYPES.ROADBLOCK,
        warningDuration: 1.45,
        instruction: "Stage 2 escalation on Left! Thread the open Center lane!",
      },
    },
    {
      lanes: [0, 1],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.4,
      delayBeforeNext: 0.35,
      allowOverlap: true,
      instruction: "Dual moving hazards Left & Center — hold Right!",
    },
    {
      lanes: [1, 2],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.35,
      delayBeforeNext: 0.4,
      allowOverlap: false,
      instruction: "Final sprint! Center & Right blocked — finish in Left lane!",
    },
  ]),
});

const INITIAL_LEVEL_3_INSTRUCTION =
  "Level 3: Multiple Hazard Challenge — read combined warnings and chain predictions!";

function countTotalChallenges(waves) {
  return waves.reduce((total, wave) => total + 1 + (wave.followUp ? 1 : 0), 0);
}

/**
 * Creates a mutable runtime runner for Level 3.
 * @param {object} [options] Runner options.
 * @returns {object}
 */
export function createLevel3Runner({
  trackConfig = createTrackConfig(),
  config = LEVEL_3_CONFIG,
} = {}) {
  return {
    config,
    trackConfig,
    waveIndex: 0,
    wavesCompleted: 0,
    totalWaves: countTotalChallenges(config.waves),
    spawnCooldown: 0.4,
    currentInstruction: INITIAL_LEVEL_3_INSTRUCTION,
    scoreTracker: createScoreTracker(),
    pendingFollowUp: null,
    activeTwoStage: null,
    twoStageBonusesAwarded: 0,
    completed: false,
    completionBonusAwarded: 0,
  };
}

/**
 * Resets a Level 3 runner back to its initial wave.
 * @param {object} runner Level 3 runner.
 * @returns {object}
 */
export function resetLevel3Runner(runner) {
  runner.waveIndex = 0;
  runner.wavesCompleted = 0;
  runner.spawnCooldown = 0.4;
  runner.currentInstruction = INITIAL_LEVEL_3_INSTRUCTION;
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
 * Computes Level 3 challenge progress and target status.
 * @param {object} runner Level 3 runner.
 * @param {object} state Game state.
 * @returns {{ current: number, total: number, percent: number, successfulPredictions: number, targetPredictions: number }}
 */
export function getLevel3Progress(runner, state) {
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

function spawnSpeedScaledWave(runner, state, waveSpec) {
  const wave = createWarningAndObstacles({
    lanes: waveSpec.lanes,
    count: waveSpec.count,
    type: waveSpec.type,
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
 * Advances Level 3 multiple-hazard and two-stage warning sequences, bonus scoring, and completion.
 * @param {object} runner Level 3 runner.
 * @param {object} state Game state.
 * @param {object[]} [feedbackEffects=[]] Active feedback effects.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {{ spawnWaves?: boolean }} [options] Step options.
 * @returns {{ feedbackEffects: object[], completed: boolean }}
 */
export function stepLevel3(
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
        state.score = (state.score || 0) + TWO_STAGE_BONUS_POINTS;
        runner.twoStageBonusesAwarded += 1;
        nextFeedback.push({
          id: `fx-twostage-${Date.now()}`,
          type: "success",
          message: `TWO-STAGE BONUS! +${TWO_STAGE_BONUS_POINTS}`,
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
    runner.currentInstruction = "Game Over! Press RESTART to retry Level 3 Challenge.";
    return { feedbackEffects: nextFeedback, completed: false };
  }

  if (runner.completed || state.status === "completed") {
    return { feedbackEffects: nextFeedback, completed: true };
  }

  if (spawnWaves) {
    // Handle queued Stage 2 of an active two-stage warning pattern
    if (runner.pendingFollowUp) {
      runner.pendingFollowUp.delayRemaining -= deltaSeconds;
      if (runner.pendingFollowUp.delayRemaining <= 0) {
        const stage2Warning = spawnSpeedScaledWave(runner, state, runner.pendingFollowUp);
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
          const stage1Warning = spawnSpeedScaledWave(runner, state, nextWave);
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
              delayRemaining: nextWave.followUpDelay ?? 0.5,
            };
          }
        }
      }
    } else if (trackClear) {
      runner.spawnCooldown -= deltaSeconds;
      if (runner.spawnCooldown <= 0) {
        if (state.successfulPredictions < runner.config.targetSuccessfulPredictions) {
          const spawned = spawnSpeedScaledWave(runner, state, {
            count: 2,
            type: OBSTACLE_TYPES.MOVING_OBSTACLE,
            warningDuration: 1.45,
          });
          if (spawned) {
            runner.currentInstruction = `Challenge wave! Reach ${runner.config.targetSuccessfulPredictions} safe predictions to clear Level 3.`;
          }
          runner.spawnCooldown = 0.45;
        } else {
          const bonus = awardLevelCompletionBonus(state, runner.config.scoreConfig);
          state.status = "completed";
          runner.completed = true;
          runner.completionBonusAwarded = bonus;
          runner.currentInstruction = `Level 3 Complete! Multiple Hazard Challenge mastered (+${bonus} bonus)!`;
          nextFeedback.push({
            id: `fx-level3-complete-${Date.now()}`,
            type: "success",
            message: `LEVEL 3 COMPLETE! +${bonus}`,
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
 * Synchronizes Level 3 title, instruction banner, and progress bar in the DOM.
 * @param {object} runner Level 3 runner.
 * @param {object} state Game state.
 * @param {Document|object} doc DOM document.
 */
export function syncLevel3Hud(runner, state, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const progress = getLevel3Progress(runner, state);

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
