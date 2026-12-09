import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  TOTAL_LEVELS,
  LEVEL_CATALOG,
  PROGRESSION_STORAGE_KEY,
  createLevelProgression,
  isLevelUnlocked,
  isLevelCompleted,
  isGameCompleted,
  canStartLevel,
  recordLevelCompletion,
  unlockNextLevel,
  serializeProgression,
  deserializeProgression,
  saveProgress,
  loadProgress,
  syncLevelSelectionUi,
} from "../src/progression.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

function createMockLevelDoc() {
  const elements = new Map();
  const makeEl = (id) => {
    const classes = new Set();
    return {
      id,
      textContent: "",
      disabled: false,
      classList: {
        add(c) {
          classes.add(c);
        },
        remove(c) {
          classes.delete(c);
        },
        contains(c) {
          return classes.has(c);
        },
      },
    };
  };

  elements.set("campaign-status", makeEl("campaign-status"));
  for (let i = 1; i <= 5; i += 1) {
    elements.set(`card-level-${i}`, makeEl(`card-level-${i}`));
    elements.set(`level-${i}-status`, makeEl(`level-${i}-status`));
    elements.set(i === 1 ? "btn-levels-play" : `btn-levels-play-${i}`, makeEl(`btn-${i}`));
  }

  return {
    getElementById(id) {
      return elements.get(id) ?? null;
    },
  };
}

describe("Phase 16 - Five-Level Catalog and Sequential Unlocking", () => {
  it("defines exactly five official levels and starts with only Level 1 unlocked", () => {
    assert.equal(TOTAL_LEVELS, 5);
    assert.equal(LEVEL_CATALOG.length, 5);
    assert.deepEqual(
      LEVEL_CATALOG.map((lvl) => lvl.title),
      [
        "Level 1 – Prediction Training",
        "Level 2 – Basic Prediction Challenge",
        "Level 3 – Multiple Hazard Challenge",
        "Level 4 – Advanced Prediction",
        "Level 5 – Final Prediction Challenge",
      ]
    );

    const prog = createLevelProgression();
    assert.equal(isLevelUnlocked(prog, 1), true);
    for (let lvl = 2; lvl <= 5; lvl += 1) {
      assert.equal(isLevelUnlocked(prog, lvl), false);
    }
    assert.equal(isGameCompleted(prog), false);
  });

  it("unlocks levels sequentially from 1 through 5 and marks the game completed after Level 5", () => {
    const prog = createLevelProgression();

    unlockNextLevel(prog, 1, { score: 900, accuracy: 80, time: 30 });
    assert.equal(isLevelCompleted(prog, 1), true);
    assert.equal(isLevelUnlocked(prog, 2), true);
    assert.equal(isLevelUnlocked(prog, 3), false);

    unlockNextLevel(prog, 2, { score: 1300, accuracy: 85, time: 34 });
    assert.equal(isLevelCompleted(prog, 2), true);
    assert.equal(isLevelUnlocked(prog, 3), true);
    assert.equal(isLevelUnlocked(prog, 4), false);

    unlockNextLevel(prog, 3, { score: 2100, accuracy: 90, time: 38 });
    assert.equal(isLevelCompleted(prog, 3), true);
    assert.equal(isLevelUnlocked(prog, 4), true);
    assert.equal(isLevelUnlocked(prog, 5), false);

    unlockNextLevel(prog, 4, { score: 3400, accuracy: 92, time: 40 });
    assert.equal(isLevelCompleted(prog, 4), true);
    assert.equal(isLevelUnlocked(prog, 5), true);
    assert.equal(isGameCompleted(prog), false);

    unlockNextLevel(prog, 5, { score: 5800, accuracy: 95, time: 42 });
    assert.equal(isLevelCompleted(prog, 5), true);
    assert.equal(isGameCompleted(prog), true);
    assert.equal(isLevelUnlocked(prog, 6), false);
  });
});

describe("Phase 16 - Replay Support, Best Scores, and localStorage Persistence", () => {
  it("tracks best scores and completion records across replays without overwriting higher scores", () => {
    const prog = createLevelProgression();

    recordLevelCompletion(prog, 1, { score: 950, accuracy: 83.3, time: 35.0 });
    recordLevelCompletion(prog, 1, { score: 700, accuracy: 75.0, time: 31.2 });
    recordLevelCompletion(prog, 1, { score: 1125, accuracy: 100, time: 33.4 });

    assert.equal(canStartLevel(prog, 1), true, "Completed levels must remain replayable");
    assert.equal(prog.bestScores[1], 1125);
    assert.equal(prog.completionRecords[1].completions, 3);
    assert.equal(prog.completionRecords[1].bestScore, 1125);
    assert.equal(prog.completionRecords[1].bestAccuracy, 100);
    assert.equal(prog.completionRecords[1].bestTime, 31.2);
  });

  it("persists unlocked levels, completed levels, best scores, and records in localStorage", () => {
    const storage = createMockStorage();
    const prog = createLevelProgression();

    recordLevelCompletion(prog, 1, { score: 1050, accuracy: 100, time: 34.5 });
    recordLevelCompletion(prog, 2, { score: 1650, accuracy: 87.5, time: 39.0 });

    const saved = saveProgress(prog, storage);
    assert.equal(saved, true);
    assert.ok(storage.getItem(PROGRESSION_STORAGE_KEY));

    const loaded = loadProgress(storage);
    assert.equal(isLevelUnlocked(loaded, 1), true);
    assert.equal(isLevelUnlocked(loaded, 2), true);
    assert.equal(isLevelUnlocked(loaded, 3), true);
    assert.equal(isLevelUnlocked(loaded, 4), false);
    assert.equal(isLevelCompleted(loaded, 1), true);
    assert.equal(isLevelCompleted(loaded, 2), true);
    assert.equal(loaded.bestScores[1], 1050);
    assert.equal(loaded.bestScores[2], 1650);
    assert.equal(loaded.completionRecords[2].bestAccuracy, 87.5);
  });

  it("handles corrupted or empty localStorage data gracefully", () => {
    const storage = createMockStorage();
    storage.setItem(PROGRESSION_STORAGE_KEY, "{not-valid-json");

    const recovered = loadProgress(storage);
    assert.equal(isLevelUnlocked(recovered, 1), true);
    assert.equal(isLevelUnlocked(recovered, 2), false);

    const parsed = deserializeProgression(serializeProgression(recovered));
    assert.equal(isLevelUnlocked(parsed, 1), true);
  });
});

describe("Phase 16 - Five-Level Selection UI", () => {
  it("renders locked, unlocked, completed, and replay states across all 5 level cards", async () => {
    const doc = createMockLevelDoc();
    const prog = createLevelProgression();
    recordLevelCompletion(prog, 1, { score: 1000, accuracy: 100, time: 32 });

    syncLevelSelectionUi(prog, doc);

    assert.match(doc.getElementById("level-1-status").textContent, /COMPLETED/i);
    assert.match(doc.getElementById("level-1-status").textContent, /1000/);
    assert.equal(doc.getElementById("btn-levels-play").disabled, false);
    assert.match(doc.getElementById("btn-levels-play").textContent, /REPLAY LEVEL 1/i);

    assert.match(doc.getElementById("level-2-status").textContent, /UNLOCKED/i);
    assert.equal(doc.getElementById("btn-levels-play-2").disabled, false);
    assert.match(doc.getElementById("btn-levels-play-2").textContent, /LAUNCH LEVEL 2/i);

    for (const lockedLvl of [3, 4, 5]) {
      assert.match(doc.getElementById(`level-${lockedLvl}-status`).textContent, /LOCKED/i);
      assert.equal(doc.getElementById(`btn-levels-play-${lockedLvl}`).disabled, true);
    }

    assert.match(doc.getElementById("campaign-status").textContent, /1\s*\/\s*5/);

    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
    assert.match(html, /id=["']campaign-status["']/i);
    assert.match(html, /id=["']card-level-1["']/i);
    assert.match(html, /Prediction Training/);
  });
});
