import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../i18n/useI18n';
import { useShortcutStore } from '../store/useShortcutStore';
import ShortcutHelp from './ShortcutHelp';

async function openDialog() {
  const user = userEvent.setup();
  render(<ShortcutHelp />);
  await user.click(screen.getByRole('button', { name: 'Keyboard Shortcuts' }));
  return { user, dialog: screen.getByRole('dialog') };
}

describe('ShortcutHelp', () => {
  beforeEach(() => {
    localStorage.clear();
    useI18n.getState().setLang('en');
    useShortcutStore.getState().resetAll();
  });

  it('records a new shortcut for an unassigned tool and persists it', async () => {
    const { user, dialog } = await openDialog();
    const add = within(dialog).getByRole('button', { name: 'Add a shortcut for Line' });
    await user.click(add);
    expect(add).toHaveAttribute('aria-pressed', 'true');
    expect(add).toHaveTextContent('Press keys…');

    // A modifier on its own keeps recording.
    fireEvent.keyDown(add, { key: 'Shift', shiftKey: true });
    expect(add).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(add, { key: 'L', shiftKey: true });

    expect(useShortcutStore.getState().bindings['tool:line']).toEqual(['Shift+l']);
    expect(within(dialog).getByRole('button', { name: 'Change shortcut Shift+L for Line' }))
      .toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('vectoreditor-shortcuts-v1')!))
      .toEqual({ 'tool:line': ['Shift+l'] });
  });

  it('reports conflicts and reserved keys without changing anything', async () => {
    const { user, dialog } = await openDialog();
    const add = within(dialog).getByRole('button', { name: 'Add a shortcut for Line' });
    await user.click(add);
    fireEvent.keyDown(add, { key: 'z', ctrlKey: true });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('already used by "Undo"');
    fireEvent.keyDown(add, { key: 'Tab' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('reserved');
    expect(useShortcutStore.getState().bindings['tool:line']).toEqual([]);
    expect(useShortcutStore.getState().bindings.undo).toEqual(['Mod+z']);
  });

  it('Escape cancels recording without closing the dialog', async () => {
    const { user, dialog } = await openDialog();
    const add = within(dialog).getByRole('button', { name: 'Add a shortcut for Line' });
    await user.click(add);
    fireEvent.keyDown(add, { key: 'Escape' });
    expect(add).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(add, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps focus inside the dialog after re-recording or removing a binding', async () => {
    const { user, dialog } = await openDialog();
    const change = within(dialog).getByRole('button', { name: /^Change shortcut .*Z for Undo$/ });
    await user.click(change);
    fireEvent.keyDown(change, { key: 'F2' });
    expect(useShortcutStore.getState().bindings.undo).toEqual(['F2']);
    const rerecorded = within(dialog).getByRole('button', { name: 'Change shortcut F2 for Undo' });
    expect(rerecorded).toHaveFocus();

    await user.click(within(dialog).getByRole('button', { name: 'Remove shortcut F2 from Undo' }));
    expect(useShortcutStore.getState().bindings.undo).toEqual([]);
    expect(within(dialog).getByRole('button', { name: 'Add a shortcut for Undo' })).toHaveFocus();

    // Focus never fell to <body>, so Escape still closes the dialog.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores held keys and explains unusable ones', async () => {
    const { user, dialog } = await openDialog();
    const add = within(dialog).getByRole('button', { name: 'Add a shortcut for Line' });
    await user.click(add);
    fireEvent.keyDown(add, { key: 'Enter', repeat: true });
    expect(within(dialog).getByRole('alert')).toBeEmptyDOMElement();
    fireEvent.keyDown(add, { key: 'c', ctrlKey: true, shiftKey: true });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('reserved');
    expect(add).toHaveAttribute('aria-pressed', 'true');
  });

  it('removes a binding and resets everything to defaults', async () => {
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: /^Remove shortcut .*Z from Undo$/ }));
    expect(useShortcutStore.getState().bindings.undo).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Reset all to defaults' }));
    expect(useShortcutStore.getState().bindings.undo).toEqual(['Mod+z']);
    expect(localStorage.getItem('vectoreditor-shortcuts-v1')).toBeNull();
  });
});
