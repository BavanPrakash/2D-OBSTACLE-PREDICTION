// Supported keyboard keys and physical key codes for lane steering
const LEFT_KEYS = new Set(["ArrowLeft", "a", "A"]);
const RIGHT_KEYS = new Set(["ArrowRight", "d", "D"]);
const LEFT_CODES = new Set(["ArrowLeft", "KeyA"]);
const RIGHT_CODES = new Set(["ArrowRight", "KeyD"]);

/**
 * Maps a keyboard event to a lane movement direction ("left", "right", or null).
 * @param {KeyboardEvent|object|null} event Keyboard event descriptor.
 * @returns {"left"|"right"|null}
 */
export function mapKeyToDirection(event) {
  if (!event || typeof event !== "object") {
    return null;
  }

  if (LEFT_KEYS.has(event.key) || LEFT_CODES.has(event.code)) {
    return "left";
  }
  if (RIGHT_KEYS.has(event.key) || RIGHT_CODES.has(event.code)) {
    return "right";
  }
  return null;
}

function getKeyToken(event) {
  return event?.code || String(event?.key || "").toLowerCase();
}

/**
 * Creates an independent input controller handling desktop keyboard controls
 * and mobile touch/pointer buttons while preventing accidental repeated input.
 * @param {object} [options] Controller configuration.
 * @param {EventTarget|object|null} [options.keyboardTarget] Window/event target for keyboard events.
 * @param {EventTarget|object|null} [options.leftButton] Left control button element.
 * @param {EventTarget|object|null} [options.rightButton] Right control button element.
 * @param {(direction: "left"|"right") => void} options.onMove Callback fired once per valid input.
 * @param {() => boolean} [options.isEnabled] Optional guard returning whether input is active.
 * @param {() => number} [options.now=Date.now] Clock function for touch debouncing.
 * @param {number} [options.touchDebounceMs=80] Minimum interval between pointer/touch triggers.
 * @param {number} [options.clickSuppressMs=400] Window to ignore synthetic clicks after touch/pointerdown.
 * @returns {{ clearActiveKeys: () => void, destroy: () => void }}
 */
export function createInputController({
  keyboardTarget = typeof window !== "undefined" ? window : null,
  leftButton = null,
  rightButton = null,
  onMove,
  isEnabled = null,
  now = () => Date.now(),
  touchDebounceMs = 80,
  clickSuppressMs = 400,
} = {}) {
  const activeKeys = new Set();
  const cleanups = [];
  let lastTouchTriggerAt = -Infinity;
  let lastPointerDownAt = -Infinity;

  const isInputEnabled = () => (typeof isEnabled === "function" ? Boolean(isEnabled()) : true);

  const emitMove = (direction) => {
    if (isInputEnabled() && typeof onMove === "function") {
      onMove(direction);
    }
  };

  if (keyboardTarget && typeof keyboardTarget.addEventListener === "function") {
    const handleKeyDown = (event) => {
      if (!isInputEnabled()) {
        return;
      }
      const direction = mapKeyToDirection(event);
      if (!direction) {
        return;
      }

      if (typeof event.preventDefault === "function") {
        event.preventDefault();
      }

      const token = getKeyToken(event);
      if (event.repeat || activeKeys.has(token)) {
        return;
      }

      activeKeys.add(token);
      emitMove(direction);
    };

    const handleKeyUp = (event) => {
      const token = getKeyToken(event);
      activeKeys.delete(token);
    };

    const handleBlur = () => {
      activeKeys.clear();
    };

    keyboardTarget.addEventListener("keydown", handleKeyDown);
    keyboardTarget.addEventListener("keyup", handleKeyUp);
    keyboardTarget.addEventListener("blur", handleBlur);

    cleanups.push(() => {
      keyboardTarget.removeEventListener("keydown", handleKeyDown);
      keyboardTarget.removeEventListener("keyup", handleKeyUp);
      keyboardTarget.removeEventListener("blur", handleBlur);
    });
  }

  const bindButton = (button, direction) => {
    if (!button || typeof button.addEventListener !== "function") {
      return;
    }

    const triggerDebounced = (isPointerOrTouch) => {
      if (!isInputEnabled()) {
        return;
      }
      const currentTime = now();
      if (isPointerOrTouch) {
        lastPointerDownAt = currentTime;
      } else if (currentTime - lastPointerDownAt < clickSuppressMs) {
        return;
      }

      if (currentTime - lastTouchTriggerAt < touchDebounceMs) {
        return;
      }

      lastTouchTriggerAt = currentTime;
      emitMove(direction);
    };

    const handleTouchStart = (event) => {
      if (event && typeof event.preventDefault === "function") {
        event.preventDefault();
      }
      triggerDebounced(true);
    };

    const handlePointerDown = (event) => {
      if (event && event.button !== undefined && event.button !== 0) {
        return;
      }
      triggerDebounced(true);
    };

    const handleClick = () => {
      triggerDebounced(false);
    };

    button.addEventListener("touchstart", handleTouchStart, { passive: false });
    button.addEventListener("pointerdown", handlePointerDown);
    button.addEventListener("click", handleClick);

    cleanups.push(() => {
      button.removeEventListener("touchstart", handleTouchStart);
      button.removeEventListener("pointerdown", handlePointerDown);
      button.removeEventListener("click", handleClick);
    });
  };

  bindButton(leftButton, "left");
  bindButton(rightButton, "right");

  return {
    clearActiveKeys() {
      activeKeys.clear();
    },
    destroy() {
      activeKeys.clear();
      for (const cleanup of cleanups) {
        cleanup();
      }
    },
  };
}
