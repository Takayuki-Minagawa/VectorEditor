import type { Guide } from '../types';
import type { CadSnapCandidate } from './cadSnapping';
import type { SmartGuideLine } from './smartGuides';

interface ViewportTransformParams {
  zoom: number;
  panX: number;
  panY: number;
  width: number;
  height: number;
}

export function drawGuideLines(
  ctx: CanvasRenderingContext2D,
  lines: readonly (Guide | SmartGuideLine)[],
  style: { strokeStyle: string; dash: number[] },
  viewport: ViewportTransformParams,
): void {
  if (lines.length === 0) return;
  ctx.save();
  ctx.strokeStyle = style.strokeStyle;
  ctx.lineWidth = 1;
  ctx.setLineDash(style.dash);
  for (const line of lines) {
    ctx.beginPath();
    if (line.orientation === 'h') {
      const sy = line.position * viewport.zoom + viewport.panY;
      ctx.moveTo(0, sy);
      ctx.lineTo(viewport.width, sy);
    } else {
      const sx = line.position * viewport.zoom + viewport.panX;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, viewport.height);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

export function drawOsnapMarker(
  ctx: CanvasRenderingContext2D,
  marker: CadSnapCandidate,
  zoom: number,
  panX: number,
  panY: number,
): void {
  const x = marker.point.x * zoom + panX;
  const y = marker.point.y * zoom + panY;
  const radius = 5;
  ctx.save();
  ctx.strokeStyle = '#e91e63';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (marker.kind === 'endpoint') {
    ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
  } else if (marker.kind === 'midpoint') {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.closePath();
  } else if (marker.kind === 'center') {
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.moveTo(x - radius - 2, y);
    ctx.lineTo(x + radius + 2, y);
    ctx.moveTo(x, y - radius - 2);
    ctx.lineTo(x, y + radius + 2);
  } else if (marker.kind === 'quadrant') {
    ctx.moveTo(x, y - radius - 1);
    ctx.lineTo(x + radius + 1, y);
    ctx.lineTo(x, y + radius + 1);
    ctx.lineTo(x - radius - 1, y);
    ctx.closePath();
  } else if (marker.kind === 'perpendicular') {
    // Right-angle symbol.
    ctx.moveTo(x - radius, y - radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.moveTo(x - radius, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + radius);
  } else if (marker.kind === 'tangent') {
    // Circle touching a horizontal line.
    ctx.arc(x, y + 1, radius - 1, 0, Math.PI * 2);
    ctx.moveTo(x - radius - 1, y - radius + 1);
    ctx.lineTo(x + radius + 1, y - radius + 1);
  } else if (marker.kind === 'nearest') {
    // Hourglass.
    ctx.moveTo(x - radius, y - radius);
    ctx.lineTo(x + radius, y - radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.closePath();
  } else {
    ctx.moveTo(x - radius, y - radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.moveTo(x + radius, y - radius);
    ctx.lineTo(x - radius, y + radius);
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function renderCanvasOverlays(
  ctx: CanvasRenderingContext2D,
  params: {
    guides: readonly Guide[];
    smartGuides: readonly SmartGuideLine[];
    renderPreview: (ctx: CanvasRenderingContext2D) => void;
    osnapMarker: CadSnapCandidate | null;
    isCadMode: boolean;
    viewport: ViewportTransformParams;
  },
): void {
  drawGuideLines(ctx, params.guides, { strokeStyle: '#00bcd4', dash: [4, 4] }, params.viewport);
  drawGuideLines(ctx, params.smartGuides, { strokeStyle: '#ff4081', dash: [3, 3] }, params.viewport);
  params.renderPreview(ctx);
  if (params.osnapMarker && params.isCadMode) {
    drawOsnapMarker(
      ctx,
      params.osnapMarker,
      params.viewport.zoom,
      params.viewport.panX,
      params.viewport.panY,
    );
  }
}
