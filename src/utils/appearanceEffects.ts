import * as fabric from 'fabric';
import { makeLayerStyleIndividual } from './cadLayers';
import { getFabricMetadata } from './fabricObjectMetadata';
import { collectFabricObjectTree } from './fabricObjectTree';
import { isClosedFabricPath } from './sectionGeometry';

export type FillMode = 'solid' | 'linear' | 'radial';

export interface GradientConfig {
  type: 'linear' | 'radial';
  startColor: string;
  endColor: string;
  angle: number;
}

export interface ShadowConfig {
  enabled: boolean;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
}

export const DEFAULT_GRADIENT_CONFIG: GradientConfig = {
  type: 'linear',
  startColor: '#4A90E2',
  endColor: '#D9EAF7',
  angle: 90,
};

export const DEFAULT_SHADOW_CONFIG: ShadowConfig = {
  enabled: false,
  color: '#000000',
  blur: 8,
  offsetX: 4,
  offsetY: 4,
};

const OPEN_STROKE_OBJECT_KINDS = new Set(['arrow', 'dimension', 'connector', 'pencil']);

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeAngleDeg(angleDeg: number): number {
  if (!Number.isFinite(angleDeg)) return DEFAULT_GRADIENT_CONFIG.angle;
  return ((angleDeg % 360) + 360) % 360;
}

export function toHexColor(color: unknown, fallback: string): string {
  if (typeof color !== 'string' || !color.trim()) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  try {
    const parsed = new fabric.Color(trimmed);
    if (parsed.isUnrecognised) return fallback;
    const hex = parsed.toHex();
    if (/^[0-9a-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`;
  } catch {
    // Fall back when a non-CSS color string is encountered.
  }
  return fallback;
}

export function supportsFillEffect(object: fabric.FabricObject): boolean {
  if (object instanceof fabric.ActiveSelection) {
    return object.getObjects().some(supportsFillEffect);
  }
  if (object instanceof fabric.Group) {
    const objectKind = getFabricMetadata(object).objectKind;
    if (OPEN_STROKE_OBJECT_KINDS.has(objectKind ?? '')) return false;
    return object.getObjects().some(supportsFillEffect);
  }
  if (object instanceof fabric.Image) return false;
  if (object instanceof fabric.Line) return false;
  if (object instanceof fabric.Polyline && !(object instanceof fabric.Polygon)) return false;
  if (object instanceof fabric.Path) {
    return isClosedFabricPath(object) || getFabricMetadata(object).objectKind === 'sectionProfile';
  }
  return true;
}

/**
 * Converts an angle in degrees (0° = left-to-right, 90° = top-to-bottom)
 * into percentage gradient coordinates in [0, 1].
 */
export function angleToLinearCoords(angleDeg: number): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const rad = (normalizeAngleDeg(angleDeg) * Math.PI) / 180;
  const dx = Math.cos(rad) * 0.5;
  const dy = Math.sin(rad) * 0.5;
  return {
    x1: 0.5 - dx,
    y1: 0.5 - dy,
    x2: 0.5 + dx,
    y2: 0.5 + dy,
  };
}

export function createFabricGradient(
  config: GradientConfig,
): fabric.Gradient<'linear' | 'radial'> {
  const startColor = toHexColor(config.startColor, DEFAULT_GRADIENT_CONFIG.startColor);
  const endColor = toHexColor(config.endColor, DEFAULT_GRADIENT_CONFIG.endColor);
  const colorStops = [
    { offset: 0, color: startColor },
    { offset: 1, color: endColor },
  ];

  if (config.type === 'radial') {
    return new fabric.Gradient({
      type: 'radial',
      gradientUnits: 'percentage',
      coords: { x1: 0.5, y1: 0.5, r1: 0, x2: 0.5, y2: 0.5, r2: 0.5 },
      colorStops,
    });
  }

  return new fabric.Gradient({
    type: 'linear',
    gradientUnits: 'percentage',
    coords: angleToLinearCoords(config.angle),
    colorStops,
  });
}

function findRepresentativeFillTarget(object: fabric.FabricObject): fabric.FabricObject | null {
  if (object instanceof fabric.ActiveSelection || object instanceof fabric.Group) {
    for (const child of object.getObjects()) {
      const candidate = findRepresentativeFillTarget(child);
      if (candidate) return candidate;
    }
    return null;
  }
  return supportsFillEffect(object) ? object : null;
}

export function readGradientConfig(object: fabric.FabricObject): GradientConfig | null {
  const target = findRepresentativeFillTarget(object) ?? object;
  const fill = target.fill;
  if (!(fill instanceof fabric.Gradient)) return null;

  const stops = [...(fill.colorStops ?? [])].sort((a, b) => a.offset - b.offset);
  const startColor = toHexColor(stops[0]?.color, DEFAULT_GRADIENT_CONFIG.startColor);
  const endColor = toHexColor(stops[stops.length - 1]?.color, DEFAULT_GRADIENT_CONFIG.endColor);

  if (fill.type === 'radial') {
    return { type: 'radial', startColor, endColor, angle: DEFAULT_GRADIENT_CONFIG.angle };
  }

  const coords = fill.coords as { x1?: number; y1?: number; x2?: number; y2?: number };
  const dx = (coords.x2 ?? 1) - (coords.x1 ?? 0);
  const dy = (coords.y2 ?? 0) - (coords.y1 ?? 0);
  const angle = Math.round(normalizeAngleDeg((Math.atan2(dy, dx) * 180) / Math.PI));
  return { type: 'linear', startColor, endColor, angle };
}

function forEachFillTarget(
  object: fabric.FabricObject,
  visitor: (leaf: fabric.FabricObject) => void,
): void {
  if (object instanceof fabric.ActiveSelection || object instanceof fabric.Group) {
    if (!supportsFillEffect(object)) return;
    object.getObjects().forEach((child) => forEachFillTarget(child, visitor));
    object.triggerLayout();
    object.dirty = true;
    object.setCoords();
    return;
  }
  if (!supportsFillEffect(object)) return;
  visitor(object);
  object.dirty = true;
  object.setCoords();
}

export function applyFillGradient(object: fabric.FabricObject, config: GradientConfig): void {
  forEachFillTarget(object, (leaf) => {
    makeLayerStyleIndividual([leaf]);
    leaf.set({ fill: createFabricGradient(config) });
  });
}

export function clearFillGradient(object: fabric.FabricObject, solidColor: string): void {
  const color = toHexColor(solidColor, '#D9EAF7');
  forEachFillTarget(object, (leaf) => {
    makeLayerStyleIndividual([leaf]);
    leaf.set({ fill: color });
  });
}

export function readShadowConfig(object: fabric.FabricObject): ShadowConfig {
  const source = object instanceof fabric.ActiveSelection
    ? object.getObjects()[0] ?? object
    : object;
  const shadow = source.shadow;
  if (!shadow) return { ...DEFAULT_SHADOW_CONFIG };
  return {
    enabled: true,
    color: toHexColor(shadow.color, DEFAULT_SHADOW_CONFIG.color),
    blur: Math.round(clamp(shadow.blur ?? DEFAULT_SHADOW_CONFIG.blur, 0, 100, DEFAULT_SHADOW_CONFIG.blur)),
    offsetX: Math.round(clamp(shadow.offsetX ?? DEFAULT_SHADOW_CONFIG.offsetX, -200, 200, DEFAULT_SHADOW_CONFIG.offsetX)),
    offsetY: Math.round(clamp(shadow.offsetY ?? DEFAULT_SHADOW_CONFIG.offsetY, -200, 200, DEFAULT_SHADOW_CONFIG.offsetY)),
  };
}

export function applyShadowConfig(object: fabric.FabricObject, config: ShadowConfig): void {
  const targets = object instanceof fabric.ActiveSelection ? object.getObjects() : [object];
  for (const target of targets) {
    const nextShadow = config.enabled
      ? new fabric.Shadow({
        color: toHexColor(config.color, DEFAULT_SHADOW_CONFIG.color),
        blur: clamp(config.blur, 0, 100, DEFAULT_SHADOW_CONFIG.blur),
        offsetX: clamp(config.offsetX, -200, 200, DEFAULT_SHADOW_CONFIG.offsetX),
        offsetY: clamp(config.offsetY, -200, 200, DEFAULT_SHADOW_CONFIG.offsetY),
      })
      : null;
    target.set({ shadow: nextShadow });
    target.dirty = true;
    target.setCoords();
  }
  if (object instanceof fabric.ActiveSelection) {
    object.dirty = true;
    object.setCoords();
  }
}

/**
 * Captures any Gradient/Pattern fills in an object tree so unrelated style updates
 * (stroke, strokeWidth, strokeDashArray, opacity) can restore them afterward.
 */
export function snapshotNonSolidFills(
  roots: readonly fabric.FabricObject[],
): Map<fabric.FabricObject, fabric.TFiller> {
  const saved = new Map<fabric.FabricObject, fabric.TFiller>();
  for (const item of collectFabricObjectTree(roots)) {
    if (item.fill instanceof fabric.Gradient || item.fill instanceof fabric.Pattern) {
      saved.set(item, item.fill);
    }
  }
  return saved;
}

export function restoreNonSolidFills(
  roots: readonly fabric.FabricObject[],
  saved: ReadonlyMap<fabric.FabricObject, fabric.TFiller>,
): void {
  if (saved.size === 0) return;
  saved.forEach((fill, item) => {
    item.set({ fill });
    item.dirty = true;
  });
  for (const root of roots) {
    if (root instanceof fabric.Group || root instanceof fabric.ActiveSelection) {
      root.triggerLayout();
      root.dirty = true;
      root.setCoords();
    }
  }
}
