import type { DxfDocument } from '../dxf/types';

class DocStore {
  doc = $state<DxfDocument | null>(null);
  setDoc(d: DxfDocument | null) { this.doc = d; }

  /** Hard-delete an entity from the loaded document. Reload to restore. */
  deleteEntity(id: string) {
    if (!this.doc) return;
    const filtered = this.doc.entities.filter((e) => e.id !== id);
    if (filtered.length === this.doc.entities.length) return;
    this.doc = { ...this.doc, entities: filtered };
  }
}

export const documentStore = new DocStore();
