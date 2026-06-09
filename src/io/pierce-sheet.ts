import type { PieceSetup, SblJob } from '../sbl/types';

/**
 * A pierce-hole entry for the drilling sheet.
 * The `displayName` is the human-readable toolpath name the operator knows
 * (e.g. "outer" or "pocket"), NOT the pass-suffixed workname (e.g. "OUTER1").
 */
export type PierceEntry = {
  job: SblJob;
  /** Human-readable toolpath name shown on the drilling sheet. */
  displayName: string;
};

/**
 * Generate a human-readable text sheet of every pierce-hole location
 * the operator must pre-drill before running the EDM job.
 *
 * Coordinates are in the same frame as the .ISO geometry — origin at
 * the workpiece's logical zero, with the piece position (POSX/POSY)
 * carried only as a reference, not added to the coordinates.
 */
export function generatePierceSheet(piece: PieceSetup, entries: PierceEntry[]): string {
  const lines: string[] = [];
  lines.push(`Agie Processor — Pierce Hole Drilling Sheet`);
  lines.push(`=`.repeat(45));
  lines.push(``);
  lines.push(`Part:        ${piece.partName}`);
  lines.push(`Material:    ${piece.material}`);
  lines.push(`Wire:        ${piece.thread}`);
  lines.push(`Height:      ${piece.height} mm`);
  lines.push(`Workpiece:   X=${piece.posX}  Y=${piece.posY}  (table position)`);
  lines.push(``);
  lines.push(`DRILL these holes BEFORE running the EDM job. Coordinates are`);
  lines.push(`in the same frame as the part geometry.`);
  lines.push(``);

  if (entries.length === 0) {
    lines.push(`  (no toolpaths in this export)`);
    return lines.join('\n') + '\n';
  }

  const header = `  #   X (mm)         Y (mm)        ⌀ (mm)   Toolpath`;
  const ruler  = `  --  -------------  -------------  -------  ${'-'.repeat(20)}`;
  lines.push(header);
  lines.push(ruler);

  entries.forEach(({ job, displayName }, i) => {
    const n = String(i + 1).padStart(2, ' ');
    const x = job.startPoint.x.toFixed(3).padStart(13, ' ');
    const y = job.startPoint.y.toFixed(3).padStart(13, ' ');
    const d = job.cut.pierceDiameter.toFixed(2).padStart(7, ' ');
    lines.push(`  ${n}  ${x}  ${y}  ${d}   ${displayName}`);
  });

  lines.push(``);
  lines.push(`Total holes: ${entries.length}`);
  return lines.join('\n') + '\n';
}
