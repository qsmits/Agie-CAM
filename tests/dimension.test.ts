import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf — DIMENSION → annotation', () => {
  it('extracts a DIMENSION as an annotation, not a cut entity', () => {
    const doc = parseDxf('with-dimension.dxf', load('with-dimension.dxf'));
    // The fixture has 1 LINE + 1 DIMENSION.  The dimension must NOT appear
    // in entities (it's not a cut path), only in annotations.
    expect(doc.entities).toHaveLength(1);
    expect(doc.entities[0].type).toBe('LINE');
    expect(doc.annotations).toHaveLength(1);

    const ann = doc.annotations[0];
    expect(ann.text).toBe('12.5');
    expect(ann.textPosition.x).toBe(5.0);
    expect(ann.textPosition.y).toBe(3.0);
    expect(ann.layer).toBe('DIMS');
  });

  it('does not list DIMENSION as a skipped (unsupported) entity', () => {
    const doc = parseDxf('with-dimension.dxf', load('with-dimension.dxf'));
    const skippedTypes = doc.skipped.map((s) => s.type);
    expect(skippedTypes).not.toContain('DIMENSION');
  });

  it('captures the dimension anchor (definition) point when present', () => {
    const doc = parseDxf('with-dimension.dxf', load('with-dimension.dxf'));
    const ann = doc.annotations[0];
    expect(ann.anchorPoint).toEqual({ x: 5.0, y: 1.0 });
  });
});
