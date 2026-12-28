import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fabric from 'fabric';
import { useEditorStore } from '../store/useEditorStore';
import { useShortcutStore } from '../store/useShortcutStore';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('useKeyboardShortcuts', () => {
  const undo = vi.fn(async () => undefined);
  const redo = vi.fn(async () => undefined);
  let canvas: fabric.Canvas;
  const initial = useEditorStore.getState();

  beforeEach(() => {
    localStorage.clear();
    useShortcutStore.getState().resetAll();
    undo.mockClear();
    redo.mockClear();
    canvas = new fabric.Canvas(document.createElement('canvas'), { width: 400, height: 300 });
    useEditorStore.setState({
      canvas,
      isRestoring: false,
      activeTool: 'rect',
      orthoMode: false,
      undo,
      redo,
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    void canvas.dispose();
    useEditorStore.setState({
      canvas: null,
      undo: initial.undo,
      redo: initial.redo,
      activeTool: 'select',
      orthoMode: false,
    });
  });

  it('runs the default shortcuts', () => {
    renderHook(() => useKeyboardShortcuts());
    expect(press('z', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
    press('Z', { metaKey: true, shiftKey: true });
    press('y', { ctrlKey: true });
    expect(redo).toHaveBeenCalledTimes(2);
    press('v');
    expect(useEditorStore.getState().activeTool).toBe('select');
  });

  it('leaves clipboard chords to the native events', () => {
    renderHook(() => useKeyboardShortcuts());
    expect(press('c', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press('v', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(useEditorStore.getState().activeTool).toBe('rect');
  });

  it('follows customized bindings immediately', () => {
    renderHook(() => useKeyboardShortcuts());
    const shortcuts = useShortcutStore.getState();
    expect(shortcuts.assign('tool:line', 0, 'l').ok).toBe(true);
    expect(shortcuts.assign('toggleOrtho', 0, 'F8').ok).toBe(true);
    shortcuts.clear('undo', 0);
    expect(shortcuts.assign('undo', 0, 'Mod+Alt+u').ok).toBe(true);

    press('l');
    expect(useEditorStore.getState().activeTool).toBe('line');
    press('F8');
    expect(useEditorStore.getState().orthoMode).toBe(true);
    expect(press('z', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(undo).not.toHaveBeenCalled();
    press('u', { ctrlKey: true, altKey: true });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('repeats history steps but not toggles while a key is held', () => {
    renderHook(() => useKeyboardShortcuts());
    useShortcutStore.getState().assign('toggleOrtho', 0, 'F8');
    press('F8');
    expect(press('F8', { repeat: true }).defaultPrevented).toBe(true);
    press('F8', { repeat: true });
    expect(useEditorStore.getState().orthoMode).toBe(true);
    press('z', { ctrlKey: true });
    press('z', { ctrlKey: true, repeat: true });
    expect(undo).toHaveBeenCalledTimes(2);
  });

  it('ignores keys typed into inputs and while a modal dialog is open', () => {
    renderHook(() => useKeyboardShortcuts());
    const input = document.createElement('input');
    document.body.append(input);
    press('z', { ctrlKey: true }, input);
    expect(undo).not.toHaveBeenCalled();

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    press('z', { ctrlKey: true });
    expect(undo).not.toHaveBeenCalled();
    dialog.remove();
    press('z', { ctrlKey: true });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('keeps Escape fixed: it returns to the select tool', () => {
    renderHook(() => useKeyboardShortcuts());
    const rect = new fabric.Rect({ width: 10, height: 10 });
    canvas.add(rect);
    canvas.setActiveObject(rect);
    press('Escape');
    expect(useEditorStore.getState().activeTool).toBe('select');
    expect(canvas.getActiveObject()).toBeUndefined();
  });
});
