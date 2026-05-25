import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layersStore } from '../src/stores/layers.svelte';
import { parseDxf } from '../src/dxf/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('LayersStore', () => {
  beforeEach(() => {
    layersStore.reset();
  });

  it('is visible by default for any layer', () => {
    expect(layersStore.isVisible('0')).toBe(true);
    expect(layersStore.isVisible('DIMS')).toBe(true);
    expect(layersStore.isVisible('construction')).toBe(true);
  });

  it('toggle hides a layer, second toggle restores it', () => {
    expect(layersStore.isVisible('0')).toBe(true);
    layersStore.toggle('0');
    expect(layersStore.isVisible('0')).toBe(false);
    layersStore.toggle('0');
    expect(layersStore.isVisible('0')).toBe(true);
  });

  it('toggle is independent across layers', () => {
    layersStore.toggle('DIMS');
    expect(layersStore.isVisible('DIMS')).toBe(false);
    expect(layersStore.isVisible('0')).toBe(true);
  });

  it('showAll clears all hidden layers', () => {
    layersStore.toggle('0');
    layersStore.toggle('DIMS');
    layersStore.toggle('helpers');
    expect(layersStore.hidden.size).toBe(3);
    layersStore.showAll();
    expect(layersStore.hidden.size).toBe(0);
    expect(layersStore.isVisible('0')).toBe(true);
    expect(layersStore.isVisible('DIMS')).toBe(true);
  });

  it('reset clears all hidden layers', () => {
    layersStore.toggle('0');
    expect(layersStore.hidden.size).toBe(1);
    layersStore.reset();
    expect(layersStore.hidden.size).toBe(0);
  });

  it('hiding layer "0" on a square.dxf makes every entity invisible', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    // square.dxf is authored on the default '0' layer.
    expect(doc.entities.every((e) => e.layer === '0')).toBe(true);
    layersStore.toggle('0');
    expect(doc.entities.every((e) => !layersStore.isVisible(e.layer))).toBe(true);
  });
});
