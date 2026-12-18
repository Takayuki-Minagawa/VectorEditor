import { useId, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { useI18n } from '../i18n/useI18n';
import { formatReal, mmToUnit, unitToMm } from '../types';
import Dialog from './Dialog';

interface Props {
  onClose: () => void;
}

export default function GuideManagerDialog({ onClose }: Props) {
  const canvas = useEditorStore((s) => s.canvas);
  const guides = useEditorStore((s) => s.guides);
  const addGuide = useEditorStore((s) => s.addGuide);
  const removeGuide = useEditorStore((s) => s.removeGuide);
  const clearGuides = useEditorStore((s) => s.clearGuides);
  const drawingMode = useEditorStore((s) => s.drawingMode);
  const cadUnit = useEditorStore((s) => s.cadUnit);
  const canvasWidth = useEditorStore((s) => s.canvasWidth);
  const canvasHeight = useEditorStore((s) => s.canvasHeight);
  const cadWidth = useEditorStore((s) => s.cadWidth);
  const cadHeight = useEditorStore((s) => s.cadHeight);
  const t = useI18n((s) => s.t);

  const isCad = drawingMode === 'cad';
  const unit = isCad ? cadUnit : 'px';
  const docWidth = isCad ? cadWidth : canvasWidth;
  const docHeight = isCad ? cadHeight : canvasHeight;
  const toInternal = (val: number) => (isCad ? unitToMm(val, cadUnit) : val);
  const fromInternal = (val: number) => (
    isCad ? formatReal(mmToUnit(val, cadUnit), cadUnit) : String(Math.round(val * 100) / 100)
  );
  const step = isCad ? (cadUnit === 'mm' ? 1 : cadUnit === 'cm' ? 0.1 : 0.001) : 1;

  const [orientation, setOrientation] = useState<'h' | 'v'>('h');
  const [positionDraft, setPositionDraft] = useState(() => fromInternal(docHeight / 2));

  const orientationId = useId();
  const positionId = useId();

  const positionVal = Number(positionDraft);
  const validPosition = positionDraft.trim() !== '' && Number.isFinite(positionVal);

  const handleAdd = () => {
    if (!validPosition) return;
    addGuide(orientation, toInternal(positionVal));
    canvas?.requestRenderAll();
  };

  const handleCenterGuide = (nextOrientation: 'h' | 'v') => {
    const center = nextOrientation === 'h' ? docHeight / 2 : docWidth / 2;
    addGuide(nextOrientation, center);
    canvas?.requestRenderAll();
  };

  const handleRemove = (index: number) => {
    removeGuide(index);
    canvas?.requestRenderAll();
  };

  const handleClear = () => {
    clearGuides();
    canvas?.requestRenderAll();
  };

  return (
    <Dialog
      title={t('guideManagerTitle')}
      onClose={onClose}
      closeLabel={t('measureClose')}
      className="nm-dialog guide-dialog"
      footer={(
        <div className="nm-actions">
          <button className="toolbar-btn nm-btn" onClick={handleClear} disabled={guides.length === 0}>
            {t('clearGuides')}
          </button>
          <button className="toolbar-btn nm-btn nm-cancel" onClick={onClose}>
            {t('measureClose')}
          </button>
        </div>
      )}
    >
      <div className="modal-body">
        <div className="nm-row">
          <label htmlFor={orientationId}>{t('guideOrientation')}</label>
          <select
            id={orientationId}
            value={orientation}
            onChange={(e) => setOrientation(e.target.value as 'h' | 'v')}
          >
            <option value="h">{t('guideHorizontal')}</option>
            <option value="v">{t('guideVertical')}</option>
          </select>
        </div>
        <div className="nm-row">
          <label htmlFor={positionId}>{t('guidePosition')} ({unit})</label>
          <input
            id={positionId}
            type="number"
            step={step}
            value={positionDraft}
            onChange={(e) => setPositionDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && validPosition) {
                e.preventDefault();
                handleAdd();
              }
            }}
            data-autofocus
          />
        </div>
        <div className="array-center-actions">
          <button type="button" className="toolbar-btn" onClick={handleAdd} disabled={!validPosition}>
            {t('guideAdd')}
          </button>
          <button type="button" className="toolbar-btn" onClick={() => handleCenterGuide('h')}>
            {t('guideCenterH')}
          </button>
          <button type="button" className="toolbar-btn" onClick={() => handleCenterGuide('v')}>
            {t('guideCenterV')}
          </button>
        </div>

        <div className="guide-list" aria-label={t('guideManagerTitle')}>
          {guides.length === 0 ? (
            <p className="guide-empty">{t('guideEmpty')}</p>
          ) : (
            guides.map((guide, index) => (
              <div key={`${guide.orientation}-${index}`} className="guide-list-item">
                <span className="guide-badge">{guide.orientation === 'h' ? 'H' : 'V'}</span>
                <span className="guide-coord">{fromInternal(guide.position)} {unit}</span>
                <button
                  type="button"
                  className="toolbar-btn"
                  onClick={() => handleRemove(index)}
                  aria-label={`${t('deleteGuide')} ${guide.orientation.toUpperCase()} ${fromInternal(guide.position)} ${unit}`}
                >
                  {t('delete')}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
