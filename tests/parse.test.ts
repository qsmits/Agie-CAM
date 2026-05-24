import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf', () => {
  it('parses a single LINE', () => {
    const doc = parseDxf('single-line.dxf', load('single-line.dxf'));
    expect(doc.entities).toHaveLength(1);
    expect(doc.entities[0].type).toBe('LINE');
    if (doc.entities[0].type !== 'LINE') throw new Error();
    expect(doc.entities[0].start).toEqual({ x: 0, y: 0 });
    expect(doc.entities[0].end).toEqual({ x: 10, y: 0 });
  });

  it('parses 4 LINEs and computes bounds', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    expect(doc.entities).toHaveLength(4);
    expect(doc.bounds).toEqual({ min: { x: 0, y: 0 }, max: { x: 10, y: 10 } });
  });

  it('assigns unique ids', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    const ids = doc.entities.map((e) => e.id);
    expect(new Set(ids).size).toBe(4);
  });
});
