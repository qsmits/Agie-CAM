/**
 * 8.3 filename allocation for OS/2 FAT16 wire-EDM controller.
 *
 * Target machine: Agie AgieVision Cut Classic S (OS/2).
 * All 450 corpus files use UPPERCASE 8.3 names; lowercase / long names get
 * mangled on transfer and break SBL/SBR cross-references.
 *
 * Rules enforced here:
 *   - Charset:   [A-Z0-9_] only.  Invalid chars replaced with '_'.
 *   - Extension: always uppercase '.ISO'.
 *   - Stem:      ≤ 8 chars INCLUDING the per-pass digit suffix.
 *                So a toolpath allocated for N passes (N>1) must have a base
 *                stem of ≤ 7 chars, leaving room for the digit (1-2, pocket pair).
 *   - Dedup:     Resolved AFTER pass-suffixing so the full collision space is
 *                visible.  Resolution: try candidate stem; if any workname it
 *                produces conflicts, truncate and append a numeric suffix until
 *                we find a stem whose full pass set is collision-free.
 *                Unresolvable → thrown error.
 */

export type FilenameInput = { id: string; name?: string };

/** Fully resolved per-pass entry emitted into the zip. */
export type PassFilename = {
  id: string;
  /** 1-based pass index. */
  passIndex: number;
  /** The per-pass workname (stem for passes=1, stem+digit for passes>1). Uppercase, ≤8 chars. */
  workname: string;
  /** Full filename for the zip entry: workname + '.ISO'. */
  filename: string;
};

const MAX_STEM = 8;

/**
 * Sanitize an arbitrary string into a valid FAT16 8.3 stem component.
 *
 * Steps:
 *   1. Strip .dxf / .iso / .sbl extensions (case-insensitive).
 *   2. Replace any char outside [A-Z0-9_] (after uppercasing) with '_'.
 *   3. Collapse consecutive underscores.
 *   4. Strip leading/trailing underscores.
 *   5. Truncate to `maxLen` chars.
 *   6. If empty after all that, return `fallback` (already sanitized & truncated).
 */
export function sanitizeStem(input: string, fallback: string, maxLen = MAX_STEM): string {
  const stripped = input
    .trim()
    .replace(/\.(dxf|iso|sbl)$/i, '');
  const upper = stripped.toUpperCase();
  const clean = upper
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const truncated = clean.slice(0, maxLen);
  if (truncated.length > 0) return truncated;
  // Fallback: apply same transformation then truncate.
  const fb = fallback
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return fb || 'EXPORT';
}

/**
 * Legacy alias kept for export.ts (zip bundle filename).
 * Returns a sanitized stem that's safe for FAT16 (uppercase, ≤8 chars, valid charset).
 */
export function sanitizeFilenameStem(input: string, fallback: string): string {
  return sanitizeStem(input, fallback, MAX_STEM);
}

/**
 * Compute the workname for a pass.
 * Single-pass: just the stem. Multi-pass: stem + passIndex digit.
 */
function worknameFor(stem: string, passIndex: number, passes: number): string {
  return passes > 1 ? `${stem}${passIndex}` : stem;
}

/**
 * Get all worknames a given stem would produce for a given pass count.
 */
function allWorknames(stem: string, passes: number): string[] {
  const result: string[] = [];
  for (let pi = 1; pi <= passes; pi++) {
    result.push(worknameFor(stem, pi, passes));
  }
  return result;
}

/**
 * Allocate per-pass worknames and filenames for a list of toolpaths.
 *
 * Algorithm (greedy, single pass):
 *   1. For each toolpath, compute a candidate base stem from its name or DXF.
 *   2. Collect all worknames the candidate stem would produce.
 *   3. If any workname is already claimed, find a new stem by appending an
 *      incrementing numeric suffix until all worknames for that stem are free.
 *   4. Claim all worknames for the resolved stem.
 *   5. Belt-and-braces: verify final set has no duplicates.
 *
 * @throws {Error} if a filename collision cannot be resolved within 8.3 limits.
 */
export function allocateFilenames(
  dxfFilename: string,
  toolpaths: (FilenameInput & { passes?: number })[],
): PassFilename[] {
  if (toolpaths.length === 0) return [];

  const dxfBase = sanitizeStem(dxfFilename.replace(/\.dxf$/i, ''), 'EXPORT', MAX_STEM);

  // All worknames claimed so far (across all toolpaths processed in order).
  const claimed = new Set<string>();

  const result: PassFilename[] = [];
  let unnamedCount = 0;

  for (const t of toolpaths) {
    const passes = Math.max(1, t.passes ?? 1);
    const maxStemLen = passes > 1 ? MAX_STEM - 1 : MAX_STEM;

    // Compute the initial candidate stem.
    let candidateStem: string;
    if (t.name && t.name.trim() !== '') {
      candidateStem = sanitizeStem(t.name, t.id, maxStemLen);
    } else {
      unnamedCount += 1;
      const nn = String(unnamedCount).padStart(2, '0');
      const prefix = dxfBase.slice(0, maxStemLen - 3); // leave room for _NN
      candidateStem = sanitizeStem(`${prefix}_${nn}`, `EXPORT_${nn}`, maxStemLen);
    }

    // Find a stem whose full set of pass-worknames are all free.
    let resolvedStem: string | null = null;

    // Try the candidate stem first, then try truncated+suffix variants.
    const stemsToTry = [candidateStem, ...generateSuffixedStems(candidateStem, maxStemLen)];
    for (const stem of stemsToTry) {
      const worknames = allWorknames(stem, passes);
      if (worknames.every((wn) => !claimed.has(wn))) {
        resolvedStem = stem;
        break;
      }
    }

    if (resolvedStem === null) {
      throw new Error(
        `Cannot resolve filename collision for toolpath "${t.name || t.id}" within 8.3 limits. ` +
        `Rename one of the conflicting toolpaths.`,
      );
    }

    // Claim all worknames for this stem.
    for (const wn of allWorknames(resolvedStem, passes)) {
      claimed.add(wn);
    }

    // Emit per-pass entries.
    for (let pi = 1; pi <= passes; pi++) {
      const workname = worknameFor(resolvedStem, pi, passes);
      result.push({
        id: t.id,
        passIndex: pi,
        workname,
        filename: `${workname}.ISO`,
      });
    }
  }

  // Belt-and-braces: verify no duplicate worknames.
  const seenWorknames = new Set<string>();
  for (const entry of result) {
    if (seenWorknames.has(entry.workname)) {
      throw new Error(
        `Internal error: filename collision not resolved — duplicate workname "${entry.workname}". ` +
        `This is a bug in the allocator.`,
      );
    }
    seenWorknames.add(entry.workname);
  }

  return result;
}

/**
 * Maximum number of suffix variants tried per stem during collision resolution.
 * 99 variants (stem1…stem99) fit in one FAT16 8.3 directory without wrapping,
 * which bounds the loop and avoids an unbounded search in degenerate cases.
 */
export const MAX_SUFFIX_VARIANTS = 99;

/**
 * Generate suffix-based stem variants in order:
 *   stem1, stem2, ..., stem99 (truncating the base to fit the suffix within maxStemLen).
 */
function* generateSuffixedStems(base: string, maxStemLen: number): Generator<string> {
  for (let suffix = 1; suffix <= MAX_SUFFIX_VARIANTS; suffix++) {
    const suffixStr = String(suffix);
    const truncated = base.slice(0, maxStemLen - suffixStr.length);
    yield truncated + suffixStr;
  }
}
