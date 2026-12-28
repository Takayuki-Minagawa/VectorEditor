import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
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
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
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
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    // The status bar becomes a scroll container on narrow screens, which
    // would clip an absolutely positioned panel; anchor it to the viewport.
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      setPanelStyle({
        right: Math.max(4, window.innerWidth - rect.right),
        bottom: window.innerHeight - rect.top + 6,
      });
    }
    setOpen(true);
  };

  return (
    <div
      className="osnap-menu"
      ref={rootRef}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`status-snap-btn ${osnapKinds.length > 0 ? 'active' : ''}`}
        onClick={toggleOpen}
        title={t('osnapSettings')}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        {t('osnap')} {osnapKinds.length}/{CAD_SNAP_KINDS.length}
      </button>
      {open && (
        <div
          id={panelId}
          className="osnap-menu-panel"
          style={panelStyle}
          role="group"
          aria-label={t('osnapSettings')}
        >
          <div className="osnap-menu-title">{t('osnapSettings')}</div>
          {CAD_SNAP_KINDS.map((kind, index) => (
            <label key={kind} className="osnap-menu-item">
              <input
                type="checkbox"
                // Focus moves into the panel so Escape reaches this menu
                // before canvas-level key handlers.
                autoFocus={index === 0}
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
