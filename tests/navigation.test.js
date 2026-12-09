import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  SCREENS,
  createMenuSettings,
  createNavigationController,
} from "../src/navigation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function createMockElement(id) {
  const listeners = new Map();
  const classes = new Set();
  return {
    id,
    hidden: false,
    textContent: "",
    attributes: new Map(),
    classList: {
      add(cls) {
        classes.add(cls);
      },
      remove(cls) {
        classes.delete(cls);
      },
      contains(cls) {
        return classes.has(cls);
      },
    },
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    click() {
      for (const handler of listeners.get("click") ?? []) {
        handler({ target: this });
      }
    },
  };
}

function createNavigationFixture() {
  const screens = {
    [SCREENS.MENU]: createMockElement("screen-menu"),
    [SCREENS.GAME]: createMockElement("screen-game"),
    [SCREENS.LEVELS]: createMockElement("screen-levels"),
    [SCREENS.INSTRUCTIONS]: createMockElement("screen-instructions"),
    [SCREENS.SETTINGS]: createMockElement("screen-settings"),
  };

  const buttons = {
    play: createMockElement("btn-play"),
    levels: createMockElement("btn-levels"),
    instructions: createMockElement("btn-instructions"),
    settings: createMockElement("btn-settings"),
    soundToggle: createMockElement("btn-sound-toggle"),
    settingsSoundToggle: createMockElement("setting-sound-toggle"),
    effectsToggle: createMockElement("setting-effects-toggle"),
    levelsPlay: createMockElement("btn-levels-play"),
    levelsBack: createMockElement("btn-levels-back"),
    instructionsBack: createMockElement("btn-instructions-back"),
    settingsBack: createMockElement("btn-settings-back"),
    gameMenu: createMockElement("btn-menu"),
  };

  return { screens, buttons };
}

describe("Phase 10 - Main Menu Navigation Controller", () => {
  it("starts on the main menu and activates only the active screen", () => {
    const { screens, buttons } = createNavigationFixture();
    const nav = createNavigationController({ screens, buttons });

    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);
    assert.equal(screens[SCREENS.MENU].hidden, false);
    assert.equal(screens[SCREENS.MENU].classList.contains("is-active"), true);
    assert.equal(screens[SCREENS.GAME].hidden, true);
    assert.equal(screens[SCREENS.LEVELS].hidden, true);
    assert.equal(screens[SCREENS.INSTRUCTIONS].hidden, true);
    assert.equal(screens[SCREENS.SETTINGS].hidden, true);

    nav.destroy();
  });

  it("navigates via Play, Level Selection, Instructions, Settings, and Back buttons", () => {
    const { screens, buttons } = createNavigationFixture();
    let playCount = 0;
    const transitions = [];

    const nav = createNavigationController({
      screens,
      buttons,
      onPlay: () => {
        playCount += 1;
      },
      onNavigate: (screen) => transitions.push(screen),
    });

    // Level Selection -> Back to Menu
    buttons.levels.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.LEVELS);
    assert.equal(screens[SCREENS.LEVELS].hidden, false);
    assert.equal(screens[SCREENS.MENU].hidden, true);

    buttons.levelsBack.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);

    // Instructions -> Back to Menu
    buttons.instructions.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.INSTRUCTIONS);
    assert.equal(screens[SCREENS.INSTRUCTIONS].hidden, false);

    buttons.instructionsBack.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);

    // Settings -> Back to Menu
    buttons.settings.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.SETTINGS);
    assert.equal(screens[SCREENS.SETTINGS].hidden, false);

    buttons.settingsBack.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);

    // Play -> Game Screen -> Back to Menu
    buttons.play.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.GAME);
    assert.equal(screens[SCREENS.GAME].hidden, false);
    assert.equal(playCount, 1);

    buttons.gameMenu.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.MENU);

    // Level screen launch button -> Game Screen
    buttons.levels.click();
    buttons.levelsPlay.click();
    assert.equal(nav.getCurrentScreen(), SCREENS.GAME);
    assert.equal(playCount, 2);

    assert.deepEqual(transitions, [
      SCREENS.MENU,
      SCREENS.LEVELS,
      SCREENS.MENU,
      SCREENS.INSTRUCTIONS,
      SCREENS.MENU,
      SCREENS.SETTINGS,
      SCREENS.MENU,
      SCREENS.GAME,
      SCREENS.MENU,
      SCREENS.LEVELS,
      SCREENS.GAME,
    ]);

    nav.destroy();
  });

  it("synchronizes sound control across the main menu and settings screen", () => {
    const { screens, buttons } = createNavigationFixture();
    const settings = createMenuSettings();
    const soundEvents = [];

    const nav = createNavigationController({
      screens,
      buttons,
      settings,
      onSoundChange: (enabled) => soundEvents.push(enabled),
    });

    assert.equal(nav.getSettings().soundEnabled, true);
    assert.match(buttons.soundToggle.textContent, /ON/i);
    assert.match(buttons.settingsSoundToggle.textContent, /ON/i);

    buttons.soundToggle.click();
    assert.equal(nav.getSettings().soundEnabled, false);
    assert.match(buttons.soundToggle.textContent, /OFF/i);
    assert.match(buttons.settingsSoundToggle.textContent, /OFF/i);

    buttons.settingsSoundToggle.click();
    assert.equal(nav.getSettings().soundEnabled, true);
    assert.deepEqual(soundEvents, [false, true]);

    nav.destroy();
  });

  it("throws when navigating to an unknown screen name", () => {
    const { screens, buttons } = createNavigationFixture();
    const nav = createNavigationController({ screens, buttons });

    assert.throws(() => nav.navigateTo("credits"), /screen/i);

    nav.destroy();
  });
});

describe("Phase 10 - Main Menu HTML & Animations", () => {
  it("contains main menu title, navigation buttons, sound control, car art, and warning symbols", async () => {
    const html = await readFile(path.join(projectRoot, "index.html"), "utf8");

    assert.match(html, /OBSTACLE PREDICTION/);
    assert.match(html, /id=["']screen-menu["']/i);
    assert.match(html, /id=["']screen-levels["']/i);
    assert.match(html, /id=["']screen-instructions["']/i);
    assert.match(html, /id=["']screen-settings["']/i);
    assert.match(html, /id=["']screen-game["']/i);

    assert.match(html, /id=["']btn-play["']/i);
    assert.match(html, /id=["']btn-levels["']/i);
    assert.match(html, /id=["']btn-instructions["']/i);
    assert.match(html, /id=["']btn-settings["']/i);
    assert.match(html, /id=["']btn-sound-toggle["']/i);
    assert.match(html, /menu-car-illustration/i);
    assert.match(html, /warning/i);
  });

  it("includes menu and button animations in style.css", async () => {
    const css = await readFile(path.join(projectRoot, "style.css"), "utf8");
    assert.match(css, /@keyframes/i);
    assert.match(css, /\.menu-btn/i);
  });
});
