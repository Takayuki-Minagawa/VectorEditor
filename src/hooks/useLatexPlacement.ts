import { useCallback, useEffect, useRef, useState } from 'react';
import * as fabric from 'fabric';
import { TOOL_DEFINITIONS } from '../domain/tools';
import { useEditorStore } from '../store/useEditorStore';
import type { ToolType } from '../types';
import { createAsyncCanvasMutationGuard } from '../utils/canvasCommands';
import { setFabricMetadataValues } from '../utils/fabricObjectMetadata';
import { generateObjectId } from '../utils/objectIds';
import { applyObjectDefaults as applyDefaults } from '../utils/shapeFactory';

interface UseLatexPlacementParams {
  canvas: fabric.Canvas | null;
  activeTool: ToolType;
  finishSession: () => void;
  cancelSession: () => void;
  finishDrawing: (object: fabric.FabricObject) => void;
  setActiveTool: (tool: ToolType) => void;
}

/**
 * Manages LaTeX dialog placement coordinates and asynchronous image insertion.
 */
export function useLatexPlacement({
  canvas,
  activeTool,
  finishSession,
  cancelSession,
  finishDrawing,
  setActiveTool,
}: UseLatexPlacementParams) {
  const [latexPlacement, setLatexPlacement] = useState<{ x: number; y: number } | null>(null);
  const latexOperationToken = useRef(0);

  useEffect(() => useEditorStore.subscribe((state, previous) => {
    if (state.activeTool !== previous.activeTool && state.activeTool !== 'latex') {
      latexOperationToken.current += 1;
      setLatexPlacement(null);
    }
  }), []);

  useEffect(() => {
    if (activeTool !== 'latex') {
      latexOperationToken.current += 1;
    }
  }, [activeTool]);

  const handleLatexPlace = useCallback(
    (dataUrl: string, latexSource: string, latexFontSize: number) => {
      if (!canvas || !latexPlacement) return;
      const placement = { ...latexPlacement };
      const operationToken = ++latexOperationToken.current;
      const canCommit = createAsyncCanvasMutationGuard(canvas);

      fabric.Image.fromURL(dataUrl).then((img) => {
        if (
          operationToken !== latexOperationToken.current
          || !canCommit()
        ) {
          img.dispose();
          return;
        }
        img.set({
          left: placement.x,
          top: placement.y,
          scaleX: 1 / 3,
          scaleY: 1 / 3,
        });
        const id = generateObjectId('latex');
        applyDefaults(img, id, TOOL_DEFINITIONS.latex.objectKind);
        setFabricMetadataValues(img, { latexSource, latexFontSize });
        finishSession();
        canvas.add(img);
        finishDrawing(img);
        setLatexPlacement(null);
      }).catch(() => {
        if (operationToken === latexOperationToken.current && canCommit()) {
          cancelSession();
          setLatexPlacement(null);
          setActiveTool('select');
        }
      });
    },
    [canvas, latexPlacement, finishDrawing, finishSession, cancelSession, setActiveTool],
  );

  const handleLatexCancel = useCallback(() => {
    latexOperationToken.current += 1;
    cancelSession();
    setLatexPlacement(null);
    setActiveTool('select');
  }, [cancelSession, setActiveTool]);

  return {
    latexPlacement,
    setLatexPlacement,
    handleLatexPlace,
    handleLatexCancel,
  };
}
