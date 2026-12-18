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

async function editorSnapshot(page: Page) {
  return page.evaluate(async () => {
    const { useEditorStore } = await import('/VectorEditor/src/store/useEditorStore.ts');
    const state = useEditorStore.getState();
    return {
      objectCount: state.canvas!.getObjects().length,
      centers: state.canvas!.getObjects().map((obj) => {
        const center = obj.getCenterPoint();
        return { x: Math.round(center.x), y: Math.round(center.y) };
      }),
      guides: state.guides,
    };
  });
}

test('creates rectangular and polar arrays and reverts each in one Undo step', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '矩形', exact: true }).click();
  const a = await canvasPoint(page, 0.2, 0.2);
  const b = await canvasPoint(page, 0.26, 0.26);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();

  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(1);

  // Rectangular array 2x3 -> 6 objects
  await page.locator('.toolbar').getByRole('button', { name: '配列複写', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '複製を実行' }).click();
  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(6);

  // One Undo restores 1 object, Redo brings 6 back
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(6);

  // Polar array: draw a small circle offset from canvas center (400, 300), create 4-item 360° array
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(1);
  await page.getByRole('button', { name: '円', exact: true }).click();
  const c = await canvasPoint(page, 0.65, 0.45);
  const d = await canvasPoint(page, 0.7, 0.52);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(d.x, d.y);
  await page.mouse.up();
  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(2);

  await page.locator('.toolbar').getByRole('button', { name: '配列複写', exact: true }).click();
  await dialog.getByRole('tab', { name: '円形配列' }).click();
  await dialog.getByLabel('合計個数').fill('4');
  await dialog.getByLabel('合計角度 (°)').fill('360');
  await dialog.getByLabel('中心 X (px)').fill('400');
  await dialog.getByLabel('中心 Y (px)').fill('300');
  await dialog.getByRole('button', { name: '複製を実行' }).click();

  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(5);
  const polarCenters = (await editorSnapshot(page)).centers.slice(1);
  expect(polarCenters).toHaveLength(4);
  const radii = polarCenters.map((pt) => Math.hypot(pt.x - 400, pt.y - 300));
  radii.forEach((radius) => expect(radius).toBeCloseTo(radii[0], -1));
  expect(new Set(polarCenters.map((pt) => `${Math.round(pt.x / 10)},${Math.round(pt.y / 10)}`)).size).toBe(4);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await editorSnapshot(page)).objectCount).toBe(2);
});

test('adds, deletes, clears, and undoes numeric guides', async ({ page }) => {
  await open(page);
  await page.locator('.toolbar').getByRole('button', { name: 'ガイド管理', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('向き').selectOption('h');
  await dialog.getByLabel('位置 (px)').fill('200');
  await dialog.getByRole('button', { name: 'ガイド追加' }).click();

  await dialog.getByLabel('向き').selectOption('v');
  await dialog.getByLabel('位置 (px)').fill('300');
  await dialog.getByRole('button', { name: 'ガイド追加' }).click();

  await expect.poll(async () => (await editorSnapshot(page)).guides).toEqual([
    { orientation: 'h', position: 200 },
    { orientation: 'v', position: 300 },
  ]);

  // Delete first guide
  await dialog.getByRole('button', { name: /ガイドを削除 H 200/ }).click();
  await expect.poll(async () => (await editorSnapshot(page)).guides).toEqual([
    { orientation: 'v', position: 300 },
  ]);

  // Clear all guides
  await dialog.getByRole('button', { name: 'ガイド全削除' }).click();
  await expect.poll(async () => (await editorSnapshot(page)).guides).toEqual([]);

  await dialog.locator('.nm-cancel').click();
  await expect(dialog).toBeHidden();

  // Undo restores the cleared guide
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await editorSnapshot(page)).guides).toEqual([
    { orientation: 'v', position: 300 },
  ]);
});
