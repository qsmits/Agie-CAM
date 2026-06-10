import { describe, it, expect, beforeEach } from 'vitest';
import { uiStore } from '../src/stores/ui.svelte';
import type { SidebarBlockKey } from '../src/stores/ui.svelte';

describe('UiStore', () => {
  beforeEach(() => {
    // Reset store state before each test.
    uiStore.openDialogs = [];
    uiStore.positions = {};
    uiStore.sidebarCollapsed = { toolpaths: false, layers: true };
  });

  // ─── openToolpath ────────────────────────────────────────────────────────
  it('openToolpath adds a dialog ref with key tp:<id>', () => {
    uiStore.openToolpath('tp1');
    expect(uiStore.openDialogs).toHaveLength(1);
    expect(uiStore.openDialogs[0]).toMatchObject({ key: 'tp:tp1', kind: 'toolpath', toolpathId: 'tp1' });
  });

  it('openToolpath twice with same id does not duplicate — brings to front', () => {
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    uiStore.openToolpath('tp1');
    // tp1 re-opened: should now be topmost (last), no duplicate
    expect(uiStore.openDialogs).toHaveLength(2);
    expect(uiStore.openDialogs[1].key).toBe('tp:tp1');
    expect(uiStore.openDialogs[0].key).toBe('tp:tp2');
  });

  it('openToolpath with different ids opens multiple dialogs', () => {
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    uiStore.openToolpath('tp3');
    expect(uiStore.openDialogs).toHaveLength(3);
  });

  // ─── openPiece ───────────────────────────────────────────────────────────
  it('openPiece adds a piece dialog', () => {
    uiStore.openPiece();
    expect(uiStore.openDialogs).toHaveLength(1);
    expect(uiStore.openDialogs[0]).toMatchObject({ key: 'piece', kind: 'piece' });
  });

  it('openPiece twice does not duplicate — brings to front', () => {
    uiStore.openToolpath('tp1');
    uiStore.openPiece();
    uiStore.openPiece();
    expect(uiStore.openDialogs).toHaveLength(2);
    expect(uiStore.openDialogs[1].key).toBe('piece');
  });

  // ─── mixed open ─────────────────────────────────────────────────────────
  it('piece and toolpath dialogs can coexist', () => {
    uiStore.openPiece();
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    expect(uiStore.openDialogs).toHaveLength(3);
    const keys = uiStore.openDialogs.map((d) => d.key);
    expect(keys).toContain('piece');
    expect(keys).toContain('tp:tp1');
    expect(keys).toContain('tp:tp2');
  });

  // ─── close ───────────────────────────────────────────────────────────────
  it('close(key) removes that specific dialog', () => {
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    uiStore.close('tp:tp1');
    expect(uiStore.openDialogs).toHaveLength(1);
    expect(uiStore.openDialogs[0].key).toBe('tp:tp2');
  });

  it('close(key) for non-open key is a no-op', () => {
    uiStore.openToolpath('tp1');
    uiStore.close('tp:does-not-exist');
    expect(uiStore.openDialogs).toHaveLength(1);
  });

  // ─── closeTop ────────────────────────────────────────────────────────────
  it('closeTop removes the last (topmost) dialog and returns true', () => {
    uiStore.openToolpath('tp1');
    uiStore.openPiece();
    const closed = uiStore.closeTop();
    expect(closed).toBe(true);
    expect(uiStore.openDialogs).toHaveLength(1);
    expect(uiStore.openDialogs[0].key).toBe('tp:tp1');
  });

  it('closeTop returns false when no dialogs are open', () => {
    const closed = uiStore.closeTop();
    expect(closed).toBe(false);
  });

  it('closeTop closes one at a time in z-order (topmost first)', () => {
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    uiStore.openPiece();
    // piece is topmost
    uiStore.closeTop();
    expect(uiStore.openDialogs.map((d) => d.key)).toEqual(['tp:tp1', 'tp:tp2']);
    uiStore.closeTop();
    expect(uiStore.openDialogs.map((d) => d.key)).toEqual(['tp:tp1']);
  });

  // ─── bringToFront ────────────────────────────────────────────────────────
  it('bringToFront moves the dialog to the end of the array', () => {
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    uiStore.openToolpath('tp3');
    uiStore.bringToFront('tp:tp1');
    expect(uiStore.openDialogs.map((d) => d.key)).toEqual(['tp:tp2', 'tp:tp3', 'tp:tp1']);
  });

  it('bringToFront on the already-topmost dialog is a no-op (order unchanged)', () => {
    uiStore.openToolpath('tp1');
    uiStore.openToolpath('tp2');
    uiStore.bringToFront('tp:tp2');
    expect(uiStore.openDialogs.map((d) => d.key)).toEqual(['tp:tp1', 'tp:tp2']);
  });

  // ─── isOpen ──────────────────────────────────────────────────────────────
  it('isOpen returns true for open key, false for closed', () => {
    uiStore.openPiece();
    expect(uiStore.isOpen('piece')).toBe(true);
    expect(uiStore.isOpen('tp:tp1')).toBe(false);
  });

  // ─── position persistence ────────────────────────────────────────────────
  it('setPosition stores position and positionFor retrieves it by key', () => {
    uiStore.setPosition('tp:tp1', 10, 20);
    expect(uiStore.positionFor('tp:tp1')).toEqual({ x: 10, y: 20 });
  });

  it('positionFor returns null for unsaved key', () => {
    uiStore.setPosition('tp:tp1', 10, 20);
    expect(uiStore.positionFor('piece')).toBeNull();
  });

  it('positions survive close and reopen', () => {
    uiStore.setPosition('tp:tp1', 10, 20);
    uiStore.openToolpath('tp1');
    uiStore.close('tp:tp1');
    uiStore.openToolpath('tp1');
    expect(uiStore.positionFor('tp:tp1')).toEqual({ x: 10, y: 20 });
  });

  it('different dialog keys have independent positions', () => {
    uiStore.setPosition('piece', 5, 10);
    uiStore.setPosition('tp:tp1', 100, 200);
    expect(uiStore.positionFor('piece')).toEqual({ x: 5, y: 10 });
    expect(uiStore.positionFor('tp:tp1')).toEqual({ x: 100, y: 200 });
  });

  // ─── sidebarCollapsed ────────────────────────────────────────────────────
  it('default collapse state: toolpaths expanded, layers collapsed', () => {
    expect(uiStore.isSidebarCollapsed('toolpaths')).toBe(false);
    expect(uiStore.isSidebarCollapsed('layers')).toBe(true);
  });

  it('toggleSidebar flips the collapsed state', () => {
    uiStore.toggleSidebar('toolpaths');
    expect(uiStore.isSidebarCollapsed('toolpaths')).toBe(true);
    uiStore.toggleSidebar('toolpaths');
    expect(uiStore.isSidebarCollapsed('toolpaths')).toBe(false);
  });

  it('toggleSidebar collapses layers when toggled from default', () => {
    expect(uiStore.isSidebarCollapsed('layers')).toBe(true);
    uiStore.toggleSidebar('layers');
    expect(uiStore.isSidebarCollapsed('layers')).toBe(false);
  });

  it('toggleSidebar blocks are independent', () => {
    uiStore.toggleSidebar('toolpaths');
    expect(uiStore.isSidebarCollapsed('toolpaths')).toBe(true);
    expect(uiStore.isSidebarCollapsed('layers')).toBe(true); // unchanged
  });

  it('SidebarBlockKey type covers toolpaths and layers', () => {
    const keys: SidebarBlockKey[] = ['toolpaths', 'layers'];
    for (const k of keys) {
      expect(typeof uiStore.isSidebarCollapsed(k)).toBe('boolean');
    }
  });
});
