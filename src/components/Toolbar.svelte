<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { exportToolpaths } from '../io/export';
  import { downloadProjectFile, loadProjectFromText, clearSaved, applyProjectFromText, PROJECT_EXTENSION } from '../io/project';
  import { loadDxfFromText } from '../io/load-dxf';
  import HelpDialog from './HelpDialog.svelte';
  import DxfInfoDialog from './DxfInfoDialog.svelte';

  let { helpOpen = false, onHelpOpen, onHelpClose }: {
    helpOpen?: boolean;
    onHelpOpen?: () => void;
    onHelpClose?: () => void;
  } = $props();

  let busy = $state(false);
  let message = $state<string | null>(null);
  let infoOpen = $state(false);
  let projectFileInput = $state<HTMLInputElement | null>(null);

  async function openFile(file: File) {
    busy = true;
    message = null;
    try {
      const text = await file.text();
      const result = await loadDxfFromText(file.name, text);
      message = result.restored
        ? 'Restored previous project from browser storage.'
        : result.autoGrouped > 0
          ? `Auto-grouped into ${result.autoGrouped} toolpath${result.autoGrouped === 1 ? '' : 's'}.`
          : null;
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
    let result = loadProjectFromText(text, documentStore.hash);

    // v2 (self-contained .agp) path: parse returned the bundled DXF; load
    // it as if the user had opened the .dxf directly, then apply settings.
    if (result.ok && result.loadedDxf) {
      const { filename, text: dxfText } = result.loadedDxf;
      await loadDxfFromText(filename, dxfText);
      const applied = applyProjectFromText(text);
      const warningText = applied.warnings?.length
        ? ` — Note: ${applied.warnings.join('; ')}`
        : '';
      message = applied.ok
        ? `Loaded ${f.name} (bundled ${filename}).${warningText}`
        : `Loaded DXF from ${f.name}, but couldn't apply settings.`;
      (e.currentTarget as HTMLInputElement).value = '';
      return;
    }

    // v1 sidecar path: hash-mismatch confirm flow.
    if (!result.ok && result.error.includes('different hash')) {
      const proceed = confirm(
        result.error + '\n\nApply it anyway? Toolpaths may not match the current geometry.'
      );
      if (proceed) {
        result = loadProjectFromText(text, documentStore.hash, { force: true });
      } else {
        message = 'Load cancelled.';
        (e.currentTarget as HTMLInputElement).value = '';
        return;
      }
    }
    if (result.ok) {
      message = result.warning ? `Loaded ${f.name} — ${result.warning}` : `Loaded ${f.name}.`;
    } else {
      message = `Couldn't load ${f.name}: ${result.error}`;
    }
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
    if (r.kind === 'success') {
      const warnText = r.warnings?.length
        ? ` — Warning: ${r.warnings.map((w) => `${w.toolpath}: ${w.reason}`).join('; ')}`
        : '';
      message = `Exported ${r.count} file(s).${warnText}`;
    }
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

  <!-- Global tolerance UI removed: geometry fixes belong in CAD, not in
       implicit tolerance inflation.  The value still defaults to 0.01 mm
       and can be tuned via localStorage 'agie.tolerance' if ever needed. -->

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
    type="file" accept=".agp,.agie.json,.json"
    bind:this={projectFileInput}
    onchange={onProjectFileChosen}
    style="display: none"
  />

  <button
    class="info"
    onclick={() => (infoOpen = true)}
    disabled={!documentStore.doc}
    title="What was parsed / skipped from the loaded DXF"
  >i</button>

  {#if message}<span class="msg">{message}</span>{/if}

  <button class="help" onclick={onHelpOpen} title="Help (?)">?</button>
</header>

<HelpDialog open={helpOpen} onClose={onHelpClose} />
<DxfInfoDialog open={infoOpen} onClose={() => (infoOpen = false)} />

<style>
  .toolbar { display: flex; align-items: center; gap: 1rem; padding: 0.5rem 1rem;
             border-bottom: 1px solid #ddd; background: #f8f8f8; flex-wrap: wrap; }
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
  button { padding: 0.35rem 0.75rem; font-size: 0.95rem; cursor: pointer; }
  button:disabled { cursor: not-allowed; opacity: 0.5; }
  .help { width: 1.8rem; padding: 0.2rem; border-radius: 50%; font-weight: 600; color: #4a6fcc; border: 1px solid #4a6fcc; background: white; margin-left: auto; }
  .help:hover { background: #4a6fcc; color: white; }
  .info { width: 1.8rem; padding: 0.2rem; border-radius: 50%; font-weight: 600; color: #2a8060; border: 1px solid #2a8060; background: white; font-family: serif; font-style: italic; }
  .info:hover:not(:disabled) { background: #2a8060; color: white; }
  .info:disabled { opacity: 0.4; cursor: not-allowed; }
  .divider { width: 1px; height: 1.5rem; background: #ccc; }
  .project-btn { padding: 0.3rem 0.6rem; font-size: 0.85rem; background: white; color: #222; border: 1px solid #aaa; border-radius: 3px; cursor: pointer; }
  .project-btn:hover:not(:disabled) { background: #eee; }
</style>
