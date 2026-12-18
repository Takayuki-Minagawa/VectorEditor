import * as fabric from 'fabric';

export interface DragRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function normalizeDragRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
): DragRect {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export function applyStretchToCanvas(
  canvas: fabric.Canvas,
  box: DragRect,
  dx: number,
  dy: number,
): void {
  const boxRight = box.left + box.width;
  const boxBottom = box.top + box.height;

  const pointIn = (px: number, py: number) =>
    px >= box.left && px <= boxRight && py >= box.top && py <= boxBottom;

  canvas.getObjects().forEach((obj) => {
    const bounds = obj.getBoundingRect();
    const objRight = bounds.left + bounds.width;
    const objBottom = bounds.top + bounds.height;

    const tlIn = pointIn(bounds.left, bounds.top);
    const trIn = pointIn(objRight, bounds.top);
    const blIn = pointIn(bounds.left, objBottom);
    const brIn = pointIn(objRight, objBottom);

    const count = [tlIn, trIn, blIn, brIn].filter(Boolean).length;

    if (count === 0) return;

    if (count === 4) {
      obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
      obj.setCoords();
      return;
    }

    if (obj instanceof fabric.Rect && (obj.angle || 0) === 0) {
      const leftSideIn = tlIn || blIn;
      const rightSideIn = trIn || brIn;
      const topSideIn = tlIn || trIn;
      const bottomSideIn = blIn || brIn;

      if (dx !== 0) {
        if (leftSideIn && rightSideIn) {
          obj.set({ left: (obj.left || 0) + dx });
        } else if (rightSideIn) {
          const dw = (obj.width || 1) * (obj.scaleX || 1);
          const newDw = dw + dx;
          if (newDw > 1) obj.set({ scaleX: newDw / (obj.width || 1) });
        } else if (leftSideIn) {
          const dw = (obj.width || 1) * (obj.scaleX || 1);
          const newDw = dw - dx;
          if (newDw > 1) {
            obj.set({ left: (obj.left || 0) + dx, scaleX: newDw / (obj.width || 1) });
          }
        }
      }

      if (dy !== 0) {
        if (topSideIn && bottomSideIn) {
          obj.set({ top: (obj.top || 0) + dy });
        } else if (bottomSideIn) {
          const dh = (obj.height || 1) * (obj.scaleY || 1);
          const newDh = dh + dy;
          if (newDh > 1) obj.set({ scaleY: newDh / (obj.height || 1) });
        } else if (topSideIn) {
          const dh = (obj.height || 1) * (obj.scaleY || 1);
          const newDh = dh - dy;
          if (newDh > 1) {
            obj.set({ top: (obj.top || 0) + dy, scaleY: newDh / (obj.height || 1) });
          }
        }
      }

      obj.setCoords();
    } else {
      const cx = bounds.left + bounds.width / 2;
      const cy = bounds.top + bounds.height / 2;
      if (pointIn(cx, cy)) {
        obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
        obj.setCoords();
      }
    }
  });
}
