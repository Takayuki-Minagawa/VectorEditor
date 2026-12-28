import { describe, expect, it } from 'vitest';
import {
  clampRectToArea,
  fitNavigator,
  navigatorExtent,
  navigatorToScene,
  insetLeftTop,
  navigatorRedrawDelay,
  panToViewCenter,
  steppedViewCenter,
  sceneRectToNavigator,
  sceneToNavigator,
  scrollDeltaToCenter,
  scrollOffsetAfterZoom,
  visibleSceneRect,
} from './navigatorGeometry';

const page = { left: 0, top: 0, width: 800, height: 600 };

describe('navigatorExtent', () => {
  it('is the base area when no object lies outside it', () => {
    expect(navigatorExtent(page)).toEqual(page);
    expect(navigatorExtent(page, [{ left: 10, top: 10, width: 50, height: 50 }])).toEqual(page);
  });

  it('grows to include outlying objects and ignores non-finite bounds', () => {
    expect(navigatorExtent(page, [
      { left: -100, top: 50, width: 40, height: 40 },
      { left: 1000, top: 500, width: 200, height: 300 },
      { left: Number.NaN, top: 0, width: 10, height: 10 },
      { left: 0, top: 0, width: Number.POSITIVE_INFINITY, height: 10 },
    ])).toEqual({ left: -100, top: 0, width: 1300, height: 800 });
  });
});

describe('fitNavigator', () => {
  it('fits and centres the extent, keeping its aspect ratio', () => {
    const fit = fitNavigator(page, 200, 140, 0);
    expect(fit.scale).toBeCloseTo(140 / 600);
    const box = sceneRectToNavigator(page, fit);
    expect(box.top).toBeCloseTo(0);
    expect(box.height).toBeCloseTo(140);
    expect(box.left).toBeCloseTo((200 - box.width) / 2);
  });

  it('round-trips points, including extents with a negative origin', () => {
    const extent = { left: -100, top: -50, width: 1300, height: 800 };
    const fit = fitNavigator(extent, 200, 140);
    const corner = sceneToNavigator({ x: -100, y: -50 }, fit);
    expect(corner.x).toBeGreaterThanOrEqual(4 - 1e-9);
    expect(corner.y).toBeGreaterThanOrEqual(4 - 1e-9);
    const point = { x: 345.6, y: -12.3 };
    const back = navigatorToScene(sceneToNavigator(point, fit), fit);
    expect(back.x).toBeCloseTo(point.x);
    expect(back.y).toBeCloseTo(point.y);
  });

  it('does not divide by zero for a degenerate extent', () => {
    const fit = fitNavigator({ left: 0, top: 0, width: 0, height: 0 }, 200, 140);
    expect(fit.scale).toBe(1);
    expect(Number.isFinite(fit.offsetX)).toBe(true);
  });
});

describe('visibleSceneRect', () => {
  it('maps a panned and zoomed CAD viewport back to the scene', () => {
    const rect = { left: 100, top: 50, width: 1000, height: 500 };
    expect(visibleSceneRect({ wrapper: rect, canvas: rect, zoom: 2, panX: 100, panY: -200 }))
      .toEqual({ left: -50, top: 100, width: 500, height: 250 });
  });

  it('uses the scrolled overlap of wrapper and canvas for illustration pages', () => {
    // A 1600×1200 canvas element (800×600 at 200%) scrolled by (300, 100).
    expect(visibleSceneRect({
      wrapper: { left: 0, top: 0, width: 1000, height: 600 },
      canvas: { left: -300, top: -100, width: 1600, height: 1200 },
      zoom: 2,
      panX: 0,
      panY: 0,
    })).toEqual({ left: 150, top: 50, width: 500, height: 300 });
  });

  it('clips to the canvas when the page is smaller than the wrapper', () => {
    expect(visibleSceneRect({
      wrapper: { left: 0, top: 0, width: 1000, height: 800 },
      canvas: { left: 100, top: 100, width: 800, height: 600 },
      zoom: 1,
      panX: 0,
      panY: 0,
    })).toEqual({ left: 0, top: 0, width: 800, height: 600 });
  });

  it('returns null without an overlap or a usable zoom', () => {
    const wrapper = { left: 0, top: 0, width: 100, height: 100 };
    expect(visibleSceneRect({
      wrapper, canvas: { left: 200, top: 0, width: 50, height: 50 }, zoom: 1, panX: 0, panY: 0,
    })).toBeNull();
    expect(visibleSceneRect({ wrapper, canvas: wrapper, zoom: 0, panX: 0, panY: 0 })).toBeNull();
    expect(visibleSceneRect({ wrapper, canvas: wrapper, zoom: Number.NaN, panX: 0, panY: 0 })).toBeNull();
  });
});

describe('centering', () => {
  const cad = {
    wrapper: { left: 50, top: 20, width: 1000, height: 500 },
    canvas: { left: 50, top: 20, width: 1000, height: 500 },
    zoom: 2, panX: 0, panY: 0,
  };

  it('computes the pan that centres a scene point in the wrapper', () => {
    const { panX, panY } = panToViewCenter({ x: 300, y: 200 }, cad);
    expect(300 * 2 + panX).toBe(500);
    expect(200 * 2 + panY).toBe(250);
  });

  it('centres in the area left free by the rulers', () => {
    const { panX, panY } = panToViewCenter(
      { x: 300, y: 200 },
      { ...cad, wrapper: insetLeftTop(cad.wrapper, 20) },
    );
    expect(300 * 2 + panX).toBe(510);
    expect(200 * 2 + panY).toBe(260);
  });

  it('computes the scroll change that centres a scene point', () => {
    const input = {
      wrapper: { left: 0, top: 0, width: 1000, height: 600 },
      canvas: { left: -300, top: -100, width: 1600, height: 1200 },
      zoom: 2,
      panX: 0,
      panY: 0,
    };
    // (400, 200) is already at the centre of the visible 150..650 × 50..350 area.
    expect(scrollDeltaToCenter({ x: 400, y: 200 }, input)).toEqual({ dx: 0, dy: 0 });
    expect(scrollDeltaToCenter({ x: 500, y: 150 }, input)).toEqual({ dx: 200, dy: -100 });
  });
});

describe('clampRectToArea', () => {
  it('leaves a rectangle inside the area unchanged', () => {
    expect(clampRectToArea({ left: 10, top: 20, width: 30, height: 40 }, 200, 140, 3))
      .toEqual({ left: 10, top: 20, width: 30, height: 40 });
  });

  it('clips a rectangle that overlaps an edge', () => {
    expect(clampRectToArea({ left: -20, top: 100, width: 50, height: 80 }, 200, 140, 3))
      .toEqual({ left: 0, top: 100, width: 30, height: 40 });
  });

  it('keeps a minimum marker at the nearest edge for a rectangle outside the area', () => {
    expect(clampRectToArea({ left: 500, top: -90, width: 40, height: 30 }, 200, 140, 3))
      .toEqual({ left: 197, top: 0, width: 3, height: 3 });
  });
});

describe('scrollOffsetAfterZoom', () => {
  it('keeps the middle of a fitted page centred when zooming in', () => {
    // 800px page in a 1000px viewport at 100% → 1600px page at 200%.
    expect(scrollOffsetAfterZoom(0, 1000, 800, 1, 2)).toBe(300);
  });

  it('keeps the page point at the viewport centre between two scrolled zooms', () => {
    // At 200% scroll 100 centres page point 300; at 400% that is 1200 - 500.
    expect(scrollOffsetAfterZoom(100, 1000, 800, 2, 4)).toBe(700);
    expect(scrollOffsetAfterZoom(700, 1000, 800, 4, 2)).toBe(100);
  });

  it('returns to no scroll when the page fits again', () => {
    expect(scrollOffsetAfterZoom(300, 1000, 800, 2, 1)).toBe(0);
  });

  it('leaves the offset alone for unusable input', () => {
    expect(scrollOffsetAfterZoom(40, 0, 800, 1, 2)).toBe(40);
    expect(scrollOffsetAfterZoom(40, 1000, 800, 0, 2)).toBe(40);
  });
});

describe('insetLeftTop', () => {
  it('removes a strip from the left and top only', () => {
    expect(insetLeftTop({ left: 10, top: 5, width: 100, height: 60 }, 20))
      .toEqual({ left: 30, top: 25, width: 80, height: 40 });
    expect(insetLeftTop({ left: 10, top: 5, width: 100, height: 60 }, 0))
      .toEqual({ left: 10, top: 5, width: 100, height: 60 });
  });

  it('insets each axis separately and ignores negative insets', () => {
    expect(insetLeftTop({ left: 10, top: 5, width: 100, height: 60 }, 20, -180))
      .toEqual({ left: 30, top: 5, width: 80, height: 60 });
    expect(insetLeftTop({ left: 10, top: 5, width: 100, height: 60 }, -5, 8))
      .toEqual({ left: 10, top: 13, width: 100, height: 52 });
  });

  it('never produces a negative size', () => {
    expect(insetLeftTop({ left: 0, top: 0, width: 10, height: 30 }, 20))
      .toEqual({ left: 10, top: 20, width: 0, height: 10 });
  });

  it('excludes the ruler strips from the visible scene region', () => {
    const wrapper = { left: 0, top: 0, width: 1000, height: 500 };
    expect(visibleSceneRect({
      wrapper: insetLeftTop(wrapper, 20), canvas: wrapper, zoom: 2, panX: 0, panY: 0,
    })).toEqual({ left: 10, top: 10, width: 490, height: 240 });
  });
});

describe('steppedViewCenter', () => {
  const visible = { left: 100, top: 200, width: 400, height: 300 };

  it('moves a tenth of the visible size per arrow key', () => {
    expect(steppedViewCenter(visible, 'ArrowRight')).toEqual({ x: 340, y: 350 });
    expect(steppedViewCenter(visible, 'ArrowLeft')).toEqual({ x: 260, y: 350 });
    expect(steppedViewCenter(visible, 'ArrowDown')).toEqual({ x: 300, y: 380 });
    expect(steppedViewCenter(visible, 'ArrowUp')).toEqual({ x: 300, y: 320 });
  });

  it('moves half the visible size for a large step', () => {
    expect(steppedViewCenter(visible, 'ArrowRight', true)).toEqual({ x: 500, y: 350 });
    expect(steppedViewCenter(visible, 'ArrowUp', true)).toEqual({ x: 300, y: 200 });
  });
});

describe('navigatorRedrawDelay', () => {
  it('uses the base delay for cheap or unknown draws', () => {
    expect(navigatorRedrawDelay(0, 80, 1000)).toBe(80);
    expect(navigatorRedrawDelay(Number.NaN, 80, 1000)).toBe(80);
    expect(navigatorRedrawDelay(5, 80, 1000)).toBe(80);
  });

  it('waits four times the draw time for heavy scenes, up to the maximum', () => {
    expect(navigatorRedrawDelay(60, 80, 1000)).toBe(240);
    expect(navigatorRedrawDelay(900, 80, 1000)).toBe(1000);
  });
});
