import * as fabric from 'fabric';
import { applyCadLayers } from './cadLayers';
import { createAsyncCanvasMutationGuard } from './canvasCommands';
import {
  getFabricMetadata,
  setFabricMetadataValues,
  type SemanticAnchor,
} from './fabricObjectMetadata';
import { collectFabricObjectTree, releaseActiveSelectionObjects } from './fabricObjectTree';
import { reassignObjectIdsAndReferences } from './objectIds';
import { updateLinkedSemanticObjects } from './semanticObjects';

export const MAX_ARRAY_COPIES = 200;
export const MAX_TOTAL_ARRAY_OBJECTS = 1_000;

export interface RectangularArraySpec {
  mode: 'rectangular';
  rows: number;
  columns: number;
  spacingX: number;
  spacingY: number;
}

export interface PolarArraySpec {
  mode: 'polar';
  count: number;
  totalAngleDeg: number;
  centerX: number;
  centerY: number;
  rotateItems: boolean;
}

export type ArrayCopySpec = RectangularArraySpec | PolarArraySpec;

export function computeRectangularOffsets(
  params: Omit<RectangularArraySpec, 'mode'>,
): Array<{ dx: number; dy: number }> {
  const { rows, columns, spacingX, spacingY } = params;
  if (
    !Number.isInteger(rows)
    || !Number.isInteger(columns)
    || rows < 1
    || columns < 1
    || !Number.isFinite(spacingX)
    || !Number.isFinite(spacingY)
  ) {
    throw new Error('Invalid rectangular array parameters');
  }
  const totalCopies = rows * columns - 1;
  if (totalCopies < 1) {
    throw new Error('Array must create at least one copy');
  }
  if (totalCopies > MAX_ARRAY_COPIES) {
    throw new Error(`Array copy count exceeds limit of ${MAX_ARRAY_COPIES}`);
  }

  const offsets: Array<{ dx: number; dy: number }> = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      if (row === 0 && col === 0) continue;
      offsets.push({ dx: col * spacingX, dy: row * spacingY });
    }
  }
  return offsets;
}

export function computePolarTransforms(
  params: Omit<PolarArraySpec, 'mode'>,
): Array<{ angleDeg: number }> {
  const { count, totalAngleDeg, centerX, centerY } = params;
  if (
    !Number.isInteger(count)
    || count < 2
    || !Number.isFinite(totalAngleDeg)
    || totalAngleDeg === 0
    || Math.abs(totalAngleDeg) > 360
    || !Number.isFinite(centerX)
    || !Number.isFinite(centerY)
  ) {
    throw new Error('Invalid polar array parameters');
  }
  const copies = count - 1;
  if (copies > MAX_ARRAY_COPIES) {
    throw new Error(`Array copy count exceeds limit of ${MAX_ARRAY_COPIES}`);
  }

  // Full 360° arrays divide evenly across `count` slots so the last item
  // does not overlap the source; partial arcs span from 0° to `totalAngleDeg`.
  const step = Math.abs(totalAngleDeg) >= 360
    ? totalAngleDeg / count
    : totalAngleDeg / (count - 1);

  const transforms: Array<{ angleDeg: number }> = [];
  for (let index = 1; index < count; index += 1) {
    transforms.push({ angleDeg: step * index });
  }
  return transforms;
}

export function rotatePointAround(
  point: { x: number; y: number },
  center: { x: number; y: number },
  angleDeg: number,
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

function transformUnlinkedSemanticAnchors(
  items: readonly fabric.FabricObject[],
  transformPoint: (point: { x: number; y: number }) => { x: number; y: number },
): void {
  const shiftAnchor = (anchor: SemanticAnchor): SemanticAnchor => {
    if (anchor.objectId) return anchor;
    const next = transformPoint({ x: anchor.x, y: anchor.y });
    return { x: next.x, y: next.y };
  };

  for (const node of collectFabricObjectTree(items)) {
    const metadata = getFabricMetadata(node);
    if (metadata.dimensionData) {
      setFabricMetadataValues(node, {
        dimensionData: {
          ...metadata.dimensionData,
          start: shiftAnchor(metadata.dimensionData.start),
          end: shiftAnchor(metadata.dimensionData.end),
        },
      });
    }
    if (metadata.connectorData) {
      setFabricMetadataValues(node, {
        connectorData: {
          ...metadata.connectorData,
          from: shiftAnchor(metadata.connectorData.from),
          to: shiftAnchor(metadata.connectorData.to),
        },
      });
    }
  }
}

export async function executeArrayCopy(
  canvas: fabric.Canvas,
  activeObject: fabric.FabricObject,
  spec: ArrayCopySpec,
  pushHistory: () => void,
): Promise<number> {
  const placements = spec.mode === 'rectangular'
    ? computeRectangularOffsets(spec).map((offset) => ({ kind: 'rect' as const, ...offset }))
    : computePolarTransforms(spec).map((transform) => ({ kind: 'polar' as const, ...transform }));

  const sourceItemCount = activeObject instanceof fabric.ActiveSelection
    ? activeObject.getObjects().length
    : 1;
  if (placements.length * sourceItemCount > MAX_TOTAL_ARRAY_OBJECTS) {
    throw new Error(`Total arrayed objects exceed limit of ${MAX_TOTAL_ARRAY_OBJECTS}`);
  }

  const canCommit = createAsyncCanvasMutationGuard(canvas);
  const rawClones: fabric.FabricObject[] = [];
  const createdRoots: fabric.FabricObject[] = [];

  try {
    for (let index = 0; index < placements.length; index += 1) {
      const cloned = await activeObject.clone();
      if (!canCommit()) {
        cloned.dispose();
        rawClones.forEach((item) => item.dispose());
        return 0;
      }
      rawClones.push(cloned);
    }

    let placementIndex = 0;
    while (rawClones.length > 0) {
      const cloned = rawClones.shift()!;
      const placement = placements[placementIndex];
      placementIndex += 1;
      const items = releaseActiveSelectionObjects(cloned);
      // Drop references pointing to objects outside each copied group so copied
      // dimensions/connectors do not snap back to the unmoved source shape.
      reassignObjectIdsAndReferences(items, { dropExternalReferences: true });
      transformUnlinkedSemanticAnchors(items, (point) => (
        placement.kind === 'rect'
          ? { x: point.x + placement.dx, y: point.y + placement.dy }
          : spec.mode === 'polar'
            ? rotatePointAround(point, { x: spec.centerX, y: spec.centerY }, placement.angleDeg)
            : point
      ));
      for (const item of items) {
        if (placement.kind === 'rect') {
          item.set({
            left: (item.left || 0) + placement.dx,
            top: (item.top || 0) + placement.dy,
          });
        } else if (spec.mode === 'polar') {
          const itemCenter = item.getCenterPoint();
          const nextCenter = rotatePointAround(
            { x: itemCenter.x, y: itemCenter.y },
            { x: spec.centerX, y: spec.centerY },
            placement.angleDeg,
          );
          if (spec.rotateItems) {
            item.set({ angle: (item.angle || 0) + placement.angleDeg });
          }
          item.setPositionByOrigin(
            new fabric.Point(nextCenter.x, nextCenter.y),
            'center',
            'center',
          );
        }
        item.setCoords();
        createdRoots.push(item);
      }
    }

    canvas.discardActiveObject();
    canvas.add(...createdRoots);
    updateLinkedSemanticObjects(canvas);

    if (createdRoots.length === 1) {
      canvas.setActiveObject(createdRoots[0]);
    } else if (createdRoots.length > 1) {
      canvas.setActiveObject(new fabric.ActiveSelection(createdRoots, { canvas }));
    }
    applyCadLayers(canvas);
    canvas.requestRenderAll();
    pushHistory();
    return createdRoots.length;
  } catch (error) {
    rawClones.forEach((item) => item.dispose());
    if (!canvas.destroyed && !canvas.disposed && createdRoots.length > 0) {
      canvas.remove(...createdRoots);
    }
    createdRoots.forEach((item) => item.dispose());
    throw error;
  }
}
