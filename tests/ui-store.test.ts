import { describe, it, expect, beforeEach } from 'vitest';
import { uiStore } from '../src/stores/ui.svelte';

describe('UiStore', () => {
  beforeEach(() => {
    // Reset store state before each test
    uiStore.open = null;
    uiStore.toolpathId = null;
    uiStore.positions = {};
  });

  it('openToolpath sets open="toolpath" and toolpathId', () => {
    uiStore.openToolpath('tp1');
    expect(uiStore.open).toBe('toolpath');
    expect(uiStore.toolpathId).toBe('tp1');
  });

  it('openPiece sets open="piece" (one-at-a-time)', () => {
    uiStore.openToolpath('tp1');
    uiStore.openPiece();
    expect(uiStore.open).toBe('piece');
    expect(uiStore.toolpathId).toBeNull();
  });

  it('close() resets open to null and toolpathId to null', () => {
    uiStore.openToolpath('tp1');
    uiStore.close();
    expect(uiStore.open).toBeNull();
    expect(uiStore.toolpathId).toBeNull();
  });

  it('setPosition stores position and positionFor retrieves it', () => {
    uiStore.setPosition('toolpath', 10, 20);
    const pos = uiStore.positionFor('toolpath');
    expect(pos).toEqual({ x: 10, y: 20 });
  });

  it('positionFor returns null for unsaved kind', () => {
    uiStore.setPosition('toolpath', 10, 20);
    const pos = uiStore.positionFor('piece');
    expect(pos).toBeNull();
  });

  it('positions survive close() and reopen', () => {
    uiStore.setPosition('toolpath', 10, 20);
    uiStore.openToolpath('tp1');
    uiStore.close();
    uiStore.openToolpath('tp2');
    const pos = uiStore.positionFor('toolpath');
    expect(pos).toEqual({ x: 10, y: 20 });
  });
});
