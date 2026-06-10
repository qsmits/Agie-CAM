# UI Overhaul Manual Test Checklist

Branch: `ui-overhaul`
Date: 2026-06-10
Tasks covered: T3 (floating dialog), T4 (dialog extraction + sidebar), T5 (halo + pierce drag), T6 (help dialog + hint bar removal)

Run these tests after `npm test`, `npx tsc --noEmit`, and `npm run build` all pass.

---

## 1. Floating dialog drag & position (T3)

1. Open a toolpath dialog. **Expected:** dialog appears in the top-right of the viewer pane.
2. Drag the dialog header: dialog follows cursor to a new position. **Expected:** dialog stays inside the viewport; does not snap back.
3. Release mid-drag then re-grab: position persists correctly.
4. Open a second dialog (e.g., piece dialog via PieceCard click). **Expected:** first dialog closes automatically (one-at-a-time).
5. Press **Esc**: dialog closes. **Expected:** canvas returns to normal state.
6. Reopen the same dialog. **Expected:** it reopens at the last dragged position, not the default.
7. Resize the browser window so the dialog would be off-screen. **Expected:** dialog is clamped back inside the viewport.

---

## 2. Dialog open/close paths (T4)

8. Single-click a toolpath row in the sidebar. **Expected:** toolpath becomes active (color chip highlights); no dialog opens.
9. Double-click a toolpath row in the sidebar. **Expected:** toolpath activates AND toolpath dialog opens.
10. Click the **✎** button on a toolpath row. **Expected:** toolpath dialog opens for that toolpath.
11. Double-click a canvas entity that belongs to a toolpath. **Expected:** toolpath activates AND toolpath dialog opens.
12. Click the **PieceCard** summary line. **Expected:** piece dialog opens.
13. With toolpath dialog open, click PieceCard. **Expected:** toolpath dialog closes, piece dialog opens (one-at-a-time enforced).
14. With piece dialog open, open a toolpath dialog. **Expected:** piece dialog closes, toolpath dialog opens.

---

## 3. Pass child rows in execution list (T4)

15. Load a DXF, assign a toolpath, set **Pocket** cut type and **3 passes**. **Expected:** sidebar shows indented child rows: `1 · rough`, `2 · finish`, `3 · finish` beneath the parent row.
16. Set an **Open contour** toolpath with **2 passes**. **Expected:** sidebar shows `1 · cut`, `2 · cut`.
17. Set passes back to **1**. **Expected:** no child rows shown.

---

## 4. Halo on active toolpath (T5)

18. Load a DXF, assign a toolpath. **Expected:** active toolpath entities show a colored glow (halo) around their strokes; no halo on unselected entities.
19. Click a different toolpath (or press **n** to create a new one). **Expected:** halo moves to the newly active toolpath; previous halo disappears.
20. Inactive toolpaths: pierce circle is rendered without crosshair cursor, not draggable. **Expected:** pointer-events none on pierce circle for inactive toolpaths.

---

## 5. Pierce auto-placement and drag (T5)

21. Load a pocket DXF. **Expected:** pierce circle is placed automatically on the waste side (inside for pocket, consistent with comp setting); circle is shown as dashed.
22. Load an open contour. **Expected:** auto pierce placed off the contour start; dashed circle.
23. Drag the pierce circle to a new position. **Expected:** circle follows cursor; releasing sets a manual pierce point (circle becomes solid). ToolpathDialog Start hole section shows manual coordinates.
24. While pierce circle is manually placed, inspect the ghost. **Expected:** a faint dashed ghost circle appears at the original auto position.
25. Drag pierce circle near the auto ghost position (within ~8 screen px). **Expected:** a snap indicator appears; releasing resets pierce to auto (circle reverts to dashed, ghost disappears).
26. Use the **"reset to auto"** link in the ToolpathDialog Start hole section. **Expected:** pierce returns to auto mode; circle becomes dashed; coordinates update to auto values.
27. Snap to POINT entity: place a DXF POINT within 2 mm of the desired pierce location, then drag/click there. **Expected:** pierce snaps to exact POINT coordinates.

---

## 6. Help dialog and Esc ordering (T6)

28. Press **`?`** while canvas has focus. **Expected:** help dialog opens with "Mouse & keyboard" page shown.
29. Press **`?`** while an input field inside a floating dialog has focus. **Expected:** help dialog still opens (the `?` key is exempt from the input-focus guard).
30. Click each nav section in the help dialog: **Mouse & keyboard**, **Workflow**, **Settings reference**, **Machine notes**. **Expected:** each page renders correctly with its content.
31. Press **Esc** while help dialog is open. **Expected:** help dialog closes; no floating dialog is affected.
32. Click the **`?` button** in the toolbar (far-right position). **Expected:** help dialog opens identically to the key shortcut.
33. With a floating toolpath dialog open AND help dialog closed: press **Esc**. **Expected:** floating dialog closes.
34. Open help dialog while a floating dialog is also open. Press **Esc** once. **Expected:** help dialog closes first. Press **Esc** again. **Expected:** floating dialog closes.

---

## 7. Snap hint overlay (T6)

35. Begin an alt+click snap: alt+click on a LINE or open POLYLINE endpoint (first click). **Expected:** the yellow transient overlay "click second endpoint to snap · **Esc** to cancel" appears at the bottom of the viewer pane.
36. Press **Esc**. **Expected:** overlay disappears (snap cancelled); canvas returns to normal.
37. Complete the snap (alt+click a second endpoint). **Expected:** endpoint moves, overlay disappears.

---

## 8. Canvas interaction unaffected by open dialogs (T3/T5)

38. Open a floating dialog, then pan the canvas (middle-mouse drag or two-finger scroll). **Expected:** canvas pans normally.
39. Zoom the canvas with mouse wheel while a dialog is open. **Expected:** canvas zooms normally; dialog stays in position.

---

## 9. Export correctness (T5)

40. Export a file with auto-pierced pocket toolpath. **Expected:** export completes without error; operator drilling sheet lists correct auto pierce coordinates.
41. Set a manual pierce point, then export. **Expected:** SBL contains the manually set pierce coordinates; drilling sheet reflects the manual position.

---

## 10. Start-point drag (feature: arbitrary start point)

42. **Drag starts:** Click-and-hold the filled start dot of the active (colored) toolpath. **Expected:** cursor changes to `grab`; the dot follows the cursor across the canvas.
43. **Snap to nodes:** Drag near a candidate hollow dot (entity endpoint) within ~8 screen pixels. **Expected:** dot snaps to that endpoint. Release → start dot stays at the node; direction arrow and tab marker update.
44. **Mid-contour placement:** Drag to a location that is NOT on an entity endpoint and release. **Expected:** start dot moves to the committed world position; direction arrow, tab marker, and lead-in all update to reflect the new chain start.
45. **Lone circle:** Assign a CIRCLE entity as a toolpath. Drag the start dot around the circle. **Expected:** on release, the angle is re-derived from the committed position and all overlays update.
46. **Open chain:** Start dot for an open chain is NOT draggable (pointer-events: none, cursor: default). **Expected:** click-to-jump on the two endpoint candidates still works; no drag handle is shown.
47. **Inactive toolpath:** Start dot for a non-active toolpath is NOT draggable. **Expected:** pointer-events: none; hovering shows default cursor.
48. **Pan still works:** Drag on empty background while a closed toolpath is active. **Expected:** canvas pans normally; start-dot drag does not trigger pan (`stopPropagation` in the dot's `onpointerdown` prevents it).
