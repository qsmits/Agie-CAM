<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { parseDxf } from '../dxf/parse';
  import { exportToolpaths } from '../io/export';
  import { sha256, loadSaved, applyProject, downloadProjectFile, loadProjectFromText, clearSaved } from '../io/project';
  import HelpDialog from './HelpDialog.svelte';

  let busy = $state(false);
  let message = $state<string | null>(null);
  let helpOpen = $state(false);
  let projectFileInput = $state<HTMLInputElement | null>(null);

  async function openFile(file: File) {
    busy = true;
    message = null;
    try {
      const text = await file.text();
      const hash = await sha256(text);
      documentStore.setDoc(parseDxf(file.name, text), hash);
      const saved = loadSaved(hash);
      if (saved) {
        applyProject(saved);
        message = 'Restored previous project from browser storage.';
      } else {
        toolpathsStore.toolpaths = [];
        toolpathsStore.activeId = null;
      }
    } catch (e) {
      message = `Failed to load: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy = false;
    }
  }

  function onSaveProject() {
    const doc = documentStore.doc;
    const hash = documentStore.hash;
    if (!doc || !hash) { message = 'Load a DXF first.'; return; }
    downloadProjectFile(doc.filename, hash);
    message = 'Project saved.';
  }

  async function onLoadProject() {
    projectFileInput?.click();
  }
  async function onProjectFileChosen(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    const text = await f.text();
    const ok = loadProjectFromText(text);
    message = ok ? `Loaded ${f.name}.` : `Couldn't load ${f.name} (wrong version or format).`;
    (e.currentTarget as HTMLInputElement).value = '';
  }

  function onResetProject() {
    if (!confirm('Discard all toolpaths and clear the saved project for this DXF?')) return;
    toolpathsStore.toolpaths = [];
    toolpathsStore.activeId = null;
    if (documentStore.hash) clearSaved(documentStore.hash);
    message = 'Project reset.';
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

  <span class="divider"></span>

  <button class="project-btn" onclick={onSaveProject} disabled={!documentStore.doc} title="Download the current toolpaths + setup as a .agie.json file (auto-save to browser is always on).">
    Save project
  </button>
  <button class="project-btn" onclick={onLoadProject} disabled={!documentStore.doc} title="Load a .agie.json file. Overwrites the current toolpaths.">
    Load project
  </button>
  <button class="project-btn" onclick={onResetProject} disabled={!documentStore.doc} title="Clear all toolpaths and remove the saved project for this DXF.">
    Reset
  </button>
  <input
    type="file" accept=".json,.agie.json"
    bind:this={projectFileInput}
    onchange={onProjectFileChosen}
    style="display: none"
  />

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
  .divider { width: 1px; height: 1.5rem; background: #ccc; }
  .project-btn { padding: 0.3rem 0.6rem; font-size: 0.85rem; background: white; border: 1px solid #aaa; border-radius: 3px; cursor: pointer; }
  .project-btn:hover:not(:disabled) { background: #eee; }
</style>
