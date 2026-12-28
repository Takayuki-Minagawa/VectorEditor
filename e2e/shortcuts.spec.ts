import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Language: English', exact: true })
    .or(page.getByRole('button', { name: '言語: English', exact: true })).click();
  await expect(page.locator('canvas.upper-canvas')).toBeVisible();
}

const tool = (page: Page, name: string) =>
  page.locator('.tool-panel').getByRole('button', { name, exact: true });

test('customized shortcuts work immediately, reject conflicts and survive a reload', async ({ page }) => {
  await open(page);
  await page.keyboard.press('l');
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Keyboard Shortcuts', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const add = dialog.getByRole('button', { name: 'Add a shortcut for Line', exact: true });
  await add.click();
  await page.keyboard.press('Control+z');
  await expect(dialog.getByRole('alert')).toContainText('already used by "Undo"');
  await page.keyboard.press('l');
  await expect(dialog.getByRole('button', { name: 'Change shortcut L for Line', exact: true })).toBeVisible();
  // Recording swallowed the keys: the editor behind the dialog did not react.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('l');
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('v');
  await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.locator('canvas.upper-canvas')).toBeVisible();
  await page.keyboard.press('l');
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Keyboard Shortcuts', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset all to defaults', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.keyboard.press('l');
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'false');
});
