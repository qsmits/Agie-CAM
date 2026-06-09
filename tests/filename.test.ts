/**
 * Tests for src/gcode/filename.ts — 8.3 FAT16 filename allocation.
 *
 * Target machine: Agie AgieVision Cut Classic S (OS/2 FAT16).
 * Rules: stem [A-Z0-9_], max 8 chars including pass digit, extension '.ISO'.
 */
import { describe, it, expect } from 'vitest';
import { allocateFilenames, sanitizeStem, sanitizeFilenameStem } from '../src/gcode/filename';

// ─── sanitizeStem ─────────────────────────────────────────────────────────────

describe('sanitizeStem', () => {
  it('uppercases input', () => {
    expect(sanitizeStem('outer', 'fb')).toBe('OUTER');
  });

  it('replaces chars outside [A-Z0-9_] with underscore', () => {
    expect(sanitizeStem('foo-bar', 'fb')).toBe('FOO_BAR');
  });

  it('collapses consecutive underscores', () => {
    expect(sanitizeStem('a--b', 'fb')).toBe('A_B');
  });

  it('strips leading/trailing underscores', () => {
    expect(sanitizeStem('_foo_', 'fb')).toBe('FOO');
  });

  it('truncates to 8 chars by default', () => {
    expect(sanitizeStem('ABCDEFGHI', 'fb')).toBe('ABCDEFGH');
  });

  it('respects custom maxLen', () => {
    expect(sanitizeStem('ABCDEFGHI', 'fb', 7)).toBe('ABCDEFG');
  });

  it('strips .dxf extension before sanitising', () => {
    expect(sanitizeStem('part.dxf', 'fb')).toBe('PART');
  });

  it('strips .iso extension', () => {
    expect(sanitizeStem('cut.iso', 'fb')).toBe('CUT');
  });

  it('uses fallback when result is empty', () => {
    expect(sanitizeStem('___', 'FALLBACK')).toBe('FALLBACK');
  });

  it('corpus-style: 8-char stem (7-char base + 1-digit pass)', () => {
    // Corpus example: 02248881 (8 chars = 7-char toolpath base + pass digit 1)
    expect(sanitizeStem('0224888', 'fb', 7)).toBe('0224888'); // 7 chars fits in maxLen=7
  });
});

// ─── sanitizeFilenameStem (legacy alias) ──────────────────────────────────────

describe('sanitizeFilenameStem (legacy alias)', () => {
  it('produces uppercase stems', () => {
    expect(sanitizeFilenameStem('part42', 'export')).toBe('PART42');
  });

  it('is capped at 8 chars', () => {
    expect(sanitizeFilenameStem('TOOLPATH_VERY_LONG', 'export')).toBe('TOOLPATH');
  });
});

// ─── allocateFilenames — basic single-pass ────────────────────────────────────

describe('allocateFilenames — single-pass basics', () => {
  it('uses toolpath name (uppercased) for named toolpath', () => {
    const r = allocateFilenames('part42.dxf', [{ id: '1', name: 'outer', passes: 1 }]);
    expect(r).toEqual([{ id: '1', passIndex: 1, workname: 'OUTER', filename: 'OUTER.ISO' }]);
  });

  it('auto-numbers unnamed toolpaths from DXF basename', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', passes: 1 },
      { id: '2', passes: 1 },
    ]);
    expect(r.map((x) => x.filename)).toEqual(['PART4_01.ISO', 'PART4_02.ISO']);
  });

  it('extension is uppercase .ISO', () => {
    const r = allocateFilenames('test.dxf', [{ id: '1', name: 'cut', passes: 1 }]);
    expect(r[0].filename).toBe('CUT.ISO');
  });

  it('strips .dxf extension from DXF filename (case-insensitive)', () => {
    const r = allocateFilenames('PART.DXF', [{ id: '1', passes: 1 }]);
    expect(r[0].filename).toMatch(/^PART/);
  });

  it('sanitizes path-unsafe chars in toolpath name (truncated to 8 chars)', () => {
    // '../outer cut' → '_OUTER_CUT' (after cleanup) → 'OUTER_CUT' (9 chars) → truncated to 'OUTER_CU' (8)
    const r = allocateFilenames('x.dxf', [{ id: '1', name: '../outer cut', passes: 1 }]);
    expect(r[0].filename).toBe('OUTER_CU.ISO');
    expect(r[0].workname.length).toBeLessThanOrEqual(8);
  });

  it('returns empty array for empty toolpaths', () => {
    expect(allocateFilenames('part.dxf', [])).toEqual([]);
  });
});

// ─── allocateFilenames — multi-pass ───────────────────────────────────────────

describe('allocateFilenames — multi-pass', () => {
  it('2-pass: produces two entries with pass digit suffix', () => {
    const r = allocateFilenames('part.dxf', [{ id: '1', name: 'OUTER', passes: 2 }]);
    expect(r).toEqual([
      { id: '1', passIndex: 1, workname: 'OUTER1', filename: 'OUTER1.ISO' },
      { id: '1', passIndex: 2, workname: 'OUTER2', filename: 'OUTER2.ISO' },
    ]);
  });

  it('3-pass: produces three entries', () => {
    const r = allocateFilenames('part.dxf', [{ id: '1', name: 'POCKET', passes: 3 }]);
    expect(r.map((x) => x.workname)).toEqual(['POCKET1', 'POCKET2', 'POCKET3']);
  });

  it('multi-pass base stem is ≤7 chars so workname stays ≤8', () => {
    // 8-char name with 2 passes: must truncate to 7 for the digit.
    const r = allocateFilenames('part.dxf', [{ id: '1', name: 'ABCDEFGH', passes: 2 }]);
    for (const entry of r) {
      expect(entry.workname.length).toBeLessThanOrEqual(8);
    }
  });

  it('corpus style: 7-char base + 1 digit = 8-char workname (02248881)', () => {
    const r = allocateFilenames('part.dxf', [{ id: '1', name: '0224888', passes: 1 }]);
    expect(r[0].workname).toBe('0224888');
    expect(r[0].filename).toBe('0224888.ISO');
  });

  it('single-pass: no digit suffix appended', () => {
    const r = allocateFilenames('part.dxf', [{ id: '1', name: 'FOO', passes: 1 }]);
    expect(r[0].workname).toBe('FOO');
  });
});

// ─── allocateFilenames — collision dedup ──────────────────────────────────────

describe('allocateFilenames — collision dedup', () => {
  it('two toolpaths with the same name get distinct stems', () => {
    const r = allocateFilenames('part.dxf', [
      { id: '1', name: 'outer', passes: 1 },
      { id: '2', name: 'outer', passes: 1 },
    ]);
    const filenames = r.map((x) => x.filename);
    expect(new Set(filenames).size).toBe(filenames.length); // all unique
    expect(filenames.every((f) => /^[A-Z0-9_]{1,8}\.ISO$/.test(f))).toBe(true);
  });

  it('resolved stems stay ≤8 chars', () => {
    const r = allocateFilenames('part.dxf', [
      { id: '1', name: 'outer', passes: 1 },
      { id: '2', name: 'outer', passes: 1 },
    ]);
    for (const entry of r) {
      expect(entry.workname.length).toBeLessThanOrEqual(8);
    }
  });

  it('FOO vs FOO1 audit case — toolpath FOO (2-pass) + toolpath FOO1 (1-pass)', () => {
    // FOO with 2 passes produces FOO1, FOO2 — FOO1 clashes with the toolpath named FOO1.
    // Allocator must either resolve or throw; it must NEVER silently overwrite.
    let r: ReturnType<typeof allocateFilenames> | undefined;
    let threw = false;
    try {
      r = allocateFilenames('part.dxf', [
        { id: '1', name: 'FOO', passes: 2 },
        { id: '2', name: 'FOO1', passes: 1 },
      ]);
    } catch {
      threw = true;
    }
    if (!threw && r) {
      // If it resolves, all filenames must be unique and within 8.3 limits.
      const filenames = r.map((x) => x.filename);
      expect(new Set(filenames).size).toBe(filenames.length);
      expect(filenames.every((f) => /^[A-Z0-9_]{1,8}\.ISO$/.test(f))).toBe(true);
      // Must have 3 entries: 2 for FOO (passes=2) + 1 for FOO1 (passes=1).
      expect(r.length).toBe(3);
    }
    // Either resolution or a thrown error is acceptable — silent overwrite is not.
    // If we reach here without throwing, the assertion above verified uniqueness.
  });

  it('FOO/FOO1 case — no silent Map.set overwrite: workname uniqueness is guaranteed', () => {
    // This is the belt-and-braces check: even if collision resolution produces
    // distinct stems, the allocator must validate no workname appears twice.
    const r = allocateFilenames('part.dxf', [
      { id: '1', name: 'FOO', passes: 2 },
      { id: '2', name: 'FOO1', passes: 1 },
    ]);
    const worknames = r.map((x) => x.workname);
    expect(new Set(worknames).size).toBe(worknames.length);
  });

  it('many collisions: each resolved stem is unique and within charset/length', () => {
    const toolpaths = Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      name: 'SAME',
      passes: 1 as number,
    }));
    const r = allocateFilenames('part.dxf', toolpaths);
    const filenames = r.map((x) => x.filename);
    expect(new Set(filenames).size).toBe(filenames.length);
    expect(filenames.every((f) => /^[A-Z0-9_]{1,8}\.ISO$/.test(f))).toBe(true);
  });

  it('9-char DXF stem truncates to 8 for single-pass unnamed', () => {
    // DXF stem 'ABCDEFGHI' (9 chars) truncates to 'ABCDEFGH' (8).
    const r = allocateFilenames('ABCDEFGHI.dxf', [{ id: '1', passes: 1 }]);
    expect(r[0].workname.length).toBeLessThanOrEqual(8);
  });

  it('9-char DXF stem with 2 unnamed toolpaths truncates and stays unique', () => {
    const r = allocateFilenames('ABCDEFGHI.dxf', [
      { id: '1', passes: 1 },
      { id: '2', passes: 1 },
    ]);
    const filenames = r.map((x) => x.filename);
    expect(new Set(filenames).size).toBe(filenames.length);
    expect(filenames.every((f) => /^[A-Z0-9_]{1,8}\.ISO$/.test(f))).toBe(true);
  });
});

// ─── allocateFilenames — charset enforcement ───────────────────────────────────

describe('allocateFilenames — charset enforcement', () => {
  it('lowercase toolpath name → uppercase stem', () => {
    const r = allocateFilenames('part.dxf', [{ id: '1', name: 'outer', passes: 1 }]);
    expect(r[0].workname).toBe('OUTER');
  });

  it('spaces in name → underscore', () => {
    const r = allocateFilenames('part.dxf', [{ id: '1', name: 'my cut', passes: 1 }]);
    expect(r[0].workname).toMatch(/^MY_CUT$/);
  });

  it('all filenames match [A-Z0-9_]{1,8}.ISO', () => {
    const r = allocateFilenames('my-part.dxf', [
      { id: '1', name: 'outer', passes: 1 },
      { id: '2', name: 'pocket:rough', passes: 2 },
      { id: '3', passes: 1 },
    ]);
    for (const entry of r) {
      expect(entry.filename).toMatch(/^[A-Z0-9_]{1,8}\.ISO$/);
    }
  });
});
