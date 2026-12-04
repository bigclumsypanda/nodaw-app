# Interaction cues: cursor and hover

## At a glance

### Rule

- Everything that reacts to a click shows the pointing hand **and** changes on hover; nothing else does.
- The hand comes from one base rule in `src/index.css` by element and role (`button`, `a[href]`, tabs, switches, checkboxes, radios, comboboxes, menu items, options, labels wrapping a control), so build clickable things as `<button>`s or proper roles, never a bare `<div onClick>`:
  - A non-semantic hit area (a clip block, a grid cell, a whole row) adds `cursor-pointer` itself.
- Drags say what they do: `grab`/`grabbing` to move or reorder, the resize cursors for edges and splitters, `crosshair` to draw on a grid.
- While a drag runs the pointer hides and the dragged element lights up (`data-drag-active` through `DragFocus.follow` or the drag's own state, the shell's `.nodaw-drag-shield` over the window), so drags take their moves by pointer capture or window listeners, never by hit-testing:
  - A value drag (sliders, tempo, clip gain, EQ and automation points) moves at half the hand's travel from the press, a tenth with Shift (`FineDrag`, `SliderFineDrag`).
- Disabled controls and static content keep the arrow with no hover change.
- Check new surfaces with `getComputedStyle(el).cursor` in the running app.

A person must see, before clicking, what a click will do. In NoDAW two cues say it: the **cursor** over the element and the element's own **hover** change. Both are required on everything that reacts to the mouse; neither appears on anything that does not.

## Why both

- Don Norman's _signifiers_: an element that can be pressed but does not show it is, for the person, not a button. The pointing-hand cursor is the near-universal "this is clickable" signal on the web and in web-built desktop apps (Codecademy, [Affordances, Signifiers, and Clickability](https://www.codecademy.com/article/ui-design-affordances-signifiers-clickability)).
- Two standards exist. The CSS UI spec, Apple and Microsoft keep the arrow on buttons and rely on hover effects ([Microsoft: mouse interactions](https://learn.microsoft.com/windows/apps/design/input/mouse-interactions)); the web (Bootstrap, shadcn's `init --pointer`) shows the hand on every clickable control. Either works; mixing them does not — "consistency within one product matters most" ([Hidde de Vries, Some pointers on default cursors](https://hidde.blog/some-pointers-on-default-cursors/)).
- NoDAW is built from web parts and it follows the web standard: **the hand on everything clickable, and a hover change as well**, so the cue survives a missed cursor and a dense layout alike.
- Tailwind v4 moved buttons from `cursor: pointer` to `cursor: default`; shadcn documents the base-layer rule that brings the hand back ([shadcn: Button, Cursor](https://ui.shadcn.com/docs/components/radix/button)). Without it every hand-built `<button>`, tab, toggle chip, switch and collapsible header read as a label.

## The rules

1. **The hand on whatever a click acts on.** `src/index.css` gives it by what an element is, not by a class: enabled `button`, `a[href]`, `summary`, `select`, and the roles `button`, `tab`, `switch`, `checkbox`, `radio`, `combobox`, `menuitem*` and `option`, plus a `label` that wraps an enabled control (clicking the label toggles it). So build clickable things as those elements or roles — a `<button>` first, never a `<div onClick>`. Where a non-semantic element must take a click (a clip block, a grid cell, a whole-row hit area), give it `cursor-pointer` itself.
2. **A hover change on the same element.** Neutral items take `hover:bg-accent` (or a tint mixed into their surface), chosen ones `bg-primary/10` with a stronger border, small controls a ring (`hover:ring-[3px] hover:ring-ring/25` on switches, checkboxes and slider thumbs), icon buttons their ghost background. Text links underline. The change is soft and quick (`transition-colors`), no glows or motion (house rules).
3. **The cursor says what a drag does.**
   - `cursor-grab` / `active:cursor-grabbing`: move, reorder (drag handles, song rows, section and track grips), pan a canvas.
   - `cursor-ew-resize` / `cursor-ns-resize` / `cursor-col-resize` / `cursor-row-resize` / diagonal resizes: edges, splitters, window grips, clip trims, tempo drag.
   - **While anything drags, the pointer hides and the dragged element lights up**; the pointer comes back on release. A dragged control trails the pointer and stops at its limits, so a visible cursor ran ahead and changed shape over whatever it crossed; DAWs hide the pointer on drags the same way, so the eye stays on what moves. The dragged element carries `data-drag-active` (react-resizable-panels' splitters `data-separator="active"`), and `src/index.css` then shows the shell's `.nodaw-drag-shield` over the window, so the hidden pointer crosses no other element and nothing under it reacts. A new drag calls `DragFocus.follow(element, event)` on its press (`src/Views/Lib/Drag`: it marks the element once the pointer has moved 3 px, so a click never hides the cursor, and clears it on release, cancel or blur), or sets `data-drag-active` from its own drag state (dnd-kit's `isDragging`, the song drawer's handle), and lights itself with `data-drag-active:` classes. In place: sliders and faders (the shared `Slider`), the playhead and seek ruler, the tempo, splitters and the drawer handle, audio clips and their edges, take bars, piano-roll notes and the roll's middle-button pan, EQ and automation points, reordering (sections, role groups, tracks, effect slots, songs) and `ScrollArea` thumbs. A drag must take its moves through pointer capture or window/document listeners, never by hit-testing (`elementFromPoint`, `pointerenter`) during the move, which the shield would answer. The platform's own scrollbars and the window's move and resize stay native.
   - **A value drag follows the hand at a finer scale**: with the pointer hidden nothing has to stay under it, so a slider's thumb, the tempo, a clip's gain and EQ and automation points move by half the hand's travel from where they were pressed, a tenth while Shift is held (`FineDrag`, `FINE_DRAG_SCALE`; each move adds its own step, so Shift mid-drag never jumps). A slider pressed on its thumb keeps its value and moves from there; pressed on the track it jumps there first (`SliderFineDrag`, which takes the drag from Radix). Placing things — the playhead, clip moves and trims, notes, fades, reordering — follows the hand one to one, since where it lands is the point.
   - `cursor-crosshair`: drawing on a grid (the piano roll's empty cells).
   - `cursor-text`: editable text (browsers give it to inputs).
   - Slider tracks take the hand (a click jumps there); their thumbs take grab.
4. **The arrow everywhere else**: static text, badges, cards that do nothing, read-only facts, and disabled controls. A false hand is as bad as a missing one — the person clicks and nothing happens.
5. **Disabled**: the arrow (the base rule skips `:disabled`, `aria-disabled` and `data-disabled`), `opacity-50`, no hover change. When the reason is not obvious, a tooltip or a line of text says it.
6. **A clickable row or card** shows the hand and its hover tint on the whole surface; controls inside keep their own hand and hover, and clicks on them do not trigger the row.
7. **Keyboard focus** shows `focus-visible` rings only; the mouse never leaves a focus ring behind.
8. **Hover reveals are extras.** A control that appears only on hover (a row's ▶) must also be reachable by keyboard (`focus-visible:opacity-100`), and the row itself must already look interactive.

## Checking a surface

- In the running app (Tauri MCP): `getComputedStyle(element).cursor` over each control — `pointer` for clickable, a drag cursor for draggable, `default`/`auto` for the rest.
- Hover each control: something on the element changes.
- Disabled controls: arrow, dimmed, no hover change.
- Search a change for `onClick` on a `div`/`span`/`li`: make it a `<button>`, or give it a role and `cursor-pointer`.
