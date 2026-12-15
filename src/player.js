import { createTrackConfig, positionObjectInLane } from "./lanes.js";

export const PLAYER_WIDTH = 46;
export const PLAYER_HEIGHT = 84;
export const PLAYER_BOTTOM_MARGIN = 36;
export const DEFAULT_PLAYER_SPEED = 280;

export const PLAYER_THEME = {
  shadow: "rgba(0, 0, 0, 0.48)",
  bodyPrimary: "#00c8ff",
  bodyHighlight: "#5ce6ff",
  bodyShadow: "#006bb3",
  racingStripe: "#f5f9ff",
  sidePod: "#0095d9",
  cockpitTrim: "#0a1220",
  windshield: "#102342",
  windshieldGlint: "#8beeff",
  tire: "#090d16",
  tireRim: "#42567a",
  headlight: "#fff6cc",
  headlightBeam: "rgba(255, 246, 204, 0.2)",
  spoiler: "#09111f",
  taillight: "#ff4d6d",
  exhaustCore: "#7df6ff",
};

function fillRoundedRect(ctx, x, y, width, height, radius) {
  if (typeof ctx.roundRect === "function" && typeof ctx.fill === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fill();
    return;
  }
  ctx.fillRect(x, y, width, height);
}

/**
 * Creates a reusable player racing car positioned in the target lane (center lane by default).
 * @param {object} [options] Player configuration options.
 * @param {object} [options.trackConfig] Track configuration from createTrackConfig.
 * @param {number|string} [options.lane=1] Starting lane index or name (defaults to center lane).
 * @param {number} [options.width=PLAYER_WIDTH] Player car width.
 * @param {number} [options.height=PLAYER_HEIGHT] Player car height.
 * @param {number} [options.y] Optional vertical position override.
 * @param {number} [options.speed=DEFAULT_PLAYER_SPEED] Base movement speed in pixels per second.
 * @returns {object} Player state object.
 */
export function createPlayer({
  trackConfig = createTrackConfig(),
  lane = 1,
  width = PLAYER_WIDTH,
  height = PLAYER_HEIGHT,
  y,
  speed = DEFAULT_PLAYER_SPEED,
} = {}) {
  const defaultY = trackConfig.height - height - PLAYER_BOTTOM_MARGIN;
  const placed = positionObjectInLane({}, lane, trackConfig, {
    width,
    height,
    y: Number.isFinite(y) ? y : defaultY,
  });

  return {
    x: placed.x,
    y: placed.y,
    centerX: placed.centerX,
    targetX: placed.x,
    width: placed.width,
    height: placed.height,
    currentLane: placed.lane,
    laneId: placed.laneId,
    speed,
    isMoving: false,
    tiltAngle: 0,
    collision: {
      shape: "rect",
      offsetX: 5,
      offsetY: 6,
      width: placed.width - 10,
      height: placed.height - 12,
      collidable: true,
    },
  };
}

/**
 * Computes the world-space collision rectangle for the player car.
 * @param {object} player Player object from createPlayer.
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function getPlayerCollisionBounds(player) {
  const collision = player.collision ?? {
    offsetX: 0,
    offsetY: 0,
    width: player.width,
    height: player.height,
  };

  return {
    x: player.x + collision.offsetX,
    y: player.y + collision.offsetY,
    width: collision.width,
    height: collision.height,
  };
}

/**
 * Computes subtle visual animation values for engine pulse, headlights, and chassis micro-bob.
 * @param {number} [timeSeconds=0] Elapsed visual time in seconds.
 * @returns {{ exhaustPulse: number, headlightAlpha: number, chassisOffsetY: number }}
 */
export function computeCarAnimationState(timeSeconds = 0) {
  const t = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  return {
    exhaustPulse: 0.5 + 0.5 * Math.sin(t * 14),
    headlightAlpha: 0.16 + 0.04 * Math.sin(t * 6),
    chassisOffsetY: Math.sin(t * 10) * 1.2,
  };
}

/**
 * Renders the top-down player racing car onto the 2D canvas context.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {object} player Player object from createPlayer.
 * @param {number} [animationTime=0] Elapsed visual animation time in seconds.
 */
export function renderPlayerCar(ctx, player, animationTime = 0) {
  if (!ctx || !player) {
    return;
  }

  const anim = computeCarAnimationState(animationTime);
  const x = player.x;
  const y = player.y + anim.chassisOffsetY;
  const w = player.width;
  const h = player.height;
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.save();

  if (
    player.tiltAngle &&
    typeof ctx.translate === "function" &&
    typeof ctx.rotate === "function"
  ) {
    ctx.translate(cx, cy);
    ctx.rotate(player.tiltAngle);
    ctx.translate(-cx, -cy);
  }

  // 1. Subtle ground shadow
  ctx.fillStyle = PLAYER_THEME.shadow;
  fillRoundedRect(ctx, x + 2, y + 6, w, h, 12);

  // 2. Front headlight beams
  if (typeof ctx.fill === "function") {
    const beamLength = 72;
    const beamSpread = 16;
    const leftBeamX = x + 9;
    const rightBeamX = x + w - 9;

    ctx.fillStyle = PLAYER_THEME.headlightBeam;
    ctx.globalAlpha = anim.headlightAlpha * 4.2;

    for (const bx of [leftBeamX, rightBeamX]) {
      ctx.beginPath();
      ctx.moveTo(bx - 3, y + 3);
      ctx.lineTo(bx - beamSpread, y - beamLength);
      ctx.lineTo(bx + beamSpread, y - beamLength);
      ctx.lineTo(bx + 3, y + 3);
      if (typeof ctx.closePath === "function") {
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 3. Rear exhaust thruster glow
  const exhaustLen = 7 + anim.exhaustPulse * 6;
  ctx.fillStyle = PLAYER_THEME.exhaustCore;
  ctx.globalAlpha = 0.45 + anim.exhaustPulse * 0.4;
  ctx.fillRect(cx - 10, y + h - 2, 5, exhaustLen);
  ctx.fillRect(cx + 5, y + h - 2, 5, exhaustLen);
  ctx.globalAlpha = 1;

  // 4. Four racing wheels (front & rear pairs)
  const wheelW = 7;
  const wheelH = 16;
  const wheelPositions = [
    [x - 3, y + 12],
    [x + w - 4, y + 12],
    [x - 3, y + h - 28],
    [x + w - 4, y + h - 28],
  ];

  for (const [wx, wy] of wheelPositions) {
    ctx.fillStyle = PLAYER_THEME.tire;
    fillRoundedRect(ctx, wx, wy, wheelW, wheelH, 3);
    ctx.fillStyle = PLAYER_THEME.tireRim;
    ctx.fillRect(wx + 2, wy + 4, 3, wheelH - 8);
  }

  // 5. Main aerodynamic car body
  if (typeof ctx.createLinearGradient === "function") {
    const bodyGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    bodyGrad.addColorStop(0, PLAYER_THEME.bodyHighlight);
    bodyGrad.addColorStop(0.45, PLAYER_THEME.bodyPrimary);
    bodyGrad.addColorStop(1, PLAYER_THEME.bodyShadow);
    ctx.fillStyle = bodyGrad;
  } else {
    ctx.fillStyle = PLAYER_THEME.bodyPrimary;
  }
  fillRoundedRect(ctx, x + 3, y + 2, w - 6, h - 6, 13);

  // Side aero pods
  ctx.fillStyle = PLAYER_THEME.sidePod;
  fillRoundedRect(ctx, x + 1, y + 26, 5, h - 42, 3);
  fillRoundedRect(ctx, x + w - 6, y + 26, 5, h - 42, 3);

  // Center white racing stripe
  ctx.fillStyle = PLAYER_THEME.racingStripe;
  ctx.fillRect(cx - 3, y + 4, 6, h - 14);

  // 6. Cockpit frame, angled windshield, and rear glass
  ctx.fillStyle = PLAYER_THEME.cockpitTrim;
  fillRoundedRect(ctx, x + 9, y + 23, w - 18, 36, 8);

  ctx.fillStyle = PLAYER_THEME.windshield;
  if (typeof ctx.fill === "function") {
    ctx.beginPath();
    ctx.moveTo(x + 12, y + 26);
    ctx.lineTo(x + w - 12, y + 26);
    ctx.lineTo(x + w - 10, y + 38);
    ctx.lineTo(x + 10, y + 38);
    if (typeof ctx.closePath === "function") {
      ctx.closePath();
    }
    ctx.fill();

    // Specular windshield reflection
    ctx.strokeStyle = PLAYER_THEME.windshieldGlint;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 14, y + 29);
    ctx.lineTo(x + 21, y + 35);
    ctx.stroke();
  } else {
    ctx.fillRect(x + 11, y + 26, w - 22, 12);
  }

  // Roof & rear window
  ctx.fillStyle = PLAYER_THEME.bodyPrimary;
  fillRoundedRect(ctx, x + 12, y + 40, w - 24, 10, 3);
  ctx.fillStyle = PLAYER_THEME.windshield;
  ctx.fillRect(x + 13, y + 51, w - 26, 6);

  // 7. Rear spoiler and tail lamps
  ctx.fillStyle = PLAYER_THEME.spoiler;
  fillRoundedRect(ctx, x + 4, y + h - 11, w - 8, 7, 3);

  ctx.fillStyle = PLAYER_THEME.taillight;
  ctx.fillRect(x + 8, y + h - 8, 8, 3);
  ctx.fillRect(x + w - 16, y + h - 8, 8, 3);

  // 8. Front LED headlights
  ctx.fillStyle = PLAYER_THEME.headlight;
  fillRoundedRect(ctx, x + 7, y + 3, 8, 5, 2);
  fillRoundedRect(ctx, x + w - 15, y + 3, 8, 5, 2);

  ctx.restore();
}
