import JSZip from 'jszip';
import { allocateFilenames } from '../gcode/filename';
import { emitMoves, emitFile } from '../gcode/emit';
import { getProfile } from '../gcode/profile';
import { emitSbl } from '../sbl/emit';
import { generatePierceSheet } from './pierce-sheet';
import type { SblJob } from '../sbl/types';
import type { Toolpath } from '../stores/toolpaths.svelte';
import { toolpathsStore } from '../stores/toolpaths.svelte';
import { documentStore } from '../stores/document.svelte';
import { pieceStore } from '../stores/piece.svelte';
import type { Point } from '../dxf/types';

/** Shoelace signed area; positive → CCW in math coords (Y up, as in DXF). */
function isCCW(points: Point[]): boolean {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s > 0;
}

export type ExportResult =
  | { kind: 'success'; count: number }
  | { kind: 'no-toolpaths' }
  | { kind: 'invalid'; errors: { toolpath: string; reason: string }[] };

function buildFiles(
  toolpaths: Toolpath[],
): Map<string, string> | { kind: 'invalid'; errors: { toolpath: string; reason: string }[] } {
  const doc = documentStore.doc;
  if (!doc) return { kind: 'invalid', errors: [{ toolpath: '(none)', reason: 'no document loaded' }] };
  const errors: { toolpath: string; reason: string }[] = [];

  const out = new Map<string, string>();
  const named = allocateFilenames(doc.filename, toolpaths.map((t) => ({ id: t.id, name: t.name })));

  // Look up the post-processor profile once; unknown IDs fall back to the
  // default so old projects without a `profile` field still export cleanly.
  const profile = getProfile(pieceStore.setup.profile);

  const sblJobs: SblJob[] = [];

  for (const t of toolpaths) {
    const resolved = toolpathsStore.resolveFull(t);
    if (resolved.kind === 'invalid') {
      errors.push({ toolpath: t.name || t.id, reason: resolved.reason });
      continue;
    }
    const moves = emitMoves(resolved.walk, {
      circleStartAngle: resolved.kind === 'closed' ? resolved.circleStartAngle : undefined,
      profile,
    });
    const fn = named.find((n) => n.id === t.id)!.filename;
    const workname = fn.replace(/\.iso$/i, '');
    const text = emitFile({ start: resolved.startPoint, moves }, profile, workname);
    out.set(fn, text);

    // Collect for the SBL companion script.  For closed chains, signed area
    // of nodePoints tells us traversal direction (used to map punch/die →
    // c_left/c_right).  Open chains leave ccw undefined.
    const ccw = resolved.kind === 'closed' && resolved.nodePoints.length >= 3
      ? isCCW(resolved.nodePoints)
      : undefined;
    // Effective pierce point: explicit override else chain start.  Both the
    // .SBL start point and the drilling sheet reference this.
    const piercePoint = t.piercePoint ?? resolved.startPoint;
    sblJobs.push({
      workName: workname,
      cut: t.cut,
      startPoint: piercePoint,
      ccw,
    });
  }
  if (errors.length) return { kind: 'invalid', errors };

  // Generate the companion .SBL and the operator's pierce-hole drilling
  // sheet only when we have at least one valid toolpath.
  if (sblJobs.length > 0) {
    const piece = pieceStore.setup;
    const sblText = emitSbl(piece, sblJobs);
    out.set(`${piece.partName}.SBL`, sblText);
    const sheet = generatePierceSheet(piece, sblJobs);
    out.set(`${piece.partName}-pierce-holes.txt`, sheet);
  }
  return out;
}

export async function exportToolpaths(): Promise<ExportResult> {
  const selected = toolpathsStore.toolpaths.filter((t) => t.selectedForExport);
  if (selected.length === 0) return { kind: 'no-toolpaths' };

  const built = buildFiles(selected);
  if ('kind' in built) return built;

  if (built.size === 1) {
    const [[filename, text]] = built;
    downloadBlob(filename, new Blob([text], { type: 'text/plain' }));
    return { kind: 'success', count: 1 };
  }

  const zip = new JSZip();
  for (const [name, text] of built) zip.file(name, text);
  const blob = await zip.generateAsync({ type: 'blob' });
  const base = (documentStore.doc?.filename ?? 'export').replace(/\.dxf$/i, '');
  downloadBlob(`${base}_export.zip`, blob);
  return { kind: 'success', count: built.size };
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
