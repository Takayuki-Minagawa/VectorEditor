import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fabric from 'fabric';
import { useI18n } from '../i18n/useI18n';
import { useEditorStore } from '../store/useEditorStore';
import { useUiStore } from '../store/useUiStore';
import type { CanvasViewportSnapshot } from '../hooks/useCadViewport';
import Navigator from './Navigator';

const viewport: CanvasViewportSnapshot = {
  zoom: 1, panX: 0, panY: 0, width: 1000, height: 500, revision: 0,
};

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left, top, width, height, x: left, y: top, right: left + width, bottom: top + height,
    toJSON: () => ({}),
  };
}

describe('Navigator', () => {
  let canvas: fabric.Canvas;
  let wrapper: HTMLDivElement;

  beforeEach(() => {
    localStorage.clear();
    useI18n.getState().setLang('en');
    canvas = new fabric.Canvas(document.createElement('canvas'), { width: 1000, height: 500 });
    wrapper = document.createElement('div');
    document.body.append(wrapper);
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1000, 500));
    vi.spyOn(canvas.lowerCanvasEl, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1000, 500));
    useUiStore.setState({ navigatorOpen: true });
    useEditorStore.setState({ cadWidth: 800, cadHeight: 600, canvasWidth: 800, canvasHeight: 600 });
  });

  afterEach(() => {
    useEditorStore.setState({ drawingMode: 'illustration' });
    wrapper.remove();
    void canvas.dispose();
    vi.restoreAllMocks();
  });

  function renderNavigator(onViewportChange = vi.fn()) {
    render(
      <Navigator
        canvas={canvas}
        wrapper={wrapper}
        viewport={viewport}
        onViewportChange={onViewportChange}
      />,
    );
    const map = screen.getByRole('application');
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 200, 140));
    return { map, onViewportChange };
  }

  it('centres the CAD view on the clicked overview point and follows a drag', () => {
    useEditorStore.setState({ drawingMode: 'cad' });
    canvas.setViewportTransform([2, 0, 0, 2, 0, 0]);
    const { map, onViewportChange } = renderNavigator();

    // The 800×600 drawing fits the 200×140 map at scale 0.22, centred, so the
    // map centre (100, 70) is the drawing centre (400, 300).
    fireEvent.pointerDown(map, { button: 0, clientX: 100, clientY: 70, pointerId: 1 });
    let transform = canvas.viewportTransform;
    expect(transform[0]).toBe(2);
    expect(400 * 2 + transform[4]).toBeCloseTo(500);
    expect(300 * 2 + transform[5]).toBeCloseTo(250);
    expect(onViewportChange).toHaveBeenCalledTimes(1);

    fireEvent.pointerMove(map, { clientX: 122, clientY: 70, pointerId: 1 });
    transform = canvas.viewportTransform;
    expect(500 * 2 + transform[4]).toBeCloseTo(500);
    fireEvent.pointerUp(map, { pointerId: 1 });
    fireEvent.pointerMove(map, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(500 * 2 + canvas.viewportTransform[4]).toBeCloseTo(500);
    expect(onViewportChange).toHaveBeenCalledTimes(2);
  });

  it('scrolls the wrapper in illustration mode and ignores other buttons', () => {
    canvas.setViewportTransform([2, 0, 0, 2, 0, 0]);
    vi.spyOn(canvas.lowerCanvasEl, 'getBoundingClientRect').mockReturnValue(rect(-300, 0, 1600, 1200));
    const scrollBy = vi.fn();
    wrapper.scrollBy = scrollBy;
    const { map, onViewportChange } = renderNavigator();

    fireEvent.pointerDown(map, { button: 2, clientX: 100, clientY: 70, pointerId: 1 });
    expect(scrollBy).not.toHaveBeenCalled();

    fireEvent.pointerDown(map, { button: 0, clientX: 100, clientY: 70, pointerId: 1 });
    // Page centre (400, 300) is at client (500, 600); the wrapper centre is (500, 250).
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy.mock.calls[0][0]).toBeCloseTo(0);
    expect(scrollBy.mock.calls[0][1]).toBeCloseTo(350);
    expect(canvas.viewportTransform[4]).toBe(0);
    expect(onViewportChange).not.toHaveBeenCalled();
  });

  it('draws off-screen objects without building their Fabric caches', () => {
    useEditorStore.setState({ drawingMode: 'cad' });
    canvas.setViewportTransform([20, 0, 0, 20, 0, 0]);
    const far = new fabric.Rect({
      left: 400, top: 300, originX: 'center', originY: 'center', width: 400, height: 300,
      fill: '#ff0000', strokeWidth: 0,
      shadow: new fabric.Shadow({ color: '#000000', offsetX: 5, offsetY: 5, blur: 0 }),
    });
    const grouped = new fabric.Group([
      new fabric.Rect({ left: 0, top: 0, width: 40, height: 40, fill: '#00ff00', strokeWidth: 0 }),
    ], { left: 700, top: 500 });
    const helper = new fabric.Rect({
      left: 5000, top: 5000, width: 10, height: 10, excludeFromExport: true,
    });
    canvas.add(far, grouped, helper);
    canvas.renderAll();
    const cached = (object: fabric.FabricObject) =>
      Boolean((object as unknown as { _cacheCanvas?: unknown })._cacheCanvas);
    expect(cached(far)).toBe(false);

    const { map } = renderNavigator();
    expect(cached(far)).toBe(false);
    expect(cached(grouped)).toBe(false);
    expect(cached(grouped.getObjects()[0])).toBe(false);
    expect(canvas.skipOffscreen).toBe(true);

    // The helper is ignored, so the 800×600 drawing still fits at 0.22 and its
    // centre is the map centre, covered by the red rectangle.
    const ctx = (map as HTMLCanvasElement).getContext('2d')!;
    const ratio = (map as HTMLCanvasElement).width / 200;
    const pixel = ctx.getImageData(Math.round(100 * ratio), Math.round(70 * ratio), 1, 1).data;
    expect([pixel[0], pixel[1], pixel[2]]).toEqual([255, 0, 0]);
    // Left of the rectangle only the white drawing area shows: no shadow blob.
    const beside = ctx.getImageData(Math.round(40 * ratio), Math.round(70 * ratio), 1, 1).data;
    expect([beside[0], beside[1], beside[2]]).toEqual([255, 255, 255]);
  });

  it('keeps the view outline inside the map when the view is far away', () => {
    useEditorStore.setState({ drawingMode: 'cad' });
    canvas.setViewportTransform([1, 0, 0, 1, -50000, -50000]);
    const { map } = renderNavigator();
    const ctx = (map as HTMLCanvasElement).getContext('2d')!;
    const ratio = (map as HTMLCanvasElement).width / 200;
    const corner = ctx.getImageData(Math.round(198.5 * ratio), Math.round(138.5 * ratio), 1, 1).data;
    expect(corner[3]).toBeGreaterThan(0);
    expect(corner[2]).toBeGreaterThan(corner[0]);
  });

  it('steps the CAD view with the arrow keys without reaching the editor shortcuts', () => {
    useEditorStore.setState({ drawingMode: 'cad' });
    canvas.setViewportTransform([2, 0, 0, 2, 0, 0]);
    const windowKeys = vi.fn();
    window.addEventListener('keydown', windowKeys);
    const { map, onViewportChange } = renderNavigator();

    // 1000×500 at zoom 2 shows 500×250 scene units centred on (250, 125).
    fireEvent.keyDown(map, { key: 'ArrowRight' });
    expect(300 * 2 + canvas.viewportTransform[4]).toBeCloseTo(500);
    expect(125 * 2 + canvas.viewportTransform[5]).toBeCloseTo(250);
    fireEvent.keyDown(map, { key: 'ArrowDown', shiftKey: true });
    expect(250 * 2 + canvas.viewportTransform[5]).toBeCloseTo(250);
    expect(onViewportChange).toHaveBeenCalledTimes(2);
    expect(windowKeys).not.toHaveBeenCalled();

    // Other keys are left to the editor.
    fireEvent.keyDown(map, { key: 'a' });
    expect(windowKeys).toHaveBeenCalledTimes(1);
    expect(onViewportChange).toHaveBeenCalledTimes(2);
    window.removeEventListener('keydown', windowKeys);
  });

  it('keeps modified arrow keys away from the editor without moving the view', () => {
    useEditorStore.setState({ drawingMode: 'cad' });
    const windowKeys = vi.fn();
    window.addEventListener('keydown', windowKeys);
    const { map, onViewportChange } = renderNavigator();
    fireEvent.keyDown(map, { key: 'ArrowRight', ctrlKey: true });
    fireEvent.keyDown(map, { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(map, { key: 'ArrowDown', metaKey: true });
    expect(windowKeys).not.toHaveBeenCalled();
    expect(onViewportChange).not.toHaveBeenCalled();
    window.removeEventListener('keydown', windowKeys);
  });

  it('ignores rulers that a scrolled illustration has moved out of view', () => {
    canvas.setViewportTransform([2, 0, 0, 2, 0, 0]);
    vi.spyOn(canvas.lowerCanvasEl, 'getBoundingClientRect').mockReturnValue(rect(-300, -200, 1600, 1200));
    Object.defineProperty(wrapper, 'scrollLeft', { value: 300, configurable: true });
    Object.defineProperty(wrapper, 'scrollTop', { value: 8, configurable: true });
    const scrollBy = vi.fn();
    wrapper.scrollBy = scrollBy;
    render(
      <Navigator
        canvas={canvas}
        wrapper={wrapper}
        viewport={viewport}
        onViewportChange={vi.fn()}
        rulerInset={20}
      />,
    );
    const map = screen.getByRole('application');
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 200, 140));
    fireEvent.pointerDown(map, { button: 0, clientX: 100, clientY: 70, pointerId: 1 });
    // Page centre (400, 300) is at client (500, 400). Horizontally the ruler
    // is gone, so the view centre is 500; vertically 12px of it remain, so
    // the free area is 488px high and its centre is 12 + 244 = 256.
    expect(scrollBy.mock.calls[0][0]).toBeCloseTo(0);
    expect(scrollBy.mock.calls[0][1]).toBeCloseTo(144);
  });

  it('measures and centres the view beside the rulers', () => {
    useEditorStore.setState({ drawingMode: 'cad' });
    canvas.setViewportTransform([2, 0, 0, 2, 0, 0]);
    render(
      <Navigator
        canvas={canvas}
        wrapper={wrapper}
        viewport={viewport}
        onViewportChange={vi.fn()}
        rulerInset={20}
      />,
    );
    const map = screen.getByRole('application');
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 200, 140));
    fireEvent.pointerDown(map, { button: 0, clientX: 100, clientY: 70, pointerId: 1 });
    // The free area is 980×480 starting at (20, 20), so its centre is (510, 260).
    expect(400 * 2 + canvas.viewportTransform[4]).toBeCloseTo(510);
    expect(300 * 2 + canvas.viewportTransform[5]).toBeCloseTo(260);
  });

  it('repaints without redrawing the scene while only the view moves', () => {
    vi.useFakeTimers();
    try {
      useEditorStore.setState({ drawingMode: 'cad' });
      const shape = new fabric.Rect({ left: 100, top: 100, width: 50, height: 50, strokeWidth: 0 });
      canvas.add(shape);
      canvas.renderAll();
      renderNavigator();
      vi.advanceTimersByTime(2000);
      const drawObject = vi.spyOn(shape, 'drawObject');

      // Panning moves only the outline: the scene layer is not redrawn.
      canvas.setViewportTransform([1, 0, 0, 1, -30, 0]);
      canvas.renderAll();
      canvas.setViewportTransform([1, 0, 0, 1, -60, 0]);
      canvas.renderAll();
      vi.advanceTimersByTime(2000);
      expect(drawObject).not.toHaveBeenCalled();

      // A change of the scene itself is redrawn after the short delay.
      shape.set({ left: 300 });
      canvas.renderAll();
      vi.advanceTimersByTime(100);
      expect(drawObject).toHaveBeenCalledTimes(1);

      // A render that changes both the view and the objects (document load,
      // undo) still redraws the scene.
      canvas.add(new fabric.Rect({ left: 0, top: 0, width: 10, height: 10, strokeWidth: 0 }));
      canvas.setViewportTransform([1, 0, 0, 1, -90, 0]);
      canvas.renderAll();
      vi.advanceTimersByTime(100);
      expect(drawObject).toHaveBeenCalledTimes(2);
      shape.fire('moving', {} as never);
      canvas.fire('object:moving', { target: shape } as never);
      canvas.setViewportTransform([1, 0, 0, 1, -120, 0]);
      canvas.renderAll();
      vi.advanceTimersByTime(100);
      expect(drawObject).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes from its header button and remembers the choice', () => {
    renderNavigator();
    fireEvent.click(screen.getByRole('button', { name: 'Close navigator' }));
    expect(useUiStore.getState().navigatorOpen).toBe(false);
    expect(JSON.parse(localStorage.getItem('vectoreditor-layout-v1')!).navigatorOpen).toBe(false);
    useUiStore.getState().toggleNavigator();
    expect(JSON.parse(localStorage.getItem('vectoreditor-layout-v1')!)).toEqual({
      leftPanelOpen: true,
      rightPanelOpen: true,
      navigatorOpen: true,
    });
  });
});
