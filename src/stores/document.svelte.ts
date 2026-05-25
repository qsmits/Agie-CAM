import type { DxfDocument, Entity, Point } from '../dxf/types';

class DocStore {
  doc = $state<DxfDocument | null>(null);
  /** SHA-256 of the original DXF text — used as the persistence key. */
  hash = $state<string | null>(null);
  /** Raw DXF text the document was parsed from.  Kept so we can bundle it
   *  into the .agp project file for self-contained portability. */
  rawText = $state<string | null>(null);
  setDoc(d: DxfDocument | null, hash: string | null = null, rawText: string | null = null) {
    this.doc = d;
    this.hash = hash;
    this.rawText = rawText;
  }

  /** Hard-delete an entity from the loaded document. Reload to restore. */
  deleteEntity(id: string) {
    if (!this.doc) return;
    const filtered = this.doc.entities.filter((e) => e.id !== id);
    if (filtered.length === this.doc.entities.length) return;
    this.doc = { ...this.doc, entities: filtered };
  }

  /**
   * Move an open entity's endpoint to a new point. Supported entity types:
   * LINE (which = 'first' | 'second') and open POLYLINE (which = 'first'
   * for vertex 0, 'second' for the last vertex).  ARCs are not supported
   * because moving an arc endpoint also changes its radius — needs separate
   * tooling.  No-op on closed polylines.
   */
  moveEndpoint(id: string, which: 'first' | 'second', to: Point) {
    if (!this.doc) return;
    const entities = this.doc.entities.map((e): Entity => {
      if (e.id !== id) return e;
      if (e.type === 'LINE') {
        return which === 'first'
          ? { ...e, start: { x: to.x, y: to.y } }
          : { ...e, end: { x: to.x, y: to.y } };
      }
      if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && !e.closed) {
        const verts = e.vertices.slice();
        const idx = which === 'first' ? 0 : verts.length - 1;
        verts[idx] = { ...verts[idx], x: to.x, y: to.y };
        return { ...e, vertices: verts };
      }
      return e;   // ARC, CIRCLE, closed polyline → not supported here
    });
    this.doc = { ...this.doc, entities };
  }
}

export const documentStore = new DocStore();
