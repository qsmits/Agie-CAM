# Separation cut (ID_SEPCUT) — controller execution model

Researched 2026-06-10 from EASYCUT message catalogs (DE/IT), JESCRIPT.SBH,
the 47-file SBL corpus, and the JOB queue format.

## How the controller runs a tabbed cut

1. The ISO contains the **complete** contour geometry — never truncated at the
   tab. All 35 corpus jobs with non-zero sepcut pair with full-geometry ISOs
   (single M02, no M00/M01 anywhere in the corpus). `ID_SEPCUT` (WORK attribute,
   mm) tells the controller how far before the contour end to stop the main cut.
2. At that point the controller enters the **AESF state ("Ausfallteil
   befestigen" / secure the slug)**. Behavior is a MACHINE CONFIGURATION mode,
   not an SBL attribute:
   - **Stop (8018)** — halt; operator secures slug, presses START; controller
     resumes via SCRC ("start separation cut — resume") and cuts the tab.
   - **AutoFix (8019)** — auto-bonds the slug (distance < 0.38 mm) and runs on
     unattended.
   - **Slug/short-circuit (8020)** — short-circuit sensing near the tab,
     configurable distances. Timer auto-resume (8057, default 60 s) exists.
3. After separation, the **AESR state ("remove the slug")** — also
   configurable Stop/Spindle.
4. The separation cut is the tail of the SAME WORK execution — it is NOT a
   separate job-queue step (no SepCut S-record type in the JOB format).

## CAM-side requirements

- **Exit point (error 442) applies to OPEN contours only.** Open-contour jobs
  with sepcut carry a second start point at the far end (STRIP.SBL: sepcut
  100/40 mm, stp2 at X=300). CLOSED single-stp jobs carry sepcut with NO exit
  point — corpus-verified: 1224876.SBL (c_punch, sepcut 1.0, single stp1) and
  24302601.SBL (c_die, standard cycle, sepcut 2.0, single stp1). The
  separation cut on a closed contour is simply the tail of the loop back to
  the start.
- **Pocketing cycles (c_pocketing1/2) never carry sepcut in the corpus.**
  Export validation A10 blocks pocket + sepCut > 0. A die cut WITH a tab is
  corpus-expressed as a STANDARD-cycle closed cut (24302601.SBL) — a cut type
  our tool now emits as the 'closed_contour' cut type (standard cycle,
  die/punch/left/right comp, tab support — added 2026-06-10).
- Related attribute: `ID_CLEARANCETRENN` (37) — Z clearance during the
  separation cut (we do not emit it; corpus defaults apply).
- Corpus sepcut values: closed contours 0.3–2.0 mm typical; large values
  (25–150 mm) appear on open strip contours where sepcut means "leave this
  much uncut".

## ID_WORKCOND

`ID_WORKCOND` (attribute 503) appears on all non-pocket WORK objects (open contour,
non-collar, closed-contour standard cycle).  Corpus examination finds **no derivable
rule** linking its value to cycle type or compensation side:

- Open contour: `226805.SBL` → `"1"`,  `STEUN.SBL` / `0224888.SBL` → `"2"`
- Non-collar:   `STEUN.SBL` → `"2"`,   `24302601.SBL` → `"1"`  (both appear)
- Closed standard cycle: `24302601.SBL` (c_die) → `"1"`,  `1224876.SBL` (c_punch) → `"2"`

The value appears to be a **per-job operator or technology setting**, not a
cycle-derived constant.  The CAM tool emits `"2"` for non-collar and `"1"` for
all other non-pocket cycles as deterministic stand-ins pending machine observation.
Observe what value the controller's job editor shows or accepts for each cycle type
on the real machine before treating these defaults as correct.

## Operator guidance (first machine tests)

- Verify which AESF mode the controller is configured for BEFORE relying on
  the pause — a previous owner may have set AutoFix.
- Tab everything until slug behavior in the tank is understood; back the lower
  nozzle off before separation on drop cuts.
