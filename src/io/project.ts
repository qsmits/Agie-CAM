import { pieceStore } from '../stores/piece.svelte';
import { toolpathsStore, type Toolpath, seedNextId } from '../stores/toolpaths.svelte';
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

/**
 * Result of applyProject.
 * warnings: safety-relevant fields that were defaulted during migration
 * (shown to the user so they can verify the values are appropriate).
 */
export type ApplyProjectResult =
  | { ok: true; warnings: string[] }
  | { ok: false; errors: string[] };

/** Apply a project blob to the live stores atomically.
 *
 * Validates the blob shape BEFORE mutating any store.  If validation fails,
 * returns errors without partial mutation.
 *
 * Returns warnings for any safety-relevant fields (safeZ / retractZ / profile)
 * that were absent from the project and were defaulted.  The caller should
 * surface these to the user.
 *
 * Also re-seeds the toolpath nextId counter past the maximum loaded id to
 * prevent id collisions between loaded and newly created toolpaths.
 *
 * Caller is responsible for loading the underlying DXF first when the project
 * is a hash-only v1 sidecar — applyProject does NOT touch the document store.
 */
export function applyProject(p: SerializedProject): ApplyProjectResult {
  if (p.version !== 1 && p.version !== 2) {
    return { ok: false, errors: [`unsupported project version: ${(p as { version?: unknown }).version}`] };
  }

  // --- Validate blob shape before touching any store ---
  const errors: string[] = [];

  if (!p.piece || typeof p.piece !== 'object') {
    errors.push('project blob is missing "piece" field');
  }
  if (!Array.isArray(p.toolpaths)) {
    errors.push('project blob "toolpaths" must be an array');
  }

  // Tolerance: must be positive finite (same bounds as loadTolerance).
  if (p.tolerance !== undefined) {
    const t = Number(p.tolerance);
    if (!Number.isFinite(t) || t <= 0) {
      errors.push(`project tolerance ${p.tolerance} is invalid — must be a positive finite number`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  // --- Migrate toolpaths (on a clone so mutation can't partially apply) ---
  const cloned = structuredClone(p.toolpaths) as Toolpath[];
  const migrationWarnings: string[] = [];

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

  // Model B semantic change (2026-06-10): pass counts no longer drive SBL emission.
  // Standard cycles emit one WORK per toolpath; pocketing always emits the corpus
  // pair (rough + finish).  Stored passes > 1 in older project files are harmless
  // (the value is now ignored during export) but warn so the user is informed.
  const hasStoredMultiPass = cloned.some((tp) => {
    const p = tp.cut?.passes;
    // Warn for any stored value that is not exactly 1 or absent (undefined).
    // This catches junk values (NaN, 0, negatives) as well as >1.
    if (p === undefined) return false;
    return p !== 1;
  });
  if (hasStoredMultiPass) {
    migrationWarnings.push(
      'Pass counts are now derived from the machine\'s technology record (quality preset) — ' +
      'stored pass counts are ignored. The controller\'s JE_GenerateCuts writes Main/Trim1/Trim2… ' +
      'records from the tech record matched by the quality string (Ra/tolerance).',
    );
  }

  // Semantic change: null piercePoint now means "auto-placed" rather than "chain start".
  // Warn the user so they can verify auto placement is acceptable.
  const hasNullPierce = cloned.some((tp) => tp.piercePoint === null || tp.piercePoint === undefined);
  if (hasNullPierce) {
    migrationWarnings.push(
      'Pierce points recomputed as auto — toolpaths with no explicit pierce hole will now ' +
      'place the drill hole automatically based on the lead-in direction and entry length. ' +
      'Verify each pierce location in the viewer before exporting.',
    );
  }

  // --- Check for safety-relevant fields defaulted during piece migration ---
  const rawPiece = p.piece as Partial<typeof DEFAULT_PIECE>;
  if (rawPiece.safeZ === undefined || rawPiece.safeZ === null) {
    migrationWarnings.push(
      `safeZ was not set in this project — defaulted to ${DEFAULT_PIECE.safeZ} mm. ` +
      'Verify the upper-guide clearance is correct for your workpiece.',
    );
  }
  if (rawPiece.retractZ === undefined || rawPiece.retractZ === null) {
    migrationWarnings.push(
      `retractZ was not set in this project — defaulted to ${DEFAULT_PIECE.retractZ} mm. ` +
      'Verify the retract height clears your fixtures (vise jaws, clamps).',
    );
  }
  if (rawPiece.profile === undefined || rawPiece.profile === null) {
    migrationWarnings.push(
      `post-processor profile was not set — defaulted to '${DEFAULT_PIECE.profile}'. ` +
      'Verify this profile matches your machine.',
    );
  }

  // --- All validation passed: apply atomically ---

  // Merge piece over defaults so older projects that lack newer fields
  // (safeZ / retractZ) inherit sensible defaults instead of undefined.
  pieceStore.setup = { ...DEFAULT_PIECE, ...p.piece };

  // Tolerance: validated above; apply with the same positive-finite guard.
  const newTolerance = Number(p.tolerance);
  toolpathsStore.tolerance = Number.isFinite(newTolerance) && newTolerance > 0
    ? newTolerance
    : toolpathsStore.tolerance;

  toolpathsStore.toolpaths = cloned;
  toolpathsStore.activeId = cloned[0]?.id ?? null;

  // Re-seed nextId counter past the highest loaded toolpath id, so new
  // toolpaths don't collide with existing ones.
  // Format: "tp<number>" — extract the numeric suffix and seed past it.
  const maxLoaded = cloned.reduce((max, tp) => {
    const m = tp.id.match(/^tp(\d+)$/);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  if (maxLoaded > 0) seedNextId(maxLoaded + 1);

  layersStore.hidden = new Set(p.hiddenLayers ?? []);

  return { ok: true, warnings: migrationWarnings };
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
  if (!applied.ok) {
    return { ok: false, error: `Failed to apply project: ${applied.errors.join('; ')}` };
  }
  // Surface migration warnings alongside the load warning.
  const allWarnings = [
    ...(warning ? [warning] : []),
    ...applied.warnings,
  ];
  return allWarnings.length > 0 ? { ok: true, warning: allWarnings.join('\n') } : { ok: true };
}

/** Apply just the settings half of a parsed project — used after the
 *  caller has loaded the bundled DXF for a v2 file.
 *  Returns migration warnings so the caller can surface them to the user. */
export function applyProjectFromText(text: string): { ok: boolean; warnings?: string[] } {
  try {
    const parsed = JSON.parse(text) as SerializedProject;
    if (parsed.version !== 1 && parsed.version !== 2) return { ok: false };
    const result = applyProject(parsed);
    if (!result.ok) return { ok: false };
    return { ok: true, warnings: result.warnings };
  } catch {
    return { ok: false };
  }
}
