import { createTrackConfig } from "./lanes.js";
import { OBSTACLE_TYPES, createWarningAndObstacles, hasSafePath } from "./obstacles.js";
import { stepPredictionMechanics } from "./prediction.js";
import { WARNING_TYPES, getWarningLanes } from "./warnings.js";
import {
  awardLevelCompletionBonus,
  createScoreTracker,
  formatElapsedTime,
  getPredictionAccuracy,
} from "./systems.js";

export const FINAL_CHALLENGE_BONUS = 300;

export const LEVEL_5_CONFIG = Object.freeze({
  levelNumber: 5,
  title: "Level 5: Final Prediction Challenge",
  difficulty: "expert",
  scrollSpeed: 400,
  obstacleSpeedMultiplier: 1.85,
  targetSuccessfulPredictions: 12,
  environmentMode: "final",
  scoreConfig: Object.freeze({
    avoidancePoints: 250,
    streakBonus: 100,
    wrongLanePenalty: 60,
    collisionPenalty: 90,
    levelCompletionBonus: 2500,
  }),
  waves: Object.freeze([
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.15,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: true,
      isFinalChallenge: false,
      instruction: "Level 5 Championship! Outer interceptors — hold Center!",
    },
    {
      lanes: [1],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.12,
      followUpDelay: 0.36,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: true,
      isFinalChallenge: false,
      instruction: "Center roadblock alert! Read Stage 2 before committing!",
      followUp: {
        lanes: [0],
        type: OBSTACLE_TYPES.DAMAGED_ROAD,
        warningDuration: 1.08,
        specialWarning: false,
        instruction: "Stage 2 trench on Left! Cut hard to the Right lane!",
      },
    },
    {
      lanes: [1, 2],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 1.08,
      delayBeforeNext: 0.24,
      allowOverlap: true,
      specialWarning: false,
      isFinalChallenge: false,
      instruction: "Barriers closing Center & Right — snap to Left!",
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 1.05,
      delayBeforeNext: 0.24,
      allowOverlap: true,
      specialWarning: false,
      isFinalChallenge: false,
      instruction: "Rapid cone sweep on Right — hold Left!",
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.DAMAGED_ROAD,
      warningDuration: 1.05,
      followUpDelay: 0.34,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: false,
      isFinalChallenge: false,
      instruction: "Left damaged road warned — prepare for Stage 2!",
      followUp: {
        lanes: [2],
        type: OBSTACLE_TYPES.MOVING_OBSTACLE,
        warningDuration: 1.02,
        specialWarning: true,
        instruction: "Interceptor flanking Right! Thread the Center lane!",
      },
    },
    {
      lanes: [0, 1],
      type: OBSTACLE_TYPES.ROADBLOCK,
      warningDuration: 1.02,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: true,
      isFinalChallenge: false,
      instruction: "Heavy roadblocks Left & Center — hold Right!",
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.TRAFFIC_CONE,
      warningDuration: 1.0,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: false,
      isFinalChallenge: false,
      instruction: "Tight outer cone squeeze — center up before the Final Gauntlet!",
    },
    {
      lanes: [2],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 1.0,
      followUpDelay: 0.32,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: true,
      isFinalChallenge: true,
      instruction: "FINAL CHALLENGE 1/3: Right interceptor! Track Stage 2!",
      followUp: {
        lanes: [1],
        type: OBSTACLE_TYPES.ROADBLOCK,
        warningDuration: 0.98,
        specialWarning: true,
        instruction: "FINAL CHALLENGE 1/3: Center blocked! Escape to Left!",
      },
    },
    {
      lanes: [0],
      type: OBSTACLE_TYPES.ROAD_BARRIER,
      warningDuration: 0.98,
      followUpDelay: 0.32,
      delayBeforeNext: 0.25,
      allowOverlap: false,
      specialWarning: true,
      isFinalChallenge: true,
      instruction: "FINAL CHALLENGE 2/3: Left barrier! Watch the Center follow-up!",
      followUp: {
        lanes: [1],
        type: OBSTACLE_TYPES.DAMAGED_ROAD,
        warningDuration: 0.96,
        specialWarning: true,
        instruction: "FINAL CHALLENGE 2/3: Center collapsing! Dive to Right!",
      },
    },
    {
      lanes: [0, 2],
      type: OBSTACLE_TYPES.MOVING_OBSTACLE,
      warningDuration: 0.95,
      delayBeforeNext: 0.3,
      allowOverlap: false,
      specialWarning: true,
      isFinalChallenge: true,
      instruction: "FINAL CHALLENGE 3/3: Championship sprint — hold Center to win!",
    },
  ]),
});

const INITIAL_LEVEL_5_INSTRUCTION =
  "Level 5: Final Prediction Challenge — Championship Circuit! Read every warning!";

function countTotalChallenges(waves) {
  return waves.reduce((total, wave) => total + 1 + (wave.followUp ? 1 : 0), 0);
}

/**
 * Creates a mutable runtime runner for Level 5.
 * @param {object} [options] Runner options.
 * @returns {object}
 */
export function createLevel5Runner({
  trackConfig = createTrackConfig(),
  config = LEVEL_5_CONFIG,
} = {}) {
  return {
    config,
    trackConfig,
    waveIndex: 0,
    wavesCompleted: 0,
    totalWaves: countTotalChallenges(config.waves),
    spawnCooldown: 0.35,
    currentInstruction: INITIAL_LEVEL_5_INSTRUCTION,
    scoreTracker: createScoreTracker(),
    pendingFollowUp: null,
    activeTwoStage: null,
    finalBonusAwarded: 0,
    completed: false,
    completionBonusAwarded: 0,
  };
}

/**
 * Resets a Level 5 runner back to wave 1.
 * @param {object} runner Level 5 runner.
 * @returns {object}
 */
export function resetLevel5Runner(runner) {
  runner.waveIndex = 0;
  runner.wavesCompleted = 0;
  runner.spawnCooldown = 0.35;
  runner.currentInstruction = INITIAL_LEVEL_5_INSTRUCTION;
  runner.scoreTracker.streak = 0;
  runner.scoreTracker.bestStreak = 0;
  runner.pendingFollowUp = null;
  runner.activeTwoStage = null;
  runner.finalBonusAwarded = 0;
  runner.completed = false;
  runner.completionBonusAwarded = 0;
  return runner;
}

/**
 * Computes Level 5 challenge progress and target status.
 * @param {object} runner Level 5 runner.
 * @param {object} state Game state.
 * @returns {{ current: number, total: number, percent: number, successfulPredictions: number, targetPredictions: number }}
 */
export function getLevel5Progress(runner, state) {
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

function spawnExpertWave(runner, state, waveSpec) {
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
 * Advances Level 5 expert hazard sequences, final gauntlet bonuses, and game victory.
 * @param {object} runner Level 5 runner.
 * @param {object} state Game state.
 * @param {object[]} [feedbackEffects=[]] Active feedback effects.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @param {{ spawnWaves?: boolean }} [options] Step options.
 * @returns {{ feedbackEffects: object[], completed: boolean }}
 */
export function stepLevel5(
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
        const bonus = runner.activeTwoStage.isFinalChallenge
          ? FINAL_CHALLENGE_BONUS
          : 200;
        state.score = (state.score || 0) + bonus;
        runner.finalBonusAwarded += bonus;
        nextFeedback.push({
          id: `fx-l5-chain-${Date.now()}`,
          type: "success",
          message: `EXPERT PREDICTION! +${bonus}`,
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
    runner.currentInstruction = "Game Over! Press RESTART to retry the Final Challenge.";
    return { feedbackEffects: nextFeedback, completed: false };
  }

  if (runner.completed || state.status === "completed") {
    return { feedbackEffects: nextFeedback, completed: true };
  }

  if (spawnWaves) {
    if (runner.pendingFollowUp) {
      runner.pendingFollowUp.delayRemaining -= deltaSeconds;
      if (runner.pendingFollowUp.delayRemaining <= 0) {
        const stage2Warning = spawnExpertWave(runner, state, runner.pendingFollowUp);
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
          const stage1Warning = spawnExpertWave(runner, state, nextWave);
          runner.currentInstruction = nextWave.instruction;
          runner.waveIndex += 1;
          runner.spawnCooldown = nextWave.delayBeforeNext;

          if (nextWave.followUp && stage1Warning) {
            runner.activeTwoStage = {
              warningIds: new Set([stage1Warning.id]),
              succeeded: 0,
              failed: 0,
              isFinalChallenge: Boolean(nextWave.isFinalChallenge),
            };
            runner.pendingFollowUp = {
              ...nextWave.followUp,
              delayRemaining: nextWave.followUpDelay ?? 0.34,
            };
          }
        }
      }
    } else if (trackClear) {
      runner.spawnCooldown -= deltaSeconds;
      if (runner.spawnCooldown <= 0) {
        if (state.successfulPredictions < runner.config.targetSuccessfulPredictions) {
          const spawned = spawnExpertWave(runner, state, {
            count: 2,
            type: OBSTACLE_TYPES.MOVING_OBSTACLE,
            warningDuration: 1.0,
            specialWarning: true,
          });
          if (spawned) {
            runner.currentInstruction = `Championship tie-breaker! Reach ${runner.config.targetSuccessfulPredictions} safe predictions to win!`;
          }
          runner.spawnCooldown = 0.3;
        } else {
          const bonus = awardLevelCompletionBonus(state, runner.config.scoreConfig);
          state.status = "completed";
          runner.completed = true;
          runner.completionBonusAwarded = bonus;
          runner.currentInstruction = `VICTORY! Obstacle Prediction mastered (+${bonus} bonus)!`;
          nextFeedback.push({
            id: `fx-level5-victory-${Date.now()}`,
            type: "success",
            message: `VICTORY! +${bonus}`,
            lane: state.player ? state.player.currentLane : 1,
            duration: 2.6,
            elapsed: 0,
          });
        }
      }
    }
  }

  return { feedbackEffects: nextFeedback, completed: runner.completed };
}

/**
 * Synchronizes Level 5 title, instruction banner, and progress bar in the DOM.
 * @param {object} runner Level 5 runner.
 * @param {object} state Game state.
 * @param {Document|object} doc DOM document.
 */
export function syncLevel5Hud(runner, state, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const progress = getLevel5Progress(runner, state);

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

/**
 * Builds final victory summary metrics upon completing Level 5.
 * @param {object} state Final game state.
 * @param {number} [totalTimeSeconds] Total completion time in seconds.
 * @returns {object} Victory summary data.
 */
export function getVictorySummary(state, totalTimeSeconds = state?.time ?? 0) {
  const accuracy = getPredictionAccuracy(state);
  const completionTimeSeconds = Number.isFinite(totalTimeSeconds) ? totalTimeSeconds : 0;
  return {
    message: "GAME COMPLETED! CHAMPIONSHIP CLEARED!",
    finalScore: state?.score ?? 0,
    successfulPredictions: state?.successfulPredictions ?? 0,
    predictionCount: state?.predictionCount ?? 0,
    accuracy,
    completionTimeSeconds,
    formattedTime: formatElapsedTime(completionTimeSeconds),
  };
}

/**
 * Populates the Victory screen DOM elements with final score, predictions, accuracy, and time.
 * @param {object} state Final game state.
 * @param {Document|object} doc DOM document.
 * @param {number} [totalTimeSeconds] Total completion time in seconds.
 * @returns {object} Victory summary data.
 */
export function syncVictoryScreen(state, doc, totalTimeSeconds = state?.time ?? 0) {
  const summary = getVictorySummary(state, totalTimeSeconds);
  if (!doc || typeof doc.getElementById !== "function") {
    return summary;
  }

  const bindings = {
    "victory-message": summary.message,
    "victory-score": String(summary.finalScore),
    "victory-predictions": `${summary.successfulPredictions}/${summary.predictionCount}`,
    "victory-accuracy": `${summary.accuracy}%`,
    "victory-time": summary.formattedTime,
  };

  for (const [id, value] of Object.entries(bindings)) {
    const el = doc.getElementById(id);
    if (el) {
      el.textContent = value;
    }
  }

  return summary;
}
