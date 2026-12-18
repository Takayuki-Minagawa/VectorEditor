import * as fabric from 'fabric';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../store/useEditorStore';
import { useI18n } from '../i18n/useI18n';
import GuideManagerDialog from './GuideManagerDialog';

describe('GuideManagerDialog', () => {
  afterEach(() => {
    useEditorStore.setState({
      canvas: null,
      guides: [],
      drawingMode: 'illustration',
      cadUnit: 'mm',
      history: [],
      historyIndex: -1,
    });
    useI18n.getState().setLang('ja');
    vi.restoreAllMocks();
  });

  it('adds, centers, deletes, and clears guides with CAD unit conversion', async () => {
    useI18n.getState().setLang('en');
    const canvas = new fabric.Canvas(undefined, { width: 400, height: 300 });
    useEditorStore.setState({
      canvas,
      guides: [],
      drawingMode: 'cad',
      cadUnit: 'm',
      cadWidth: 10000,
      cadHeight: 8000,
    });

    const user = userEvent.setup();
    render(<GuideManagerDialog onClose={vi.fn()} />);

    const posInput = screen.getByLabelText('Position (m)');
    await user.clear(posInput);
    await user.type(posInput, '1.5{Enter}');

    expect(useEditorStore.getState().guides).toEqual([{ orientation: 'h', position: 1500 }]);

    await user.click(screen.getByRole('button', { name: 'Center V' }));
    expect(useEditorStore.getState().guides).toEqual([
      { orientation: 'h', position: 1500 },
      { orientation: 'v', position: 5000 },
    ]);

    await user.click(screen.getByRole('button', { name: /Delete guide H 1\.500 m/ }));
    expect(useEditorStore.getState().guides).toEqual([{ orientation: 'v', position: 5000 }]);

    await user.click(screen.getByRole('button', { name: 'Clear all guides' }));
    expect(useEditorStore.getState().guides).toEqual([]);
    canvas.dispose();
  });
});
