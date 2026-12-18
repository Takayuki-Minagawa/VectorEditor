import { describe, expect, it, vi } from 'vitest';
import { renderCanvasOverlays } from './canvasOverlay';

describe('canvasOverlay', () => {
  it('draws stored guides, smart guides, preview, and CAD osnap marker', () => {
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      rect: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      setLineDash: vi.fn(),
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 0,
    } as unknown as CanvasRenderingContext2D;
    const renderPreview = vi.fn();

    renderCanvasOverlays(ctx, {
      guides: [{ orientation: 'h', position: 50 }],
      smartGuides: [{ orientation: 'v', position: 100 }],
      renderPreview,
      osnapMarker: { kind: 'endpoint', point: { x: 10, y: 20 } },
      isCadMode: true,
      viewport: { zoom: 2, panX: 5, panY: 10, width: 800, height: 600 },
    });

    expect(renderPreview).toHaveBeenCalledWith(ctx);
    expect(ctx.moveTo).toHaveBeenCalledWith(0, 110);
    expect(ctx.lineTo).toHaveBeenCalledWith(800, 110);
    expect(ctx.moveTo).toHaveBeenCalledWith(205, 0);
    expect(ctx.lineTo).toHaveBeenCalledWith(205, 600);
    expect(ctx.rect).toHaveBeenCalledWith(20, 45, 10, 10);
  });
});
