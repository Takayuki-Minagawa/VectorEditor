import { MAX_TRACE_COORDINATE_SNAP } from '../domain/trace/tracedDrawing';
import { useI18n } from '../i18n/useI18n';
import type { TraceOptions } from '../workers/traceProtocol';

interface TraceOptionsFormProps {
  options: TraceOptions;
  updateOption: <Key extends keyof TraceOptions>(key: Key, value: TraceOptions[Key]) => void;
  groupResult: boolean;
  onGroupResultChange: (group: boolean) => void;
}

/** Vectorization settings shown beside the trace preview. */
export default function TraceOptionsForm({
  options, updateOption, groupResult, onGroupResultChange,
}: TraceOptionsFormProps) {
  const t = useI18n((state) => state.t);
  return (
    <section className="trace-controls" aria-label={t('traceDialogTitle')}>
      <label>
        <span>{t('traceMode')}</span>
        <select
          value={options.mode}
          onChange={(event) => updateOption(
            'mode',
            event.target.value as TraceOptions['mode'],
          )}
        >
          <option value="faithful">{t('traceModeFaithful')}</option>
          <option value="cleanup">{t('traceModeCleanup')}</option>
        </select>
      </label>

      <label>
        <span>{t('traceThresholdMethod')}</span>
        <select
          value={options.thresholdMethod}
          onChange={(event) => updateOption(
            'thresholdMethod',
            event.target.value as TraceOptions['thresholdMethod'],
          )}
        >
          <option value="otsu">{t('traceOtsu')}</option>
          <option value="sauvola">{t('traceSauvola')}</option>
        </select>
      </label>

      <label className="trace-check">
        <input
          type="checkbox"
          checked={options.threshold === null}
          onChange={(event) => updateOption(
            'threshold',
            event.target.checked ? null : 128,
          )}
        />
        <span>{t('traceAutoThreshold')}</span>
      </label>

      <label>
        <span>{t('traceThreshold')}: {options.threshold ?? 'Auto'}</span>
        <input
          type="range"
          min={0}
          max={255}
          step={1}
          value={options.threshold ?? 128}
          disabled={options.threshold === null}
          onChange={(event) => updateOption('threshold', Number(event.target.value))}
        />
      </label>

      <label>
        <span>{t('traceNoise')}: {options.minComponentArea}px²</span>
        <input
          type="range"
          min={1}
          max={100}
          step={1}
          value={options.minComponentArea}
          onChange={(event) => updateOption(
            'minComponentArea',
            Number(event.target.value),
          )}
        />
      </label>

      <label>
        <span>{t('traceSimplify')}: {options.simplifyTolerance.toFixed(1)}</span>
        <input
          type="range"
          min={0.5}
          max={8}
          step={0.5}
          value={options.simplifyTolerance}
          onChange={(event) => updateOption(
            'simplifyTolerance',
            Number(event.target.value),
          )}
        />
      </label>

      {options.mode === 'cleanup' && (
        <>
          <label>
            <span>{t('traceAngleSnap')}: {options.angleSnapDeg.toFixed(1)}°</span>
            <input
              type="range"
              min={0}
              max={22.5}
              step={0.5}
              value={options.angleSnapDeg}
              onChange={(event) => updateOption(
                'angleSnapDeg',
                Number(event.target.value),
              )}
            />
          </label>

          <label>
            <span>{t('traceCoordinateSnap')}: {options.coordinateSnap.toFixed(1)}px</span>
            <input
              type="range"
              min={0}
              max={MAX_TRACE_COORDINATE_SNAP}
              step={0.5}
              value={options.coordinateSnap}
              onChange={(event) => updateOption(
                'coordinateSnap',
                Number(event.target.value),
              )}
            />
          </label>
        </>
      )}

      <label>
        <span>{t('traceMaxDimension')}</span>
        <select
          value={options.maxDimension}
          onChange={(event) => updateOption(
            'maxDimension',
            Number(event.target.value),
          )}
        >
          <option value={1000}>1000 px</option>
          <option value={2000}>2000 px</option>
          <option value={3000}>3000 px</option>
        </select>
      </label>

      <label className="trace-check">
        <input
          type="checkbox"
          checked={options.medianRadius > 0}
          onChange={(event) => updateOption(
            'medianRadius',
            event.target.checked ? 1 : 0,
          )}
        />
        <span>{t('traceMedian')}</span>
      </label>

      <label className="trace-check">
        <input
          type="checkbox"
          checked={options.forceCenterline}
          onChange={(event) => updateOption(
            'forceCenterline',
            event.target.checked,
          )}
        />
        <span>{t('traceLineArt')}</span>
      </label>

      <label className="trace-check">
        <input
          type="checkbox"
          checked={groupResult}
          onChange={(event) => onGroupResultChange(event.target.checked)}
        />
        <span>{t('traceGroup')}</span>
      </label>
    </section>
  );
}
