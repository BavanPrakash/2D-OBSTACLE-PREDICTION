export const SOUND_EVENTS = Object.freeze({
  LANE_CHANGE: "laneChange",
  WARNING: "warning",
  OBSTACLE_APPEAR: "obstacleAppear",
  PREDICTION_SUCCESS: "predictionSuccess",
  COLLISION: "collision",
  LEVEL_COMPLETE: "levelComplete",
  GAME_OVER: "gameOver",
  VICTORY: "victory",
});

const SOUND_RECIPES = Object.freeze({
  [SOUND_EVENTS.LANE_CHANGE]: [
    { wave: "sine", freq: 260, slideTo: 370, duration: 0.065, gain: 0.045, delay: 0 },
    { wave: "triangle", freq: 170, slideTo: 210, duration: 0.05, gain: 0.025, delay: 0 },
  ],
  [SOUND_EVENTS.WARNING]: [
    { wave: "triangle", freq: 720, slideTo: 880, duration: 0.09, gain: 0.12, delay: 0 },
    { wave: "triangle", freq: 880, slideTo: 720, duration: 0.09, gain: 0.1, delay: 0.11 },
  ],
  [SOUND_EVENTS.OBSTACLE_APPEAR]: [
    { wave: "sawtooth", freq: 210, slideTo: 110, duration: 0.14, gain: 0.1, delay: 0 },
  ],
  [SOUND_EVENTS.PREDICTION_SUCCESS]: [
    { wave: "sine", freq: 523.25, duration: 0.08, gain: 0.12, delay: 0 },
    { wave: "sine", freq: 659.25, duration: 0.08, gain: 0.12, delay: 0.07 },
    { wave: "triangle", freq: 783.99, duration: 0.14, gain: 0.14, delay: 0.14 },
  ],
  [SOUND_EVENTS.COLLISION]: [
    { wave: "sawtooth", freq: 150, slideTo: 48, duration: 0.24, gain: 0.22, delay: 0 },
    { wave: "square", freq: 95, slideTo: 40, duration: 0.2, gain: 0.14, delay: 0.03 },
  ],
  [SOUND_EVENTS.LEVEL_COMPLETE]: [
    { wave: "triangle", freq: 523.25, duration: 0.1, gain: 0.14, delay: 0 },
    { wave: "triangle", freq: 659.25, duration: 0.1, gain: 0.14, delay: 0.09 },
    { wave: "triangle", freq: 783.99, duration: 0.1, gain: 0.14, delay: 0.18 },
    { wave: "triangle", freq: 1046.5, duration: 0.26, gain: 0.16, delay: 0.27 },
  ],
  [SOUND_EVENTS.GAME_OVER]: [
    { wave: "sawtooth", freq: 329.63, duration: 0.15, gain: 0.13, delay: 0 },
    { wave: "sawtooth", freq: 261.63, duration: 0.15, gain: 0.13, delay: 0.16 },
    { wave: "sawtooth", freq: 196.0, slideTo: 130, duration: 0.3, gain: 0.15, delay: 0.32 },
  ],
  [SOUND_EVENTS.VICTORY]: [
    { wave: "triangle", freq: 523.25, duration: 0.11, gain: 0.14, delay: 0 },
    { wave: "triangle", freq: 659.25, duration: 0.11, gain: 0.14, delay: 0.1 },
    { wave: "triangle", freq: 783.99, duration: 0.11, gain: 0.14, delay: 0.2 },
    { wave: "sine", freq: 1046.5, duration: 0.16, gain: 0.16, delay: 0.3 },
    { wave: "triangle", freq: 1318.5, duration: 0.32, gain: 0.17, delay: 0.44 },
  ],
});

// 32-step pleasant, melodic synthwave cruising progression (C major / A minor)
const MUSIC_MELODY_HZ = [
  329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 261.63, 293.66,
  329.63, 392.0, 493.88, 440.0, 392.0, 329.63, 293.66, null,
  349.23, 440.0, 523.25, 440.0, 392.0, 349.23, 329.63, 293.66,
  261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 261.63,
];
const MUSIC_HARMONY_HZ = [
  130.81, 130.81, 164.81, 196.0, 110.0, 110.0, 164.81, 130.81,
  174.61, 174.61, 220.0, 174.61, 196.0, 196.0, 146.83, 196.0,
];
// Step interval in milliseconds controlling the cruising melody tempo
const MUSIC_STEP_MS = 190;

function defaultCreateContext() {
  if (typeof window === "undefined") {
    return null;
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  return AudioCtx ? new AudioCtx() : null;
}

function scheduleTone(ctx, { wave, freq, slideTo, duration, gain, delay = 0 }) {
  const startTime = (ctx.currentTime || 0) + delay;
  const endTime = startTime + duration;

  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = wave;
  if (typeof osc.frequency?.setValueAtTime === "function") {
    osc.frequency.setValueAtTime(freq, startTime);
  } else if (osc.frequency) {
    osc.frequency.value = freq;
  }

  if (slideTo && typeof osc.frequency?.exponentialRampToValueAtTime === "function") {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), endTime);
  }

  if (typeof gainNode.gain?.setValueAtTime === "function") {
    if (typeof gainNode.gain?.linearRampToValueAtTime === "function") {
      gainNode.gain.setValueAtTime(0.0005, startTime);
      gainNode.gain.linearRampToValueAtTime(gain, startTime + Math.min(0.018, duration * 0.2));
    } else {
      gainNode.gain.setValueAtTime(gain, startTime);
    }
  } else if (gainNode.gain) {
    gainNode.gain.value = gain;
  }

  if (typeof gainNode.gain?.exponentialRampToValueAtTime === "function") {
    gainNode.gain.exponentialRampToValueAtTime(0.001, endTime);
  }

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(endTime);
}

/**
 * Creates a Web Audio synthesizer controller for original arcade SFX and background music.
 * @param {object} [options] Audio controller configuration.
 * @returns {object} Audio controller API.
 */
export function createAudioController({
  createContext = defaultCreateContext,
  settings = { soundEnabled: true, musicEnabled: true },
} = {}) {
  let audioCtx = null;
  let musicTimerId = null;
  let musicPlaying = false;
  let musicStepIndex = 0;
  let engineOsc = null;
  let engineGain = null;

  const ensureContext = () => {
    if (!audioCtx && typeof createContext === "function") {
      try {
        audioCtx = createContext();
      } catch {
        audioCtx = null;
      }
    }
    if (audioCtx && audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  };

  const playSound = (eventName) => {
    if (!settings?.soundEnabled) {
      return false;
    }
    const recipe = SOUND_RECIPES[eventName];
    if (!recipe) {
      return false;
    }
    const ctx = ensureContext();
    if (!ctx) {
      return false;
    }
    for (const tone of recipe) {
      scheduleTone(ctx, tone);
    }
    return true;
  };

  const triggerMusicStep = () => {
    if (!musicPlaying || !settings?.musicEnabled) {
      return;
    }
    const ctx = ensureContext();
    if (!ctx) {
      return;
    }
    const melodyIdx = musicStepIndex % MUSIC_MELODY_HZ.length;
    const harmIdx = Math.floor(musicStepIndex / 2) % MUSIC_HARMONY_HZ.length;
    const melodyFreq = MUSIC_MELODY_HZ[melodyIdx];
    const harmFreq = MUSIC_HARMONY_HZ[harmIdx];
    musicStepIndex += 1;

    // Pleasant singing highway melody
    if (melodyFreq) {
      scheduleTone(ctx, {
        wave: "sine",
        freq: melodyFreq,
        duration: 0.24,
        gain: 0.024,
        delay: 0,
      });
    }

    // Warm chord/bass accompaniment every half-beat
    if (melodyIdx % 2 === 0 && harmFreq) {
      scheduleTone(ctx, {
        wave: "triangle",
        freq: harmFreq,
        duration: 0.34,
        gain: 0.02,
        delay: 0,
      });
    }

    // Light rhythmic driving beat (soft pulse + feather-light offbeat tick)
    if (melodyIdx % 4 === 0) {
      scheduleTone(ctx, {
        wave: "sine",
        freq: 92,
        slideTo: 48,
        duration: 0.09,
        gain: 0.02,
        delay: 0,
      });
    } else if (melodyIdx % 2 === 1) {
      scheduleTone(ctx, {
        wave: "triangle",
        freq: 1220,
        slideTo: 760,
        duration: 0.024,
        gain: 0.005,
        delay: 0,
      });
    }
  };

  const stopEngineHum = () => {
    if (engineOsc) {
      try {
        engineOsc.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      engineOsc = null;
    }
    engineGain = null;
  };

  const startEngineHum = (ctx) => {
    if (engineOsc || !ctx || !settings?.soundEnabled) {
      return;
    }
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      if (typeof osc.frequency?.setValueAtTime === "function") {
        osc.frequency.setValueAtTime(64, ctx.currentTime || 0);
      } else if (osc.frequency) {
        osc.frequency.value = 64;
      }
      if (typeof gain.gain?.setValueAtTime === "function") {
        gain.gain.setValueAtTime(0.009, ctx.currentTime || 0);
      } else if (gain.gain) {
        gain.gain.value = 0.009;
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime || 0);
      engineOsc = osc;
      engineGain = gain;
    } catch {
      stopEngineHum();
    }
  };

  const stopMusic = () => {
    musicPlaying = false;
    stopEngineHum();
    if (musicTimerId !== null) {
      clearInterval(musicTimerId);
      musicTimerId = null;
    }
  };

  const startMusic = () => {
    if (!settings?.musicEnabled) {
      return false;
    }
    const ctx = ensureContext();
    if (!ctx) {
      return false;
    }
    if (musicPlaying) {
      return true;
    }
    musicPlaying = true;
    startEngineHum(ctx);
    triggerMusicStep();
    musicTimerId = setInterval(triggerMusicStep, MUSIC_STEP_MS);
    if (typeof musicTimerId?.unref === "function") {
      musicTimerId.unref();
    }
    return true;
  };

  const setSoundEnabled = (enabled) => {
    settings.soundEnabled = Boolean(enabled);
    if (!settings.soundEnabled) {
      stopEngineHum();
    } else if (musicPlaying && audioCtx) {
      startEngineHum(audioCtx);
    }
    return settings.soundEnabled;
  };

  const setMusicEnabled = (enabled) => {
    settings.musicEnabled = Boolean(enabled);
    if (!settings.musicEnabled) {
      stopMusic();
    }
    return settings.musicEnabled;
  };

  const destroy = () => {
    stopMusic();
    if (audioCtx && typeof audioCtx.close === "function") {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  return {
    playSound,
    startMusic,
    stopMusic,
    pauseMusic: stopMusic,
    setSoundEnabled,
    setMusicEnabled,
    isMusicPlaying: () => musicPlaying,
    destroy,
  };
}
