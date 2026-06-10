# Arbitrary Start Point (drag the start dot) — Design Spec

Date: 2026-06-10
Status: implemented on branch start-point (T1–T6)
Motivation: on this controller the separation-cut tab always sits immediately
before the contour start point, so tab placement = start placement. Start
placement is currently quantized to entity endpoints (resolve.ts snaps the
stored `startOverride` Point to the nearest node), which gives almost no
freedom on contours made of few long entities.

Approach (approved): **A — virtual split at resolve time.** The DXF document
and toolpath `entityIds` are never mutated; the resolver synthesizes two
entities from the step containing the override point. Downstream consumers
(orientation, offset, emitters, validation, pierce auto-placement, tab marker)
read resolved-walk geometry and need zero changes.

## 1. Geometry

### New pure module `src/chain/split.ts`
- `projectOntoWalk(walk, p) → { stepIndex, t, point, distance }` — nearest
  point on the chain; `t ∈ (0,1)` is the parameter along the step (arc-angle
  fraction for arcs, length fraction for lines/polyline segments).
- `splitStepAt(step, t) → [stepA, stepB]` — synthesizes two entities:
  - line → two lines sharing the split point;
  - arc → two arcs splitting the sweep at the angle, respecting `reversed`
    traversal;
  - polyline → two polylines split at the segment parameter; a split bulged
    segment divides its arc keeping the same center/radius, bulge recomputed
    per half.
  - Synthesized ids: `<origId>#a` / `<origId>#b` (stable viewer keying); they
    exist only inside the resolved walk.

### `resolve.ts` closed-chain branch
Replace snap-to-nearest-node with: project override onto walk.
- Projection within ε (1e-6 mm) of a node → pure rotation (today's behavior,
  no split, no slivers).
- Otherwise split that step, rotate the walk to begin at `stepB`, append
  `stepA` at the end; `nodePoints[0]` = split point.
- Invariants by construction: total length and signed area unchanged (sub-arcs
  of one circle sum to the parent sweep) — comp-side math untouched.

`startOverride` stays a plain `Point` (already persisted). Re-projected on
every resolve: small geometry shifts keep the start stuck to the nearest
contour point. Old projects whose override was a node resolve identically.

## 2. UI — drag interaction (Viewer)

- The start dot is a drag handle for the ACTIVE toolpath. Same pattern as
  pierce drag: pointerdown + stopPropagation, local `$state` live preview,
  commit `setStartOverride(id, point)` on release.
- During drag the cursor projects through `projectOntoWalk`; the preview dot
  slides along the contour only.
- Snap to entity endpoints within 8 screen px (same threshold as pierce snap).
- During drag only the start dot tracks the cursor (dot-only preview, projected onto the contour); direction arrow, lead-in, tab marker, and pierce ghost update on release (deliberate tradeoff — see plan).
- Candidate dots stay as click-to-jump shortcuts.
- Help dialog: one new row — "drag start dot — slide cut start (and tab)
  along the contour."

## 3. Edge cases

- Split within ε of a node → rotation only.
- Lone circle → existing angle-override path, untouched.
- Open chains → start-dot drag disabled (endpoint flip behavior stays).
- Direction reverse after placement → override is a position, not a
  parameter; start stays put.
- Stale override (> 2 mm from the chain after geometry edits) → resolver
  still projects to nearest point; export validation adds a WARNING
  ("start override is far from the contour — re-place it").

## 4. Testing

- `splitStepAt`: line / arc / reversed arc / polyline-with-bulge — halves
  meet at the split point, lengths sum to parent, arc sweeps sum exactly.
- `projectOntoWalk`: nearest-point correctness incl. equidistant tie.
- Resolver: split chain has identical total length and
  `resolvedWalkOrientation` area/ccw; `nodePoints[0]` = split point.
- Emission: ISO for a split square has 5 segments; output byte-stable.
- Regression pin: override exactly at a node → byte-identical export to the
  pre-feature snap behavior.
- Drag interaction → manual test checklist (PR description).

## Decisions log

| Decision | Choice |
|---|---|
| Interaction | Drag the start dot along the contour (snap to nodes; candidates stay) |
| Architecture | A — virtual split at resolve time; no document mutation |
| Data model | unchanged (`startOverride: Point`) |
| Open chains | excluded (endpoints only, as today) |
