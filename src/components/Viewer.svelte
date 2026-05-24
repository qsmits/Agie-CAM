<script lang="ts">
  import type { DxfDocument, Entity } from '../dxf/types';
  import { pointOnCircle } from '../chain/geometry';

  let { doc, toolpathColors = {}, onEntityClick }: {
    doc: DxfDocument;
    toolpathColors?: Record<string, string>;
    onEntityClick?: (entityId: string) => void;
  } = $props();

  let scale = $state(1);
  let panX = $state(0);
  let panY = $state(0);

  $effect(() => {
    // re-fit when the filename changes (i.e. new DXF loaded)
    void doc.filename;
    const { min, max } = doc.bounds;
    const w = max.x - min.x || 1;
    const h = max.y - min.y || 1;
    const viewW = 800, viewH = 600;
    const margin = 0.9;
    scale = margin * Math.min(viewW / w, viewH / h);
    panX = viewW / 2 - scale * (min.x + max.x) / 2;
    panY = viewH / 2 + scale * (min.y + max.y) / 2;
  });

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.001);
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    panX = sx - (sx - panX) * factor;
    panY = sy - (sy - panY) * factor;
    scale *= factor;
  }

  let space = $state(false);
  let dragging = $state(false);
  let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };

  function onKeyDown(e: KeyboardEvent) { if (e.code === 'Space') space = true; }
  function onKeyUp(e: KeyboardEvent)   { if (e.code === 'Space') space = false; }

  function onPointerDown(e: PointerEvent) {
    if (space || e.button === 1) {
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY, panX, panY };
      (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    }
  }
  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    panX = dragStart.panX + (e.clientX - dragStart.x);
    panY = dragStart.panY + (e.clientY - dragStart.y);
  }
  function onPointerUp() { dragging = false; }

  const tx = (x: number) => panX + scale * x;
  const ty = (y: number) => panY - scale * y;

  function arcPath(e: Extract<Entity, { type: 'ARC' }>): string {
    const start = pointOnCircle(e.center, e.radius, e.startAngle);
    const end = pointOnCircle(e.center, e.radius, e.endAngle);
    let sweep = e.endAngle - e.startAngle;
    while (sweep < 0) sweep += 2 * Math.PI;
    const large = sweep > Math.PI ? 1 : 0;
    return `M ${tx(start.x)} ${ty(start.y)} A ${scale * e.radius} ${scale * e.radius} 0 ${large} 0 ${tx(end.x)} ${ty(end.y)}`;
  }

  function polylinePath(e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>): string {
    if (e.vertices.length === 0) return '';
    const pts = e.vertices.map((v) => `${tx(v.x)},${ty(v.y)}`).join(' L ');
    return `M ${pts}${e.closed ? ' Z' : ''}`;
  }

  function colorOf(id: string): string {
    return toolpathColors[id] ?? '#888';
  }
</script>

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} />

<svg
  class="viewer"
  width="800"
  height="600"
  onwheel={onWheel}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  style:cursor={space || dragging ? 'grab' : 'default'}
>
  {#each doc.entities as e (e.id)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    {#if e.type === 'LINE'}
      <line
        x1={tx(e.start.x)} y1={ty(e.start.y)}
        x2={tx(e.end.x)}   y2={ty(e.end.y)}
        stroke={colorOf(e.id)} stroke-width="2"
        onclick={() => onEntityClick?.(e.id)}
        class="entity"
      />
    {:else if e.type === 'ARC'}
      <path d={arcPath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={() => onEntityClick?.(e.id)} class="entity" />
    {:else if e.type === 'CIRCLE'}
      <circle cx={tx(e.center.x)} cy={ty(e.center.y)} r={scale * e.radius}
              stroke={colorOf(e.id)} stroke-width="2" fill="none"
              onclick={() => onEntityClick?.(e.id)} class="entity" />
    {:else}
      <path d={polylinePath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={() => onEntityClick?.(e.id)} class="entity" />
    {/if}
  {/each}
</svg>

<style>
  .viewer { background: #fafafa; border: 1px solid #ddd; touch-action: none; user-select: none; }
  .entity { cursor: pointer; }
  .entity:hover { stroke-width: 4; }
</style>
