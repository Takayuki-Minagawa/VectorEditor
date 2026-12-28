/** Thickness of the ruler strips along the top and left of the canvas area. */
export const RULER_SIZE = 20;

export function sceneToRulerPosition(
  scenePosition: number,
  zoom: number,
  pan: number,
  canvasOrigin: number,
): number {
  return scenePosition * zoom + pan + canvasOrigin;
}
export function rulerPositionToScene(
  rulerPosition: number,
  zoom: number,
  pan: number,
  canvasOrigin: number,
): number {
  return (rulerPosition - pan - canvasOrigin) / zoom;
}
