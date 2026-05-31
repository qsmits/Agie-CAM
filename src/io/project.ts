import { pieceStore } from '../stores/piece.svelte';
import { toolpathsStore, type Toolpath } from '../stores/toolpaths.svelte';
import { layersStore } from '../stores/layers.svelte';
import { documentStore } from '../stores/document.svelte';
import { DEFAULT_CUT, DEFAULT_PIECE, stringToParams, type PieceSetup } from '../sbl/types';

/** Wire format for persisted projects.  Bumped on breaking schema changes. */
export const PROJECT_VERSION = 2;

/** File extension for the bundled portable project file. */
export const PROJECT_EXTENSION = 'agp';

/** The portable format (v2): bundles the DXF text so the file is fully
 *  self-contained.  v1 projects (no dxfText) are still accepted at load
 *  time and behave like a hash-keyed sidecar. */
export type SerializedProject = {
  version: 1 | 2;
  dxfFilename: string;
  dxfHash: string;
  /** Full DXF text content (v2 only).  Optional on v1. */
  dxfText?: string;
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

/** Snapshot current piece + toolpaths into a project blob.
 *  When `includeDxf` is true, also bundles the raw DXF text from the
 *  document store (used for the .agp download); when false, produces a
 *  hash-only sidecar (used for localStorage to keep auto-save small). */
export function serializeProject(
  dxfFilename: string,
  dxfHash: string,
  includeDxf: boolean,
): SerializedProject {
  const base: SerializedProject = {
    version: includeDxf ? 2 : 1,
    dxfFilename,
    dxfHash,
    piece: { ...pieceStore.setup },
    tolerance: toolpathsStore.tolerance,
    toolpaths: structuredClone($state.snapshot(toolpathsStore.toolpaths)) as Toolpath[],
    hiddenLayers: [...layersStore.hidden],
  };
  if (includeDxf && documentStore.rawText) base.dxfText = documentStore.rawText;
  return base;
}

/** Apply a project blob to the live stores.  Returns true on success.
 *  Caller is responsible for loading the underlying DXF first when the
 *  project is a hash-only v1 sidecar — `applyProject` does NOT touch the
 *  document store. */
export function applyProject(p: SerializedProject): boolean {
  if (p.version !== 1 && p.version !== 2) return false;
  // Merge piece over defaults so older projects that lack newer fields
  // (safeZ / retractZ) inherit sensible defaults instead of undefined.
  pieceStore.setup = { ...DEFAULT_PIECE, ...p.piece };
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
    // Fill in fields added since v2 with sensible defaults.  Projects
    // saved before these fields existed used a c_entlib SBL with no
    // baked-in lead-in geometry — which would not load correctly.
    // Migrating to perpendicular fixes that silently.
    if (tp.cut?.sepCut === undefined) tp.cut.sepCut = DEFAULT_CUT.sepCut;
    if (tp.cut?.passes === undefined) tp.cut.passes = DEFAULT_CUT.passes;
    if (tp.cut?.entry === undefined) tp.cut.entry = { ...DEFAULT_CUT.entry };
    if (tp.cut?.exit === undefined) tp.cut.exit = { ...DEFAULT_CUT.exit };
  }
  toolpathsStore.toolpaths = cloned;
  toolpathsStore.activeId = toolpathsStore.toolpaths[0]?.id ?? null;
  layersStore.hidden = new Set(p.hiddenLayers ?? []);
  return true;
}

/** Persist the current state to localStorage under the DXF's hash.
 *  Stores the lightweight sidecar form (no DXF bundle) to keep the
 *  auto-save footprint small. */
export function autoSave(dxfFilename: string, dxfHash: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const blob = serializeProject(dxfFilename, dxfHash, /* includeDxf */ false);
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
    if (parsed.version !== 1 && parsed.version !== 2) return null;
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

/** Trigger a download of the current project as a self-contained .agp file. */
export function downloadProjectFile(dxfFilename: string, dxfHash: string): void {
  const blob = serializeProject(dxfFilename, dxfHash, /* includeDxf */ true);
  const json = JSON.stringify(blob, null, 2);
  const file = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = dxfFilename.replace(/\.dxf$/i, '') + '.' + PROJECT_EXTENSION;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export type LoadProjectResult =
  | { ok: true; warning?: string; loadedDxf?: { filename: string; text: string } }
  | { ok: false; error: string };

/**
 * Parse a project-file string.
 *
 * For v2 (self-contained .agp): returns the bundled DXF text so the caller
 * can install it via loadDxfFromText and then call applyProject.  Settings
 * are NOT applied yet — the caller wires them in after loading the DXF.
 *
 * For v1 (sidecar): if there's no current DXF or the hash matches, applies
 * directly.  If the hash differs and `force` isn't set, returns an error.
 */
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
  if (parsed.version !== 1 && parsed.version !== 2) {
    return { ok: false, error: `Project was saved by a different app version (v${(parsed as { version?: unknown }).version}); cannot load.` };
  }

  // v2 with bundled DXF: defer to the caller to load the DXF first.
  if (parsed.version === 2 && parsed.dxfText) {
    return {
      ok: true,
      loadedDxf: { filename: parsed.dxfFilename, text: parsed.dxfText },
    };
  }

  // v1 sidecar (or v2 without dxfText, which is unusual but legal): need a
  // matching current DXF.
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

/** Apply just the settings half of a parsed project — used after the
 *  caller has loaded the bundled DXF for a v2 file. */
export function applyProjectFromText(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as SerializedProject;
    if (parsed.version !== 1 && parsed.version !== 2) return false;
    return applyProject(parsed);
  } catch {
    return false;
  }
}
