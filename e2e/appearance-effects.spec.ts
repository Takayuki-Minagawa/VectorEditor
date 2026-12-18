import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.goto('./');
  await expect(page.locator('canvas.upper-canvas')).toBeVisible();
}

async function canvasPoint(page: Page, x: number, y: number) {
  const box = await page.locator('canvas.upper-canvas').boundingBox();
  if (!box) throw new Error('Canvas is missing');
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

async function firstObjectState(page: Page) {
  return page.evaluate(async () => {
    const { useEditorStore } = await import('/VectorEditor/src/store/useEditorStore.ts');
    const state = useEditorStore.getState();
    const obj = state.canvas!.getObjects()[0];
    return obj ? obj.toObject() as {
      fill?: unknown;
      strokeWidth?: number;
      shadow?: { color?: string; blur?: number; offsetX?: number; offsetY?: number } | null;
    } : null;
  });
}

test('applies linear gradient and drop shadow, preserves gradient on stroke edits, and exports SVG/JSON', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '矩形', exact: true }).click();
  const a = await canvasPoint(page, 0.25, 0.25);
  const b = await canvasPoint(page, 0.55, 0.55);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();

  await expect.poll(async () => (await firstObjectState(page)) !== null).toBe(true);

  await page.getByLabel('塗り種別').selectOption('linear');
  await expect.poll(async () => {
    const fill = (await firstObjectState(page))?.fill as { type?: string } | undefined;
    return fill?.type;
  }).toBe('linear');

  // Editing stroke width must preserve the existing gradient fill
  const strokeWidthInput = page.getByLabel('線幅');
  await strokeWidthInput.fill('5');
  await strokeWidthInput.blur();
  await expect.poll(async () => (await firstObjectState(page))?.strokeWidth).toBe(5);
  const afterStrokeFill = (await firstObjectState(page))?.fill as { type?: string } | undefined;
  expect(afterStrokeFill?.type).toBe('linear');

  // Enable drop shadow
  const shadowCheckbox = page.getByLabel('ドロップシャドウ');
  await shadowCheckbox.check();
  await shadowCheckbox.blur();
  await expect.poll(async () => (await firstObjectState(page))?.shadow?.blur).toBe(8);

  // Undo removes shadow while keeping gradient; Redo restores shadow
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await firstObjectState(page))?.shadow ?? null).toBeNull();
  expect(((await firstObjectState(page))?.fill as { type?: string } | undefined)?.type).toBe('linear');

  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await firstObjectState(page))?.shadow?.blur).toBe(8);

  // JSON save preserves gradient & shadow
  const jsonDownload = page.waitForEvent('download');
  await page.locator('.toolbar').getByRole('button', { name: '保存', exact: true }).click();
  const saved = JSON.parse(await readFile((await (await jsonDownload).path())!, 'utf8'));
  expect(saved.objects.objects[0].fill.type).toBe('linear');
  expect(saved.objects.objects[0].shadow.blur).toBe(8);

  // SVG export includes linearGradient & filter
  await page.locator('.toolbar').getByRole('button', { name: '出力', exact: true }).click();
  await page.getByLabel('形式').selectOption('svg');
  const svgDownload = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: '出力', exact: true }).click();
  const svgText = await readFile((await (await svgDownload).path())!, 'utf8');
  expect(svgText).toContain('<linearGradient');
  expect(svgText).toContain('<filter');
});
