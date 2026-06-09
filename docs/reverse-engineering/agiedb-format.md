# Agie Factory Technology Database — Reverse-Engineering Notes

**Machine:** AGIECUT CLASSIC 2 S  
**Source path (read-only mount):** `/Volumes/NO NAME/VMI_DATA/CUT/TECHDB/AGIEDB/`  
**Catalog produced:** `reference/tech-catalog/agiedb-catalog.json`  
**Decoder script:** `scripts/agiedb/decode.mjs`

---

## 1. File Layout

```
AGIEDB/
  IDENTIFS.INI    — 456 KB binary index: maps record_number ↔ record_name + axis values
  OUT/
    00001.INI … 02972.INI   — 2,972 binary technology records (~2.6 KB each)
```

Both `IDENTIFS.INI` and every `OUT/NNNNN.INI` are **OS/2 binary INI (HINI)** files — the same format as `MACHINES.INI`. The decoder in `scripts/decode-os2-profile.mjs` parses this format. Signature: `FFFFFFFF` at offset 0.

---

## 2. IDENTIFS.INI — Record Index

Each numeric section in IDENTIFS is one database record:

- **Section name:** zero-padded 5-digit record number (e.g. `"02891"`)
- **One key:** `{ key: recordName, value: axisString }`

### Axis string format (14 space-separated tokens, `[Comment]` section documents it)

```
date MAC MAT MAF DIF_idx sub thr qlm DIF_val qlvl_val RUG_val HEI_val TOL_val TOE_val
```

| Field | Example | Meaning | Confidence |
|-------|---------|---------|-----------|
| date | `20010208` | DB entry date (YYYYMMDD) | HIGH |
| MAC | `0123` | Machine type code | HIGH |
| MAT | `0001` | Material enum index (see §4) | HIGH |
| MAF | `0020` | Wire family enum index (see §4) | HIGH |
| DIF_idx | `0064` | Wire diameter index within family (decimal) | MEDIUM |
| sub | `0000/0001` | Submerged cutting toggle (0=open, 1=submerged) | HIGH |
| thr | `0000/0001` | Threading mode toggle | MEDIUM (guessed) |
| qlm | `0000/0001` | Quality mode toggle ('q' variant flag) | HIGH |
| DIF_val | `250-3` | Wire diameter in mm (fixed-point, confirmed) | HIGH |
| qlvl_val | `100+0` | Quality level (10/20/30/50/70/100 etc) | HIGH |
| RUG_val | `350-3` | Target surface roughness Ra (µm, fixed-point) | HIGH |
| HEI_val | `800-2` | Workpiece height in **cm** (fixed-point) | HIGH |
| TOL_val | `200-2` | Dimensional tolerance (µm?, fixed-point) | MEDIUM |
| TOE_val | `600-2` | Tolerance envelope (µm?, fixed-point) | MEDIUM |

### Fixed-point encoding

Format: `MMMsE` where MMM=mantissa, s=`+` or `-`, E=exponent.  
Value = `MMM × 10^(s×E)`.

Examples:
- `250-3` → 250 × 10⁻³ = **0.250** (mm wire diameter)
- `800-2` → 800 × 10⁻² = **8.00** (cm = 80 mm workpiece height)
- `350-3` → 350 × 10⁻³ = **0.350** (µm Ra roughness)
- `100+0` → 100 × 10⁰ = **100** (quality level)

### Non-record sections in IDENTIFS

| Section | Content |
|---------|---------|
| `[Comment]` | `format`, `creator`, `revision`, `version` keys |
| `[Database]` | `RecordSize: 72`, `AmountOfRecords: 2972` |
| `[UsedVal]` | Axis domain lists for MAT, MAF, DIF, HEI, RUG, TOL, TOE |
| `PM_INFO` | `Version: 2.1` |
| `MAF` / `MAT` | Extra wire/material name entries |

---

## 3. OUT Record Format (NNNNN.INI)

Each OUT file is an OS/2 binary INI containing these sections:

### Sections

| Section name | Meaning | Always present |
|---|---|---|
| `brok` | Wire-break re-thread settings | Yes |
| `tc00` | Main cut (roughing pass) | Yes |
| `tc01` … `tc07` | Trim passes 1–7 | If AmountOfTrim > 0 |
| `[Info]` | Metadata: Origin, Version, AmountOfTrim | Yes |
| `PM_INFO` | `Version: 2.1` | Yes |

**AmountOfTrim** (from `[Info]`): number of trim passes after the main cut.  
Total passes = 1 (tc00) + AmountOfTrim (tc01…tcN).

**Pass count distribution across all 2,972 records:**

| Passes | Records |
|--------|---------|
| 1 | 354 |
| 2 | 250 |
| 3 | 472 |
| 4 | 696 |
| 5 | 509 |
| 6 | 333 |
| 7 | 296 |
| 8 | 62 |

### Per-pass keys (25 fields, exact names match USERTECH named fields)

| Key | Type | Meaning | Confidence |
|-----|------|---------|-----------|
| `I` | int | Peak discharge current (A) | HIGH |
| `P` | int | Pulse-on time factor | HIGH |
| `td` | int | Pulse-off (dead) time | HIGH |
| `Vs` | int | Servo voltage setpoint | HIGH |
| `ISH` | int | Anti-electrolysis mode (0=off, 1–3=levels) | HIGH |
| `Ton` | int | On-time parameter | MEDIUM |
| `Reg` | int | Regulation mode / sensitivity | MEDIUM |
| `UHP` | int | Ultra-high pressure flush | HIGH |
| `PPV` | int | Power-supply variant | MEDIUM |
| `Aw` | int | Wire tension (g × 10, e.g. 210 = 21.0g) | HIGH |
| `Fw` | int | Wire feed speed (m/min) | HIGH |
| `ACO` | int | Anti-corrosion level | HIGH |
| `ACOX` | int | Anti-corrosion extended | MEDIUM |
| `B` | int | Break detection sensitivity | MEDIUM |
| `Q` | int | Quality factor | MEDIUM |
| `p` | int | Flushing pressure (bar) | HIGH |
| `K` | int | Taper compensation factor | MEDIUM |
| `Str` | int | Wire straightness / tension factor | MEDIUM |
| **`Ofs`** | **int** | **Wire offset in µm** (kerf half-width + gap) | **HIGH** |
| `Mode` | int | Mode flags: `10000`=main cut, `10002`=trim | HIGH |
| `SPL` | int | Speed limit flag | MEDIUM |
| `SPD` | int | Maximum wire speed (mm/min) | HIGH |
| `xCw` | int | Taper x-correction wire | MEDIUM |
| `xCC` | int | Taper x-correction corner | MEDIUM |
| `xMT` | int | Multi-taper setting | LOW |

### The Ofs (offset) field

`Ofs` is the **total wire compensation offset in µm** — the distance from the wire centreline to the programmed contour. It equals the wire radius plus the average spark gap.

Verified examples:
- Steel + BercoCut-A 0.25mm, main cut (tc00): **Ofs ≈ 226–257 µm** (wire radius 125µm + gap ~100–130µm)  
- Steel + CCA 0.25mm, main cut: **Ofs ≈ 226–260 µm**
- Steel + BercoCut-A 0.25mm, trim pass (tc01): **Ofs ≈ 136–189 µm** (smaller gap, tighter)

The trim passes use progressively smaller Ofs values, reducing the kerf allowance with each finishing cut.

This value maps directly to the CAM tool's `CutSetup.quality` (wire offset) and informs the SBL wire-compensation geometry.

### Section ordering

Sections appear in this order in the OS/2 INI traversal (hash-linked list):
```
tc0N → tc0(N-1) → ... → tc01 → tc00 → [Info] → PM_INFO → brok
```
(Reverse order of AmountOfTrim value; always ends with brok at tail.)

---

## 4. Record Naming Grammar

### Standard records (2,953 of 2,972)

Pattern: `[mat3][wire3][dia2][variant3][height3][hgrp1][ra3][qlvl3]`  
Total length: 20 characters.

Example: `estbca25vsn080b035100`

| Token | Chars | Example | Decoded |
|-------|-------|---------|---------|
| mat3 | 3 | `est` | Material prefix |
| wire3 | 3 | `bca` | Wire family code |
| dia2 | 2 | `25` | Wire diameter × 100 (→ 0.25mm) |
| variant3 | 3 | `vsn` | Variant code (submerged/quality) |
| height3 | 3 | `080` | Nominal workpiece height in mm |
| hgrp1 | 1 | `b` | Height group letter (b–h) |
| ra3 | 3 | `035` | Ra × 100 → 0.35 µm (i.e. `035 × 0.01 µm`) |
| qlvl3 | 3 | `100` | Quality level (10/20/30/50/70/100/…) |

### Material prefix (mat3)

| Code | Material | MAT axis code | Note |
|------|----------|--------------|------|
| `est` | Steel | `0001` | Standard carbon/tool steel |
| `cst` | Steel | `0001` | Carbide-optimised steel setup |
| `ehm` | Hard Metal | `0031` | Cemented carbide, standard |
| `chm` | Hard Metal | `0031` | Cemented carbide, carbide-optimised |
| `ecu` | Copper | `0011` | CuZn alloys, standard |
| `ccu` | Copper | `0011` | CuZn, carbide-optimised |
| `egr` | Graphite | `0021` | Electrode graphite |

The leading letter `e` vs `c` appears to distinguish **standard** vs **carbide-optimised** DB sub-family (both share the same MAT axis index). **Confidence: MEDIUM** — Agie manuals were not available to confirm exact meaning.

### Wire family code (wire3 + dia2)

| Code | dia2 | MAF axis | Family name | Diameter |
|------|------|----------|-------------|----------|
| `bca` | `25` | `0020` | BercoCut-A | 0.25mm |
| `bca` | `30` | `0020` | BercoCut-A | 0.30mm |
| `cca` | `10` | `0000` | CCA (CoilCut-A) | 0.10mm |
| `cca` | `15` | `0000` | CCA | 0.15mm |
| `cca` | `20` | `0000` | CCA | 0.20mm |
| `cca` | `25` | `0000` | CCA | 0.25mm |
| `cca` | `30` | `0000` | CCA | 0.30mm |
| `ccd` | `25` | `0010` | CCD (diffusion-annealed) | 0.25mm |
| `ccs` | `30` | `0030` | CCS (steel core) | 0.30mm |
| `ccs` | `33` | `0030` | CCS | 0.33mm |
| `ccw` | `25` | `0060` | CCW (coated) | 0.25mm |
| `wol` | `03` | `0040` | Tungsten (Wolfram) | 0.03mm |
| `wol` | `05` | `0040` | Tungsten | 0.05mm |
| `spw` | `05` | `0070` | Special wire | 0.05mm |
| `spw` | `07` | `0070` | Special wire | 0.07mm |

### Variant code (variant3)

| Code | sub flag | qlm flag | Meaning |
|------|----------|----------|---------|
| `nnn` | 0 | 0 | Standard, open-flush (no submerge) |
| `nsn` | 0 | 0 | Standard, non-submerged (threading mode?) |
| `vsn` | 1 | 0 | Submerged cutting, standard quality |
| `nsq` | 0 | 1 | Non-submerged, tight quality |
| `vsq` | 1 | 1 | Submerged, tight quality |

`sub` and `qlm` are the axis integer columns 5 and 7 in the IDENTIFS axis string.  
**Note:** the difference between `nnn` and `nsn` is not distinguishable from the axis integers alone (both have sub=0, qlm=0). The axis line column 6 (`thr`) may encode threading mode but this is **UNCERTAIN**.

### Height group letter (hgrp1)

The height group letter clusters workpiece heights for the DB lookup. It does **not** encode a specific height — it is a range-group key. Observed mappings:

| Letter | Height range (from name tokens) |
|--------|---------------------------------|
| `b` | 10–80mm |
| `c` | 30–80mm |
| `d` | 50–150mm |
| `e` | 100–500mm |
| `f` | 100–300mm |
| `g` | 100–500mm |
| `h` | 300–500mm |

Multiple letters can cover the same height for different wire/material combinations. **Confidence: MEDIUM** (empirical, no Agie documentation).

### Ra prefix (ra3)

`Ra µm = parseInt(ra3) × 0.01`

Examples: `020` → 0.20µm, `035` → 0.35µm, `180` → 1.80µm, `500` → 5.00µm.

Ra values in the database (from `[UsedVal].RUG` axis): 0.10, 0.12, 0.15, 0.18, 0.20, 0.23, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.60, 0.70, 0.80, 0.90, 1.00, 1.10, 1.20, 1.30, 1.50, 1.80, 2.30, 2.50, 3.00, 5.00 µm.

### Quality level (qlvl3)

| qlvl3 | Decoded | Wire families | Interpretation |
|-------|---------|---------------|----------------|
| `001` | 1 | Tungsten | Ultra-fine (micro-cutting) |
| `003` | 3 | CCD, CCW (copper/graphite) | Special-material fine |
| `005` | 5 | Tungsten, SPW | Fine |
| `010` | 10 | All standard | Finest (most passes) |
| `020` | 20 | All standard | Very fine |
| `030` | 30 | All standard | Fine |
| `050` | 50 | All standard | Medium |
| `070` | 70 | All standard | Coarse |
| `100` | 100 | All standard | Roughest (fewest passes) |
| `150` | 150 | CCA30, CCS30 | Thick-wire coarse |
| `200` | 200 | CCA30, CCS30 | Thick-wire medium |
| `250` | 250 | CCA30 | Thick-wire fine |
| `400` | 400 | CCA30 | Thick-wire coarsest |

Higher quality level → fewer passes, wider kerf, rougher surface.  
QL=10 typically produces 5–8 passes; QL=100 typically produces 1–2 passes.

### Non-standard records (19 of 2,972)

Records with `cb` or `pd` prefixes and underscore-delimited format. These are internal calibration/piercing records at the end of the database (recNum 2954–2972). They use a format like `pd02bca15028_15sw_ge130` which does not match the standard grammar. **Not suitable for material/quality lookup.**

---

## 5. Coverage Matrix

44 unique material × wire combinations are present.

Top combinations by record count:

| Material | Wire | Records |
|----------|------|---------|
| Steel (est) | CCA 0.25mm | 480 |
| Steel (est) | CCA 0.20mm | 384 |
| Steel (est) | BercoCut-A 0.25mm | 368 |
| Hard Metal (ehm) | CCA 0.25mm | 312 |
| Hard Metal (ehm) | CCA 0.20mm | 224 |
| Steel (cst) | BercoCut-A 0.25mm | 112 |
| Hard Metal (chm) | CCA 0.25mm | 108 |
| Steel (cst) | CCA 0.25mm | 108 |
| Hard Metal (ehm) | CCA 0.10mm | 102 |
| Hard Metal (ehm) | CCA 0.15mm | 102 |

The AGIECUT CLASSIC 2 S uses **BercoCut-A 0.25mm** (bca25) as its primary wire, covering:
- 7 materials × (nnn + nsn + vsn) variants
- Heights: 20–80mm (workpiece height range for this machine)
- Ra: 0.20–0.35µm for finish cuts, up to 5.0µm for rough cuts

---

## 6. Mapping to CAM Tool (src/sbl/types.ts)

### Material → `PieceSetup.material`

The `material` field in `PieceSetup` uses the MAT axis code (e.g. `"0001"` for steel). The 3-letter material prefix in the DB name maps as follows:

| DB prefix | SBL material code | Display name |
|-----------|------------------|--------------|
| `est`, `cst` | `"0001"` | Steel |
| `ehm`, `chm` | `"0031"` | Hard Metal |
| `ecu`, `ccu` | `"0011"` | Copper |
| `egr` | `"0021"` | Graphite |

### Wire → `PieceSetup.thread`

The `thread` field uses the wire family display name. The DB wire codes map as:

| DB wire code | Wire display string | MAF code |
|-------------|--------------------|----|
| `bca25` | `"Berco Cut 0.25"` | `0020` |
| `cca25` | `"CCA 0.25"` | `0000` |
| `ccd25` | `"CCD 0.25"` | `0010` |
| `ccs30` | `"CCS 0.30"` | `0030` |
| `ccw25` | `"CCW 0.25"` | `0060` |
| `wol03` | `"Tungsten 0.03"` | `0040` |
| `spw05` | `"Special 0.05"` | `0070` |

### Quality → `CutSetup.quality`

The DB quality level (`qlvl`) maps to the number of passes and the target Ra. A UI dropdown for quality should expose:
- **Ra value** (raMicron field in catalog)
- **Quality level** (qualityLevel = number of expected passes)

The `Ofs` (offset) field from `tc00` maps to the wire kerf compensation offset used in the SBL emitter for wire-path offset. For the AGIECUT CLASSIC 2 S with BercoCut-A 0.25mm on steel, `tc00.Ofs` ≈ 226–260 µm.

### Pass count → `CutSetup.passes`

`numPasses` in the catalog (= 1 + AmountOfTrim from `[Info]`) is the recommended pass count from the factory DB. The SBL emitter uses `CutSetup.passes` to generate one Sub block per pass.

---

## 7. Decoder Script

**Script:** `scripts/agiedb/decode.mjs`  
**Output:** `reference/tech-catalog/agiedb-catalog.json`

### Usage

```sh
node scripts/agiedb/decode.mjs
```

Requires the disk image mounted at `/Volumes/NO NAME` (read-only). Takes ~2–3 seconds for all 2,972 records.

### Output JSON structure

```jsonc
{
  "generated": "ISO timestamp",
  "stats": {
    "totalRecords": 2972,
    "decoded": 2972,
    "failed": 0,
    "passCounts": { "1": 354, "2": 250, ... },
    "materialCounts": { "est": 1478, ... },
    "wireCounts": { "cca25": 1008, ... }
  },
  "catalog": [
    {
      "recNum": 1,
      "name": "estcca25nnn100d180030",
      "axisDate": "19991119",
      "decoded": {
        "material": "Steel",
        "matPrefix": "est",
        "wire": "CCA",
        "wirePrefix": "cca",
        "wireDiaMm": 0.25,
        "variant": "nnn",
        "heightMm": 100,
        "raMicron": 1.8,
        "qualityLevel": 30
      },
      "axis": {
        "mat": "0001", "maf": "0000",
        "wireDiaMm": 0.25, "heightCm": 10,
        "roughnessUm": 1.8, "qualityLevel": 30,
        "tolUm": 10, "toeUm": 15
      },
      "passes": [
        { "pass": 0, "I": 18, "P": 27, "td": 26, "Ton": 0, "ISH": 3,
          "Reg": 0, "Aw": 210, "Fw": 68, "Str": 4, "Ofs": 232,
          "ofsMm": 0.232, "Mode": 10000, "SPD": 420 },
        { "pass": 1, "I": 13, "P": 33, "td": 16, "Ton": 0, "ISH": 0,
          "Reg": 1, "Aw": 150, "Fw": 80, "Str": 1, "Ofs": 142,
          "ofsMm": 0.142, "Mode": 10002, "SPD": 620 }
      ],
      "numPasses": 2,
      "brok": { "I": 13, "Aw": 210, "Fw": 68 },
      "origin": "E:\\TECNOLOG\\...\\AAGDIR_3.TED"
    }
  ]
}
```

---

## 8. Uncertain / Unresolved Items

| Item | Status | Notes |
|------|--------|-------|
| `nnn` vs `nsn` distinction | UNCERTAIN | Both have identical axis integer flags; difference may be in a field not yet decoded or in the raw TED source file |
| `thr` column (axis col6) | UNCERTAIN | Appears to be threading mode, but no machine documentation to confirm |
| Axis `TOL` and `TOE` semantics | UNCERTAIN | Likely dimensional tolerance and tolerance envelope, but units unconfirmed |
| `K` (taper compensation) factor | UNCERTAIN | Present in all sections, typically 10 for most records |
| `ACOX` (anti-corrosion ext) | UNCERTAIN | Values 0 or 3 observed; relationship to ACO unclear |
| Height group letter (b–h) | MEDIUM | Empirical assignment; no Agie documentation available |
| Leading `e` vs `c` material prefix | MEDIUM | Assumed standard vs carbide-optimised but unconfirmed |
| `xCw`, `xCC`, `xMT` fields | LOW | Taper-related, not relevant to 2D cutting |
| `SPL` (speed limit flag) | LOW | Values 0, 1, 4; meaning not fully decoded |

---

## 9. Cross-References

- `reference/dump-extracts/techdb/USERDB_IDENTIFS.INI` — user-database index with the same axis format (decoded for comparison)
- `reference/dump-extracts/USERTECH.TEK` — user tech records with **named** parameter rows; used to map the 25 OS/2 keys to field semantics
- `reference/dump-extracts/techdb/USERDB_IDENTIFS.INI` — confirms axis column layout via `[Comment].format`
- `scripts/decode-os2-profile.mjs` — existing OS/2 INI parser (reused by `decode.mjs`)
- `src/sbl/types.ts` — CAM tool type definitions for `PieceSetup`, `CutSetup`, `QualityParams`
