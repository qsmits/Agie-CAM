import { parseDxf } from '../dxf/parse';
import { documentStore } from '../stores/document.svelte';
import { toolpathsStore } from '../stores/toolpaths.svelte';
import { layersStore } from '../stores/layers.svelte';
import { allComponents } from '../chain/components';
import { sha256, loadSaved, applyProject } from './project';

export type LoadResult = {
  /** True if a previously-saved project was restored from localStorage. */
  restored: boolean;
  /** Number of toolpaths auto-created via component grouping (0 if restored). */
  autoGrouped: number;
};

/**
 * Standard DXF-load pipeline used by both the file picker and the drop
 * handler:
 *   1. Hash content for project-store identity.
 *   2. Parse + install into the document store.
 *   3. If a saved project exists for this hash → restore it.
 *      Otherwise → create one toolpath per connected component.
 */
export async function loadDxfFromText(filename: string, text: string): Promise<LoadResult> {
  const hash = await sha256(text);
  const doc = parseDxf(filename, text);
  documentStore.setDoc(doc, hash, text);
  // Reset per-layer visibility on every load so unrelated DXFs don't share
  // filters.  applyProject below will restore hidden layers if a saved
  // project exists for this hash.
  layersStore.reset();

  const saved = loadSaved(hash);
  if (saved) {
    applyProject(saved);
    return { restored: true, autoGrouped: 0 };
  }

  toolpathsStore.toolpaths = [];
  toolpathsStore.activeId = null;
  const components = allComponents(doc.entities, toolpathsStore.tolerance);
  let count = 0;
  for (const comp of components) {
    if (comp.length === 0) continue;
    const t = toolpathsStore.create();
    for (const id of comp) t.entityIds.push(id);
    toolpathsStore.autoDetectCutType(t.id);
    count++;
  }
  toolpathsStore.activeId = toolpathsStore.toolpaths[0]?.id ?? null;
  return { restored: false, autoGrouped: count };
}
