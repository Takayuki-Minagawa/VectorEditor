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
    const map = screen.getByRole('img');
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
