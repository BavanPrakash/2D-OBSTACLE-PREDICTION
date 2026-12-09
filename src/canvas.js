export const CANVAS_WIDTH = 480;
export const CANVAS_HEIGHT = 640;
export const LANE_COUNT = 3;

export const TRACK_THEME = {
  environmentBg: "#090d16",
  shoulderBg: "#0f1626",
  roadSurface: "#161f33",
  borderGlow: "#00e5ff",
  laneDivider: "#5b709c",
  warningAccent: "#ffbe0b",
  hazardContrast: "#ff3366",
};

/**
 * Configures the HTML5 Canvas dimensions and retrieves its 2D rendering context.
 * @param {HTMLCanvasElement|object} canvas Target canvas element.
 * @param {number} [width=CANVAS_WIDTH] Canvas logical width.
 * @param {number} [height=CANVAS_HEIGHT] Canvas logical height.
 * @returns {{ canvas: object, ctx: object, width: number, height: number }}
 */
export function setupCanvas(canvas, width = CANVAS_WIDTH, height = CANVAS_HEIGHT) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new Error("A valid HTML5 Canvas element is required to initialize the game.");
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to acquire 2D rendering context from canvas.");
  }

  canvas.width = width;
  canvas.height = height;

  return { canvas, ctx, width, height };
}

/**
 * Renders the static Phase 1 three-lane racing track foundation.
 * @param {CanvasRenderingContext2D|object} ctx 2D canvas context.
 * @param {number} [width=CANVAS_WIDTH] Canvas width.
 * @param {number} [height=CANVAS_HEIGHT] Canvas height.
 */
export function renderInitialTrack(ctx, width = CANVAS_WIDTH, height = CANVAS_HEIGHT) {
  const trackPadding = 48;
  const trackX = trackPadding;
  const trackWidth = width - trackPadding * 2;
  const laneWidth = trackWidth / LANE_COUNT;

  ctx.save();

  ctx.clearRect(0, 0, width, height);

  // Dark racing environment backdrop
  ctx.fillStyle = TRACK_THEME.environmentBg;
  ctx.fillRect(0, 0, width, height);

  // Road surface
  ctx.fillStyle = TRACK_THEME.roadSurface;
  ctx.fillRect(trackX, 0, trackWidth, height);

  // Outer neon track borders
  ctx.strokeStyle = TRACK_THEME.borderGlow;
  ctx.lineWidth = 3;
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(trackX, 0);
  ctx.lineTo(trackX, height);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(trackX + trackWidth, 0);
  ctx.lineTo(trackX + trackWidth, height);
  ctx.stroke();

  // Three-lane road dividers
  ctx.strokeStyle = TRACK_THEME.laneDivider;
  ctx.lineWidth = 2;
  ctx.setLineDash([22, 18]);

  for (let laneIndex = 1; laneIndex < LANE_COUNT; laneIndex += 1) {
    const dividerX = trackX + laneIndex * laneWidth;
    ctx.beginPath();
    ctx.moveTo(dividerX, 0);
    ctx.lineTo(dividerX, height);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Computes responsive CSS width and height that fit within the available area
 * while strictly preserving the logical canvas aspect ratio.
 * @param {number} availableWidth Available container width in CSS pixels.
 * @param {number} availableHeight Available container height in CSS pixels.
 * @param {number} [baseWidth=CANVAS_WIDTH] Logical base width.
 * @param {number} [baseHeight=CANVAS_HEIGHT] Logical base height.
 * @returns {{ cssWidth: number, cssHeight: number, scale: number }}
 */
export function calculateResponsiveDimensions(
  availableWidth,
  availableHeight,
  baseWidth = CANVAS_WIDTH,
  baseHeight = CANVAS_HEIGHT
) {
  const safeWidth = Math.max(1, Number.isFinite(availableWidth) ? availableWidth : baseWidth);
  const safeHeight = Math.max(1, Number.isFinite(availableHeight) ? availableHeight : baseHeight);
  const scale = Math.min(safeWidth / baseWidth, safeHeight / baseHeight);

  return {
    cssWidth: Math.round(baseWidth * scale),
    cssHeight: Math.round(baseHeight * scale),
    scale,
  };
}

/**
 * Computes device breakpoint profile and distortion-free canvas bounds
 * so the track and touch controls stay cleanly visible on phones, tablets, and desktops.
 * @param {number} viewportWidth Viewport innerWidth in CSS px.
 * @param {number} viewportHeight Viewport innerHeight in CSS px.
 * @param {number} [stageWidth=0] Measured container width in CSS px.
 * @param {number} [baseWidth=CANVAS_WIDTH] Logical canvas width.
 * @param {number} [baseHeight=CANVAS_HEIGHT] Logical canvas height.
 * @returns {{ deviceType: "mobile"|"tablet"|"desktop", availableWidth: number, availableHeight: number, dimensions: { cssWidth: number, cssHeight: number, scale: number } }}
 */
export function getViewportLayoutProfile(
  viewportWidth,
  viewportHeight,
  stageWidth = 0,
  baseWidth = CANVAS_WIDTH,
  baseHeight = CANVAS_HEIGHT
) {
  const vw = Math.max(240, Number.isFinite(viewportWidth) ? viewportWidth : baseWidth);
  const vh = Math.max(240, Number.isFinite(viewportHeight) ? viewportHeight : baseHeight);

  const deviceType = vw < 600 ? "mobile" : vw < 1024 ? "tablet" : "desktop";

  let reservedVerticalPx;
  if (vh < 520) {
    reservedVerticalPx = Math.min(175, Math.round(vh * 0.4));
  } else if (deviceType === "mobile") {
    reservedVerticalPx = Math.min(255, Math.round(vh * 0.38));
  } else if (deviceType === "tablet") {
    reservedVerticalPx = 230;
  } else {
    reservedVerticalPx = 215;
  }

  const maxStageWidth =
    stageWidth && Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : vw - 36;
  const availableWidth = Math.max(120, Math.min(baseWidth, maxStageWidth, vw - 24));
  const availableHeight = Math.min(vh, Math.max(180, vh - reservedVerticalPx));

  return {
    deviceType,
    availableWidth,
    availableHeight,
    dimensions: calculateResponsiveDimensions(
      availableWidth,
      availableHeight,
      baseWidth,
      baseHeight
    ),
  };
}

/**
 * Resizes the canvas CSS box and backing pixel buffer for crisp, distortion-free rendering.
 * @param {HTMLCanvasElement|object} canvas Target canvas element.
 * @param {CanvasRenderingContext2D|object} ctx 2D rendering context.
 * @param {number} availableWidth Available width in CSS pixels.
 * @param {number} availableHeight Available height in CSS pixels.
 * @param {number} [dpr=1] Device pixel ratio.
 * @param {number} [baseWidth=CANVAS_WIDTH] Logical coordinate width.
 * @param {number} [baseHeight=CANVAS_HEIGHT] Logical coordinate height.
 * @returns {{ cssWidth: number, cssHeight: number, pixelWidth: number, pixelHeight: number, dpr: number }}
 */
export function resizeCanvas(
  canvas,
  ctx,
  availableWidth,
  availableHeight,
  dpr = 1,
  baseWidth = CANVAS_WIDTH,
  baseHeight = CANVAS_HEIGHT
) {
  if (!canvas) {
    throw new Error("A valid canvas element is required to resize.");
  }

  const safeDpr = Math.max(1, Number.isFinite(dpr) ? dpr : 1);
  const { cssWidth, cssHeight } = calculateResponsiveDimensions(
    availableWidth,
    availableHeight,
    baseWidth,
    baseHeight
  );

  const pixelWidth = Math.round(cssWidth * safeDpr);
  const pixelHeight = Math.round(cssHeight * safeDpr);

  if (canvas.style) {
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
  }

  canvas.width = pixelWidth;
  canvas.height = pixelHeight;

  if (ctx && typeof ctx.setTransform === "function") {
    ctx.setTransform(pixelWidth / baseWidth, 0, 0, pixelHeight / baseHeight, 0, 0);
  }

  return { cssWidth, cssHeight, pixelWidth, pixelHeight, dpr: safeDpr };
}
