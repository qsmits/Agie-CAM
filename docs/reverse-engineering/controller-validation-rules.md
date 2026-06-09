# Agie Controller Validation Rules

Extracted from machine disk at `/Volumes/NO NAME` (read-only).  
Sources: `EASYCUT.MSG` (German + UK English copy), `CNCMES.LNG` (Italian compiled + UK English strings),
`ISOCO.LNG`, `SBLDLG.LNG`, `reference/dump-extracts/machine-config/CNC.CFG`, `IPO.CFG`.  
English copy of EASYCUT.MSG saved to: `reference/dump-extracts/easycut-msg/EASYCUT_EN.MSG`

---

## 1. Full Rule Catalog

Each row:
- **Err#**: error number and source file
- **Original**: verbatim text (DE = German EASYCUT.MSG, IT = Italian CNCMES/CNCMESIT.LNG, EN = English copy)
- **English meaning**
- **Implied rule**: what must be true in a valid ISO/SBL file
- **Sev**: Fatal (F) = machine refuses to run / Warning (W) = logged but proceeds

### 1.1 ISO Syntax Rules — ISOEDITOR cluster (EASYCUT.MSG 426–434)

| Err# (src) | Original (DE) | English | Implied Rule | Sev |
|---|---|---|---|---|
| 426 (EC) | `ISOEDITOR: Fehlender G Code` | Missing G code | Every motion block must carry an explicit G code (G00/G01/G02/G03). The Agie controller does not default the previous G code on blocks that contain X/Y/I/J. | F |
| 427 (EC) | `ISOEDITOR: Unbekannter G code` | Unknown G code | Only G codes defined in the machine's ISO dialect are accepted. G codes outside the known set (G00, G01, G02, G03, G90, M-series) cause a hard parse failure. | F |
| 428 (EC) | `ISOEDITOR: G00 Erwartet` | G00 expected | Rapid traverse (G00) is expected in certain positional contexts (e.g., the very first block, approach moves). Substituting G01 in those positions is rejected. | F |
| 429 (EC) | `ISOEDITOR: Fehlender Strich-punkt (;)` | Missing semicolon | Every statement block must be terminated with a semicolon `;`. The controller's parser is not lenient about missing terminators. | F |
| 430 (EC) | `ISOEDITOR: Fehlender N Code` | Missing N code | Every block must begin with a sequence number (`N`-field). Blocks without a sequence number are rejected at parse time. | F |
| 431 (EC) | `ISOEDITOR: Ungültige Reelle Zahl` | Bad real number | Numeric axis values must parse as valid IEEE decimal reals. Malformed floats (e.g., extra decimal points, alpha chars in numeric fields) cause parse failure. | F |
| 432 (EC) | `ISOEDITOR: Ungültige Ganze Zahl` | Bad integer | Integer fields (sequence numbers, M/G codes) must be well-formed integers. | F |
| 433 (EC) | `ISOEDITOR: G Code oder M code erwartet` | G code or M code expected | The parser expects either a G or M code at the start of every non-comment line. Comment-only lines or empty lines are acceptable, but any non-empty line must contain a recognisable code. | F |
| 434 (EC) | `ISOEDITOR: Unbekannter M Code` | Unknown M code | M codes outside the machine's defined set cause parse failure. The machine defines at least M02 (end of programme). | F |

### 1.2 ISO Command / Sequence-Number Rules (EASYCUT.MSG 287–288)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 287 (EC) | `seqnoF undefiniert` | Sequence-number format undefined | The format definition must include a sequence-number field (field fld5 `N` in NCNC2.FMT with `seqnoF=5`). If that field is absent the ISO file is un-parseable. | F |
| 288 (EC) | `seqno Buchstabe undefiniert` | Sequence-number letter undefined | The N-code letter itself must be declared in the format. The controller uses `N` as the block address letter; any other letter is rejected. | F |

### 1.3 Geometry / Area Data Rules (EASYCUT.MSG)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 262 (EC) | `error in area data` | Error in area data | Internal contour geometry must be consistent — duplicate points, zero-length segments, or malformed arc centre offsets cause this error at parse/preprocessing time. | F |
| 265 (EC) | `Illegaler Konik Winkel` / `illegal taper angle` | Illegal taper angle | Taper angle must be within machine limits. Standard cone (no toroid): ≤ 2.1°; with toroid: ≤ 32.0° (from IPO.CFG `TORO, AZ1, 2.1` and `TORO, AZ2, 32.0`). | F |
| 266 (EC) | `Verfahrweg ausserhalb möglichem Bereich` / `m/c limit exceeded` | Machine limit exceeded | All XY coordinate values must stay within the configured axis travel: X ±350 mm, Y ±250 mm (CNC.CFG `AXIS MOTX … 350`, `AXIS MOTY … 250`). | F |
| 416 (EC) | `AGIE: Bogen mit radius = 0` / `arc with 0 radius` | Arc with radius = 0 | I/J values that imply a zero-radius arc are rejected. Radius must be > 0 (also enforced in emit.ts `GEOM_EPS = 1e-6`). | F |
| 203 (EC) | `zu kleiner Radius` / `radius too small` | Radius too small | Arc radius below a minimum threshold is rejected by the EasyCut geometry engine. | F |
| 201 (EC) | `CLW/CCW ohne Radiusangabe` / `CLW/CCW with no radius` | Arc without radius | Arcs specified without I/J (or R) are rejected. | F |
| 202 (EC) | `gleicher Start- und Endpunkt` / `same start & end points` | Same arc start and end | A full-circle arc (start == end on same point, non-zero arc) must be emitted as two half-arcs; specifying a single arc with identical start and end point is rejected. | F |
| 443 (EC) | `Profil kann sich nicht mit sich selbst schneiden` / `Cant intersect a profile with itself` | Profile self-intersection | The toolpath contour must not be self-intersecting. | F |
| 448 (EC) | `Nur geschlossene Konturen erlaubt` / `Only closed profiles allowed` | Open profile where closed required | COLLAR operations and some cut modes require closed contours. | F |
| 450 (EC) | `Untere & obere Kontur, beide offen od. geschlossen sein` / `Lower & upper profile must both be closed or open` | UV-taper contour topology mismatch | In 4-axis (UV taper) mode, bottom and top contours must both be closed or both be open. | F |
| 453 (EC) | `ISO: Kreis-Kreis Berechnung nicht möglich` / `Can't do ISO offset with cir-cir` | Adjacent arcs — no ISO offset possible | Two consecutive arc blocks with no intervening line between them cannot have an ISO offset computed. (Related to error 918 below.) | F |
| 454 (EC) | `ISO: Linie-Kreis-Linie müssen tangent sein` / `lin-cir-lin must be tangent` | Tangency required at line–arc–line transitions | When computing ISO offsets, line→arc→line sequences must be tangent at both junctions. | F |
| 456 (EC) | `Linie zu kurz` / `toxy line too short` | Line segment too short | A line segment that is too short for the geometry computation is rejected. Minimum usable length is implementation-dependent but non-zero. | W |

### 1.4 4-Axis (UV) / Taper Geometry Rules (EASYCUT.MSG 411–424 and CNCMES 915–929)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 411 (EC) | `AGIE: erste Bewegung nicht in Stand.Konik` / `first move not in SC mode` | First block not in standard cone mode | When the programme starts in Standard Cone (SC) mode, the first motion block must conform to SC geometry. | F |
| 412 (EC) | `AGIE: letzte Bewegung nicht in Stand.Konik` / `last move not in SC mode` | Last block not in SC mode | Same requirement for the last motion block. | F |
| 413 (EC) | `AGIE: R-Winkelveränderung am Ort in Stand.Konik` / `imm. change of taper in R in SC mode` | Immediate taper change at a point in SC mode | In SC mode, the taper R-angle cannot change instantaneously at a point (zero-length transition). | F |
| 414 (EC) | `AGIE: kontinuierliche R-Winkelveränderung in Stand.Konik` / `change of taper in R in SC mode` | Taper change in R within SC mode | Any change of taper angle in the R axis within a Standard Cone block sequence is rejected. | F |
| 415 (EC) | `AGIE: Q- und R-Winkelveränderung am Ort` / `immediate change of taper in Q and R` | Simultaneous Q and R taper change at a point | Both wire-tilt angles (Q and R) cannot change simultaneously at a single point. | F |
| 417 (EC) | `AGIE: Bogenbewegung im profil` / `ARC move not in profile` | Arc found outside a declared profile section | Arc moves must appear inside the profile section; arcs before `STARTCON` or after `ENDCON` are rejected. | F |
| 418 (EC) | `AGIE: kann nicht mit einem Bogen einfahren` / `cannot move to profile with ARC` | Arc as lead-in is forbidden | The entry (lead-in) move onto the contour must be a line (G01/G00); a G02/G03 as the very first contour move is rejected. | F |
| 419 (EC) | `AGIE: kann nicht mit einem Bogen ausfahren` / `cannot exit from profile with ARC` | Arc as lead-out is forbidden | The exit (lead-out) move off the contour must be a line; a G02/G03 as the last contour move is rejected. | F |
| 420 (EC) | `AGIE: Bogen unmöglich in Stand.Konik` / `ARC impossible in SC mode` | Arcs not allowed in SC mode | Standard Cone mode does not support arc interpolation — all blocks in an SC-mode cut must be G01. | F |
| 421 (EC) | `AGIE: Stand.Konik radien - verschiedene Winkelneigungen` / `SC arc - different incl. angs.` | SC arcs with different inclination angles | In SC arc mode, both endpoints of the arc must have the same wire inclination angle. | F |
| 422 (EC) | `AGIE: Erw.Konik radien überschreiten 180 grad Bogenöffnung` / `AC arc exceeds 180 degrees` | Extended Cone arc > 180° rejected | In Advanced Cone (AC/Extended Cone) mode, individual arc blocks may not subtend more than 180°. Any single arc block must be split at the halfway point. | F |
| 423 (EC) | `AGIE: Erw.Konik radien - verschiedene Winkelneigungen` / `AC arc - different incl. angs.` | AC arc with different inclination angles | AC-mode arcs require the same wire inclination at start and end. | F |
| 424 (EC) | `AGIE: Erw.Konik - Linie-Kreis-Linie Regel verletzt` / `AC lin-cir-lin rule broken` | Extended Cone lin-arc-lin rule | In Extended Cone mode, an arc block must be preceded and followed by a line block (lin–cir–lin sequence). Two consecutive arcs in Extended Cone mode are forbidden. | F |
| 409 (EC) | `Drahtneigung zu gross` / `wire angle exceeds maximum` | Wire tilt angle exceeds limit | The absolute wire deflection angle must not exceed 2.1° (standard) or 32.0° (with toroid). See IPO.CFG `TORO AZ1/AZ2`. | F |
| 915 (CNCMES) | `Gioco e/o conico troppo grande alla frase %s1 del contorno %s2` / `Too much clearance and/or taper in sentence %s1 of contour %s2` | Gap and/or taper too large at block N | The combination of wire-offset (kerf + correction register) and taper angle at the stated block exceeds what the machine geometry can realise. | F |
| 916 (CNCMES) | `Offset troppo grande alla frase %s1 del contorno %s2` / `Offset too large in sentence %s1 of contour %s2` | Offset too large at block N | Correction offset value is larger than the local contour radius or geometry allows. | F |
| 917 (CNCMES) | `Passaggio non tangenziale tra le frasi %s1 e %s2 del contorno %s3` / `Connection not tangential between sentences %s1 and %s2 of contour %s3` | Non-tangential transition between consecutive blocks | Two consecutive motion blocks that share an endpoint must meet tangentially (within controller tolerance). A geometric kink that produces a change of direction vector greater than the tolerance is rejected. | F |
| 918 (CNCMES) | `Non è possibile avere due cerchi (frasi %s1 e %s2) di forma conica con iso-raggio` / `Not possible to have two circles following statements %s1 and %s2 with conical shape having iso-radius` | Two consecutive arcs in taper (conical) mode rejected | In any taper/conical operation, two adjacent arc blocks (G02/G03 immediately followed by G02/G03) without an intervening G01 line block are rejected. | F |
| 919 (CNCMES) | `Non è possibile introdurre un nuovo cerchio tra le frasi %s1 e %s2 del contorno %s3 (frasi troppo corte)` / `Not possible to introduce a new circle between statements %s1 and %s2 of contour %s3 (statements too short)` | Segments too short for arc insertion | Consecutive segments are too short to accommodate the geometry computation for an inserted arc. | W |
| 929 (CNCMES) | `Raggio parte conica minore di zero o minore di offset` / `Radius of taper part less than zero or less than offset` | Taper radius < 0 or < offset | The effective radius of the taper geometry at some point is zero or negative, or smaller than the wire offset. | F |
| 8 (CNCMES) | `Geometria eccede la conicità massima` (inferred from "geometry exceeds max taper") | Geometry exceeds maximum taper | At any block the implied wire deflection exceeds the machine's taper limit (2.1° or 32°). Fired as a geometry pre-check before execution. | F |

### 1.5 Axis / Soft-Limit Rules (CNCMES)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 359 (CNCMES) | `Collisione con i fine corsa software` / `Software limit switch reached` | Soft-limit collision | A requested position would exceed a software travel limit. Triggered at run-time but implies coordinates in the ISO file are out of the configured range. Limits: X ±350 mm, Y ±250 mm, Z ±250 mm (CNC.CFG AXIS lines). | F |
| 300–309 (CNCMES) | Internal `ER_TRA_*` messages | Axis limit / transport errors | Machine-side only; not directly addressable by CAM output. | — |
| 371 (CNCMES) | `Raggiunto il limite di corto. Frase: %s1` / `Short circuit limit reached. Statement: %s1` | Short-circuit gap limit at block N | The EDM gap detector hit its short-circuit threshold during a cut at the stated ISO block. This is a run-time/process issue, not a file issue. Included for completeness. | F (runtime) |
| 369 (CNCMES) | `Superamento della conicità massima consentita` / `Maximum agreed taper exceeded` | Max taper exceeded (runtime) | At runtime the controller detected taper beyond `AZ1` or `AZ2`. Compile-time equivalent is rule 409/8. | F (runtime) |

### 1.6 Arc-Radius Consistency (CNCMES 592)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 592 (CNCMES) | `Differenza distanza inizio/centro, fine/centro > 0.002. Frase %s1, File %s2` / `Difference distance -start/centre-, -end/centre- > 0.002. Statement %s1, File %s2` | Arc I/J inconsistency — radii differ by > 0.002 mm | The distance from the arc start to the stated centre (√(I²+J²)) and the distance from the arc end to that centre must agree to within 0.002 mm. If they differ by more the block is rejected. | F |

### 1.7 Path Topology Rules (CNCMES 582, 589, 593, 594, 595)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 582 (CNCMES) | `Traiettoria chiusa doppie frasi con direzioni diverse sopra e sotto. File %s1` / `Error in file %s1` (closed trajectory, double-sentence, opposing directions) | Closed trajectory: upper/lower paths in opposite directions | In a 4-axis job with upper and lower contours, both must traverse in the same direction (both CW or both CCW). | F |
| 589 (CNCMES) | `Errore interno: file ISO EMPTY. File %s1` / `Internal message` | ISO file is empty | The ISO file must contain at least one effective motion block. | F |
| 593 (CNCMES) | `Quota Z percorso sotto identica quota Z percorso sopra. File %s1` / `Coordinate value Z of the lower path is identical to that of the upper path.` | Lower-path Z equals upper-path Z | In a UV-taper job the Z height of the bottom contour plane must differ from the top contour plane. If they are identical, effective taper cannot be computed. | F |
| 594 (CNCMES) | `Il file %s1 non contiene nemmeno una frase con uno spostamento effettivo` / `File %s1 does not contain even a statement with an effective movement` | No effective motion in file | Every exported ISO file must contain at least one block that produces actual axis displacement. | F |
| 595 (CNCMES) | `La traiettoria, alla frase %s1, contiene spostamenti su assi ausiliari non configurati. Questi spostamenti saranno ignorati` / `Path to sentence %s1 contains movements on non-configured auxiliary axes. These movements will be ignored` | Auxiliary axis moves silently ignored | Any U/V/Z commands emitted for axes not configured in CNC.CFG are silently ignored. This is a warning rather than a fatal error; the file loads but the moves are discarded. | W |

### 1.8 Separation Cut / Contour Topology Rules (CNCMES + EASYCUT.MSG)

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 853 (CNCMES) | `Lunghezza del taglio di separazione uguale a zero` / `Length of separation cut equal to zero` | Separation cut length = 0 | When a separation cut is declared, its length must be non-zero. | F |
| 913 (CNCMES) | `Taglio di separazione troppo lungo` / `Separation cut too long` | Separation cut too long | The separation cut length must not exceed the contour size. Maximum is machine/job-specific. | F |
| 914 (CNCMES) | `Punto d'entrata non trovato` / `Entry point not found` | Entry point not found | The controller could not locate the declared entry point on the profile — the pierce point position must be on or very close to the stated entry path. | F |
| 284 (EC) | `AGIE: ausgang vom Profil fehlt` / `exit from profile missing` | Exit point missing | If a contour has a declared exit path, the exit point must be reachable from the contour. | F |
| 437 (EC) | `AGIE: STARTCON fehlt` / `STARTCON missing` | STARTCON block missing | An SBL programme must contain a STARTCON marker before the first contour block. | F |
| 439 (EC) | `AGIE: ENDCON fehlt` / `ENDCON missing` | ENDCON block missing | An SBL programme must contain an ENDCON marker after the last contour block. | F |
| 442 (EC) | `AGIE: EXITPNT fehlt` / `EXITPNT missing` | EXITPNT missing | Where an exit point is required (separation cut enabled, non-COLLAR jobs), EXITPNT must be declared. | F |
| 444 (EC) | `fehlender Startpunkt` / `Missing Startpoint` | Missing start point | A start (pierce) point must be declared for every contour. | F |
| 445 (EC) | `fehlende Kontureinfahrt` / `Missing Entrypoint` | Missing entry path | An entry path to the contour must be defined. | F |
| 446 (EC) | `fehlende Konturausfahrt` / `Missing Exitpoint` | Missing exit path | An exit path from the contour must be defined. | F |
| 452 (EC) | `COLLAR: Nur in geschlossenen Konturen` / `Only closed profiles in COLLAR` | COLLAR requires closed contour | COLLAR (no-slug) operation requires a closed contour profile. | F |
| 462 (EC) | `COLLAR: Keine Winkel` / `No tapers in collar` | COLLAR forbids taper | A COLLAR (no-slug) profile cannot be a tapered cut. | F |
| 686 (CNCMES) | `Dati colletto non coerenti, colletto non calcolato` / `Collar not calculated, collar data not coherent` | COLLAR geometry incoherent | The collar geometry data is inconsistent; collar was not computed. | F |

### 1.9 Lead-In / Lead-Out Arc Rules (ISOCO.LNG)

| Source | Original (EN from ISOCO.LNG) | Implied Rule | Sev |
|---|---|---|---|
| ISOCO | `Direction of first contour element not found!` | The lead-in direction must be determinable from the first contour element. | F |
| ISOCO | `Error calculating upper contour!` | In UV mode, the upper contour must be geometrically calculable from the lower and taper angle. | F |
| ISOCO | `Warning! ALL contours will be set to this direction!` | Contour direction is forced; CAM output should be explicit about CW/CCW to avoid silent reversal. | W |
| ISOCO | `Radius of tangential entry smaller than offset` (from CNCMESIT 91759) | The tangential lead-in arc radius must be greater than the wire offset (correction register value). | F |

### 1.10 Piece Height / Workpiece Rules

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 465 (EC) | `Werkstückhöhe nicht definiert` / `Piece height not defined` | Piece height not defined | The workpiece height (Z-span) must be declared before generating a cut. | F |
| 260 (EC) | `keine Schnitttiefe definiert` / `No depth of cut defined` | No depth of cut defined | A depth of cut must be specified for every machining operation. Equivalent to the piece height for wire EDM. | F |

### 1.11 Technology / Register Rules

| Err# (src) | Original | English | Implied Rule | Sev |
|---|---|---|---|---|
| 403 (EC) | `AGIE: adconic/on - Mode war nicht off` / `adconic/on - mode not off` | Extended Cone enable requires prior OFF | ADCONIC ON can only be issued when the mode is currently OFF; attempting a double-enable is rejected. | F |
| 404 (EC) | `AGIE: adconic/off - Mode war nicht on` / `adconic/off - mode not on` | Extended Cone disable requires prior ON | ADCONIC OFF can only be issued when mode is ON. | F |
| 406 (EC) | `minimaler Vorschub benutzt` / `minimum feedrate used` | Feed below minimum — clamped | Feedrate was below the machine minimum and was clamped. Warning only; file is accepted. | W |
| 407 (EC) | `maximaler Vorschub benutzt` / `maximum feedrate used` | Feed above maximum — clamped | Feedrate exceeded machine maximum and was clamped. Warning only. | W |
| 425 (EC) | `AGIE: AGIECUT MWT m/c genreg wert > 2 (benutzt=2)` / `AGIECUT MWT m/c genreg value > 2 (used=2)` | Generator register value capped at 2 | The generator (technology) register D-value is capped at 2 for MWT-type machines. Values above 2 are silently reduced. | W |

---

## 2. Classification Against Our Emitter / Validator

### Key:
- **(A)** = emitter already guarantees this — no validator change needed  
- **(B)** = validator should check pre-export — concrete addition required  
- **(C)** = machine-side only / not addressable by CAM output

| Err# | Rule summary | Classification | Detail / File reference |
|---|---|---|---|
| 426 | Every block has an explicit G code | **A** | `emit.ts` `gMove()` always emits G01/G02/G03; G00 for positioning emitted explicitly. |
| 427 | Only known G codes | **A** | Emitter only calls G00/G01/G02/G03 — no others possible. |
| 428 | G00 expected in approach positions | **A** | Emitter uses G00 for rapid/positioning moves, G01/G02/G03 for contour. |
| 429 | Semicolon terminator on every block | **A** | `gMove()` always appends `;`. |
| 430 | N-code on every block | **B** | Emitter does not currently assign N-sequence numbers. Validator should warn if `seqnoF` output is disabled. See `NCNC2.FMT` line `fld5$ = 'N 5.000 5.000 irs'` — N field is required. **Add to export-validation.ts**: check that the active profile has `seqnoEnabled !== false` and the sequence start/increment are finite positive integers. |
| 431/432 | Well-formed numeric values | **A** | TypeScript `toFixed()` always produces valid decimal strings. |
| 433/434 | Only valid G/M codes | **A** | Emitter only emits G01/G02/G03 for motion, M02 for end. |
| 287/288 | Sequence-number format declared | **B** | Validate that the emitter profile has `seqnoF` configured. Relevant constant: `NCNC2.FMT seqstart=1, seqincr=1`. |
| 262 | Area data consistent | **B** | **Add to export-validation.ts**: after resolving the walk, verify no zero-length segments (distance < 1e-6 mm between consecutive walk endpoints). Report as error: `"degenerate segment: length < 1 µm in block N"`. |
| 265 | Taper angle within limits (2.1°/32°) | **B (future)** | Our tool does not yet produce taper code. When it does: validate `abs(taperAngle) <= 2.1` (without toroid) or `<= 32.0` (with toroid). Source: `IPO.CFG TORO AZ1/AZ2`. |
| 266 | XY coordinates within ±350/±250 mm | **B** | **Add to export-validation.ts**: for every emitted XY endpoint in the resolved walk, check `abs(x) <= 350` and `abs(y) <= 250`. Report: `"coordinate (X=..., Y=...) exceeds machine travel X±350 Y±250 mm"`. Currently only pierce point is checked (`withinStartPointRange`); extend to all contour points. |
| 359 | Soft-limit collision at runtime | **C + partial B** | If coordinate check (266 above) passes, this becomes purely a runtime event. The soft limits match the AXIS limits in CNC.CFG. |
| 369 | Max taper exceeded at runtime | **C (future)** | Runtime companion to rule 265. |
| 371 | Short-circuit limit at runtime | **C** | Process/gap issue; not addressable in the file. |
| 416 | Arc radius > 0 | **A** | `emitArc()` throws on `radius < GEOM_EPS` (1e-6 mm). |
| 203 | Arc radius not too small | **A** | Same `GEOM_EPS` guard in `emit.ts`. |
| 201 | Arc must have I/J | **A** | `gMove()` with I/J always provided for G02/G03. |
| 202 | Arc start ≠ arc end (same point) | **B** | **Add to export-validation.ts**: for each arc in the walk, verify that the computed start and end points are not coincident (distance > 1e-6 mm). Report: `"arc has identical start and end point — will produce zero-length arc"`. Note: CIRCLE entity is split into two halves in emit.ts — that case is already safe; this check targets ARC entities traversed across 360°. |
| 443 | Profile not self-intersecting | **B** | **Add to export-validation.ts**: a simple sweep-line or segment-pair check on the polygon sampled from `sampleClosedContour()`. Report: `"contour self-intersects near (X=..., Y=...)"`. Priority: medium (rare in practice for imported DXF). |
| 448 | Closed profile required for pocket/collar | **A (partial)** | `validateToolpathExport()` already checks `resolved.kind !== 'closed'` for pocketing. COLLAR mode not yet implemented — add when it is. |
| 450 | UV top/bottom both open or both closed | **B (future)** | Not applicable until 4-axis UV output is implemented. |
| 453 | No cir-cir ISO offset | **B** | **Add to export-validation.ts**: scan the resolved walk for two consecutive arc steps (both `ARC` or arc-producing LWPOLYLINE segments) and warn: `"adjacent arc blocks without intervening line — ISO offset cannot be computed by controller"`. |
| 454 | Lin-cir-lin tangency required | **B** | **Add to export-validation.ts**: at each line→arc and arc→line transition, verify tangency: the angle between the line direction and the arc tangent at the junction must be < ~0.1° (1.745 mrad). Report: `"non-tangent arc transition at block N (deviation = X.X°)"`. |
| 456 | Line not too short | **B** | **Add to export-validation.ts**: for each LINE step, check `distance(start, end) > 1e-4` mm (0.1 µm). Report: `"degenerate line segment (length < 0.1 µm) near (X=..., Y=...)"`. |
| 592 | Arc I/J radius consistency within 0.002 mm | **A** | `emitArc()` computes I/J from `center - start`; the end is the exact arc end, so the geometry is exact. No floating-point drift beyond 1e-15 expected. However: **add to export-validation.ts** a post-emit check: for each arc block, verify `|sqrt(I²+J²) - dist(end, center)| <= 0.002 mm`. This catches DXF-imported arcs with inconsistent start/end/center data. Report: `"arc I/J radius inconsistency > 0.002 mm at block N — controller will reject file"`. |
| 582 | UV paths in same direction | **B (future)** | When 4-axis UV output is added: verify both contours traverse the same orientation. |
| 589 | ISO file not empty | **A** | emitFile returns empty string for 0 entities, which would fail the "no effective motion" check — but the caller should not reach export with an empty toolpath (UI validation upstream). |
| 593 | UV bottom-Z ≠ top-Z | **B (future)** | When UV output is added: validate `bottomZ !== topZ`. |
| 594 | At least one motion block | **B** | **Add to export-validation.ts**: after resolving, check `resolved.walk.length > 0`. Report: `"toolpath contains no motion blocks"`. |
| 595 | Aux axis moves silently ignored | **C** | Any U/V moves emitted for non-configured axes are dropped by the controller. Our emitter does not currently emit U/V. |
| 417 | Arcs only inside profile section | **A** | All G02/G03 come from the contour walk, which is between STARTCON/ENDCON in the SBL output. |
| 418 | Lead-in must be line not arc | **B** | **Add to export-validation.ts**: verify that the first entity in the lead-in path is a LINE (G01/G00), not an ARC. Report: `"lead-in segment is an arc — controller requires G01 lead-in"`. This is a priority check: arcs as approach paths are commonly produced by some CAD tools. |
| 419 | Lead-out must be line not arc | **B** | **Add to export-validation.ts**: same check for the lead-out/exit path. Report: `"lead-out segment is an arc — controller requires G01 exit"`. |
| 420 | No arcs in SC (standard cone) mode | **B (future)** | Not applicable until taper mode is implemented. |
| 421–424 | AC/SC taper arc rules | **B (future)** | Not applicable until taper mode is implemented. Mark as FUTURE for taper milestone. |
| 409 | Wire angle ≤ 2.1°/32° | **B (future)** | Taper angle limit. Not applicable to current flat-cut output. |
| 915 | Gap + taper too large at block N | **B (future)** | Will require taper angle + offset register combination check. |
| 916 | Offset too large at block N | **B** | **Add to export-validation.ts**: for arcs, check that the correction (kerf) offset does not exceed the arc radius: `radius > offset_mm`. The default kerf half-width is the pierce diameter/2. Report: `"arc radius (R=X.X mm) is smaller than the correction offset (D=X.X mm) — offset too large at block N"`. |
| 917 | Non-tangent block transitions | **B** | Same as rule 454 tangency check above. |
| 918 | Two consecutive arcs in taper — rejected | **B (future — but also flat)** | In taper mode fatal; in flat mode the controller still rejects cir-cir for ISO offset (see 453). Mark as FUTURE for taper; for flat mode implement the cir-cir adjacency check (same as 453). |
| 919 | Segments too short for arc insertion | **B** | Covered by degenerate-line check (rule 456). |
| 929 | Taper radius < offset | **B (future)** | Taper mode only. |
| 853 | Sep cut length = 0 | **B** | **Add to export-validation.ts**: when `cutType === 'parting'` or separation cut is enabled, verify `sepCutLength > 0`. Report: `"separation cut length is zero"`. |
| 913 | Sep cut too long | **B** | When separation cut is enabled, verify `sepCutLength < contourLength`. Report: `"separation cut length exceeds contour length"`. |
| 914 | Entry point not found | **A (partial)** | The pierce snap-to-POINT logic already ensures the pierce point is on or near the contour. The validator already checks `withinStartPointRange`. The ISOCO warning "entry point not found" is caught at controller load time; our geometry ensures the pierce is valid via `validatePocketPiercePoint`. |
| 284 | Exit point must be reachable | **B** | When an exit path is configured, verify it is a finite, non-zero-length path that ends on the declared exit point. |
| 437/439 | STARTCON/ENDCON present | **A** | The SBL emitter wraps every contour with STARTCON…ENDCON. Verify in emitter unit tests. |
| 442 | EXITPNT must be declared | **B** | **Add to export-validation.ts**: when cut type requires an exit point and `exitPath` is not null/empty, verify the exit step list is non-empty. |
| 444/445/446 | Start/entry/exit paths defined | **B (partial)** | Pierce point validation already exists. Entry path validation: verify `leadIn` steps are non-empty when `cutType !== 'pocketing'`. |
| 452 | COLLAR requires closed contour | **A (future)** | COLLAR not yet implemented; add check when implementing. |
| 462 | COLLAR forbids taper | **B (future)** | COLLAR + taper combination check when both are implemented. |
| 686 | COLLAR geometry incoherent | **C** | Machine-side computation; validate COLLAR prerequisites upstream. |
| 465/260 | Piece height defined and positive | **A** | `validatePieceSetup()` already checks `finitePositive(piece.height)`. |
| 403/404 | ADCONIC state transitions | **C** | Machine-mode state; not addressable from ISO file content. |
| 406/407 | Feedrate clamped | **W/C** | Machine clamps silently; no CAM action required. |
| 425 | Generator register D > 2 capped | **B** | **Add to export-validation.ts**: if a generator register D-value is set, warn if `D > 2` for MAC7-type machine. Report: `"generator register D value = X > 2; machine will clamp to 2"`. |

---

## 3. Prioritised "Add to export-validation" List

Copy-paste precise — each item is a single validation function or check block to add in `src/io/export-validation.ts`.

### Priority 1 — BLOCKS RUNS (file would be rejected by controller)

**P1-A — Coordinate travel limits (rule 266 / CNCMES 359)**
```
// In validateToolpathExport(), after resolving the walk:
for (const step of resolved.walk) {
  const pts = endpointsOf(step); // [start, end]
  for (const pt of pts) {
    if (Math.abs(pt.x) > 350) errors.push(`coordinate X=${pt.x.toFixed(3)} mm exceeds machine travel ±350 mm`);
    if (Math.abs(pt.y) > 250) errors.push(`coordinate Y=${pt.y.toFixed(3)} mm exceeds machine travel ±250 mm`);
  }
}
// Limits from CNC.CFG: AXIS MOTX 350, AXIS MOTY 250
```

**P1-B — Arc I/J radius consistency (rule 592 / CNCMES 592)**
```
// For each ARC step in the walk:
const iArr = center.x - start.x, jArr = center.y - start.y;
const rStart = Math.hypot(iArr, jArr);
const rEnd   = Math.hypot(center.x - end.x, center.y - end.y);
if (Math.abs(rStart - rEnd) > 0.002) {
  errors.push(`arc radius inconsistency > 0.002 mm (rStart=${rStart.toFixed(4)}, rEnd=${rEnd.toFixed(4)}) — controller will reject block N`);
}
```

**P1-C — Lead-in must be line, not arc (rule 418 / EASYCUT 418)**
```
// In validateToolpathExport(), check the leadIn step list:
if (leadInSteps.length > 0 && leadInSteps[0].entity.type !== 'LINE') {
  errors.push('lead-in segment is an arc (G02/G03) — controller requires G01 lead-in; use a straight approach line');
}
```

**P1-D — Lead-out must be line, not arc (rule 419 / EASYCUT 419)**
```
// Same check for exitSteps:
if (exitSteps.length > 0 && exitSteps[exitSteps.length - 1].entity.type !== 'LINE') {
  errors.push('lead-out segment is an arc (G02/G03) — controller requires G01 exit; use a straight exit line');
}
```

**P1-E — At least one effective motion block (rule 594 / CNCMES 594)**
```
if (resolved.walk.length === 0) {
  errors.push('toolpath contains no motion blocks — ISO file would be empty');
}
```

**P1-F — Arc start ≠ arc end (rule 202 / EASYCUT 202)**
```
// For each ARC step:
if (distance(arcStart, arcEnd) < 1e-6) {
  errors.push(`arc has coincident start and end point near (${arcStart.x.toFixed(3)}, ${arcStart.y.toFixed(3)}) — will produce zero-length arc`);
}
```

### Priority 2 — GEOMETRY WARNINGS (file may load but produce wrong cuts or warnings)

**P2-A — Adjacent arcs without intervening line (rules 453, 918 / EASYCUT 453, CNCMES 918)**
```
// Scan resolved.walk for consecutive arc steps:
for (let i = 0; i < resolved.walk.length - 1; i++) {
  const a = resolved.walk[i], b = resolved.walk[i + 1];
  if (isArcStep(a) && isArcStep(b)) {
    errors.push(`adjacent arc blocks at steps ${i} and ${i + 1} without intervening line — controller cannot compute ISO offset (error 453) and will reject in taper mode (error 918)`);
  }
}
```

**P2-B — Non-tangent arc transitions (rules 454, 917)**
```
// At each LINE→ARC and ARC→LINE junction in resolved.walk:
// Compute the outgoing direction of the first element and the incoming
// direction of the next, compare angles.
const angleDiff = Math.abs(outDir - inDir); // radians, normalised 0..π
if (angleDiff > 0.00175) { // ~0.1°
  errors.push(`non-tangent transition at step ${i}→${i+1} (deviation=${(angleDiff * 180 / Math.PI).toFixed(2)}°) — controller may reject with error 917`);
}
```

**P2-C — Arc radius smaller than offset/kerf (rule 916 / CNCMES 916)**
```
// For each ARC step, given kerfRadius = toolpath.cut.kerfHalfWidth:
if (arcRadius < kerfRadius) {
  errors.push(`arc radius ${arcRadius.toFixed(3)} mm is smaller than the wire offset ${kerfRadius.toFixed(3)} mm — controller will reject with offset-too-large error (916)`);
}
```

**P2-D — Degenerate segments (rules 456, 919)**
```
// For each LINE step:
if (distance(start, end) < 1e-4) {
  errors.push(`degenerate line segment (length < 0.1 µm) near (${start.x.toFixed(4)}, ${start.y.toFixed(4)}) — may cause controller geometry error`);
}
```

**P2-E — Separation cut length sanity (rules 853, 913 / CNCMES 853, 913)**
```
// When separation cut is enabled (cutType === 'parting' or sepCutEnabled):
if (sepCutLength <= 0) errors.push('separation cut length is zero (error 853)');
if (sepCutLength >= contourLength) errors.push('separation cut length exceeds contour length (error 913)');
```

### Priority 3 — WARNINGS / FUTURE (taper not yet implemented)

**P3-A — N-sequence number field enabled (rules 287, 430)**  
Verify in profile validation that `seqnoEnabled` is true and `seqIncr > 0`. Source: `NCNC2.FMT seqstart=1, seqincr=1`.

**P3-B — Generator register D ≤ 2 (rule 425)**  
When the REGS/GENREG D value is set, warn if `D > 2` for MAC7 machines.

**P3-C — FUTURE: Taper angle limits (rules 265, 409, 8, 369, 915, 929)**  
When UV/taper output is implemented:  
- Standard cone (no toroid): `|taperAngle| <= 2.1°`  
- With toroid: `|taperAngle| <= 32.0°`  
Source: `IPO.CFG TORO AZ1 2.1 / AZ2 32.0`

**P3-D — FUTURE: UV topology rules (rules 450, 582, 593)**  
When UV output is implemented: top/bottom both open or closed, same direction, different Z heights.

**P3-E — FUTURE: AC arc > 180° (rule 422)**  
When Extended Cone mode is implemented, split arcs > 180° into two halves at the halfway point.

**P3-F — FUTURE: Lin-arc-lin in Extended Cone (rule 424)**  
When Extended Cone is implemented, ensure no consecutive arcs without a line between them.

**P3-G — FUTURE: COLLAR constraints (rules 452, 462, 686)**  
COLLAR requires closed contour and no taper.

---

## 4. Rule Count Summary

| Category | Rules catalogued | Emitter guarantees (A) | Validator additions (B) | Machine-side only (C) |
|---|---|---|---|---|
| ISO syntax (426–434, 287–288) | 11 | 9 | 2 | 0 |
| Geometry / area (262, 265, 266, 203, 201, 202, 416, 443, 448, 450, 453, 454, 456) | 13 | 4 | 6 | 0 (3 future) |
| Taper / 4-axis (411–424, 409, 915–919, 929, 8) | 16 | 0 | 2 (14 future) | 0 |
| Axis / soft limits (359, 300–309, 371, 369) | 5 | 0 | 1 | 4 (runtime) |
| Arc consistency (592) | 1 | 0 | 1 | 0 |
| Path topology (582, 589, 593, 594, 595) | 5 | 1 | 2 | 1 (2 future) |
| Separation cut / contour (853, 913, 914, 284, 437–442, 444–446, 452, 462, 686) | 13 | 4 | 7 | 1 (1 future) |
| Lead-in/out (418, 419, ISOCO, 91759) | 4 | 0 | 4 | 0 |
| Technology / registers (403, 404, 406, 407, 425) | 5 | 0 | 1 | 4 |
| Piece height (465, 260) | 2 | 2 | 0 | 0 |
| **TOTAL** | **75** | **20** | **26 (14 future)** | **10** |

**Immediately actionable validator additions (non-future B items): 12**  
P1: A, B, C, D, E, F (6 block-run checks)  
P2: A, B, C, D, E (5 geometry warnings)  
P3: A, B (2 minor warnings)

---

## 5. Source File Notes

- `EASYCUT.MSG` (German): errors 001–699, 969–999. The English copy (`EASYCUT_EN.MSG`, now in `reference/dump-extracts/easycut-msg/`) uses "BACKPLOT:" prefix for errors 426–434 rather than "ISOEDITOR:". Both labels refer to the same validation pass.
- `CNCMES.LNG` / `CNCMESIT.LNG`: compiled binary; strings extracted with `strings(1)`. Messages 240–255, 300–309, 318–352 are internal IPC codes, not user-visible. Key geometry errors: 359, 364, 369, 371, 582, 592, 593, 594, 595, 711, 712, 713, 853, 913–929.
- `CNCMESUK.LNG`: English strings confirm Italian translations. Messages with "Internal message" in the UK file are OS/2 IPC internals.
- `ISOCO.LNG`: compiled ISO converter dialog strings. Key phrase: "Radius of tangential entry smaller than offset" (CNCMESIT 91759) — this is a unique entry-arc constraint.
- `SBLDLG.LNG`: SBL job dialog. No new validation rules; confirms field names (`Altezza del Pezzo`, `Gioco`, `Entrata`, etc.) map to our `PieceSetup` fields.
- `IPO.CFG` line 46–47: `TORO, AZ1, 2.1` and `TORO, AZ2, 32.0` — definitive taper angle limits.
- `CNC.CFG` line 57–58: `AXIS MOTX … 350` and `AXIS MOTY … 250` — definitive XY travel limits.
