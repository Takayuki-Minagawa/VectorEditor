import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type * as fabric from 'fabric';
import type { CanvasViewportSnapshot } from '../hooks/useCadViewport';
import { useI18n } from '../i18n/useI18n';
import { useEditorStore } from '../store/useEditorStore';
import { useUiStore } from '../store/useUiStore';
import {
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
  const dragging = useRef(false);
  const isCad = drawingMode === 'cad';

  const draw = useCallback(() => {
    const map = mapRef.current;
    if (!map || !canvas || !wrapper || !canvas.lowerCanvasEl) return;
    const ctx = map.getContext('2d');
    if (!ctx) return;

    const base: NavRect = isCad
      ? { left: 0, top: 0, width: cadWidth, height: cadHeight }
      : { left: 0, top: 0, width: canvasWidth, height: canvasHeight };
    const objects = canvas.getObjects().filter((object) => object.visible !== false);
    const bounds = objects.map((object) => object.getBoundingRect());
    // An illustration cannot scroll beyond its page, so only CAD grows the
    // overview to reach objects outside the drawing area.
    const extent = navigatorExtent(base, isCad ? bounds : []);
    const fit = fitNavigator(extent, WIDTH, HEIGHT);
    fitRef.current = fit;

    const ratio = window.devicePixelRatio || 1;
    if (map.width !== Math.round(WIDTH * ratio)) {
      map.width = Math.round(WIDTH * ratio);
      map.height = Math.round(HEIGHT * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);

    const page = sceneRectToNavigator(base, fit);
    ctx.fillStyle = isCad ? '#ffffff' : backgroundColor || '#ffffff';
    ctx.fillRect(page.left, page.top, page.width, page.height);
    ctx.strokeStyle = '#b0b0b0';
    ctx.lineWidth = 1;
    ctx.strokeRect(page.left + 0.5, page.top + 0.5, page.width - 1, page.height - 1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, HEIGHT);
    ctx.clip();
    if (objects.length <= MAX_DETAILED_OBJECTS) {
      ctx.transform(fit.scale, 0, 0, fit.scale, fit.offsetX, fit.offsetY);
      // Objects outside the main viewport must still appear in the overview.
      const skipOffscreen = canvas.skipOffscreen;
      canvas.skipOffscreen = false;
      try {
        objects.forEach((object) => object.render(ctx));
      } finally {
        canvas.skipOffscreen = skipOffscreen;
      }
    } else {
      ctx.fillStyle = 'rgba(31, 78, 121, 0.35)';
      bounds.forEach((rect) => {
        const box = sceneRectToNavigator(rect, fit);
        ctx.fillRect(box.left, box.top, Math.max(1, box.width), Math.max(1, box.height));
      });
    }
    ctx.restore();

    const visible = visibleSceneRect(viewportInput(canvas, wrapper));
    if (visible) {
      const box = sceneRectToNavigator(visible, fit);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.12)';
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.5;
      ctx.fillRect(box.left, box.top, box.width, box.height);
      ctx.strokeRect(box.left, box.top, box.width, box.height);
    }
  }, [backgroundColor, cadHeight, cadWidth, canvas, canvasHeight, canvasWidth, isCad, wrapper]);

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
    return () => {
      dispose();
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
    if (!fit || !canvas || !wrapper) return;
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
    draw();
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
          dragging.current = false;
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      />
    </div>
  );
}
