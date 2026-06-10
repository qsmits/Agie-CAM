# Multi-Dialog + Close-Button Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the dead close button in FloatingDialog and replace the single-dialog store with a multi-dialog system supporting simultaneous piece + multiple toolpath dialogs with cascade positioning and z-ordering.

**Architecture:** Redesign `ui.svelte.ts` to hold an ordered array of `DialogRef` objects (array order = z-order). `FloatingDialog` gains a `dialogKey` prop and derives its z-index from its position in that array, calling `bringToFront` on any internal pointerdown. `ToolpathDialog` becomes a prop-driven per-instance component; `App.svelte` renders `{#each}` over open toolpath dialogs. Esc is centralised in `App.svelte`'s existing `onKey` handler (FloatingDialog's own Esc handler removed). The close-button bug is fixed by bailing early from the header's `onpointerdown` when the event target is inside `.close-btn`.

**Tech Stack:** Svelte 5 runes, TypeScript, Vitest

---

## File Map

| File | Action | What changes |
|------|--------|--------------|
| `src/stores/ui.svelte.ts` | Rewrite | New `DialogRef[]` API: `openDialogs`, `openToolpath`, `openPiece`, `close`, `closeTop`, `bringToFront`, `isOpen`, `positionFor`, `setPosition` |
| `src/components/FloatingDialog.svelte` | Modify | `kind` prop → `dialogKey: string`; z-index from store index; `bringToFront` on pointerdown; remove own Esc handler; cascade default position |
| `src/components/ToolpathDialog.svelte` | Modify | Receives `toolpathId: string` as prop instead of reading from store; `dialogKey` derived as `tp:<toolpathId>` |
| `src/components/PieceDialog.svelte` | Modify | Uses `isOpen('piece')` and `close('piece')` instead of `uiStore.open === 'piece'` / `uiStore.close()` |
| `src/App.svelte` | Modify | Render `{#each}` over open toolpath dialogs; update Esc handler to `closeTop()`; update single `uiStore.close()` call site |
| `tests/ui-store.test.ts` | Rewrite | New API: multi-open, bring-to-front order, closeTop, position per key, reopen-brings-to-front, no duplicate |

---

## Task 1: Fix the close-button bug in FloatingDialog (BUG 1)

**Files:**
- Modify: `src/components/FloatingDialog.svelte`

### Root cause confirmation
The header `<div>` has `onpointerdown={onHeaderPointerDown}`. That handler calls `(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)` and `e.preventDefault()`. The `×` button sits inside that header div. When clicked, the pointerdown fires on the header first (bubbling up), captures the pointer, and `preventDefault()` suppresses the subsequent `click` event — so the button's `onclick` never fires.

- [ ] **Step 1: Apply the bail-out fix**

In `src/components/FloatingDialog.svelte`, find `onHeaderPointerDown` (around line 76) and add the bail-out as the very first check inside the function, before anything else:

```typescript
function onHeaderPointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('.close-btn')) return;
  if (e.button !== 0) return;
  dragging = true;
  dragOrigin = { mx: e.clientX, my: e.clientY, px: posX, py: posY };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  e.preventDefault();
}
```

- [ ] **Step 2: Verify no new build warnings**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1 | tail -20
```

Expected: build succeeds, exactly 3 pre-existing warnings (App.svelte dragover, Viewer.svelte svg, FloatingDialog pointerdown). No new warnings.

- [ ] **Step 3: Commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add src/components/FloatingDialog.svelte && git commit -m "fix(dialog): close button no longer swallowed by header pointerdown capture"
```

---

## Task 2: Redesign ui.svelte.ts for multiple dialogs

**Files:**
- Rewrite: `src/stores/ui.svelte.ts`

- [ ] **Step 1: Write the new store**

Replace the entire file with:

```typescript
// src/stores/ui.svelte.ts
/**
 * Global floating-dialog state — multiple dialogs open simultaneously.
 *
 * openDialogs: ordered array; last item = topmost (highest z-index).
 * key: 'piece' for the piece dialog, 'tp:<toolpathId>' for toolpath dialogs.
 * positions: keyed by dialog key, persists within the session.
 */

export type DialogKind = 'toolpath' | 'piece';

export type DialogRef = {
  key: string;
  kind: DialogKind;
  toolpathId?: string;
};

class UiStore {
  openDialogs = $state<DialogRef[]>([]);
  /** Per-key remembered positions (screen px from top-left of viewport). */
  positions = $state<Record<string, { x: number; y: number }>>({});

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
```

- [ ] **Step 2: Check TypeScript compiles**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1 | head -40
```

Expected: errors (other files still reference old API). That is expected — we fix them in subsequent tasks. Verify the store file itself has no errors by checking that errors reference OTHER files only.

---

## Task 3: Update tests/ui-store.test.ts for the new API

**Files:**
- Rewrite: `tests/ui-store.test.ts`

- [ ] **Step 1: Replace the test file**

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { uiStore } from '../src/stores/ui.svelte';

describe('UiStore', () => {
  beforeEach(() => {
    // Reset store state before each test.
    uiStore.openDialogs = [];
    uiStore.positions = {};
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
});
```

- [ ] **Step 2: Run tests (expect failures — store updated, components not yet)**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/ui-store.test.ts 2>&1 | tail -30
```

Expected: all ui-store tests PASS (store is self-contained). Other test files may fail because component imports still reference old API — that is fine at this point.

---

## Task 4: Update FloatingDialog.svelte — dialogKey prop, z-index, bringToFront, cascade, remove Esc

**Files:**
- Modify: `src/components/FloatingDialog.svelte`

- [ ] **Step 1: Rewrite the component**

Replace the entire file content with:

```svelte
<!--
  FloatingDialog.svelte
  Draggable-by-header floating panel. Canvas stays interactive (no backdrop).
  Defaults to top-right of viewport, cascaded by dialog index.
  Position clamped to viewport on drag.
  ✕ closes the dialog via onClose prop.
  Esc is handled centrally in App.svelte — NOT here.

  Props:
    dialogKey   — unique key matching uiStore (e.g. 'piece' or 'tp:tp1')
    title       — header text
    open        — controlled open state (parent drives this)
    onClose     — called when user clicks ✕
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import { uiStore } from '../stores/ui.svelte';

  let { dialogKey, title, open, onClose, children }: {
    dialogKey: string;
    title: string;
    open: boolean;
    onClose: () => void;
    children: Snippet;
  } = $props();

  // Position state (screen px). Initialized on mount from store or cascaded top-right default.
  let posX = $state(0);
  let posY = $state(0);
  let initialized = $state(false);

  let dialogEl = $state<HTMLDivElement | null>(null);

  onMount(() => {
    const saved = uiStore.positionFor(dialogKey);
    if (saved) {
      posX = saved.x;
      posY = saved.y;
    } else {
      // Cascade: offset each new dialog 24px down-left from the previous one
      // so they don't fully overlap. Index = position in current openDialogs array.
      const idx = uiStore.openDialogs.findIndex((d) => d.key === dialogKey);
      const cascade = Math.max(0, idx) * 24;
      const W = window.innerWidth;
      posX = W - 380 - 16 - cascade;   // 380px dialog width, 16px margin
      posY = 60 + cascade;              // below toolbar
    }
    initialized = true;
  });

  // Clamp to viewport whenever window resizes.
  $effect(() => {
    if (!initialized) return;
    const k = dialogKey;
    const clamp = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const dw = dialogEl?.offsetWidth ?? 360;
      const dh = dialogEl?.offsetHeight ?? 300;
      posX = Math.max(0, Math.min(W - dw, posX));
      posY = Math.max(0, Math.min(H - dh, posY));
      uiStore.setPosition(k, posX, posY);
    };
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  });

  // Z-index: base 50 + position in openDialogs array (topmost = last = highest z).
  let zIndex = $derived.by(() => {
    const idx = uiStore.openDialogs.findIndex((d) => d.key === dialogKey);
    return 50 + (idx >= 0 ? idx : 0);
  });

  // Drag state.
  let dragging = $state(false);
  let dragOrigin = { mx: 0, my: 0, px: 0, py: 0 };

  function onHeaderPointerDown(e: PointerEvent) {
    // BUG FIX: bail out when pointer is on (or inside) the close button so
    // setPointerCapture + preventDefault don't suppress the click event.
    if ((e.target as HTMLElement).closest('.close-btn')) return;
    if (e.button !== 0) return;
    dragging = true;
    dragOrigin = { mx: e.clientX, my: e.clientY, px: posX, py: posY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    const rawX = dragOrigin.px + (e.clientX - dragOrigin.mx);
    const rawY = dragOrigin.py + (e.clientY - dragOrigin.my);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dw = dialogEl?.offsetWidth ?? 360;
    const dh = dialogEl?.offsetHeight ?? 300;
    posX = Math.max(0, Math.min(W - dw, rawX));
    posY = Math.max(0, Math.min(H - dh, rawY));
  }

  function onPointerUp() {
    if (dragging) {
      dragging = false;
      uiStore.setPosition(dialogKey, posX, posY);
    }
  }

  function onDialogPointerDown() {
    // Bring this dialog to front whenever the user interacts with it.
    uiStore.bringToFront(dialogKey);
  }
</script>

<svelte:window onpointermove={onPointerMove} onpointerup={onPointerUp} />

{#if open && initialized}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="floating-dialog"
    class:dragging
    style="left: {posX}px; top: {posY}px; z-index: {zIndex};"
    bind:this={dialogEl}
    role="dialog"
    aria-modal="false"
    aria-label={title}
    onpointerdown={onDialogPointerDown}
  >
    <div
      class="dialog-header"
      onpointerdown={onHeaderPointerDown}
    >
      <span class="dialog-title">{title}</span>
      <button class="close-btn" onclick={onClose} title="Close (Esc)" aria-label="Close">×</button>
    </div>
    <div class="dialog-body">
      {@render children()}
    </div>
  </div>
{/if}

<style>
  .floating-dialog {
    position: fixed;
    background: white;
    color: #222;
    border-radius: 6px;
    box-shadow: 0 4px 24px rgba(0, 0, 0, 0.18);
    width: 360px;
    max-height: calc(100vh - 80px);
    display: flex;
    flex-direction: column;
    font-size: 0.9rem;
    line-height: 1.4;
    pointer-events: auto;
  }
  .dragging { user-select: none; }
  .dialog-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0.75rem;
    background: #f4f4f4;
    border-bottom: 1px solid #ddd;
    border-radius: 6px 6px 0 0;
    cursor: grab;
    flex-shrink: 0;
  }
  .dragging .dialog-header { cursor: grabbing; }
  .dialog-title {
    font-weight: 600;
    font-size: 0.85rem;
    color: #333;
    user-select: none;
  }
  .close-btn {
    border: none;
    background: none;
    font-size: 1.3rem;
    cursor: pointer;
    color: #888;
    padding: 0 0.25rem;
    line-height: 1;
  }
  .close-btn:hover { color: #222; }
  .dialog-body {
    overflow-y: auto;
    padding: 0.75rem 1rem;
    flex: 1;
  }
</style>
```

Note: the `z-index` is now inline style. The `z-index: 200` is removed from CSS; it is set dynamically. The pre-existing `a11y_no_noninteractive_element_interactions` warning on the outer `<div>` is retained (svelte-ignore already present).

The `onpointerdown={onDialogPointerDown}` on the outer dialog div is what the task description mentioned as the pre-existing FloatingDialog pointerdown warning — verify this does not add a NEW warning (the warning was `a11y_no_noninteractive_element_interactions` on the div, which has the svelte-ignore comment above it).

- [ ] **Step 2: Verify no new warnings**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1 | grep -i warn
```

Expected: exactly 3 lines (App.svelte dragover, Viewer.svelte svg, FloatingDialog pointerdown). No new lines.

---

## Task 5: Update ToolpathDialog.svelte — prop-driven, dialogKey derived

**Files:**
- Modify: `src/components/ToolpathDialog.svelte`

- [ ] **Step 1: Replace the script block and FloatingDialog usage**

Replace just the `<script>` block and the `<FloatingDialog ...>` opening tag. The inner content (form body + `<style>`) stays identical.

New `<script lang="ts">` block (lines 1–35):

```svelte
<script lang="ts">
  import FloatingDialog from './FloatingDialog.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { uiStore } from '../stores/ui.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { autoPiercePoint } from '../chain/pierce';
  import { resolvedWalkOrientation } from '../chain/orientation';

  /** ID of the toolpath this instance displays. */
  let { toolpathId }: { toolpathId: string } = $props();

  const store = toolpathsStore;
  const PRESET_NAMES = Object.keys(QUALITY_PRESETS);

  let dialogKey = $derived(`tp:${toolpathId}`);
  let t = $derived(store.toolpaths.find((x) => x.id === toolpathId) ?? null);

  /** The auto pierce position for the current toolpath (used in 'reset to auto' hint). */
  let autoPierceDisplay = $derived.by(() => {
    if (!t) return null;
    const resolved = store.resolveFull(t);
    if (resolved.kind === 'invalid') return null;
    const ccw = resolved.kind === 'closed'
      ? (resolvedWalkOrientation(resolved)?.ccw ?? true)
      : true;
    const ap = autoPiercePoint(resolved, t.cut, ccw);
    return ap;
  });
</script>
```

New `<FloatingDialog ...>` opening tag (replacing line 37–42 of the original):

```svelte
<FloatingDialog
  {dialogKey}
  title={t ? (t.name || 'Toolpath') + ' — settings' : 'Toolpath settings'}
  open={t !== null}
  onClose={() => uiStore.close(dialogKey)}
>
```

Note: `open` is now simply `t !== null` — if the toolpath is deleted, `t` becomes null, the dialog closes automatically. The `uiStore.close(dialogKey)` is still called on ✕ click so the store state is cleaned up.

- [ ] **Step 2: Verify TypeScript**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1 | grep ToolpathDialog
```

Expected: no errors for ToolpathDialog.

---

## Task 6: Update PieceDialog.svelte — isOpen/close(key) API

**Files:**
- Modify: `src/components/PieceDialog.svelte`

- [ ] **Step 1: Update the script block and FloatingDialog usage**

In `src/components/PieceDialog.svelte`, replace lines 24 and 39:

Old line 24:
```typescript
  let open = $derived(uiStore.open === 'piece');
```

New line 24:
```typescript
  let open = $derived(uiStore.isOpen('piece'));
```

Old line 39:
```svelte
<FloatingDialog kind="piece" title="Piece setup" open={open} onClose={() => uiStore.close()}>
```

New line 39:
```svelte
<FloatingDialog dialogKey="piece" title="Piece setup" {open} onClose={() => uiStore.close('piece')}>
```

---

## Task 7: Update App.svelte — each loop + Esc handler

**Files:**
- Modify: `src/App.svelte`

- [ ] **Step 1: Add ToolpathDialog import guard and update onKey**

In the `<script>` block, find the Esc handling in `onKey` (around line 395–398):

Old:
```typescript
    if (e.key === 'Escape') {
      if (helpOpen) { helpOpen = false; e.preventDefault(); return; }
      snapSource = null; uiStore.close(); e.preventDefault();
    }
```

New:
```typescript
    if (e.key === 'Escape') {
      if (helpOpen) { helpOpen = false; e.preventDefault(); return; }
      if (uiStore.closeTop()) { e.preventDefault(); return; }
      snapSource = null; e.preventDefault();
    }
```

- [ ] **Step 2: Replace the single ToolpathDialog mount with an {#each}**

In the template section, find (around line 473–474):
```svelte
      <ToolpathDialog />
      <PieceDialog />
```

Replace with:
```svelte
      {#each uiStore.openDialogs.filter((d) => d.kind === 'toolpath') as ref (ref.key)}
        <ToolpathDialog toolpathId={ref.toolpathId!} />
      {/each}
      <PieceDialog />
```

- [ ] **Step 3: Verify TypeScript compiles cleanly**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
```

Expected: no errors.

- [ ] **Step 4: Verify build warnings count**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1 | grep -i warn
```

Expected: exactly 3 warnings (App.svelte dragover, Viewer.svelte svg, FloatingDialog pointerdown).

---

## Task 8: Full verification

**Files:** none — verification only

- [ ] **Step 1: Run full test suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -20
```

Expected: all 425+ tests pass (count may be slightly higher after new store tests added).

- [ ] **Step 2: TypeScript clean**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
```

Expected: no output (exit 0).

- [ ] **Step 3: Build clean**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1 | tail -10
```

Expected: build succeeds, exactly 3 pre-existing warnings.

- [ ] **Step 4: Verify all uiStore call sites compile**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && grep -rn "uiStore\." src/ 
```

Review the output. Every call should use one of: `openToolpath`, `openPiece`, `close`, `closeTop`, `bringToFront`, `isOpen`, `setPosition`, `positionFor`, `openDialogs`. No remaining references to `uiStore.open`, `uiStore.toolpathId`, or the old `uiStore.close()` with no argument (in non-PieceDialog contexts).

---

## Task 9: Commit

- [ ] **Step 1: Stage and commit all changes**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add \
  src/stores/ui.svelte.ts \
  src/components/FloatingDialog.svelte \
  src/components/ToolpathDialog.svelte \
  src/components/PieceDialog.svelte \
  src/App.svelte \
  tests/ui-store.test.ts && \
git commit -m "$(cat <<'EOF'
feat(ui): multiple floating dialogs with cascade + z-order; fix dead close button

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step 2: Verify commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git log --oneline -3
```

Expected: the new commit appears at the top.

---

## Self-Review

### Spec coverage check

| Requirement | Covered by |
|-------------|-----------|
| BUG 1: close button swallowed by pointerdown capture | Task 1 + Task 4 (`closest('.close-btn')` bail-out) |
| Root cause diagnosis reported | Task 1, Step 1 (explanation written) |
| `DialogRef` type with `key`, `kind`, `toolpathId?` | Task 2 |
| `openDialogs: DialogRef[]` in store | Task 2 |
| `openToolpath(id)` — brings to front if already open | Task 2 |
| `openPiece()` — brings to front if already open | Task 2 |
| `close(key)` | Task 2 |
| `closeTop()` returns bool | Task 2 |
| `bringToFront(key)` | Task 2 |
| `isOpen(key)` | Task 2 |
| `positions` keyed by dialog key | Task 2 |
| `setPosition(key, x, y)` | Task 2 |
| `positionFor(key)` | Task 2 |
| `dialogKey` prop on FloatingDialog (was `kind`) | Task 4 |
| z-index = 50 + array index | Task 4 |
| `bringToFront` on any pointerdown inside dialog | Task 4 |
| Cascade default position (24px × index) | Task 4 |
| FloatingDialog's own Esc handler removed | Task 4 (handler not present in new file) |
| ToolpathDialog receives `toolpathId` as prop | Task 5 |
| ToolpathDialog auto-closes when toolpath deleted (t becomes null) | Task 5 |
| PieceDialog uses `isOpen('piece')` | Task 6 |
| App.svelte renders `{#each}` over toolpath dialogs | Task 7 |
| Esc: help first, then `closeTop()`, then snapSource | Task 7 |
| Tests: multi-open, bring-to-front, closeTop, position per key, reopen-no-duplicate | Task 3 |
| `npm test` passes | Task 8 |
| `npx tsc --noEmit` clean | Task 8 |
| `npm run build` — 3 pre-existing warnings only | Task 8 |
| Commit message matches spec | Task 9 |

### Placeholder scan
No "TBD", "TODO", or vague steps. All code blocks are complete.

### Type consistency check
- `DialogRef.key` — used consistently as `string` throughout all tasks.
- `dialogKey` prop on FloatingDialog — passed as `{dialogKey}` from ToolpathDialog (derived as `` `tp:${toolpathId}` ``), as literal `"piece"` from PieceDialog.
- `uiStore.close(key: string)` — called as `uiStore.close(dialogKey)` in ToolpathDialog and `uiStore.close('piece')` in PieceDialog. Consistent.
- `uiStore.closeTop()` — called in App.svelte `onKey`. Returns `boolean`. Used in `if (uiStore.closeTop())`. Consistent.
- `positionFor(key: string)` — called with `dialogKey` (string) in FloatingDialog. Consistent.
- `setPosition(key: string, x, y)` — called with `dialogKey` in FloatingDialog. Consistent.
