#!/usr/bin/env node
/**
 * decode.mjs — Agie Factory Technology Database Decoder
 *
 * Parses all 2,972 records from /Volumes/NO NAME/VMI_DATA/CUT/TECHDB/AGIEDB/
 * and emits reference/tech-catalog/agiedb-catalog.json.
 *
 * Source format: OS/2 binary INI (HINI), same format as MACHINES.INI.
 * Each record file (OUT/NNNNN.INI) contains:
 *   - Sections named "tc00" (main cut), "tc01".."tc0N" (trims), "brok" (thread/wire break)
 *   - Keys: I, P, td, Vs, ISH, Ton, Reg, UHP, PPV, Aw, Fw, ACO, ACOX, B, Q, p, K, Str, Ofs, Mode, SPL, SPD, xCw, xCC, xMT
 *   - [Info] section with: Origin, Version, AmountOfTrim
 *
 * Name index (IDENTIFS.INI) maps record_number -> {record_name: axis_string}
 * where axis_string format is: "date MAC MAT MAF DIF HEI RUG TOL TOE"
 *
 * Naming grammar (validated below):
 *   [mat3][wire3][dia2][variant3][height3][hgrp][ra3][qlvl3]
 * Example: estbca25vsn080b035100
 *   est=steel, bca=BercoCut-A, 25=0.25mm, vsn=variant, 080=80mm height, b=height-group, 035=Ra0.35µm, 100=quality-100
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..');
const MOUNT = '/Volumes/NO NAME';
const AGIEDB_DIR = `${MOUNT}/VMI_DATA/CUT/TECHDB/AGIEDB`;
const IDENTIFS_PATH = `${AGIEDB_DIR}/IDENTIFS.INI`;
const OUT_DIR = `${AGIEDB_DIR}/OUT`;
const OUT_CATALOG = join(PROJECT_ROOT, 'reference', 'tech-catalog', 'agiedb-catalog.json');

// ─── OS/2 binary INI parser ─────────────────────────────────────────────────

function cString(buf, offset, length) {
  const end = offset + length;
  const zero = buf.indexOf(0, offset);
  const actualEnd = (zero >= offset && zero < end) ? zero : end;
  return buf.toString('latin1', offset, actualEnd);
}

function readU32(buf, offset) { return buf.readUInt32LE(offset); }
function readU16(buf, offset) { return buf.readUInt16LE(offset); }

/**
 * Decode an OS/2 INI binary buffer.
 * Returns: Array of { name: string, keys: {[key]: string} }
 */
function decodeOs2Ini(buf) {
  if (buf.length < 24) return [];
  const sig = readU32(buf, 0);
  if (sig !== 0xffffffff) return [];

  const firstAppOffset = readU32(buf, 4);
  const sections = [];

  let appOffset = firstAppOffset;
  const seenApps = new Set();

  while (appOffset !== 0) {
    if (appOffset < 0 || appOffset + 20 > buf.length) break;
    if (seenApps.has(appOffset)) break;
    seenApps.add(appOffset);

    const nextAppOffset = readU32(buf, appOffset);
    const firstKeyOffset = readU32(buf, appOffset + 4);
    const nameLength = readU16(buf, appOffset + 12);
    const nameOffset = readU32(buf, appOffset + 16);
    const name = cString(buf, nameOffset, nameLength);

    const keys = {};
    let keyOffset = firstKeyOffset;
    const seenKeys = new Set();

    while (keyOffset !== 0) {
      if (keyOffset < 0 || keyOffset + 24 > buf.length) break;
      if (seenKeys.has(keyOffset)) break;
      seenKeys.add(keyOffset);

      const nextKeyOffset = readU32(buf, keyOffset);
      const keyLength = readU16(buf, keyOffset + 8);
      const keyNameOffset = readU32(buf, keyOffset + 12);
      const valueLength = readU16(buf, keyOffset + 16);
      const valueOffset = readU32(buf, keyOffset + 20);

      const key = cString(buf, keyNameOffset, keyLength);
      const value = cString(buf, valueOffset, valueLength);
      keys[key] = value;

      keyOffset = nextKeyOffset;
    }

    sections.push({ name, keys });
    appOffset = nextAppOffset;
  }

  return sections;
}

// ─── Fixed-point axis value decoder ─────────────────────────────────────────
// Agie uses "MMMsE" format where MMM=mantissa, s=sign(+/-), E=exponent
// e.g. 250-3 = 250 * 10^-3 = 0.250, 100+0 = 100 * 10^0 = 100, 800-2 = 8.00

function decodeFixed(token) {
  if (!token) return null;
  const m = token.match(/^(\d+)([+-])(\d+)$/);
  if (!m) return null;
  const mantissa = parseInt(m[1], 10);
  const sign = m[2] === '+' ? 1 : -1;
  const exp = parseInt(m[3], 10);
  return mantissa * Math.pow(10, sign * exp);
}

// ─── Name grammar decoder ────────────────────────────────────────────────────

/** Material code → full name mapping (from MAT axis + empirical analysis) */
const MATERIAL_MAP = {
  est: { name: 'Steel',       matCode: '0001', desc: 'Carbon/tool steel (standard)' },
  cst: { name: 'Steel',       matCode: '0001', desc: 'Carbon/tool steel (carbide-optimised)' },
  ehm: { name: 'Hard Metal',  matCode: '0031', desc: 'Cemented carbide (standard)' },
  chm: { name: 'Hard Metal',  matCode: '0031', desc: 'Cemented carbide (carbide-optimised)' },
  ecu: { name: 'Copper',      matCode: '0011', desc: 'Copper/CuZn alloy (standard)' },
  ccu: { name: 'Copper',      matCode: '0011', desc: 'Copper/CuZn alloy (carbide-optimised)' },
  egr: { name: 'Graphite',    matCode: '0021', desc: 'Graphite electrode' },
};

/** Wire code → family + MAF mapping */
const WIRE_MAP = {
  bca: { family: 'BercoCut-A',  mafCode: '0020', desc: 'Berco brass-coated wire' },
  cca: { family: 'CCA',         mafCode: '0000', desc: 'Agietron CoilCut-A (brass)' },
  ccd: { family: 'CCD',         mafCode: '0010', desc: 'Agietron CoilCut-D (diffusion-annealed)' },
  ccs: { family: 'CCS',         mafCode: '0030', desc: 'Agietron CoilCut-S (steel core)' },
  ccw: { family: 'CCW',         mafCode: '0060', desc: 'Agietron CoilCut-W (coated)' },
  wol: { family: 'Tungsten',    mafCode: '0040', desc: 'Wolfram (tungsten) wire' },
  spw: { family: 'Special',     mafCode: '0070', desc: 'Special wire (very fine)' },
};

/** Variant code → description */
const VARIANT_MAP = {
  nnn: { desc: 'Standard (no flush, no special)' },
  nsn: { desc: 'Standard, no-submerged?', submerged: false },
  vsn: { desc: 'V-variant, submerged?',   submerged: true },
  nsq: { desc: 'Standard quality variant' },
  vsq: { desc: 'V-quality variant' },
};

/** Height group letter → rough height range hint */
const HEIGHT_GROUP = {
  b: '1-10 mm range',
  c: '10-80 mm range',
  d: '60-150 mm range',
  e: '100-250 mm range',
  f: '150-300 mm range',
  g: '200-500 mm range',
  h: '300-500 mm range',
};

/**
 * Parse a standard AGIEDB record name.
 * Pattern: [mat3][wire3][dia2][variant3][height3][hgrp1][ra3][qlvl3]
 * Example: estbca25vsn080b035100
 *
 * Returns decoded object or null if the name doesn't match.
 */
function decodeName(name) {
  // Standard 20-char names: 3+3+2+3+3+1+3+3 = 21 chars
  // But some are shorter/longer with underscores (cb/pd non-standard)
  const std = name.match(/^([a-z]{3})([a-z]{3})(\d{2})([a-z]{3})(\d{3})([b-h])(\d{3})(\d{3})$/);
  if (std) {
    const [, matPfx, wirePfx, diaDig, variant, heightStr, hgrp, raStr, qlvlStr] = std;
    const wireDia = parseInt(diaDig, 10) / 100; // "25" -> 0.25 mm
    const heightMm = parseInt(heightStr, 10) * 10; // "080" -> 80 mm (in cm * 10)
    // Actually height in name IS mm: "060"=60mm, "080"=80mm — confirmed by axis 600-2=6.00cm=60mm
    // Wait: 600-2 = 600 * 10^-2 = 6.00, and if HEI is in cm then 6cm=60mm so "060" token=60mm ✓
    // But let's double-check: 800-2 = 8.00 cm = 80mm and token "080" = 80mm ✓
    const heightMmActual = parseInt(heightStr, 10);
    const raMicron = parseInt(raStr, 10) / 1000; // "035" -> 0.035 µm? No...
    // Actually: "035" in name maps to axis col11=350-3=0.350 µm
    // So "035" * 10 = 350 -> * 10^-3 = 0.350 µm
    // "020" * 10 = 200 -> * 10^-3 = 0.200 µm
    // "080" * 10 = 800 -> * 10^-3 = 0.800 µm
    // So Ra = parseInt(raStr) / 100 µm? No: 035 -> 0.35 µm, so Ra = parseInt(raStr) * 0.01 µm
    const raActualMicron = parseInt(raStr, 10) * 0.01;
    // Quality level: "100" -> axis col10=100+0=100, "070"->70, "050"->50, "030"->30, "020"->20, "010"->10
    const qualityLevel = parseInt(qlvlStr, 10);

    return {
      matPrefix: matPfx,
      wirePrefix: wirePfx,
      wireDiaMm: wireDia,
      variant,
      heightMm: heightMmActual,
      heightGroup: hgrp,
      raMicron: raActualMicron,
      qualityLevel,
      material: MATERIAL_MAP[matPfx] || { name: matPfx, matCode: '???', desc: 'Unknown' },
      wire: WIRE_MAP[wirePfx] || { family: wirePfx, mafCode: '???', desc: 'Unknown' },
      variantInfo: VARIANT_MAP[variant] || { desc: variant },
    };
  }

  // Non-standard names (cb/pd prefixes or underscore-delimited)
  if (name.includes('_') || name.startsWith('cb') || name.startsWith('pd')) {
    return { matPrefix: name.slice(0, 3), nonStandard: true, raw: name };
  }

  return null;
}

// ─── OUT record parser ────────────────────────────────────────────────────────

/** Extract key numeric fields from a section's key dict */
function extractSection(keys) {
  const int = (k) => keys[k] !== undefined ? parseInt(keys[k], 10) : null;
  return {
    I:    int('I'),    // peak current (A)
    P:    int('P'),    // pulse-on time factor
    td:   int('td'),   // pulse-off time
    Vs:   int('Vs'),   // servo voltage
    ISH:  int('ISH'),  // anti-electrolysis
    Ton:  int('Ton'),  // on-time parameter
    Reg:  int('Reg'),  // regulation mode
    UHP:  int('UHP'),  // high-pressure
    PPV:  int('PPV'),  // power supply variant
    Aw:   int('Aw'),   // wire tension
    Fw:   int('Fw'),   // wire feed
    ACO:  int('ACO'),  // anti-corrosion
    ACOX: int('ACOX'), // anti-corrosion ext
    B:    int('B'),    // break detection
    Q:    int('Q'),    // quality factor
    p:    int('p'),    // flushing pressure
    K:    int('K'),    // taper compensation
    Str:  int('Str'),  // string tension
    Ofs:  int('Ofs'),  // wire offset (µm * 10)
    Mode: int('Mode'), // mode flags (10000=main, 10002=trim)
    SPL:  int('SPL'),  // speed limit
    SPD:  int('SPD'),  // wire speed
    xCw:  int('xCw'), // taper x-component wire
    xCC:  int('xCC'), // taper x-component correction
    xMT:  int('xMT'), // multi-taper
  };
}

/**
 * Parse an OUT record binary file.
 * Returns { amountOfTrim, origin, passes: [tc00, tc01, ...], brok }
 * where each pass is the full key dict.
 */
function parseOutRecord(buf) {
  const sections = decodeOs2Ini(buf);
  if (!sections.length) return null;

  const sectionMap = {};
  for (const s of sections) {
    sectionMap[s.name] = s.keys;
  }

  const infoKeys = sectionMap['[Info]'] || {};
  const amountOfTrim = infoKeys['AmountOfTrim'] ? parseInt(infoKeys['AmountOfTrim'], 10) : null;
  const origin = infoKeys['Origin'] || '';

  // Collect trim passes in order
  const passes = [];
  for (let i = 0; i <= 9; i++) {
    const key = `tc0${i}`;
    if (sectionMap[key]) {
      passes.push({ passIndex: i, keys: extractSection(sectionMap[key]) });
    } else {
      break;
    }
  }

  const brok = sectionMap['brok'] ? extractSection(sectionMap['brok']) : null;

  return { amountOfTrim, origin, passes, brok };
}

// ─── Fixed-point encoder for output ─────────────────────────────────────────

// Ofs field: the raw value appears to be in µm*10 (i.e. tenths of µm)
// Confirmed: record 02891 (estbca25vsn080b035100) has tc00.Ofs=234 -> 23.4µm wire offset
// For 0.25mm wire: expected kerf ~ wire radius (125µm) + spark gap (20-30µm) ≈ 145-155µm
// Ofs=234 likely means 234 * 0.001 = 0.234mm = 234µm. This is the total offset including radius.
function ofsToMm(ofs) {
  if (ofs === null || ofs === undefined) return null;
  return ofs * 0.001; // µm -> mm (Ofs is in µm)
}

// ─── Main catalog builder ────────────────────────────────────────────────────

async function main() {
  // Verify mount
  if (!existsSync(MOUNT)) {
    console.error(`ERROR: Mount point ${MOUNT} not found. Please mount the Agie HD image first.`);
    process.exit(1);
  }

  console.log('Reading IDENTIFS.INI index...');
  const identifsBuf = readFileSync(IDENTIFS_PATH);
  const identifsSections = decodeOs2Ini(identifsBuf);

  // Build map: record_number_str -> { name: recordName, axis: axisString }
  const recordIndex = new Map();
  let totalRecords = 0;

  for (const sec of identifsSections) {
    // Each numeric section = one record: section.name = record_number
    if (!/^\d{5}$/.test(sec.name)) continue;
    const recNum = sec.name;
    // Keys: { recordName: axisString }
    const entries = Object.entries(sec.keys);
    if (!entries.length) continue;
    const [recordName, axisStr] = entries[0];
    recordIndex.set(recNum, { recordName, axisStr });
    totalRecords++;
  }

  console.log(`Index: ${totalRecords} records found`);

  // Build catalog
  const catalog = [];
  const anomalies = [];
  let decoded = 0;
  let failed = 0;

  // Coverage matrix for stats
  const matCounts = {};
  const wireCounts = {};
  const heightCounts = {};
  const qualityCounts = {};
  const passCounts = {};

  for (const [recNum, { recordName, axisStr }] of recordIndex) {
    const paddedNum = recNum.padStart(5, '0');
    const outPath = join(OUT_DIR, `${paddedNum}.INI`);

    if (!existsSync(outPath)) {
      anomalies.push({ recNum, recordName, issue: 'OUT file missing' });
      failed++;
      continue;
    }

    let outRecord;
    try {
      const buf = readFileSync(outPath);
      outRecord = parseOutRecord(buf);
    } catch (err) {
      anomalies.push({ recNum, recordName, issue: `Parse error: ${err.message}` });
      failed++;
      continue;
    }

    if (!outRecord || !outRecord.passes.length) {
      anomalies.push({ recNum, recordName, issue: 'No pass sections found' });
      failed++;
      continue;
    }

    // Parse axis string
    const axisParts = axisStr.trim().split(/\s+/);
    // Format: date MAC MAT MAF [4 int fields] DIF_val ??? RUG_val HEI_val TOL_val TOE_val
    // Col indices (0-based): 0=date, 1=MAC, 2=MAT, 3=MAF, 4-7=int_indices, 8=DIF, 9=qlvl, 10=RUG, 11=HEI, 12=TOL, 13=TOE
    const axisDate = axisParts[0] || '';
    const axisMac  = axisParts[1] || '';
    const axisMat  = axisParts[2] || '';
    const axisMaf  = axisParts[3] || '';
    const axisDif  = decodeFixed(axisParts[8]);  // wire diameter
    const axisQlvl = decodeFixed(axisParts[9]);  // quality level (col10)
    const axisRug  = decodeFixed(axisParts[10]); // roughness Ra µm
    const axisHei  = decodeFixed(axisParts[11]); // height in cm
    const axisTol  = decodeFixed(axisParts[12]); // tolerance µm
    const axisToe  = decodeFixed(axisParts[13]); // tolerance envelope

    const decoded_name = decodeName(recordName);

    // Collect stats
    if (decoded_name && !decoded_name.nonStandard) {
      const mat = decoded_name.matPrefix;
      const wire = `${decoded_name.wirePrefix}${Math.round(decoded_name.wireDiaMm * 100).toString().padStart(2, '0')}`;
      const ht = decoded_name.heightMm;
      const ql = decoded_name.qualityLevel;
      matCounts[mat] = (matCounts[mat] || 0) + 1;
      wireCounts[wire] = (wireCounts[wire] || 0) + 1;
      heightCounts[ht] = (heightCounts[ht] || 0) + 1;
      qualityCounts[ql] = (qualityCounts[ql] || 0) + 1;
    }

    const numPasses = outRecord.passes.length;
    passCounts[numPasses] = (passCounts[numPasses] || 0) + 1;

    // Build compact pass output
    const passes = outRecord.passes.map(p => ({
      pass: p.passIndex,
      I:    p.keys.I,
      P:    p.keys.P,
      td:   p.keys.td,
      Ton:  p.keys.Ton,
      ISH:  p.keys.ISH,
      Reg:  p.keys.Reg,
      Aw:   p.keys.Aw,
      Fw:   p.keys.Fw,
      Str:  p.keys.Str,
      Ofs:  p.keys.Ofs,
      ofsMm: ofsToMm(p.keys.Ofs),
      Mode: p.keys.Mode,
      SPD:  p.keys.SPD,
    }));

    const entry = {
      recNum: parseInt(recNum, 10),
      name: recordName,
      axisDate,
    };

    if (decoded_name && !decoded_name.nonStandard) {
      entry.decoded = {
        material:   decoded_name.material.name,
        matPrefix:  decoded_name.matPrefix,
        wire:       decoded_name.wire.family,
        wirePrefix: decoded_name.wirePrefix,
        wireDiaMm:  decoded_name.wireDiaMm,
        variant:    decoded_name.variant,
        heightMm:   decoded_name.heightMm,
        raMicron:   decoded_name.raMicron,
        qualityLevel: decoded_name.qualityLevel,
      };
      entry.axis = {
        mat: axisMat,
        maf: axisMaf,
        wireDiaMm:    axisDif,
        heightCm:     axisHei,
        roughnessUm:  axisRug,
        qualityLevel: axisQlvl,
        tolUm:        axisTol,
        toeUm:        axisToe,
      };
    } else {
      entry.decoded = { nonStandard: true, raw: recordName };
      entry.axis = { mat: axisMat, maf: axisMaf };
    }

    entry.passes = passes;
    entry.numPasses = numPasses;
    if (outRecord.brok) {
      entry.brok = {
        I: outRecord.brok.I,
        Aw: outRecord.brok.Aw,
        Fw: outRecord.brok.Fw,
      };
    }
    entry.origin = outRecord.origin;

    catalog.push(entry);
    decoded++;
  }

  console.log(`Decoded: ${decoded}, Failed: ${failed}`);

  // Build stats
  const stats = {
    totalRecords: totalRecords,
    decoded,
    failed,
    anomalies: anomalies.length,
    passCounts,
    materialCounts: matCounts,
    wireCounts,
    heightCounts,
    qualityLevelCounts: qualityCounts,
  };

  // Sort catalog by record number
  catalog.sort((a, b) => a.recNum - b.recNum);

  // Check size
  const fullJson = JSON.stringify({ generated: new Date().toISOString(), stats, catalog }, null, 2);
  const sizeMb = Buffer.byteLength(fullJson, 'utf8') / (1024 * 1024);
  console.log(`Full catalog size: ${sizeMb.toFixed(2)} MB`);

  let outputObj;
  if (sizeMb > 8) {
    console.log('Output > 8 MB, writing summarized catalog + per-axis index');
    // Compact: strip some fields
    const compactCatalog = catalog.map(e => {
      const c = { recNum: e.recNum, name: e.name };
      if (e.decoded && !e.decoded.nonStandard) {
        c.d = {
          mat: e.decoded.matPrefix,
          wire: e.decoded.wirePrefix,
          dia: e.decoded.wireDiaMm,
          var: e.decoded.variant,
          h: e.decoded.heightMm,
          ra: e.decoded.raMicron,
          ql: e.decoded.qualityLevel,
        };
      }
      c.passes = e.passes.map(p => ({ n: p.pass, I: p.I, P: p.P, Ofs: p.Ofs, SPD: p.SPD }));
      return c;
    });

    // Per-axis indexes
    const byMaterial = {};
    const byWire = {};
    for (const e of catalog) {
      if (!e.decoded || e.decoded.nonStandard) continue;
      const m = e.decoded.matPrefix;
      const w = `${e.decoded.wirePrefix}${Math.round(e.decoded.wireDiaMm * 100).toString().padStart(2, '0')}`;
      if (!byMaterial[m]) byMaterial[m] = [];
      byMaterial[m].push(e.recNum);
      if (!byWire[w]) byWire[w] = [];
      byWire[w].push(e.recNum);
    }

    outputObj = {
      generated: new Date().toISOString(),
      note: 'Compact catalog (full JSON exceeded 8 MB limit). Fields abbreviated: d=decoded, h=heightMm, ra=raMicron, ql=qualityLevel, var=variant. passes compact: n=passIndex, Ofs=offset.',
      stats,
      indexes: { byMaterial, byWire },
      catalog: compactCatalog,
    };
  } else {
    outputObj = {
      generated: new Date().toISOString(),
      stats,
      catalog,
    };
  }

  const outputJson = JSON.stringify(outputObj, null, 2);
  const outSizeMb = Buffer.byteLength(outputJson, 'utf8') / (1024 * 1024);

  mkdirSync(join(PROJECT_ROOT, 'reference', 'tech-catalog'), { recursive: true });
  writeFileSync(OUT_CATALOG, outputJson, 'utf8');
  console.log(`Written: ${OUT_CATALOG} (${outSizeMb.toFixed(2)} MB)`);

  // Print summary
  console.log('\n=== CATALOG SUMMARY ===');
  console.log(`Total records indexed:  ${stats.totalRecords}`);
  console.log(`Successfully decoded:   ${stats.decoded}`);
  console.log(`Failed/anomalies:       ${stats.failed}`);
  console.log('\nPass count distribution:');
  for (const [n, count] of Object.entries(passCounts).sort((a,b)=>parseInt(a[0])-parseInt(b[0]))) {
    console.log(`  ${n} pass(es): ${count} records`);
  }
  console.log('\nMaterial prefix counts:');
  for (const [m, c] of Object.entries(matCounts).sort((a,b)=>b[1]-a[1])) {
    console.log(`  ${m}: ${c}`);
  }
  console.log('\nWire type counts:');
  for (const [w, c] of Object.entries(wireCounts).sort((a,b)=>b[1]-a[1])) {
    console.log(`  ${w}: ${c}`);
  }
  console.log('\nAnomaly details (first 20):');
  for (const a of anomalies.slice(0, 20)) {
    console.log(`  ${a.recNum} ${a.recordName}: ${a.issue}`);
  }

  return { stats, anomalies };
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
