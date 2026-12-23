# Changelog

All notable changes to the Mailing Labels widget are recorded here, newest first.

## 1.9.0 (2026-12-23)

### Added
- Mailing labels data action (off by default). Turn on **Offer Mailing labels as a data action** in the settings and other widgets list Mailing labels in their action menus: a Table, a Select or List widget, or the Right Click widget's menu. The records picked there are handed to this widget and their shapes are used like a drawn selection, with the buffer distance that is set. Several records are merged into one shape first.
- Up to 500 records are taken at a time. Records with no shape, or a different kind of shape than the first, are left out and the widget says how many were used.
- Help guide: a Mailing labels section, shown only when the setting is on.

### Changed
- `src/vendor-shims.d.ts` is new: editor-only declarations for the data action. It stays out of the release zip like the other shim files.

### Tests
- `tests/record-action.test.cjs`: 9 tests for the off-by-default setting, the payload built from another widget's records, the action itself and the help text. Run both files with `node --test tests/parcel-search.test.cjs tests/record-action.test.cjs`.

### Notes
- Apps already built are unchanged until the setting is turned on.
- Translations: the new text is English until the next `exb-i18n sync`.
- Seen in a running app (EB 1.22, Chrome) from the Right Click widget's menu: Mailing labels on a park polygon opened this widget and selected the owner of that parcel. Not yet tried from a Table or Select widget, or with several records at once.

## 1.8.2 (2026-12-04)

### Fixed

- Map popups are turned off and back on through the map's own `popupDisabled` switch in Experience Builder 1.22 (the view's `popupEnabled` only on maps without it). When the widget is done with the map, popups go back to what the app had, instead of always being turned on. Add mode, Delete mode, parcel picking and the open widget each hold popups off on their own, so ending one does not bring popups back while another still needs map clicks.
- Closing or reopening the widget no longer clears the map's own graphics, which belong to the app and to other widgets.
- The settings panel sends the sign-in token in the request body, never in the web address, when it reads a layer that is not in the map or checks its filter.
- Address service errors are now translated instead of always showing in English.
- Highlights no longer change the map. The widget used to turn off the map's own highlight color while it was open (which also hid other widgets' highlights), set a deprecated highlight option on every feature layer, cleared a private highlight setting, and set every layer's highlight to cyan when it closed. Selected records are now shown only with the widget's own graphics, as they already were on screen, and the map's highlight settings are never touched.
- A hidden layer no longer flashes on for a moment when its records are highlighted.
- Connecting to a map no longer clears the feature effects and layer view filters that the app or other widgets set.
- Selections are highlighted even when drawing is turned off in the settings.
- Adding to a selection (Add mode, click selection, another shape) now keeps the earlier records highlighted. Before, only the newest records were highlighted. Removing a record in Delete mode or removing a selection area redraws the records of every remaining selection, and a record in two overlapping selections is drawn once.
- A secured address service on your portal or a federated server now works: the signed-in user's token is sent in the request body, never in the address. The settings Test button uses the token too.
- Layer queries, map zooms and address lookups are cancelled, not only ignored, when the selection is cleared, the widget closes, Escape is pressed, a new drawing starts or the map changes. A cancelled request no longer shows an error. In Select parcels, a new search or lookup cancels the old one, and Stop picking cancels pending picks.
- The two hidden map layers the widget adds have translated titles.

### Changed

- Geometry work (buffers, the shape checks, parcel union) uses the Maps SDK geometry operators instead of the deprecated geometryEngine. On Experience Builder 1.22 the SDK 5.2 names (for example `bufferExecute`) are used; on 1.20 and 1.21 the older `execute` names, so those releases keep working.

### Tests

- New tests for popup control (map component and view fallback, restoring the app's setting, several holds at once, map switch), the widget's holds while open, in Add and Delete modes and during parcel picking, keeping the map's graphics, the token in the request body and the translated address errors.
- New tests for the geometry operators under both SDK naming schemes, highlights that use no layer view and leave hidden layers hidden, cancelling a selection, the address lookup and parcel picks, the address service token (POST for a secured service, plain GET for a public one), the translated layer titles, and highlights that keep every selection when one is added or removed.

## 1.8.1 (2026-12-03)

### Fixed

- Security: `dompurify`, which `jspdf` brings in, is locked at 3.5.1 in `pnpm-lock.yaml` (was 3.4.17). Clears Dependabot alert GHSA-qm7q-q8h9-jg8q, which affects versions before 3.4.18. No widget code changed.

## 1.8.0 (2026-12-03)

### Added

- Field names, requested on Esri Community. A new Field names section in the settings lets the app builder rename Name, Address 1, Address 2, City, State and ZIP Code, for example to Suburb and Postcode. The names become the CSV column headings, the entries in the Sort list, and the row labels in the field mapping. A box left empty keeps the default, so existing apps and CSV mail merges are unchanged.
- The help guide names the ZIP sort the way the Sort list shows it when it has been renamed.

## 1.7.0 (2026-12-03)

### Fixed

- A layer that is not in the map and has no shapes (a table) selected every record it held, up to the service limit, whatever was drawn. A table cannot be searched with a shape, and the service answers a shape search on one with all of its rows. The widget no longer sends that search: it says the layer has no shapes and selects nothing. The settings panel shows the same warning as soon as the layer is read.
- A service that returns records from outside the selection shape is now caught. When most of what comes back lies outside the shape, nothing is selected and a message says so, instead of printing labels for everyone.

### Added

- Find records by a matching field in a map layer, for address layers that are not in the map. Choose the map layer to select on (for example parcels), the matching field in it and the matching field in the address layer (for example a parcel ID). Users select on the map layer and the widget looks up the records with the same values. This is how a table with no shapes, such as owner records, is used. Every owner of a selected parcel is returned, the parcels are outlined on the map, and drawing, clicking, address search, the Right Click and message action hand-offs and parcel selection all work through the link.
- With a linked layer, parcel selection picks parcels on the linked map layer.

### Changed

- `manifest.json` `exbVersion` is 1.22.0. The test file looks for the Experience Builder 1.22 client by default.

## 1.6.0 (2026-12-03)

### Added

- First name and last name fields, requested on Esri Community. Each field mapping has an optional Last name field for data that keeps names in two fields. Labels, the preview, the Review list and the CSV show them together as "First Last", and Sort by name uses the last name. Leave it empty and nothing changes.
- Filter (optional) for an address layer that is not in the map, with a Check filter button that reports how many records match. A layer in the map takes its filter from the web map; a layer outside the map had no way to get one. Picking data that carries its own filter brings that filter along. The same service can serve both address types with different filters.

### Fixed

- Clicking a record on the map selected that record and every neighbor sharing a boundary with it, because the layer was searched again with the record's shape. The clicked record is now the selection. When labels come from the other address layer, that layer is still searched with the clicked shape.
- The map click that places a point or closes a drawn shape could arrive after the drawing finished and add a second, unwanted click selection on top of the drawn one. That click is now ignored.
- Selection now matches what the map shows: a filter another widget put on the layer and the map's time extent are applied, so hidden records are not selected (playbook Section 12.16).

### Changed

- Removed the Selection layer setting. The widget never read it, so it only suggested a choice that did not exist: selection always runs on the address layer of the chosen address type.
- The recipient name is built in one place (`runtime/name-field.ts`) for labels, CSV, sorting and duplicate checks.

## 1.5.0 (2026-12-02)

### Added

- Address layers that are not in the map, requested on Esri Community. Each address type (physical and owner) has a Layer source setting: a layer in the map, or a layer that is not in the map. For the second, pick the layer from the data added to the app or paste its REST URL (one layer, ending in a layer number such as `/FeatureServer/0`). The map stays free of extra layers.
- Everything works the same with a layer outside the map: draw and click selection, address search, the Right Click and message action hand-offs, parcel selection, the Review list, PDF, Print and CSV. Selected features are outlined on the map with graphics, and results come back in the map's spatial reference.
- Settings read the layer's fields, name and geometry type from the service, using the signed-in portal token when the service needs one. Field mapping and the parcel layer check work from that.
- Exported settings files carry the layer URL. The data pick itself belongs to one app and is left out, the same as the map binding.
- Help guide: a troubleshooting line for a layer that does not load, shown only when a layer outside the map is configured.

### Changed

- Runtime panel brought up to the shared widget playbook. Every control is now a jimu-ui or Calcite component: card headers, the Owner and Physical switch (two pressed-state buttons), the format, font, sort and buffer unit lists, the number boxes, the output filter checkboxes, the partial sheet grid, address search, and the Print, PDF, CSV and Clear buttons. The confirm prompt is a jimu-ui Modal and messages are a jimu-ui Alert.
- Every color in the panel comes from the Experience theme through `useTokens()`, read by a small `ThemeScope` function component, so the widget follows the app's colors and dark themes. The draw tool icons take the button text color.
- One polite live region now announces results. The header count is a Calcite chip.
- The format list shows the sheet size and label count beside each Avery number.
- All remaining English-only text goes through the translator: settings messages, field mapping labels, sample preview text, buffer units and the confirm prompt. Run the i18n kit `sync` before publishing.
- Label format descriptions and the "no mailing data" messages no longer use em dashes.
- `style.css` uses theme variables and no longer styles plain inputs, since none are left.

### Fixed

- The "Searching" spinner in address search did not turn. It is now a Calcite loader.
- The settings panel decided whether an import or export had failed by looking for the English word "failed" in the message, which broke in other languages.

## 1.4.0 (2026-11-25)

- Add a "Select at location" message action. Other widgets (Search, Map, an assistant) can hand a place to Mailing Labels from their Action tab, on the "Location changes" or "Record selection changes" trigger. The place is selected the same way a Right Click hand-off is.
- A sender can include a distance in feet with the location; it is applied as the buffer for that selection. Without one, the buffer already set in the widget is kept.
- No change to the widget itself: the action writes the same `actionPoint` payload the widget already reads.

## 1.3.0 (2026-11-10)

- Add a Review list above the preview, requested on Esri Community. It shows every selected record with its ID, name and address. Remove leaves a record out of PDF, Print and CSV export; Restore and Restore all put records back. A filter box appears for lists longer than eight records, and very long lists show the first 300 matches.
- Rows follow the active Sort, so the list reads in the same order the labels print.
- Add a Show Review list switch under Output defaults (on by default). Turning it off hides the card, its help section and the ID field settings, and ignores any removals, so nothing is silently left out.
- Add an optional ID field (Review list) to the physical and owner field mappings, for example the parcel PID. It is shown in the list only and never printed.
- Built as a function component (`components/ReviewList.tsx`) on jimu-ui `Button`/`TextInput` and theme tokens, per the shared widget playbook. Beacon records a `review-remove` action, with no record data.
- The label preview now shows the first label that will actually print, skipping removed records.
- Removals reset when the selection is cleared or the address type changes. Exporting with every record removed shows a message instead of an empty PDF.
- Help guide: new "Checking the list before you export" section.
- Tests: Review list coverage added; two layout tests updated for independent card collapse (the one-panel accordion was removed with the 1.2.0 release).

## 1.2.0 (2026-10-22)

- Fix (released with 1.2.0): parcel selection could read the physical address-point layer instead of the owner parcels. A Parcel layer source setting (owner or physical) now picks it, with a configurable label for the search field. Parcel lists no longer show internal object IDs, and the address search card no longer reserves empty space.

- Refine layout: owner-only parcel selection after Draw selection, address-type switch first, compact accordions, bounded parcel list, and a persistent export footer.

- Add parcel selection using the existing address layer, with an optional attribute search field.
- Support repeated map clicks, multiple parcels, automatic search zoom, persistent outlines, individual removal, and combined boundary buffers.
- Use the chosen parcels' complete geometry with the existing buffer and mailing selection workflow, including separate owner/physical address layers.
- Add exact text, numeric, and GUID searches, safe query values, duplicate-match choices, and stale-request protection.
- Add localized controls, feature-gated help, and configuration documentation. New untranslated messages fall back to English.

## 1.1.5 (2026-10-09)

- Localize section headings such as Draw selection, label-format descriptions, selection notifications, and settings help that previously bypassed translation calls.
- Read shared format descriptions lazily so changing the app language updates them after import.
- Add French translations for the newly exposed text, preserving placeholders. AI translations remain unreviewed in the translation lock.
- Declare the existing Show help guide option in the settings config type.
- Checked with Experience Builder 1.21 TypeScript and webpack, plus French-to-English render and notification regression checks.

## 1.1.4 (2026-09-18)

- Settings: a **Show help guide** option. Turn it off and the question-mark button and the first-run hint both disappear; the guide itself is untouched. Undefined means on, so apps configured before this release keep their help button.

## 1.1.3 (2026-09-18)

- Security: the beacon's session id now falls back to `crypto.getRandomValues` and then to a clock value instead of `Math.random`, which CodeQL flags as insecure randomness (shared beacon 1.1.1). The id only groups one page load's events; it is never a secret or a credential.
- Build: `tsconfig.json` is `jsx: react-jsx` with `jsxImportSource: @emotion/react`, matching the Experience Builder client. ts-loader reads the widget tsconfig, and the previous classic `jsx: react` setting made the settings panel and runtime fail with "Cannot convert undefined or null to object" after a full rebuild. No functional change.

## 1.1.2 (2026-09-18)

- Added: anonymous usage and error telemetry (shared beacon module; off unless the portal publishes an exb-beacon-sink table; telemetry: false in config disables it).

## 1.1.1 (2026-09-17)

- Packaging: the Visual Studio editor shims are no longer in the release zip. `publish.ps1` strips them from a staging copy (`$ReleaseOnlyExclude`) and refuses to zip if any ambient `declare module` of react, jimu or esri survives. The shims stay in the GitHub repo; clone users delete them before building.
- Fixed: Maps SDK 5.x (Experience Builder 1.21) compatibility. The selection highlight is now hidden and restored through view.highlights on 5.x (MapView.highlightOptions was removed), the original highlight style is saved and put back rather than reset to cyan, and reopening the widget no longer throws when view.popup is undefined (closePopup() is used when present).

## 1.1.0 - 2026-09-10

### Added
- In-widget Help guide. A Help button in the widget header opens a short, searchable, plain-language guide whose sections adapt to the features the app has turned on (map selection, address search, and physical or owner address).
- First-run hint on the main view that points new users to the guide. It is dismissed per browser and namespaced by widget id.

### Fixed
- Visual Studio Error List flooded with errors from jimu-core files on the Experience Builder 1.21 pnpm layout ("Cannot find namespace '__esri'", "Cannot find module '@esri/...'", "is not a module"). The widget tsconfig used path mappings that pulled Esri's own source into the widget's type check. Converted the widget to the self-contained editor type check (no path mappings, classic JSX, ambient module shims in src/exb-editor-shims.d.ts), so Visual Studio reports zero errors for the widget's files. This is an editor-only change. The webpack build is unaffected.

### Changed
- Consolidated the editor type shims into src/exb-editor-shims.d.ts.

## 1.0.0

### Added
- Initial public release on GitHub and Esri Community. Mailing labels from feature layer data, with address search, drawing and click selection, optional buffer, eight Avery formats, partial-sheet support, sort and filter options, live preview, and PDF, print, and CSV output.
