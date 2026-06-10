import JSZip from 'jszip';
import { allocateFilenames, sanitizeFilenameStem } from '../gcode/filename';
import { emitMoves, emitFile } from '../gcode/emit';
import { getProfileStrict } from '../gcode/profile';
import { emitSbl } from '../sbl/emit';
import { emitMpf, emitNcl, emitSbr } from '../sbl/bundle';
import { generatePierceSheet, type PierceEntry } from './pierce-sheet';
import type { SblJob, PieceSetup } from '../sbl/types';
import { validatePieceSetup, validateToolpathExport, validateCrossToolpaths, validateToolpathStartOverride, type ExportValidationError, type ExportValidationWarning } from './export-validation';
import type { Toolpath } from '../stores/toolpaths.svelte';
import { toolpathsStore } from '../stores/toolpaths.svelte';
import { documentStore } from '../stores/document.svelte';
import { pieceStore } from '../stores/piece.svelte';
import { resolvedWalkOrientation } from '../chain/orientation';
import type { ResolvedToolpath } from '../chain/resolve';
import type { DxfDocument } from '../dxf/types';
import { resolvePiercePoint } from '../chain/pierce';

export type ExportResult =
  | { kind: 'success'; count: number; warnings?: ExportValidationWarning[] }
  | { kind: 'no-toolpaths' }
  | { kind: 'invalid'; errors: ExportValidationError[] };

export type BuildFilesContext = {
  /** The loaded DXF document (provides filename for output naming). */
  doc: DxfDocument | null;
  /** Piece / machine setup used for SBL generation and validation. */
  piece: PieceSetup;
  /** Resolve a toolpath to a walk.  Defaults to toolpathsStore.resolveFull. */
  resolveToolpathFn?: (t: Toolpath) => ResolvedToolpath;
};

/**
 * Build the complete export file map for a list of toolpaths.
 *
 * Exported so that unit and integration tests can call it directly without
 * going through the Svelte store layer.  Production code calls it via
 * exportToolpaths(), which wires in the live store values.
 *
 * All emitted filenames are uppercase 8.3 (FAT16/OS/2 compatible):
 *   - Stems: [A-Z0-9_], ≤8 chars including pass digit.
 *   - Extension: always '.ISO' (uppercase).
 *   - Collisions: deduped after pass-suffixing; unresolvable → export error.
 */
export function buildFiles(
  toolpaths: Toolpath[],
  ctx?: BuildFilesContext,
): Map<string, string> | { kind: 'invalid'; errors: ExportValidationError[] } {
  const doc = ctx?.doc ?? documentStore.doc;
  const piece = ctx?.piece ?? pieceStore.setup;
  const resolveFn = ctx?.resolveToolpathFn ?? ((t: Toolpath) => toolpathsStore.resolveFull(t));

  if (!doc) return { kind: 'invalid', errors: [{ toolpath: '(none)', reason: 'no document loaded' }] };
  const errors: ExportValidationError[] = [
    ...validatePieceSetup(piece),
    ...validateCrossToolpaths(toolpaths, piece),
  ];
  const warnings: ExportValidationWarning[] = [];

  // Allocate per-contour filenames upfront so we can detect collisions early.
  // Model B: standard cycles emit 1 ISO per toolpath; pocketing emits 2 (rough + finish).
  // Throws if any collision is unresolvable within 8.3 limits.
  let allPassFilenames: ReturnType<typeof allocateFilenames>;
  try {
    allPassFilenames = allocateFilenames(
      doc.filename,
      toolpaths.map((t) => ({
        id: t.id,
        name: t.name,
        // Model B pass count: pocketing always 2 (rough+finish pair, corpus-verified);
        // all other types always 1.  Stored t.cut.passes is ignored for emission.
        passes: t.cut.cutType === 'pocketing' ? 2 : 1,
      })),
    );
  } catch (e) {
    errors.push({ toolpath: '(filename)', reason: (e as Error).message });
    return { kind: 'invalid', errors };
  }

  const out = new Map<string, string>();

  // Look up the post-processor profile (strict — unknown IDs are an export error).
  let profile: ReturnType<typeof getProfileStrict>;
  try {
    profile = getProfileStrict(piece.profile);
  } catch (e) {
    errors.push({ toolpath: '(piece)', reason: (e as Error).message });
    return { kind: 'invalid', errors };
  }

  const sblJobs: SblJob[] = [];
  const pierceEntries: PierceEntry[] = [];

  for (const t of toolpaths) {
    const resolved = resolveFn(t);
    if (resolved.kind === 'invalid') {
      errors.push({ toolpath: t.name || t.id, reason: resolved.reason });
      continue;
    }
    // Effective pierce point: manual override or auto-placed from lead-in.
    // null piercePoint means auto: computed from comp + ccw + entry mode.
    // We need ccw for punch/die comp; for open chains we skip punch/die → ccw
    // not known yet at this point, so we compute a preliminary ccw for pierce only.
    let piercePointCcw: boolean = true;
    if (resolved.kind === 'closed') {
      const oriPierce = resolvedWalkOrientation(resolved);
      if (oriPierce) piercePointCcw = oriPierce.ccw;
    }
    const piercePoint = resolvePiercePoint(resolved, t.cut, piercePointCcw, t.piercePoint ?? null);
    const toolpathErrors = validateToolpathExport(t, resolved, piercePoint);
    if (toolpathErrors.length) {
      for (const reason of toolpathErrors) errors.push({ toolpath: t.name || t.id, reason });
      continue;
    }

    // Stale-override warning: if startOverride is >2mm from the resolved start.
    if (t.startOverride && (resolved.kind === 'closed' || resolved.kind === 'open')) {
      const warnMsg = validateToolpathStartOverride(t.startOverride, resolved);
      if (warnMsg) warnings.push({ toolpath: t.name || t.id, reason: warnMsg });
    }

    const moves = emitMoves(resolved.walk, {
      circleStartAngle: resolved.kind === 'closed' ? resolved.circleStartAngle : undefined,
      profile,
    });

    // Model B: pass count is derived from the machine's technology record at run-time.
    // Standard cycles (open, closed, non-collar) emit ONE WORK per toolpath regardless
    // of any stored t.cut.passes value.  Pocketing always emits exactly TWO WORKs
    // (rough c_pocketing1 + finish c_pocketing2), which is the only pair the corpus
    // ever shows.  Corpus census: 47 SBLs, zero standard-cycle duplicate-geometry WORKs;
    // zero pockets with a single WORK or more than two WORKs.
    const isPocketing = t.cut.cutType === 'pocketing';
    const emitPasses = isPocketing ? 2 : 1; // always 1 or 2 — never driven by t.cut.passes

    // Arc-aware orientation: always computed for closed chains, never for open
    // (open chains use explicit left/right comp, not punch/die which needs ccw).
    let ccw: boolean | undefined = undefined;
    if (resolved.kind === 'closed') {
      const ori = resolvedWalkOrientation(resolved);
      if (ori === null) {
        // Degenerate shape — surface as a validation error rather than letting
        // the SBL emitter throw mid-build with a cryptic message.
        errors.push({
          toolpath: t.name || t.id,
          reason: 'contour has zero or near-zero enclosed area — check for overlapping or folded-back segments',
        });
        continue;
      }
      ccw = ori.ccw;
    }

    // ISO G00: rapid to the pierce point (same coordinate the SBL stp uses),
    // not to the chain start.  Corpus: every ISO N0001 targets the pierce hole.
    const isoStart = piercePoint;

    // The display name for the pierce sheet is the base toolpath name the
    // operator knows, not the pass-suffixed workname.
    const displayName = t.name || t.id;
    let pierceEntryAdded = false;

    for (let pi = 1; pi <= emitPasses; pi++) {
      // Look up the pre-allocated workname for this toolpath + passIndex.
      const passEntry = allPassFilenames.find((p) => p.id === t.id && p.passIndex === pi);
      if (!passEntry) {
        errors.push({ toolpath: t.name || t.id, reason: `internal: no allocated filename for pass ${pi}` });
        continue;
      }
      const workname = passEntry.workname;
      const passFn = passEntry.filename; // already uppercase '.ISO'

      // Belt-and-braces: verify no silent overwrite.
      if (out.has(passFn)) {
        errors.push({
          toolpath: t.name || t.id,
          reason: `filename collision: "${passFn}" would overwrite an existing file — rename the toolpath`,
        });
        continue;
      }

      const text = emitFile({ start: isoStart, moves }, profile, workname);
      out.set(passFn, text);
      sblJobs.push({
        workName: workname,
        cut: t.cut,
        startPoint: piercePoint,
        ccw,
        passIndex: pi,
        passOf: emitPasses,
      });

      // Pierce sheet: one entry per physical pierce hole (= first pass only).
      // Both ISO files for a pocket use the same drill hole.
      if (!pierceEntryAdded) {
        pierceEntries.push({
          job: {
            workName: workname,
            cut: t.cut,
            startPoint: piercePoint,
            ccw,
            passIndex: pi,
            passOf: emitPasses,
          },
          displayName,
        });
        pierceEntryAdded = true;
      }
    }
  }
  if (errors.length) return { kind: 'invalid', errors };

  // Generate the companion bundle files only when we have at least one valid
  // toolpath.  The controller loads the .MPF, which points at the .SBR, which
  // imports each AGIE.USING_<workname>.ISO logical name to its physical .ISO.
  if (sblJobs.length > 0) {
    const basename = piece.partName;

    out.set(`${basename}.SBL`, emitSbl(piece, sblJobs));
    out.set(`${basename}.MPF`, emitMpf(basename));

    const worknames = sblJobs.map((j) => j.workName);
    out.set(`${basename}.SBR`, emitSbr(worknames));

    // NCL lists every .ISO emitted above + the SBL + SBR (the MPF is the
    // entry point and is conventionally excluded from its own manifest).
    const isoFilenames = Array.from(out.keys()).filter((k) => /\.ISO$/i.test(k));
    out.set(`${basename}.NCL`, emitNcl(isoFilenames, basename));

    // Pierce sheet: one entry per physical pierce hole (= per toolpath, not per pass).
    const sheet = generatePierceSheet(piece, pierceEntries);
    out.set(`${basename}-pierce-holes.txt`, sheet);
  }
  // Attach non-blocking warnings to the file map.
  (out as Map<string, string> & { warnings: ExportValidationWarning[] }).warnings = warnings;
  return out;
}

export async function exportToolpaths(): Promise<ExportResult> {
  const selected = toolpathsStore.toolpaths.filter((t) => t.selectedForExport);
  if (selected.length === 0) return { kind: 'no-toolpaths' };

  // Capture document filename BEFORE the async zip.generateAsync — the store
  // could theoretically change during the await.
  const docFilename = documentStore.doc?.filename ?? 'export';

  const built = buildFiles(selected, {
    doc: documentStore.doc,
    piece: pieceStore.setup,
    resolveToolpathFn: (t) => toolpathsStore.resolveFull(t),
  });
  if ('kind' in built) return built;

  // Always zip — a valid export is the full bundle (MPF + NCL + SBR + SBL +
  // one or more ISOs + pierce sheet).
  const zip = new JSZip();
  for (const [name, text] of built) zip.file(name, text);
  const blob = await zip.generateAsync({ type: 'blob' });
  // Use the pre-captured filename (not re-read from store after await).
  const base = sanitizeFilenameStem(docFilename.replace(/\.dxf$/i, ''), 'EXPORT');
  downloadBlob(`${base}_bundle.zip`, blob);
  // Propagate non-blocking warnings from the file-build step.
  const builtWarnings = (built as Map<string, string> & { warnings?: ExportValidationWarning[] }).warnings;
  return { kind: 'success', count: built.size, warnings: builtWarnings?.length ? builtWarnings : undefined };
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
