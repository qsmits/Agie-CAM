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
      /** True only for closed chains — enables the drag handle on the start dot. */
      draggable?: boolean;
    };
    issuePoint?: Point;         // rendered as a red X when set
    snapSource?: Point;         // rendered as a yellow ring when set
    offsetSegs?: OffsetSeg[];   // dashed wire-cut preview path
    pierce?: { point: Point; diameter: number; autoPoint?: Point | null; isManual: boolean };
    /** Lead-in approximation from pierce to chain start.  When `mode` is
     *  'tangent' AND `tangent` (unit direction at chain start) is supplied,
     *  we render an arc that arrives at `to` along `tangent`.  Otherwise a
     *  straight dashed line. */
    leadIn?: {
      from: Point; to: Point;
      mode: 'perpendicular' | 'tangent' | 'library';
      tangent?: Point;
    };
    /** Polyline approximating the last sepCut mm of the contour (tab marker). */
    tabMarker?: Point[] | null;
  } | null;

  type ClickModifiers = { shift: boolean; alt: boolean };

  let { doc, toolpathColors = {}, overlays = [], focusTarget = null, activeEntityIds, activeHaloColor, activeToolpathId, onEntityClick, onEntityDelete, onStartPick, onPiercePick, onSelectToolpath, onEntityDblClick, onPierceSet, onStartProject, onStartSet }: {
    doc: DxfDocument;
    toolpathColors?: Record<string, string>;
    /** One overlay per toolpath.  All rendered; the active one carries
     *  interactive bits (candidates, snap source, issue marker). */
    overlays?: Overlay[];
    /** When this changes to a non-null Point, pan the view to center it. */
    focusTarget?: Point | null;
    /** Entity IDs of the active toolpath — used for halo underlay rendering. */
    activeEntityIds?: string[];
    /** Stroke color for the halo underlay. */
    activeHaloColor?: string;
    /** ID of the active toolpath — used to determine which pierce circle is a drag handle. */
    activeToolpathId?: string | null;
    onEntityClick?: (entityId: string, mods: ClickModifiers, worldClick: Point) => void;
    onEntityDelete?: (entityId: string) => void;
    onStartPick?: (p: Point) => void;
    /** Fired when Cmd/Ctrl+click hits the empty background. */
    onPiercePick?: (p: Point) => void;
    /** Fired when the user clicks a toolpath's start-dot hit-box. */
    onSelectToolpath?: (toolpathId: string) => void;
    /** Fired on double-click of an entity — opens its toolpath's dialog. */
    onEntityDblClick?: (entityId: string) => void;
    /** Fired when the active toolpath's pierce circle is dragged and released.
     *  null = snap to auto position; Point = manual position. */
    onPierceSet?: (p: Point | null) => void;
    /** Fired when the active toolpath's start dot is dragged and released. */
    onStartSet?: (p: Point) => void;
    /** Callback to project a cursor point onto the contour during start-dot drag. */
    onStartProject?: (p: Point) => Point;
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

  // Pierce drag handle state.
  let pierceDragging = $state(false);
  let pierceSnapActive = $state(false);
  let pierceLivePos = $state<Point | null>(null);
  let pierceDragOverlay: typeof overlays[number] | null = null;
  const PIERCE_SNAP_PX = 8; // screen-px snap threshold

  function startPierceDrag(e: PointerEvent, overlay: typeof overlays[number]) {
    if (e.button !== 0) return;
    pierceDragging = true;
    pierceDragOverlay = overlay;
    pierceSnapActive = false;
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    e.stopPropagation(); // don't start pan
    e.preventDefault();
  }

  // Start-dot drag handle state (mirrors pierce drag).
  let startDragging = $state(false);
  let startSnapActive = $state(false);
  let startLivePos = $state<Point | null>(null);
  let startDragCandidates = $state<Point[]>([]);
  let startDragOverlayId = $state<string | null>(null);
  const START_SNAP_PX = 8;

  function startStartDrag(e: PointerEvent, overlay: typeof overlays[number]) {
    if (e.button !== 0) return;
    if (!overlay?.start) return;
    startDragging = true;
    startDragOverlayId = overlay.toolpathId ?? null;
    startDragCandidates = overlay.start.candidates.slice();
    startSnapActive = false;
    startLivePos = null;
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    e.stopPropagation();
    e.preventDefault();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.code === 'Space') space = true;
    if (e.code === 'Escape' && startDragging) {
      // Cancel start-dot drag without committing. Also clear pan state —
      // if a wedged gesture left `dragging` set, Esc must fully release.
      startDragging = false;
      startDragOverlayId = null;
      startDragCandidates = [];
      startSnapActive = false;
      startLivePos = null;
      dragging = false;
    }
  }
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
    if (pierceDragging && pierceDragOverlay?.pierce) {
      if (rect) {
        const cursorW = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        // Check snap to auto position (compare in screen space).
        const auto = pierceDragOverlay.pierce.autoPoint;
        if (auto) {
          const asx = tx(auto.x);
          const asy = ty(auto.y);
          const dsx = e.clientX - rect.left - asx;
          const dsy = e.clientY - rect.top  - asy;
          const snapping = Math.hypot(dsx, dsy) <= PIERCE_SNAP_PX;
          pierceSnapActive = snapping;
          pierceLivePos = snapping ? { x: auto.x, y: auto.y } : cursorW;
        } else {
          pierceSnapActive = false;
          pierceLivePos = cursorW;
        }
      }
      return; // don't pan while pierce-dragging
    }
    if (startDragging) {
      if (rect) {
        const cursorW = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        // Snap to candidate nodes in screen space.
        let snapped = false;
        for (const cand of startDragCandidates) {
          const csx = tx(cand.x);
          const csy = ty(cand.y);
          const dsx = e.clientX - rect.left - csx;
          const dsy = e.clientY - rect.top  - csy;
          if (Math.hypot(dsx, dsy) <= START_SNAP_PX) {
            startLivePos = { x: cand.x, y: cand.y };
            startSnapActive = true;
            snapped = true;
            break;
          }
        }
        if (!snapped) {
          startSnapActive = false;
          startLivePos = onStartProject ? onStartProject(cursorW) : cursorW;
        }
      }
      return; // don't pan while start-dragging
    }
    if (!dragging) return;
    panX = dragStart.panX + (e.clientX - dragStart.x);
    panY = dragStart.panY + (e.clientY - dragStart.y);
  }
  function onPointerUp() {
    // Capture commit values BEFORE clearing state so that a throwing callback
    // cannot leave startDragging / pierceDragging / dragging stuck.
    // Pattern: snapshot → clear ALL state → invoke callback (after cleanup).
    if (startDragging) {
      const commitPos = startSnapActive && startLivePos
        ? startLivePos
        : (startLivePos ?? cursorWorld);
      // Clear all start-drag state first.
      startDragging = false;
      startDragOverlayId = null;
      startDragCandidates = [];
      startSnapActive = false;
      startLivePos = null;
      // Invoke commit callback after state is clean.
      if (commitPos) onStartSet?.(commitPos);
    }
    if (pierceDragging && pierceDragOverlay) {
      const commitSnap = pierceSnapActive;
      const commitPos = pierceLivePos ?? cursorWorld;
      // Clear all pierce-drag state first.
      pierceDragging = false;
      pierceDragOverlay = null;
      pierceSnapActive = false;
      pierceLivePos = null;
      // Invoke commit callback after state is clean.
      if (commitSnap) {
        onPierceSet?.(null); // snap → auto
      } else if (commitPos) {
        onPierceSet?.(commitPos);
      }
    }
    dragging = false;
  }
  function onPointerLeave() { cursorWorld = null; }

  // Window-level fallback for drag gestures. Svelte 5 delegates element-level
  // pointer events through the app root; with an active pointer capture the
  // delegated pointerup may never dispatch, wedging the drag (dot stuck to
  // cursor, pan stuck after Esc). Real window listeners always receive
  // pointerup. Gated to active drags; both handlers are idempotent, so the
  // occasional double-fire alongside the svg-element handlers is harmless.
  function onWindowPointerMove(e: PointerEvent) {
    if (startDragging || pierceDragging || dragging) onPointerMove(e);
  }
  function onWindowPointerUp() {
    if (startDragging || pierceDragging || dragging) onPointerUp();
  }

  const tx = (x: number) => panX + scale * x;
  const ty = (y: number) => panY - scale * y;

  /**
   * SVG path string for an arc from `from` to `to` that arrives at `to` along
   * the unit-tangent direction `tan`.  Returns null when the geometry is
   * degenerate (pierce lying on the tangent line through the chain start).
   *
   *   Math: the center C of any circle tangent to direction `tan` at `to`
   *   lies on the line through `to` perpendicular to `tan`.  Let
   *   n = (-tan_y, tan_x) (90° CCW rotation).  C = to + r*n for some signed
   *   r.  Requiring |C - from| = |r| gives r = |v|² / (2·v·n) where
   *   v = from - to.  The sweep flag follows from the sign of r (in our
   *   Y-flipped SVG, CCW-in-world maps to sweep-flag 0).
   */
  function tangentArcPath(from: Point, to: Point, tan: Point): string | null {
    const vx = from.x - to.x;
    const vy = from.y - to.y;
    const nx = -tan.y;
    const ny = tan.x;
    const vdotn = vx * nx + vy * ny;
    if (Math.abs(vdotn) < 1e-9) return null;
    const r = (vx * vx + vy * vy) / (2 * vdotn);
    const radius = Math.abs(r);
    const sweepFlag = r > 0 ? 0 : 1;
    // Lead-in arcs are practically always <180°, so large-arc-flag stays 0.
    return `M ${tx(from.x)} ${ty(from.y)} A ${scale * radius} ${scale * radius} 0 0 ${sweepFlag} ${tx(to.x)} ${ty(to.y)}`;
  }

  // Adaptive background grid.  Major spacing is chosen so that adjacent major
  // lines stay ≥40px apart on screen, starting from 10mm and stepping by 10.
  // A finer 1/10 minor grid is drawn when it would be ≥5px apart.
  let gridInfo = $derived.by(() => {
    if (!viewW || !viewH || scale <= 0) return null;
    const worldLeft = -panX / scale;
    const worldRight = (viewW - panX) / scale;
    const worldBottom = (panY - viewH) / scale;
    const worldTop = panY / scale;

    let major = 10;
    while (scale * major < 40) major *= 10;
    while (scale * major > 400 && major > 0.001) major /= 10;
    const minorCand = major / 10;
    const minor = scale * minorCand >= 5 ? minorCand : null;

    const collect = (lo: number, hi: number, step: number, skipMajor = false): number[] => {
      const out: number[] = [];
      const start = Math.ceil(lo / step) * step;
      const end = Math.floor(hi / step) * step;
      // Use integer iteration to avoid float drift over many steps.
      const n0 = Math.round(start / step);
      const n1 = Math.round(end / step);
      for (let n = n0; n <= n1; n++) {
        const v = n * step;
        if (skipMajor) {
          const ratio = v / major;
          if (Math.abs(ratio - Math.round(ratio)) < 1e-6) continue;
        }
        out.push(v);
      }
      return out;
    };

    return {
      major,
      minor,
      vMajor: collect(worldLeft, worldRight, major),
      hMajor: collect(worldBottom, worldTop, major),
      vMinor: minor !== null ? collect(worldLeft, worldRight, minor, true) : [],
      hMinor: minor !== null ? collect(worldBottom, worldTop, minor, true) : [],
      worldLeft, worldRight, worldBottom, worldTop,
    };
  });

  function fmtGridLabel(v: number, step: number): string {
    if (step >= 1) return v.toFixed(0);
    if (step >= 0.1) return v.toFixed(1);
    if (step >= 0.01) return v.toFixed(2);
    return v.toFixed(3);
  }
  // X labels along y=0 when visible, else clamped to viewport bottom edge.
  let labelYForX = $derived.by(() => {
    if (!gridInfo) return 0;
    const onAxis = 0 >= gridInfo.worldBottom && 0 <= gridInfo.worldTop;
    const y = onAxis ? ty(0) + 12 : viewH - 4;
    return Math.max(10, Math.min(viewH - 2, y));
  });
  // Y labels along x=0 when visible, else clamped to viewport left edge.
  let labelXForY = $derived.by(() => {
    if (!gridInfo) return 0;
    const onAxis = 0 >= gridInfo.worldLeft && 0 <= gridInfo.worldRight;
    const x = onAxis ? tx(0) - 4 : 4;
    return Math.max(2, Math.min(viewW - 2, x));
  });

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

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} onpointermove={onWindowPointerMove} onpointerup={onWindowPointerUp} />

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
  <!-- Adaptive background grid.  Major lines snap to a power-of-10 multiple
       of 10mm; minor lines (1/10 of major) appear when zoomed in enough.
       Numbered labels along the X and Y axes when those axes are visible,
       otherwise clamped to the viewport edge so the user always has a scale
       reference.  Rendered first so entities sit on top. -->
  {#if gridInfo}
    {#each gridInfo.vMinor as x (`vm${x}`)}
      <line x1={tx(x)} y1={0} x2={tx(x)} y2={viewH} stroke="#eee" stroke-width="1" pointer-events="none" />
    {/each}
    {#each gridInfo.hMinor as y (`hm${y}`)}
      <line x1={0} y1={ty(y)} x2={viewW} y2={ty(y)} stroke="#eee" stroke-width="1" pointer-events="none" />
    {/each}
    {#each gridInfo.vMajor as x (`vM${x}`)}
      <line x1={tx(x)} y1={0} x2={tx(x)} y2={viewH} stroke="#dcdcdc" stroke-width="1" pointer-events="none" />
    {/each}
    {#each gridInfo.hMajor as y (`hM${y}`)}
      <line x1={0} y1={ty(y)} x2={viewW} y2={ty(y)} stroke="#dcdcdc" stroke-width="1" pointer-events="none" />
    {/each}
    <!-- Axis number labels (skip 0; the origin marker handles that). -->
    {#each gridInfo.vMajor as x (`vL${x}`)}
      {#if Math.abs(x) > gridInfo.major / 2}
        <text x={tx(x)} y={labelYForX} font-size="9" fill="#888"
              text-anchor="middle" pointer-events="none"
              font-family="ui-monospace, SFMono-Regular, monospace">{fmtGridLabel(x, gridInfo.major)}</text>
      {/if}
    {/each}
    {#each gridInfo.hMajor as y (`hL${y}`)}
      {#if Math.abs(y) > gridInfo.major / 2}
        <text x={labelXForY} y={ty(y) - 2} font-size="9" fill="#888"
              text-anchor="end" pointer-events="none"
              font-family="ui-monospace, SFMono-Regular, monospace">{fmtGridLabel(y, gridInfo.major)}</text>
      {/if}
    {/each}
  {/if}

  <!-- Origin marker: crosshair + axis ticks + "0,0" label at world (0,0). -->
  <line x1={originSx - 14} y1={originSy} x2={originSx + 14} y2={originSy} stroke="#888" stroke-width="0.8" opacity="0.6" pointer-events="none" />
  <line x1={originSx} y1={originSy - 14} x2={originSx} y2={originSy + 14} stroke="#888" stroke-width="0.8" opacity="0.6" pointer-events="none" />
  <line x1={originSx + 4} y1={originSy} x2={originSx + 12} y2={originSy} stroke="#c14b3d" stroke-width="1.5" pointer-events="none" />
  <line x1={originSx} y1={originSy - 4} x2={originSx} y2={originSy - 12} stroke="#3e8540" stroke-width="1.5" pointer-events="none" />
  <text x={originSx + 14} y={originSy - 14} font-size="10" fill="#666" pointer-events="none">+X</text>
  <text x={originSx - 4} y={originSy - 16} font-size="10" fill="#666" text-anchor="end" pointer-events="none">+Y</text>
  <text x={originSx + 5} y={originSy + 12} font-size="9" fill="#666" pointer-events="none">0,0</text>

  <!-- Halo underlay for active-toolpath entities.
       Rendered before normal strokes so halos sit under all entity paths.
       stroke-width is in screen pixels (not scaled). -->
  {#if activeEntityIds && activeHaloColor}
    {#each doc.entities.filter(e => activeEntityIds!.includes(e.id) && layersStore.isVisible(e.layer)) as e (e.id + '-halo')}
      {#if e.type === 'LINE'}
        <line
          x1={tx(e.start.x)} y1={ty(e.start.y)}
          x2={tx(e.end.x)}   y2={ty(e.end.y)}
          stroke={activeHaloColor} stroke-width="10" opacity="0.2"
          stroke-linecap="round" pointer-events="none"
        />
      {:else if e.type === 'ARC'}
        <path d={arcPath(e)} stroke={activeHaloColor} stroke-width="10" fill="none"
              opacity="0.2" stroke-linecap="round" pointer-events="none" />
      {:else if e.type === 'CIRCLE'}
        <circle cx={tx(e.center.x)} cy={ty(e.center.y)} r={scale * e.radius}
                stroke={activeHaloColor} stroke-width="10" fill="none"
                opacity="0.2" stroke-linecap="round" pointer-events="none" />
      {:else}
        <path d={polylinePath(e)} stroke={activeHaloColor} stroke-width="10" fill="none"
              opacity="0.2" stroke-linecap="round" pointer-events="none" />
      {/if}
    {/each}
  {/if}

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
        ondblclick={() => onEntityDblClick?.(e.id)}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity"
      />
    {:else if e.type === 'ARC'}
      <path d={arcPath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
            ondblclick={() => onEntityDblClick?.(e.id)}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity" />
    {:else if e.type === 'CIRCLE'}
      <circle cx={tx(e.center.x)} cy={ty(e.center.y)} r={scale * e.radius}
              stroke={colorOf(e.id)} stroke-width="2" fill="none"
              onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
              ondblclick={() => onEntityDblClick?.(e.id)}
        oncontextmenu={(evt: MouseEvent) => entityContextMenu(evt, e.id)}
        onmouseenter={() => { hoveredEntityId = e.id; }}
        onmouseleave={() => { if (hoveredEntityId === e.id) hoveredEntityId = null; }}
        class="entity" />
    {:else}
      <path d={polylinePath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={(evt: MouseEvent) => onEntityClick?.(e.id, { shift: evt.shiftKey, alt: evt.altKey }, clickWorld(evt))}
            ondblclick={() => onEntityDblClick?.(e.id)}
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
    {#if overlay.tabMarker && overlay.tabMarker.length >= 2}
      <!-- Tab marker: amber polyline showing the last sepCut mm of the contour.
           Non-interactive, rendered over entity strokes so it's clearly visible. -->
      {@const tmPts = overlay.tabMarker}
      <polyline
        points={tmPts.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ')}
        fill="none"
        stroke="#e0a020"
        stroke-width="5"
        opacity="0.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        pointer-events="none"
      ><title>tab (separation cut)</title></polyline>
    {/if}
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
          <!-- Contract: startAngle/endAngle are in traversal order (entry→exit).
               Compute sweep IN THE DIRECTION of travel so large-arc flag is correct.
               CCW: angular distance from start to end going counter-clockwise = normalize(end - start).
               CW:  angular distance from start to end going clockwise       = normalize(start - end). -->
          {@const _rawSweep = seg.ccw ? (seg.endAngle - seg.startAngle) : (seg.startAngle - seg.endAngle)}
          {@const sweep = (_rawSweep % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)}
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
    {#if overlay.leadIn}
      <!-- Lead-in hint between pierce and chain start.  Pattern varies by
           entry mode so the user can tell at a glance whether the controller
           will compute the path (perpendicular / tangent) or use operator-
           defined geometry baked into the ISO (library).  Tangent mode draws
           an actual arc that arrives at the chain start in the contour's
           tangent direction. -->
      {@const lead = overlay.leadIn}
      {@const dash = lead.mode === 'library' ? '2 4'
                   : lead.mode === 'tangent' ? '8 4'
                   : '4 3'}
      {@const arcPath = lead.mode === 'tangent' && lead.tangent
                      ? tangentArcPath(lead.from, lead.to, lead.tangent)
                      : null}
      {#if arcPath}
        <path
          d={arcPath}
          stroke={overlay.color} stroke-width="1.5" fill="none"
          stroke-dasharray={dash} opacity="0.7"
          pointer-events="none"
        />
      {:else}
        <line
          x1={tx(lead.from.x)} y1={ty(lead.from.y)}
          x2={tx(lead.to.x)}   y2={ty(lead.to.y)}
          stroke={overlay.color} stroke-width="1.5"
          stroke-dasharray={dash} opacity="0.7"
          pointer-events="none"
        />
      {/if}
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
      <!-- current start: drag handle for active closed toolpath; non-interactive otherwise -->
      {@const startIsActive = overlay.toolpathId === activeToolpathId && !!start.draggable}
      {@const livePt = startIsActive && startDragging && startLivePos ? startLivePos : start.point}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle
        cx={tx(livePt.x)} cy={ty(livePt.y)} r="6"
        fill={overlay.color} stroke="white" stroke-width="2"
        style:cursor={startIsActive ? 'grab' : 'default'}
        pointer-events={startIsActive ? 'auto' : 'none'}
        onpointerdown={startIsActive ? (e) => startStartDrag(e, overlay) : undefined}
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
      {@const isActive = overlay.toolpathId === activeToolpathId}
      {@const livePoint = isActive && pierceDragging && pierceLivePos ? pierceLivePos : overlay.pierce.point}
      {@const px = tx(livePoint.x)}
      {@const py = ty(livePoint.y)}
      {@const pr = Math.max(3, scale * overlay.pierce.diameter / 2)}
      <!-- Ghost circle at auto position — only when pierce is manually overridden -->
      {#if isActive && overlay.pierce.isManual && overlay.pierce.autoPoint}
        {@const gx = tx(overlay.pierce.autoPoint.x)}
        {@const gy = ty(overlay.pierce.autoPoint.y)}
        <circle cx={gx} cy={gy} r={pr}
                fill="none" stroke={overlay.color}
                stroke-width="1.5" stroke-dasharray="3 2" opacity="0.35"
                pointer-events="none" />
        <line x1={gx - pr - 3} y1={gy} x2={gx + pr + 3} y2={gy}
              stroke={overlay.color} stroke-width="0.8" opacity="0.35" pointer-events="none" />
        <line x1={gx} y1={gy - pr - 3} x2={gx} y2={gy + pr + 3}
              stroke={overlay.color} stroke-width="0.8" opacity="0.35" pointer-events="none" />
      {/if}
      <!-- Pierce circle: drag handle when active toolpath, pointer-events otherwise none -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle
        cx={px} cy={py} r={pr}
        fill="none"
        stroke={overlay.color}
        stroke-width={isActive ? 2.5 : 2}
        stroke-dasharray={overlay.pierce.isManual ? '' : '3 2'}
        style:cursor={isActive ? 'crosshair' : 'default'}
        pointer-events={isActive ? 'auto' : 'none'}
        onpointerdown={isActive ? (e) => startPierceDrag(e, overlay) : undefined}
      />
      <line x1={px - pr - 3} y1={py} x2={px + pr + 3} y2={py}
            stroke={overlay.color} stroke-width="1" pointer-events="none" />
      <line x1={px} y1={py - pr - 3} x2={px} y2={py + pr + 3}
            stroke={overlay.color} stroke-width="1" pointer-events="none" />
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
  .viewer-frame { position: absolute; inset: 0; display: block; }
  .viewer { display: block; width: 100%; height: 100%; background: #fafafa; border: 1px solid #ddd; touch-action: none; user-select: none; overscroll-behavior: contain; }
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
