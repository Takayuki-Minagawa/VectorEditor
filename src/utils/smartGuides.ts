import type { Guide } from '../types';

export interface SmartGuideLine {
  orientation: 'h' | 'v';
  position: number;
}

export interface GuideRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ComputeSmartGuideSnapParams {
  targetBound: GuideRect;
  otherBounds: readonly GuideRect[];
  guides: readonly Guide[];
  snapThreshold: number;
  snapToObjects: boolean;
  snapToGuides: boolean;
}

export interface SmartGuideSnapResult {
  snapDx: number;
  snapDy: number;
  guides: SmartGuideLine[];
}

export function computeSmartGuideSnap({
  targetBound,
  otherBounds,
  guides,
  snapThreshold,
  snapToObjects,
  snapToGuides,
}: ComputeSmartGuideSnapParams): SmartGuideSnapResult {
  if (!snapToObjects && !snapToGuides) {
    return { snapDx: 0, snapDy: 0, guides: [] };
  }

  const tLeft = targetBound.left;
  const tRight = targetBound.left + targetBound.width;
  const tCenterX = targetBound.left + targetBound.width / 2;
  const tTop = targetBound.top;
  const tBottom = targetBound.top + targetBound.height;
  const tCenterY = targetBound.top + targetBound.height / 2;

  const newGuides: SmartGuideLine[] = [];
  let snapDx = 0;
  let snapDy = 0;
  let snappedX = false;
  let snappedY = false;

  if (snapToObjects) {
    for (const ob of otherBounds) {
      const oLeft = ob.left;
      const oRight = ob.left + ob.width;
      const oCenterX = ob.left + ob.width / 2;
      const oTop = ob.top;
      const oBottom = ob.top + ob.height;
      const oCenterY = ob.top + ob.height / 2;

      if (!snappedX) {
        const xPairs: [number, number][] = [
          [tLeft, oLeft], [tLeft, oRight], [tLeft, oCenterX],
          [tRight, oLeft], [tRight, oRight], [tRight, oCenterX],
          [tCenterX, oCenterX], [tCenterX, oLeft], [tCenterX, oRight],
        ];
        for (const [tVal, oVal] of xPairs) {
          if (Math.abs(tVal - oVal) < snapThreshold) {
            snapDx = oVal - tVal;
            newGuides.push({ orientation: 'v', position: oVal });
            snappedX = true;
            break;
          }
        }
      }

      if (!snappedY) {
        const yPairs: [number, number][] = [
          [tTop, oTop], [tTop, oBottom], [tTop, oCenterY],
          [tBottom, oTop], [tBottom, oBottom], [tBottom, oCenterY],
          [tCenterY, oCenterY], [tCenterY, oTop], [tCenterY, oBottom],
        ];
        for (const [tVal, oVal] of yPairs) {
          if (Math.abs(tVal - oVal) < snapThreshold) {
            snapDy = oVal - tVal;
            newGuides.push({ orientation: 'h', position: oVal });
            snappedY = true;
            break;
          }
        }
      }

      if (snappedX && snappedY) break;
    }
  }

  if (snapToGuides && guides.length > 0) {
    for (const g of guides) {
      if (g.orientation === 'v' && !snappedX) {
        for (const edge of [tLeft, tRight, tCenterX]) {
          if (Math.abs(edge - g.position) < snapThreshold) {
            snapDx = g.position - edge;
            snappedX = true;
            break;
          }
        }
      }
      if (g.orientation === 'h' && !snappedY) {
        for (const edge of [tTop, tBottom, tCenterY]) {
          if (Math.abs(edge - g.position) < snapThreshold) {
            snapDy = g.position - edge;
            snappedY = true;
            break;
          }
        }
      }
    }
  }

  return { snapDx, snapDy, guides: newGuides };
}
