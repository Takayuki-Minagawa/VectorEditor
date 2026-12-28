/** Pure geometry for the navigator (minimap) panel. */

export interface NavRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface NavPoint {
  x: number;
  y: number;
}

/** Maps scene coordinates into the navigator's pixel box. */
export interface NavigatorFit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function isFiniteRect(rect: NavRect): boolean {
  return Number.isFinite(rect.left)
    && Number.isFinite(rect.top)
    && Number.isFinite(rect.width)
    && Number.isFinite(rect.height)
    && rect.width >= 0
    && rect.height >= 0;
}

/**
 * The scene area the navigator shows: the page or drawing area, grown to
 * include every listed object so content outside it can still be reached.
 * Non-finite rectangles are ignored.
 */
export function navigatorExtent(base: NavRect, objectBounds: readonly NavRect[] = []): NavRect {
  let left = base.left;
  let top = base.top;
  let right = base.left + base.width;
  let bottom = base.top + base.height;
  for (const rect of objectBounds) {
    if (!isFiniteRect(rect)) continue;
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.left + rect.width);
    bottom = Math.max(bottom, rect.top + rect.height);
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** Fits `extent` into a `width` × `height` box, centred, keeping its aspect. */
export function fitNavigator(
  extent: NavRect,
  width: number,
  height: number,
  padding = 4,
): NavigatorFit {
  const innerWidth = Math.max(1, width - padding * 2);
  const innerHeight = Math.max(1, height - padding * 2);
  const scale = extent.width > 0 && extent.height > 0
    ? Math.min(innerWidth / extent.width, innerHeight / extent.height)
    : 1;
  return {
    scale,
    offsetX: (width - extent.width * scale) / 2 - extent.left * scale,
    offsetY: (height - extent.height * scale) / 2 - extent.top * scale,
  };
}

export function sceneToNavigator(point: NavPoint, fit: NavigatorFit): NavPoint {
  return { x: point.x * fit.scale + fit.offsetX, y: point.y * fit.scale + fit.offsetY };
}

export function navigatorToScene(point: NavPoint, fit: NavigatorFit): NavPoint {
  return { x: (point.x - fit.offsetX) / fit.scale, y: (point.y - fit.offsetY) / fit.scale };
}

export function sceneRectToNavigator(rect: NavRect, fit: NavigatorFit): NavRect {
  return {
    left: rect.left * fit.scale + fit.offsetX,
    top: rect.top * fit.scale + fit.offsetY,
    width: rect.width * fit.scale,
    height: rect.height * fit.scale,
  };
}

export interface ViewportInput {
  /** Client rectangle of the scrolling/clipping wrapper. */
  wrapper: NavRect;
  /** Client rectangle of the Fabric canvas element. */
  canvas: NavRect;
  zoom: number;
  panX: number;
  panY: number;
}

/**
 * The part of the scene currently visible: the overlap of the wrapper and the
 * canvas element, mapped back through the viewport transform. This covers
 * both modes — a scrolled document-sized canvas (illustration) and a
 * wrapper-sized canvas with pan and zoom (CAD).
 */
export function visibleSceneRect(input: ViewportInput): NavRect | null {
  const { wrapper, canvas, zoom, panX, panY } = input;
  if (!(zoom > 0) || !Number.isFinite(zoom)) return null;
  const left = Math.max(wrapper.left, canvas.left);
  const top = Math.max(wrapper.top, canvas.top);
  const right = Math.min(wrapper.left + wrapper.width, canvas.left + canvas.width);
  const bottom = Math.min(wrapper.top + wrapper.height, canvas.top + canvas.height);
  if (right <= left || bottom <= top) return null;
  return {
    left: (left - canvas.left - panX) / zoom,
    top: (top - canvas.top - panY) / zoom,
    width: (right - left) / zoom,
    height: (bottom - top) / zoom,
  };
}

/** Pan offsets that place `point` at the centre of a `width` × `height` view. */
export function panToCenter(
  point: NavPoint,
  zoom: number,
  width: number,
  height: number,
): { panX: number; panY: number } {
  return { panX: width / 2 - point.x * zoom, panY: height / 2 - point.y * zoom };
}

/**
 * Scroll change that brings `point` to the centre of the wrapper when the
 * canvas element is scrolled inside it (illustration mode).
 */
export function scrollDeltaToCenter(
  point: NavPoint,
  input: ViewportInput,
): { dx: number; dy: number } {
  const { wrapper, canvas, zoom, panX, panY } = input;
  return {
    dx: canvas.left + point.x * zoom + panX - (wrapper.left + wrapper.width / 2),
    dy: canvas.top + point.y * zoom + panY - (wrapper.top + wrapper.height / 2),
  };
}

/**
 * Moves and shrinks a rectangle so that it lies inside `0..width × 0..height`,
 * keeping at least `minSize` of it visible at the nearest edge.
 */
export function clampRectToArea(rect: NavRect, width: number, height: number, minSize = 0): NavRect {
  const clampAxis = (start: number, size: number, limit: number) => {
    const from = Math.min(Math.max(start, 0), Math.max(0, limit - minSize));
    const to = Math.max(Math.min(start + size, limit), from + minSize);
    return { from, size: Math.min(to, limit) - from };
  };
  const x = clampAxis(rect.left, rect.width, width);
  const y = clampAxis(rect.top, rect.height, height);
  return { left: x.from, top: y.from, width: x.size, height: y.size };
}

/**
 * Scroll offset (one axis) that keeps the same page point at the centre of a
 * scrolling viewport when the page zoom changes. A page smaller than the
 * viewport is centred in it, so its middle is the point that is kept.
 */
export function scrollOffsetAfterZoom(
  scroll: number,
  viewportSize: number,
  pageSize: number,
  previousZoom: number,
  nextZoom: number,
): number {
  if (!(previousZoom > 0) || !(nextZoom > 0) || !(viewportSize > 0)) return scroll;
  const margin = (zoom: number) => Math.max(0, (viewportSize - pageSize * zoom) / 2);
  const centre = (scroll + viewportSize / 2 - margin(previousZoom)) / previousZoom;
  return Math.max(0, centre * nextZoom + margin(nextZoom) - viewportSize / 2);
}
