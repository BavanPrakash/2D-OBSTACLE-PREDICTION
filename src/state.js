/**
 * Creates a fresh initial game state for a new run.
 * @returns {object} Initial game state object.
 */
export function createInitialGameState() {
  return {
    currentLevel: 1,
    status: "playing",
    score: 0,
    lives: 3,
    time: 0,
    player: null,
    obstacles: [],
    warningIndicators: [],
    predictionCount: 0,
    successfulPredictions: 0,
  };
}
