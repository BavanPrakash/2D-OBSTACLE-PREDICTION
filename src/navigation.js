export const SCREENS = Object.freeze({
  MENU: "menu",
  GAME: "game",
  LEVELS: "levels",
  INSTRUCTIONS: "instructions",
  SETTINGS: "settings",
  VICTORY: "victory",
  GAME_OVER: "gameover",
});

const VALID_SCREENS = new Set(Object.values(SCREENS));

// localStorage key used to persist sound, music, and visual effects toggles
export const SETTINGS_STORAGE_KEY = "obstacle_prediction_settings_v1";

/**
 * Creates default settings state for sound effects, background music, and visual effects.
 * @returns {{ soundEnabled: boolean, musicEnabled: boolean, effectsEnabled: boolean }}
 */
export function createMenuSettings() {
  return {
    soundEnabled: true,
    musicEnabled: true,
    effectsEnabled: true,
  };
}

/**
 * Saves audio and visual effects settings into localStorage.
 * @param {object} settings Settings object.
 * @param {Storage|object|null} [storage] Storage instance.
 * @param {string} [key=SETTINGS_STORAGE_KEY] Storage key.
 * @returns {boolean}
 */
export function saveSettings(
  settings,
  storage = typeof localStorage !== "undefined" ? localStorage : null,
  key = SETTINGS_STORAGE_KEY
) {
  if (!storage || typeof storage.setItem !== "function") {
    return false;
  }
  try {
    storage.setItem(
      key,
      JSON.stringify({
        soundEnabled: Boolean(settings?.soundEnabled ?? true),
        musicEnabled: Boolean(settings?.musicEnabled ?? true),
        effectsEnabled: Boolean(settings?.effectsEnabled ?? true),
      })
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads audio and visual effects settings from localStorage.
 * @param {Storage|object|null} [storage] Storage instance.
 * @param {string} [key=SETTINGS_STORAGE_KEY] Storage key.
 * @returns {{ soundEnabled: boolean, musicEnabled: boolean, effectsEnabled: boolean }}
 */
export function loadSettings(
  storage = typeof localStorage !== "undefined" ? localStorage : null,
  key = SETTINGS_STORAGE_KEY
) {
  const defaults = createMenuSettings();
  if (!storage || typeof storage.getItem !== "function") {
    return defaults;
  }
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw);
    return {
      soundEnabled: typeof parsed?.soundEnabled === "boolean" ? parsed.soundEnabled : true,
      musicEnabled: typeof parsed?.musicEnabled === "boolean" ? parsed.musicEnabled : true,
      effectsEnabled: typeof parsed?.effectsEnabled === "boolean" ? parsed.effectsEnabled : true,
    };
  } catch {
    return defaults;
  }
}

/**
 * Creates a screen navigation and menu settings controller.
 * @param {object} [options] Controller configuration.
 * @returns {object} Navigation controller API.
 */
export function createNavigationController({
  screens = {},
  buttons = {},
  settings = createMenuSettings(),
  initialScreen = SCREENS.MENU,
  onPlay,
  onNextLevel,
  onReplayLevel,
  onNavigate,
  onSoundChange,
  onMusicChange,
  onEffectsChange,
  canStartLevel,
} = {}) {
  let currentScreen = VALID_SCREENS.has(initialScreen) ? initialScreen : SCREENS.MENU;
  const cleanups = [];

  const bindClick = (element, handler) => {
    if (!element || typeof element.addEventListener !== "function") {
      return;
    }
    element.addEventListener("click", handler);
    cleanups.push(() => element.removeEventListener("click", handler));
  };

  const syncSettingsLabels = () => {
    const soundText = `SOUND: ${settings.soundEnabled ? "ON" : "OFF"}`;
    for (const btn of [buttons.soundToggle, buttons.settingsSoundToggle]) {
      if (btn) {
        btn.textContent = soundText;
        if (typeof btn.setAttribute === "function") {
          btn.setAttribute("aria-pressed", String(settings.soundEnabled));
        }
      }
    }

    if (buttons.musicToggle) {
      buttons.musicToggle.textContent = `MUSIC: ${settings.musicEnabled ? "ON" : "OFF"}`;
      if (typeof buttons.musicToggle.setAttribute === "function") {
        buttons.musicToggle.setAttribute("aria-pressed", String(settings.musicEnabled));
      }
    }

    if (buttons.effectsToggle) {
      buttons.effectsToggle.textContent = `VISUAL EFFECTS: ${settings.effectsEnabled ? "ON" : "OFF"}`;
      if (typeof buttons.effectsToggle.setAttribute === "function") {
        buttons.effectsToggle.setAttribute("aria-pressed", String(settings.effectsEnabled));
      }
    }
  };

  const navigateTo = (screenName) => {
    if (!VALID_SCREENS.has(screenName)) {
      throw new RangeError(`Invalid screen name: ${String(screenName)}`);
    }

    currentScreen = screenName;

    for (const [name, element] of Object.entries(screens)) {
      if (!element) {
        continue;
      }
      const isActive = name === screenName;
      element.hidden = !isActive;
      if (element.classList) {
        if (isActive) {
          element.classList.add("is-active");
        } else {
          element.classList.remove("is-active");
        }
      }
      if (typeof element.setAttribute === "function") {
        element.setAttribute("aria-hidden", String(!isActive));
      }
    }

    if (typeof onNavigate === "function") {
      onNavigate(screenName);
    }

    return currentScreen;
  };

  const toggleSound = () => {
    settings.soundEnabled = !settings.soundEnabled;
    syncSettingsLabels();
    if (typeof onSoundChange === "function") {
      onSoundChange(settings.soundEnabled);
    }
    return settings.soundEnabled;
  };

  const toggleMusic = () => {
    settings.musicEnabled = !settings.musicEnabled;
    syncSettingsLabels();
    if (typeof onMusicChange === "function") {
      onMusicChange(settings.musicEnabled);
    }
    return settings.musicEnabled;
  };

  const toggleEffects = () => {
    settings.effectsEnabled = !settings.effectsEnabled;
    syncSettingsLabels();
    if (typeof onEffectsChange === "function") {
      onEffectsChange(settings.effectsEnabled);
    }
    return settings.effectsEnabled;
  };

  const launchGameplay = (levelNumber = 1) => {
    if (typeof canStartLevel === "function" && !canStartLevel(levelNumber)) {
      return;
    }
    navigateTo(SCREENS.GAME);
    if (typeof onPlay === "function") {
      onPlay(levelNumber);
    }
  };

  bindClick(buttons.play, () => launchGameplay());
  bindClick(buttons.levelsPlay, () => launchGameplay(1));
  bindClick(buttons.levelsPlay2, () => launchGameplay(2));
  bindClick(buttons.levelsPlay3, () => launchGameplay(3));
  bindClick(buttons.levelsPlay4, () => launchGameplay(4));
  bindClick(buttons.levelsPlay5, () => launchGameplay(5));
  bindClick(buttons.victoryNext, () => {
    const nextLevel = typeof onNextLevel === "function" ? onNextLevel() : 2;
    launchGameplay(nextLevel);
  });
  bindClick(buttons.victoryRestart, () => {
    const replayTarget = typeof onReplayLevel === "function" ? onReplayLevel() : 5;
    launchGameplay(replayTarget);
  });
  bindClick(buttons.victoryMenu, () => navigateTo(SCREENS.MENU));
  bindClick(buttons.gameoverRestart, () => {
    const replayTarget = typeof onReplayLevel === "function" ? onReplayLevel() : 1;
    launchGameplay(replayTarget);
  });
  bindClick(buttons.gameoverMenu, () => navigateTo(SCREENS.MENU));
  bindClick(buttons.pauseMenu, () => navigateTo(SCREENS.MENU));
  bindClick(buttons.nextLevel, () => {
    const nextLevel = typeof onNextLevel === "function" ? onNextLevel() : 2;
    launchGameplay(nextLevel);
  });
  bindClick(buttons.levels, () => navigateTo(SCREENS.LEVELS));
  bindClick(buttons.instructions, () => navigateTo(SCREENS.INSTRUCTIONS));
  bindClick(buttons.settings, () => navigateTo(SCREENS.SETTINGS));
  bindClick(buttons.soundToggle, toggleSound);
  bindClick(buttons.settingsSoundToggle, toggleSound);
  bindClick(buttons.musicToggle, toggleMusic);
  bindClick(buttons.effectsToggle, toggleEffects);
  bindClick(buttons.levelsBack, () => navigateTo(SCREENS.MENU));
  bindClick(buttons.instructionsBack, () => navigateTo(SCREENS.MENU));
  bindClick(buttons.settingsBack, () => navigateTo(SCREENS.MENU));
  bindClick(buttons.gameMenu, () => navigateTo(SCREENS.MENU));

  syncSettingsLabels();
  navigateTo(currentScreen);

  return {
    getCurrentScreen: () => currentScreen,
    getSettings: () => ({ ...settings }),
    navigateTo,
    toggleSound,
    toggleMusic,
    toggleEffects,
    destroy() {
      for (const cleanup of cleanups) {
        cleanup();
      }
    },
  };
}
