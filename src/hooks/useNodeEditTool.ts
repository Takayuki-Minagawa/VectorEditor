import { useEffect } from 'react';
import * as fabric from 'fabric';
import type { TranslationKeys } from '../i18n/ja';
import { useEditorStore } from '../store/useEditorStore';
import type { ToolType } from '../types';
import { executeCanvasTransaction } from '../utils/canvasCommands';
import { disposeAll } from '../utils/disposers';
import { snapVal } from '../utils/drawingGeometry';
import {
  attachNodeEditControls,
  convertLineToPolylineWithNode,
  deletePathNode,
  deletePolylineNode,
  detachNodeEditControls,
  findNodeAtScenePoint,
  hasNodeEditControls,
  insertPathNode,
  insertPolylineNode,
  isNodeEditableObject,
  refreshNodeEditControls,
  remapLineAnchorsToPolyline,
  retargetVertexAnchorsAfterDelete,
  shiftVertexAnchorsAfterInsert,
} from '../utils/nodeEditing';
import { ensureObjectId } from '../utils/objectIds';
import { configureCanvasForTool } from '../utils/toolActivation';

interface UseNodeEditToolParams {
  canvas: fabric.Canvas | null;
  activeTool: ToolType;
  pushHistory: () => void;
  t: (key: TranslationKeys) => string;
}

/**
 * Node edit tool lifecycle: per-node drag handles plus double-click insert/delete.
 */
export function useNodeEditTool({
  canvas,
  activeTool,
  pushHistory,
  t,
}: UseNodeEditToolParams): void {
  useEffect(() => {
    if (!canvas || activeTool !== 'nodeEdit') return;

    const snapNodePointer = (point: { x: number; y: number }) => {
      const { snapToGrid: snapping, gridSize: grid } = useEditorStore.getState();
      return snapping
        ? { x: snapVal(point.x, grid), y: snapVal(point.y, grid) }
        : point;
    };

    const syncNodeControls = () => {
      const active = canvas.getActiveObject();
      canvas.getObjects().forEach((obj) => {
        if (obj !== active) detachNodeEditControls(obj);
      });
      if (active && isNodeEditableObject(active)) {
        attachNodeEditControls(active, snapNodePointer);
      }
      canvas.requestRenderAll();
    };

    const handleNodeDblClick = (opt: fabric.TPointerEventInfo) => {
      const active = canvas.getActiveObject();
      if (!active || !isNodeEditableObject(active)) return;
      const scenePoint = canvas.getScenePoint(opt.e);
      const tolerance = 12 / Math.max(canvas.getZoom(), 0.001);
      const id = ensureObjectId(active);
      const { showToast } = useEditorStore.getState();

      const nodeRef = findNodeAtScenePoint(active, scenePoint, tolerance * 0.75);
      if (nodeRef) {
        const deleted = executeCanvasTransaction(
          { canvas, pushHistory },
          () => {
            if (nodeRef.type === 'poly' && active instanceof fabric.Polyline) {
              if (!deletePolylineNode(active, nodeRef.index)) return false;
              retargetVertexAnchorsAfterDelete(canvas, id, nodeRef.index, {
                closed: active instanceof fabric.Polygon,
                pointCountBefore: active.points.length + 1,
              });
            } else if (nodeRef.type === 'path' && active instanceof fabric.Path) {
              if (!deletePathNode(active, nodeRef.commandIndex)) return false;
            } else {
              // A plain line always keeps both endpoints.
              return false;
            }
            refreshNodeEditControls(active, snapNodePointer);
            return true;
          },
          { semanticUpdate: [id] },
        );
        if (deleted) showToast(t('nodeDeleteDone'), 'success');
        else showToast(t('nodeDeleteMinPoints'), 'error');
        return;
      }

      if (active instanceof fabric.Line) {
        const replacement = convertLineToPolylineWithNode(active, scenePoint, tolerance);
        if (!replacement) return;
        executeCanvasTransaction(
          { canvas, pushHistory },
          () => {
            detachNodeEditControls(active);
            const stackIndex = canvas.getObjects().indexOf(active);
            canvas.remove(active);
            canvas.insertAt(stackIndex, replacement);
            remapLineAnchorsToPolyline(canvas, id, replacement.points.length - 1);
            canvas.setActiveObject(replacement);
            return true;
          },
          { semanticUpdate: [id] },
        );
        showToast(t('nodeInsertDone'), 'success');
        return;
      }

      const inserted = executeCanvasTransaction(
        { canvas, pushHistory },
        () => {
          if (active instanceof fabric.Polyline) {
            const insertedIndex = insertPolylineNode(active, scenePoint, tolerance);
            if (insertedIndex === null) return false;
            shiftVertexAnchorsAfterInsert(canvas, id, insertedIndex);
          } else if (insertPathNode(active, scenePoint, tolerance) === null) {
            return false;
          }
          refreshNodeEditControls(active, snapNodePointer);
          return true;
        },
        { semanticUpdate: [id] },
      );
      if (inserted) showToast(t('nodeInsertDone'), 'success');
    };

    const handleNodeSelect = (opt: fabric.TPointerEventInfo) => {
      const active = canvas.getActiveObject();
      if (!(active instanceof fabric.Path)) {
        useEditorStore.getState().setSelectedPathNode(null);
        return;
      }
      const ref = findNodeAtScenePoint(active, canvas.getScenePoint(opt.e), 12 / Math.max(canvas.getZoom(), 0.001));
      useEditorStore.getState().setSelectedPathNode(ref?.type === 'path' ? ref.commandIndex : null);
    };

    // While the node-edit tool is active, body drags on the node-edited object
    // must not translate it. Lock flags cannot be used for this: the legacy
    // lock bridge would persist them as metadata.locked in the next snapshot.
    const blockBodyDrag = (opt: fabric.BasicTransformEvent & { target: fabric.FabricObject }) => {
      const target = opt.target;
      if (!target || !hasNodeEditControls(target)) return;
      const original = opt.transform?.original as { left?: number; top?: number } | undefined;
      if (!original || typeof original.left !== 'number' || typeof original.top !== 'number') return;
      target.set({ left: original.left, top: original.top });
      target.setCoords();
    };

    syncNodeControls();
    const disposeNodeEvents = disposeAll([
      canvas.on('selection:created', syncNodeControls),
      canvas.on('selection:updated', syncNodeControls),
      canvas.on('selection:cleared', syncNodeControls),
      canvas.on('mouse:dblclick', handleNodeDblClick),
      canvas.on('mouse:down', handleNodeSelect),
      canvas.on('object:moving', blockBodyDrag),
    ]);

    return () => {
      disposeNodeEvents();
      if (!canvas.destroyed && !canvas.disposed) {
        canvas.getObjects().forEach(detachNodeEditControls);
        configureCanvasForTool(canvas, useEditorStore.getState().activeTool);
        canvas.requestRenderAll();
      }
    };
  }, [canvas, activeTool, pushHistory, t]);
}
