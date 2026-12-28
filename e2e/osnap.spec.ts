import { expect, test, type Page } from '@playwright/test';

type Point = { x: number; y: number };

test.use({ viewport: { width: 1440, height: 1000 } });

const fixture = {
  version: 2, documentId: 'osnap-drawing', drawingMode: 'cad', cadUnit: 'mm', cadWidth: 800, cadHeight: 600,
  canvas: { width: 800, height: 600, backgroundColor: '#ffffff' }, objects: { objects: [
    { type: 'Line', id: 'base-line', name: 'Base line', x1: -200, y1: 0, x2: 200, y2: 0, left: 300, top: 300, originX: 'center', originY: 'center', stroke: '#000000', strokeWidth: 0 },
    { type: 'Circle', id: 'base-circle', name: 'Base circle', left: 600, top: 300, originX: 'center', originY: 'center', radius: 50, stroke: '#000000', strokeWidth: 0, fill: '' },
  ] },
};

async function open(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Language: English', exact: true })
    .or(page.getByRole('button', { name: '言語: English', exact: true })).click();
  await expect(page.locator('canvas.upper-canvas')).toBeVisible();
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'drawing.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.locator('.layer-label').filter({ hasText: 'Base line' })).toBeVisible();
}

// The store is read only: drawing and snap settings go through the UI.
async function screenPoint(page: Page, point: Point) {
  return page.evaluate(async ({ x, y }) => {
    const modulePath = '/VectorEditor/src/store/useEditorStore.ts';
    const { useEditorStore } = await import(modulePath) as typeof import('../src/store/useEditorStore');
    const canvas = useEditorStore.getState().canvas!;
    const v = canvas.viewportTransform;
    const box = canvas.upperCanvasEl.getBoundingClientRect();
    return { x: box.x + v[0] * x + v[2] * y + v[4], y: box.y + v[1] * x + v[3] * y + v[5] };
  }, point);
}

async function lastLine(page: Page): Promise<{ start: Point; end: Point }> {
  return page.evaluate(async () => {
    const modulePath = '/VectorEditor/src/store/useEditorStore.ts';
    const { useEditorStore } = await import(modulePath) as typeof import('../src/store/useEditorStore');
    const objects = useEditorStore.getState().canvas!.getObjects();
    const line = objects[objects.length - 1] as unknown as {
      x2: number; y2: number; x1: number; y1: number; getCenterPoint(): Point;
    };
    const center = line.getCenterPoint();
    const dx = (line.x2 - line.x1) / 2;
    const dy = (line.y2 - line.y1) / 2;
    return {
      start: { x: center.x - dx, y: center.y - dy },
      end: { x: center.x + dx, y: center.y + dy },
    };
  });
}

async function drawLine(page: Page, start: Point, end: Point) {
  await page.locator('.tool-panel').getByRole('button', { name: 'Line', exact: true }).click();
  const from = await screenPoint(page, start);
  const to = await screenPoint(page, end);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

test('snaps to perpendicular, tangent and nearest points and honours the OSNAP menu', async ({ page }) => {
  await open(page);

  // Perpendicular: the end lands on the base line (y = 300) directly below
  // the start, although the pointer was released a few units to the side.
  await drawLine(page, { x: 240, y: 150 }, { x: 246, y: 297 });
  let line = await lastLine(page);
  expect(line.end.y).toBeCloseTo(300, 3);
  expect(line.end.x).toBeCloseTo(line.start.x, 3);

  // Tangent: the end lies on the r=50 circle at (600, 300) and the drawn
  // line is at a right angle to the radius through it.
  await drawLine(page, { x: 700, y: 300 }, { x: 626, y: 258 });
  line = await lastLine(page);
  const radius = { x: line.end.x - 600, y: line.end.y - 300 };
  expect(Math.hypot(radius.x, radius.y)).toBeCloseTo(50, 3);
  expect(radius.x * (line.start.x - line.end.x) + radius.y * (line.start.y - line.end.y))
    .toBeCloseTo(0, 3);
  expect(line.end.y).toBeLessThan(300);

  // Nearest is opt-in; enable it and disable perpendicular in the menu.
  const trigger = page.getByRole('button', { name: /^OSNAP 7\/8$/ });
  await trigger.click();
  const menu = page.getByRole('group', { name: 'CAD object snap kinds' });
  await menu.getByLabel('Nearest', { exact: true }).check();
  await menu.getByLabel('Perpendicular', { exact: true }).uncheck();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  await drawLine(page, { x: 160, y: 150 }, { x: 180, y: 297 });
  line = await lastLine(page);
  expect(line.end.y).toBeCloseTo(300, 3);
  expect(Math.abs(line.end.x - 180)).toBeLessThan(1);
  expect(Math.abs(line.end.x - line.start.x)).toBeGreaterThan(15);

  // The choice is a browser preference and survives a reload.
  await page.reload();
  await expect(page.locator('canvas.upper-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'CAD', exact: true }).click();
  await page.getByRole('button', { name: /^OSNAP 7\/8$/ }).click();
  const reloaded = page.getByRole('group', { name: 'CAD object snap kinds' });
  await expect(reloaded.getByLabel('Nearest', { exact: true })).toBeChecked();
  await expect(reloaded.getByLabel('Perpendicular', { exact: true })).not.toBeChecked();
});

test('a click without a drag and a finishing double-click add no stray geometry', async ({ page }) => {
  await open(page);
  const count = () => page.locator('.layer-label').count();
  const before = await count();

  // Pressing and releasing beside the base line must not create a stub line.
  await page.locator('.tool-panel').getByRole('button', { name: 'Line', exact: true }).click();
  const spot = await screenPoint(page, { x: 260, y: 294 });
  await page.mouse.click(spot.x, spot.y);
  expect(await count()).toBe(before);

  // A polyline finished by a double-click beside the base line keeps exactly
  // the vertices that were clicked.
  await page.locator('.tool-panel').getByRole('button', { name: 'Polyline', exact: true }).click();
  const first = await screenPoint(page, { x: 320, y: 150 });
  const last = await screenPoint(page, { x: 326, y: 296 });
  await page.mouse.click(first.x, first.y);
  await page.mouse.dblclick(last.x, last.y);
  await expect(page.locator('.layer-label')).toHaveCount(before + 1);
  const vertices = await page.evaluate(async () => {
    const modulePath = '/VectorEditor/src/store/useEditorStore.ts';
    const { useEditorStore } = await import(modulePath) as typeof import('../src/store/useEditorStore');
    const objects = useEditorStore.getState().canvas!.getObjects();
    return (objects[objects.length - 1] as unknown as { points: unknown[] }).points.length;
  });
  expect(vertices).toBe(2);
});
