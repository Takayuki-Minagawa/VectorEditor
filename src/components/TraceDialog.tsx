import { useId, useMemo, useRef, useState } from 'react';
import type * as fabric from 'fabric';
import { useTraceSession } from '../hooks/useTraceSession';
import { useEditorStore } from '../store/useEditorStore';
import { useI18n } from '../i18n/useI18n';
import { TRACE_ACCEPTED_IMAGE_TYPES } from '../utils/traceImageData';
import { loadCurrentEditorStyle } from '../utils/stylePresets';
import { progressTranslation } from '../utils/traceMessages';
import Dialog from './Dialog';
import TraceOptionsForm from './TraceOptionsForm';
import TracePreview from './TracePreview';

interface TraceDialogProps {
  sourceImage?: fabric.Image;
  onClose: () => void;
}

export default function TraceDialog({ sourceImage, onClose }: TraceDialogProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvas = useEditorStore((state) => state.canvas);
  const insertTracedDrawing = useEditorStore((state) => state.insertTracedDrawing);
  const showToast = useEditorStore((state) => state.showToast);
  const t = useI18n((state) => state.t);

  const {
    imageData, sourceName, options, updateOption, drawing, processing, decoding,
    progress, stage, errorKey, setErrorKey, loadBlob, cancel, abort,
  } = useTraceSession(sourceImage);
  const [groupResult, setGroupResult] = useState(false);
  const [dragging, setDragging] = useState(false);
  const traceColor = useMemo(
    () => loadCurrentEditorStyle('line').stroke || '#111827',
    [],
  );

  const close = () => {
    abort();
    onClose();
  };

  const insert = () => {
    if (!drawing || !canvas) return;
    try {
      const objects = insertTracedDrawing(drawing, {
        group: groupResult,
        color: traceColor,
      });
      if (objects.length === 0) {
        setErrorKey('traceNoShapes');
        return;
      }
      showToast(t('traceInserted'), 'success');
      close();
    } catch {
      setErrorKey('traceWorkerError');
    }
  };

  const warning = drawing
    ? drawing.stats.vertexCount >= options.vertexLimit * 0.8
    : false;
  const busy = processing || decoding;

  return (
    <Dialog
      title={t('traceDialogTitle')}
      onClose={close}
      closeLabel={t('close')}
      className="trace-dialog"
      dismissible={!decoding}
      maxWidth="min(940px, calc(100vw - 32px))"
    >
      <div
        className={`trace-body ${dragging ? 'is-dragging' : ''}`}
        onDragEnter={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) void loadBlob(file, file.name);
        }}
      >
        <input
          ref={fileInputRef}
          id={inputId}
          className="sr-only"
          type="file"
          aria-label={t('traceSelectFile')}
          accept={TRACE_ACCEPTED_IMAGE_TYPES.join(',')}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void loadBlob(file, file.name);
          }}
        />

        <section className="trace-preview-column" aria-label={t('tracePreview')}>
          <div className="trace-preview-header">
            <strong>{t('tracePreview')}</strong>
            {imageData && (
              <span>
                {sourceName || `${imageData.width} × ${imageData.height}`}
              </span>
            )}
          </div>
          {!imageData ? (
            <div className="trace-dropzone">
              <span className="trace-drop-icon" aria-hidden="true">◇</span>
              <strong>{t('traceDropTitle')}</strong>
              <span>{t('traceDropHint')}</span>
              <button
                type="button"
                className="toolbar-btn trace-file-button"
                onClick={() => fileInputRef.current?.click()}
                data-autofocus
              >
                {t('traceSelectFile')}
              </button>
              <small>{t('tracePasteHint')}</small>
            </div>
          ) : (
            <>
              <div className="trace-preview" style={{ color: traceColor }}>
                {drawing ? (
                  <TracePreview drawing={drawing} label={t('tracePreview')} />
                ) : (
                  <div className="trace-preview-empty">
                    {busy ? t('traceProcessing') : t('traceNoPreview')}
                  </div>
                )}
                {busy && (
                  <div className="trace-progress-overlay" role="status" aria-live="polite">
                    <span>{decoding ? t('traceProcessing') : t(progressTranslation(stage))}</span>
                    <progress value={decoding ? undefined : progress} max={1} />
                  </div>
                )}
              </div>
              <button
                type="button"
                className="toolbar-btn trace-replace"
                onClick={() => fileInputRef.current?.click()}
                disabled={decoding}
                data-autofocus
              >
                {t('traceReplaceImage')}
              </button>
            </>
          )}

          {drawing && (
            <div className="trace-stats" aria-live="polite">
              <span>{t('traceComponents')}: {drawing.stats.componentCount}</span>
              <span>{t('traceVertices')}: {drawing.stats.vertexCount}</span>
              <span>{t('traceDropped')}: {drawing.stats.droppedCount}</span>
            </div>
          )}
          {warning && <p className="trace-warning">{t('traceWarningLimit')}</p>}
          {errorKey && <p className="trace-error" role="alert">{t(errorKey)}</p>}
          <p className="trace-privacy">{t('tracePrivacy')}</p>
        </section>

        <TraceOptionsForm
          options={options}
          updateOption={updateOption}
          groupResult={groupResult}
          onGroupResultChange={setGroupResult}
        />
      </div>

      <div className="trace-actions">
        {processing && (
          <button type="button" className="toolbar-btn" onClick={cancel}>
            {t('traceCancel')}
          </button>
        )}
        <button type="button" className="toolbar-btn nm-cancel" onClick={close}>
          {t('close')}
        </button>
        <button
          type="button"
          className="toolbar-btn trace-insert"
          onClick={insert}
          disabled={!drawing || busy || !canvas}
        >
          {t('traceInsert')}
        </button>
      </div>
    </Dialog>
  );
}
