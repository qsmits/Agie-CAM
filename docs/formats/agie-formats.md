# Agie Easycut / AgieVision Format Notes

This document captures the file-format evidence used by Agie Processor. It is
intended to be the working reverse-engineering spec, not just a historical note.

## Source Material

The machine hard-disk image is:

```text
/Volumes/1TB SSD/agie691.315.dump
```

The image is an MBR disk. `file` identifies:

- partition 1: type `0x06`, active, FAT16, start sector `63`, `2056257` sectors
- partition 2: type `0x05`, extended, start sector `2056320`, `15377040` sectors

The useful AGIE/CUT data is in the first logical FAT16 partition inside the
extended partition. The first logical data partition starts at absolute sector
`2056383`. Important paths found there:

- `/EASYCUT/DD/MACHINES/NCNC2.FMT`
- `/VMI_DATA/CUT/SCRIPT/JESCRIPT.SBH`
- `/VMI_DATA/CUT/TECHDB/MACHINES.INI`
- `/VMI_DATA/CUT/ISO_FILE/`
- `/VMI_DATA/CUT/JOB_FILE/`
- `/VMI_DATA/CUT/J00_FILE/`

The repository reference files were checked byte-for-byte against the dump:

| Dump path | Repository copy | Status |
| --- | --- | --- |
| `/EASYCUT/DD/MACHINES/NCNC2.FMT` | `reference/NCNC2.FMT` | exact match |
| `/VMI_DATA/CUT/SCRIPT/JESCRIPT.SBH` | `reference/JESCRIPT.SBH` | exact match |
| `/VMI_DATA/CUT/ISO_FILE/ISOAK600.ISO` | `reference/sample-machine-ISOAK600.iso` | exact match |
| `/VMI_DATA/CUT/ISO_FILE/CUTTEST.ISO` | `reference/sample-machine-CUTTEST.iso` | exact match |

The simple FAT walker used during investigation counted 256 `.ISO` files in
`/VMI_DATA/CUT/ISO_FILE/`. An earlier note said 257; treat that as unresolved
until a mounted-volume directory listing confirms the exact count.

## ISO Geometry Files

Primary source: `reference/NCNC2.FMT`.

`NCNC2.FMT` is the Easycut / Agiecut Evolution NC format description. The parts
that matter for generated `.ISO` geometry are:

| Meaning | Evidence in `NCNC2.FMT` | Processor behavior |
| --- | --- | --- |
| geometry file extension | `DGeo_ext$ = 'ISO'` | emits `.iso` |
| script file extension | `DScript_ext$ = 'SBL'` | emits `.SBL` companion |
| sequence field | `fld5$ = 'N   5.000  5.000 irs'`, `seqnoF = 5` | emits numbered `N...` lines |
| G field | `fld10$ = 'G   2.000  2.000 irs'`, `gF = 10`, `arcF = 10` | emits `G00/G01/G02/G03` |
| XY fields | `fld12$ = 'X  m6p655...'`, `fld13$ = 'Y  m6p655...'` | emits X/Y axes |
| IJ fields | `fld15$ = 'I  m6p655...'`, `fld16$ = 'J  m6p655...'` | emits arc center offsets |
| Z support | `fld19$ = 'Z  m6p655...'`, `zF = 19` | not currently emitted |
| auxiliary G/XYZ/IJZ | `auxGF`, `auxXF`, `auxYF`, `auxiF`, `auxjF`, `auxzF` | not currently emitted |
| semicolon terminator | `fld34$ = ';                irs'` | emits `;` terminators |
| feed move | `outfedpnt1$ == '...gF,1;xV;yV...'` | `G01 X... Y...` |
| first contour point | `spare11$ == '...gF,0;t_xV;t_yV...'`, `spare12$ = '...gF,90...'` | emits `G90`, then `G00` to start |
| clockwise arc | `arcclwC = 2` | `G02` |
| counter-clockwise arc | `arccclwC = 3` | `G03` |
| arc center | `outcirpnt1$ == 't_arcC;xV;yV;cenijV...'` | I/J are center relative to arc start |
| program end | `endcon1$ == 't_fld,mF,2;t,34;build'` | `M02` |

There are two observed ISO styles:

- `dxf2gcode` style used by `reference/testprogramma.iso`: leading blank line,
  N numbers starting at `N5`, step `2`, aligned six-decimal coordinates, and
  line terminator `"; \n"`.
- Esprit / machine style used by `reference/sample-machine-ISOAK600.iso`:
  optional `( WORK.ISO )` header, zero-padded `N0001` sequence, compact trimmed
  coordinates, and line terminator `" ;\n"`.

`reference/sample-machine-CUTTEST.iso` also proves the controller accepts
relative mode (`G91`) and omitted unchanged axes. Agie Processor intentionally
does not emit that style; it emits absolute XY geometry.

Known gaps for safety:

- The app does not currently validate DXF units before emitting machine units.
- The app does not currently block very large coordinates even though the
  original design spec called for a hard gate.
- The app does not emit Z or auxiliary G-code fields.

## JEScript / SBL Job Scripts

Primary sources:

- `reference/JESCRIPT.SBH`
- `reference/sample-script-*.SBL`
- `test-entper/ETEST.SBL`

`JESCRIPT.SBH` declares the controller calls used by scripts:

| Function | Backing module | Purpose |
| --- | --- | --- |
| `JE_OpenPiece` | `\ncnc\vmi\objc\jobed.app` | open a piece/job |
| `JE_GenerateCuts` | `\ncnc\vmi\objc\jobed.app` | generate/delete cuts |
| `JE_ClosePiece` | `\ncnc\vmi\objc\jobed.app` | close/save piece |
| `JE_AttribObject` | `\ncnc\vmi\objc\jobed.app` | set/get attributes |
| `JE_GetGeoFile` | `\ncnc\vmi\objc\jobed.app` | geometry file lookup |
| `GetValue` | `\ncnc\vmi\objc\newconf.app` | configuration lookup |
| `GetValueAxis` | `\ncnc\vmi\objc\msesutil.dll` | axis configuration |

Important object constants:

| Constant | Value | Meaning |
| --- | ---: | --- |
| `PIECE` | `1` | piece-level object |
| `WORK` | `4` | cut/work object |
| `GROUP` | `7` | work group |
| `STARTPOINT` | `8` | start-point object |

Important attribute IDs used by the emitter:

| Constant | Value | Meaning |
| --- | ---: | --- |
| `ID_NOMEOBJ` | `2` | piece name |
| `ID_PUNCH` | `3` | punch/die/side constant |
| `ID_MATERIAL` | `4` | material code |
| `ID_HEIGHT` | `5` | workpiece/cut height |
| `ID_THREAD` | `6` | wire/thread |
| `ID_QUALITY` | `7` | quality object/name |
| `ID_POSX`, `ID_POSY`, `ID_POSZ` | `9`, `10`, `34` | object position |
| `ID_GEOMETRY` | `11` | geometry file reference |
| `ID_ENTRYMODE`, `ID_EXITMODE` | `14`, `27` | entry/exit mode |
| `ID_SEPCUT`, `ID_REVCUT` | `19`, `20` | cut sequencing flags |
| `ID_DIAMETER` | `21` | starter-hole diameter |
| `ID_STPENTRY`, `ID_STPEXIT` | `23`, `24` | entry/exit startpoint |
| `ID_STPOPEN`, `ID_STPOPEX` | `25`, `26` | startpoint modes |
| `ID_COMMPOINTENTRY`, `ID_COMMPOINTEXIT` | `38`, `39` | common-point settings |
| `ID_PRIORITY` | `40` | work ordering |
| `ID_VALSECP`, `ID_VALRETP` | `62`, `63` | guide clearance/retract |
| `ID_RADIUSMINLA` | `75` | min-radius-last-pass flag |
| `ID_WORKCOND` | `503` | work condition |

Selected value constants:

| Constant | Value |
| --- | --- |
| `c_entlib` | `"1"` |
| `c_entper` | `"2"` |
| `c_enttan` | `"3"` |
| `c_work` | `"4"` |
| `c_punch` | `"F"` |
| `c_die` | `"T"` |
| `c_left` | `"T"` |
| `c_right` | `"F"` |
| `c_open` | `"T"` |
| `c_pocketing` | `"16"` |
| `c_pocketing1` | `"16"` |
| `c_pocketing2` | `"32"` |

Note the awkward overlap: `c_left` and `c_open` both have value `"T"`, while
`c_right` and `c_punch` both have value `"F"`. The symbolic name matters for
humans reading the generated script, but the controller receives the string.

Observed sample script shape:

```basic
'$Include "jescript.sbh"

sub SetOrigin
   ok=JE_AttribObject(PIECE,SETATTR,je_piece,NULL,NULL,NULL,ID_HEIGHT,"...",je_dim)
   ...
   ok=JE_GenerateAttrib(c_tecauto,c_tecauto_t)
   ok=JE_GenerateAttrib(c_tecassign,c_tecass_fi)
   ok=JE_GenerateAttrib(c_tecalert,c_tecalert_sea)
end sub

sub Sub1
   ok=JE_Create(GROUP,je_piece,"...",NULL)
   ok=JE_Create(WORK,je_piece,"...","...")
   ok=JE_AttribObject(WORK,SETATTR,je_piece,"...","...",NULL,ID_GEOMETRY,"AGIE.USING_....ISO",je_dim)
   ...
   ok=JE_GenerateCuts(WORK,je_piece,"...","...",ASDELETE,NULL)
   ok=JE_GenerateCuts(WORK,je_piece,"...","...",ASAGIE,NULL)
end sub

sub main
 ok=JE_Initiate
 if (ok=0) then
   SetOrigin
   Sub1
   ok=JE_AttribObject(PIECE,SETATTR,je_piece,je_grp,NULL,NULL,ID_STATEGY,"EW",je_dim)
   ok=JE_ClosePiece(je_piece)
 else
   stop
 end if
end sub
```

Current Agie Processor mismatch:

- `src/sbl/emit.ts` emits `SetOrigin` and `SubN`, but no `sub main`,
  `JE_Initiate`, strategy assignment, or `JE_ClosePiece`.
- Sample scripts often set `JE_GenerateAttrib(...)` inside `SetOrigin`.
- Sample scripts include `ID_SORTOF` for pocket groups/works. The current
  emitter only uses a comment label for pocket/open contour.
- `ID_WORKCOND` is hardcoded to `"1"` by the current emitter, while samples
  show other values such as `"2"`.
- Open contours can have distinct entry and exit start points. Current emitter
  uses the same coordinates by default.

These are high-priority documentation-backed implementation follow-ups.

### Start Point / Entry Limits

Primary source: `/NCNC/VMI/OBJC/INI/JOBED_.INI` from the machine dump.

`JOBED_.INI` is another OS/2 profile database. It defines the job editor's
schema defaults and limits for start points and entry settings:

| Section | Key | Value | Interpretation |
| --- | --- | ---: | --- |
| `[StartPoint_config]` | `DMINPosizioneX`, `DMAXPosizioneX` | `-9999.9999`, `+9999.9999` | start-point X coordinate range |
| `[StartPoint_config]` | `DMINPosizioneY`, `DMAXPosizioneY` | `-9999.9999`, `+9999.9999` | start-point Y coordinate range |
| `[StartPoint_config]` | `DMINPosizioneZ`, `DMAXPosizioneZ` | `-9999.9999`, `+9999.9999` | start-point Z coordinate range |
| `[StartPoint_config]` | `DMINDiametro`, `DMAXDiametro` | `0`, `100` | start-hole diameter range |
| `[StartPoint_config]` | `DDEFDiametro`, `DAGIEDiametro` | `5.25`, `2` | default / AGIE default start-hole diameter |
| `[Ent_config]` | `DMINPtEntrata`, `DMAXPtEntrata` | `0`, `99999` | entry point index/selector range |
| `[Ent_config]` | `DDEFPtEntrata` | `0` | default entry point selector |
| `[Ent_config]` | `DDEFPC`, `DAGIEPC` | `0.0`, `3.0` | entry common-point distance defaults |
| `[Ent_config]` | `DDEFPCE`, `DAGIEPCE` | `3.0`, `3.0` | exit common-point distance defaults |

This evidence does **not** show a tight machine-level minimum or maximum
distance from a drilled pierce/start hole to the contour. The editor allows
very broad start-point coordinates, while the observed SBL scripts use
`ID_COMMPOINTENTRY` values of `0`, `0.0`, or `3.0`. Treat `3.0 mm` as an
observed controller/editor default for the common-point entry/exit setting, not
as proof of a required pierce-hole offset.

For exporter safety, do not invent a hidden maximum pierce offset from this
data. Prefer explicit geometry checks instead: the start hole should be finite,
inside the intended scrap/slug region for pocket cuts, outside/on a valid entry
region for open/external cuts, and not coincident with the contour unless that
is intentionally the chain start.

## MACHINES.INI Technology Database

Primary source: `/VMI_DATA/CUT/TECHDB/MACHINES.INI`.

`MACHINES.INI` is not a text INI. It is an OS/2 profile database. Evidence:

- Binary starts with signature `0xffffffff`.
- It contains linked application/section records and linked key records.
- Controller binaries expose `Profile`, `HINI`, `GetValue`, and `SetValue`
  strings/symbols.
- `NEWCONF.APP` is the backing module for the `GetValue` function declared in
  `JESCRIPT.SBH`.

Use the decoder:

```sh
node scripts/decode-os2-profile.mjs /path/to/MACHINES.INI
```

### OS/2 Profile Record Layout

The following layout is sufficient for `MACHINES.INI`:

```text
file header
  u32  signature        0xffffffff
  u32  firstAppOffset
  u32  declaredSize

application record
  +0   u32  nextAppOffset
  +4   u32  firstKeyOffset
  +12  u16  nameLength, including NUL
  +16  u32  nameOffset

key record
  +0   u32  nextKeyOffset
  +8   u16  keyNameLength, including NUL
  +12  u32  keyNameOffset
  +16  u16  valueLength, including NUL for strings
  +20  u32  valueOffset
```

All strings observed here are single-byte strings. The machine appears to use
code page 850-ish text for localized German strings; keep raw `latin1` if exact
round-tripping matters.

### Decoded Sections

`PM_INFO`

| Key | Value |
| --- | --- |
| `Version` | `2.1` |

`[DefVal]`

| Key | Meaning | Values |
| --- | --- | --- |
| `MAT` | workpiece material codes | `0001 0011 0021 0031 0041 0051 0061 0071` |
| `MAF` | wire/thread material codes | `0000 0010 0020 0030 0040 0050 0060 0070` |
| `DIF` | wire diameters | `300-4 500-4 700-4 100-3 150-3 200-3 250-3 300-3 330-3` |
| `HEI` | heights | `100-2 ... 400-0` |
| `RUG` | roughness values | `100-3 ... 500-2` |
| `TOL` | tolerance values | `100-2 ... 500-1` |
| `TOE` | edge tolerance values | `400-2 ... 100-2` |
| `toe` | alternate edge tolerance table | `200-2 ... 500-0` |

The numeric format `NNN-E` appears to mean `NNN * 10^-E`. Examples:

- `250-3` -> `0.250`
- `300-4` -> `0.0300`
- `100-2` -> `1.00`
- `400-0` -> `400`

This interpretation is supported by `[Format]` and `[Units]`.

`[Format]`

| Key | Value | Interpretation |
| --- | --- | --- |
| `DIF` | `M 2 0 I 4 0` | metric/inch formatting for diameter |
| `HEI` | `M 0 0 I 2 0` | metric/inch formatting for height |
| `RUG` | `U 2 0 u 2 3` | micrometer/micro-inch-ish formatting |
| `TOL` | `U 1 0 m 2 0` | tolerance formatting |
| `TOE` | `U 1 0 m 2 0` | edge tolerance formatting |

`[Units]`

| Key | Unit |
| --- | --- |
| `M` | `mm` |
| `U` | `um` |
| `I` | `inch` |
| `m` | `minch` |
| `u` | `uinch` |

Workpiece materials:

| Code | English | German | French | Italian |
| --- | --- | --- | --- | --- |
| `0001` | Cold die Steel | Kaltarb.st. X155Cr V Mo121 | Ac. a froid X155Cr V Mo121 | Acc.lav.f. X155Cr V Mo121 |
| `0011` | Electrolytic Cu | Elektrolyt-Kupfer | Cu electrol. | Rame Elettrolitico |
| `0021` | Graphite <10 | Graphit <10 | Graphite <10 | Grafite <10 |
| `0031` | Tung.carbide 85 WC\15Co | Hartmetall 85 WC\15Co | Carb.tungstene 85 WC\15Co | Carb.tungsteno 85 WC\15Co |
| `0041` | Aluminum | Aluminium | Aluminium | Alluminio |
| `0051` | Brass | Messing | Laiton | Ottone |
| `0061` | Sialon | Sialon | Sialon | Sialon |
| `0071` | PKD | PKD | PKD | PKD |

Wire/thread materials:

| Code | English name |
| --- | --- |
| `0000` | Cobra Cut A |
| `0010` | Cobra Cut D |
| `0020` | Berco Cut |
| `0030` | Cobra Cut S |
| `0040` | Tungsten |
| `0050` | Molybden |
| `0060` | CCW |
| `0070` | SP Wire |

Abbreviations:

| Code | Abbrev |
| --- | --- |
| `0000` | CCA |
| `0010` | CCD |
| `0020` | BC |
| `0030` | CCS |
| `0040` | W |
| `0050` | Mo |
| `0060` | CCW |
| `0070` | SPW |
| `0001` | Fe |
| `0011` | Cu |
| `0021` | Gr10 |
| `0031` | HM |
| `0041` | Al |
| `0051` | CuZu |
| `0061` | Sial |
| `0071` | PKD |

Other decoded sections:

- `[Material]`: repeats `MAT` and `MAF` code lists.
- `[Machine]`: maps `x123 -> AE`, `x111 -> AM`.
- `[Groups]`: maps `0123 -> x123`, `0111 -> x111`.
- `[Components]`: inverse of `[Groups]`.
- `[PolygRUG]`: roughness interpolation points (`pos`, `val`).
- `[Comment]`: `version = 1.3`, `creator = Lars Olsson 1.2.96`.

## Code Locations In The Dump

Strings/symbols suggest these files are worth deeper inspection:

| File | Why it matters |
| --- | --- |
| `/NCNC/VMI/OBJC/NEWCONF.APP` | backs `GetValue`/`SetValue`; uses OS/2 profile APIs |
| `/NCNC/VMI/OBJC/TECHDL.DLL` | contains technology database vocabulary and `TechnoManager` symbols |
| `/NCNC/VMI/OBJC/JOBED.APP` | backs `JE_AttribObject`, `JE_GenerateCuts`, `JE_ClosePiece` |
| `/NCNC/VMI/OBJC/SBL.DLL` | likely SBL execution/runtime support |
| `/NCNC/VMI/EXEC/SBLCNC.EXE` | SBL/CNC bridge |
| `/NCNC/VMI/EXEC/SBLVMI.EXE` | SBL/VMI bridge |
| `/NCNC/VMI/OBJC/VFS.DLL` | contains `AGIE.USING` and file-system mapping strings |
| `/NCNC/VMI/OBJC/TECHAP.APP` | technology application UI |

The current documentation is based on string/symbol evidence and observed file
contents. Full disassembly may refine meanings such as `ID_WORKCOND`, pass
strategy fields, and `ID_SORTOF`, but is not required for decoding
`MACHINES.INI`.
