# SBL quality parameter string — what we know

The 6-field string passed to `JE_CreateQuality` (e.g. `"0.04,1.50,1.00,F,F,F"`),
researched 2026-06-10 from the machine HD dump + 47-file SBL corpus.

| Pos | Our name | Meaning | Corpus values | Confidence |
|---|---|---|---|---|
| 1 | roughness | Ra target (µm) → AGIEDB `RUG` axis search key | 0.04, 0.45, 0.70, 1.80, 2.30, 3.00 | HIGH |
| 2 | allowance | dimensional tolerance (µm) → AGIEDB `TOL` axis | 1.50 (98% of files), 12.50 (Ra07 only) | HIGH |
| 3 | sequencing | unknown — possibly cut-sequencing mode selector | 1.00 (standard), 5.00 (Ra07 only) | LOW |
| 4–6 | flagA/B/C | unknown | always `F` | NONE |

- No SBH header, EASYCUT_EN.MSG string, or USERTECH.TEK entry names positions 3–6.
  Resolving them needs a live machine test or Agie EasyCut documentation.
- `F,F,F` is the machine-safe value for the flags (universal in corpus).
- Roughness 0.04 µm (our QN1/Contour presets, also in 7 corpus files) is below the
  BCA25 tech-DB minimum of 0.20 µm; the controller resolves it to the closest DB
  entry or alerts (`c_tecalert_sea`). Not a bug — corpus practice.

## Multi-pass quality: how the controller actually works

- **The SBL quality string is identical for every pass** in all 47 corpus files —
  zero cases of per-pass roughness/allowance differences in the script. Two files
  (`N358T.SBL`, `3800.SBL`) even reuse the rough pass's quality object by bare name
  (`ID_QUALITY,"Ra07"`) for the finish pass.
- The quality string is a **search key** into AGIEDB. The selected tech record
  (e.g. `estbca25nnn080c070030`) already contains per-pass spark parameters in its
  `tc00` (main) / `tc01` (trim 1) / `tc02` (trim 2) sections — e.g. Ra 0.70 bca25:
  Ofs 246 µm → 146 µm → 136 µm with mode 10000 → 10002.
- `SetOrigin`'s `c_tecauto` / `c_tecassign=c_tecass_fi` / `c_tecalert=c_tecalert_sea`
  attributes enable that automatic DB lookup (JESCRIPT.SBH:248–258).
- Conclusion: our single-quality-preset-per-toolpath model **matches machine
  reality exactly**. Per-pass differentiation happens inside the tech record, not
  in the CAM output. The SORTOF c_pocketing1/c_pocketing2 split only tells the
  controller which pass geometry is which.

## Pass count resolution (Model B)

**Established machine fact (2026-06-10, high confidence):** on this controller,
multi-pass execution is **internal**. The SBL emits **ONE WORK per physical
contour**; the EasyCut job compiler (`JE_GenerateCuts ASAGIE`) looks up the tech
record matched by the quality string (Ra/tolerance) and writes Main/Trim1/Trim2…
S-records into the JOB queue from the record's `AmountOfTrim`.

### Evidence chain

| Corpus file | Observation |
|---|---|
| `215517.SBL` | ONE non-collar WORK, `QN1` Ra 0.04, `REVCUT T`, `sepcut 0.5` |
| `JOBRWIN4.JOB` (paired) | TWO S-records: Main tech 245 + Trim1 tech 155 |
| 47-file SBL census | ZERO standard-cycle (non-pocket) jobs with duplicate WORKs over the same geometry |
| `ID_ASWITHOUT=74` | `'numero passate senza inversine'` — a tech-DB field, not a CAM parameter the SBL sets |

**Pocket exception:** pocketing always emits exactly **two** WORKs:
`c_pocketing1` (rough) + `c_pocketing2` (finish). The corpus has zero
single-WORK pockets and zero pockets with more than two WORKs. Even the finish
WORK's trims come from its tech record.

### Consequence for CAM output

The `passes: number` field on `CutSetup` is **deprecated**. Emission in
`buildFiles` ignores it:

- Standard cycles (`open_contour`, `closed_contour`, `non_collar_contour`):
  always emit **1 WORK** per toolpath.
- `pocketing`: always emit **2 WORKs** (rough + finish pair).

Stored `passes` values from older project files are loaded without error but
trigger a migration warning to inform the operator.
