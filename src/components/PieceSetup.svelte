<script lang="ts">
  import { pieceStore } from '../stores/piece.svelte';
  import { PROFILES } from '../gcode/profile';

  // Profile entries for the dropdown.  Order is stable (insertion order).
  const PROFILE_ENTRIES = Object.values(PROFILES);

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

  // Full wire/thread catalog from MACHINES.INI.  The SBL thread string is
  // wire type + ' ' + diameter (e.g. "Berco Cut 0.25"); we compose it from
  // two separate inputs.
  const WIRE_TYPES = [
    'Cobra Cut A',
    'Cobra Cut D',
    'Berco Cut',
    'Cobra Cut S',
    'Tungsten',
    'Molybden',
    'CCW',
    'SP Wire',
  ];

  let p = $derived(pieceStore.setup);

  function parseThread(s: string): { type: string; diameter: number } {
    const m = s.match(/^(.*?)\s+(\d+(?:\.\d+)?)\s*$/);
    if (m) return { type: m[1].trim(), diameter: parseFloat(m[2]) };
    return { type: s.trim(), diameter: 0.25 };
  }

  // Derive wire type and diameter from the current p.thread string.
  let parsed = $derived(parseThread(p.thread));
  let wireType = $derived(parsed.type);
  let wireDiameter = $derived(parsed.diameter);

  function setWireType(t: string) {
    p.thread = `${t} ${wireDiameter}`;
  }
  function setWireDiameter(d: number) {
    if (!Number.isFinite(d) || d <= 0) return;
    p.thread = `${wireType} ${d}`;
  }
</script>

<section>
  <h2>Piece setup</h2>
  {#if PROFILE_ENTRIES.length > 1}
    <div class="row">
      <label class="col-2" title="Post-processor profile: controls the format of the .iso files written for the machine. Hover an option for a description.">
        post-processor
        <select bind:value={p.profile}>
          {#each PROFILE_ENTRIES as profile (profile.id)}
            <option value={profile.id} title={profile.description}>{profile.name}</option>
          {/each}
        </select>
      </label>
    </div>
  {/if}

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
    <label>
      wire
      <select
        value={WIRE_TYPES.includes(wireType) ? wireType : ''}
        onchange={(e) => setWireType((e.currentTarget as HTMLSelectElement).value)}
      >
        {#if !WIRE_TYPES.includes(wireType)}
          <option value="" disabled>(custom: {wireType})</option>
        {/if}
        {#each WIRE_TYPES as w (w)}
          <option value={w}>{w}</option>
        {/each}
      </select>
    </label>
    <label>
      ⌀ (mm)
      <input
        type="number" step="0.01" min="0.01" max="1"
        value={wireDiameter}
        onchange={(e) => setWireDiameter(Number((e.currentTarget as HTMLInputElement).value))}
      />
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

  <div class="row">
    <label title="Upper-guide clearance above the workpiece DURING a cut (ID_VALSECP). Typical 2–3 mm; close to material for good flushing.">
      safe Z (mm)
      <input type="number" step="0.1" min="0" bind:value={p.safeZ} />
    </label>
    <label title="Upper-guide retract Z for traversal moves BETWEEN cuts (ID_VALRETP). Must clear the tallest fixture obstacle (vise jaw, clamp, etc.). Default 30 mm.">
      retract Z (mm)
      <input type="number" step="0.5" min="0" bind:value={p.retractZ} />
    </label>
  </div>
</section>

<style>
  section { border-bottom: 1px solid #ddd; padding: 0.75rem 1rem; }
  h2 { margin: 0 0 0.5rem; font-size: 0.9rem; color: #444; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-bottom: 0.4rem; }
  .col-2 { grid-column: span 2; }
  label { display: flex; flex-direction: column; font-size: 0.75rem; color: #666; gap: 0.15rem; min-width: 0; }
  input, select { font-size: 0.85rem; padding: 0.2rem 0.3rem; width: 100%; min-width: 0; box-sizing: border-box; }
</style>
