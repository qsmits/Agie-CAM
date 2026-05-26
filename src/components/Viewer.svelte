<script lang="ts">
  import { onMount } from 'svelte';
  import type { DxfDocument, Entity } from '../dxf/types';
  import { pointOnCircle, bulgeToArc } from '../chain/geometry';
  import { measureEntity } from '../chain/measure';
  import { layersStore } from '../stores/layers.svelte';

  type Point = { x: number; y: number };

  type OffsetSeg =
    | { kind: 'line'; start: Point; end: Point }
    | { kind: 'arc'; center: Point; radius: number; startAngle: number; endAngle: number; ccw: boolean };

  type Overlay = {
    /** Toolpath this overlay belongs to.  Set on the start dot's hit-box so
     *  clicking it activates the corresponding toolpath. */
    toolpathId?: string;
    color: string;
    start?: {
      point: Point;
      arrowTo?: Point;          // tip of the direction arrow (in world coords)
      candidates: Point[];      // every legal start position the user can click
    };
    issuePoint?: Point;         // rendered as a red X when set
    snapSource?: Point;         // rendered as a yellow ring when set
    offsetSegs?: OffsetSeg[];   // dashed wire-cut preview path
    pierce?: { point: Point; diameter: number; isOffContour: boolean };
  } | null;

  type ClickModifiers = { shift: boolean; alt: boolean };

  let { doc, toolpathColors = {}, overlays = [], focusTarget = null, onEntityClick, onEntityDelete, onStartPick, onPiercePick, onSelectToolpath }: {
    doc: DxfDocument;
    toolpathColors?: Record<string, string>;
    /** One overlay per toolpath.  All rendered; the active one carries
     *  interactive bits (candidates, snap source, issue marker). */
    overlays?: Overlay[];
    /** When this changes to a non-null Point, pan the view to center it. */
    focusTarget?: Point | null;
    onEntityClick?: (entityId: string, mods: ClickModifiers, worldClick: Point) => void;
    onEntityDelete?: (entityId: string) => void;
    onStartPick?: (p: Point) => void;
    /** Fired when Cmd/Ctrl+click hits the empty background. */
    onPiercePick?: (p: Point) => void;
    /** Fired when the user clicks a toolpath's start-dot hit-box. */
    onSelectToolpath?: (toolpathId: string) => void;
  } = $props();

  function screenToWorld(sx: number, sy: number): Point {
    return { x: (sx - panX) / scale, y: -(sy - panY) / scale };
  }
  function clickWorld(evt: MouseEvent): Point {
    const rect = svgEl.getBoundingClientRect();
    return screenToWorld(evt.clientX - rect.left, evt.clientY - rect.top);
  }

  function entityContextMenu(evt: MouseEvent, entityId: string) {
    evt.preventDefault();
    evt.stopPropagation();
    onEntityDelete?.(entityId);
  }

  let scale = $state(1);
  let panX = $state(0);
  let panY = $state(0);
  let fittedFor = $state<string | null>(null);
  // Live container dimensions — bound from the wrapping div.
  let viewW = $state(800);
  let viewH = $state(600);

  $effect(() => {
    // Fit to view ONLY when the document changes. Without this guard, every
    // pan/zoom write triggers Svelte's reactive re-evaluation of the effect
    // (because the proxy reads through doc are tracked) and the view snaps
    // back to fit on every wheel tick.
    if (doc.filename === fittedFor) return;
    if (viewW === 0 || viewH === 0) return;     // wait for layout
    fittedFor = doc.filename;
    const { min, max } = doc.bounds;
    const w = max.x - min.x || 1;
    const h = max.y - min.y || 1;
    const margin = 0.9;
    scale = margin * Math.min(viewW / w, viewH / h);
    panX = viewW / 2 - scale * (min.x + max.x) / 2;
    panY = viewH / 2 + scale * (min.y + max.y) / 2;
  });

  // Pan-to-focus when focusTarget changes.  Doesn't change zoom.
  let lastFocusKey = $state<string | null>(null);
  $effect(() => {
    if (!focusTarget) return;
    const key = `${focusTarget.x.toFixed(6)},${focusTarget.y.toFixed(6)}`;
    if (key === lastFocusKey) return;
    lastFocusKey = key;
    if (viewW === 0 || viewH === 0) return;
    panX = viewW / 2 - scale * focusTarget.x;
    panY = viewH / 2 + scale * focusTarget.y;
  });

  // Attach wheel listener imperatively with { passive: false } so we can
  // preventDefault — Svelte 5's inline onwheel is passive, which silently
  // drops the preventDefault and lets the parent pane scroll instead.
  let svgEl: SVGSVGElement;
  onMount(() => {
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = Math.exp(-e.deltaY * 0.001);
      const rect = svgEl.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      panX = sx - (sx - panX) * factor;
      panY = sy - (sy - panY) * factor;
      scale *= factor;
    };
    svgEl.addEventListener('wheel', handler, { passive: false });
    return () => svgEl.removeEventListener('wheel', handler);
  });

  let space = $state(false);
  let dragging = $state(false);
  let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };

  function onKeyDown(e: KeyboardEvent) { if (e.code === 'Space') space = true; }
  function onKeyUp(e: KeyboardEvent)   { if (e.code === 'Space') space = false; }

  function onPointerDown(e: PointerEvent) {
    const onBackground = (e.target as SVGElement)?.tagName?.toLowerCase() === 'svg';
    // Cmd/Ctrl + click on background = set pierce point (consumes the click).
    if (e.button === 0 && onBackground && (e.metaKey || e.ctrlKey)) {
      const rect = svgEl.getBoundingClientRect();
      const wp = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      onPiercePick?.(wp);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Pan triggers:
    //  - middle-mouse anywhere
    //  - space + any button
    //  - left-button on empty SVG background (not on an entity)
    if (e.button === 1 || space || (e.button === 0 && onBackground)) {
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY, panX, panY };
      (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  }
  // Live cursor world coordinates (for the readout overlay).
  let cursorWorld = $state<Point | null>(null);
  // Currently-hovered entity (for the HUD measurement readout).
  let hoveredEntityId = $state<string | null>(null);
  let hoveredMeasurement = $derived.by(() => {
    if (!hoveredEntityId) return null;
    const e = doc.entities.find((x) => x.id === hoveredEntityId);
    return e ? measureEntity(e) : null;
  });
  let originSx = $derived(tx(0));
  let originSy = $derived(ty(0));
  function onPointerMove(e: PointerEvent) {
    const rect = svgEl?.getBoundingClientRect();
    if (rect) cursorWorld = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    if (!dragging) return;
    panX = dragStart.panX + (e.clientX - dragStart.x);
    panY = dragStart.panY + (e.clientY - dragStart.y);
  }
  function onPointerUp() { dragging = false; }
  function onPointerLeave() { cursorWorld = null; }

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
    const vs = e.vertices;
    if (vs.length === 0) return '';
    let d = `M ${tx(vs[0].x)} ${ty(vs[0].y)}`;
    const segTo = (i: number, j: number) => {
      const a = vs[i], b = vs[j];
      const bulge = a.bulge ?? 0;
      if (bulge === 0) {
        d += ` L ${tx(b.x)} ${ty(b.y)}`;
      } else {
        const arc = bulgeToArc(a, b, bulge);
        const r = scale * arc.radius;
        const largeArc = Math.abs(bulge) > 1 ? 1 : 0;
        // Y is flipped in screen space; CCW in world → CW in screen → SVG sweep flag 0
        const sweep = arc.ccw ? 0 : 1;
        d += ` A ${r} ${r} 0 ${largeArc} ${sweep} ${tx(b.x)} ${ty(b.y)}`;
      }
    };
    for (let i = 0; i < vs.length - 1; i++) segTo(i, i + 1);
    if (e.closed) segTo(vs.length - 1, 0);
    return d;
  }

  function colorOf(id: string): string {
    return toolpathColors[id] ?? '#888';
  }
</script>

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} />

<div class="viewer-frame" bind:clientWidth={viewW} bind:clientHeight={viewH}>
<div class="hud">
  <button
    class="origin-btn"
    title="Center the view on the workpiece origin (0,0)"
    onclick={() => { if (viewW && viewH) { panX = viewW / 2; panY = viewH / 2; } }}
  >⊕ origin</button>
  {#if cursorWorld}
    <span class="readout">X {cursorWorld.x.toFixed(3)} · Y {cursorWorld.y.toFixed(3)}</span>
  {/if}
  {#if hoveredMeasurement}
    <span class="sep">|</span>
    <span class="readout">hovered: {hoveredMeasurement}</span>
  {/if}
</div>
<svg
  bind:this={svgEl}
  class="viewer"
  width={viewW}
  height={viewH}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointerleave={onPointerLeave}
  oncontextmenu={(e) => e.preventDefault()}
  style:cursor={space || dragging ? 'grab' : 'default'}
>
  <!-- Origin marker: crosshair + axis ticks + "0,0" label at world (0,0). -->
  <line x1={originSx - 14} y1={originSy} x2={originSx + 14} y2={originSy} stroke="#888" stroke-width="0.8" opacity="0.6" pointer-events="none" />
  <line x1={originSx} y1={originSy - 14} x2={originSx} y2={originSy + 14} stroke="#888" stroke-width="0.8" opacity="0.6" pointer-events="none" />
  <line x1={originSx + 4} y1={originSy} x2={originSx + 12} y2={originSy} stroke="#c14b3d" stroke-width="1.5" pointer-events="none" />
  <line x1={originSx} y1={originSy - 4} x2={originSx} y2={originSy - 12} stroke="#3e8540" stroke-width="1.5" pointer-events="none" />
  <text x={originSx + 14} y={originSy - 14} font-size="10" fill="#666" pointer-events="none">+X</text>
  <text x={originSx - 4} y={originSy - 16} font-size="10" fill="#666" text-anchor="end" pointer-events="none">+Y</text>
  <text x={originSx + 5} y={originSy + 12} font-size="9" fill="#666" pointer-events="none">0,0</text>
  {#each doc.entities as e (e.id)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    {#if layersStore.isVisible(e.layer)}
    {#if e.type === 'LINE'}
      <line
        x1={tx(e.start.x)} y1={ty(e.start.y)}
        x2={tx(e.end.x)}   y2={ty(e.end.y)}
        stroke={colorOf(e.id)} stroke-width="2"
        onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity"
      />
    {:else if e.type === 'ARC'}
      <path d={arcPath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity" />
    {:else if e.type === 'CIRCLE'}
      <circle cx={tx(e.center.x)} cy={ty(e.center.y)} r={scale * e.radius}
              stroke={colorOf(e.id)} stroke-width="2" fill="none"
              onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity" />
    {:else}
      <path d={polylinePath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity" />
    {/if}
    {/if}
  {/each}

  <!-- Dimension annotations: semi-transparent grey labels at the text
       position, with an optional dashed guide line back to the dimension's
       anchor (definition) point.  Non-interactive — pointer-events: none so
       clicks pass through to entities and the background. -->
  {#each doc.annotations ?? [] as ann (ann.id)}
    {#if layersStore.isVisible(ann.layer)}
    {#if ann.anchorPoint}
      <line
        x1={tx(ann.anchorPoint.x)} y1={ty(ann.anchorPoint.y)}
        x2={tx(ann.textPosition.x)} y2={ty(ann.textPosition.y)}
        stroke="#888" stroke-width="0.8" stroke-dasharray="3 3"
        opacity="0.55" pointer-events="none"
      />
    {/if}
    {#if ann.text}
      <text
        x={tx(ann.textPosition.x)} y={ty(ann.textPosition.y)}
        font-size="11" fill="#888" opacity="0.75"
        text-anchor="middle" dominant-baseline="middle"
        pointer-events="none"
      >{ann.text}</text>
    {/if}
    {/if}
  {/each}

  <!-- POINT markers: small grey × at each DXF POINT entity.  Often used in
       CAD to mark pierce-hole centers or feature midpoints; not a cut path.
       Pointer-events: none so they don't intercept clicks. -->
  {#each doc.points ?? [] as pt (pt.id)}
    {#if layersStore.isVisible(pt.layer)}
      {@const px = tx(pt.position.x)}
      {@const py = ty(pt.position.y)}
      <line x1={px - 4} y1={py - 4} x2={px + 4} y2={py + 4}
            stroke="#888" stroke-width="1.2" opacity="0.6" pointer-events="none" />
      <line x1={px - 4} y1={py + 4} x2={px + 4} y2={py - 4}
            stroke="#888" stroke-width="1.2" opacity="0.6" pointer-events="none" />
    {/if}
  {/each}

  {#each overlays as overlay, ovIdx (ovIdx)}
    {#if overlay.offsetSegs}
      {#each overlay.offsetSegs as seg, i (i)}
        {#if seg.kind === 'line'}
          <line
            x1={tx(seg.start.x)} y1={ty(seg.start.y)}
            x2={tx(seg.end.x)}   y2={ty(seg.end.y)}
            stroke={overlay.color} stroke-width="1.5"
            stroke-dasharray="5 3" opacity="0.85"
            pointer-events="none"
          />
        {:else}
          {@const aStart = { x: seg.center.x + seg.radius * Math.cos(seg.startAngle), y: seg.center.y + seg.radius * Math.sin(seg.startAngle) }}
          {@const aEnd   = { x: seg.center.x + seg.radius * Math.cos(seg.endAngle),   y: seg.center.y + seg.radius * Math.sin(seg.endAngle) }}
          {@const _sweep0 = seg.endAngle - seg.startAngle}
          {@const sweep = (_sweep0 % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)}
          {@const large = sweep > Math.PI ? 1 : 0}
          <!-- DXF CCW (Y-up) becomes CW in SVG (Y-down): sweep flag 0 = CCW in world. -->
          {@const sweepFlag = seg.ccw ? 0 : 1}
          <path
            d={`M ${tx(aStart.x)} ${ty(aStart.y)} A ${scale * seg.radius} ${scale * seg.radius} 0 ${large} ${sweepFlag} ${tx(aEnd.x)} ${ty(aEnd.y)}`}
            stroke={overlay.color} stroke-width="1.5" fill="none"
            stroke-dasharray="5 3" opacity="0.85"
            pointer-events="none"
          />
        {/if}
      {/each}
    {/if}
    {#if overlay.start}
      {@const start = overlay.start}
      <!-- Invisible hit-box circle around the start dot — clicking activates
           this toolpath.  Drawn BEFORE candidates so candidates (active
           toolpath only) take precedence for their own click handler. -->
      {#if overlay.toolpathId}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <circle
          cx={tx(start.point.x)} cy={ty(start.point.y)} r="14"
          fill="transparent"
          class="start-hitbox"
          onclick={(e) => { e.stopPropagation(); onSelectToolpath?.(overlay.toolpathId!); }}
        />
      {/if}
      <!-- candidate start positions: hollow dots, click to pick -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      {#each start.candidates as p, i (i + ',' + p.x + ',' + p.y)}
        <circle
          cx={tx(p.x)} cy={ty(p.y)} r="7"
          fill="white" stroke={overlay.color} stroke-width="2"
          class="candidate"
          onclick={(e) => { e.stopPropagation(); onStartPick?.(p); }}
        />
      {/each}
      <!-- current start: filled dot, no interaction -->
      <circle
        cx={tx(start.point.x)} cy={ty(start.point.y)} r="6"
        fill={overlay.color} stroke="white" stroke-width="2"
        pointer-events="none"
      />
    {/if}
    {#if overlay.start?.arrowTo}
      {@const start = overlay.start}
      {@const sx = tx(start.point.x)}
      {@const sy = ty(start.point.y)}
      {@const ax = tx(start.arrowTo!.x)}
      {@const ay = ty(start.arrowTo!.y)}
      {@const dx = ax - sx}
      {@const dy = ay - sy}
      {@const len = Math.hypot(dx, dy) || 1}
      {@const ux = dx / len}
      {@const uy = dy / len}
      {@const tipLen = Math.min(40, Math.max(20, len * 0.4))}
      {@const tipX = sx + ux * tipLen}
      {@const tipY = sy + uy * tipLen}
      <!-- shaft -->
      <line x1={sx} y1={sy} x2={tipX} y2={tipY} stroke={overlay.color} stroke-width="2" pointer-events="none" />
      <!-- arrowhead: two short lines at the tip -->
      <line x1={tipX} y1={tipY}
            x2={tipX - ux * 8 + uy * 5} y2={tipY - uy * 8 - ux * 5}
            stroke={overlay.color} stroke-width="2" pointer-events="none" />
      <line x1={tipX} y1={tipY}
            x2={tipX - ux * 8 - uy * 5} y2={tipY - uy * 8 + ux * 5}
            stroke={overlay.color} stroke-width="2" pointer-events="none" />
    {/if}
    {#if overlay.pierce}
      {@const px = tx(overlay.pierce.point.x)}
      {@const py = ty(overlay.pierce.point.y)}
      {@const pr = Math.max(3, scale * overlay.pierce.diameter / 2)}
      <!-- Pierce hole in the toolpath's color.  Solid border when
           off-contour (operator-placed); dashed when default (= chain
           start, no explicit override). -->
      <circle
        cx={px} cy={py} r={pr}
        fill="none"
        stroke={overlay.color}
        stroke-width="2"
        stroke-dasharray={overlay.pierce.isOffContour ? '' : '3 2'}
        pointer-events="none"
      />
      <line x1={px - pr - 3} y1={py} x2={px + pr + 3} y2={py}
            stroke={overlay.color}
            stroke-width="1" pointer-events="none" />
      <line x1={px} y1={py - pr - 3} x2={px} y2={py + pr + 3}
            stroke={overlay.color}
            stroke-width="1" pointer-events="none" />
    {/if}
    {#if overlay.snapSource}
      {@const ssx = tx(overlay.snapSource.x)}
      {@const ssy = ty(overlay.snapSource.y)}
      <circle cx={ssx} cy={ssy} r="9" fill="none" stroke="#f0b800" stroke-width="3" pointer-events="none" />
      <circle cx={ssx} cy={ssy} r="3" fill="#f0b800" pointer-events="none" />
    {/if}
    {#if overlay.issuePoint}
      {@const ix = tx(overlay.issuePoint.x)}
      {@const iy = ty(overlay.issuePoint.y)}
      <!-- Red issue marker: animated halo + bullseye + X for high visibility. -->
      <circle cx={ix} cy={iy} r="22" fill="none" stroke="crimson" stroke-width="2" opacity="0.5" class="issue-halo" pointer-events="none" />
      <circle cx={ix} cy={iy} r="14" fill="rgba(220, 20, 60, 0.18)" stroke="crimson" stroke-width="2" pointer-events="none" />
      <line x1={ix - 8} y1={iy - 8} x2={ix + 8} y2={iy + 8} stroke="crimson" stroke-width="3" pointer-events="none" />
      <line x1={ix - 8} y1={iy + 8} x2={ix + 8} y2={iy - 8} stroke="crimson" stroke-width="3" pointer-events="none" />
    {/if}
  {/each}
</svg>
</div>

<style>
  .viewer-frame { flex: 1; width: 100%; min-height: 0; display: block; position: relative; }
  .viewer { display: block; background: #fafafa; border: 1px solid #ddd; touch-action: none; user-select: none; overscroll-behavior: contain; }
  .hud {
    position: absolute; top: 6px; left: 6px;
    display: flex; align-items: center; gap: 0.5rem;
    flex-wrap: wrap;
    background: rgba(255, 255, 255, 0.85);
    padding: 0.2rem 0.5rem; border-radius: 4px;
    font-size: 0.75rem; color: #444;
    pointer-events: none;
  }
  .sep { color: #bbb; }
  .origin-btn { pointer-events: auto; font-size: 0.75rem; padding: 0.15rem 0.4rem; cursor: pointer; background: white; color: #222; border: 1px solid #ccc; border-radius: 3px; }
  .origin-btn:hover { background: #f0f0f0; }
  .readout { font-variant-numeric: tabular-nums; }
  .entity { cursor: pointer; }
  .entity:hover { stroke-width: 4; }
  .candidate { cursor: crosshair; }
  .candidate:hover { fill: #f0f0f0; }
  .start-hitbox { cursor: pointer; }
  .issue-halo {
    animation: issuePulse 1.2s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: center;
  }
  @keyframes issuePulse {
    0%   { opacity: 0.5; r: 22; }
    50%  { opacity: 0.15; r: 34; }
    100% { opacity: 0.5; r: 22; }
  }
</style>
