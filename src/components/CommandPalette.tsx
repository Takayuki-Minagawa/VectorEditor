import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import * as fabric from 'fabric';
import { useEditorStore } from '../store/useEditorStore';
import { useUiStore } from '../store/useUiStore';
import { useShortcutStore } from '../store/useShortcutStore';
import { shortcutHint } from '../utils/shortcuts';
import { useI18n } from '../i18n/useI18n';
import { ALL_TOOLS } from '../domain/tools';
import {
  copyActive,
  deleteSelected,
  duplicateActive,
  pasteClipboard,
  selectAll,
} from '../utils/canvasCommands';
import {
  createSectionFromSelection,
  subtractSelectionFromSection,
  unionSelectionAsSection,
} from '../utils/sectionCommands';
import { isSupportedSectionSourceObject } from '../utils/sectionGeometry';
import {
  applyBooleanOperationToSelection,
  type ShapeBooleanOperation,
} from '../utils/shapeBoolean';
import { openSectionOperations } from '../utils/sectionUiEvents';
import { openArrayCopyDialog, openGuideManagerDialog } from '../utils/productivityUiEvents';
import { openTraceDialog } from '../utils/traceUiEvents';
import { saveStartupRestorePreference, type StartupRestorePolicy } from '../utils/startupRestorePolicy';
import Dialog from './Dialog';
import { MEASURE_SHAPE_EVENT } from './GeometryTools';

interface EditorAction {
  id: string;
  label: string;
  keywords: string;
  shortcut?: string;
  disabled?: boolean;
  perform: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

export default function CommandPalette() {
  const open = useUiStore((state) => state.commandPaletteOpen);
  const setOpen = useUiStore((state) => state.setCommandPaletteOpen);
  const toggleLeftPanel = useUiStore((state) => state.toggleLeftPanel);
  const toggleRightPanel = useUiStore((state) => state.toggleRightPanel);
  const toggleNavigator = useUiStore((state) => state.toggleNavigator);
  const canvas = useEditorStore((state) => state.canvas);
  const clipboard = useEditorStore((state) => state.clipboard);
  const setClipboard = useEditorStore((state) => state.setClipboard);
  const pushHistory = useEditorStore((state) => state.pushHistory);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const historyIndex = useEditorStore((state) => state.historyIndex);
  const historyLength = useEditorStore((state) => state.history.length);
  const isRestoring = useEditorStore((state) => state.isRestoring);
  const selectedObjectIds = useEditorStore((state) => state.selectedObjectIds);
  const selectionCount = selectedObjectIds.length;
  const setActiveTool = useEditorStore((state) => state.setActiveTool);
  const toggleGrid = useEditorStore((state) => state.toggleGrid);
  const toggleSnap = useEditorStore((state) => state.toggleSnap);
  const toggleSnapToObjects = useEditorStore((state) => state.toggleSnapToObjects);
  const toggleRulers = useEditorStore((state) => state.toggleRulers);
  const toggleOrtho = useEditorStore((state) => state.toggleOrtho);
  const toggleTheme = useEditorStore((state) => state.toggleTheme);
  const drawingMode = useEditorStore((state) => state.drawingMode);
  const showToast = useEditorStore((state) => state.showToast);
  const t = useI18n((state) => state.t);
  const shortcutBindings = useShortcutStore((state) => state.bindings);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === 'k') {
        if (isRestoring) return;
        if (isEditableTarget(event.target) && !open) return;
        if (!open && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        event.preventDefault();
        setQuery('');
        setActiveIndex(0);
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRestoring, open, setOpen]);

  const run = (perform: () => void) => {
    perform();
    setOpen(false);
  };

  const canFillet = !!canvas
    && selectionCount === 1
    && !!canvas.getActiveObject()
    && isSupportedSectionSourceObject(canvas.getActiveObject()!);

  const actions = useMemo<EditorAction[]>(() => {
    const setStartupRestore = (policy: StartupRestorePolicy) => {
      saveStartupRestorePreference(policy);
      showToast(t('startupRestoreSaved'), 'success');
    };
    const runSectionCommand = (operation: () => void) => {
      try {
        operation();
        showToast(t('sectionOperationDone'), 'success');
      } catch (caught: unknown) {
        showToast(caught instanceof Error ? caught.message : t('sectionOperationFailed'), 'error');
      }
    };
    const canvasActions: EditorAction[] = [
      { id: 'measure-shape', label: t('measureShape'), keywords: 'measure area perimeter 面積 周長', disabled: !canvas || !selectionCount, perform: () => window.dispatchEvent(new Event(MEASURE_SHAPE_EVENT)) },
      { id: 'undo', label: t('undo'), keywords: 'undo history', shortcut: shortcutHint(shortcutBindings, 'undo') || undefined, disabled: isRestoring || historyIndex <= 0, perform: undo },
      { id: 'redo', label: t('redo'), keywords: 'redo history', shortcut: shortcutHint(shortcutBindings, 'redo') || undefined, disabled: isRestoring || historyIndex >= historyLength - 1, perform: redo },
      { id: 'select-all', label: t('selectAll'), keywords: 'selection all', shortcut: shortcutHint(shortcutBindings, 'selectAll') || undefined, disabled: !canvas, perform: () => { if (canvas) selectAll(canvas); } },
      { id: 'copy', label: t('ctx_copy'), keywords: 'clipboard copy', shortcut: '⌘/Ctrl+C', disabled: !canvas || selectionCount === 0, perform: () => { if (canvas) copyActive(canvas, setClipboard); } },
      { id: 'paste', label: t('ctx_paste'), keywords: 'clipboard paste', shortcut: '⌘/Ctrl+V', disabled: !canvas || !clipboard, perform: () => { if (canvas) pasteClipboard(canvas, clipboard, setClipboard, pushHistory); } },
      { id: 'duplicate', label: t('duplicate'), keywords: 'clone duplicate', shortcut: shortcutHint(shortcutBindings, 'duplicate') || undefined, disabled: !canvas || selectionCount === 0, perform: () => { if (canvas) duplicateActive(canvas, pushHistory); } },
      { id: 'array-copy', label: t('arrayCopy'), keywords: 'array pattern rectangular polar copy 配列 複写 複製', disabled: !canvas || isRestoring || selectionCount === 0, perform: openArrayCopyDialog },
      { id: 'guide-manager', label: t('guideManager'), keywords: 'guide numeric ruler ガイド 数値', disabled: !canvas || isRestoring, perform: openGuideManagerDialog },
      { id: 'delete', label: t('delete'), keywords: 'remove delete', shortcut: shortcutHint(shortcutBindings, 'delete') || undefined, disabled: !canvas || selectionCount === 0, perform: () => { if (canvas) deleteSelected(canvas, pushHistory); } },
      { id: 'toggle-tools', label: t('toggleToolsPanel'), keywords: 'panel sidebar tools', perform: toggleLeftPanel },
      { id: 'toggle-properties', label: t('togglePropertiesPanel'), keywords: 'panel sidebar properties layers', perform: toggleRightPanel },
      { id: 'toggle-navigator', label: t('toggleNavigatorCommand'), keywords: 'navigator minimap overview ナビゲーター ミニマップ', shortcut: shortcutHint(shortcutBindings, 'toggleNavigator') || undefined, perform: toggleNavigator },
      { id: 'toggle-grid', label: t('toggleGridCommand'), keywords: 'grid view', shortcut: shortcutHint(shortcutBindings, 'toggleGrid') || undefined, perform: toggleGrid },
      { id: 'toggle-grid-snap', label: t('toggleGridSnapCommand'), keywords: 'grid snap', shortcut: shortcutHint(shortcutBindings, 'toggleSnap') || undefined, perform: toggleSnap },
      { id: 'toggle-object-snap', label: t('snapToObjects'), keywords: 'osnap object endpoint midpoint', perform: toggleSnapToObjects },
      { id: 'toggle-rulers', label: t('rulers'), keywords: 'ruler guide', shortcut: shortcutHint(shortcutBindings, 'toggleRulers') || undefined, perform: toggleRulers },
      { id: 'toggle-ortho', label: t('ortho'), keywords: 'orthogonal angle', shortcut: shortcutHint(shortcutBindings, 'toggleOrtho') || undefined, perform: toggleOrtho },
      { id: 'toggle-theme', label: t('tip_theme'), keywords: 'theme dark light', perform: toggleTheme },
      { id: 'startup-restore-auto', label: t('startupRestoreAuto'), keywords: 'startup restore autosave auto 起動 復元 自動保存', perform: () => setStartupRestore('auto') },
      { id: 'startup-restore-ask', label: t('startupRestoreAsk'), keywords: 'startup restore autosave ask confirm 起動 復元 確認', perform: () => setStartupRestore('ask') },
      { id: 'startup-restore-discard', label: t('startupRestoreDiscard'), keywords: 'startup restore autosave discard new 起動 復元 破棄 新規', perform: () => setStartupRestore('discard') },
      {
        id: 'trace-image',
        label: t('traceVectorize'),
        keywords: 'vectorize trace image raster bitmap handwriting ベクター化 画像 手書き',
        disabled: !canvas || isRestoring,
        perform: () => {
          const active = canvas?.getActiveObject();
          openTraceDialog(active instanceof fabric.Image ? active : undefined);
        },
      },
      ...(([
        ['union', 'boolUnion'],
        ['subtract', 'boolSubtract'],
        ['intersect', 'boolIntersect'],
        ['exclude', 'boolExclude'],
      ] as const satisfies ReadonlyArray<readonly [ShapeBooleanOperation, 'boolUnion' | 'boolSubtract' | 'boolIntersect' | 'boolExclude']>).map(([operation, labelKey]): EditorAction => ({
        id: `bool-${operation}`,
        label: t(labelKey),
        keywords: 'boolean pathfinder union subtract intersect exclude ブーリアン 合体 型抜き 交差 中マド',
        disabled: !canvas || selectionCount < 2,
        perform: () => {
          if (!canvas) return;
          try {
            applyBooleanOperationToSelection(canvas, pushHistory, operation);
            showToast(t('booleanOperationDone'), 'success');
          } catch (caught: unknown) {
            showToast(caught instanceof Error ? caught.message : t('booleanOperationFailed'), 'error');
          }
        },
      }))),
      {
        id: 'section-create',
        label: t('sectionCreate'),
        keywords: 'section profile union area inertia centroid 断面 合成',
        disabled: !canvas || drawingMode !== 'cad' || selectionCount === 0,
        perform: () => {
          if (!canvas) return;
          runSectionCommand(() => {
            createSectionFromSelection(canvas, pushHistory);
          });
        },
      },
      {
        id: 'section-union',
        label: t('sectionUnion'),
        keywords: 'section profile union material 断面 合成',
        disabled: !canvas || drawingMode !== 'cad' || selectionCount < 2,
        perform: () => {
          if (!canvas) return;
          runSectionCommand(() => {
            unionSelectionAsSection(canvas, pushHistory);
          });
        },
      },
      {
        id: 'section-subtract',
        label: t('sectionSubtract'),
        keywords: 'section profile difference hole cutout 断面 切り抜き',
        disabled: !canvas || drawingMode !== 'cad' || selectionCount < 2,
        perform: () => {
          if (!canvas) return;
          runSectionCommand(() => {
            subtractSelectionFromSection(canvas, pushHistory);
          });
        },
      },
      {
        id: 'section-fillet',
        label: t('sectionFillet'),
        keywords: 'section profile fillet radius corner R 角丸',
        disabled: !canvas || drawingMode !== 'cad' || !canFillet,
        perform: openSectionOperations,
      },
    ];
    return [
      ...canvasActions,
      ...ALL_TOOLS.map((tool) => ({
        id: `tool-${tool.tool}`,
        label: `${t('activateTool')}: ${t(tool.labelKey)}`,
        keywords: `tool ${tool.tool} ${tool.category}`,
        disabled: tool.tool === 'calibrate' && (drawingMode !== 'cad' || selectionCount === 0),
        shortcut: shortcutHint(shortcutBindings, `tool:${tool.tool}`) || undefined,
        perform: () => setActiveTool(tool.tool),
      })),
    ];
  }, [shortcutBindings, canFillet, canvas, clipboard, drawingMode, historyIndex, historyLength, isRestoring, pushHistory, redo, selectionCount, setActiveTool, setClipboard, showToast, t, toggleGrid, toggleLeftPanel, toggleNavigator, toggleOrtho, toggleRightPanel, toggleRulers, toggleSnap, toggleSnapToObjects, toggleTheme, undo]);

  const filtered = useMemo(() => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return actions;
    return actions.filter((action) => {
      const haystack = `${action.label} ${action.keywords}`.toLocaleLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [actions, query]);

  const activeAction = filtered[activeIndex];

  useEffect(() => {
    if (!open || !activeAction) return;
    document.getElementById(`command-option-${activeAction.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeAction, open]);

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isRestoring) {
      event.preventDefault();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(filtered.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      const action = filtered[activeIndex];
      if (action && !action.disabled) run(action.perform);
    }
  };

  if (!open) return null;

  return (
    <Dialog title={t('commandPalette')} onClose={() => setOpen(false)} closeLabel={t('measureClose')} className="command-palette-dialog">
      <div className="command-palette-body">
        <label className="sr-only" htmlFor="command-palette-search">{t('searchCommands')}</label>
        <input
          ref={inputRef}
          id="command-palette-search"
          className="command-search"
          type="search"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
          onKeyDown={handleInputKeyDown}
          placeholder={t('searchCommands')}
          autoComplete="off"
          data-autofocus
          role="combobox"
          aria-autocomplete="list"
          aria-controls="command-results"
          aria-expanded="true"
          aria-activedescendant={activeAction ? `command-option-${activeAction.id}` : undefined}
        />
        <div id="command-results" className="command-results" role="listbox">
          {filtered.length === 0 && <p className="command-empty">{t('noCommands')}</p>}
          {filtered.map((action, index) => (
            <button
              key={action.id}
              id={`command-option-${action.id}`}
              className={`command-result ${index === activeIndex ? 'active' : ''}`}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => run(action.perform)}
              disabled={action.disabled}
              role="option"
              aria-selected={index === activeIndex}
            >
              <span>{action.label}</span>
              {action.shortcut && <kbd>{action.shortcut}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
