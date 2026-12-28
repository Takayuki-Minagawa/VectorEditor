import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type * as fabric from 'fabric';
import type { CanvasViewportSnapshot } from '../hooks/useCadViewport';
import { useI18n } from '../i18n/useI18n';
import { useEditorStore } from '../store/useEditorStore';
import { useUiStore } from '../store/useUiStore';
import {
  clampRectToArea,
  fitNavigator,
  navigatorExtent,
  navigatorToScene,
  panToCenter,
  sceneRectToNavigator,
  scrollDeltaToCenter,
  visibleSceneRect,
  type NavigatorFit,
  type NavRect,
  type ViewportInput,
} from '../utils/navigatorGeometry';

const WIDTH = 200;
const HEIGHT = 140;
const REDRAW_DELAY_MS = 80;
/** Above this count objects are drawn as boxes to keep redraws cheap. */
const MAX_DETAILED_OBJECTS = 400;
/** Smallest size of the view outline, so it never disappears. */
const MIN_VIEW_BOX = 3;

/** Returns the off-screen scene layer at the size the pixel ratio needs. */
function sizedLayer(existing: HTMLCanvasElement | null, ratio: number): HTMLCanvasElement {
  const layer = existing ?? document.createElement('canvas');
  const width = Math.round(WIDTH * ratio);
  if (layer.width !== width) {
    layer.width = width;
    layer.height = Math.round(HEIGHT * ratio);
  }
  return layer;
}

/**
 * Draws an object straight onto the overview, in scene coordinates.
 *
 * `object.render()` is avoided on purpose: it would build Fabric's per-object
 * cache bitmap (sized for the main canvas zoom) for every object outside the
 * main viewport, and scale shadows by the main viewport transform. Returns
 * false when the object cannot be drawn this way and needs a placeholder.
 */
function drawObjectUncached(ctx: CanvasRenderingContext2D, object: fabric.FabricObject): boolean {
  if (object.isNotVisible()) return true;
  if (object.clipPath) return false;
  const children = (object as { _objects?: fabric.FabricObject[] })._objects;
  if (Array.isArray(children)) {
    // Outside a group render pass each child resolves its full scene
    // transform and opacity, so the children are drawn one by one.
    return children.every((child) => drawObjectUncached(ctx, child));
  }
  ctx.save();
  try {
    object.transform(ctx);
    ctx.globalAlpha *= object.getObjectOpacity();
    object.drawObject(ctx, false, {} as Parameters<fabric.FabricObject['drawObject']>[2]);
  } finally {
    ctx.restore();
  }
  return true;
}

interface NavigatorProps {
  canvas: fabric.Canvas | null;
  wrapper: HTMLDivElement | null;
  /** Changes whenever the main viewport pans, zooms or resizes. */
  viewport: CanvasViewportSnapshot;
  onViewportChange: () => void;
}

function clientRect(element: Element): NavRect {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function viewportInput(canvas: fabric.Canvas, wrapper: HTMLElement): ViewportInput {
  const transform = canvas.viewportTransform;
  return {
    wrapper: clientRect(wrapper),
    canvas: clientRect(canvas.lowerCanvasEl),
    zoom: canvas.getZoom(),
    panX: transform?.[4] ?? 0,
    panY: transform?.[5] ?? 0,
  };
}

/**
 * Overview of the whole page or drawing with the visible region outlined.
 * Clicking or dragging in it moves the main view.
 */
export default function Navigator({ canvas, wrapper, viewport, onViewportChange }: NavigatorProps) {
  const t = useI18n((s) => s.t);
  const drawingMode = useEditorStore((s) => s.drawingMode);
  const canvasWidth = useEditorStore((s) => s.canvasWidth);
  const canvasHeight = useEditorStore((s) => s.canvasHeight);
  const cadWidth = useEditorStore((s) => s.cadWidth);
  const cadHeight = useEditorStore((s) => s.cadHeight);
  const backgroundColor = useEditorStore((s) => s.backgroundColor);
  const setNavigatorOpen = useUiStore((s) => s.setNavigatorOpen);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const fitRef = useRef<NavigatorFit | null>(null);
  /** Off-screen copy of the scene, so moving the view repaints cheaply. */
  const layerRef = useRef<HTMLCanvasElement | null>(null);
  const dragging = useRef(false);
  const isCad = drawingMode === 'cad';

  const paint = useCallback(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    const fit = fitRef.current;
    if (!map || !layer || !fit || !canvas || !wrapper || !canvas.lowerCanvasEl) return;
    const ctx = map.getContext('2d');
    if (!ctx) return;
    if (map.width !== layer.width || map.height !== layer.height) {
      map.width = layer.width;
      map.height = layer.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, map.width, map.height);
    if (layer.width > 0 && layer.height > 0) ctx.drawImage(layer, 0, 0);

    const visible = visibleSceneRect(viewportInput(canvas, wrapper));
    if (!visible) return;
    const ratio = map.width / WIDTH;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Kept inside the map so a view panned beyond the overview stays marked.
    const box = clampRectToArea(sceneRectToNavigator(visible, fit), WIDTH, HEIGHT, MIN_VIEW_BOX);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.12)';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    ctx.fillRect(box.left, box.top, box.width, box.height);
    ctx.strokeRect(box.left, box.top, box.width, box.height);
  }, [canvas, wrapper]);

  /** Renders the scene into the off-screen layer, then repaints the map. */
  const draw = useCallback(() => {
    if (!canvas || !wrapper || !canvas.lowerCanvasEl) return;
    const ratio = window.devicePixelRatio || 1;
    const layer = sizedLayer(layerRef.current, ratio);
    layerRef.current = layer;
    const ctx = layer.getContext('2d');
    if (!ctx) return;

    const base: NavRect = isCad
      ? { left: 0, top: 0, width: cadWidth, height: cadHeight }
      : { left: 0, top: 0, width: canvasWidth, height: canvasHeight };
    const objects = canvas.getObjects().filter(
      (object) => object.visible !== false && !object.excludeFromExport,
    );
    const bounds = objects.map((object) => object.getBoundingRect());
    // An illustration cannot scroll beyond its page, so only CAD grows the
    // overview to reach objects outside the drawing area.
    const extent = navigatorExtent(base, isCad ? bounds : []);
    const fit = fitNavigator(extent, WIDTH, HEIGHT);
    fitRef.current = fit;

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);

    const page = sceneRectToNavigator(base, fit);
    ctx.fillStyle = isCad ? '#ffffff' : backgroundColor || '#ffffff';
    ctx.fillRect(page.left, page.top, page.width, page.height);
    ctx.strokeStyle = '#b0b0b0';
    ctx.lineWidth = 1;
    ctx.strokeRect(page.left + 0.5, page.top + 0.5, page.width - 1, page.height - 1);

    const drawBox = (rect: NavRect) => {
      const box = sceneRectToNavigator(rect, fit);
      ctx.fillStyle = 'rgba(31, 78, 121, 0.35)';
      ctx.fillRect(box.left, box.top, Math.max(1, box.width), Math.max(1, box.height));
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, HEIGHT);
    ctx.clip();
    const detailed = objects.length <= MAX_DETAILED_OBJECTS;
    objects.forEach((object, index) => {
      if (detailed) {
        ctx.save();
        ctx.transform(fit.scale, 0, 0, fit.scale, fit.offsetX, fit.offsetY);
        const drawn = drawObjectUncached(ctx, object);
        ctx.restore();
        if (drawn) return;
      }
      drawBox(bounds[index]);
    });
    ctx.restore();
    paint();
  }, [backgroundColor, cadHeight, cadWidth, canvas, canvasHeight, canvasWidth, isCad, paint, wrapper]);

  // Redraws are coalesced: the main canvas renders far more often (every
  // pointer move while dragging) than the overview needs to follow.
  const timer = useRef<number | null>(null);
  const scheduleDraw = useCallback(() => {
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      draw();
    }, REDRAW_DELAY_MS);
  }, [draw]);

  useEffect(() => {
    draw();
    if (!canvas || !wrapper) return undefined;
    const dispose = canvas.on('after:render', scheduleDraw);
    wrapper.addEventListener('scroll', scheduleDraw, { passive: true });
    window.addEventListener('resize', scheduleDraw);
    // Side panels and the header resize the wrapper without a window resize.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleDraw);
    observer?.observe(wrapper);
    if (canvas.lowerCanvasEl) observer?.observe(canvas.lowerCanvasEl);
    return () => {
      dispose();
      observer?.disconnect();
      wrapper.removeEventListener('scroll', scheduleDraw);
      window.removeEventListener('resize', scheduleDraw);
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [canvas, draw, scheduleDraw, wrapper]);

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw, viewport]);

  const moveTo = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const fit = fitRef.current;
    if (!fit || !canvas || !wrapper || !canvas.lowerCanvasEl) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = navigatorToScene(
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      fit,
    );
    if (isCad) {
      const zoom = canvas.getZoom();
      const { panX, panY } = panToCenter(point, zoom, canvas.width ?? 0, canvas.height ?? 0);
      canvas.setViewportTransform([zoom, 0, 0, zoom, panX, panY]);
      canvas.requestRenderAll();
      onViewportChange();
    } else {
      const { dx, dy } = scrollDeltaToCenter(point, viewportInput(canvas, wrapper));
      wrapper.scrollBy(dx, dy);
    }
    // Only the view outline moves; the scene layer follows on the next
    // coalesced redraw.
    paint();
  };

  const endDrag = () => {
    dragging.current = false;
  };

  return (
    <div className="navigator" role="region" aria-label={t('navigator')}>
      <div className="navigator-header">
        <span>{t('navigator')}</span>
        <button
          type="button"
          className="navigator-close"
          onClick={() => setNavigatorOpen(false)}
          aria-label={t('navigatorClose')}
          title={t('navigatorClose')}
        >
          ×
        </button>
      </div>
      <canvas
        ref={mapRef}
        className="navigator-map"
        style={{ width: WIDTH, height: HEIGHT }}
        role="img"
        aria-label={t('navigatorMapLabel')}
        // Keeps keyboard focus (e.g. text being edited) on the main canvas.
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          dragging.current = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          moveTo(event);
        }}
        onPointerMove={(event) => {
          if (dragging.current) moveTo(event);
        }}
        onPointerUp={(event) => {
          if (event.button !== 0) return;
          endDrag();
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        }}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      />
    </div>
  );
}
