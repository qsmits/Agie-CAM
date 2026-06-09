# Wire Catalog — Agie RANGE.INI Reverse Engineering

## Source files

| File | Purpose |
|---|---|
| `/Volumes/NO NAME/NCNC/VMI/OBJC/INI/RANGE.INI` | Primary source — binary database, 18 808 bytes |
| `/Volumes/NO NAME/NCNC/VMI/OBJC/INI/FILI.INI` | Wire-config template; same entry names in reverse order, no param values |
| `reference/dump-extracts/machine-config/IPO.CFG` | Wire type-code table (CCA=00, CCD=10, BercoCut=20, CCS=30, Tungsten=40, Molybdenum=50, CCW=60, SP Wire=70) and X0 calibration diameters |
| `reference/dump-extracts/techdb/USERDB_IDENTIFS.INI` | DIF axis value list (wire diameters used by the tech database) |
| `reference/tech-catalog/wires.json` | Machine-readable extraction produced from this analysis |


## RANGE.INI binary format

Version string: `PM_INFO / Version 2.1`

The file is a linked-list/B-tree object store used by the Agie VMI subsystem (same PM_INFO header seen in FILI.INI and USERDB_IDENTIFS.INI). Full structure reversal is not needed for the wire catalog; the strings pass is unambiguous. Key observations:

**File header (0x00–0x5F):**
```
00: ff ff ff ff   — sentinel / magic
04: 14 00 00 00   — header size (20 bytes)
08: 78 49 00 00   — total file size (0x4978 = 18 808 bytes)
10: 54 00 00 00   — first object offset
18: 30 00 00 00   — (object count or similar)
20: 08 00 08 00   — node metadata
28: PM_INFO\0     — version section name
...
48: Version\0
50: 2.1\0
```

**Wire entry block structure (repeating, ~0x290 bytes each):**

Each wire entry begins with a 12-byte block header immediately before the name string:

```
[4 bytes: offset of next sibling block]
[4 bytes: offset of first child block (params start)]
[4 bytes: zeros / padding]
[2 bytes: name string length (LE uint16)]
[2 bytes: same]
[4 bytes: offset of name string in file]
```

Immediately following: the null-terminated name string (up to 26 chars, space-padded), e.g. `"CCS 0.33         NOZZLE:2\0"`.

Each parameter sub-block follows in sequence. Each sub-block:
```
[4 bytes: offset of next param]
[4 bytes: offset of first child (value string)]
[4 bytes: zeros]
[2 bytes: param name length]
[2 bytes: same]
[4 bytes: param name offset]
param-name\0   (null-terminated ASCII)
value-string\0 (null-terminated, format "default,min,step,max,")
```

The trailing comma after max is always present (format quirk).

**Parameter value format:** `default,min,step,max,`  
Example: `"0,1,5,180,"` = default 0, min 1, step 5, max 180.

All 28 entries carry identical parameter ranges — the per-entry values appear to be
factory defaults that the operator never customised on this machine.


## Wire catalog

28 entries across 8 wire families. Ordered from largest to smallest diameter (RANGE.INI order, reversed from FILI.INI which goes smallest-first).

### Unique wire types (by diameter)

| Family | Diameter (mm) | IPO.CFG type code | Notes |
|---|---|---|---|
| CCS | 0.33 | 30 | Steel wire (Staaldraad); heaviest |
| BercoCut / CCA / CCD | 0.30 | 20 (BercoCut) | Umbrella entry: `BERCO/CCA/CCD/CCS0.3` |
| CCW | 0.25 | 60 | Berco-branded; two nozzle configs |
| CCD | 0.25 | 10 | Zinc-coated brass |
| CCA | 0.25 | 00 | Plain brass |
| CCA | 0.20 | 00 | |
| CCA (Berco) | 0.15 | 00 | Three nozzle configs |
| CCA | 0.10 | 00 | Three nozzle configs |
| SP Wire | 0.07 | 70 | Fine specialty wire; four nozzle configs |
| SP Wire | 0.05 | 70 | Four nozzle configs |
| FINE WIRE | unknown | 40 or 50 (uncertain) | Likely Tungsten/Molybdenum; no diameter in name |

### Full entry table

| RANGE.INI name (verbatim) | Family | dia mm | Nozzle |
|---|---|---|---|
| `CCS 0.33         NOZZLE:2` | CCS | 0.33 | 2.0 |
| `BERCO/CCA/CCD/CCS0.3 NOZZLE:2` | BercoCut | 0.30 | 2.0 |
| `BERCO/CCW 0.25   NOZZLE:2` | CCW | 0.25 | 2.0 |
| `BERCO/CCW 0.25   NOZZLE:1` | CCW | 0.25 | 1.0 |
| `CCD 0.25         NOZZLE:2` | CCD | 0.25 | 2.0 |
| `CCD 0.25         NOZZLE:1` | CCD | 0.25 | 1.0 |
| `CCA 0.25         NOZZLE:2` | CCA | 0.25 | 2.0 |
| `CCA 0.25         NOZZLE:1` | CCA | 0.25 | 1.0 |
| `CCA 0.2          NOZZLE:2` | CCA | 0.20 | 2.0 |
| `CCA 0.2          NOZZLE:1` | CCA | 0.20 | 1.0 |
| `BERCO/CCA 0.15   NOZZLE:2` | CCA | 0.15 | 2.0 |
| `BERCO/CCA 0.15   NOZZLE:1` | CCA | 0.15 | 1.0 |
| `BERCO/CCA 0.15   NOZZLE:0.6` | CCA | 0.15 | 0.6 |
| `CCA 0.1          NOZZLE:2` | CCA | 0.10 | 2.0 |
| `CCA 0.1          NOZZLE:1` | CCA | 0.10 | 1.0 |
| `CCA 0.1          NOZZLE:0.6` | CCA | 0.10 | 0.6 |
| `SP WIRE 0.07     NOZZLE:2` | SP Wire | 0.07 | 2.0 |
| `SP WIRE 0.07     NOZZLE:1` | SP Wire | 0.07 | 1.0 |
| `SP WIRE 0.07     NOZZLE:0.6` | SP Wire | 0.07 | 0.6 |
| `SP WIRE 0.07     NOZZLE:0.5` | SP Wire | 0.07 | 0.5 |
| `SP WIRE 0.05     NOZZLE:2` | SP Wire | 0.05 | 2.0 |
| `SP WIRE 0.05     NOZZLE:1` | SP Wire | 0.05 | 1.0 |
| `SP WIRE 0.05     NOZZLE:0.6` | SP Wire | 0.05 | 0.6 |
| `SP WIRE 0.05     NOZZLE:0.5` | SP Wire | 0.05 | 0.5 |
| `FINE WIRE        NOZZLE:2` | FINE WIRE | ? | 2.0 |
| `FINE WIRE        NOZZLE:1` | FINE WIRE | ? | 1.0 |
| `FINE WIRE        NOZZLE:0.6` | FINE WIRE | ? | 0.6 |
| `FINE WIRE        NOZZLE:0.5` | FINE WIRE | ? | 0.5 |

### Parameter ranges (identical for all 28 entries)

| Parameter | default | min | step | max | Unit (inferred) |
|---|---|---|---|---|---|
| SPEED OF WIRE DRAWAL | 0 | 1 | 1 | 60 | % or relative |
| SENSIBILITY OF WIRE DRAWAL | 0 | 1 | 1 | 20 | relative |
| SENSIBILITY SENSOR SB13 | 0 | 1 | 1 | 25 | relative |
| JET THREADING PRESS UPPER | 0 | 1 | 5 | 180 | bar x10 or relative |
| JET THREADING PRESS LOWER | 0 | 1 | 5 | 180 | bar x10 or relative |
| SPEED OF THREADING 1 | 0 | 1 | 1 | 40 | relative |
| SPEED OF THREADING 2 | 0 | 1 | 1 | 40 | relative |
| SPEED OF THREADING 3 | 0 | 1 | 1 | 100 | relative |
| SPEED OF THREADING 4 | 0 | 1 | 10 | 300 | relative |
| SPEED OF THREADING 5 | 0 | 1 | 10 | 300 | relative |
| WIRE CHOPPER | 0 | 1 | 0 | 1 | boolean (off/on) |

Note: all defaults read as 0 from RANGE.INI; the actual factory-configured values
are set by the operator via the Agie threading setup UI and stored separately (not in this file).


## Mapping to `ID_THREAD` (src/sbl/types.ts `thread` field)

### SBL corpus ID_THREAD strings

Grepping all `reference/iso_corpus/*.SBL` files for `ID_THREAD` reveals exactly **two distinct wire strings** used in this shop's corpus:

| ID_THREAD string | SBL files | RANGE.INI match |
|---|---|---|
| `"Berco Cut 0.25"` | All but one file (30+ SBLs) | Maps to `BERCO/CCA/CCD/CCS0.3 NOZZLE:2` — this is the Agie EasyCut display name for the umbrella 0.30 mm BercoCut entry. Note: the SBL string says "0.25" but the wire is 0.30 mm; this is the shop's naming convention, not a controller ID. |
| `"Cobra Cut D 0.25"` | `RND16H7.SBL` (one file) | No direct RANGE.INI match. Cobra Cut is a Berkenhoff brand name for zinc-coated wire; likely maps to `CCD 0.25 NOZZLE:2` or the BERCO/CCW entry. Not a RANGE.INI key — this string is passed through to the controller's tech-DB lookup. |

### Reconciliation

The `ID_THREAD` string in an SBL is a **free-text key into the controller's tech database** (USERDB), not a direct RANGE.INI key. The RANGE.INI entries are threading-parameter profiles selected from a dropdown in the Agie EasyCut threading-setup UI; the tech-database key (`ID_THREAD`) is a separate concept used when selecting cutting technology parameters.

The shop used a single wire on virtually all jobs: **Berco Cut 0.25** (a 0.25 mm coated brass wire sold under the Berkenhoff "Cobra Cut A" / Agie "Berco Cut" brand). The RANGE.INI entry `BERCO/CCA/CCD/CCS0.3 NOZZLE:2` covers 0.30 mm; the "0.25" in the SBL string reflects the physical wire spool diameter, not the RANGE.INI slot.

### Recommended UI dropdown for `thread` field

The dropdown should present the **physical wire choices** the operator would recognise, derived from the distinct diameters in RANGE.INI and cross-checked against the DIF axis:

```
Berco Cut 0.25          ← only value seen in corpus; keep as default
Cobra Cut D 0.25        ← seen once in corpus
CCA 0.25
CCA 0.20
CCA 0.15
CCA 0.10
CCD 0.25
CCW 0.25
CCS 0.33
SP Wire 0.07
SP Wire 0.05
FINE WIRE
```

The strings above should be offered as suggestions/autocomplete rather than a strict enum — the `thread` field is free-text (per `types.ts`) because the controller accepts any tech-DB key. The corpus strings `"Berco Cut 0.25"` and `"Cobra Cut D 0.25"` are the only confirmed values that actually worked on this machine.


## Pierce-hole diameter rule

**Rule:** pierce hole diameter > wire diameter (the wire must fit through the hole).

Cross-checked against the DIF axis in `USERDB_IDENTIFS.INI`:

```
DIF 300-4 500-4 700-4 100-3 150-3 200-3 250-3 300-3 330-3
```

DIF uses Agie scientific notation `NNN-E` = N.NN × 10^(-E) mm:

| DIF code | Wire diameter (mm) | RANGE.INI entry |
|---|---|---|
| `300-4` | 0.03 | (below catalog minimum — not in RANGE.INI) |
| `500-4` | 0.05 | SP Wire 0.05 |
| `700-4` | 0.07 | SP Wire 0.07 |
| `100-3` | 0.10 | CCA 0.1 |
| `150-3` | 0.15 | BERCO/CCA 0.15 |
| `200-3` | 0.20 | CCA 0.2 |
| `250-3` | 0.25 | CCA/CCD/CCW 0.25 |
| `300-3` | 0.30 | BERCO/CCA/CCD/CCS0.3 |
| `330-3` | 0.33 | CCS 0.33 |

**Definitive wire diameter list (for pierce-hole validation):**
`0.03, 0.05, 0.07, 0.10, 0.15, 0.20, 0.25, 0.30, 0.33` mm

**DIF range:** 0.03 mm minimum, 0.33 mm maximum — matches the DIF axis definition.

**Pierce-hole minimum diameter rule** (to implement in UI validation):
```
pierceDiameter > wireDiameter
```
where `wireDiameter` is looked up from `thread` using the diameter column of the table above. For the shop's standard `"Berco Cut 0.25"` wire, the pierce hole must be **> 0.25 mm**. The current `DEFAULT_CUT.pierceDiameter = 1.0 mm` satisfies this for all wires in the catalog.

Note: `0.03 mm` appears in the DIF axis but has no RANGE.INI entry; it is below any standard catalog wire. It is likely a historical/calibration row. Do not present it in the UI wire dropdown.
