import { orderChain, type ChainResult } from '../chain/ordering';
import { resolveToolpath, type ResolvedToolpath } from '../chain/resolve';
import { documentStore } from './document.svelte';
import { DEFAULT_CUT, type CutSetup } from '../sbl/types';
import type { Point } from '../dxf/types';

const PALETTE = [
  '#e6194B', '#3cb44b', '#4363d8', '#f58231',
  '#911eb4', '#42d4f4', '#f032e6', '#9A6324',
  '#469990', '#bfef45',
];

export type Toolpath = {
  id: string;
  name: string;
  color: string;
  entityIds: string[];
  /** Point picked by the user; resolver snaps to a legal start near it. */
  startOverride: Point | null;
  direction: 'forward' | 'reverse';
  selectedForExport: boolean;
  /** Machining params for the .SBL emitter. */
  cut: CutSetup;
  /**
   * Off-contour pierce hole position.  When null, the pierce hole is at the
   * chain start (default).  When set, this is where the operator drills the
   * starter hole; the machine auto-generates a lead-in from here to the chain
   * start using its entry strategy.
   */
  piercePoint: Point | null;
};

let nextId = 1;
const newId = () => `tp${nextId++}`;

/**
 * Advance the nextId counter to at least `minNext`, so that new toolpaths
 * created after loading a project don't collide with loaded ids.
 * Called by applyProject after loading serialized toolpaths.
 */
export function seedNextId(minNext: number): void {
  if (minNext > nextId) nextId = minNext;
}

class ToolpathsStore {
  toolpaths = $state<Toolpath[]>([]);
  activeId = $state<string | null>(null);
  tolerance = $state<number>(this.loadTolerance());

  private loadTolerance(): number {
    if (typeof localStorage === 'undefined') return 0.01;
    const raw = localStorage.getItem('agie.tolerance');
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0.01;
  }

  saveTolerance() {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('agie.tolerance', String(this.tolerance));
    }
  }

  active(): Toolpath | null {
    return this.toolpaths.find((t) => t.id === this.activeId) ?? null;
  }

  /** Pick the first palette color that isn't already in use.  Falls back to
   *  the count-modulo-palette mapping when all palette colors are taken. */
  private nextColor(): string {
    const used = new Set(this.toolpaths.map((t) => t.color));
    for (const c of PALETTE) if (!used.has(c)) return c;
    return PALETTE[this.toolpaths.length % PALETTE.length];
  }

  create(): Toolpath {
    const t: Toolpath = {
      id: newId(), name: '', color: this.nextColor(),
      entityIds: [], startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT },
      piercePoint: null,
    };
    this.toolpaths.push(t);
    this.activeId = t.id;
    return t;
  }

  setStartOverride(id: string, p: Point | null) {
    const t = this.toolpaths.find((x) => x.id === id);
    if (t) t.startOverride = p;
  }

  setPiercePoint(id: string, p: Point | null) {
    const t = this.toolpaths.find((x) => x.id === id);
    if (t) t.piercePoint = p;
  }

  delete(id: string) {
    this.toolpaths = this.toolpaths.filter((t) => t.id !== id);
    if (this.activeId === id) this.activeId = this.toolpaths[0]?.id ?? null;
  }

  /** Move a toolpath up (-1) or down (+1) in the list.  The list order
   *  becomes the cut order in the exported SBL (via ID_PRIORITY). */
  move(id: string, delta: -1 | 1) {
    const i = this.toolpaths.findIndex((t) => t.id === id);
    if (i < 0) return;
    const j = i + delta;
    if (j < 0 || j >= this.toolpaths.length) return;
    const arr = this.toolpaths.slice();
    const [item] = arr.splice(i, 1);
    arr.splice(j, 0, item);
    this.toolpaths = arr;
  }

  toggleEntity(entityId: string) {
    const t = this.active();
    if (!t) return;
    const idx = t.entityIds.indexOf(entityId);
    if (idx >= 0) t.entityIds.splice(idx, 1);
    else t.entityIds.push(entityId);
    this.autoDetectCutType(t.id);
  }

  /** Set cut.cutType from the chain kind: open chain → 'open_contour',
   *  closed chain → 'pocketing'.  Invalid chains are left alone.
   *  Always overwrites — if you want an unusual override (e.g. a closed
   *  outline cut from external stock as an open contour), set it after
   *  the entities are settled. */
  autoDetectCutType(id: string) {
    const t = this.toolpaths.find((x) => x.id === id);
    if (!t || t.entityIds.length === 0) return;
    const r = this.resolve(t);
    if (r.kind === 'open' && t.cut.cutType !== 'open_contour') {
      t.cut.cutType = 'open_contour';
    } else if (r.kind === 'closed' && t.cut.cutType !== 'pocketing') {
      t.cut.cutType = 'pocketing';
    }
  }

  reverse(id: string) {
    const t = this.toolpaths.find((x) => x.id === id);
    if (!t) return;
    t.direction = t.direction === 'forward' ? 'reverse' : 'forward';
  }

  resolve(t: Toolpath): ChainResult {
    const doc = documentStore.doc;
    if (!doc) return { kind: 'invalid', reason: 'no document loaded' };
    const entities = doc.entities.filter((e) => t.entityIds.includes(e.id));
    return orderChain(entities, this.tolerance);
  }

  resolveFull(t: Toolpath): ResolvedToolpath {
    const doc = documentStore.doc;
    if (!doc) return { kind: 'invalid', reason: 'no document loaded' };
    const entities = doc.entities.filter((e) => t.entityIds.includes(e.id));
    return resolveToolpath({
      entities,
      tolerance: this.tolerance,
      startOverride: t.startOverride ?? undefined,
      direction: t.direction,
    });
  }
}

export const toolpathsStore = new ToolpathsStore();
