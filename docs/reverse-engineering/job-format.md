# Agie EasyCut / AgieVision — JOB File Format Reference

Reverse-engineered from ~50 real `.JOB` files on the controller disk
(`/Volumes/NO NAME/VMI_DATA/CUT/JOB_FILE/` and its `JOB_0/`, `JOB_1/`
subdirectories) plus the blank template at
`reference/dump-extracts/_NEWCUT.JOB`.  A representative complete JOB is
preserved at `reference/dump-extracts/JOBRWIN4.JOB`.

---

## Overview

A `.JOB` file is a **UTF-8 / ASCII text, comma-separated** queue entry for the
Agie EasyCut controller.  Each line is one record.  Records are terminated by
`\n` (LF only, unlike SBL files which use CRLF).  There are no quoted fields;
commas are always field delimiters (no string escaping).  The sentinel `$` means
"null / not set / end-of-parent-chain".

File layout (top to bottom):

```
CUT,04.01.0              ← magic / version line
J,…                      ← one job-header record
W,…                      ← one workpiece record
I,Stp1,…                 ← one piece-level "parking" start-point record
[G,…]                    ← optional group record (repeated per group)
  R,… or A,…             ← work/cut record (one per contour)
  E,…                    ← geometry descriptor for that work
  I,Startpunt,…          ← placeholder start-point (always F = not active)
  I,stp1,…               ← active pierce entry point (T = active)
  [I,stp2,…]             ← active pierce exit point (for open / entry+exit)
  S,1,Main,…             ← pass 1 (main cut) strategy
  [S,2,Trim1,…]          ← pass 2 trim (optional)
  [S,3,Trim2,…]          ← pass 3 trim (optional)
```

Groups (`G`) are optional.  When present, works (`R`) live inside the group and
reference the group name as their parent.  Without a group the work uses record
type `A` and references the workpiece directly (both parent slots; see below).

---

## Line 1 — Version Token

```
CUT,04.01.0
```

Always literally `CUT,04.01.0`.  Must match exactly.  The `.J00` compiled files
(in `CNCTOVMI/`) use `_CUT_,04.01.0` — a different magic string confirming that
`.J00` is NOT the same format as `.JOB`.

---

## J — Job Header

```
J,$,x123,000,CNNPx,CNNPy,CNNCx,CNNCy,ZOOMPx,ZOOMPy,ZOOMCx,ZOOMCy,L,MinMax,Optmize
```

The header line is a tombstone in all observed real files — every column except
col 2 appears to be a placeholder name or UI annotation rather than parsed data.

| Col | Example | Meaning |
|-----|---------|---------|
| 0 | `J` | Record type |
| 1 | `$` | Always `$` (null) |
| 2 | `x123` | Display/UI tag (always `x123` in all 50 files) |
| 3 | `000` | Always `000` |
| 4–7 | `CNNPx` … | Named camera-network/zoom placeholders (UI only) |
| 8–11 | `ZOOMPx` … | Zoom viewport placeholders (UI only) |
| 12–14 | `L`, `MinMax`, `Optmize` | Optimise flag names (UI only) |

**Conclusion:** The J record carries no actionable machine data.  Emit it as
written above verbatim.

---

## W — Workpiece

One W record per JOB file, the second line.

### Real example

```
W,215517,000,1,0051,F,AGIE.BEA_1,Berco Cut 0.25,2.0,30.0,0.0000,0.0000,0.0000,0.0000,0.0,0.0,0.0,0.0,0.0,0.0,0.0,24.000,24.000,30.000,-12.0,-12.0,0,30,0,4035,1,0.0,0.0,A,EW,10765952,F,$,$,1,$,$,$,$,2,TipoEdit2,TipoGraph,15728,0,0,0,15728,0,8800,8800,1,TipoGraph,65536,0,0,0,65536,0,10000,10000,1
```

### Column reference

| Col | Example value | Meaning |
|-----|---------------|---------|
| 0 | `W` | Record type |
| 1 | `215517` | **Workpiece name / ID** (`ID_NOMEOBJ` in SBL) |
| 2 | `000` | **Sequence order flag** — `000` = default order; `1` = explicit sequence position |
| 3 | `1` | **Frame / sub-order index** — `000` or integer.  For most jobs `000`.  In `JOBF1SQ5` the value `-1048.1500` appears (likely a stored scroll position, not machining data) |
| 4 | `0001` / `0041` / `0051` | **Status bitmask** — `0001` = normal ready; `0041`/`0051` = completed / archived.  Always `0001` for new jobs |
| 5 | `F` | **Flag / enabled state** — always `F` in all observed files |
| 6 | `AGIE.BEA_1` | **Technology family** (`ID_MATERIAL` in SBL) |
| 7 | `Berco Cut 0.25` | **Quality / tech string** (`ID_THREAD` in SBL) |
| 8 | `2.0` | **Safe Z** (mm) — `ID_VALSECP` in SBL (e.g. 2.0, 0.05 for fine spring parts) |
| 9 | `30.0` | **Retract Z** (mm) — `ID_VALRETP` in SBL (typically 30) |
| 10 | `0.0000` | **Piece origin X** (from SBL `ID_POSX`) |
| 11 | `0.0000` | **Piece origin Y** (from SBL `ID_POSY`) |
| 12 | `0.0000` | **Piece origin Z** (always 0) |
| 13 | `0.0000` | **Rotation** (degrees, always 0 in corpus) |
| 14–20 | `0.0` × 7 | Reserved / always zero |
| 21 | `24.000` | **Piece width** (mm) |
| 22 | `24.000` | **Piece length** (mm) |
| 23 | `30.000` | **Piece height** (mm) — `ID_HEIGHT` in SBL |
| 24 | `-12.0` | **Piece center offset X** (mm) — typically `-(width/2)` |
| 25 | `-12.0` | **Piece center offset Y** (mm) — typically `-(length/2)` |
| 26 | `0` | **Unknown flag** — always `0` |
| 27 | `30` | **Unknown** — always `30` (may mirror retract Z) |
| 28 | `0` | **Unknown** — always `0` |
| 29 | `4035` | **Accumulated machining time** (seconds, from last save) |
| 30 | `1` | **Number of cut passes / quality passes** (1 = main only, 2 = main + trim1, 3 = main + 2 trims) |
| 31 | `0.0` | Unknown float — always `0.0` |
| 32 | `0.0` | Unknown float — always `0.0` |
| 33 | `A` | Unknown — always `A` |
| 34 | `EW` or `WE` | **Wire travel direction** — `EW` = electrode → workpiece (standard); `WE` = reverse |
| 35 | `10765952` | **Color / display flag** — integer, varies per file (UI rendering only) |
| 36 | `F` | Unknown boolean flag |
| 37–38 | `$,$` | Null parent refs |
| 39 | `1` | Unknown — always `1` |
| 40–43 | `$,$,$,$` | Null / reserved |
| 44 | `2` | Unknown — always `2` |
| 45 | `TipoEdit2` | UI type token — always `TipoEdit2` |
| 46 | `TipoGraph` | UI graph token |
| 47–54 | `15728,0,0,0,15728,0,8800,8800` | **Viewport 1 parameters** (zoom, pan for UI display only) |
| 55 | `1` | Viewport 1 terminator |
| 56 | `TipoGraph` | Viewport 2 type |
| 57–64 | `65536,0,0,0,65536,0,10000,10000` | **Viewport 2 parameters** (always `65536` zoom = 1:1 default) |
| 65 | `1` | Viewport 2 terminator |

**Key mapping to our SBL bundle:**

| W column | SBL attribute | Our store field |
|----------|---------------|-----------------|
| col 1 | `ID_NOMEOBJ` | `pieceStore.setup.partName` |
| col 6 | `ID_MATERIAL` | `pieceStore.setup.material` |
| col 7 | `ID_THREAD` | `pieceStore.setup.thread` |
| col 8 | `ID_VALSECP` | `pieceStore.setup.safeZ` |
| col 9 | `ID_VALRETP` | `pieceStore.setup.retractZ` |
| col 10 | `ID_POSX` | `pieceStore.setup.posX` |
| col 11 | `ID_POSY` | `pieceStore.setup.posY` |
| col 23 | `ID_HEIGHT` | `pieceStore.setup.height` |

---

## G — Group

Optional.  When a workpiece contains multiple named contour groups (e.g. a
multi-cavity die with a shared tech setup), works (`R`) are nested under a
group.  Without a group the controller uses `A` records directly on the
workpiece.

### Real example

```
G,TAND,000,+0.0000,+0.0000,0.0,0,0,0.0,0,0,0,0,0,1,F,AGIE.BEA_1,Berco Cut 0.25,0,0,0,2181,1,0.0,0.0,A,243798,$,2,1.0000,1.0000,2,65536,0,0,0,65536,0,10200,10200,1,TipoGraph,65536,0,0,0,65536,0,10200,10200,1
```

| Col | Example | Meaning |
|-----|---------|---------|
| 0 | `G` | Record type |
| 1 | `TAND` | **Group name** (arbitrary string, unique within workpiece) |
| 2 | `000` | Sequence flag — always `000` |
| 3–4 | `+0.0000`, `+0.0000` | **Group offset X, Y** (mm, relative to workpiece origin) |
| 5 | `0.0` | **Group offset Z** — always `0.0` |
| 6–7 | `0,0` | Unknown integers — always `0` |
| 8 | `0.0` | **Rotation** — usually `0.0`; `90.000000` observed in `JOBF1SQ5` (90° rotated group) |
| 9–13 | `0,0,0,0,0` | Unknown — always `0` |
| 14 | `1` | Unknown — always `1` |
| 15 | `F` | Unknown flag — always `F` |
| 16 | `AGIE.BEA_1` | **Technology family** (same as W col 6) |
| 17 | `Berco Cut 0.25` | **Quality string** (same as W col 7) |
| 18–20 | `0,0,0` | Unknown — usually `0`; `2` observed in `JOBF1SQ5` |
| 21 | `2181` | **Accumulated time** (seconds) |
| 22 | `1` | **Pass count** |
| 23–24 | `0.0,0.0` | Unknown floats |
| 25 | `A` | Unknown — always `A` |
| 26 | `243798` | **Parent workpiece name** |
| 27 | `$` | Parent group (null = no parent group) |
| 28–50 | … | Viewport parameters (same pattern as W) |

---

## R / A — Work (Cut)

`R` = work **inside a group** (parent is a G record).  
`A` = work **directly on workpiece** (no group; both parent slots reference the
workpiece or `$`).

The two record types have **identical column structure**.  The distinction is
purely which parent they are nested under and is reflected in the trailing parent
reference columns.

### Real example (R, inside group)

```
R,cont1,+0.0000,+0.0000,0.0,0,0,0.0,0,0,0,0,0,F,F,1,100.000,AGIE_FAMILY,Geo_cont1,10,F,F,AGIE.BEA_2,Berco Cut 0.25,F,T101,stp1,6,,-1,0,4035,1,0.0,0.0,A,0,T,0,215517,215517,$,F,BDT?,BDT?,…(×19),0,0,0,0,0,1614951859,1.0000,1.0000,1,65536,0,0,0,65536,0,10200,10200,1
```

### Real example (A, no group)

```
A,Bewerking,+0.0000,+0.0000,0.0,0,0,0.0,0,0,0,0,0,F,F,1,0,AGIE_FAMILY,Geo_Bewerking,1,F,F,AGIE.BEA_1,Berco Cut 0.25,F,T100,Startpunt,5,,-1,0,104,1,0.0,0.0,A,0,F,0,Veer,$,F,BDT?,…
```

### Column reference

| Col | Example | Meaning |
|-----|---------|---------|
| 0 | `R` or `A` | Record type (`R`=grouped, `A`=direct-on-piece) |
| 1 | `cont1` | **Work name** (unique within parent; appears in I/E/S tail refs) |
| 2 | `+0.0000` | **Offset X** from parent origin (mm) — `+0.0000` = no offset |
| 3 | `+0.0000` | **Offset Y** (mm) |
| 4 | `0.0` | **Rotation** (degrees) |
| 5–7 | `0,0,0.0` | Unknown — always `0` |
| 8–12 | `0,0,0,0,0` | Unknown — always `0` |
| 13 | `F` | **Done flag** — `F` = not yet cut, `T` = complete |
| 14 | `F` | Unknown boolean — always `F` |
| 15 | `1` | Unknown — always `1` |
| 16 | `100.000` | **Sep-cut length** (mm) — `ID_SEPCUT` in SBL; length of separation cut at base of piece (≈ height × 0.7–0.8) |
| 17 | `AGIE_FAMILY` | **Technology family token** — always literally `AGIE_FAMILY` |
| 18 | `Geo_cont1` | **Geometry name** — matches the E record and indirectly the ISO file (`AGIE.USING_<work>.ISO`) |
| 19 | `10` or `1` | **Cycle type** — `10` = contour (open/closed/non-collar); `1` = pocketing |
| 20 | `F` | Unknown — `F` in most; `F` = ? |
| 21 | `F` | Unknown — always `F` |
| 22 | `AGIE.BEA_1` | **Technology family** (`ID_MATERIAL`) |
| 23 | `Berco Cut 0.25` | **Quality string** (`ID_THREAD`) |
| 24 | `T` or `F` | **Has lead-in** (T = yes) |
| 25 | `T101` | **Technology table ref** (e.g. `T100`, `T101`, `T103`, `T104`, `tkontur`, `tpoc025`) |
| 26 | `stp1` | **Entry start-point name** (references I record) |
| 27 | `6` or `5` or `1` | **Entry mode** — `6` = radius lead-in; `5` = straight lead-in; `1` = pocketing |
| 28 | `` or `stp2` | **Exit start-point name** (empty = no exit; `stp2` = separate exit hole) |
| 29 | `-1` or `5` or `6` | **Exit mode** — `-1` = no exit (same as entry); `5`/`6` = exit mode |
| 30 | `0` | Unknown — always `0` |
| 31 | `4035` | **Accumulated time** (seconds) |
| 32 | `1` | **Pass count** (number of S records that follow) |
| 33 | `0.0` | Unknown float |
| 34 | `0.0` | Unknown float |
| 35 | `A` | Unknown — always `A` |
| 36 | `0` or `1` or `2` | **Work index within parent** (0-based position in parent's work list) |
| 37 | `T` or `F` | **Collar flag** — `T` = collar contour; `F` = non-collar or no collar |
| 38 | `0` | Unknown — always `0` |
| 39 | `215517` | **Parent 1** — workpiece name (for `R`: group name; for `A`: workpiece name) |
| 40 | `215517` | **Parent 2** — workpiece name (for `R`: workpiece name; for `A`: `$`) |
| 41 | `$` | End-of-chain sentinel |
| 42 | `F` | Unknown — always `F` |
| 43–61 | `BDT?` × 19 | **Unresolved parameter placeholders** — `BDT?` = "broken data token", controller fills these during compilation to `.J00` |
| 62–66 | `0,0,0,0,0` | Unknown integers |
| 67 | `1614951859` | **Unix timestamp** of last modification (seconds since epoch) |
| 68 | `1.0000` | **Scale X** — always `1.0000` |
| 69 | `1.0000` | **Scale Y** — always `1.0000` |
| 70–79 | … | Viewport parameters (same pattern as W/G) |

**Parent reference logic for tail cols (39–41):**

| Record type | col 39 | col 40 | col 41 |
|-------------|--------|--------|--------|
| `R` inside group `G` in piece `W` | group name | piece name | `$` |
| `A` directly on piece `W` (no group) | piece name | `$` | — |

**Key mapping to our SBL bundle:**

| R/A column | SBL attribute / meaning | Our field |
|-----------|------------------------|-----------|
| col 1 | work name (= ISO filename stem) | `SblJob.workName` |
| col 16 | `ID_SEPCUT` | `SblJob.cut.sepCut` |
| col 18 | geometry name → ISO logical name | `AGIE.USING_<workName>.ISO` |
| col 22 | `ID_MATERIAL` / tech family | `pieceStore.setup.material` |
| col 23 | `ID_THREAD` / quality string | quality name |
| col 25 | technology table ref | (corresponds to TEK quality entry) |
| col 26–27 | entry stp name + mode | `SblJob.cut.entry.mode` |
| col 28–29 | exit stp name + mode | `SblJob.cut.exit.mode` |

---

## E — Geometry Descriptor

One E record per work (R or A), immediately following it.

### Real example

```
E,Geo_cont1,T,T,0.5,2,3.0,1,1,0.0,0,0,Nome geo,2,0,1,0,0,2,AGIE.USING_2,F,F,F,1,+0.0000000,0,1,0.155,1,0.5,+0,0,0,F,0.0,0.0,F,cont1,215517,215517,$
```

| Col | Example | Meaning |
|-----|---------|---------|
| 0 | `E` | Record type |
| 1 | `Geo_cont1` | **Geometry name** — matches R/A col 18; convention `Geo_<workName>` |
| 2 | `T` or `F` | **Closed contour** — `T`=closed (die/punch); `F`=open |
| 3 | `T` or `F` | **Has correction** — `T`=wire compensation active |
| 4 | `0.5` or `1.0` or `2.0` | **Sep-cut offset** (mm) — small value for clearance |
| 5 | `2` | **Number of passes** encoded |
| 6 | `3.0` or `0.0` | **Lead-in length** (mm) — `ID_COMMPOINTENTRY` |
| 7 | `1` | Unknown — always `1` |
| 8 | `1` or `3` | **Unknown** — relates to cut type |
| 9 | `0.0` | Unknown float |
| 10–11 | `0,0` | Unknown |
| 12 | `Nome geo` | **Display label** — always literally `Nome geo` (Italian for "geometry name") |
| 13 | `2` or `4` | **Contour node count** category (2=simple, 4=complex) |
| 14 | `0` | Unknown |
| 15 | `1` or `2` | Unknown — relates to pass count |
| 16–17 | `0,0` | Unknown |
| 18 | `2` or `154` | **ISO segment count** (number of G-code moves in the referenced ISO) |
| 19 | `AGIE.USING_2` | **ISO logical file reference** — logical name bound to the physical ISO via the `.SBR` file; the suffix `_2`, `_3` etc. is a sequential index within the job, NOT the work name.  Format: `AGIE.USING_<N>` where N counts from 2. |
| 20 | `T` or `F` | **Thread** active — `T`=auto-thread |
| 21–22 | `F,F` | Unknown booleans |
| 23 | `1` | Unknown — always `1` |
| 24 | `+0.0000000` | **Compensation value** (mm, signed) |
| 25 | `0` | Unknown |
| 26 | `1` | Unknown |
| 27 | `0.125` or `0.155` or `0.5` | **Wire radius / offset** (mm) — 0.125 = fine wire, 0.155 = standard wire |
| 28 | `1` | Unknown |
| 29 | `0.5` | Unknown float |
| 30 | `+0` | Unknown |
| 31–32 | `0,0` | Unknown |
| 33 | `F` | Unknown |
| 34–35 | `0.0,0.0` | Unknown floats |
| 36 | `F` | Unknown |
| 37 | `cont1` | **Parent work name** (matches R/A col 1) |
| 38 | `215517` | **Parent group or workpiece name** |
| 39 | `215517` | **Grandparent workpiece name** |
| 40 | `$` | End-of-chain |

**Critical field — `AGIE.USING_<N>` (col 19):**

This is NOT the work name.  It is a sequential logical file reference, numbered
from `_2` upward across all E records in the file.  The mapping to a physical
ISO file is done by the `.SBR` file, which the controller loads before
interpreting the JOB.  Our tool emits SBR files with:

```
AGIE.USING_<workName> = <workName>.ISO
```

The JOB E record therefore references a **different** logical name scheme than
the SBL/SBR bundle.  This is a **key incompatibility point** — see the
feasibility assessment below.

---

## I — Start Point

Up to three I records per work: one `Startpunt` (placeholder, always inactive),
and one or two named pierce points (`stp1`, `stp2`).  There is also one I record
at the workpiece level (the parking/home position).

### Real examples

```
I,Startpunt,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2.0,0,F,cont1,215517,215517,$
I,stp1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,8.0,0,T,cont1,215517,215517,$
I,stp2,0,-23.0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2.0,0,T,work_1,$,BUIS,$
```

| Col | Example | Meaning |
|-----|---------|---------|
| 0 | `I` | Record type |
| 1 | `stp1` | **Start-point name** (`Startpunt`, `stp1`, `stp2`, `Stp1` for piece-level) |
| 2 | `0` or `19.25` | **X coordinate** (mm, in piece coordinate system) |
| 3 | `0` or `-2.5` | **Y coordinate** (mm) |
| 4–7 | `0,0,0,0` | Unknown — always `0` |
| 8–12 | `0.0,0.0,0.0,0.0,0.0` | Unknown floats — always `0.0` |
| 13–20 | `0×8` | Unknown — always `0` |
| 21 | `8.0` | **Pierce hole diameter** (mm) — drill diameter for threading |
| 22 | `0` | Unknown — always `0` |
| 23 | `T` or `F` or `0` | **Active flag** — `T`=active pierce point; `F`=placeholder; `0`=piece-level parking |
| 24 | `cont1` | **Parent work name** (`$` for piece-level I) |
| 25 | `215517` | **Parent group name** (`$` if no group) |
| 26 | `215517` | **Grandparent workpiece name** |
| 27 | `$` | End-of-chain |

**Notes:**
- `Startpunt` always has col 23 = `F` (not active; it is an unconnected placeholder).
- Named stp records (col 23 = `T`) contain real X/Y coordinates.
- Col 21 (pierce diameter) is the drill hole size: 2.0 mm default, larger values (8–46 mm) for specific parts requiring bigger pre-drilled holes.

---

## S — Strategy (Pass)

One S record per machining pass.  Passes are numbered sequentially from 1.
Multiple S records for the same work share the same parent refs.

### Real examples

```
S,1,Main,,Berco Cut 0.25,245,99989998,F,1.19000006,cont1,215517,215517,$
S,2,Trim1,,Berco Cut 0.25,155,99989998,F,1.79999995,cont1,215517,215517,$
S,3,Trim2,,Berco Cut 0.25,135,99989998,F,3.09999990,work_1,$,97041,$
```

| Col | Example | Meaning |
|-----|---------|---------|
| 0 | `S` | Record type |
| 1 | `1` | **Pass number** (1-based) |
| 2 | `Main` or `Trim1` or `Trim2` | **Pass label** — `Main` (roughing), `Trim1` (first skim), `Trim2` (second skim) |
| 3 | `` | **Empty** — always empty |
| 4 | `Berco Cut 0.25` | **Quality / tech string** — `ID_THREAD` / TEK quality name |
| 5 | `245` | **Tech code** — integer index into the TEK technology database.  Main cut codes observed: 245, 232, 255.  Trim codes: 155, 165, 135, 132, 95, 100, 133, 136, 140, 145, 150, 151, 160, 166, 170, 173, 174.  `0` = pocketing (no tech). |
| 6 | `99989998` | **Unknown** — always `99989998` across all files |
| 7 | `F` | **Done flag** — `F`=not cut, `T`=complete |
| 8 | `1.19000006` | **Estimated cut time** (seconds per mm, stored as float with C float precision artifacts) |
| 9 | `cont1` | **Parent work name** |
| 10 | `215517` | **Parent group name** (`$` if no group) |
| 11 | `215517` | **Grandparent workpiece name** |
| 12 | `$` | End-of-chain |

**Tech code observations:**
- Main cut: `245` (most common), `255`, `232`, `236`, `222`
- Trim 1: `155`, `165`, `132`, `133`, `136`, `140`, `145`, `166`, `170`, `173`
- Trim 2: `135`, `150`, `151`, `160`, `174`
- Pocketing: `0` (uses inline tech table, no code)
- These integers are row indices into `USERTECH.TEK` / the controller's TEK database.

---

## Record Hierarchy and Parent Reference Chain

Every record type (W, G, R/A, E, I, S) ends with a **parent reference tail**:

```
…,<work-name>,<group-name-or-$>,<piece-name>,<$>
```

- For records at piece level (W, top-level I): `$,$,<pieceName>,$`
- For records inside a group: `<workName>,<groupName>,<pieceName>,$`
- For records without a group: `<workName>,$,<pieceName>,$`

The `$` sentinel terminates each chain level.  The controller uses these tails
to rebuild the tree structure without a separate parent-pointer mechanism.

---

## Document Structure Diagram

```
JOB file tree (no group variant):
  W: piece "257138"
  ├─ I: "Stp1" (parking, F)
  └─ A: work "2571381" → Geo_2571381 → AGIE.USING_2 → 2571381.ISO
      ├─ E: "Geo_2571381" (closed, AGIE.USING_2)
      ├─ I: "Startpunt" (placeholder, F)
      ├─ I: "stp1" (active T, X=0, Y=0, diam=2.0)
      └─ S: pass 1 "Main" tech=173

JOB file tree (group variant):
  W: piece "215517"
  ├─ I: "Stp1" (parking, F)
  └─ G: group "215517"
      └─ R: work "cont1" → Geo_cont1 → AGIE.USING_2
          ├─ E: "Geo_cont1" (closed, AGIE.USING_2)
          ├─ I: "Startpunt" (F)
          ├─ I: "stp1" (T, diam=8.0)
          ├─ S: pass 1 "Main" tech=245
          └─ S: pass 2 "Trim1" tech=155
```

---

## .J00 Compiled Jobs — Correlation Note

Files in `/Volumes/NO NAME/VMI_DATA/CUT/CNCTOVMI/*.J00` are **ASCII text** (not
binary despite the `.J00` extension).  Magic line is `_CUT_,04.01.0` (leading
and trailing underscores vs. the bare `CUT,04.01.0` in `.JOB`).

Key structural differences vs `.JOB`:

| Aspect | `.JOB` (source) | `.J00` (compiled) |
|--------|-----------------|-------------------|
| Magic | `CUT,04.01.0` | `_CUT_,04.01.0` |
| Object IDs | Named strings | Numeric IDs (e.g. `J,1,12,…`) |
| `BDT?` placeholders | Present | Resolved to real values |
| ISO refs | Logical `AGIE.USING_N` | Full OS/2 path `D:\VMI_DATA\CUT\CNCTOVMI\<file>.ISO` |
| Additional record types | None | `H` (header/file refs), `C` (correction), `L` (lead), `D` (hold point), `T` (tech) |
| File location | `JOB_FILE/` | `CNCTOVMI/` |

The `.J00` format is the **controller's compiled/resolved form**.  The `.JOB` is
the **source editable form** written by EasyCut software.  Our tool targets the
`.JOB` format.

There are only 4 `.J00` files in the corpus vs 87 `.JOB` files, confirming that
`.J00` compilation happens on the controller, not in the host software.

---

## Mapping: JOB Records ↔ Our SBL Bundle

| JOB record / field | SBL attribute | Source in our tool |
|-------------------|---------------|--------------------|
| `W` col 1 (piece name) | `ID_NOMEOBJ` | `pieceStore.setup.partName` |
| `W` col 6 (tech family) | `ID_MATERIAL` | `pieceStore.setup.material` |
| `W` col 7 (quality string) | `ID_THREAD` | `pieceStore.setup.thread` |
| `W` col 8 (safeZ) | `ID_VALSECP` | `pieceStore.setup.safeZ` |
| `W` col 9 (retractZ) | `ID_VALRETP` | `pieceStore.setup.retractZ` |
| `W` col 10–11 (origin X, Y) | `ID_POSX`, `ID_POSY` | `pieceStore.setup.posX/posY` |
| `W` col 23 (height) | `ID_HEIGHT` | `pieceStore.setup.height` |
| `R/A` col 1 (work name) | work object name | `SblJob.workName` |
| `R/A` col 16 (sep-cut length) | `ID_SEPCUT` | `SblJob.cut.sepCut` |
| `R/A` col 18 (geo name) | geometry object | `Geo_<workName>` (derived) |
| `R/A` col 22 (tech family) | `ID_MATERIAL` | `pieceStore.setup.material` |
| `R/A` col 23 (quality) | `ID_THREAD` | quality name |
| `R/A` col 25 (tech table ref) | TEK entry name | tech selection |
| `R/A` col 26–29 (stp entry+exit) | `ID_STPENTRY`/`ID_STPEXIT` | `SblJob.cut.entry/exit.mode` |
| `E` col 19 (ISO logical ref) | `AGIE.USING_N` | maps to `<workName>.ISO` via SBR |
| `I` col 2–3 (X, Y) | `ID_POSX`, `ID_POSY` in startpoint | `SblJob.startPoint.x/y` |
| `I` col 21 (pierce diam) | `ID_DIAMETER` | `SblJob.cut.pierceDiameter` |
| `S` col 4 (quality string) | TEK quality | `SblJob.cut.quality.name` |
| `S` col 5 (tech code) | TEK row index | `SblJob.cut.quality.params` |

**No direct JOB equivalent for:** `ID_PUNCH` (comp side), `ID_WORKCOND`,
`ID_ENTRYMODE`/`ID_EXITMODE`, `ID_REVCUT`, `ID_RADIUSMINLA`, `ID_I_TYPE`,
`ID_E_TYPE`, `ID_ENTRY`, `ID_SORTOF`, `ID_STATEGY` — these are computed by the
controller during `.J00` compilation from the tech table and geometry.

---

## Emit Feasibility Assessment

### Minimum Viable JOB Record Set

For one simple contour, the minimum viable JOB is:

```
CUT,04.01.0
J,$,x123,000,CNNPx,CNNPy,CNNCx,CNNCy,ZOOMPx,ZOOMPy,ZOOMCx,ZOOMCy,L,MinMax,Optmize
W,<pieceName>,000,000,0001,F,<material>,<thread>,<safeZ>,<retractZ>,<posX>,<posY>,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,<width>,<length>,<height>,0.0,0.0,0,30,0,0,<passes>,0.0,0.0,A,EW,65536,F,$,$,1,$,$,$,$,2,TipoEdit2,TipoGraph,65536,0,0,0,65536,0,10000,10000,1,TipoGraph,65536,0,0,0,65536,0,10000,10000,1
I,Stp1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,$,$,<pieceName>,$
A,<workName>,+0.0000,+0.0000,0.0,0,0,0.0,0,0,0,0,0,F,F,1,<sepCut>,AGIE_FAMILY,Geo_<workName>,10,F,F,<material>,<thread>,T,T101,stp1,6,stp2,5,0,0,<passes>,0.0,0.0,A,0,T,0,<pieceName>,$,F,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,BDT?,0,0,0,0,0,<unixTimestamp>,1.0000,1.0000,1,65536,0,0,0,65536,0,10000,10000,1
E,Geo_<workName>,T,T,0.0,2,3.0,1,1,0.0,0,0,Nome geo,2,0,1,0,0,2,AGIE.USING_2,T,F,F,1,+0.0000000,0,1,0.125,1,0.5,+0,0,0,F,0.0,0.0,F,<workName>,$,<pieceName>,$
I,Startpunt,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2.0,0,F,<workName>,$,<pieceName>,$
I,stp1,<x>,<y>,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,<pierceDiam>,0,T,<workName>,$,<pieceName>,$
S,1,Main,,<thread>,<techCode>,99989998,F,0.0,<workName>,$,<pieceName>,$
```

The E record's `AGIE.USING_2` must be **bound** to the physical ISO file via the
controller's file mapping mechanism.  Without the SBR (or equivalent binding),
the JOB will fail to load the geometry.

### What We Know Confidently

- Record structure and column positions (verified against 50+ files)
- All mandatory fields for W, I, S records
- Parent chain references (tail columns)
- The `AGIE.USING_N` logical name scheme in E records
- Timestamp format (Unix epoch, 32-bit)
- `BDT?` placeholder behavior (controller resolves on compilation)
- `R` vs `A` distinction (grouped vs. ungrouped work)

### What Remains Unknown or Risky

| Field | Risk level | Notes |
|-------|-----------|-------|
| `E` col 19 — `AGIE.USING_N` index | **HIGH** | Must match the SBR binding.  If the controller's SBR lookup fails the JOB silently skips the geometry.  Not tested. |
| W col 35 — color integer | Low | UI only.  `65536` (neutral) should be safe. |
| W col 3 — frame/sequence | Low | Use `000`; non-zero values observed but appear to be post-edit state |
| W col 4 — status bitmask | Medium | `0001` = new/ready; controller may reject non-standard values |
| R/A col 25 — tech table ref | **HIGH** | `T101`, `T100`, `T103` etc. must exist in the controller's own tech table.  Wrong ref → wrong machining parameters without error. |
| R/A col 5 — cycle type (`10` vs `1`) | Medium | Tested only via observation; if wrong, controller may misinterpret pocketing vs. contour |
| S col 5 — tech code integer | **HIGH** | Row index into the live TEK database.  Correct only if the controller's TEK matches the one on this disk dump.  A wrong code silently applies wrong spark parameters. |
| S col 8 — estimated time | Low | UI display only; `0.0` is safe |
| Unix timestamp (R/A col 67) | Low | Controller appears to use for display / sort; current time is fine |
| Whole `.J00` compilation | **UNKNOWN** | The controller may require writing into `JOB_FILE/JOB_0/` and then triggering compilation to `CNCTOVMI/`.  Whether dropping a bare `.JOB` into `JOB_0/` triggers auto-compile is untested. |

### Recommendation

**Do not emit JOB files automatically in the current release (v0.1.x).**

Rationale:

1. **The `AGIE.USING_N` / SBR coupling is fragile.**  The E record's logical
   name index must be coordinated with the physical ISO binding.  In the
   machine's native workflow this coupling is created by EasyCut software; we
   would need to replicate it precisely.

2. **Tech table references are machine-specific.**  The `T101`/`T100` codes in
   R/A records and the integer codes in S records are row indices in the live
   controller TEK database.  Our tool has no access to the live database; using
   values from the dump risks silent mis-machining.

3. **The `JOB_0/` trigger mechanism is untested.**  It is not confirmed whether
   placing a `.JOB` file in `JOB_0/` causes the controller to automatically
   compile it to `.J00`, or whether a human operator interaction is needed.

**Recommended path to JOB emission:**

1. Conduct a live test with a disposable workpiece: copy one of the known-good
   real JOBs (`JOBRWIN4.JOB`) from `JOB_FILE/` to `JOB_0/` and observe whether
   the controller re-queues it.  This confirms the `JOB_0/` import mechanism.

2. If confirmed: implement JOB emission as an **opt-in export option** (not the
   default) with a visible warning about tech-code fidelity.  Populate tech codes
   and T-refs by reading `USERTECH.TEK` from the dump (Phase 2 tech catalog).

3. The minimum viable JOB structure documented above is correct and ready to
   implement; only the live-machine validation step is blocking.

---

## Reference Files

- `reference/dump-extracts/_NEWCUT.JOB` — blank template (4 lines, header only)
- `reference/dump-extracts/JOBRWIN4.JOB` — small representative real JOB (10 lines): single closed contour, 2-pass, with G group and R work record
- Machine source: `/Volumes/NO NAME/VMI_DATA/CUT/JOB_FILE/` (read-only)
