import { initializeObjectLayer } from '../utils/cadLayers';
import { useEffect, useLayoutEffect, useRef, useCallback, useState } from 'react';
import * as fabric from 'fabric';
import { useEditorStore } from '../store/useEditorStore';
import { useUiStore } from '../store/useUiStore';
import Navigator from './Navigator';
import { scrollOffsetAfterZoom } from '../utils/navigatorGeometry';
import { RULER_SIZE } from '../utils/rulerGeometry';
import { useI18n } from '../i18n/useI18n';
import { mmToUnit, unitToMm, formatReal } from '../types';
import type { ToolType } from '../types';
import { TOOL_DEFINITIONS } from '../domain/tools';
import { bezierPathData } from '../utils/bezierPath';
import {
  ensureObjectId,
  generateObjectId,
} from '../utils/objectIds';
import { disposeAll } from '../utils/disposers';
import { applyOrtho, ORTHO_TOOLS, snapVal } from '../utils/drawingGeometry';
import {
  applyObjectDefaults as applyDefaults,
  createShapeOnDrag,
  type ShapeSemanticOptions,
} from '../utils/shapeFactory';
import { useCadViewport } from '../hooks/useCadViewport';
import { sessionSnapBasePoint, useDrawingSession } from '../hooks/useDrawingSession';
import { useRafCursorPosition } from '../hooks/useRafCursorPosition';
import { useAltDragClone } from '../hooks/useAltDragClone';
import { useNodeEditTool } from '../hooks/useNodeEditTool';
import { useLatexPlacement } from '../hooks/useLatexPlacement';
import {
  findCadSnap,
  snapCandidateToAnchor,
  type CadSnapCandidate,
} from '../utils/cadSnapping';
import type { SemanticAnchor } from '../utils/fabricObjectMetadata';
import { setFabricMetadataValues } from '../utils/fabricObjectMetadata';
import { updateLinkedSemanticObjects } from '../utils/semanticObjects';
import { applyEditorStyle, loadCurrentEditorStyle } from '../utils/stylePresets';
import { computeSmartGuideSnap, type SmartGuideLine } from '../utils/smartGuides';
import { applyStretchToCanvas, normalizeDragRect, type DragRect } from '../utils/stretch';
import { renderCanvasOverlays } from '../utils/canvasOverlay';
import LatexDialog from './LatexDialog';
import Ruler, { RulerCorner } from './Rulers';
import StretchDialog from './StretchDialog';
import MeasurePopup from './MeasurePopup';
import type { MeasureResult } from './MeasurePopup';
import IllustrationGrid from './IllustrationGrid';

const PREVIEW_PATH_STYLE = {
  stroke: '#1F4E79',
  strokeWidth: 2,
  strokeDashArray: [5, 4] as number[],
  selectable: false,
  evented: false,
  objectCaching: false,
};

export default function Canvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const setCanvas = useEditorStore((s) => s.setCanvas);
  const storeCanvas = useEditorStore((s) => s.canvas);
  const canvasWidth = useEditorStore((s) => s.canvasWidth);
  const canvasHeight = useEditorStore((s) => s.canvasHeight);
  const backgroundColor = useEditorStore((s) => s.backgroundColor);
  const zoom = useEditorStore((s) => s.zoom);
  const gridVisible = useEditorStore((s) => s.gridVisible);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const setSelectedObjectIds = useEditorStore((s) => s.setSelectedObjectIds);
  const activeTool = useEditorStore((s) => s.activeTool);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const gridSize = useEditorStore((s) => s.gridSize);
  const snapToGrid = useEditorStore((s) => s.snapToGrid);
  const drawingMode = useEditorStore((s) => s.drawingMode);
  const cadWidth = useEditorStore((s) => s.cadWidth);
  const cadHeight = useEditorStore((s) => s.cadHeight);
  const showRulers = useEditorStore((s) => s.showRulers);
  const t = useI18n((s) => s.t);

  // Smart guide lines to render (set during object:moving)
  const smartGuideLines = useRef<SmartGuideLine[]>([]);
  const osnapMarker = useRef<CadSnapCandidate | null>(null);
  const [measureResult, setMeasureResult] = useState<MeasureResult | null>(null);
  // Wrapper element exposed as state so rulers receive it without reading a ref during render
  const [wrapperEl, setWrapperEl] = useState<HTMLDivElement | null>(null);
  const navigatorOpen = useUiStore((s) => s.navigatorOpen);
  const setWrapperRef = useCallback((el: HTMLDivElement | null) => {
    wrapperRef.current = el;
    setWrapperEl(el);
  }, []);

  // Stretch tool state
  const [stretchBox, setStretchBox] = useState<DragRect | null>(null);

  const {
    isPanning,
    lastPanPoint,
    spacePressed,
    viewport,
    notifyViewportChange,
  } = useCadViewport({
    canvas: storeCanvas,
    wrapperRef,
    drawingMode,
    zoom,
    canvasWidth,
    canvasHeight,
    backgroundColor,
    cadWidth,
    cadHeight,
    gridVisible,
    gridSize,
  });

  const drawingSession = useDrawingSession(storeCanvas);
  const {
    sessionRef,
    startDragging,
    startPolyline,
    addBezierNode,
    startMeasuring,
    startStretching,
    startLatexPlacement,
    setPreview,
    finishSession,
    cancelSession,
    renderPreview,
  } = drawingSession;
  const { scheduleCursorPosition, clearCursorPosition } = useRafCursorPosition();
  const previousTool = useRef(activeTool);

  useEffect(() => {
    if (previousTool.current === activeTool) return;
    cancelSession();
    if (fabricRef.current) fabricRef.current.selection = activeTool === 'select';
    osnapMarker.current = null;
    previousTool.current = activeTool;
  }, [activeTool, cancelSession]);

  const snap = useCallback(
    (v: number) => (snapToGrid ? snapVal(v, gridSize) : v),
    [snapToGrid, gridSize],
  );

  const resolveDrawingPoint = useCallback((
    canvas: fabric.Canvas,
    rawPoint: { x: number; y: number },
    allowObjectSnap = true,
    basePoint: { x: number; y: number } | null = null,
  ): { point: { x: number; y: number }; anchor: SemanticAnchor } => {
    if (drawingMode === 'cad' && allowObjectSnap) {
      const candidate = findCadSnap(canvas.getObjects(), rawPoint, 10 / canvas.getZoom(), {
        basePoint,
        kinds: new Set(useUiStore.getState().osnapKinds),
      });
      osnapMarker.current = candidate;
      if (candidate) {
        return { point: candidate.point, anchor: snapCandidateToAnchor(candidate) };
      }
    } else {
      osnapMarker.current = null;
    }

    const point = { x: snap(rawPoint.x), y: snap(rawPoint.y) };
    return { point, anchor: { x: point.x, y: point.y } };
  }, [drawingMode, snap]);

  const finishDrawing = useCallback(
    (obj: fabric.FabricObject) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      obj.setCoords();
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
      setActiveTool('select');
      pushHistory();
    },
    [setActiveTool, pushHistory],
  );

  const {
    latexPlacement,
    setLatexPlacement,
    handleLatexPlace,
    handleLatexCancel,
  } = useLatexPlacement({
    canvas: storeCanvas,
    activeTool,
    finishSession,
    cancelSession,
    finishDrawing,
    setActiveTool,
  });

  useAltDragClone(storeCanvas, pushHistory);
  useNodeEditTool({
    canvas: storeCanvas,
    activeTool,
    pushHistory,
    t,
  });

  const getDimensionLabel = useCallback((distance: number) => {
    const { drawingMode: dm, cadUnit: cu } = useEditorStore.getState();
    return dm === 'cad'
      ? `${formatReal(mmToUnit(distance, cu), cu)} ${cu}`
      : Math.round(distance).toString();
  }, []);

  const createDraggedShape = useCallback(
    (
      tool: ToolType,
      startX: number,
      startY: number,
      endX: number,
      endY: number,
      semanticOptions?: ShapeSemanticOptions,
    ) => {
      const state = useEditorStore.getState();
      const dimensionUnit = tool === 'dimension' && state.drawingMode === 'cad'
        ? state.cadUnit
        : undefined;
      const dimensionPrecision = dimensionUnit === 'm' ? 3 : dimensionUnit === 'cm' ? 1 : 0;
      return createShapeOnDrag(
        tool,
        startX,
        startY,
        endX,
        endY,
        getDimensionLabel,
        {
          ...semanticOptions,
          dimensionUnit,
          dimensionPrecision: tool === 'dimension' ? dimensionPrecision : undefined,
        },
      );
    },
    [getDimensionLabel],
  );

  // Initialize canvas
  useEffect(() => {
    if (!canvasRef.current || fabricRef.current) return;

    const canvas = new fabric.Canvas(canvasRef.current, {
      width: canvasWidth,
      height: canvasHeight,
      backgroundColor,
      selection: true,
      preserveObjectStacking: true,
      controlsAboveOverlay: true,
    });

    // Customize default controls for rotation handle
    fabric.FabricObject.prototype.set({
      cornerColor: '#2196F3',
      cornerStyle: 'circle',
      cornerSize: 8,
      transparentCorners: false,
      borderColor: '#2196F3',
      borderScaleFactor: 1.5,
      padding: 4,
    });

    fabricRef.current = canvas;
    setCanvas(canvas);

    // Initial history
    const historyTimer = window.setTimeout(() => {
      useEditorStore.getState().pushHistory();
    }, 100);

    return () => {
      window.clearTimeout(historyTimer);
      canvas.dispose();
      fabricRef.current = null;
      setCanvas(null);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    return canvas.on('object:added', ({ target }) => {
      const state = useEditorStore.getState();
      if (!state.isRestoring) initializeObjectLayer(canvas, target, state.drawingMode === 'cad');
    });
  }, [storeCanvas]);

  // Selection events
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const updateSelection = () => {
      const active = canvas.getActiveObjects();
      const ids = active.map((obj) => ensureObjectId(obj));
      setSelectedObjectIds(ids);
    };

    const clearSelection = () => setSelectedObjectIds([]);

    // Keep linked dimensions/connectors current before committing history.
    const handleObjectModified = (opt: { target?: fabric.FabricObject }) => {
      const changedId = opt.target
        && !(opt.target instanceof fabric.Group || opt.target instanceof fabric.ActiveSelection)
        ? ensureObjectId(opt.target)
        : undefined;
      updateLinkedSemanticObjects(canvas, getDimensionLabel, changedId);
      pushHistory();
    };

    // Freehand pencil: assign id and record history when a stroke is finished
    const handlePathCreated = (opt: { path?: fabric.FabricObject }) => {
      const path = opt.path as fabric.FabricObject | undefined;
      if (!path) return;
      path.set({ id: generateObjectId('pencil') } as Partial<fabric.FabricObject>);
      setFabricMetadataValues(path, {
        id: (path as fabric.FabricObject & { id: string }).id,
        objectKind: TOOL_DEFINITIONS.pencil.objectKind,
      });
      pushHistory();
    };

    // Shift: constrain rotation to 15-degree steps
    const handleObjectRotating = (opt: fabric.BasicTransformEvent & { target: fabric.FabricObject }) => {
      if (opt.e.shiftKey && opt.target) {
        const angle = opt.target.angle || 0;
        opt.target.set({ angle: Math.round(angle / 15) * 15 });
      }
    };

    return disposeAll([
      canvas.on('selection:created', updateSelection),
      canvas.on('selection:updated', updateSelection),
      canvas.on('selection:cleared', clearSelection),
      canvas.on('object:modified', handleObjectModified),
      canvas.on('path:created', handlePathCreated),
      canvas.on('object:rotating', handleObjectRotating),
    ]);
  }, [setSelectedObjectIds, pushHistory, getDimensionLabel]);

  // Grid snap on object moving
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const handleMoving = (opt: fabric.BasicTransformEvent & { target: fabric.FabricObject }) => {
      if (!snapToGrid || !opt.target) return;
      const obj = opt.target as fabric.FabricObject;
      obj.set({
        left: snapVal(obj.left || 0, gridSize),
        top: snapVal(obj.top || 0, gridSize),
      });
      obj.setCoords();
    };

    return canvas.on('object:moving', handleMoving);
  }, [snapToGrid, gridSize]);

  // Smart guides: snap to other objects' edges/centers + guide lines
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const SNAP_THRESHOLD_PX = 6;

    const handleMoving = (opt: fabric.BasicTransformEvent & { target: fabric.FabricObject }) => {
      const target = opt.target as fabric.FabricObject | undefined;
      if (!target) return;
      const snapThreshold = SNAP_THRESHOLD_PX / Math.max(canvas.getZoom(), 0.001);
      const { snapToObjects, snapToGuides, guides } = useEditorStore.getState();
      const otherBounds = snapToObjects
        ? canvas.getObjects()
          .filter((obj) => obj !== target && !(target as fabric.ActiveSelection)?.getObjects?.()?.includes(obj))
          .map((obj) => obj.getBoundingRect())
        : [];
      const result = computeSmartGuideSnap({
        targetBound: target.getBoundingRect(),
        otherBounds,
        guides,
        snapThreshold,
        snapToObjects,
        snapToGuides,
      });

      if (result.snapDx !== 0 || result.snapDy !== 0) {
        target.set({
          left: (target.left || 0) + result.snapDx,
          top: (target.top || 0) + result.snapDy,
        });
        target.setCoords();
      }

      smartGuideLines.current = result.guides;
      canvas.requestRenderAll();
    };

    const handleMoveEnd = () => {
      if (smartGuideLines.current.length > 0) {
        smartGuideLines.current = [];
        canvas.requestRenderAll();
      }
    };

    return disposeAll([
      canvas.on('object:moving', handleMoving),
      canvas.on('object:modified', handleMoveEnd),
      canvas.on('selection:cleared', handleMoveEnd),
    ]);
  }, []);

  // Associative dimensions and connectors follow their referenced shapes
  // during the gesture, not only after mouse-up.
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const updateLinked = (opt: { target?: fabric.FabricObject }) => {
      const target = opt.target;
      if (!target) return;
      target.setCoords();
      const changedId = target instanceof fabric.Group || target instanceof fabric.ActiveSelection
        ? undefined
        : ensureObjectId(target);
      updateLinkedSemanticObjects(canvas, getDimensionLabel, changedId);
    };
    return disposeAll([
      canvas.on('object:moving', updateLinked),
      canvas.on('object:scaling', updateLinked),
      canvas.on('object:rotating', updateLinked),
    ]);
  }, [getDimensionLabel]);

  // Drawing logic
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const commitBezier = (closed: boolean) => {
      const session = sessionRef.current;
      if (session.kind !== 'bezier' || session.nodes.length < (closed ? 3 : 2)) return;
      const nodes = session.nodes.filter((node, index, items) => index === 0
        || Math.hypot(node.x - items[index - 1].x, node.y - items[index - 1].y) > 1e-6);
      if (nodes.length < (closed ? 3 : 2)) return;
      const path = new fabric.Path(bezierPathData(nodes, closed), {
        fill: closed ? '#D9EAF7' : 'transparent', stroke: '#1F4E79', strokeWidth: 2,
      });
      applyEditorStyle(path, loadCurrentEditorStyle(closed ? 'shape' : 'line'));
      applyDefaults(path, generateObjectId('bezier'), TOOL_DEFINITIONS.bezier.objectKind);
      const modes = Object.fromEntries(nodes.map((node, index) => [String(index), node.mode]));
      if (closed) modes[String(nodes.length)] = nodes[0].mode;
      setFabricMetadataValues(path, { bezierNodeModes: modes });
      finishSession();
      canvas.add(path);
      finishDrawing(path);
    };

    const constrainPoint = (
      tool: ToolType,
      start: { x: number; y: number },
      resolved: { point: { x: number; y: number }; anchor: SemanticAnchor },
      event: MouseEvent,
    ) => {
      const ortho = useEditorStore.getState().orthoMode || event.shiftKey;
      if (!ortho || !ORTHO_TOOLS.includes(tool)) return resolved;
      const constrained = applyOrtho(start.x, start.y, resolved.point.x, resolved.point.y);
      if (constrained.x === resolved.point.x && constrained.y === resolved.point.y) return resolved;
      osnapMarker.current = null;
      return { point: constrained, anchor: { x: constrained.x, y: constrained.y } };
    };

    const handleMouseDown = (opt: fabric.TPointerEventInfo) => {
      // CAD pan: Space+left click or middle mouse button
      const currentMode = useEditorStore.getState().drawingMode;
      if (currentMode === 'cad' && (spacePressed.current || (opt.e as MouseEvent).button === 1)) {
        isPanning.current = true;
        lastPanPoint.current = { x: (opt.e as MouseEvent).clientX, y: (opt.e as MouseEvent).clientY };
        canvas.defaultCursor = 'grabbing';
        return;
      }

      if (activeTool === 'select' || activeTool === 'nodeEdit' || activeTool === 'pencil' || activeTool === 'calibrate' || activeTool === 'distanceMeasure' || activeTool === 'angleMeasure') return;
      const rawPointer = canvas.getScenePoint(opt.e);
      const resolved = resolveDrawingPoint(
        canvas,
        rawPointer,
        true,
        sessionSnapBasePoint(sessionRef.current),
      );
      const pointer = resolved.point;

      if (activeTool === 'measure') {
        startMeasuring(pointer);
        return;
      }

      if (activeTool === 'stretch') {
        startStretching(pointer);
        return;
      }

      if (activeTool === 'latex') {
        startLatexPlacement(pointer);
        setLatexPlacement({ x: pointer.x, y: pointer.y });
        return;
      }

      if (activeTool === 'column') {
        const editorStyle = loadCurrentEditorStyle('shape');
        const sz = gridSize > 0 ? gridSize : 20;
        const id = generateObjectId('column');
        const col = new fabric.Rect({
          left: pointer.x,
          top: pointer.y,
          originX: 'center',
          originY: 'center',
          width: sz,
          height: sz,
          fill: '#333333',
          stroke: '#111111',
          strokeWidth: 1,
        });
        applyEditorStyle(col, editorStyle);
        applyDefaults(col, id, TOOL_DEFINITIONS.column.objectKind);
        canvas.add(col);
        finishDrawing(col);
        return;
      }

      if (activeTool === 'polygon' || activeTool === 'polyline') {
        // The second press of the finishing double-click must not add a
        // vertex: with the previous vertex as snap base it can resolve to a
        // different point than the first press did.
        if (sessionRef.current.kind === 'polyline' && (opt.e as MouseEvent).detail > 1) return;
        startPolyline(activeTool, pointer, resolved.anchor);
        return;
      }

      if (activeTool === 'bezier') {
        const session = sessionRef.current;
        if (session.kind === 'bezier' && session.nodes.length >= 3) {
          const first = session.nodes[0];
          if (Math.hypot(pointer.x - first.x, pointer.y - first.y) <= 10 / Math.max(canvas.getZoom(), .001)) {
            commitBezier(true);
            return;
          }
        }
        if ((opt.e as MouseEvent).detail > 1) return;
        addBezierNode(pointer);
        return;
      }

      if (activeTool === 'text') {
        const editorStyle = loadCurrentEditorStyle('text');
        const id = generateObjectId('text');
        const textbox = new fabric.Textbox(t('defaultText'), {
          left: pointer.x,
          top: pointer.y,
          originX: 'left',
          originY: 'top',
          width: 200,
          fontSize: editorStyle.fontSize,
          fontFamily: editorStyle.fontFamily,
          fontWeight: editorStyle.fontWeight,
          fontStyle: editorStyle.fontStyle as '' | 'normal' | 'italic' | 'oblique',
          fill: editorStyle.fill,
          editable: true,
        });
        applyDefaults(textbox, id, TOOL_DEFINITIONS.text.objectKind);
        canvas.add(textbox);
        finishDrawing(textbox);
        return;
      }

      startDragging(activeTool, pointer, resolved.anchor);
    };

    const handleMouseMove = (opt: fabric.TPointerEventInfo) => {
      if (isPanning.current) {
        const vpt = canvas.viewportTransform;
        if (vpt) {
          vpt[4] += (opt.e as MouseEvent).clientX - lastPanPoint.current.x;
          vpt[5] += (opt.e as MouseEvent).clientY - lastPanPoint.current.y;
          lastPanPoint.current = { x: (opt.e as MouseEvent).clientX, y: (opt.e as MouseEvent).clientY };
          canvas.setViewportTransform(vpt);
          notifyViewportChange();
        }
        return;
      }

      const cursorPoint = canvas.getScenePoint(opt.e);
      scheduleCursorPosition(cursorPoint);

      const session = sessionRef.current;
      if (session.kind === 'idle') {
        if (activeTool !== 'select' && activeTool !== 'nodeEdit' && activeTool !== 'pencil') {
          resolveDrawingPoint(canvas, cursorPoint);
          canvas.requestRenderAll();
        } else {
          osnapMarker.current = null;
        }
        return;
      }
      if (session.kind === 'placingLatex') {
        osnapMarker.current = null;
        return;
      }
      let resolved = resolveDrawingPoint(
        canvas,
        cursorPoint,
        true,
        sessionSnapBasePoint(session),
      );

      if (session.kind === 'polyline') {
        const preview = new fabric.Polyline([...session.points, resolved.point], {
          fill: '',
          ...PREVIEW_PATH_STYLE,
        });
        setPreview(preview);
        return;
      }

      if (session.kind === 'bezier') {
        if (session.dragging) {
          const node = session.nodes[session.nodes.length - 1];
          if (Math.hypot(resolved.point.x - node.x, resolved.point.y - node.y) > 2 / Math.max(canvas.getZoom(), .001)) {
            node.outgoing = { ...resolved.point };
            node.incoming = { x: 2 * node.x - resolved.point.x, y: 2 * node.y - resolved.point.y };
            node.mode = 'smooth';
          }
        }
        const preview = new fabric.Path(bezierPathData(session.nodes, false, session.dragging ? undefined : resolved.point), {
          fill: 'transparent',
          ...PREVIEW_PATH_STYLE,
        });
        setPreview(preview);
        return;
      }

      if (session.kind === 'measuring' || session.kind === 'stretching') {
        const { left, top, width, height } = normalizeDragRect(session.start, resolved.point);
        setPreview(new fabric.Rect({
          left,
          top,
          originX: 'left',
          originY: 'top',
          width,
          height,
          fill: session.kind === 'measuring'
            ? 'rgba(66,133,244,0.15)'
            : 'rgba(255,152,0,0.15)',
          stroke: session.kind === 'measuring' ? '#4285f4' : '#ff9800',
          strokeWidth: 1,
          strokeDashArray: [4, 4],
          selectable: false,
          evented: false,
          objectCaching: false,
        }));
        return;
      }

      resolved = constrainPoint(session.tool, session.start, resolved, opt.e as MouseEvent);
      const preview = createDraggedShape(
        session.tool,
        session.start.x,
        session.start.y,
        resolved.point.x,
        resolved.point.y,
        {
          start: session.startAnchor,
          end: resolved.anchor,
          connectorRoute: (opt.e as MouseEvent).altKey ? 'elbow' : 'straight',
        },
      );
      if (preview) {
        preview.set({ selectable: false, evented: false, objectCaching: false });
      }
      setPreview(preview);
    };

    const handleMouseUp = (opt: fabric.TPointerEventInfo) => {
      if (isPanning.current) {
        isPanning.current = false;
        const tool = useEditorStore.getState().activeTool;
        canvas.defaultCursor = spacePressed.current ? 'grab' : (tool === 'select' ? 'default' : 'crosshair');
        notifyViewportChange();
        return;
      }

      const session = sessionRef.current;
      if (session.kind === 'bezier') {
        session.dragging = false;
        return;
      }
      if (session.kind === 'idle' || session.kind === 'polyline' || session.kind === 'placingLatex') return;
      let resolved = resolveDrawingPoint(
        canvas,
        canvas.getScenePoint(opt.e),
        true,
        sessionSnapBasePoint(session),
      );

      if (session.kind === 'stretching') {
        finishSession();
        const rect = normalizeDragRect(session.start, resolved.point);
        if (rect.width >= 2 || rect.height >= 2) {
          setStretchBox(rect);
        }
        return;
      }

      if (session.kind === 'measuring') {
        finishSession();
        const { left, top, width, height } = normalizeDragRect(session.start, resolved.point);
        if (width >= 2 || height >= 2) {
          const {
            drawingMode: mode,
            canvasHeight: currentCanvasHeight,
            cadHeight: currentCadHeight,
          } = useEditorStore.getState();
          const docHeight = mode === 'cad' ? currentCadHeight : currentCanvasHeight;
          const latexX = Math.round(left);
          const latexY = Math.round(docHeight - (top + height));
          setMeasureResult({
            x: latexX,
            y: latexY,
            width: Math.round(width),
            height: Math.round(height),
          });
        }
        setActiveTool('select');
        return;
      }

      resolved = constrainPoint(session.tool, session.start, resolved, opt.e as MouseEvent);
      finishSession();
      const shape = createDraggedShape(
        session.tool,
        session.start.x,
        session.start.y,
        resolved.point.x,
        resolved.point.y,
        {
          start: session.startAnchor,
          end: resolved.anchor,
          connectorRoute: (opt.e as MouseEvent).altKey ? 'elbow' : 'straight',
        },
      );

      if (shape) {
        canvas.add(shape);
        finishDrawing(shape);
      }
    };

    const handleDblClick = () => {
      const session = sessionRef.current;
      if (session.kind === 'bezier') { commitBezier(false); return; }
      if (session.kind !== 'polyline') return;
      const epsilon = 1 / Math.max(canvas.getZoom(), 0.001);
      const points = session.points.filter((point, index, values) => {
        if (index === 0) return true;
        const previous = values[index - 1];
        return Math.hypot(point.x - previous.x, point.y - previous.y) > epsilon;
      });
      const minimumPoints = session.tool === 'polygon' ? 3 : 2;
      if (points.length >= minimumPoints) {
        const id = generateObjectId(session.tool);
        let obj: fabric.FabricObject;
        if (session.tool === 'polygon') {
          obj = new fabric.Polygon(points, {
            fill: '#D9EAF7',
            stroke: '#1F4E79',
            strokeWidth: 2,
          });
        } else {
          obj = new fabric.Polyline(points, {
            fill: '',
            stroke: '#1F4E79',
            strokeWidth: 2,
          });
        }
        applyEditorStyle(obj, loadCurrentEditorStyle(session.tool === 'polyline' ? 'line' : 'shape'));
        applyDefaults(obj, id, TOOL_DEFINITIONS[session.tool].objectKind);
        finishSession();
        canvas.add(obj);
        finishDrawing(obj);
      }
    };

    const handleMouseOut = () => {
      osnapMarker.current = null;
      clearCursorPosition();
      canvas.requestRenderAll();
    };

    const handleBezierKeyDown = (event: KeyboardEvent) => {
      const session = sessionRef.current;
      if (session.kind !== 'bezier' || event.target instanceof HTMLElement
        && event.target.closest('input,textarea,[contenteditable="true"],[role="dialog"]')) return;
      if (event.key === 'Enter') commitBezier(false);
      else if (event.key === 'Backspace') {
        session.nodes.pop();
        if (!session.nodes.length) cancelSession();
        else setPreview(new fabric.Path(bezierPathData(session.nodes), { fill: 'transparent', ...PREVIEW_PATH_STYLE }));
      } else if (event.key === 'Escape') cancelSession();
      else return;
      event.preventDefault(); event.stopPropagation();
    };

    window.addEventListener('keydown', handleBezierKeyDown, true);

    return disposeAll([
      () => window.removeEventListener('keydown', handleBezierKeyDown, true),
      canvas.on('mouse:down', handleMouseDown),
      canvas.on('mouse:move', handleMouseMove),
      canvas.on('mouse:up', handleMouseUp),
      canvas.on('mouse:dblclick', handleDblClick),
      canvas.on('mouse:out', handleMouseOut),
    ]);
  }, [
    activeTool,
    createDraggedShape,
    finishDrawing,
    setActiveTool,
    t,
    gridSize,
    isPanning,
    lastPanPoint,
    spacePressed,
    notifyViewportChange,
    resolveDrawingPoint,
    sessionRef,
    startDragging,
    startPolyline,
    addBezierNode,
    startMeasuring,
    startStretching,
    startLatexPlacement,
    setPreview,
    finishSession,
    cancelSession,
    scheduleCursorPosition,
    clearCursorPosition,
    setLatexPlacement,
  ]);

  // Render smart guide lines and stored guide lines via after:render
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const handler = () => {
      const vpt = canvas.viewportTransform;
      const { guides, drawingMode: currentMode } = useEditorStore.getState();
      renderCanvasOverlays(canvas.getContext(), {
        guides,
        smartGuides: smartGuideLines.current,
        renderPreview,
        osnapMarker: osnapMarker.current,
        isCadMode: currentMode === 'cad',
        viewport: {
          zoom: canvas.getZoom(),
          panX: vpt?.[4] ?? 0,
          panY: vpt?.[5] ?? 0,
          width: canvas.width || 0,
          height: canvas.height || 0,
        },
      });
    };

    return canvas.on('after:render', handler);
  }, [renderPreview]);

  const handleStretchApply = (inputDx: number, inputDy: number) => {
    const canvas = fabricRef.current;
    if (!canvas || !stretchBox) return;

    const { drawingMode: dm, cadUnit: cu } = useEditorStore.getState();
    const isCad = dm === 'cad';

    const dx = isCad ? unitToMm(inputDx, cu) : inputDx;
    const dy = isCad ? unitToMm(inputDy, cu) : inputDy;

    if (dx === 0 && dy === 0) {
      setStretchBox(null);
      setActiveTool('select');
      return;
    }

    applyStretchToCanvas(canvas, stretchBox, dx, dy);
    updateLinkedSemanticObjects(canvas, getDimensionLabel);
    canvas.requestRenderAll();
    pushHistory();
    setStretchBox(null);
    setActiveTool('select');
  };

  const handleStretchCancel = () => {
    setStretchBox(null);
    setActiveTool('select');
  };

  const isCadMode = drawingMode === 'cad';

  // Zooming an illustration resizes the page inside the scrolling wrapper;
  // keep the page point at the centre of the view where it was.
  // This reads the scroll offset before Fabric shrinks its own container (a
  // passive effect in useCadViewport), i.e. before the browser clamps it.
  const previousZoom = useRef(zoom);
  useLayoutEffect(() => {
    const before = previousZoom.current;
    previousZoom.current = zoom;
    if (isCadMode || !wrapperEl || before === zoom) return;
    wrapperEl.scrollTo(
      scrollOffsetAfterZoom(wrapperEl.scrollLeft, wrapperEl.clientWidth, canvasWidth, before, zoom),
      scrollOffsetAfterZoom(wrapperEl.scrollTop, wrapperEl.clientHeight, canvasHeight, before, zoom),
    );
  }, [canvasHeight, canvasWidth, isCadMode, wrapperEl, zoom]);

  return (
    <div className="canvas-area">
    <div className={`canvas-wrapper ${isCadMode ? 'cad-mode' : ''}`} ref={setWrapperRef}>
      {showRulers && (
        <>
          <RulerCorner />
          <Ruler
            orientation="h"
            canvasEl={wrapperEl}
            fabricCanvas={storeCanvas}
            viewport={viewport}
          />
          <Ruler
            orientation="v"
            canvasEl={wrapperEl}
            fabricCanvas={storeCanvas}
            viewport={viewport}
          />
        </>
      )}
      <div
        className="canvas-container"
        style={isCadMode ? {
          width: '100%',
          height: '100%',
          position: 'relative',
        } : {
          width: canvasWidth * zoom,
          height: canvasHeight * zoom,
          position: 'relative',
        }}
      >
        <canvas ref={canvasRef} />
        <IllustrationGrid
          visible={gridVisible && !isCadMode}
          canvasWidth={canvasWidth}
          canvasHeight={canvasHeight}
          zoom={zoom}
          gridSize={gridSize}
        />
      </div>

      {latexPlacement
        && activeTool === 'latex'
        && (
        <LatexDialog
          onPlace={handleLatexPlace}
          onCancel={handleLatexCancel}
        />
      )}

      {stretchBox && (
        <StretchDialog
          onApply={handleStretchApply}
          onCancel={handleStretchCancel}
        />
      )}

      {measureResult && (
        <MeasurePopup result={measureResult} onClose={() => setMeasureResult(null)} />
      )}
    </div>
    {navigatorOpen && (
      <Navigator
        canvas={storeCanvas}
        wrapper={wrapperEl}
        viewport={viewport}
        onViewportChange={notifyViewportChange}
        rulerInset={showRulers ? RULER_SIZE : 0}
      />
    )}
    </div>
  );
}
