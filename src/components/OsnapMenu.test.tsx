import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../store/useUiStore';
import { DEFAULT_OSNAP_KINDS } from '../utils/osnapSettings';
import OsnapMenu from './OsnapMenu';

describe('OsnapMenu', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({ osnapKinds: [...DEFAULT_OSNAP_KINDS] });
  });

  it('toggles snap kinds, persists them and resets to defaults', async () => {
    const user = userEvent.setup();
    render(<OsnapMenu />);
    const trigger = screen.getByRole('button', { name: /OSNAP 7\/8/ });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(8);
    expect(checkboxes.map((box) => (box as HTMLInputElement).checked))
      .toEqual([true, true, true, true, true, true, true, false]);

    await user.click(checkboxes[7]);
    await user.click(checkboxes[0]);
    expect(useUiStore.getState().osnapKinds).not.toContain('endpoint');
    expect(useUiStore.getState().osnapKinds).toContain('nearest');
    expect(JSON.parse(localStorage.getItem('vectoreditor-osnap-kinds-v1') ?? '[]'))
      .toEqual(useUiStore.getState().osnapKinds);

    await user.click(screen.getAllByRole('button')[1]);
    expect(useUiStore.getState().osnapKinds).toEqual(DEFAULT_OSNAP_KINDS);
  });

  it('closes on Escape and on an outside pointer press', async () => {
    const user = userEvent.setup();
    render(<><OsnapMenu /><p>outside</p></>);
    const trigger = screen.getByRole('button');
    await user.click(trigger);
    expect(screen.getByRole('group')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByText('outside'));
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });
});
