import JSZip from 'jszip';
import { allocateFilenames } from '../gcode/filename';
import { emitMoves, emitFile } from '../gcode/emit';
import type { Toolpath } from '../stores/toolpaths.svelte';
import { toolpathsStore } from '../stores/toolpaths.svelte';
import { documentStore } from '../stores/document.svelte';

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

  for (const t of toolpaths) {
    const chain = toolpathsStore.resolve(t);
    if (chain.kind === 'invalid') {
      errors.push({ toolpath: t.name || t.id, reason: chain.reason });
      continue;
    }
    const ordered = chain.walk.map((s) => ({
      entity: doc.entities.find((e) => e.id === s.entityId)!,
      reversed: s.reversed,
    }));
    let startPoint = chain.startPoint;
    if (t.direction === 'reverse') {
      ordered.reverse();
      for (const o of ordered) o.reversed = !o.reversed;
      // For open chains the end becomes the new start.
      if (chain.kind === 'open') startPoint = chain.endPoint;
    }
    const moves = emitMoves(ordered);
    const text = emitFile({ start: startPoint, moves });
    const fn = named.find((n) => n.id === t.id)!.filename;
    out.set(fn, text);
  }
  if (errors.length) return { kind: 'invalid', errors };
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
