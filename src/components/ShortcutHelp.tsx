import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { TOOL_DEFINITIONS } from '../domain/tools';
import { useI18n } from '../i18n/useI18n';
import type { TranslationKeys } from '../i18n/ja';
import { useShortcutStore } from '../store/useShortcutStore';
import {
  MAX_BINDINGS_PER_ACTION,
  SHORTCUT_TOOL_ACTION_IDS,
  bindingFromEvent,
  formatBinding,
  isMacPlatform,
  shortcutActionTool,
  type ShortcutActionId,
  type ShortcutCommandId,
} from '../utils/shortcuts';
import Dialog from './Dialog';

const isMac = isMacPlatform();
const mod = isMac ? '\u2318' : 'Ctrl';

const COMMAND_LABEL_KEYS: Record<ShortcutCommandId, TranslationKeys> = {
  undo: 'sc_undo',
  redo: 'sc_redo',
  selectAll: 'sc_selectAll',
  duplicate: 'sc_duplicate',
  group: 'sc_groupCreate',
  ungroup: 'sc_groupRelease',
  delete: 'sc_delete',
  toggleGrid: 'toggleGridCommand',
  toggleSnap: 'toggleGridSnapCommand',
  toggleOrtho: 'ortho',
  toggleRulers: 'rulers',
  toggleNavigator: 'navigator',
};

function actionLabelKey(action: ShortcutActionId): TranslationKeys {
  const tool = shortcutActionTool(action);
  return tool ? TOOL_DEFINITIONS[tool].labelKey : COMMAND_LABEL_KEYS[action as ShortcutCommandId];
}

const EDITABLE_SECTIONS: { categoryKey: TranslationKeys; actions: ShortcutActionId[] }[] = [
  { categoryKey: 'sc_basic', actions: ['undo', 'redo', 'duplicate', 'selectAll', 'delete'] },
  { categoryKey: 'sc_group', actions: ['group', 'ungroup'] },
  { categoryKey: 'sc_view', actions: ['toggleGrid', 'toggleSnap', 'toggleOrtho', 'toggleRulers', 'toggleNavigator'] },
  { categoryKey: 'sc_tool', actions: SHORTCUT_TOOL_ACTION_IDS },
];

interface CaptureTarget {
  action: ShortcutActionId;
  slot: number;
}

export default function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  const [capture, setCapture] = useState<CaptureTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useI18n((s) => s.t);
  const bindings = useShortcutStore((s) => s.bindings);
  const assign = useShortcutStore((s) => s.assign);
  const clear = useShortcutStore((s) => s.clear);
  const resetAll = useShortcutStore((s) => s.resetAll);

  const fixedShortcuts = [
    { keys: `${mod}+C`, desc: t('sc_copy') },
    { keys: `${mod}+V`, desc: t('sc_paste') },
    { keys: `${mod}+X`, desc: t('sc_reservedCut') },
    { keys: `${mod}+K`, desc: t('commandPalette') },
    { keys: 'Escape', desc: t('sc_deselect') },
    { keys: isMac ? '\u2190\u2191\u2192\u2193' : 'Arrow Keys', desc: t('sc_move1') },
    { keys: `Shift+${isMac ? '\u2190\u2191\u2192\u2193' : 'Arrow'}`, desc: t('sc_move10') },
    { keys: 'Alt+Drag', desc: t('sc_cloneDrag') },
    { keys: 'Shift+Rotate', desc: t('sc_snapAngle') },
  ];

  const close = () => {
    setOpen(false);
    setCapture(null);
    setError(null);
  };

  const isCapturing = (action: ShortcutActionId, slot: number) =>
    capture?.action === action && capture.slot === slot;

  const handleCaptureKey = (
    event: KeyboardEvent<HTMLButtonElement>,
    action: ShortcutActionId,
    slot: number,
  ) => {
    if (!isCapturing(action, slot)) return;
    // While recording, every key belongs to the recorder: neither the dialog
    // (Escape, Tab) nor the editor may react to it.
    event.preventDefault();
    event.stopPropagation();
    // A key still held from the click or Enter that started recording.
    if (event.repeat) return;
    if (event.key === 'Escape') {
      setCapture(null);
      setError(null);
      return;
    }
    const binding = bindingFromEvent(event);
    if (!binding) return; // A modifier on its own: keep waiting.
    const result = assign(action, slot, binding);
    if (result.ok) {
      setCapture(null);
      setError(null);
      return;
    }
    const keys = formatBinding(binding, isMac);
    if (result.reason === 'conflict') {
      setError(t('shortcutConflict')
        .replace('{keys}', keys)
        .replace('{action}', t(actionLabelKey(result.conflictWith))));
    } else {
      setError(t(result.reason === 'reserved' ? 'shortcutReserved' : 'shortcutInvalid')
        .replace('{keys}', keys));
    }
  };

  const startCapture = (action: ShortcutActionId, slot: number) => {
    setError(null);
    setCapture(isCapturing(action, slot) ? null : { action, slot });
  };

  const renderEditableRow = (action: ShortcutActionId) => {
    const label = t(actionLabelKey(action));
    const current = bindings[action];
    const slots = current.length < MAX_BINDINGS_PER_ACTION ? [...current, null] : current;
    return (
      <div key={action} className="shortcut-row">
        <span className="shortcut-desc">{label}</span>
        <span className="shortcut-bindings">
          {slots.map((binding, slot) => {
            const capturing = isCapturing(action, slot);
            const keys = binding ? formatBinding(binding, isMac) : null;
            return (
              // Keyed by slot so the focused button survives a change of its
              // binding; otherwise focus would fall out of the dialog.
              <span key={slot} className="shortcut-binding">
                <button
                  type="button"
                  className={`shortcut-key shortcut-key-btn ${capturing ? 'capturing' : ''} ${binding ? '' : 'empty'}`}
                  onClick={(event) => {
                    // Safari does not focus a button on click; recording
                    // needs the key events to arrive here.
                    event.currentTarget.focus();
                    startCapture(action, slot);
                  }}
                  onKeyDown={(event) => handleCaptureKey(event, action, slot)}
                  onBlur={() => { if (capturing) setCapture(null); }}
                  aria-pressed={capturing}
                  aria-label={keys
                    ? t('shortcutChange').replace('{action}', label).replace('{keys}', keys)
                    : t('shortcutAdd').replace('{action}', label)}
                >
                  {capturing ? t('shortcutPressKeys') : keys ?? '+'}
                </button>
                {binding && keys && (
                  <button
                    type="button"
                    className="shortcut-clear-btn"
                    onClick={(event) => {
                      // This button may disappear with the binding: hand
                      // focus to the slot's key button, which always remains.
                      event.currentTarget.parentElement
                        ?.querySelector<HTMLElement>('.shortcut-key-btn')?.focus();
                      setCapture(null);
                      setError(null);
                      clear(action, slot);
                    }}
                    aria-label={t('shortcutRemove').replace('{action}', label).replace('{keys}', keys)}
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })}
        </span>
      </div>
    );
  };

  return (
    <>
      <button className="shortcut-help-btn" onClick={() => setOpen(true)} title={t('shortcutTitle')} aria-label={t('shortcutTitle')}>?</button>
      {open && (
        <Dialog
          title={t('shortcutTitle')}
          onClose={close}
          closeLabel={t('measureClose')}
          footer={(
            <div className="nm-actions">
              <button
                type="button"
                className="toolbar-btn nm-btn nm-cancel"
                onClick={() => { setCapture(null); setError(null); resetAll(); }}
              >
                {t('shortcutResetAll')}
              </button>
            </div>
          )}
        >
          <div className="modal-body">
            <p className="shortcut-hint">{t('shortcutCustomizeHint')}</p>
            <div className="shortcut-error" role="alert">{error}</div>
            {EDITABLE_SECTIONS.map((section) => (
              <div key={section.categoryKey} className="shortcut-section">
                <div className="shortcut-category">{t(section.categoryKey)}</div>
                {section.actions.map(renderEditableRow)}
              </div>
            ))}
            <div className="shortcut-section">
              <div className="shortcut-category">{t('sc_fixed')}</div>
              {fixedShortcuts.map((item) => (
                <div key={item.keys} className="shortcut-row">
                  <span className="shortcut-desc">{item.desc}</span>
                  <kbd className="shortcut-key">{item.keys}</kbd>
                </div>
              ))}
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
