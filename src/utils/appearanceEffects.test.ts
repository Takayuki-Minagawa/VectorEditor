import * as fabric from 'fabric';
import { describe, expect, it } from 'vitest';
import {
  angleToLinearCoords,
  applyFillGradient,
  applyShadowConfig,
  clearFillGradient,
  createFabricGradient,
  readGradientConfig,
  readShadowConfig,
  restoreNonSolidFills,
  snapshotNonSolidFills,
  supportsFillEffect,
  toHexColor,
} from './appearanceEffects';
import { getFabricMetadata, setFabricMetadataValues } from './fabricObjectMetadata';
import { assignCadLayer } from './cadLayers';

describe('appearanceEffects', () => {
  it('converts angles to percentage coordinates and round-trips linear/radial gradients', () => {
    expect(angleToLinearCoords(0)).toEqual({ x1: 0, y1: 0.5, x2: 1, y2: 0.5 });
    const coords90 = angleToLinearCoords(90);
    expect(coords90.x1).toBeCloseTo(0.5, 6);
    expect(coords90.y1).toBeCloseTo(0, 6);
    expect(coords90.x2).toBeCloseTo(0.5, 6);
    expect(coords90.y2).toBeCloseTo(1, 6);

    const rect = new fabric.Rect({ width: 80, height: 40, fill: '#d9eaf7' });
    applyFillGradient(rect, {
      type: 'linear',
      startColor: '#112233',
      endColor: '#445566',
      angle: 135,
    });

    expect(rect.fill).toBeInstanceOf(fabric.Gradient);
    expect(readGradientConfig(rect)).toEqual({
      type: 'linear',
      startColor: '#112233',
      endColor: '#445566',
      angle: 135,
    });

    applyFillGradient(rect, {
      type: 'radial',
      startColor: '#ff0000',
      endColor: '#0000ff',
      angle: 0,
    });
    expect(readGradientConfig(rect)).toMatchObject({
      type: 'radial',
      startColor: '#ff0000',
      endColor: '#0000ff',
    });

    clearFillGradient(rect, '#abcdef');
    expect(rect.fill).toBe('#abcdef');
    expect(readGradientConfig(rect)).toBeNull();
  });

  it('filters non-fillable geometry such as lines, open paths, images, and connectors', () => {
    const line = new fabric.Line([0, 0, 50, 50]);
    const openPoly = new fabric.Polyline([{ x: 0, y: 0 }, { x: 20, y: 10 }]);
    const openPath = new fabric.Path('M 0 0 L 20 20');
    const closedPath = new fabric.Path('M 0 0 L 20 0 L 20 20 Z');
    const connector = new fabric.Group([new fabric.Line([0, 0, 20, 0])]);
    setFabricMetadataValues(connector, { objectKind: 'connector' });

    expect(supportsFillEffect(line)).toBe(false);
    expect(supportsFillEffect(openPoly)).toBe(false);
    expect(supportsFillEffect(openPath)).toBe(false);
    expect(supportsFillEffect(closedPath)).toBe(true);
    expect(supportsFillEffect(connector)).toBe(false);
  });

  it('applies, clamps, reads, and clears drop shadows', () => {
    const rect = new fabric.Rect({ width: 50, height: 50 });
    expect(readShadowConfig(rect).enabled).toBe(false);

    applyShadowConfig(rect, {
      enabled: true,
      color: 'rgb(255, 0, 128)',
      blur: 150,
      offsetX: -500,
      offsetY: 12,
    });
    expect(rect.shadow).toBeInstanceOf(fabric.Shadow);
    expect(readShadowConfig(rect)).toEqual({
      enabled: true,
      color: '#ff0080',
      blur: 100,
      offsetX: -200,
      offsetY: 12,
    });

    applyShadowConfig(rect, {
      enabled: false,
      color: '#000000',
      blur: 8,
      offsetX: 4,
      offsetY: 4,
    });
    expect(rect.shadow).toBeNull();
    expect(readShadowConfig(rect).enabled).toBe(false);
  });

  it('preserves existing gradients across snapshot/restore helpers', () => {
    const rect = new fabric.Rect({ width: 40, height: 40 });
    const grad = createFabricGradient({
      type: 'linear',
      startColor: '#111111',
      endColor: '#eeeeee',
      angle: 45,
    });
    rect.set({ fill: grad });

    const saved = snapshotNonSolidFills([rect]);
    rect.set({ fill: '#ffffff' });
    restoreNonSolidFills([rect], saved);

    expect(rect.fill).toBe(grad);
  });

  it('rejects unrecognised CSS colors in toHexColor and filters Image/Dimension/Arrow/sectionProfile', () => {
    expect(toHexColor('none', '#abcdef')).toBe('#abcdef');
    expect(toHexColor('not-a-color', '#123456')).toBe('#123456');
    expect(toHexColor('#fff', '#000000')).toBe('#ffffff');

    const img = new fabric.Image(document.createElement('canvas'));
    const dim = new fabric.Group([new fabric.Line([0, 0, 10, 0])]);
    setFabricMetadataValues(dim, { objectKind: 'dimension' });
    const arrow = new fabric.Group([new fabric.Line([0, 0, 10, 0])]);
    setFabricMetadataValues(arrow, { objectKind: 'arrow' });
    const section = new fabric.Path('M 0 0 L 10 0 L 10 10 Z');
    setFabricMetadataValues(section, { objectKind: 'sectionProfile' });

    expect(supportsFillEffect(img)).toBe(false);
    expect(supportsFillEffect(dim)).toBe(false);
    expect(supportsFillEffect(arrow)).toBe(false);
    expect(supportsFillEffect(section)).toBe(true);
  });

  it('handles Group unified shadow and distinct Shadow instances on ActiveSelection', () => {
    const group = new fabric.Group([
      new fabric.Rect({ width: 20, height: 20 }),
      new fabric.Circle({ radius: 10 }),
    ]);
    applyShadowConfig(group, {
      enabled: true,
      color: '#112233',
      blur: 6,
      offsetX: 2,
      offsetY: 3,
    });
    expect(group.shadow).toBeInstanceOf(fabric.Shadow);
    expect(group.getObjects()[0].shadow).toBeFalsy();
    expect(readShadowConfig(group)).toEqual({
      enabled: true,
      color: '#112233',
      blur: 6,
      offsetX: 2,
      offsetY: 3,
    });

    const a = new fabric.Rect({ width: 20, height: 20 });
    const b = new fabric.Rect({ width: 30, height: 30 });
    const selection = new fabric.ActiveSelection([a, b]);
    applyShadowConfig(selection, {
      enabled: true,
      color: '#445566',
      blur: 5,
      offsetX: 1,
      offsetY: 2,
    });
    expect(a.shadow).toBeInstanceOf(fabric.Shadow);
    expect(b.shadow).toBeInstanceOf(fabric.Shadow);
    expect(a.shadow).not.toBe(b.shadow);
    expect((a.shadow as fabric.Shadow).id).not.toBe((b.shadow as fabric.Shadow).id);
    expect(readShadowConfig(selection)).toMatchObject({ enabled: true, color: '#445566' });
  });

  it('only switches fillable ActiveSelection members to individual CAD layer styling', () => {
    const rect = new fabric.Rect({ width: 20, height: 20 });
    const line = new fabric.Line([0, 0, 20, 0]);
    assignCadLayer([rect, line], 'layer-1', 'layer');
    const selection = new fabric.ActiveSelection([rect, line]);

    applyFillGradient(selection, {
      type: 'linear',
      startColor: '#ff0000',
      endColor: '#00ff00',
      angle: 0,
    });

    expect(rect.fill).toBeInstanceOf(fabric.Gradient);
    expect(getFabricMetadata(rect).cadStyleMode).toBe('object');
    expect(getFabricMetadata(line).cadStyleMode).toBe('layer');
  });
});
