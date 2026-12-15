import { LEVEL_CATALOG, TOTAL_LEVELS } from "./progression.js";
import { formatElapsedTime, getPredictionAccuracy } from "./systems.js";

// Mutually exclusive top-level lifecycle states for the game state machine
export const GAME_STATES = Object.freeze({
  MAIN_MENU: "main_menu",
  PLAYING: "playing",
  PAUSED: "paused",
  LEVEL_COMPLETED: "level_completed",
  GAME_OVER: "game_over",
  GAME_COMPLETED: "game_completed",
});

const VALID_GAME_STATES = new Set(Object.values(GAME_STATES));

const ALLOWED_TRANSITIONS = Object.freeze({
  [GAME_STATES.MAIN_MENU]: new Set([GAME_STATES.MAIN_MENU, GAME_STATES.PLAYING]),
  [GAME_STATES.PLAYING]: new Set([
    GAME_STATES.MAIN_MENU,
    GAME_STATES.PLAYING,
    GAME_STATES.PAUSED,
    GAME_STATES.LEVEL_COMPLETED,
    GAME_STATES.GAME_OVER,
    GAME_STATES.GAME_COMPLETED,
  ]),
  [GAME_STATES.PAUSED]: new Set([
    GAME_STATES.MAIN_MENU,
    GAME_STATES.PLAYING,
    GAME_STATES.PAUSED,
  ]),
  [GAME_STATES.LEVEL_COMPLETED]: new Set([GAME_STATES.MAIN_MENU, GAME_STATES.PLAYING]),
  [GAME_STATES.GAME_OVER]: new Set([GAME_STATES.MAIN_MENU, GAME_STATES.PLAYING]),
  [GAME_STATES.GAME_COMPLETED]: new Set([GAME_STATES.MAIN_MENU, GAME_STATES.PLAYING]),
});

function resolveLevelTitle(levelNumber) {
  const entry = LEVEL_CATALOG.find((item) => item.levelNumber === levelNumber);
  return entry ? entry.title : `Level ${levelNumber}`;
}

/**
 * Creates a single-state machine enforcing mutually exclusive game states
 * and deterministic lifecycle transitions across menus, play, pause, and results.
 * @param {object} [options] Configuration options.
 * @param {string} [options.initialState=GAME_STATES.MAIN_MENU] Initial game state.
 * @param {(change: { previousState: string, currentState: string, context?: object }) => void} [options.onStateChange]
 * @returns {object} Game state manager API.
 */
export function createGameStateManager({
  initialState = GAME_STATES.MAIN_MENU,
  onStateChange,
} = {}) {
  if (!VALID_GAME_STATES.has(initialState)) {
    throw new RangeError(`Invalid initial game state: ${String(initialState)}`);
  }

  let currentState = initialState;

  const canTransition = (nextState) =>
    VALID_GAME_STATES.has(nextState) && ALLOWED_TRANSITIONS[currentState].has(nextState);

  const transitionTo = (nextState, context = undefined) => {
    if (!VALID_GAME_STATES.has(nextState)) {
      throw new RangeError(`Unknown game state: ${String(nextState)}`);
    }
    if (!ALLOWED_TRANSITIONS[currentState].has(nextState)) {
      throw new Error(`Invalid game state transition: ${currentState} -> ${nextState}`);
    }

    const previousState = currentState;
    currentState = nextState;
    if (previousState !== currentState && typeof onStateChange === "function") {
      onStateChange({ previousState, currentState, context });
    }
    return {
      previousState,
      currentState,
      changed: previousState !== currentState,
    };
  };

  const guardTransition = (predicate, nextState, context) => {
    if (!predicate() || !canTransition(nextState)) {
      return false;
    }
    transitionTo(nextState, context);
    return true;
  };

  return {
    getState: () => currentState,
    isState: (targetState) => currentState === targetState,
    isLoopActive: () => currentState === GAME_STATES.PLAYING,
    isInputActive: () => currentState === GAME_STATES.PLAYING,
    canTransition,
    transitionTo,
    enterMainMenu() {
      if (currentState === GAME_STATES.MAIN_MENU) {
        return true;
      }
      return guardTransition(() => true, GAME_STATES.MAIN_MENU);
    },
    startLevel(levelNumber = 1) {
      return guardTransition(
        () => currentState !== GAME_STATES.PAUSED,
        GAME_STATES.PLAYING,
        { levelNumber }
      );
    },
    restartLevel(levelNumber = 1) {
      return guardTransition(() => true, GAME_STATES.PLAYING, {
        levelNumber,
        restarted: true,
      });
    },
    pause() {
      return guardTransition(() => currentState === GAME_STATES.PLAYING, GAME_STATES.PAUSED);
    },
    resume() {
      return guardTransition(() => currentState === GAME_STATES.PAUSED, GAME_STATES.PLAYING);
    },
    completeLevel(levelNumber = 1) {
      const targetState =
        levelNumber >= TOTAL_LEVELS ? GAME_STATES.GAME_COMPLETED : GAME_STATES.LEVEL_COMPLETED;
      return guardTransition(() => currentState === GAME_STATES.PLAYING, targetState, {
        levelNumber,
      });
    },
    gameOver() {
      return guardTransition(() => currentState === GAME_STATES.PLAYING, GAME_STATES.GAME_OVER);
    },
  };
}

/**
 * Synchronizes visibility and level label of the in-game pause overlay.
 * Only displays when the single active state is GAME_STATES.PAUSED.
 * @param {string} gameState Current active state from GAME_STATES.
 * @param {Document|object|null} doc DOM document.
 * @param {number} [levelNumber=1] Active level number.
 */
export function syncPauseOverlay(gameState, doc, levelNumber = 1) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const overlay = doc.getElementById("overlay-pause");
  const isPaused = gameState === GAME_STATES.PAUSED;
  if (overlay) {
    overlay.hidden = !isPaused;
    if (overlay.classList) {
      if (isPaused) {
        overlay.classList.add("is-active");
      } else {
        overlay.classList.remove("is-active");
      }
    }
    if (typeof overlay.setAttribute === "function") {
      overlay.setAttribute("aria-hidden", String(!isPaused));
    }
  }

  const levelEl = doc.getElementById("pause-level");
  if (levelEl) {
    levelEl.textContent = resolveLevelTitle(levelNumber);
  }
}

/**
 * Builds summary metrics displayed on the Game Over result screen.
 * @param {object} state Game state snapshot.
 * @param {number} [levelNumber=state?.currentLevel ?? 1] Level reached.
 * @returns {object}
 */
export function getGameOverSummary(state, levelNumber = state?.currentLevel ?? 1) {
  const successfulPredictions = state?.successfulPredictions ?? 0;
  const predictionCount = state?.predictionCount ?? 0;
  return {
    title: "GAME OVER",
    levelNumber,
    levelTitle: resolveLevelTitle(levelNumber),
    finalScore: state?.score ?? 0,
    successfulPredictions,
    predictionCount,
    completedPredictionsText: `${successfulPredictions}/${predictionCount}`,
    accuracy: getPredictionAccuracy(state),
    formattedTime: formatElapsedTime(state?.time ?? 0),
  };
}

/**
 * Populates the Game Over screen DOM elements.
 * @param {object} state Game state snapshot.
 * @param {Document|object|null} doc DOM document.
 * @param {number} [levelNumber=state?.currentLevel ?? 1] Level reached.
 * @returns {object}
 */
export function syncGameOverScreen(state, doc, levelNumber = state?.currentLevel ?? 1) {
  const summary = getGameOverSummary(state, levelNumber);
  if (!doc || typeof doc.getElementById !== "function") {
    return summary;
  }

  const bindings = {
    "gameover-level": summary.levelTitle,
    "gameover-score": String(summary.finalScore),
    "gameover-predictions": summary.completedPredictionsText,
    "gameover-accuracy": `${summary.accuracy}%`,
    "gameover-time": summary.formattedTime,
  };

  for (const [id, value] of Object.entries(bindings)) {
    const el = doc.getElementById(id);
    if (el) {
      el.textContent = value;
    }
  }

  return summary;
}

/**
 * Builds victory summary metrics for both single-level completion (Levels 1-4)
 * and final game completion (Level 5).
 * @param {object} state Final game state for the run.
 * @param {number} [levelNumber=state?.currentLevel ?? 1] Completed level number.
 * @param {number} [totalTimeSeconds=state?.time ?? 0] Run duration in seconds.
 * @returns {object}
 */
export function getLevelVictorySummary(
  state,
  levelNumber = state?.currentLevel ?? 1,
  totalTimeSeconds = state?.time ?? 0
) {
  const isFinalGameCompletion = levelNumber >= TOTAL_LEVELS;
  const completionTimeSeconds = Number.isFinite(totalTimeSeconds) ? totalTimeSeconds : 0;
  return {
    isFinalGameCompletion,
    levelNumber,
    levelTitle: resolveLevelTitle(levelNumber),
    eyebrow: isFinalGameCompletion ? "CHAMPIONSHIP COMPLETE" : "LEVEL CLEARED",
    message: isFinalGameCompletion
      ? "GAME COMPLETED! CHAMPIONSHIP CLEARED!"
      : `LEVEL ${levelNumber} COMPLETED!`,
    finalScore: state?.score ?? 0,
    successfulPredictions: state?.successfulPredictions ?? 0,
    predictionCount: state?.predictionCount ?? 0,
    accuracy: getPredictionAccuracy(state),
    completionTimeSeconds,
    formattedTime: formatElapsedTime(completionTimeSeconds),
    nextLevelNumber: isFinalGameCompletion ? null : levelNumber + 1,
  };
}

/**
 * Populates the Victory screen DOM elements and configures Next Level vs Replay controls.
 * @param {object} state Final game state for the run.
 * @param {Document|object|null} doc DOM document.
 * @param {number} [levelNumber=state?.currentLevel ?? 1] Completed level number.
 * @param {number} [totalTimeSeconds=state?.time ?? 0] Run duration in seconds.
 * @returns {object}
 */
export function syncVictoryResultScreen(
  state,
  doc,
  levelNumber = state?.currentLevel ?? 1,
  totalTimeSeconds = state?.time ?? 0
) {
  const summary = getLevelVictorySummary(state, levelNumber, totalTimeSeconds);
  if (!doc || typeof doc.getElementById !== "function") {
    return summary;
  }

  const bindings = {
    "victory-eyebrow": summary.eyebrow,
    "victory-message": summary.message,
    "victory-level": summary.levelTitle,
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

  const nextBtn = doc.getElementById("btn-victory-next");
  if (nextBtn) {
    const hasNext = summary.nextLevelNumber !== null;
    nextBtn.hidden = !hasNext;
    nextBtn.disabled = !hasNext;
    if (hasNext) {
      nextBtn.textContent = `NEXT LEVEL (${summary.nextLevelNumber})`;
    }
  }

  const replayBtn = doc.getElementById("btn-victory-restart");
  if (replayBtn) {
    replayBtn.textContent = "REPLAY LEVEL";
  }

  return summary;
}
