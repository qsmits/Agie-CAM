// src/stores/ui.svelte.ts
/**
 * Global floating-dialog state — multiple dialogs open simultaneously.
 *
 * openDialogs: ordered array; last item = topmost (highest z-index).
 * key: 'piece' for the piece dialog, 'tp:<toolpathId>' for toolpath dialogs.
 * positions: keyed by dialog key, persists within the session.
 *
 * sidebarCollapsed: per-block collapse state for the floating sidebar overlay.
 * Keys: 'toolpaths' | 'layers'. Default: toolpaths=false (expanded), layers=true (collapsed).
 */

export type DialogKind = 'toolpath' | 'piece';

export type DialogRef = {
  key: string;
  kind: DialogKind;
  toolpathId?: string;
};

export type SidebarBlockKey = 'toolpaths' | 'layers';

class UiStore {
  openDialogs = $state<DialogRef[]>([]);
  /** Per-key remembered positions (screen px from top-left of viewport). */
  positions = $state<Record<string, { x: number; y: number }>>({});
  /** Collapsed state for each floating sidebar block. */
  sidebarCollapsed = $state<Record<SidebarBlockKey, boolean>>({
    toolpaths: false,
    layers: true,
  });

  /** Toggle collapse state of a sidebar block. */
  toggleSidebar(key: SidebarBlockKey) {
    this.sidebarCollapsed = { ...this.sidebarCollapsed, [key]: !this.sidebarCollapsed[key] };
  }

  /** True if a sidebar block is collapsed. */
  isSidebarCollapsed(key: SidebarBlockKey): boolean {
    return this.sidebarCollapsed[key];
  }

  /** Open or bring-to-front a toolpath dialog. */
  openToolpath(id: string) {
    const key = `tp:${id}`;
    const existing = this.openDialogs.findIndex((d) => d.key === key);
    if (existing >= 0) {
      this.bringToFront(key);
    } else {
      this.openDialogs = [...this.openDialogs, { key, kind: 'toolpath', toolpathId: id }];
    }
  }

  /** Open or bring-to-front the piece dialog. */
  openPiece() {
    const key = 'piece';
    const existing = this.openDialogs.findIndex((d) => d.key === key);
    if (existing >= 0) {
      this.bringToFront(key);
    } else {
      this.openDialogs = [...this.openDialogs, { key, kind: 'piece' }];
    }
  }

  /** Close a specific dialog by key. */
  close(key: string) {
    this.openDialogs = this.openDialogs.filter((d) => d.key !== key);
  }

  /**
   * Close the topmost dialog (last in array).
   * Returns true if a dialog was closed, false if none were open.
   */
  closeTop(): boolean {
    if (this.openDialogs.length === 0) return false;
    this.openDialogs = this.openDialogs.slice(0, -1);
    return true;
  }

  /** Move the dialog with key to the top (end of array = highest z). */
  bringToFront(key: string) {
    const idx = this.openDialogs.findIndex((d) => d.key === key);
    if (idx < 0) return;
    const item = this.openDialogs[idx];
    const rest = this.openDialogs.filter((d) => d.key !== key);
    this.openDialogs = [...rest, item];
  }

  /** True if a dialog with this key is currently open. */
  isOpen(key: string): boolean {
    return this.openDialogs.some((d) => d.key === key);
  }

  setPosition(key: string, x: number, y: number) {
    this.positions = { ...this.positions, [key]: { x, y } };
  }

  positionFor(key: string): { x: number; y: number } | null {
    return this.positions[key] ?? null;
  }
}

export const uiStore = new UiStore();
