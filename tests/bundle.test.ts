import { describe, it, expect } from 'vitest';
import { emitMpf, emitNcl, emitSbr } from '../src/sbl/bundle';

describe('emitMpf', () => {
  it('emits a single CRLF-terminated line pointing at <basename>.SBR', () => {
    expect(emitMpf('PART42')).toBe('PART42.SBR\r\n');
  });
});

describe('emitNcl', () => {
  it('starts with the ###NCL1.0 header', () => {
    const ncl = emitNcl(['x.iso'], 'PART');
    expect(ncl.startsWith('###NCL1.0\r\n')).toBe(true);
  });
  it('lists every ISO, then the SBL, then the SBR', () => {
    const ncl = emitNcl(['a.iso', 'b.iso'], 'PART');
    const lines = ncl.split('\r\n').filter(Boolean);
    expect(lines).toEqual(['###NCL1.0', 'a.iso', 'b.iso', 'PART.SBL', 'PART.SBR']);
  });
  it('uses CRLF line endings throughout', () => {
    const ncl = emitNcl(['x.iso'], 'PART');
    expect(ncl.endsWith('\r\n')).toBe(true);
    expect(ncl.includes('\r\n')).toBe(true);
    // No bare \n anywhere except inside a \r\n pair.
    expect(ncl.replace(/\r\n/g, '')).not.toContain('\n');
  });
  it('manifest does NOT list its own .MPF entry point', () => {
    const ncl = emitNcl(['x.iso'], 'PART');
    expect(ncl).not.toContain('.MPF');
  });
});

describe('emitSbr', () => {
  it('emits one IMPORT directive per workname mapping AGIE.USING_<w>.ISO to <w>.ISO', () => {
    const sbr = emitSbr(['TEST1', 'TEST2']);
    expect(sbr).toBe(
      'AGIE.USING_TEST1.ISO IMPORT TEST1.ISO;\r\n' +
      'AGIE.USING_TEST2.ISO IMPORT TEST2.ISO;\r\n'
    );
  });
  it('handles a single workname', () => {
    expect(emitSbr(['ETEST1'])).toBe('AGIE.USING_ETEST1.ISO IMPORT ETEST1.ISO;\r\n');
  });
  it('handles multi-pass naming (suffix preserved verbatim)', () => {
    const sbr = emitSbr(['JOB11', 'JOB12']);
    expect(sbr).toContain('AGIE.USING_JOB11.ISO IMPORT JOB11.ISO;');
    expect(sbr).toContain('AGIE.USING_JOB12.ISO IMPORT JOB12.ISO;');
  });
});
