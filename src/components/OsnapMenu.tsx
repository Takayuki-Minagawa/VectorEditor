import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import type { TranslationKeys } from '../i18n/ja';
import { useUiStore } from '../store/useUiStore';
import { CAD_SNAP_KINDS, type CadSnapKind } from '../utils/cadSnapping';

const KIND_LABEL_KEYS: Record<CadSnapKind, TranslationKeys> = {
  endpoint: 'osnapEndpoint',
  midpoint: 'osnapMidpoint',
  center: 'osnapCenter',
  intersection: 'osnapIntersection',
  quadrant: 'osnapQuadrant',
  perpendicular: 'osnapPerpendicular',
  tangent: 'osnapTangent',
  nearest: 'osnapNearest',
};

/** CAD-mode status bar popover that chooses the enabled object-snap kinds. */
export default function OsnapMenu() {
  const t = useI18n((s) => s.t);
  const osnapKinds = useUiStore((s) => s.osnapKinds);
  const toggleOsnapKind = useUiStore((s) => s.toggleOsnapKind);
  const resetOsnapKinds = useUiStore((s) => s.resetOsnapKinds);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  return (
    <div className="osnap-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`status-snap-btn ${osnapKinds.length > 0 ? 'active' : ''}`}
        onClick={() => setOpen((value) => !value)}
        title={t('osnapSettings')}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        {t('osnap')} {osnapKinds.length}/{CAD_SNAP_KINDS.length}
      </button>
      {open && (
        <div
          id={panelId}
          className="osnap-menu-panel"
          role="group"
          aria-label={t('osnapSettings')}
        >
          <div className="osnap-menu-title">{t('osnapSettings')}</div>
          {CAD_SNAP_KINDS.map((kind) => (
            <label key={kind} className="osnap-menu-item">
              <input
                type="checkbox"
                checked={osnapKinds.includes(kind)}
                onChange={() => toggleOsnapKind(kind)}
              />
              {t(KIND_LABEL_KEYS[kind])}
            </label>
          ))}
          <div className="osnap-menu-hint">{t('osnapBasePointHint')}</div>
          <button type="button" className="status-snap-btn" onClick={resetOsnapKinds}>
            {t('osnapReset')}
          </button>
        </div>
      )}
    </div>
  );
}
