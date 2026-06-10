// src/stores/ui.svelte.ts
/**
 * Global floating-dialog state.
 *
 * Invariant: only one dialog open at a time.
 * Opening 'toolpath' while 'piece' is open automatically closes 'piece', and vice versa.
 *
 * positions: remembers the last drag position per dialog kind within the session.
 * Default position is set by FloatingDialog.svelte on first mount (top-right of viewer).
 */

export type DialogKind = 'toolpath' | 'piece';

class UiStore {
  open = $state<DialogKind | null>(null);
  /** ID of the toolpath whose dialog is open (for 'toolpath' kind). */
  toolpathId = $state<string | null>(null);
  /** Per-kind remembered positions (screen px from top-left of viewport). */
  positions = $state<Record<string, { x: number; y: number }>>({});

  openToolpath(id: string) {
    this.toolpathId = id;
    this.open = 'toolpath';
  }

  openPiece() {
    this.toolpathId = null;
    this.open = 'piece';
  }

  close() {
    this.open = null;
    this.toolpathId = null;
  }

  setPosition(kind: DialogKind, x: number, y: number) {
    this.positions = { ...this.positions, [kind]: { x, y } };
  }

  positionFor(kind: DialogKind): { x: number; y: number } | null {
    return this.positions[kind] ?? null;
  }
}

export const uiStore = new UiStore();
