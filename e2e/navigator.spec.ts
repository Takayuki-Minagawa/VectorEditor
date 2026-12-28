import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 1000 } });

const fixture = {
  version: 2, documentId: 'navigator-drawing', drawingMode: 'cad', cadUnit: 'mm', cadWidth: 800, cadHeight: 600,
  canvas: { width: 800, height: 600, backgroundColor: '#ffffff' }, objects: { objects: [
    { type: 'Rect', id: 'near-rect', name: 'Near rectangle', left: 100, top: 100, originX: 'left', originY: 'top', width: 200, height: 100, strokeWidth: 0, fill: '#4488cc' },
    { type: 'Circle', id: 'far-circle', name: 'Far circle', left: 1500, top: 300, originX: 'center', originY: 'center', radius: 100, strokeWidth: 0, fill: '#cc4444' },
  ] },
};

async function open(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Language: English', exact: true })
    .or(page.getByRole('button', { name: '言語: English', exact: true })).click();
  await expect(page.locator('canvas.upper-canvas')).toBeVisible();
}

// The store is read only: the view is moved through the navigator UI.
async function viewState(page: Page) {
  return page.evaluate(async () => {
    const modulePath = '/VectorEditor/src/store/useEditorStore.ts';
    const { useEditorStore } = await import(modulePath) as typeof import('../src/store/useEditorStore');
    const canvas = useEditorStore.getState().canvas!;
    const wrapper = document.querySelector('.canvas-wrapper')!;
    return {
      transform: [...canvas.viewportTransform],
      width: canvas.width,
      height: canvas.height,
      scrollLeft: wrapper.scrollLeft,
      scrollTop: wrapper.scrollTop,
    };
  });
}

test('the navigator pans the CAD view, reaches outlying objects and persists', async ({ page }) => {
  await open(page);
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'drawing.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.locator('.layer-label').filter({ hasText: 'Far circle' })).toBeVisible();

  const toggle = page.locator('.status-bar').getByRole('button', { name: 'Navigator', exact: true });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('region', { name: 'Navigator' })).toHaveCount(0);
  await toggle.click();
  const map = page.getByRole('region', { name: 'Navigator' }).getByRole('application');
  await expect(map).toBeVisible();

  // The overview spans x = 0..1600 (drawing area plus the far circle) and is
  // 200px wide with 4px padding, so the circle centre (1500, 300) is at
  // 4 + 1500 * 0.12 = 184px; the 600-unit height is centred vertically.
  const before = await viewState(page);
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + 184, box.y + box.height / 2);
  await expect.poll(async () => (await viewState(page)).transform[4]).not.toBe(before.transform[4]);
  const after = await viewState(page);
  const zoom = after.transform[0];
  expect(zoom).toBeCloseTo(before.transform[0], 6);
  expect(Math.abs(1500 * zoom + after.transform[4] - after.width / 2)).toBeLessThan(8 * zoom + 1);
  expect(Math.abs(300 * zoom + after.transform[5] - after.height / 2)).toBeLessThan(8 * zoom + 1);

  // Dragging keeps following the pointer.
  await page.mouse.move(box.x + 184, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 28, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const dragged = await viewState(page);
  expect(Math.abs(200 * zoom + dragged.transform[4] - dragged.width / 2)).toBeLessThan(8 * zoom + 1);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Navigator' })).toBeVisible();
  await page.getByRole('button', { name: 'Close navigator', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Navigator' })).toHaveCount(0);
  await expect(page.locator('.status-bar').getByRole('button', { name: 'Navigator', exact: true }))
    .toHaveAttribute('aria-pressed', 'false');
});

test('the navigator scrolls a zoomed illustration page', async ({ page }) => {
  await open(page);
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'page.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      version: 2, documentId: 'navigator-page', drawingMode: 'illustration',
      canvas: { width: 800, height: 600, backgroundColor: '#ffffff' }, objects: { objects: [
        { type: 'Rect', id: 'key-rect', name: 'Key rectangle', left: 300, top: 200, originX: 'left', originY: 'top', width: 120, height: 80, strokeWidth: 0, fill: '#4488cc' },
      ] },
    })),
  });
  await expect(page.locator('.layer-label').filter({ hasText: 'Key rectangle' })).toBeVisible();
  await page.locator('.status-bar').getByRole('button', { name: 'Navigator', exact: true }).click();
  const map = page.getByRole('region', { name: 'Navigator' }).getByRole('application');
  for (let step = 0; step < 4; step += 1) {
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  }
  // Zooming keeps the middle of the page in the middle of the view.
  const centred = await page.evaluate(() => {
    const wrapper = document.querySelector('.canvas-wrapper')!;
    return {
      x: wrapper.scrollLeft * 2 - (wrapper.scrollWidth - wrapper.clientWidth),
      y: wrapper.scrollTop * 2 - (wrapper.scrollHeight - wrapper.clientHeight),
      overflow: wrapper.scrollHeight - wrapper.clientHeight,
    };
  });
  expect(centred.overflow).toBeGreaterThan(0);
  expect(Math.abs(centred.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(centred.y)).toBeLessThanOrEqual(2);

  // Zooming out keeps the page point at the centre of the view as well.
  const pageCentre = () => page.evaluate(() => {
    const wrapper = document.querySelector('.canvas-wrapper')!;
    const area = wrapper.getBoundingClientRect();
    const sheet = wrapper.querySelector('canvas')!.getBoundingClientRect();
    return {
      x: (area.left + wrapper.clientWidth / 2 - sheet.left) / sheet.width,
      y: (area.top + wrapper.clientHeight / 2 - sheet.top) / sheet.height,
    };
  });
  await page.evaluate(() => document.querySelector('.canvas-wrapper')!.scrollBy(180, 120));
  const beforeZoomOut = await pageCentre();
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  const afterZoomOut = await pageCentre();
  expect(Math.abs(afterZoomOut.x - beforeZoomOut.x)).toBeLessThan(0.01);
  expect(Math.abs(afterZoomOut.y - beforeZoomOut.y)).toBeLessThan(0.01);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();

  // Arrow keys on the focused map step the view; the selected object is not
  // nudged by the editor's own arrow keys.
  const selectedLeftTop = () => page.evaluate(async () => {
    const modulePath = '/VectorEditor/src/store/useEditorStore.ts';
    const { useEditorStore } = await import(modulePath) as typeof import('../src/store/useEditorStore');
    const active = useEditorStore.getState().canvas!.getActiveObject();
    return active ? [active.left, active.top] : null;
  });
  await page.locator('.layer-label').filter({ hasText: 'Key rectangle' }).click();
  const placed = await selectedLeftTop();
  expect(placed).not.toBeNull();

  const beforeKeys = await viewState(page);
  await map.focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await viewState(page)).scrollTop).toBeLessThan(beforeKeys.scrollTop);
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(async () => (await viewState(page)).scrollLeft).toBeLessThan(beforeKeys.scrollLeft);
  await page.keyboard.press('Control+ArrowRight');
  expect(await selectedLeftTop()).toEqual(placed);

  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 8);
  const overflow = await page.evaluate(() => {
    const wrapper = document.querySelector('.canvas-wrapper')!;
    return wrapper.scrollHeight - wrapper.clientHeight;
  });
  await expect.poll(async () => (await viewState(page)).scrollTop).toBeGreaterThan(overflow / 2);
  const bottomRight = await viewState(page);
  expect(bottomRight.scrollLeft).toBeGreaterThan(0);
  expect(bottomRight.transform[4]).toBe(0);

  await page.mouse.click(box.x + 12, box.y + 8);
  await expect.poll(async () => (await viewState(page)).scrollTop).toBe(0);
  // The page's top-left corner is really in view, not cut off by centring.
  const corner = await page.evaluate(() => {
    const wrapper = document.querySelector('.canvas-wrapper')!.getBoundingClientRect();
    const sheet = document.querySelector('.canvas-wrapper canvas')!.getBoundingClientRect();
    return { dx: sheet.left - wrapper.left, dy: sheet.top - wrapper.top };
  });
  expect(corner.dx).toBeGreaterThanOrEqual(0);
  expect(corner.dy).toBeGreaterThanOrEqual(0);
});
