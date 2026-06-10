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
      const H = window.innerHeight;
      // Clamp so a long cascade can't walk the dialog off-screen.
      posX = Math.max(16, W - 380 - 16 - cascade);
      posY = Math.min(H - 120, 60 + cascade);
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
  <!-- svelte-ignore a11y_interactive_supports_focus -->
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
    <!-- svelte-ignore a11y_no_static_element_interactions -->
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
