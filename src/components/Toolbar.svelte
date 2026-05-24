<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { parseDxf } from '../dxf/parse';
  import { exportToolpaths } from '../io/export';
  import HelpDialog from './HelpDialog.svelte';

  let busy = $state(false);
  let message = $state<string | null>(null);
  let helpOpen = $state(false);

  async function openFile(file: File) {
    busy = true;
    message = null;
    try {
      const text = await file.text();
      documentStore.setDoc(parseDxf(file.name, text));
      toolpathsStore.toolpaths = [];
      toolpathsStore.activeId = null;
    } catch (e) {
      message = `Failed to load: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy = false;
    }
  }

  function onInputChange(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (f) openFile(f);
  }

  async function onExport() {
    const r = await exportToolpaths();
    if (r.kind === 'success') message = `Exported ${r.count} file(s).`;
    else if (r.kind === 'no-toolpaths') message = 'No toolpaths selected.';
    else message = 'Cannot export: ' + r.errors.map((e) => `${e.toolpath}: ${e.reason}`).join('; ');
  }

  let selectedCount = $derived(toolpathsStore.toolpaths.filter((t) => t.selectedForExport).length);
</script>

<header class="toolbar">
  <label class="file">
    <input type="file" accept=".dxf" onchange={onInputChange} />
    Open DXF
  </label>
  <span class="filename">{documentStore.doc?.filename ?? 'no file'}</span>

  <label class="tol">
    tol:
    <input
      type="number" step="0.001" min="0.0001" max="1"
      value={toolpathsStore.tolerance}
      onchange={(e) => {
        const n = Number((e.currentTarget as HTMLInputElement).value);
        if (Number.isFinite(n) && n > 0) {
          toolpathsStore.tolerance = n;
          toolpathsStore.saveTolerance();
        }
      }}
    /> mm
  </label>

  <button onclick={onExport} disabled={busy || selectedCount === 0}>
    Export selected ({selectedCount})
  </button>

  <button class="help" onclick={() => (helpOpen = true)} title="Settings reference (what each field does)">?</button>

  {#if message}<span class="msg">{message}</span>{/if}
</header>

<HelpDialog open={helpOpen} onClose={() => (helpOpen = false)} />

<style>
  .toolbar { display: flex; align-items: center; gap: 1rem; padding: 0.5rem 1rem;
             border-bottom: 1px solid #ddd; background: #f8f8f8; flex-wrap: wrap; }
  .toolbar input[type=number] { width: 5rem; }
  .filename { font-variant-numeric: tabular-nums; color: #555; }
  .msg { color: #444; font-size: 0.9rem; flex: 1; min-width: 200px; }
  .file {
    cursor: pointer;
    padding: 0.35rem 0.75rem;
    border: 1px solid #6080d0;
    border-radius: 4px;
    background: #4a6fcc;
    color: white;
    font-weight: 500;
  }
  .file:hover { background: #3a5fbc; }
  .file input { display: none; }
  .tol input { padding: 0.1rem 0.25rem; }
  button { padding: 0.35rem 0.75rem; font-size: 0.95rem; cursor: pointer; }
  button:disabled { cursor: not-allowed; opacity: 0.5; }
  .help { width: 1.8rem; padding: 0.2rem; border-radius: 50%; font-weight: 600; color: #4a6fcc; border: 1px solid #4a6fcc; background: white; }
  .help:hover { background: #4a6fcc; color: white; }
</style>
