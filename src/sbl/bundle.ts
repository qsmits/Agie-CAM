/**
 * Emit the auxiliary files that turn an .SBL + .ISO pair into a complete
 * machine-loadable bundle on the AgieVision Cut Classic S controller.
 *
 * The controller's "load workpiece" dialog accepts an .MPF entry point.  The
 * .MPF in turn points at an .SBR file that maps the logical
 * AGIE.USING_<workname>.ISO names (referenced from the .SBL via ID_GEOMETRY)
 * to actual .ISO filenames on disk.  The .NCL is a manifest listing every
 * file in the bundle.  All four companion files share one basename per
 * piece (typically the partName); the .ISO files keep their per-toolpath/per-
 * pass names.
 *
 * Every bundle file uses CRLF line endings — the format observed on the
 * previous owner's working bundles in the OS/2 dump.
 */

const CRLF = '\r\n';

/** Single line pointing the controller at the SBR for this piece. */
export function emitMpf(basename: string): string {
  return `${basename}.SBR${CRLF}`;
}

/**
 * Manifest of every file in the bundle.  Header `###NCL1.0` then one line
 * per file.  We list every .ISO produced for this piece + the .SBL + the
 * .SBR; the .MPF (entry point) is conventionally omitted from its own
 * manifest, matching the previous-owner bundle pattern.
 */
export function emitNcl(isoFilenames: readonly string[], basename: string): string {
  const lines: string[] = ['###NCL1.0'];
  for (const fn of isoFilenames) lines.push(fn);
  lines.push(`${basename}.SBL`);
  lines.push(`${basename}.SBR`);
  return lines.join(CRLF) + CRLF;
}

/**
 * IMPORT directives mapping each AGIE.USING_<workname>.ISO logical name
 * (referenced by ID_GEOMETRY in the SBL) to its physical .ISO filename.
 * With one .ISO file per workname this is a 1:1 mapping.
 */
export function emitSbr(worknames: readonly string[]): string {
  return worknames
    .map((w) => `AGIE.USING_${w}.ISO IMPORT ${w}.ISO;`)
    .join(CRLF) + CRLF;
}
