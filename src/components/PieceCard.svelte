<!--
  PieceCard.svelte
  Compact summary line for piece setup. Click → open PieceDialog.
-->
<script lang="ts">
  import { pieceStore } from '../stores/piece.svelte';
  import { uiStore } from '../stores/ui.svelte';
  let p = $derived(pieceStore.setup);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="piece-card" onclick={() => uiStore.openPiece()} title="Click to edit piece setup">
  <span class="label">Piece</span>
  <span class="summary">
    {p.partName || '(no name)'}
    {#if p.material}&nbsp;· {p.material}{/if}
    {#if p.thread}&nbsp;· {p.thread}{/if}
    {#if p.height}&nbsp;· {p.height} mm{/if}
  </span>
  <button class="edit-btn" title="Edit piece setup" onclick={(e) => { e.stopPropagation(); uiStore.openPiece(); }}>✎</button>
</div>

<style>
  .piece-card {
    display: flex; align-items: center; gap: 0.5rem;
    padding: 0.4rem 1rem;
    border-bottom: 1px solid #ddd;
    cursor: pointer;
    background: white;
    font-size: 0.8rem;
  }
  .piece-card:hover { background: #f5f5ff; }
  .label { font-weight: 600; color: #444; flex-shrink: 0; }
  .summary { color: #666; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .edit-btn { background: none; border: none; color: #888; cursor: pointer; font-size: 0.9rem; padding: 0 0.2rem; flex-shrink: 0; }
  .edit-btn:hover { color: #4a6fcc; }
</style>
