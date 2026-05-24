import type { DxfDocument } from '../dxf/types';

class DocStore {
  doc = $state<DxfDocument | null>(null);
  setDoc(d: DxfDocument | null) { this.doc = d; }
}

export const documentStore = new DocStore();
