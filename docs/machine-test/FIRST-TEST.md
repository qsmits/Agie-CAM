# First Machine Test — AGIECUT CLASSIC 2 S

Prepared 2026-06-11 · software version 0.6.0 · corpus-verified but machine-load-unverified

---

## 1. Purpose + Safety Preamble

This document guides the **first dry-run loading test** of SBL+ISO bundles generated
by this tool on the real AGIECUT CLASSIC 2 S controller.

**What we know:** The SBL and ISO emitters have been validated against 450 real files
extracted from the machine's own OS/2 disk (256 ISO, 47 SBL, 147 MET files) plus the
controller's `NCNC2.FMT` format specification.  The structural format is correct.
What has never been done: loading one of these generated files into the EasyCut job
editor on the physical machine.

**Goal of this session:**
- Confirm the SBL loads without controller errors.
- Confirm the geometry preview looks right.
- Observe and record controller behaviour for the open questions listed in §6.
- Do NOT cut anything.  This is a dry run: wire threaded, no workpiece, Z clear.

### Safety rules for this session

1. **No workpiece in the tank.**  Wire is threaded and the machine is powered, but the
   table must be empty (or Z must be raised clear of any fixture).
2. **Wire threaded but NO active cutting current.**  Use the controller's
   dry-run / simulation mode if available.  The goal is trajectory observation only.
3. **Finger on the STOP button at all times** during any axis movement.
4. **TEST3 tab test — observe only.**  The AESF pause (slug-securing stop) will engage
   ~2 mm before the contour closes.  Do NOT press START to complete the separation cut
   on the first test.  Just note which pause mode fired (Stop, AutoFix, Slug).
5. If the job editor shows any error number: **write it down before pressing OK**.
   The error catalog (§5, column "error catalog") is your reference.

---

## 2. File Transfer to the Machine

### 2a. Floppy disk (confirmed method)

The machine's primary load path uses 3.5″ floppy disk.

1. Copy each `TEST{N}/` folder's files to a floppy — or just the `T{N}*.SBL` and
   `T{N}*.ISO` pair for the first test.
2. **8.3 uppercase filename rule** — the OS/2 FAT16 filesystem requires names in the
   format `STEM.EXT` where STEM ≤ 8 characters, extension ≤ 3, all uppercase, using
   only `[A-Z0-9_]`.  All generated files already comply:
   `T1OPEN.SBL`, `T1OPEN.ISO`, `T2ARC.SBL`, `T2ARC.ISO`, `T3TAB.SBL`, `T3TAB.ISO`.
   **Do not rename them.**
3. Insert floppy, navigate in EasyCut to File → Import (or the equivalent load dialog)
   and select the `.SBL` file.

### 2b. DNC directory over TCP/IP — UNVERIFIED

The machine's OS/2 disk contains a directory `D:\VMI_DATA\CUT\DNC\` which appears
intended for network-dropped files.  Once the machine's TCP/IP network interface is
configured, files could be dropped to this path from a host computer.

**This transfer path has not been confirmed.**  The directory was observed in the disk
dump but the mechanism that triggers the controller to import files from it (a polling
daemon, a manual menu action, or an automatic scan) is not documented in any recovered
file.  Do not rely on this path until it has been tested.

### 2c. Companion files

Each test bundle contains six files: `.SBL`, `.ISO`, `.MPF`, `.NCL`, `.SBR`, and a
`-pierce-holes.txt` drilling sheet.  For the first load test, only the `.SBL` and
`.ISO` file need to be on the floppy (or in the same directory the controller sees).
The `.MPF`/`.NCL`/`.SBR` files are experimental (see README §"A note on MPF/NCL/SBR")
and should not be loaded on the first test.

---

## 3. Loading Procedure — UNVERIFIED

The exact EasyCut import flow is not confirmed from the corpus (no `.JOB` edit session
was captured on the disk).  The most likely path, based on the `SBLDLG.LNG` dialog
strings and `job-format.md`, is:

1. In EasyCut, open the **Job Editor** (the queue management interface).
2. Select **File → Import Script** (or equivalent) and point it at `T1OPEN.SBL`.
3. The JESCRIPT interpreter parses the SBL and calls `JE_GenerateCuts ASAGIE`, which
   writes a `.JOB` queue record (see `docs/reverse-engineering/job-format.md`).
4. The JOB entry appears in the job queue with the workpiece name `T1OPEN`.
5. Select the job → open it for editing or preview.

**UNVERIFIED steps:** The exact menu path ("File → Import Script" vs. a different
entry point), whether the `.ISO` file must be in the same directory as the `.SBL` at
import time, and whether the controller auto-discovers the ISO via the `.SBR` logical
name binding.

**If load fails immediately:** Note the exact error number and text from §1.6 of
`docs/reverse-engineering/controller-validation-rules.md`.  The most likely suspects
are documented in the README machine-test checklist (GROUP object divergence).

---

## 4. Per-Test Checklists

### TEST 1 — T1OPEN: minimal open contour

**Files:** `TEST1/T1OPEN.SBL` + `TEST1/T1OPEN.ISO`

**Geometry:** Single 20 mm horizontal LINE along X axis, comp left, perpendicular
lead-in 3 mm, pierce at auto-placed position (~3 mm above (0,0)), height 20 mm,
steel 0001, Berco Cut 0.25, Fine Ra0.30 quality.

**Purpose:** The canonical first load.  If this loads and previews correctly, the SBL
format is structurally accepted by the controller.

- [ ] Load `T1OPEN.SBL` in the job editor.
  - Write down any error numbers/text: _______________________________
  - Error catalog: see `docs/reverse-engineering/controller-validation-rules.md` §1.1
    (errors 426–434 are the ISO parser errors; error 437 = STARTCON missing,
    439 = ENDCON missing — these would indicate an SBL structure problem).
- [ ] Open the geometry preview (MET view or equivalent).
  - Expect: a 20 mm horizontal line.  The wire offset marker should be to the LEFT
    of the direction of travel (left–to–right along X).
  - Note any deviation from expected: _________________________________
- [ ] Open the technology assignment screen.
  - Record the **quality string** shown: ______________________________
    (expected: `0.30,1.50,1.00,F,F,F` or similar — see question (d) in §6)
  - Record the **WORKCOND value**: ______ (question (a) in §6)
  - Record the **number of S-records** (Main, Trim1, …): _______ (question (b))
  - Record the **tech record NAME** (e.g. `estbca25nnn080c030020`): ___________
- [ ] Dry-run (no workpiece, Z clear, simulation mode if available).
  - Observe the G00 rapid target: expect (~0, ~3) — the auto-placed pierce point.
  - Observe the lead-in direction (perpendicular to contour from the left).
  - Observe the main cut direction: left to right (positive X direction).
  - Note any unexpected axis movement: _________________________________

---

### TEST 2 — T2ARC: open contour with arc

**Files:** `TEST2/T2ARC.SBL` + `TEST2/T2ARC.ISO`

**Geometry:** `LINE(15mm east)` + `ARC(r=8mm, 90° CCW)` + `LINE(15mm north)`.
Comp right, tangent lead-in 3 mm.  Pierce point auto-placed.

**Expected ISO geometry (first 6 lines):**
```
(  T2ARC.ISO  )
N0001 G00 X-3.0 Y-3.0 ;
N0002 G01 X15.0 Y0.0 ;
N0003 G03 X23.0 Y8.0 I0.0 J8.0 ;
N0004 G01 X23.0 Y23.0 ;
N0005 M02 ;
```

**Purpose:** Exercises G02/G03 arc interpolation and tangent lead-in.

- [ ] Load `T2ARC.SBL` in the job editor.
  - Write down any error numbers: _____________________________________
  - Arc-specific errors to watch for: 203 (radius too small), 416 (zero radius),
    453 (adjacent arcs — not applicable here), 454 (non-tangent arc transition).
- [ ] Open geometry preview.
  - Expect: a path going east 15 mm, curving CCW upward 90°, then going north 15 mm.
  - The wire offset marker should be to the RIGHT of the direction of travel.
  - Note the tangent lead-in shape at the start.
- [ ] Dry-run.
  - Observe G03 (CCW arc) direction — the machine should curve upward and to the right.
  - Observe the tangent entry arc approach to the contour start.
  - Note the G00 rapid target (auto-placed pierce): ___________________

---

### TEST 3 — T3TAB: closed contour punch with tab

**Files:** `TEST3/T3TAB.SBL` + `TEST3/T3TAB.ISO`

**Geometry:** 30×20 mm rectangle (4 LINEs), comp punch, sepCut=2.0 mm,
perpendicular lead-in 3 mm.  Pierce at (−5, 10) — outside the rectangle on the west side.
Quality Fine Ra0.30 at h=20 → expected 4 passes from the tech record.

**Expected ISO geometry (first 8 lines):**
```
(  T3TAB.ISO  )
N0001 G00 X-5.0 Y10.0 ;
N0002 G01 X30.0 Y0.0 ;
N0003 G01 X30.0 Y20.0 ;
N0004 G01 X0.0 Y20.0 ;
N0005 G01 X0.0 Y0.0 ;
N0006 M02 ;
```

**Purpose:** Exercises closed_contour with a slug-retention tab (ID_SEPCUT=2.0 mm).
The controller stops the main cut 2 mm before the contour loop closes, enters the AESF
state ("secure the slug"), then completes the separation cut after operator confirmation
(or automatically, depending on machine configuration).

**WARNING:** Do NOT run through the AESF pause on the first test.  Just observe which
mode fires and press STOP.

- [ ] Load `T3TAB.SBL` in the job editor.
  - Write down any error numbers: _____________________________________
  - Tab-specific error to watch for: 853 (sep cut length = 0), 913 (sep cut too long),
    842 (EXITPNT missing — not expected for closed contour).
- [ ] Open geometry preview (MET view).
  - Expect: a 30×20 mm rectangle with the pierce circle at (−5, 10) — left of the
    left edge.  Wire offset should be on the OUTSIDE of the rectangle (punch side).
  - Confirm the wire offset marker is on the exterior of the rectangle.
- [ ] Technology assignment screen.
  - Record number of S-records for Fine Ra0.30 at h=20: ______ (question (b))
  - Record tech record NAME: __________________________________________
  - This is the key observation: the SBL emits ONE WORK object; the controller's
    `JE_GenerateCuts ASAGIE` writes the S-records from the matched tech record.
    The quality-params.md notes estimate 4 passes for Ra0.30 / h=20 (Berco bca25).
- [ ] Dry-run until the AESF pause fires (do not run through it).
  - Observe where the main cut stops: expect ~2 mm of uncut tab near start point.
  - Record the AESF mode displayed: _____ (Stop / AutoFix / Slug — question (c))
  - **Press STOP immediately.**  Do not allow the separation cut to run.
  - Note any display messages during the pause: ________________________

---

## 5. Known Structural Divergences to Watch

From `README.md` machine-test checklist:

1. **GROUP object wrapping:** This tool always emits a `GROUP` object enclosing the
   `WORK` object, even for single-contour non-pocket jobs.  Real corpus SBLs for simple
   jobs attach the `WORK` directly without a `GROUP`.  If the job editor rejects the
   SBL or shows unexpected attributes, try stripping the GROUP wrapper manually.

2. **ID_WORKCOND value:** The emitter uses `"2"` for non-collar and `"1"` for other
   non-pocket cycles as stand-ins.  The corpus shows no derivable rule; the correct
   value is machine- and operator-specific.  See question (a) in §6.

3. **Multi-pass: identical ISO geometry per pass** (not relevant for v1 — the emitter
   now correctly emits ONE WORK per standard cycle; the controller's tech record drives
   the number of trim passes).

---

## 6. Open-Questions Table

Each row is one observation to make at the machine.  Fill in the right column during
the test and bring the sheet home.

| # | What to observe | Where on the controller | Open question it resolves |
|---|---|---|---|
| a | The **ID_WORKCOND value** shown in the WORK attributes for each cycle type: TEST1 (open_contour) and TEST3 (closed_contour punch). | Job editor → WORK object → attribute panel | `docs/reverse-engineering/sepcut-behavior.md` §ID_WORKCOND: no derivable rule — corpus shows "1" and "2" with no pattern.  Observation confirms or corrects the emitter's stand-in values. |
| b | The **tech record NAME** matched (e.g. `estbca25nnn080c030020`) and the **number of S-records** (Main/Trim1/Trim2/…) written into the JOB for Fine Ra0.30 at h=20. | Tech assignment screen after loading TEST3.  Also check TEST1. | `docs/reverse-engineering/quality-params.md` §"Pass count resolution (Model B)": quality-params.md estimates 4 passes for Ra0.30/h=20 from the AGIEDB.  Observation confirms or corrects this estimate and names the exact tech record. |
| c | The **AESF pause mode** triggered when TEST3's main cut stops at the tab (2 mm before close). | Machine display / controller status panel during dry-run. | `docs/reverse-engineering/sepcut-behavior.md` §2: AESF mode (Stop/AutoFix/Slug) is a machine configuration, not an SBL attribute.  The previous owner may have set any mode.  Critical for safety planning on real cuts. |
| d | The **field labels and units** on the quality/technology screen for the allowance value (expected: the second comma-separated field in the quality string, e.g. `1.50`). | Quality assignment screen for TEST1 or TEST3. | `docs/reverse-engineering/quality-params.md` §1 pos 2: described as "allowance (µm) → AGIEDB TOL axis" with HIGH confidence, but the on-screen label and unit display are unknown. |
| e | Any **UI label text** for quality string positions 3–6 (sequencing=`1.00`, flagA/B/C=`F`). | Quality screen, any field that shows the full `0.30,1.50,1.00,F,F,F` string or its breakdown. | `docs/reverse-engineering/quality-params.md` §1 pos 3–6: purpose and labels unknown (confidence LOW/NONE).  The screen labels would identify what these fields control. |
| f | **Error numbers and text** for any load failure on any test. | Controller display at the moment of failure (write before pressing OK). | `docs/reverse-engineering/controller-validation-rules.md` §1.1–§1.10: the error catalog covers 75 rules.  Any error number from the machine maps to a specific rule and identifies the structural problem to fix. |

### Write-in space

```
TEST1 WORKCOND value:       ___________
TEST3 WORKCOND value:       ___________
Tech record NAME (TEST1):   _______________________________________________
Tech record NAME (TEST3):   _______________________________________________
S-record count TEST1:       ___________
S-record count TEST3:       ___________
AESF mode (TEST3):          ___________
Quality field labels:
  pos 1 (Ra/roughness):     _______________________________________________
  pos 2 (allowance):        _______________________________________________
  pos 3 (sequencing):       _______________________________________________
  pos 4 (flagA):            _______________________________________________
  pos 5 (flagB):            _______________________________________________
  pos 6 (flagC):            _______________________________________________
Load errors (any test):     _______________________________________________
Other observations:         _______________________________________________
```

---

## 7. Bring Home

After the session, bring back:

1. **Filled-in §6 table** (or photos of these screens):
   - WORK attribute panel showing WORKCOND value (TEST1 and TEST3).
   - Tech assignment screen showing the tech record name and S-record list.
   - Quality screen showing field labels for all six positions.
   - AESF state display at the moment of the tab pause (TEST3).

2. **Photos encouraged** — any screen that shows something you didn't expect, any
   field label that doesn't match what's listed here, any error dialog.

3. **Error log** — if EasyCut has an error log file (check `D:\EASYCUT\LOG\` or
   equivalent — UNVERIFIED path), copy it to floppy for analysis.

4. **Report back:**
   - Which tests loaded successfully?
   - Any geometry preview that looked wrong?
   - The AESF mode configured on this machine.
   - Tech record name and pass count for Fine Ra0.30 / h=20.
   - Any WORKCOND or other attribute values observed.

---

## Appendix: Generating the Test Bundles

To regenerate the `machine-test/TEST{1,2,3}/` output:

```bash
# From the repo root:
npx vite-node scripts/make-machine-test.ts
```

(`tsx` also works if installed globally: `npx tsx scripts/make-machine-test.ts`)

The output directory `machine-test/` is gitignored.  The generator script at
`scripts/make-machine-test.ts` is committed.

Files generated per test:
- `T{N}XXXX.ISO` — NC geometry (G00/G01/G02/G03, CRLF, N-numbered, M02 end)
- `T{N}XXXX.SBL` — JESCRIPT job program (corpus-verified format)
- `T{N}XXXX.MPF` — Experimental; do not load on first test (see README)
- `T{N}XXXX.NCL` — Experimental; do not load on first test
- `T{N}XXXX.SBR` — Experimental; do not load on first test
- `T{N}XXXX-pierce-holes.txt` — Operator drilling reference sheet

**Load only the `.SBL` + `.ISO` pair on the first test.**
