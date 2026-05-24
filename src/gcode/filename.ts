export type FilenameInput = { id: string; name?: string };
export type FilenameOutput = { id: string; filename: string };

function stripDxfExt(s: string): string {
  return s.replace(/\.dxf$/i, '');
}

export function allocateFilenames(
  dxfFilename: string,
  toolpaths: FilenameInput[],
): FilenameOutput[] {
  const base = stripDxfExt(dxfFilename);
  let unnamedCount = 0;
  const raw: FilenameOutput[] = toolpaths.map((t) => {
    if (t.name && t.name.trim() !== '') {
      return { id: t.id, filename: `${t.name}.iso` };
    }
    unnamedCount += 1;
    const nn = String(unnamedCount).padStart(2, '0');
    return { id: t.id, filename: `${base}_${nn}.iso` };
  });

  // Deduplicate collisions (e.g. two toolpaths with the same name).
  const counts = new Map<string, number>();
  return raw.map(({ id, filename }) => {
    const seen = counts.get(filename) ?? 0;
    counts.set(filename, seen + 1);
    if (seen === 0) return { id, filename };
    const suffix = String.fromCharCode('a'.charCodeAt(0) + seen - 1);
    const dot = filename.lastIndexOf('.');
    const newName = `${filename.slice(0, dot)}_${suffix}${filename.slice(dot)}`;
    return { id, filename: newName };
  });
}
