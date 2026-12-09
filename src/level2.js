import { createTrackConfig } from "./lanes.js";
import { OBSTACLE_TYPES, createWarningAndObstacles, hasSafePath } from "./obstacles.js";
import { stepPredictionMechanics } from "./prediction.js";
import { getWarningLanes } from "./warnings.js";
import { awardLevelCompletionBonus, createScoreTracker } from "./systems.js";
import {
  createLevelProgression,
  isLevelUnlocked,
  canStartLevel,
  unlockNextLevel,
} from "./progression.js";

export { createLevelProgression, isLevelUnlocked, canStartLevel, unlockNextLevel };

export const LEVEL_2_CONFIG = Object.freeze({
  levelNumber: 2,
  title: "Level 2: Basic Prediction Challenge",
  difficulty: "easy-medium",
  scrollSpeed: 265,
  obstacleSpeedMultiplier: 1.2,
  targetSuccessfulPredictions: 6,
  scoreConfig: Object.freeze({
    avoidancePoints: 120,
    streakBonus: 30,
    wrongLanePenalty: 30,
    collisionPenalty: 50,
    levelCompletionBonus: 750,
  }),
  waves: Object.freeze([
    {
      lanes: [0],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 1.85,
      delayBeforeNext: 0.45,
      allowOverlap: false,
      instruction: "Level 2! Faster pace — react quickly to Left lane cones.",
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.8,
      delayBeforeNext: 0.35,
      allowOverlap: true,
      instruction: "Right lane barrier incoming! Watch for back-to-back warnings.",
    },
    {
      lanes: [1],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 1.75,
      delayBeforeNext: 0.4,
      allowOverlap: true,
      instruction: "Sequential hazard in Center! Stay in the open Left lane.",
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.7,
      delayBeforeNext: 0.4,
      allowOverlap: false,
      instruction: "Outer lanes blocked! Thread through the safe Center lane.",
    },
    {
      lanes: [1],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.65,
      delayBeforeNext: 0.35,
      allowOverlap: true,
      instruction: "Fast moving hazard in Center! Steer clear early.",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.6,
      delayBeforeNext: 0.35,
      allowOverlap: true,
      instruction: "Sequential roadblock on Left — hold the open Right lane!",
    },
    {
      lanes: [1, 2],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 1.6,
      delayBeforeNext: 0.4,
      allowOverlap: false,
      instruction: "Center and Right damaged! Shift cleanly to the Left lane.",
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.55,
      delayBeforeNext: 0.4,
      allowOverlap: false,
      instruction: "Final wave! Dual moving hazards on outer lanes — hold Center!",
    },
  ]),
});

const INITIAL_LEVEL_2_INSTRUCTION =
  "Level 2: Basic Prediction Challenge — expect faster speeds and sequential hazards!";

/**
 * Creates a mutable runtime runner for Level 2.
 * @param {object} [options] Runner options.
 * @returns {object}
 */
export function createLevel2Runner({
  trackConfig = createTrackConfig(),
  config = LEVEL_2_CONFIG,
} = {}) {
  return {
    config,
    trackConfig,
    waveIndex: 0,
    wavesCompleted: 0,
    totalWaves: config.waves.length,
    spawnCooldown: 0.45,
    currentInstruction: INITIAL_LEVEL_2_INSTRUCTION,
    scoreTracker: createScoreTracker(),
    completed: false,
    completionBonusAwarded: 0,
  };
}

/**
 * Resets a Level 2 runner back to its starting wave.
 * @param {object} runner Level 2 runner.
 * @returns {object}
 */
export function resetLevel2Runner(runner) {
  runner.waveIndex = 0;
  runner.wavesCompleted = 0;
  runner.spawnCooldown = 0.45;
  runner.currentInstruction = INITIAL_LEVEL_2_INSTRUCTION;
  runner.scoreTracker.streak = 0;
  runner.scoreTracker.bestStreak = 0;
  runner.completed = false;
  runner.completionBonusAwarded = 0;
  return runner;
}

/**
 * Computes Level 2 progress and target completion status.
 * @param {object} runner Level 2 runner.
 * @param {object} state Game state.
 * @returns {{ current: number, total: number, percent: number, successfulPredictions: number, targetPredictions: number }}
 */
export function getLevel2Progress(runner, state) {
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

function collectActiveThreatenedLanes(state) {
  const lanes = new Set();
  for (const warning of state.warningIndicators || []) {
    for (const lane of getWarningLanes(warning)) {
      lanes.add(lane);
    }
  }
  for (const obs of state.obstacles || []) {
    lanes.add(obs.lane);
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
  return Boolean(wave.warning);
}

/**
 * Advances Level 2 sequential hazards, prediction evaluation, and completion logic.
 * @param {object} runner Level 2 runner.
 * @param {object} state Game state.
 * @param {object[]} [feedbackEffects=[]] Active visual feedback effects.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {{ spawnWaves?: boolean }} [options] Step options.
 * @returns {{ feedbackEffects: object[], completed: boolean }}
 */
export function stepLevel2(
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
    runner.currentInstruction = "Game Over! Press RESTART to retry Level 2 Challenge.";
    return { feedbackEffects: nextFeedback, completed: false };
  }

  if (runner.completed || state.status === "completed") {
    return { feedbackEffects: nextFeedback, completed: true };
  }

  if (spawnWaves) {
    const trackClear =
      state.warningIndicators.length === 0 && state.obstacles.length === 0;

    if (runner.waveIndex < runner.totalWaves) {
      const nextWave = runner.config.waves[runner.waveIndex];
      const occupiedLanes = collectActiveThreatenedLanes(state);
      const canOverlapSafely =
        nextWave.allowOverlap &&
        state.warningIndicators.length < 2 &&
        hasSafePath(nextWave.lanes, occupiedLanes);

      if (trackClear || canOverlapSafely) {
        runner.spawnCooldown -= deltaSeconds;
        if (runner.spawnCooldown <= 0) {
          spawnSpeedScaledWave(runner, state, nextWave);
          runner.currentInstruction = nextWave.instruction;
          runner.waveIndex += 1;
          runner.spawnCooldown = nextWave.delayBeforeNext;
        }
      }
    } else if (trackClear) {
      runner.spawnCooldown -= deltaSeconds;
      if (runner.spawnCooldown <= 0) {
        if (state.successfulPredictions < runner.config.targetSuccessfulPredictions) {
          const spawned = spawnSpeedScaledWave(runner, state, {
            count: 1,
            type: OBSTACLE_TYPES.ROAD_BARRIER,
            warningDuration: 1.7,
          });
          if (spawned) {
            runner.currentInstruction = `Challenge wave! Reach ${runner.config.targetSuccessfulPredictions} safe predictions to finish Level 2.`;
          }
          runner.spawnCooldown = 0.5;
        } else {
          const bonus = awardLevelCompletionBonus(state, runner.config.scoreConfig);
          state.status = "completed";
          runner.completed = true;
          runner.completionBonusAwarded = bonus;
          runner.currentInstruction = `Level 2 Complete! Basic Prediction Challenge cleared (+${bonus} bonus)!`;
          nextFeedback.push({
            id: `fx-level2-complete-${Date.now()}`,
            type: "success",
            message: `LEVEL 2 COMPLETE! +${bonus}`,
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
 * Synchronizes Level 2 title, instruction banner, and progress bar in the DOM.
 * @param {object} runner Level 2 runner.
 * @param {object} state Game state.
 * @param {Document|object} doc DOM document.
 */
export function syncLevel2Hud(runner, state, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const progress = getLevel2Progress(runner, state);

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
