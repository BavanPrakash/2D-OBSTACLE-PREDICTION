export const TOTAL_LEVELS = 5;
// localStorage key used to persist unlocked levels, completions, and best scores
export const PROGRESSION_STORAGE_KEY = "obstacle_prediction_progress_v1";

export const LEVEL_CATALOG = Object.freeze([
  {
    levelNumber: 1,
    name: "Prediction Training",
    title: "Level 1 – Prediction Training",
    difficulty: "Easy",
  },
  {
    levelNumber: 2,
    name: "Basic Prediction Challenge",
    title: "Level 2 – Basic Prediction Challenge",
    difficulty: "Easy to Medium",
  },
  {
    levelNumber: 3,
    name: "Multiple Hazard Challenge",
    title: "Level 3 – Multiple Hazard Challenge",
    difficulty: "Medium",
  },
  {
    levelNumber: 4,
    name: "Advanced Prediction",
    title: "Level 4 – Advanced Prediction",
    difficulty: "Hard",
  },
  {
    levelNumber: 5,
    name: "Final Prediction Challenge",
    title: "Level 5 – Final Prediction Challenge",
    difficulty: "Expert",
  },
]);

function isValidLevelNumber(levelNumber) {
  return Number.isInteger(levelNumber) && levelNumber >= 1 && levelNumber <= TOTAL_LEVELS;
}

/**
 * Creates a fresh progression state with only Level 1 unlocked.
 * @returns {object}
 */
export function createLevelProgression() {
  return {
    unlockedLevels: new Set([1]),
    completedLevels: new Set(),
    bestScores: {},
    completionRecords: {},
    gameCompleted: false,
  };
}

/**
 * Checks whether the given level number (1..5) is unlocked.
 * @param {object} progression Progression state.
 * @param {number} levelNumber Level number.
 * @returns {boolean}
 */
export function isLevelUnlocked(progression, levelNumber) {
  return isValidLevelNumber(levelNumber) && Boolean(progression?.unlockedLevels?.has(levelNumber));
}

/**
 * Checks whether the given level number (1..5) has been completed.
 * @param {object} progression Progression state.
 * @param {number} levelNumber Level number.
 * @returns {boolean}
 */
export function isLevelCompleted(progression, levelNumber) {
  return isValidLevelNumber(levelNumber) && Boolean(progression?.completedLevels?.has(levelNumber));
}

/**
 * Checks whether all five levels (including Level 5) have been completed.
 * @param {object} progression Progression state.
 * @returns {boolean}
 */
export function isGameCompleted(progression) {
  return Boolean(progression?.gameCompleted || isLevelCompleted(progression, TOTAL_LEVELS));
}

/**
 * Checks whether the player can start or replay the given level.
 * @param {object} progression Progression state.
 * @param {number} levelNumber Level number.
 * @returns {boolean}
 */
export function canStartLevel(progression, levelNumber) {
  return isLevelUnlocked(progression, levelNumber);
}

/**
 * Records a level completion, updates best scores & completion records,
 * and unlocks the next level (up to Level 5).
 * @param {object} progression Progression state.
 * @param {number} levelNumber Completed level number (1..5).
 * @param {object} [stats] Completion stats (score, accuracy, time, completedAt).
 * @returns {object} Updated progression state.
 */
export function recordLevelCompletion(progression, levelNumber, stats = {}) {
  if (!progression || !isValidLevelNumber(levelNumber)) {
    return progression;
  }

  progression.completedLevels.add(levelNumber);
  progression.unlockedLevels.add(levelNumber);

  if (levelNumber < TOTAL_LEVELS) {
    progression.unlockedLevels.add(levelNumber + 1);
  } else if (levelNumber === TOTAL_LEVELS) {
    progression.gameCompleted = true;
  }

  const score = Number.isFinite(stats.score) ? Math.max(0, stats.score) : 0;
  const accuracy = Number.isFinite(stats.accuracy) ? Math.max(0, Math.min(100, stats.accuracy)) : 0;
  const time = Number.isFinite(stats.time) && stats.time > 0 ? stats.time : null;
  const completedAt = stats.completedAt ?? new Date().toISOString();

  const prevBest = progression.bestScores[levelNumber] ?? 0;
  progression.bestScores[levelNumber] = Math.max(prevBest, score);

  const prevRecord = progression.completionRecords[levelNumber];
  const bestTime =
    time !== null
      ? prevRecord?.bestTime !== null && prevRecord?.bestTime !== undefined
        ? Math.min(prevRecord.bestTime, time)
        : time
      : prevRecord?.bestTime ?? null;

  progression.completionRecords[levelNumber] = {
    completions: (prevRecord?.completions ?? 0) + 1,
    bestScore: progression.bestScores[levelNumber],
    bestAccuracy: Math.max(prevRecord?.bestAccuracy ?? 0, accuracy),
    bestTime,
    lastCompletedAt: completedAt,
  };

  return progression;
}

/**
 * Compatibility helper advancing progression when a level completes.
 * @param {object} progression Progression state.
 * @param {number} completedLevelNumber Completed level number.
 * @param {object} [stats] Optional completion stats.
 * @returns {object}
 */
export function unlockNextLevel(progression, completedLevelNumber, stats = {}) {
  return recordLevelCompletion(progression, completedLevelNumber, stats);
}

/**
 * Converts progression state into a plain JSON-serializable object.
 * @param {object} progression Progression state.
 * @returns {object}
 */
export function serializeProgression(progression) {
  return {
    unlockedLevels: [...(progression?.unlockedLevels ?? [1])]
      .filter(isValidLevelNumber)
      .sort((a, b) => a - b),
    completedLevels: [...(progression?.completedLevels ?? [])]
      .filter(isValidLevelNumber)
      .sort((a, b) => a - b),
    bestScores: { ...(progression?.bestScores ?? {}) },
    completionRecords: { ...(progression?.completionRecords ?? {}) },
    gameCompleted: isGameCompleted(progression),
  };
}

/**
 * Restores progression state safely from a JSON string or serialized object.
 * @param {string|object|null} raw Saved progression payload.
 * @returns {object} Restored progression state.
 */
export function deserializeProgression(raw) {
  const fresh = createLevelProgression();
  if (!raw) {
    return fresh;
  }

  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return fresh;
    }
  }

  if (!parsed || typeof parsed !== "object") {
    return fresh;
  }

  const unlocked = new Set([1]);
  if (Array.isArray(parsed.unlockedLevels)) {
    for (const lvl of parsed.unlockedLevels) {
      if (isValidLevelNumber(lvl)) {
        unlocked.add(lvl);
      }
    }
  }

  const completed = new Set();
  if (Array.isArray(parsed.completedLevels)) {
    for (const lvl of parsed.completedLevels) {
      if (isValidLevelNumber(lvl)) {
        completed.add(lvl);
        unlocked.add(lvl);
      }
    }
  }

  const bestScores = {};
  if (parsed.bestScores && typeof parsed.bestScores === "object") {
    for (const [key, val] of Object.entries(parsed.bestScores)) {
      const lvl = Number(key);
      if (isValidLevelNumber(lvl) && Number.isFinite(val)) {
        bestScores[lvl] = Math.max(0, val);
      }
    }
  }

  const completionRecords = {};
  if (parsed.completionRecords && typeof parsed.completionRecords === "object") {
    for (const [key, rec] of Object.entries(parsed.completionRecords)) {
      const lvl = Number(key);
      if (isValidLevelNumber(lvl) && rec && typeof rec === "object") {
        completionRecords[lvl] = { ...rec };
      }
    }
  }

  return {
    unlockedLevels: unlocked,
    completedLevels: completed,
    bestScores,
    completionRecords,
    gameCompleted: Boolean(parsed.gameCompleted || completed.has(TOTAL_LEVELS)),
  };
}

/**
 * Saves progression state into localStorage (or compatible storage mock).
 * @param {object} progression Progression state.
 * @param {Storage|object|null} [storage] Storage instance.
 * @param {string} [key=PROGRESSION_STORAGE_KEY] Storage key.
 * @returns {boolean} True when saved successfully.
 */
export function saveProgress(
  progression,
  storage = typeof localStorage !== "undefined" ? localStorage : null,
  key = PROGRESSION_STORAGE_KEY
) {
  if (!storage || typeof storage.setItem !== "function") {
    return false;
  }
  try {
    storage.setItem(key, JSON.stringify(serializeProgression(progression)));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads progression state from localStorage (or compatible storage mock).
 * @param {Storage|object|null} [storage] Storage instance.
 * @param {string} [key=PROGRESSION_STORAGE_KEY] Storage key.
 * @returns {object} Restored progression state.
 */
export function loadProgress(
  storage = typeof localStorage !== "undefined" ? localStorage : null,
  key = PROGRESSION_STORAGE_KEY
) {
  if (!storage || typeof storage.getItem !== "function") {
    return createLevelProgression();
  }
  try {
    return deserializeProgression(storage.getItem(key));
  } catch {
    return createLevelProgression();
  }
}

/**
 * Clears saved progression from localStorage.
 * @param {Storage|object|null} [storage] Storage instance.
 * @param {string} [key=PROGRESSION_STORAGE_KEY] Storage key.
 */
export function clearProgress(
  storage = typeof localStorage !== "undefined" ? localStorage : null,
  key = PROGRESSION_STORAGE_KEY
) {
  if (!storage || typeof storage.removeItem !== "function") {
    return;
  }
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

/**
 * Synchronizes all five level cards, status badges, best scores, and launch/replay buttons.
 * @param {object} progression Progression state.
 * @param {Document|object} doc DOM document.
 */
export function syncLevelSelectionUi(progression, doc) {
  if (!doc || typeof doc.getElementById !== "function") {
    return;
  }

  const campaignEl = doc.getElementById("campaign-status");
  if (campaignEl) {
    const completedCount = progression?.completedLevels?.size ?? 0;
    campaignEl.textContent = isGameCompleted(progression)
      ? "ALL 5 LEVELS COMPLETED! CHAMPIONSHIP MASTERED"
      : `PROGRESS: ${completedCount} / ${TOTAL_LEVELS} LEVELS COMPLETED`;
  }

  for (let levelNum = 1; levelNum <= TOTAL_LEVELS; levelNum += 1) {
    const unlocked = isLevelUnlocked(progression, levelNum);
    const completed = isLevelCompleted(progression, levelNum);
    const bestScore = progression?.bestScores?.[levelNum];

    const playBtn = doc.getElementById(
      levelNum === 1 ? "btn-levels-play" : `btn-levels-play-${levelNum}`
    );
    const statusEl = doc.getElementById(`level-${levelNum}-status`);
    const cardEl = doc.getElementById(`card-level-${levelNum}`);

    if (playBtn) {
      playBtn.disabled = !unlocked;
      playBtn.textContent = completed
        ? `REPLAY LEVEL ${levelNum}`
        : unlocked
          ? `LAUNCH LEVEL ${levelNum}`
          : `LEVEL ${levelNum} LOCKED`;
      if (playBtn.classList) {
        if (unlocked) {
          playBtn.classList.add("menu-btn-primary");
        } else {
          playBtn.classList.remove("menu-btn-primary");
        }
      }
    }

    if (statusEl) {
      if (completed) {
        statusEl.textContent =
          bestScore !== undefined ? `COMPLETED • BEST: ${bestScore}` : "COMPLETED";
      } else if (unlocked) {
        statusEl.textContent = "UNLOCKED — READY";
      } else {
        statusEl.textContent = `LOCKED (COMPLETE LEVEL ${levelNum - 1})`;
      }
    }

    if (cardEl?.classList) {
      cardEl.classList.remove("level-card-locked", "level-card-ready", "level-card-completed");
      if (completed) {
        cardEl.classList.add("level-card-completed");
      } else if (unlocked) {
        cardEl.classList.add("level-card-ready");
      } else {
        cardEl.classList.add("level-card-locked");
      }
    }
  }
}
