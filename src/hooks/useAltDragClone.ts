import { useEffect } from 'react';
import * as fabric from 'fabric';
import { useEditorStore } from '../store/useEditorStore';
import { createAsyncCanvasMutationGuard } from '../utils/canvasCommands';
import { disposeAll } from '../utils/disposers';
import { releaseActiveSelectionObjects } from '../utils/fabricObjectTree';
import { reassignObjectIdsAndReferences } from '../utils/objectIds';

/**
 * Handles Alt+drag object cloning with preview opacity and transactional history.
 */
export function useAltDragClone(
  canvas: fabric.Canvas | null,
  pushHistory: () => void,
): void {
  useEffect(() => {
    if (!canvas) return;

    let altClonePreviews: Array<{
      object: fabric.FabricObject;
      opacity: number;
    }> = [];
    let cloneRequested = false;
    let cloneGeneration = 0;
    let dragActive = false;
    let altHistoryTransactionActive = false;
    let altCloneCanCommit: (() => boolean) | null = null;

    const beginAltHistoryTransaction = () => {
      if (altHistoryTransactionActive) return;
      useEditorStore.getState().beginHistoryTransaction();
      altHistoryTransactionActive = true;
    };

    const finishAltCloneGesture = () => {
      const hadClone = altClonePreviews.length > 0;
      const canCommit = altCloneCanCommit?.() ?? true;
      if (!canCommit) {
        if (!canvas.destroyed && !canvas.disposed) {
          canvas.remove(...altClonePreviews.map(({ object }) => object));
        }
        altClonePreviews.forEach(({ object }) => object.dispose());
        altClonePreviews = [];
      }
      altClonePreviews.forEach(({ object, opacity }) => {
        object.set({ opacity });
        object.setCoords();
      });
      altClonePreviews = [];
      altCloneCanCommit = null;
      if (hadClone && canCommit && !canvas.destroyed && !canvas.disposed) {
        canvas.requestRenderAll();
        // This marks the open history transaction dirty after preview opacity
        // has been restored, so only the final clone state is committed.
        pushHistory();
      }
      if (altHistoryTransactionActive) {
        useEditorStore.getState().endHistoryTransaction();
        altHistoryTransactionActive = false;
      }
    };

    const handleAltCloneMoving = (opt: fabric.BasicTransformEvent & { target: fabric.FabricObject }) => {
      dragActive = true;
      if (opt.e.altKey && altClonePreviews.length === 0 && !cloneRequested) {
        const original = opt.target;
        if (!original) return;
        beginAltHistoryTransaction();
        cloneRequested = true;
        const generation = cloneGeneration;
        const clonePosition = { left: original.left, top: original.top };
        const canCommit = createAsyncCanvasMutationGuard(canvas);
        altCloneCanCommit = canCommit;
        original.clone().then((cloned: fabric.FabricObject) => {
          if (!dragActive || generation !== cloneGeneration || !canCommit()) {
            cloned.dispose();
            return;
          }
          cloned.set(clonePosition);
          const clones = releaseActiveSelectionObjects(cloned);
          reassignObjectIdsAndReferences(clones);
          altClonePreviews = clones.map((object) => {
            const opacity = object.opacity ?? 1;
            object.set({ opacity: opacity * 0.5 });
            object.setCoords();
            return { object, opacity };
          });
          canvas.add(...clones);
        }).catch(() => {
          // A failed clone must not leave the gesture permanently armed.
        }).finally(() => {
          if (generation === cloneGeneration) cloneRequested = false;
        });
      }
    };

    const handleAltCloneMouseUp = () => {
      dragActive = false;
      cloneGeneration += 1;
      cloneRequested = false;
      finishAltCloneGesture();
    };

    const disposeEvents = disposeAll([
      canvas.on('object:moving', handleAltCloneMoving),
      canvas.on('mouse:up', handleAltCloneMouseUp),
    ]);

    return () => {
      dragActive = false;
      cloneGeneration += 1;
      if (canvas.destroyed) {
        if (altHistoryTransactionActive) useEditorStore.getState().cancelHistoryTransaction();
      } else {
        finishAltCloneGesture();
      }
      disposeEvents();
    };
  }, [canvas, pushHistory]);
}
