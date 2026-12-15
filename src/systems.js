import { createTrackConfig } from "./lanes.js";
import { createPlayer } from "./player.js";

// Players start every run with 3 lives (displayed as heart icons in the HUD)
export const STARTING_LIVES = 3;

export const DEFAULT_SCORE_CONFIG = Object.freeze({
  avoidancePoints: 100,
  streakBonus: 25,
  wrongLanePenalty: 25,
  collisionPenalty: 50,
  levelCompletionBonus: 500,
});

function resolveScoreConfig(overrides) {
  if (!overrides || typeof overrides !== "object") {
    return DEFAULT_SCORE_CONFIG;
  }
  return {
    ...DEFAULT_SCORE_CONFIG,
    ...overrides,
  };
}

/**
 * Creates a mutable consecutive-prediction streak tracker.
 * @returns {{ streak: number, bestStreak: number }}
 */
export function createScoreTracker() {
  return {
    streak: 0,
    bestStreak: 0,
  };
}

/**
 * Awards base avoidance points plus consecutive prediction streak bonus.
 * @param {object} state Game state.
 * @param {object} [tracker] Streak tracker from createScoreTracker.
 * @param {object} [scoreConfig] Optional scoring configuration overrides.
 * @returns {{ pointsAwarded: number, basePoints: number, bonusPoints: number, streak: number }}
 */
export function awardSuccessfulPrediction(
  state,
  tracker = createScoreTracker(),
  scoreConfig = DEFAULT_SCORE_CONFIG
) {
  const cfg = resolveScoreConfig(scoreConfig);
  tracker.streak = (tracker.streak || 0) + 1;
  tracker.bestStreak = Math.max(tracker.bestStreak || 0, tracker.streak);

  const basePoints = cfg.avoidancePoints;
  const bonusPoints = tracker.streak > 1 ? (tracker.streak - 1) * cfg.streakBonus : 0;
  const pointsAwarded = basePoints + bonusPoints;

  state.score = (state.score || 0) + pointsAwarded;

  return {
    pointsAwarded,
    basePoints,
    bonusPoints,
    streak: tracker.streak,
  };
}

/**
 * Resets prediction streak and applies a configurable wrong-lane penalty.
 * @param {object} state Game state.
 * @param {object} [tracker] Streak tracker.
 * @param {object} [scoreConfig] Optional scoring configuration overrides.
 * @returns {{ penalty: number, streak: number }}
 */
export function applyWrongPredictionPenalty(
  state,
  tracker = createScoreTracker(),
  scoreConfig = DEFAULT_SCORE_CONFIG
) {
  const cfg = resolveScoreConfig(scoreConfig);
  tracker.streak = 0;
  state.score = Math.max(0, (state.score || 0) - cfg.wrongLanePenalty);
  return {
    penalty: cfg.wrongLanePenalty,
    streak: 0,
  };
}

/**
 * Resets prediction streak and applies a configurable collision score penalty.
 * @param {object} state Game state.
 * @param {object} [tracker] Streak tracker.
 * @param {object} [scoreConfig] Optional scoring configuration overrides.
 * @param {number} [hitCount=1] Number of colliding obstacles.
 * @returns {{ penalty: number, streak: number }}
 */
export function applyCollisionPenalty(
  state,
  tracker = createScoreTracker(),
  scoreConfig = DEFAULT_SCORE_CONFIG,
  hitCount = 1
) {
  const cfg = resolveScoreConfig(scoreConfig);
  tracker.streak = 0;
  const penalty = cfg.collisionPenalty * Math.max(1, hitCount);
  state.score = Math.max(0, (state.score || 0) - penalty);
  return {
    penalty,
    streak: 0,
  };
}

/**
 * Awards a configurable level completion bonus to state.score.
 * @param {object} state Game state.
 * @param {object} [scoreConfig] Optional scoring configuration overrides.
 * @returns {number} Bonus awarded.
 */
export function awardLevelCompletionBonus(state, scoreConfig = DEFAULT_SCORE_CONFIG) {
  const cfg = resolveScoreConfig(scoreConfig);
  state.score = (state.score || 0) + cfg.levelCompletionBonus;
  return cfg.levelCompletionBonus;
}

/**
 * Reduces player lives on collision and triggers gameover when lives reach zero.
 * @param {object} state Game state.
 * @param {number} [hitCount=1] Number of hits suffered.
 * @returns {{ lives: number, gameOver: boolean }}
 */
export function applyLifeLoss(state, hitCount = 1) {
  const currentLives = state.lives ?? STARTING_LIVES;
  state.lives = Math.max(0, currentLives - Math.max(1, hitCount));
  const gameOver = state.lives <= 0;
  if (gameOver) {
    state.status = "gameover";
  }
  return {
    lives: state.lives,
    gameOver,
  };
}

/**
 * Creates a gameplay timer state object.
 * @returns {{ elapsed: number, running: boolean, paused: boolean, stopped: boolean }}
 */
export function createGameTimer() {
  return {
    elapsed: 0,
    running: false,
    paused: false,
    stopped: false,
  };
}

/**
 * Starts the gameplay timer.
 * @param {object} timer Timer state from createGameTimer.
 */
export function startTimer(timer) {
  timer.running = true;
  timer.paused = false;
  timer.stopped = false;
  return timer;
}

/**
 * Pauses the gameplay timer when active.
 * @param {object} timer Timer state from createGameTimer.
 */
export function pauseTimer(timer) {
  if (!timer.stopped) {
    timer.paused = true;
    timer.running = false;
  }
  return timer;
}

/**
 * Resumes a paused gameplay timer (no-op if stopped).
 * @param {object} timer Timer state from createGameTimer.
 */
export function resumeTimer(timer) {
  if (!timer.stopped) {
    timer.paused = false;
    timer.running = true;
  }
  return timer;
}

/**
 * Permanently stops the gameplay timer until reset.
 * @param {object} timer Timer state from createGameTimer.
 */
export function stopTimer(timer) {
  timer.stopped = true;
  timer.running = false;
  timer.paused = false;
  return timer;
}

/**
 * Resets elapsed gameplay time to zero and prepares the timer to run.
 * @param {object} timer Timer state from createGameTimer.
 */
export function resetTimer(timer) {
  timer.elapsed = 0;
  timer.stopped = false;
  timer.paused = false;
  timer.running = true;
  return timer;
}

/**
 * Advances elapsed gameplay time only while the timer is actively running.
 * @param {object} timer Timer state from createGameTimer.
 * @param {number} deltaSeconds Frame delta time in seconds.
 * @returns {number} Current elapsed time in seconds.
 */
export function tickTimer(timer, deltaSeconds) {
  if (
    timer &&
    timer.running &&
    !timer.paused &&
    !timer.stopped &&
    Number.isFinite(deltaSeconds) &&
    deltaSeconds > 0
  ) {
    timer.elapsed += deltaSeconds;
  }
  return timer ? timer.elapsed : 0;
}

/**
 * Computes failed predictions count from total and successful predictions.
 * @param {{ predictionCount?: number, successfulPredictions?: number }} state
 * @returns {number}
 */
export function getFailedPredictions(state) {
  if (!state) {
    return 0;
  }
  return Math.max(0, (state.predictionCount || 0) - (state.successfulPredictions || 0));
}

/**
 * Computes prediction accuracy percentage rounded to one decimal place.
 * @param {{ predictionCount?: number, successfulPredictions?: number }} state
 * @returns {number}
 */
export function getPredictionAccuracy(state) {
  if (!state || !state.predictionCount || state.predictionCount <= 0) {
    return 0;
  }
  return Math.round((state.successfulPredictions / state.predictionCount) * 1000) / 10;
}

/**
 * Formats elapsed gameplay seconds cleanly for HUD display.
 * @param {number} seconds Elapsed time in seconds.
 * @returns {string}
 */
export function formatElapsedTime(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return `${safe.toFixed(1)}s`;
}

/**
 * Formats remaining lives as visible heart icons (e.g. "❤️❤️❤️", "❤️❤️", "❤️", "").
 * @param {number} [lives=STARTING_LIVES] Remaining lives.
 * @returns {string}
 */
export function formatLivesHearts(lives = STARTING_LIVES) {
  const safeCount = Number.isFinite(lives) ? Math.max(0, Math.floor(lives)) : 0;
  return "❤️".repeat(safeCount);
}

/**
 * Returns a full snapshot of HUD values derived from the current game state.
 * @param {object} state Game state.
 * @returns {object}
 */
export function getHudSnapshot(state) {
  const accuracy = getPredictionAccuracy(state);
  const failedPredictions = getFailedPredictions(state);
  const lives = state.lives ?? STARTING_LIVES;
  return {
    level: state.currentLevel ?? 1,
    score: state.score ?? 0,
    lives,
    hearts: formatLivesHearts(lives),
    time: state.time ?? 0,
    formattedTime: formatElapsedTime(state.time ?? 0),
    predictionCount: state.predictionCount ?? 0,
    successfulPredictions: state.successfulPredictions ?? 0,
    failedPredictions,
    accuracy,
    status: (state.status ?? "playing").toUpperCase(),
  };
}

/**
 * Synchronizes all required gameplay HUD elements in the DOM.
 * @param {object} state Game state.
 * @param {Document|object} doc DOM document (or mock document).
 */
export function syncHud(state, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const snapshot = getHudSnapshot(state);
  const hudBindings = {
    "hud-level": String(snapshot.level),
    "hud-score": String(snapshot.score),
    "hud-lives": String(snapshot.lives),
    "hud-hearts": snapshot.hearts,
    "hud-time": snapshot.formattedTime,
    "hud-predictions": `${snapshot.successfulPredictions}/${snapshot.predictionCount}`,
    "hud-accuracy": `${snapshot.accuracy}%`,
    "hud-status": snapshot.status,
  };

  for (const [id, value] of Object.entries(hudBindings)) {
    const element = doc.getElementById(id);
    if (element && element.textContent !== value) {
      element.textContent = value;
    }
    if (id === "hud-hearts" && element && typeof element.setAttribute === "function") {
      element.setAttribute("aria-label", `${snapshot.lives} lives remaining`);
    }
  }
}

/**
 * Resets gameplay state values (score, lives, time, predictions, entities, player) for restart.
 * @param {object} state Game state object to reset in place.
 * @param {object} [trackConfig] Track configuration from createTrackConfig.
 * @returns {object} Reset game state.
 */
export function resetGameplayState(state, trackConfig = createTrackConfig()) {
  state.status = "playing";
  state.score = 0;
  state.lives = STARTING_LIVES;
  state.time = 0;
  state.obstacles = [];
  state.warningIndicators = [];
  state.predictionCount = 0;
  state.successfulPredictions = 0;
  state.player = createPlayer({ trackConfig });
  return state;
}
