/**
 * Per-layer visibility filter.  Hidden entities don't render in the viewer
 * and can't be clicked, but they remain in the document model so the user
 * can toggle them back on at any time.
 *
 * Hidden state is persisted in the sidecar project (keyed by DXF hash) and
 * reset on every new DXF load so unrelated files don't share filters.
 */
class LayersStore {
  /** Layer names that the user has explicitly HIDDEN.  Empty = all visible. */
  hidden = $state<Set<string>>(new Set());

  isVisible(layer: string): boolean {
    return !this.hidden.has(layer);
  }

  toggle(layer: string) {
    const next = new Set(this.hidden);
    if (next.has(layer)) next.delete(layer);
    else next.add(layer);
    this.hidden = next;
  }

  showAll() {
    this.hidden = new Set();
  }

  reset() {
    this.hidden = new Set();
  }
}

export const layersStore = new LayersStore();
