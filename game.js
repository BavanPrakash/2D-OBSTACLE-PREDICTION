import { createInitialGameState } from "./src/state.js";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  getViewportLayoutProfile,
  resizeCanvas,
  setupCanvas,
} from "./src/canvas.js";
import { createTrackConfig } from "./src/lanes.js";
import { createPlayer } from "./src/player.js";
import { movePlayerByDirection, updatePlayerMovement } from "./src/movement.js";
import { createInputController } from "./src/input.js";
import { checkPlayerTrafficCollisions, createFeedbackEffect, recordLaneDecision } from "./src/prediction.js";
import {
  createLevel1Runner,
  resetLevel1Runner,
  stepLevel1,
  syncLevel1Hud,
} from "./src/level1.js";
import {
  createLevel2Runner,
  resetLevel2Runner,
  stepLevel2,
  syncLevel2Hud,
} from "./src/level2.js";
import {
  canStartLevel,
  createLevelProgression,
  isLevelUnlocked,
  loadProgress,
  recordLevelCompletion,
  saveProgress,
  syncLevelSelectionUi,
} from "./src/progression.js";
import {
  createLevel3Runner,
  resetLevel3Runner,
  stepLevel3,
  syncLevel3Hud,
} from "./src/level3.js";
import {
  createLevel4Runner,
  resetLevel4Runner,
  stepLevel4,
  syncLevel4Hud,
} from "./src/level4.js";
import {
  createLevel5Runner,
  resetLevel5Runner,
  stepLevel5,
  syncLevel5Hud,
} from "./src/level5.js";
import {
  GAME_STATES,
  createGameStateManager,
  syncGameOverScreen,
  syncPauseOverlay,
  syncVictoryResultScreen,
} from "./src/gameStates.js";
import {
  applyLifeLoss,
  createGameTimer,
  getPredictionAccuracy,
  pauseTimer,
  resetGameplayState,
  resetTimer,
  resumeTimer,
  startTimer,
  stopTimer,
  syncHud,
  tickTimer,
} from "./src/systems.js";
import {
  DEFAULT_SCROLL_SPEED,
  advanceScrollOffset,
  getVisibleTrafficCars,
  renderRacingEnvironment,
} from "./src/renderer.js";
import {
  SCREENS,
  createMenuSettings,
  createNavigationController,
  loadSettings,
  saveSettings,
} from "./src/navigation.js";
import { SOUND_EVENTS, createAudioController } from "./src/audio.js";
import {
  createVisualEffectsState,
  emitCollisionFeedback,
  emitLaneHighlight,
  emitLevelTransition,
  emitPredictionSuccessParticles,
  emitVictoryEffects,
  emitWarningFlash,
  stepVisualEffects,
} from "./src/effects.js";

export { createInitialGameState };

/**
 * Scales the canvas element and 2D context to fit the active viewport cleanly.
 */
function fitCanvasToViewport(canvas, ctx, logicalWidth, logicalHeight) {
  if (typeof window === "undefined") {
    return;
  }

  const stage = canvas.parentElement;
  const stageWidth = stage && stage.clientWidth > 0 ? stage.clientWidth - 16 : 0;
  const profile = getViewportLayoutProfile(
    window.innerWidth,
    window.innerHeight,
    stageWidth,
    logicalWidth,
    logicalHeight
  );
  const dpr = window.devicePixelRatio || 1;

  resizeCanvas(
    canvas,
    ctx,
    profile.availableWidth,
    profile.availableHeight,
    dpr,
    logicalWidth,
    logicalHeight
  );
}

/**
 * Starts the smooth scrolling visual loop for the Phase 2 racing environment.
 * Keeps rendering completely separate from game state.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} [options] Loop options.
 * @returns {() => void} Cleanup function to stop the animation loop.
 */
export function startEnvironmentLoop(
  ctx,
  {
    width = CANVAS_WIDTH,
    height = CANVAS_HEIGHT,
    scrollSpeed = DEFAULT_SCROLL_SPEED,
    getScrollSpeed = null,
    getPlayer = null,
    getWarningIndicators = null,
    getObstacles = null,
    getTrafficCars = null,
    getFeedbackEffects = null,
    getVisualEffects = null,
    getEffectsEnabled = null,
    getEnvironmentMode = null,
    isPaused = null,
    onUpdate = null,
    onFrame,
  } = {}
) {
  if (typeof requestAnimationFrame !== "function") {
    return () => {};
  }

  let scrollOffset = 0;
  let animationTime = 0;
  let lastTimestamp = null;
  let frameId = 0;
  let active = true;

  const tick = (timestamp) => {
    if (!active) {
      return;
    }

    if (lastTimestamp !== null) {
      const dt = Math.min(0.05, Math.max(0, (timestamp - lastTimestamp) / 1000));
      const paused = typeof isPaused === "function" && isPaused();
      if (!paused) {
        const activeSpeed =
          typeof getScrollSpeed === "function" ? getScrollSpeed() : scrollSpeed;
        scrollOffset = advanceScrollOffset(scrollOffset, activeSpeed, dt);
        animationTime += dt;
        if (typeof onUpdate === "function") {
          onUpdate(dt, animationTime);
        }
      }
    }

    lastTimestamp = timestamp;
    const player = typeof getPlayer === "function" ? getPlayer() : null;
    const warningIndicators =
      typeof getWarningIndicators === "function" ? getWarningIndicators() : [];
    const obstacles = typeof getObstacles === "function" ? getObstacles() : [];
    const trafficCars = typeof getTrafficCars === "function" ? getTrafficCars() : null;
    const feedbackEffects =
      typeof getFeedbackEffects === "function" ? getFeedbackEffects() : [];
    const visualEffects =
      typeof getVisualEffects === "function" ? getVisualEffects() : null;
    const effectsEnabled =
      typeof getEffectsEnabled === "function" ? getEffectsEnabled() : true;
    const environmentMode =
      typeof getEnvironmentMode === "function" ? getEnvironmentMode() : "standard";
    renderRacingEnvironment(ctx, {
      width,
      height,
      scrollOffset,
      scrollSpeed,
      player,
      warningIndicators,
      obstacles,
      trafficCars,
      feedbackEffects,
      visualEffects,
      effectsEnabled,
      animationTime,
      environmentMode,
    });
    if (typeof onFrame === "function") {
      onFrame(scrollOffset, animationTime);
    }
    frameId = requestAnimationFrame(tick);
  };

  frameId = requestAnimationFrame(tick);

  return () => {
    active = false;
    if (typeof cancelAnimationFrame === "function" && frameId) {
      cancelAnimationFrame(frameId);
    }
  };
}

/**
 * Initializes the canvas, renders the Phase 2 racing environment, and builds the initial game state.
 * @param {object} [options] Initialization options.
 * @param {HTMLCanvasElement|object} [options.canvas] Explicit canvas element (useful for testing).
 * @param {string} [options.canvasId="gameCanvas"] DOM ID to look up when options.canvas is omitted.
 * @param {number} [options.width=CANVAS_WIDTH] Logical canvas width.
 * @param {number} [options.height=CANVAS_HEIGHT] Logical canvas height.
 * @param {boolean} [options.animate=true] Whether to start the browser scrolling environment loop.
 * @returns {{ state: object, canvas: object, ctx: object, width: number, height: number, stop?: () => void }}
 */
export function initGame(options = {}) {
  const hasExplicitCanvas = Object.prototype.hasOwnProperty.call(options, "canvas");
  const targetCanvas = hasExplicitCanvas
    ? options.canvas
    : typeof document !== "undefined"
      ? document.getElementById(options.canvasId ?? "gameCanvas")
      : null;

  const { canvas, ctx, width, height } = setupCanvas(
    targetCanvas,
    options.width ?? CANVAS_WIDTH,
    options.height ?? CANVAS_HEIGHT
  );

  const trackConfig = createTrackConfig({ width, height });
  const state = createInitialGameState();
  state.player = createPlayer({ trackConfig });
  const gameTimer = createGameTimer();
  startTimer(gameTimer);
  const progression =
    !hasExplicitCanvas && typeof localStorage !== "undefined"
      ? loadProgress(localStorage)
      : createLevelProgression();
  const level1Runner = createLevel1Runner({ trackConfig });
  const level2Runner = createLevel2Runner({ trackConfig });
  const level3Runner = createLevel3Runner({ trackConfig });
  const level4Runner = createLevel4Runner({ trackConfig });
  const level5Runner = createLevel5Runner({ trackConfig });
  let activeLevel = 1;
  let stopLoop = () => {};

  const getActiveRunner = () =>
    activeLevel === 5
      ? level5Runner
      : activeLevel === 4
        ? level4Runner
        : activeLevel === 3
          ? level3Runner
          : activeLevel === 2
            ? level2Runner
            : level1Runner;
  const syncActiveLevelHud = (doc) => {
    if (activeLevel === 5) {
      syncLevel5Hud(level5Runner, state, doc);
    } else if (activeLevel === 4) {
      syncLevel4Hud(level4Runner, state, doc);
    } else if (activeLevel === 3) {
      syncLevel3Hud(level3Runner, state, doc);
    } else if (activeLevel === 2) {
      syncLevel2Hud(level2Runner, state, doc);
    } else {
      syncLevel1Hud(level1Runner, state, doc);
    }
  };

  if (!hasExplicitCanvas && typeof document !== "undefined") {
    fitCanvasToViewport(canvas, ctx, width, height);
    syncHud(state, document);
    syncActiveLevelHud(document);
  }

  renderRacingEnvironment(ctx, {
    width,
    height,
    scrollOffset: 0,
    player: state.player,
    warningIndicators: state.warningIndicators,
    obstacles: state.obstacles,
    animationTime: 0,
  });

  let pauseGame = () => {};
  let resumeGame = () => {};
  let restartGame = () => {};
  let navController = null;
  let getGameState = () => (state.status === "paused" ? GAME_STATES.PAUSED : GAME_STATES.PLAYING);

  if (!hasExplicitCanvas && typeof window !== "undefined") {
    let currentScrollOffset = 0;
    let currentAnimTime = 0;
    let feedbackEffects = [];
    const laneDecisions = [];
    const menuSettings =
      typeof localStorage !== "undefined" ? loadSettings(localStorage) : createMenuSettings();
    const audioController = createAudioController({ settings: menuSettings });
    const visualEffects = createVisualEffectsState();
    const seenWarningIds = new Set();
    const seenVisibleObstacleIds = new Set();
    const collidedTrafficKeys = new Set();
    let collisionCooldown = 0;
    let activeTrafficCars = [];
    const hasMenuDom = typeof document !== "undefined" && Boolean(document.getElementById("screen-menu"));
    const initialManagedState =
      options.initialScreen === SCREENS.GAME || !hasMenuDom
        ? GAME_STATES.PLAYING
        : GAME_STATES.MAIN_MENU;
    const gameStateManager = createGameStateManager({ initialState: initialManagedState });
    getGameState = () => gameStateManager.getState();

    const renderCurrentFrame = () => {
      renderRacingEnvironment(ctx, {
        width,
        height,
        scrollOffset: currentScrollOffset,
        scrollSpeed: getActiveRunner().config.scrollSpeed ?? DEFAULT_SCROLL_SPEED,
        player: state.player,
        warningIndicators: state.warningIndicators,
        obstacles: state.obstacles,
        feedbackEffects,
        visualEffects,
        effectsEnabled: menuSettings.effectsEnabled,
        animationTime: currentAnimTime,
        environmentMode: activeLevel === 5 ? "final" : "standard",
      });
    };

    const handleResize = () => {
      fitCanvasToViewport(canvas, ctx, width, height);
      renderCurrentFrame();
    };
    window.addEventListener("resize", handleResize);

    const pauseBtn = typeof document !== "undefined" ? document.getElementById("btn-pause") : null;
    const pauseResumeBtn =
      typeof document !== "undefined" ? document.getElementById("btn-pause-resume") : null;
    const pauseRestartBtn =
      typeof document !== "undefined" ? document.getElementById("btn-pause-restart") : null;
    const restartBtn =
      typeof document !== "undefined" ? document.getElementById("btn-restart") : null;
    const nextLevelBtn =
      typeof document !== "undefined" ? document.getElementById("btn-next-level") : null;
    const level2PlayBtn =
      typeof document !== "undefined" ? document.getElementById("btn-levels-play-2") : null;
    const level3PlayBtn =
      typeof document !== "undefined" ? document.getElementById("btn-levels-play-3") : null;
    const level4PlayBtn =
      typeof document !== "undefined" ? document.getElementById("btn-levels-play-4") : null;
    const level5PlayBtn =
      typeof document !== "undefined" ? document.getElementById("btn-levels-play-5") : null;
    let inputController = null;

    const syncUnlockUi = () => {
      if (typeof document !== "undefined") {
        syncLevelSelectionUi(progression, document);
      }

      const nextTarget = activeLevel + 1;
      const canAdvance =
        state.status === "completed" &&
        nextTarget <= 5 &&
        isLevelUnlocked(progression, nextTarget);
      if (nextLevelBtn) {
        nextLevelBtn.hidden = !canAdvance;
        if (canAdvance) {
          nextLevelBtn.textContent = `NEXT: LEVEL ${nextTarget}`;
        }
      }
    };

    syncUnlockUi();

    pauseGame = () => {
      if (state.status !== "playing" || !gameStateManager.pause()) {
        return;
      }
      state.status = "paused";
      pauseTimer(gameTimer);
      audioController.pauseMusic();
      inputController?.clearActiveKeys();
      if (pauseBtn) {
        pauseBtn.textContent = "RESUME";
      }
      if (typeof document !== "undefined") {
        syncHud(state, document);
        syncPauseOverlay(gameStateManager.getState(), document, activeLevel);
      }
    };

    resumeGame = () => {
      if (state.status !== "paused" || !gameStateManager.resume()) {
        return;
      }
      state.status = "playing";
      resumeTimer(gameTimer);
      audioController.startMusic();
      inputController?.clearActiveKeys();
      if (pauseBtn) {
        pauseBtn.textContent = "PAUSE";
      }
      if (typeof document !== "undefined") {
        syncHud(state, document);
        syncPauseOverlay(gameStateManager.getState(), document, activeLevel);
      }
    };

    restartGame = (levelNumber = activeLevel) => {
      activeLevel =
        levelNumber === 5 && canStartLevel(progression, 5)
          ? 5
          : levelNumber === 4 && canStartLevel(progression, 4)
            ? 4
            : levelNumber === 3 && canStartLevel(progression, 3)
              ? 3
              : levelNumber === 2 && canStartLevel(progression, 2)
                ? 2
                : 1;
      gameStateManager.restartLevel(activeLevel);
      resetGameplayState(state, trackConfig);
      state.currentLevel = activeLevel;
      resetTimer(gameTimer);
      resetLevel1Runner(level1Runner);
      resetLevel2Runner(level2Runner);
      resetLevel3Runner(level3Runner);
      resetLevel4Runner(level4Runner);
      resetLevel5Runner(level5Runner);
      feedbackEffects = [];
      laneDecisions.length = 0;
      seenWarningIds.clear();
      seenVisibleObstacleIds.clear();
      collidedTrafficKeys.clear();
      collisionCooldown = 0;
      activeTrafficCars = [];
      visualEffects.flashes = [];
      visualEffects.laneHighlights = [];
      visualEffects.particles = [];
      visualEffects.confetti = [];
      visualEffects.shakeTime = 0;
      inputController?.clearActiveKeys();
      emitLevelTransition(visualEffects, activeLevel, getActiveRunner().config.title);
      audioController.startMusic();
      if (pauseBtn) {
        pauseBtn.textContent = "PAUSE";
      }
      syncUnlockUi();
      if (typeof document !== "undefined") {
        syncPauseOverlay(gameStateManager.getState(), document, activeLevel);
        syncHud(state, document);
        syncActiveLevelHud(document);
      }
      renderCurrentFrame();
    };

    if (hasMenuDom) {
      if (initialManagedState === GAME_STATES.MAIN_MENU) {
        pauseTimer(gameTimer);
        state.status = "paused";
        syncPauseOverlay(GAME_STATES.MAIN_MENU, document, activeLevel);
      }
      navController = createNavigationController({
        screens: {
          [SCREENS.MENU]: document.getElementById("screen-menu"),
          [SCREENS.GAME]: document.getElementById("screen-game"),
          [SCREENS.LEVELS]: document.getElementById("screen-levels"),
          [SCREENS.INSTRUCTIONS]: document.getElementById("screen-instructions"),
          [SCREENS.SETTINGS]: document.getElementById("screen-settings"),
          [SCREENS.VICTORY]: document.getElementById("screen-victory"),
          [SCREENS.GAME_OVER]: document.getElementById("screen-gameover"),
        },
        buttons: {
          play: document.getElementById("btn-play"),
          levels: document.getElementById("btn-levels"),
          instructions: document.getElementById("btn-instructions"),
          settings: document.getElementById("btn-settings"),
          soundToggle: document.getElementById("btn-sound-toggle"),
          settingsSoundToggle: document.getElementById("setting-sound-toggle"),
          musicToggle: document.getElementById("setting-music-toggle"),
          effectsToggle: document.getElementById("setting-effects-toggle"),
          levelsPlay: document.getElementById("btn-levels-play"),
          levelsPlay2: level2PlayBtn,
          levelsPlay3: level3PlayBtn,
          levelsPlay4: level4PlayBtn,
          levelsPlay5: level5PlayBtn,
          nextLevel: nextLevelBtn,
          levelsBack: document.getElementById("btn-levels-back"),
          instructionsBack: document.getElementById("btn-instructions-back"),
          settingsBack: document.getElementById("btn-settings-back"),
          gameMenu: document.getElementById("btn-menu"),
          pauseMenu: document.getElementById("btn-pause-menu"),
          gameoverRestart: document.getElementById("btn-gameover-restart"),
          gameoverMenu: document.getElementById("btn-gameover-menu"),
          victoryNext: document.getElementById("btn-victory-next"),
          victoryRestart: document.getElementById("btn-victory-restart"),
          victoryMenu: document.getElementById("btn-victory-menu"),
        },
        settings: menuSettings,
        initialScreen: options.initialScreen ?? SCREENS.MENU,
        canStartLevel: (levelNumber) => canStartLevel(progression, levelNumber),
        onNextLevel: () => activeLevel + 1,
        onReplayLevel: () => activeLevel,
        onSoundChange: (enabled) => {
          audioController.setSoundEnabled(enabled);
          if (typeof localStorage !== "undefined") {
            saveSettings(menuSettings, localStorage);
          }
        },
        onMusicChange: (enabled) => {
          audioController.setMusicEnabled(enabled);
          if (
            enabled &&
            navController?.getCurrentScreen() === SCREENS.GAME &&
            gameStateManager.isState(GAME_STATES.PLAYING)
          ) {
            audioController.startMusic();
          }
          if (typeof localStorage !== "undefined") {
            saveSettings(menuSettings, localStorage);
          }
        },
        onEffectsChange: () => {
          if (typeof localStorage !== "undefined") {
            saveSettings(menuSettings, localStorage);
          }
        },
        onPlay: (requestedLevel) => {
          fitCanvasToViewport(canvas, ctx, width, height);
          restartGame(requestedLevel ?? activeLevel);
        },
        onNavigate: (screen) => {
          if (screen === SCREENS.GAME) {
            fitCanvasToViewport(canvas, ctx, width, height);
            renderCurrentFrame();
          } else if (screen !== SCREENS.VICTORY && screen !== SCREENS.GAME_OVER) {
            gameStateManager.enterMainMenu();
            state.status = "paused";
            pauseTimer(gameTimer);
            audioController.pauseMusic();
            inputController?.clearActiveKeys();
            if (pauseBtn) {
              pauseBtn.textContent = "PAUSE";
            }
            if (typeof document !== "undefined") {
              syncPauseOverlay(gameStateManager.getState(), document, activeLevel);
            }
            syncUnlockUi();
          }
        },
      });
    }

    const handlePauseClick = () => {
      if (gameStateManager.isState(GAME_STATES.PLAYING)) {
        pauseGame();
      } else if (gameStateManager.isState(GAME_STATES.PAUSED)) {
        resumeGame();
      }
    };

    const handlePauseKeyDown = (event) => {
      if (!event || event.repeat) {
        return;
      }
      if (navController && navController.getCurrentScreen() !== SCREENS.GAME) {
        return;
      }
      if (event.key === "Escape" || event.code === "Escape" || event.key === "p" || event.key === "P" || event.code === "KeyP") {
        if (gameStateManager.isState(GAME_STATES.PLAYING)) {
          pauseGame();
        } else if (gameStateManager.isState(GAME_STATES.PAUSED)) {
          resumeGame();
        }
      }
    };

    const handleRestartClick = () => restartGame(activeLevel);

    pauseBtn?.addEventListener("click", handlePauseClick);
    pauseResumeBtn?.addEventListener("click", resumeGame);
    pauseRestartBtn?.addEventListener("click", handleRestartClick);
    restartBtn?.addEventListener("click", handleRestartClick);
    window.addEventListener("keydown", handlePauseKeyDown);

    inputController =
      options.enableInput !== false && typeof document !== "undefined"
        ? createInputController({
            keyboardTarget: window,
            leftButton: document.getElementById("btn-move-left"),
            rightButton: document.getElementById("btn-move-right"),
            isEnabled: () =>
              gameStateManager.isInputActive() &&
              state.status === "playing" &&
              (!navController || navController.getCurrentScreen() === SCREENS.GAME),
            onMove: (direction) => {
              if (
                !gameStateManager.isInputActive() ||
                state.status !== "playing" ||
                (navController && navController.getCurrentScreen() !== SCREENS.GAME)
              ) {
                return;
              }
              const fromLane = state.player.currentLane;
              const moveResult = movePlayerByDirection(state.player, direction, trackConfig);
              if (moveResult.moved) {
                audioController.playSound(SOUND_EVENTS.LANE_CHANGE);
                emitLaneHighlight(visualEffects, state.player.currentLane);
                recordLaneDecision(laneDecisions, {
                  fromLane,
                  toLane: state.player.currentLane,
                  activeWarnings: state.warningIndicators,
                  time: state.time,
                });
              }
              if (options.animate === false) {
                updatePlayerMovement(state.player, 1, trackConfig);
                renderCurrentFrame();
              }
            },
          })
        : null;

    if (options.animate !== false) {
      const stopRaf = startEnvironmentLoop(ctx, {
        width,
        height,
        getScrollSpeed: () => getActiveRunner().config.scrollSpeed ?? DEFAULT_SCROLL_SPEED,
        getPlayer: () => state.player,
        getWarningIndicators: () => state.warningIndicators,
        getObstacles: () => state.obstacles,
        getTrafficCars: () => activeTrafficCars,
        getFeedbackEffects: () => feedbackEffects,
        getVisualEffects: () => visualEffects,
        getEffectsEnabled: () => menuSettings.effectsEnabled,
        getEnvironmentMode: () => (activeLevel === 5 ? "final" : "standard"),
        isPaused: () =>
          !gameStateManager.isLoopActive() ||
          state.status !== "playing" ||
          Boolean(navController && navController.getCurrentScreen() !== SCREENS.GAME),
        onUpdate: (dt, animTime) => {
          if (!gameStateManager.isLoopActive() || state.status !== "playing") {
            return;
          }

          const prevSuccesses = state.successfulPredictions;
          const prevLives = state.lives;
          collisionCooldown = Math.max(0, collisionCooldown - dt);

          state.time = tickTimer(gameTimer, dt);
          updatePlayerMovement(state.player, dt, trackConfig);
          stepVisualEffects(visualEffects, dt);

          const levelStep =
            activeLevel === 5
              ? stepLevel5(level5Runner, state, feedbackEffects, dt, {
                  spawnWaves: options.spawnObstacles !== false,
                })
              : activeLevel === 4
                ? stepLevel4(level4Runner, state, feedbackEffects, dt, {
                    spawnWaves: options.spawnObstacles !== false,
                  })
                : activeLevel === 3
                  ? stepLevel3(level3Runner, state, feedbackEffects, dt, {
                      spawnWaves: options.spawnObstacles !== false,
                    })
                  : activeLevel === 2
                    ? stepLevel2(level2Runner, state, feedbackEffects, dt, {
                        spawnWaves: options.spawnObstacles !== false,
                      })
                    : stepLevel1(level1Runner, state, feedbackEffects, dt, {
                        spawnWaves: options.spawnObstacles !== false,
                      });
          feedbackEffects = levelStep.feedbackEffects;

          for (const warn of state.warningIndicators) {
            if (!seenWarningIds.has(warn.id)) {
              seenWarningIds.add(warn.id);
              audioController.playSound(SOUND_EVENTS.WARNING);
              emitWarningFlash(visualEffects, warn.targetLanes ?? [warn.targetLane]);
            }
          }

          for (const obs of state.obstacles) {
            if (obs.visible && !seenVisibleObstacleIds.has(obs.id)) {
              seenVisibleObstacleIds.add(obs.id);
              audioController.playSound(SOUND_EVENTS.OBSTACLE_APPEAR);
            }
          }

          if (state.successfulPredictions > prevSuccesses) {
            audioController.playSound(SOUND_EVENTS.PREDICTION_SUCCESS);
            emitPredictionSuccessParticles(visualEffects, state.player, trackConfig);
          }

          if (state.lives < prevLives) {
            collisionCooldown = 0.9;
            audioController.playSound(SOUND_EVENTS.COLLISION);
            emitCollisionFeedback(visualEffects, state.player);
          }

          activeTrafficCars = getVisibleTrafficCars(trackConfig, {
            scrollOffset: currentScrollOffset,
            animationTime: state.time,
            obstacles: state.obstacles,
            warningIndicators: state.warningIndicators,
            collidedKeys: collidedTrafficKeys,
          });

          if (state.status === "playing" && collisionCooldown <= 0) {
            const trafficHit = checkPlayerTrafficCollisions(
              state.player,
              activeTrafficCars,
              collidedTrafficKeys
            );
            if (trafficHit.hit) {
              applyLifeLoss(state, 1);
              collisionCooldown = 0.9;
              feedbackEffects = [
                ...feedbackEffects,
                createFeedbackEffect(
                  "collision",
                  "COLLISION! -1 LIFE",
                  state.player ? state.player.currentLane : null
                ),
              ];
              audioController.playSound(SOUND_EVENTS.COLLISION);
              emitCollisionFeedback(visualEffects, state.player);
            }
          }

          if (state.status === "completed") {
            gameStateManager.completeLevel(activeLevel);
            stopTimer(gameTimer);
            inputController?.clearActiveKeys();
            audioController.playSound(
              activeLevel === 5 ? SOUND_EVENTS.VICTORY : SOUND_EVENTS.LEVEL_COMPLETE
            );
            if (activeLevel === 5) {
              emitVictoryEffects(visualEffects, width, height);
            }
            recordLevelCompletion(progression, activeLevel, {
              score: state.score,
              accuracy: getPredictionAccuracy(state),
              time: state.time,
            });
            if (typeof localStorage !== "undefined") {
              saveProgress(progression, localStorage);
            }
            syncUnlockUi();
            if (typeof document !== "undefined") {
              syncPauseOverlay(gameStateManager.getState(), document, activeLevel);
              syncHud(state, document);
              syncActiveLevelHud(document);
              syncVictoryResultScreen(state, document, activeLevel, state.time);
              navController?.navigateTo(SCREENS.VICTORY);
            }
            return;
          }

          if (state.status === "gameover") {
            gameStateManager.gameOver();
            stopTimer(gameTimer);
            inputController?.clearActiveKeys();
            audioController.playSound(SOUND_EVENTS.GAME_OVER);
            audioController.stopMusic();
            if (typeof document !== "undefined") {
              syncPauseOverlay(gameStateManager.getState(), document, activeLevel);
              syncHud(state, document);
              syncActiveLevelHud(document);
              syncGameOverScreen(state, document, activeLevel);
              navController?.navigateTo(SCREENS.GAME_OVER);
            }
            return;
          }

          if (typeof document !== "undefined") {
            syncHud(state, document);
            syncActiveLevelHud(document);
          }
        },
        onFrame: (offset, animTime) => {
          currentScrollOffset = offset;
          currentAnimTime = animTime;
        },
      });
      stopLoop = () => {
        stopRaf();
        inputController?.destroy();
        navController?.destroy();
        audioController.destroy();
        pauseBtn?.removeEventListener("click", handlePauseClick);
        pauseResumeBtn?.removeEventListener("click", resumeGame);
        pauseRestartBtn?.removeEventListener("click", handleRestartClick);
        restartBtn?.removeEventListener("click", handleRestartClick);
        window.removeEventListener("keydown", handlePauseKeyDown);
        window.removeEventListener("resize", handleResize);
      };
    } else {
      stopLoop = () => {
        inputController?.destroy();
        navController?.destroy();
        audioController.destroy();
        pauseBtn?.removeEventListener("click", handlePauseClick);
        pauseResumeBtn?.removeEventListener("click", resumeGame);
        pauseRestartBtn?.removeEventListener("click", handleRestartClick);
        restartBtn?.removeEventListener("click", handleRestartClick);
        window.removeEventListener("keydown", handlePauseKeyDown);
        window.removeEventListener("resize", handleResize);
      };
    }
  }

  return {
    state,
    canvas,
    ctx,
    width,
    height,
    stop: stopLoop,
    pause: pauseGame,
    resume: resumeGame,
    restart: restartGame,
    getGameState,
    navigation: navController,
  };
}

if (typeof document !== "undefined") {
  const bootstrap = () => initGame();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
