import { memo } from 'react';
import {
  DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
  MIN_TRACED_STROKE_WIDTH,
  type TracedDrawing,
  type TracedShape,
} from '../domain/trace/tracedDrawing';

function previewRingPath(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  return [
    `M ${points[0].x} ${points[0].y}`,
    ...points.slice(1).map((point) => `L ${point.x} ${point.y}`),
    'Z',
  ].join(' ');
}

function previewStrokeWidth(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && (value as number) > 0
    ? Math.max(MIN_TRACED_STROKE_WIDTH, value as number)
    : fallback;
}

function previewShape(shape: TracedShape, index: number) {
  const strokeProps = {
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (shape.kind) {
    case 'polygon': {
      if (shape.holes && shape.holes.length > 0) {
        return (
          <path
            key={index}
            d={[
              previewRingPath(shape.points),
              ...shape.holes.map(previewRingPath),
            ].join(' ')}
            fill="currentColor"
            fillRule="evenodd"
          />
        );
      }
      return (
        <polygon
          key={index}
          points={shape.points.map((point) => `${point.x},${point.y}`).join(' ')}
          fill="currentColor"
        />
      );
    }
    case 'polyline':
      return (
        <polyline
          key={index}
          points={shape.points.map((point) => `${point.x},${point.y}`).join(' ')}
          {...strokeProps}
          strokeWidth={previewStrokeWidth(
            shape.strokeWidth,
            MIN_TRACED_STROKE_WIDTH,
          )}
        />
      );
    case 'line':
      return (
        <line
          key={index}
          x1={shape.x1}
          y1={shape.y1}
          x2={shape.x2}
          y2={shape.y2}
          {...strokeProps}
          strokeWidth={previewStrokeWidth(
            shape.strokeWidth,
            MIN_TRACED_STROKE_WIDTH,
          )}
        />
      );
    case 'rect':
      return (
        <rect
          key={index}
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          transform={shape.angle
            ? `rotate(${shape.angle} ${shape.x} ${shape.y})`
            : undefined}
          {...strokeProps}
          strokeWidth={previewStrokeWidth(
            shape.strokeWidth,
            DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
          )}
        />
      );
    case 'circle':
      return (
        <circle
          key={index}
          cx={shape.cx}
          cy={shape.cy}
          r={shape.r}
          {...strokeProps}
          strokeWidth={previewStrokeWidth(
            shape.strokeWidth,
            DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
          )}
        />
      );
    case 'ellipse':
      return (
        <ellipse
          key={index}
          cx={shape.cx}
          cy={shape.cy}
          rx={shape.rx}
          ry={shape.ry}
          transform={shape.angle
            ? `rotate(${shape.angle} ${shape.cx} ${shape.cy})`
            : undefined}
          {...strokeProps}
          strokeWidth={previewStrokeWidth(
            shape.strokeWidth,
            DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
          )}
        />
      );
  }
}

interface TracePreviewProps {
  drawing: TracedDrawing;
  label: string;
}

/** SVG rendering of a traced drawing in its source pixel coordinates. */
function TracePreview({ drawing, label }: TracePreviewProps) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${drawing.sourceWidth} ${drawing.sourceHeight}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {drawing.shapes.map(previewShape)}
    </svg>
  );
}

export default memo(TracePreview);
