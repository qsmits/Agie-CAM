<script lang="ts">
  import { pieceStore } from '../stores/piece.svelte';

  // Full material catalog from /VMI_DATA/CUT/TECHDB/MACHINES.INI on the dump.
  // Localized labels (DE/FR/IT) shown in the option tooltip.
  const MATERIALS: { code: string; label: string; alt?: string }[] = [
    { code: '0001', label: 'Cold die steel (X155CrVMo121)', alt: 'Kaltarb.st. X155CrVMo121 · Ac. a froid X155CrVMo121 · Acc.lav.f. X155CrVMo121' },
    { code: '0011', label: 'Copper (electrolytic)',         alt: 'Elektrolyt-Kupfer · Cu electrol. · Rame Elettrolitico' },
    { code: '0021', label: 'Graphite (<10)',                alt: 'Graphit <10 · Grafite <10' },
    { code: '0031', label: 'Tungsten carbide 85 WC/15Co',    alt: 'Hartmetall 85 WC\\15Co · Carb.tungstene 85 WC\\15Co · Carb.tungsteno 85 WC\\15Co' },
    { code: '0041', label: 'Aluminium',                     alt: 'Aluminum · Alluminio' },
    { code: '0051', label: 'Brass',                         alt: 'Messing · Laiton · Ottone' },
    { code: '0061', label: 'Sialon' },
    { code: '0071', label: 'PKD' },
  ];

  // Full wire/thread catalog from MACHINES.INI.  Sample SBLs always append
  // the wire diameter (e.g. "Berco Cut 0.25"); these autocomplete the name
  // and the user appends the diameter they're running.
  const THREADS = [
    'Cobra Cut A 0.25',
    'Cobra Cut D 0.25',
    'Berco Cut 0.25',
    'Cobra Cut S 0.25',
    'Tungsten 0.10',
    'Molybden 0.10',
    'CCW 0.25',
    'SP Wire 0.25',
  ];

  let p = $derived(pieceStore.setup);
</script>

<section>
  <!-- Datalist at section root so the browser reliably wires it to the input. -->
  <datalist id="thread-options">
    {#each THREADS as t (t)}
      <option value={t}>{t}</option>
    {/each}
  </datalist>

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
          <option value={m.code} title={m.alt ?? ''}>{m.code} — {m.label}</option>
        {/each}
      </select>
    </label>
  </div>

  <div class="row">
    <label class="col-2">
      wire (thread)
      <input type="text" list="thread-options" bind:value={p.thread} />
      <div class="presets">
        {#each THREADS as t (t)}
          <button type="button" class="preset" onclick={() => (p.thread = t)} title={`Set wire to "${t}"`}>{t}</button>
        {/each}
      </div>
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
  .presets { display: flex; flex-wrap: wrap; gap: 0.25rem; margin-top: 0.2rem; }
  .preset {
    font-size: 0.7rem;
    padding: 0.1rem 0.4rem;
    background: white;
    border: 1px solid #ccc;
    color: #555;
    border-radius: 3px;
    cursor: pointer;
  }
  .preset:hover { background: #eef2fb; border-color: #4a6fcc; color: #2a4fac; }
</style>
