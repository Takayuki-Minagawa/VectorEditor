import * as fabric from 'fabric';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../store/useEditorStore';
import { useI18n } from '../i18n/useI18n';
import ArrayCopyDialog from './ArrayCopyDialog';

describe('ArrayCopyDialog', () => {
  afterEach(() => {
    useEditorStore.setState({
      canvas: null,
      selectedObjectIds: [],
      drawingMode: 'illustration',
      cadUnit: 'mm',
      history: [],
      historyIndex: -1,
    });
    useI18n.getState().setLang('ja');
    vi.restoreAllMocks();
  });

  it('converts CAD cm spacing to mm and executes rectangular array copy', async () => {
    useI18n.getState().setLang('en');
    const canvas = new fabric.Canvas(undefined, { width: 500, height: 500 });
    const rect = new fabric.Rect({ left: 10, top: 20, width: 30, height: 30, originX: 'left', originY: 'top' });
    canvas.add(rect);
    canvas.setActiveObject(rect);
    const pushHistory = vi.fn();

    useEditorStore.setState({
      canvas,
      selectedObjectIds: ['rect-1'],
      drawingMode: 'cad',
      cadUnit: 'cm',
      cadWidth: 1000,
      cadHeight: 1000,
      pushHistory,
    });

    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<ArrayCopyDialog onClose={onClose} />);

    await user.clear(screen.getByLabelText('X spacing (cm)'));
    await user.type(screen.getByLabelText('X spacing (cm)'), '5');
    await user.clear(screen.getByLabelText('Y spacing (cm)'));
    await user.type(screen.getByLabelText('Y spacing (cm)'), '2');

    await user.click(screen.getByRole('button', { name: 'Create array' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    canvas.discardActiveObject();
    expect(canvas.getObjects()).toHaveLength(6);
    expect(canvas.getObjects()[1].left).toBe(60);
    expect(canvas.getObjects()[3].top).toBe(40);
    expect(pushHistory).toHaveBeenCalledOnce();
    canvas.dispose();
  });

  it('supports keyboard tab switching, Selection center, and disables apply when selection clears', async () => {
    useI18n.getState().setLang('en');
    const canvas = new fabric.Canvas(undefined, { width: 400, height: 400 });
    const rect = new fabric.Rect({ left: 80, top: 60, width: 40, height: 20, strokeWidth: 0, originX: 'left', originY: 'top' });
    canvas.add(rect);
    canvas.setActiveObject(rect);

    useEditorStore.setState({
      canvas,
      selectedObjectIds: ['rect-1'],
      drawingMode: 'illustration',
    });

    const user = userEvent.setup();
    render(<ArrayCopyDialog onClose={vi.fn()} />);

    const rectTab = screen.getByRole('tab', { name: 'Rectangular' });
    rectTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Polar' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('button', { name: 'Selection center' }));
    expect(screen.getByLabelText('Center X (px)')).toHaveValue(100);
    expect(screen.getByLabelText('Center Y (px)')).toHaveValue(70);

    canvas.discardActiveObject();
    useEditorStore.setState({ selectedObjectIds: [] });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create array' })).toBeDisabled();
    });
    canvas.dispose();
  });
});
