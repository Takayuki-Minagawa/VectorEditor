import { useId, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { useI18n } from '../i18n/useI18n';
import { formatReal, mmToUnit, unitToMm } from '../types';
import {
  executeArrayCopy,
  MAX_ARRAY_COPIES,
  MAX_TOTAL_ARRAY_OBJECTS,
  type ArrayCopySpec,
} from '../utils/arrayCopy';
import Dialog from './Dialog';

interface Props {
  onClose: () => void;
}

export default function ArrayCopyDialog({ onClose }: Props) {
  const canvas = useEditorStore((s) => s.canvas);
  const selectedObjectIds = useEditorStore((s) => s.selectedObjectIds);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const drawingMode = useEditorStore((s) => s.drawingMode);
  const cadUnit = useEditorStore((s) => s.cadUnit);
  const canvasWidth = useEditorStore((s) => s.canvasWidth);
  const canvasHeight = useEditorStore((s) => s.canvasHeight);
  const cadWidth = useEditorStore((s) => s.cadWidth);
  const cadHeight = useEditorStore((s) => s.cadHeight);
  const showToast = useEditorStore((s) => s.showToast);
  const t = useI18n((s) => s.t);

  const isCad = drawingMode === 'cad';
  const unit = isCad ? cadUnit : 'px';
  const docWidth = isCad ? cadWidth : canvasWidth;
  const docHeight = isCad ? cadHeight : canvasHeight;
  const toInternal = (val: number) => (isCad ? unitToMm(val, cadUnit) : val);
  const fromInternal = (val: number) => (
    isCad ? Number(formatReal(mmToUnit(val, cadUnit), cadUnit)) : Math.round(val * 100) / 100
  );
  const step = isCad ? (cadUnit === 'mm' ? 1 : cadUnit === 'cm' ? 0.1 : 0.001) : 1;

  const [mode, setMode] = useState<'rectangular' | 'polar'>('rectangular');
  const [rowsDraft, setRowsDraft] = useState('2');
  const [colsDraft, setColsDraft] = useState('3');
  const [spacingXDraft, setSpacingXDraft] = useState(() => String(fromInternal(isCad ? 200 : 80)));
  const [spacingYDraft, setSpacingYDraft] = useState(() => String(fromInternal(isCad ? 200 : 80)));
  const [countDraft, setCountDraft] = useState('6');
  const [angleDraft, setAngleDraft] = useState('360');
  const [centerXDraft, setCenterXDraft] = useState(() => String(fromInternal(docWidth / 2)));
  const [centerYDraft, setCenterYDraft] = useState(() => String(fromInternal(docHeight / 2)));
  const [rotateItems, setRotateItems] = useState(true);
  const [applying, setApplying] = useState(false);

  const rectTabId = useId();
  const polarTabId = useId();
  const panelId = useId();
  const rowsId = useId();
  const colsId = useId();
  const spacingXId = useId();
  const spacingYId = useId();
  const countId = useId();
  const angleId = useId();
  const centerXId = useId();
  const centerYId = useId();
  const rotateId = useId();

  const rows = Number(rowsDraft);
  const columns = Number(colsDraft);
  const spacingX = Number(spacingXDraft);
  const spacingY = Number(spacingYDraft);
  const count = Number(countDraft);
  const totalAngle = Number(angleDraft);
  const centerX = Number(centerXDraft);
  const centerY = Number(centerYDraft);

  const activeSelectionCount = Math.max(
    selectedObjectIds.length,
    canvas?.getActiveObjects().length ?? 0,
  );
  const hasSelection = activeSelectionCount > 0;

  const copyCount = mode === 'rectangular'
    ? (Number.isInteger(rows) && Number.isInteger(columns) && rows >= 1 && columns >= 1 ? rows * columns - 1 : 0)
    : (Number.isInteger(count) && count >= 2 ? count - 1 : 0);
  const totalObjectsCreated = copyCount * Math.max(1, activeSelectionCount);

  const valid = hasSelection && (
    mode === 'rectangular'
      ? (
        rowsDraft.trim() !== '' && colsDraft.trim() !== '' && spacingXDraft.trim() !== '' && spacingYDraft.trim() !== ''
        && Number.isInteger(rows) && rows >= 1
        && Number.isInteger(columns) && columns >= 1
        && Number.isFinite(spacingX) && Number.isFinite(spacingY)
        && copyCount >= 1 && copyCount <= MAX_ARRAY_COPIES
        && totalObjectsCreated <= MAX_TOTAL_ARRAY_OBJECTS
      )
      : (
        countDraft.trim() !== '' && angleDraft.trim() !== '' && centerXDraft.trim() !== '' && centerYDraft.trim() !== ''
        && Number.isInteger(count) && count >= 2
        && Number.isFinite(totalAngle) && totalAngle !== 0 && Math.abs(totalAngle) <= 360
        && Number.isFinite(centerX) && Number.isFinite(centerY)
        && copyCount >= 1 && copyCount <= MAX_ARRAY_COPIES
        && totalObjectsCreated <= MAX_TOTAL_ARRAY_OBJECTS
      )
  );

  const useCanvasCenter = () => {
    setCenterXDraft(String(fromInternal(docWidth / 2)));
    setCenterYDraft(String(fromInternal(docHeight / 2)));
  };

  const useSelectionCenter = () => {
    const active = canvas?.getActiveObject();
    if (!active) return;
    const center = active.getCenterPoint();
    setCenterXDraft(String(fromInternal(center.x)));
    setCenterYDraft(String(fromInternal(center.y)));
  };

  const handleApply = async () => {
    if (!canvas || !valid || applying) return;
    const active = canvas.getActiveObject();
    if (!active) {
      showToast(t('noSelection'), 'error');
      return;
    }

    const spec: ArrayCopySpec = mode === 'rectangular'
      ? {
        mode: 'rectangular',
        rows,
        columns,
        spacingX: toInternal(spacingX),
        spacingY: toInternal(spacingY),
      }
      : {
        mode: 'polar',
        count,
        totalAngleDeg: totalAngle,
        centerX: toInternal(centerX),
        centerY: toInternal(centerY),
        rotateItems,
      };

    setApplying(true);
    try {
      const created = await executeArrayCopy(canvas, active, spec, pushHistory);
      if (created > 0) {
        showToast(t('arrayCopyDone'), 'success');
      }
      onClose();
    } catch {
      showToast(t('arrayCopyError'), 'error');
    } finally {
      setApplying(false);
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      setMode((current) => (current === 'rectangular' ? 'polar' : 'rectangular'));
    }
  };

  return (
    <Dialog
      title={t('arrayCopyTitle')}
      onClose={onClose}
      closeLabel={t('cancel')}
      className="nm-dialog array-dialog"
      dismissible={!applying}
      closeOnOverlay={!applying}
      footer={(
        <div className="nm-actions">
          <button className="toolbar-btn nm-btn" onClick={handleApply} disabled={!valid || applying}>
            {t('arrayApply')}
          </button>
          <button className="toolbar-btn nm-btn nm-cancel" onClick={onClose} disabled={applying}>
            {t('cancel')}
          </button>
        </div>
      )}
    >
      <div className="modal-body">
        <div
          className="array-mode-tabs"
          role="tablist"
          aria-label={t('arrayCopyTitle')}
          onKeyDown={handleTabKeyDown}
        >
          <button
            id={rectTabId}
            type="button"
            role="tab"
            aria-selected={mode === 'rectangular'}
            aria-controls={panelId}
            tabIndex={mode === 'rectangular' ? 0 : -1}
            className={`toolbar-btn ${mode === 'rectangular' ? 'active' : ''}`}
            onClick={() => setMode('rectangular')}
          >
            {t('arrayRect')}
          </button>
          <button
            id={polarTabId}
            type="button"
            role="tab"
            aria-selected={mode === 'polar'}
            aria-controls={panelId}
            tabIndex={mode === 'polar' ? 0 : -1}
            className={`toolbar-btn ${mode === 'polar' ? 'active' : ''}`}
            onClick={() => setMode('polar')}
          >
            {t('arrayPolar')}
          </button>
        </div>

        <div
          id={panelId}
          role="tabpanel"
          aria-labelledby={mode === 'rectangular' ? rectTabId : polarTabId}
        >
          {mode === 'rectangular' ? (
            <>
              <div className="nm-row">
                <label htmlFor={rowsId}>{t('arrayRows')}</label>
                <input id={rowsId} type="number" min={1} max={MAX_ARRAY_COPIES + 1} step={1} value={rowsDraft} onChange={(e) => setRowsDraft(e.target.value)} data-autofocus />
              </div>
              <div className="nm-row">
                <label htmlFor={colsId}>{t('arrayCols')}</label>
                <input id={colsId} type="number" min={1} max={MAX_ARRAY_COPIES + 1} step={1} value={colsDraft} onChange={(e) => setColsDraft(e.target.value)} />
              </div>
              <div className="nm-row">
                <label htmlFor={spacingXId}>{t('arraySpacingX')} ({unit})</label>
                <input id={spacingXId} type="number" step={step} value={spacingXDraft} onChange={(e) => setSpacingXDraft(e.target.value)} />
              </div>
              <div className="nm-row">
                <label htmlFor={spacingYId}>{t('arraySpacingY')} ({unit})</label>
                <input id={spacingYId} type="number" step={step} value={spacingYDraft} onChange={(e) => setSpacingYDraft(e.target.value)} />
              </div>
            </>
          ) : (
            <>
              <div className="nm-row">
                <label htmlFor={countId}>{t('arrayTotalCount')}</label>
                <input id={countId} type="number" min={2} max={MAX_ARRAY_COPIES + 1} step={1} value={countDraft} onChange={(e) => setCountDraft(e.target.value)} data-autofocus />
              </div>
              <div className="nm-row">
                <label htmlFor={angleId}>{t('arrayTotalAngle')}</label>
                <input id={angleId} type="number" min={-360} max={360} step={15} value={angleDraft} onChange={(e) => setAngleDraft(e.target.value)} />
              </div>
              <div className="nm-row">
                <label htmlFor={centerXId}>{t('arrayCenterX')} ({unit})</label>
                <input id={centerXId} type="number" step={step} value={centerXDraft} onChange={(e) => setCenterXDraft(e.target.value)} />
              </div>
              <div className="nm-row">
                <label htmlFor={centerYId}>{t('arrayCenterY')} ({unit})</label>
                <input id={centerYId} type="number" step={step} value={centerYDraft} onChange={(e) => setCenterYDraft(e.target.value)} />
              </div>
              <div className="array-center-actions">
                <button type="button" className="toolbar-btn" onClick={useCanvasCenter}>
                  {t('arrayUseCanvasCenter')}
                </button>
                <button type="button" className="toolbar-btn" onClick={useSelectionCenter} disabled={!hasSelection}>
                  {t('arrayUseSelectionCenter')}
                </button>
              </div>
              <div className="nm-row">
                <label htmlFor={rotateId} className="array-check-label">
                  <input id={rotateId} type="checkbox" checked={rotateItems} onChange={(e) => setRotateItems(e.target.checked)} />
                  <span>{t('arrayRotateItems')}</span>
                </label>
              </div>
            </>
          )}
        </div>

        <p className="array-summary">
          {t('arrayCopyCount')}: {copyCount}
          {activeSelectionCount > 1 ? ` (${totalObjectsCreated})` : ''}
          {copyCount > MAX_ARRAY_COPIES
            ? ` (${t('arrayMaxWarning')} ${MAX_ARRAY_COPIES})`
            : totalObjectsCreated > MAX_TOTAL_ARRAY_OBJECTS
              ? ` (${t('arrayMaxWarning')} ${MAX_TOTAL_ARRAY_OBJECTS})`
              : ''}
        </p>
      </div>
    </Dialog>
  );
}
