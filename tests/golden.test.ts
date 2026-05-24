import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';
import { orderChain } from '../src/chain/ordering';
import { emitMoves, emitFile } from '../src/gcode/emit';

const __dirname = dirname(fileURLToPath(import.meta.url));

const EXPECTED =
  '\n' +
  'N5 G90; \n' +
  'N7 G00 X  0.000000 Y-20.000000; \n' +
  'N9 G01 X  0.000000 Y-18.000000; \n' +
  'N11 G01 X 22.767021 Y -2.681294; \n' +
  'N13 G02 X 25.000000 Y-10.000000 I  2.232979 J -3.318706; \n' +
  'N15 G01 X 24.000000 Y-10.000000; \n' +
  'N17 G03 X 20.000000 Y-14.000000 I  0.000000 J -4.000000; \n' +
  'N19 G01 X 20.000000 Y-20.000000; \n' +
  'N21 M02; \n';

describe('golden - testprogramma', () => {
  it('produces the expected ISO file', () => {
    const text = readFileSync(resolve(__dirname, 'fixtures', 'testprogramma.dxf'), 'utf8');
    const doc = parseDxf('testprogramma.dxf', text);

    const chain = orderChain(doc.entities, 0.01);
    if (chain.kind !== 'open') throw new Error('expected open chain, got ' + chain.kind);

    const ordered = chain.walk.map((s) => ({
      entity: doc.entities.find((e) => e.id === s.entityId)!,
      reversed: s.reversed,
    }));
    const moves = emitMoves(ordered);
    const out = emitFile({ start: chain.startPoint, moves });

    expect(out).toBe(EXPECTED);
  });
});
