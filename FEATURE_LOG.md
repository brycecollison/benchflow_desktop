# Feature Log

Implemented features and the decisions that shaped them. Summary of implemented features and design decisions.

## Implemented features

- [x] **Phases reorderable**
  - Drag-reorder already existed in the fullscreen section tab bar; the phase timeline rail also supports drag-reorder.
  - Decision: order is stored per experiment (`phases` array order).

- [x] **Phase list/timeline in left margin of fullscreen editor view**
  - New `PhaseTimeline` rail in `ExperimentModal.tsx` (fullscreen only): phases in stored order with schedule date / duration and completion tick; click jumps to the section, drag reorders.

- [x] **Popup editor view removed — experiments edited in fullscreen only**
  - `isModalFullScreen`/`toggleModalFullScreen` removed from the store; `openModal(expId, phaseKey?)`; popup branch, textarea editor, collapse/expand and per-section attachment cards gone. All call sites updated (calendar phase clicks pass the phase key directly).

- [x] **Default phases removed — phases created by user or protocol template, per experiment**
  - Decision: create-experiment dialog no longer pre-selects the three built-in phases (empty by default); phases are added in the editor ("Add a phase") or come from a protocol template.

- [x] **Protocols page with create/edit, full version history, and template selection at experiment creation**
  - New `Protocols` view (sidebar link) + `/api/protocols` CRUD. Every edit appends an immutable `protocol_versions` row (version number, note, timestamp); history viewable and restorable. Create-experiment dialog (header + flow chart) has a "Protocol Template" select; a chosen template populates the experiment's phases, including built-in phase content/duration and custom phases.
  - Decision: edits are append-only immutable versions (no destructive edit), so history can always be restored.
  - MCP: read-only `list_protocols` tool + `benchflow://protocols` resource added.

- [x] **App icon: capital B top left connected to capital F bottom right by a flow chart arrow**
  - `frontend/public/favicon.svg` redrawn; `packaging/make_icon.py` regenerated `packaging/icon.ico` (exe/installer icon) with the same mark.
  - Decision: F placed bottom right per user request.

- [x] **MCP server verified compatible with current app state**
  - Decision: phase semantics unchanged for MCP (`phases: null` still means "all built-ins + customs", `[]` means none). `test_mcp.py` updated and passing.

## Design decisions

1. **Legacy experiments keep their implicit phases.** Decision: keep status quo; no migration. `phases: null` records keep displaying the three built-in phases.
2. **Protocols are desktop-only.** Decision: defer phone-side support; protocols stay out of notebook sync for now (they still ride along in the SQLite file, so backups carry them).
3. **Template application is create-time only.** Decision: no retro-application or merge of updated templates into existing experiments.
4. **UI verification gap resolved.** Decision: `frontend/scripts/experiment-editor-check.cjs` passes end to end. Required Playwright (devDependency) and two script fixes: the API mock returned the notebook object for `/api/sync/conflicts` and `/api/protocols`, crashing `SectionConflicts` (`conflicts.filter is not a function`); two assertions aligned with current reality — Chrome serializes `flex-start` as `flow-start`, and highlights persist as `<mark data-color=…>` rather than a bare `<mark>`. Fullscreen editor, phase timeline, splitscreen (single primary rail), and the icon also verified live in Chrome via the browser harness.
5. **Phase timeline shows the primary experiment only in splitscreen mode.** Decision: keep primary-only; the right pane keeps no rail of its own.