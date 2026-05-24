<script lang="ts">
  import { pieceStore } from '../stores/piece.svelte';

  // Common material codes from /VMI_DATA/CUT/TECHDB/MACHINES.INI on the dump.
  const MATERIALS = [
    { code: '0001', label: 'Cold die steel' },
    { code: '0011', label: 'Copper (electrolytic)' },
    { code: '0021', label: 'Graphite (<10)' },
    { code: '0031', label: 'Tungsten carbide' },
    { code: '0041', label: 'Aluminium' },
    { code: '0051', label: 'Brass' },
    { code: '0061', label: 'Sialon' },
    { code: '0071', label: 'PKD' },
  ];

  // Common wire/thread strings from sample SBL scripts.
  const THREADS = [
    'Berco Cut 0.25',
    'Cobra Cut A',
    'Cobra Cut D',
    'Cobra Cut S',
    'CCW',
  ];

  let p = $derived(pieceStore.setup);
</script>

<section>
  <h2>Piece setup</h2>
  <div class="row">
    <label class="col-2">
      name
      <input type="text" bind:value={p.partName} maxlength="20" />
    </label>
    <label>
      height (mm)
      <input type="number" step="0.1" min="0" bind:value={p.height} />
    </label>
  </div>

  <div class="row">
    <label class="col-2">
      material
      <select bind:value={p.material}>
        {#each MATERIALS as m (m.code)}
          <option value={m.code}>{m.code} — {m.label}</option>
        {/each}
      </select>
    </label>
  </div>

  <div class="row">
    <label class="col-2">
      wire (thread)
      <input type="text" list="thread-options" bind:value={p.thread} />
      <datalist id="thread-options">
        {#each THREADS as t (t)}
          <option value={t}></option>
        {/each}
      </datalist>
    </label>
  </div>

  <div class="row">
    <label>
      pos X
      <input type="number" step="0.1" bind:value={p.posX} />
    </label>
    <label>
      pos Y
      <input type="number" step="0.1" bind:value={p.posY} />
    </label>
  </div>
</section>

<style>
  section { border-bottom: 1px solid #ddd; padding: 0.75rem 1rem; }
  h2 { margin: 0 0 0.5rem; font-size: 0.9rem; color: #444; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-bottom: 0.4rem; }
  .col-2 { grid-column: span 2; }
  label { display: flex; flex-direction: column; font-size: 0.75rem; color: #666; gap: 0.15rem; }
  input, select { font-size: 0.85rem; padding: 0.2rem 0.3rem; }
</style>
