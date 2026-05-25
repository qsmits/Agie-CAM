import { pieceStore } from '../stores/piece.svelte';
import { toolpathsStore, type Toolpath } from '../stores/toolpaths.svelte';
import { layersStore } from '../stores/layers.svelte';
import { stringToParams, type PieceSetup } from '../sbl/types';

/** Wire format for persisted projects.  Bumped on breaking schema changes. */
export const PROJECT_VERSION = 1;

export type SerializedProject = {
  version: typeof PROJECT_VERSION;
  dxfFilename: string;
  dxfHash: string;
  piece: PieceSetup;
  tolerance: number;
  toolpaths: Toolpath[];
  /** Layer names the user has hidden in the viewer.  Optional for backward
   *  compatibility — projects saved before this field was added are loaded
   *  with all layers visible. */
  hiddenLayers: string[];
};

/** Hex SHA-256 of a string, using the browser Web Crypto API. */
export async function sha256(text: string): Promise<string> {
  const buf = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const STORAGE_PREFIX = 'agie-project:';

function storageKey(hash: string): string {
  return STORAGE_PREFIX + hash;
}

/** Snapshot current piece + toolpaths into a project blob. */
export function serializeProject(dxfFilename: string, dxfHash: string): SerializedProject {
  return {
    version: PROJECT_VERSION,
    dxfFilename,
    dxfHash,
    piece: { ...pieceStore.setup },
    tolerance: toolpathsStore.tolerance,
    // Deep-clone toolpaths so the stored snapshot is independent of mutation.
    toolpaths: structuredClone($state.snapshot(toolpathsStore.toolpaths)) as Toolpath[],
    hiddenLayers: [...layersStore.hidden],
  };
}

/** Apply a project blob to the live stores.  Returns true on success. */
export function applyProject(p: SerializedProject): boolean {
  if (p.version !== PROJECT_VERSION) return false;
  pieceStore.setup = { ...p.piece };
  toolpathsStore.tolerance = p.tolerance;
  const cloned = structuredClone(p.toolpaths) as Toolpath[];
  // Backward compat: older projects stored quality.params as a raw
  // comma-separated string.  Upgrade in-place to the structured form.
  for (const tp of cloned) {
    const q = tp.cut?.quality as { name: string; params: unknown } | undefined;
    if (q && typeof q.params === 'string') {
      q.params = stringToParams(q.params);
    }
    // toleranceOverride was removed; silently drop it from old projects.
    delete (tp as unknown as { toleranceOverride?: unknown }).toleranceOverride;
  }
  toolpathsStore.toolpaths = cloned;
  toolpathsStore.activeId = toolpathsStore.toolpaths[0]?.id ?? null;
  layersStore.hidden = new Set(p.hiddenLayers ?? []);
  return true;
}

/** Persist the current state to localStorage under the DXF's hash. */
export function autoSave(dxfFilename: string, dxfHash: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const blob = serializeProject(dxfFilename, dxfHash);
    localStorage.setItem(storageKey(dxfHash), JSON.stringify(blob));
  } catch {
    // localStorage quota or serialization failure — fail silently; explicit
    // Save-to-file still works.
  }
}

/** Look up a saved project for a DXF by content hash.  Returns null if none. */
export function loadSaved(dxfHash: string): SerializedProject | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(storageKey(dxfHash));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SerializedProject;
    if (parsed.version !== PROJECT_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Clear the saved project for this hash (no-op if none). */
export function clearSaved(dxfHash: string): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(storageKey(dxfHash));
}

/** Trigger a download of the current project as a .agie.json file. */
export function downloadProjectFile(dxfFilename: string, dxfHash: string): void {
  const blob = serializeProject(dxfFilename, dxfHash);
  const json = JSON.stringify(blob, null, 2);
  const file = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = dxfFilename.replace(/\.dxf$/i, '') + '.agie.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export type LoadProjectResult =
  | { ok: true; warning?: string }
  | { ok: false; error: string };

/** Parse a project-file string and apply it.
 *  When the project's DXF hash doesn't match the currently-loaded document,
 *  the caller can decide whether to apply anyway (toolpath entityIds may not
 *  resolve in the new document). */
export function loadProjectFromText(
  text: string,
  currentDxfHash: string | null,
  options: { force?: boolean } = {},
): LoadProjectResult {
  let parsed: SerializedProject;
  try {
    parsed = JSON.parse(text) as SerializedProject;
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }
  if (parsed.version !== PROJECT_VERSION) {
    return { ok: false, error: `Project was saved by a different app version (v${parsed.version}); cannot load.` };
  }

  let warning: string | undefined;
  if (currentDxfHash && parsed.dxfHash && currentDxfHash !== parsed.dxfHash) {
    if (!options.force) {
      return {
        ok: false,
        error: `This project was saved for "${parsed.dxfFilename}" (hash ${parsed.dxfHash.slice(0, 8)}…) but the currently-loaded DXF has a different hash (${currentDxfHash.slice(0, 8)}…). Toolpath entities will not resolve.`,
      };
    }
    warning = 'Loaded over a different DXF — some toolpaths may be invalid because their entity IDs do not exist in the current document.';
  } else if (!currentDxfHash) {
    warning = 'No DXF is loaded — toolpaths reference entities that need a matching DXF to resolve.';
  }

  const applied = applyProject(parsed);
  if (!applied) return { ok: false, error: 'Failed to apply project (internal error).' };
  return warning ? { ok: true, warning } : { ok: true };
}
