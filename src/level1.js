import { createTrackConfig } from "./lanes.js";
import { OBSTACLE_TYPES, createWarningAndObstacles } from "./obstacles.js";
import { stepPredictionMechanics } from "./prediction.js";
import { awardLevelCompletionBonus, createScoreTracker } from "./systems.js";

export const LEVEL_1_CONFIG = Object.freeze({
  levelNumber: 1,
  title: "Level 1: Prediction Training",
  difficulty: "easy",
  targetSuccessfulPredictions: 4,
  scoreConfig: Object.freeze({
    avoidancePoints: 100,
    streakBonus: 25,
    wrongLanePenalty: 20,
    collisionPenalty: 40,
    levelCompletionBonus: 500,
  }),
  waves: Object.freeze([
    {
      lanes: [1],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 2.4,
      delayBeforeNext: 0.7,
      instruction:
        "Center lane warning! Press Left/Right (or A/D) to move into a safe outer lane.",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 2.3,
      delayBeforeNext: 0.7,
      instruction:
        "Left lane hazard predicted! Keep clear of the highlighted warning zone.",
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 2.2,
      delayBeforeNext: 0.7,
      instruction:
        "Right lane warning active! Watch the countdown ring before the obstacle reveals.",
    },
    {
      lanes: [1],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 2.1,
      delayBeforeNext: 0.7,
      instruction:
        "Damaged road ahead in Center lane! Predict early and pick Left or Right.",
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 2.2,
      delayBeforeNext: 0.7,
      instruction:
        "Dual-lane warning! Left and Right are dangerous — steer into the safe Center lane.",
    },
    {
      lanes: [0, 1],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 2.1,
      delayBeforeNext: 0.5,
      instruction:
        "Final training test! Left and Center are blocked — move to the open Right lane!",
    },
  ]),
});

const INITIAL_INSTRUCTION =
  "Welcome to Prediction Training! Watch for a neon warning indicator and move to a safe lane.";

/**
 * Creates a mutable runtime state for Level 1 progression.
 * @param {object} [options] Runner options.
 * @returns {object} Level 1 runner.
 */
export function createLevel1Runner({
  trackConfig = createTrackConfig(),
  config = LEVEL_1_CONFIG,
} = {}) {
  return {
    config,
    trackConfig,
    waveIndex: 0,
    wavesCompleted: 0,
    totalWaves: config.waves.length,
    spawnCooldown: 0.6,
    currentInstruction: INITIAL_INSTRUCTION,
    scoreTracker: createScoreTracker(),
    completed: false,
    completionBonusAwarded: 0,
  };
}

/**
 * Resets a Level 1 runner back to wave 1 for level restart.
 * @param {object} runner Level 1 runner.
 * @returns {object}
 */
export function resetLevel1Runner(runner) {
  runner.waveIndex = 0;
  runner.wavesCompleted = 0;
  runner.spawnCooldown = 0.6;
  runner.currentInstruction = INITIAL_INSTRUCTION;
  runner.scoreTracker.streak = 0;
  runner.scoreTracker.bestStreak = 0;
  runner.completed = false;
  runner.completionBonusAwarded = 0;
  return runner;
}

/**
 * Computes Level 1 wave progress and target status.
 * @param {object} runner Level 1 runner.
 * @param {object} state Game state.
 * @returns {{ current: number, total: number, percent: number, successfulPredictions: number, targetPredictions: number }}
 */
export function getLevel1Progress(runner, state) {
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

/**
 * Advances Level 1 training waves, prediction evaluation, tutorial instructions, and completion.
 * @param {object} runner Level 1 runner.
 * @param {object} state Game state.
 * @param {object[]} [feedbackEffects=[]] Active feedback effects.
 * @param {number} deltaSeconds Elapsed frame time in seconds.
 * @param {{ spawnWaves?: boolean }} [options] Step options.
 * @returns {{ feedbackEffects: object[], completed: boolean }}
 */
export function stepLevel1(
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
  }

  if (state.status === "gameover") {
    runner.currentInstruction = "Game Over! Press RESTART to retry Level 1 Training.";
    return { feedbackEffects: nextFeedback, completed: false };
  }

  if (runner.completed || state.status === "completed") {
    return { feedbackEffects: nextFeedback, completed: true };
  }

  const trackClear =
    state.warningIndicators.length === 0 && state.obstacles.length === 0;

  if (spawnWaves && trackClear) {
    runner.spawnCooldown -= deltaSeconds;
    if (runner.spawnCooldown <= 0) {
      if (runner.waveIndex < runner.totalWaves) {
        const waveSpec = runner.config.waves[runner.waveIndex];
        const wave = createWarningAndObstacles({
          lanes: waveSpec.lanes,
          type: waveSpec.type,
          warningDuration: waveSpec.warningDuration,
          createdAt: state.time,
          trackConfig: runner.trackConfig,
        });
        if (wave.warning) {
          state.warningIndicators.push(wave.warning);
          state.obstacles.push(...wave.obstacles);
        }
        runner.currentInstruction = waveSpec.instruction;
        runner.waveIndex += 1;
        runner.spawnCooldown = waveSpec.delayBeforeNext;
      } else if (state.successfulPredictions < runner.config.targetSuccessfulPredictions) {
        const wave = createWarningAndObstacles({
          count: 1,
          type: OBSTACLE_TYPES.TRAFFIC_CONE,
          warningDuration: 2.2,
          createdAt: state.time,
          trackConfig: runner.trackConfig,
        });
        if (wave.warning) {
          state.warningIndicators.push(wave.warning);
          state.obstacles.push(...wave.obstacles);
        }
        runner.currentInstruction = `Reinforcement wave! Reach ${runner.config.targetSuccessfulPredictions} safe predictions to complete Level 1.`;
        runner.spawnCooldown = 0.8;
      } else {
        const bonus = awardLevelCompletionBonus(state, runner.config.scoreConfig);
        state.status = "completed";
        runner.completed = true;
        runner.completionBonusAwarded = bonus;
        runner.currentInstruction = `Level 1 Complete! Prediction Training mastered (+${bonus} bonus)!`;
        nextFeedback.push({
          id: `fx-level1-complete-${Date.now()}`,
          type: "success",
          message: `LEVEL 1 COMPLETE! +${bonus}`,
          lane: state.player ? state.player.currentLane : 1,
          duration: 2.4,
          elapsed: 0,
        });
      }
    }
  }

  return { feedbackEffects: nextFeedback, completed: runner.completed };
}

/**
 * Synchronizes Level 1 title, tutorial instruction banner, and progress bar in the DOM.
 * @param {object} runner Level 1 runner.
 * @param {object} state Game state.
 * @param {Document|object} doc DOM document.
 */
export function syncLevel1Hud(runner, state, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const progress = getLevel1Progress(runner, state);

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
    progressTextEl.textContent = `${progress.current} / ${progress.total} Waves • Target: ${progress.successfulPredictions}/${progress.targetPredictions} Safe`;
  }

  const progressFillEl = doc.getElementById("level-progress-fill");
  if (progressFillEl && progressFillEl.style) {
    progressFillEl.style.width = `${progress.percent}%`;
  }
}
