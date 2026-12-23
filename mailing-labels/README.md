# Mailing Labels Widget

An ArcGIS Experience Builder custom widget that generates print-ready mailing labels from web map layer data. Find features by address search, drawing, or click, then export to PDF or CSV in a standard Avery layout.

The widget is published and discussed on Esri Community:
https://community.esri.com/t5/experience-builder-custom-widgets/mailing-labels-custom-widget/ta-p/1618376

## Features

### Select parcels (Owner addresses only)

In Builder settings, enable **Parcel selection**. At runtime, choose **Owner** at the top: **Select parcels** appears after **Draw selection** and before **Output**. It is hidden for Physical addresses. It inherits the existing primary address layer (or the owner layer in an owner-only app); there is no second layer picker. That layer must contain parcel polygons. Choose an optional **Search field**, such as parcel number, or leave it empty for map picking only.

Click **Pick parcels on map**, then click inside each parcel to add it. Keep clicking to add more. Click **Stop picking** or press Escape when done. Every click is processed in order; clicking a parcel twice does not duplicate it. For overlapping polygons, the first record returned at the click is added; use attribute search to distinguish overlaps. Searches match the full field value, respect layer filters, and show up to 50 matches with record IDs.

Search matches join the same parcel list and automatically zoom to its extent. Map clicks keep the current extent so you can continue picking nearby parcels. All chosen parcels stay outlined, including when the parcel layer is hidden. Use **Zoom to parcels**, **Remove**, or **Clear parcels** to manage the selection. The list supports up to 100 source parcels and remains intact when its section is collapsed while opening Output.

Set **Buffer distance** and its unit, then click **Select around parcels**. The combined full parcel polygons drive the buffer rather than centroids. Zero distance uses the unbuffered boundaries. Mailing records come from the current physical or owner address layer, and records touching the selection boundary are included. Changing parcels or distance clears the previous mailing results so you cannot export an outdated selection; click **Select around parcels** again to refresh them. The existing mailing-record cap still applies. Switching to Physical addresses removes the parcel list and its map outlines; choose Owner again to begin a new parcel selection.

Drawing and the older add/delete tools are disabled while parcel picking is active. Stop picking before switching tools. Clear, map changes, closing the widget, and configuration changes cancel pending parcel requests and remove their highlights.

### Find features

- Address search with type-ahead suggestions, map zoom, and a pin marker at the geocoded location
- Drawing tools: point, multipoint, line, polygon, rectangle, and circle
- Optional data action: other widgets (a Table, a Select widget, a right-click menu) can send their records here with **Mailing labels**. Off by default; turn on **Offer Mailing labels as a data action** in the settings
- Click-to-select against individual features: a click selects the clicked record only
- Selection follows what the map shows: layer filters and the map's time extent apply
- Optional buffer around drawn or clicked geometry in feet, meters, kilometers, or miles
- Add and delete modes for refining a selection without starting over
- Original drawn graphic and the buffered area are shown in different colors so it is clear what is driving the selection
- Accepts a selection from the Right Click widget via the mailing label action
- Accepts a selection from the Custom Draw widget (can be enabled or disabled in settings)

### Configure output

- Choice of address type when the layer has both an owner mailing address and a physical address
- Optional separate data layer for owner addresses (typical for parcel data with a separate owner table published as a feature layer)
- Eight Avery formats: 5160, 5161, 5162, 5163, 5164, 5165 (full sheet), 5167 (return address, 80 per sheet), and 5168 (shipping, 4 per sheet)
- Font sizes from 5pt to 16pt, with the smaller sizes useful for the tiny 5167 return-address label
- Sort labels by name, city, state, or ZIP. ZIP sort produces the order USPS bulk mail expects
- Rename the address parts to match your data (Suburb for City, Postcode for ZIP Code). The names show as the CSV column headings and in the Sort list
- Names in one field or two: map a single name field, or a first name field plus an optional last name field. Two fields print as "First Last" and sort by last name
- The default sort is configurable in the widget settings (Output defaults), so an app can open with Name (A to Z) preselected while users can still change it
- Filter out empty records (confidential parcels) and duplicate labels, both on by default

### Partial sheet support

- Pick a starting label slot on the first sheet so you can finish a partly used Avery sheet without waste
- Click-to-pick visual grid that matches the chosen format
- Collapsed by default since most users do not need it

### Preview and export

- Review list of every selected record with its ID, name and address, in the same order as the active Sort. Remove leaves a record out of the PDF, Print and CSV; Restore or Restore all puts it back. A filter box appears for longer lists. The ID column comes from the optional ID field set in each field mapping (for example the parcel PID); it is never printed on labels
- Live label preview that shows what one label will look like at the current format, font, and field mappings, using the first real selected feature
- Optional Wrap long lines setting (off by default). When on, lines wider than the label, such as lengthy owner names, continue on the next line, and the font steps down (to a 5pt floor) if needed so no line is dropped. When off, each line stays on one line and is trimmed with an ellipsis at the label edge
- Print labels button that opens the PDF directly in a new tab with the print dialog primed
- PDF download button
- CSV export button for mail merge or downstream processing
- Clear button to drop all selections

### Layers that are not in the map

- The physical and owner address layers can each come from data that is not in the web map, so the map does not need extra layers just for labels
- Pick the layer from the data added to the app, or paste the REST URL of one feature layer
- Optional filter for that layer (for example `STATUS = 'Current'`), with a Check filter button that shows how many records match
- Tables with no shapes work too, such as owner records: link the table to a layer in the map by a matching field (for example a parcel ID). Users select on the map layer and the widget looks up the matching records
- Selection, address search, parcel selection, the Review list and every export work the same; selected features are outlined on the map

### Help

- In-widget Help guide behind a Help button in the header: a short, searchable, plain-language guide that adapts to the features the app has turned on
- First-run hint that points new users to the guide, dismissed per browser

### Polish

- Collapsible sections so the widget fits a normal sidebar without scrolling
- Theme-aware typography and WCAG-compliant labeling
- Selection count badge in the widget header
- Distinguishes empty selection from "selected, but no mailing data" (confidential records)

## Requirements

- ArcGIS Experience Builder Developer Edition 1.20 to 1.22. The included editor configuration is tailored to the pnpm layout used since 1.21.
- The data source must be a **Feature Layer**, either a layer in the map or one that is not in the map (picked from the app's data or given as a REST URL). Map services and related tables are not supported. If your mailing data lives in a related table, publish that table as a feature layer to your Portal as a workaround.
- Selection is capped at 2,000 records to keep export times reasonable.
- jsPDF is declared in the widget's `package.json` and is installed by Experience Builder's client-level `pnpm ci`. Do not run `npm install` inside the widget folder.
- A geocoding service URL is only required if you want to use address search. Any ArcGIS GeocodeServer works, including a portal locator or the Esri World Geocoder. A secured locator on your portal or a server federated with it gets the signed-in user's token, sent in the request body.

## Configuration

Open the widget settings in the Builder and configure:

1. **Map widget selection** - choose which map the widget should listen to.
2. **Layer and field mapping** - for each address type choose the **Layer source**: **A layer in the map**, or **A layer that is not in the map** to keep the map free of extra layers. For a layer that is not in the map, pick it under **Data added to this app** or paste its **REST service URL** (one layer, ending in a layer number such as `/FeatureServer/0`). If that layer is a table with no shapes, set **Find records by** to **A matching field in a map layer** and pick the map layer and the two matching fields. Then pick the feature layer that holds the address data and map its fields to Name, Address Line 1, Address Line 2, City, State, ZIP, and Country. Optionally configure a second owner layer if your data has separate property-owner records.
3. **Geometry selection** - enable click selection, draw selection, or both. Optionally allow the widget to accept geometry from the Custom Draw widget.
4. **Label format and font** - defaults for the dropdowns. Users can change these at runtime.
5. **Geocode service URL** - paste your GeocodeServer URL to enable address search. A Test button verifies the service responds before saving.
6. **Field names** - optional names for Name, Address 1, Address 2, City, State and ZIP Code. They are used for the CSV column headings, the Sort list and the rows in the settings panel. Leave a box empty to keep the default.
7. **Review list** - the **Show Review list** switch under Output defaults turns the feature on or off (on by default). When it is on, the optional **ID field (Review list)** under each field mapping picks the field users recognize records by, such as the parcel PID. It shows first on each row and is not printed.

## Install

1. Download the widget release from the [GitHub releases page](https://github.com/brianmcleer/mailing-labels-widget/releases) or from the [Esri Community attachment](https://community.esri.com/t5/experience-builder-custom-widgets/mailing-labels-custom-widget/ta-p/1618376).
2. Extract the archive and place the `mailing-labels` folder inside your Experience Builder Developer Edition install:
   ```
   <ExB Install>/client/your-extensions/widgets/mailing-labels/
   ```
3. From the `client` folder, run:
   ```
   pnpm ci
   ```
   Experience Builder's bootstrap installs the widget dependency declared in `package.json`; no per-widget install is needed.
4. Restart Experience Builder. If Visual Studio was already open, close it and remove the widget's `.vs` cache before reopening the folder.

### The release zip and the editor shims

The zip is the widget only. The Visual Studio type shims in the repo (`mailing-labels/src/exb-editor-shims.d.ts`) are left out on purpose: their ambient `declare module` blocks are not file-scoped and would rewrite the react, jimu and esri types for every other widget in your `your-extensions` folder.

If you clone the repository instead of using the zip, delete `mailing-labels/src/exb-editor-shims.d.ts` before building; nothing else depends on it.

## Usage telemetry

This widget records anonymous usage counts and errors so the GIS Division can see which widgets and versions are in use and which errors users hit. It records the app id and title, widget name and version, the action name, a truncated error message, the site host name and browser family. It never records usernames, coordinates, addresses, attribute values or URLs with query strings. Where the data goes: on page load the widget asks the app's portal for a public item tagged `exb-beacon-sink` and posts to that table. If your portal has no such item, nothing is sent anywhere. To turn it off for an app, set `"telemetry": false` in the widget's config, or users can enable Do Not Track in their browser. The shared module is `src/shared/beacon.ts`.

## Troubleshooting: `mailing-labels is duplicated`

If `npm start` (or `pnpm start`) stops with `mailing-labels is duplicated`, Experience Builder found two copies of the
widget registered under the same name. A single, correctly placed copy cannot duplicate itself,
so a second copy is present somewhere. Check, in this order:

1. A nested folder: `widgets\mailing-labels\mailing-labels\`. The `manifest.json` must sit directly
   inside `widgets\mailing-labels\`, not a level deeper. This is the usual cause when a zip is
   extracted into a folder that already has the widget's name.
2. A leftover folder from an earlier build or version, including any `-copy` folder or a folder
   under a previous name if the widget was renamed.
3. A stale compiled build in `client\dist\widgets\mailing-labels`. Stop the client server, delete
   that folder (or run a clean build), then start again.

Tell for the nesting case: if removing one copy makes the widget vanish from the build entirely,
the copy that remains is nested too deep. Move it so `manifest.json` is directly inside the
widget folder.

## Feedback

Bug reports and feature requests are welcome on the GitHub repo:
https://github.com/brianmcleer/mailing-labels-widget/issues

For broader discussion and screenshots from other users, see the Esri Community thread:
https://community.esri.com/t5/experience-builder-custom-widgets/mailing-labels-custom-widget/ta-p/1618376

## License

Apache-2.0. Copyright 2026 City of Grand Junction, CO.

## Localization checks

Version 1.1.5 connects helper headings, label-format descriptions, selection notifications, and settings help to the app locale. Format metadata follows locale changes after import. French additions preserve placeholders and are marked as unreviewed machine translations; catalog coverage is not a native-language review. Other languages use Esri translations, the shared memory, and English fallbacks until translations are available. Run the i18n kit audit and test runtime and settings when changing UI text.

## Parcel search validation

Run `node --test tests/parcel-search.test.cjs tests/record-action.test.cjs` with Node 22.18+ and the Experience Builder client installed. Set `EXB_CLIENT` when the client is outside `C:/arcgis-experience-builder-1.22/client`. The tests cover query escaping, numeric identifiers, duplicate matches, layer filters, full parcel geometry, buffering, address-layer targeting, stale requests, the Review list (deduping, Remove/Restore, export exclusion, and reset on clear), layers that are not in the map (URL rules, filters, loading, highlighting and click selection), split first and last names, click selection of a single record, tables linked to a map layer by a matching field, renamed address parts, services that ignore the selection shape, map popups that go back to the app's own setting, cancelled queries, the geometry operators under both SDK naming schemes, highlights that leave hidden layers hidden, the address service token, and the playbook pins (jimu-ui controls only, theme tokens only, one live region, no em dashes). Before publishing, test Select parcels in the Builder and runtime against the configured parcel service, with zero and positive buffers and both address types.

### Compact runtime layout

The address-type switch stays at the top. Selection tools precede Output, the Review list and preview sit just above the export buttons, and Print/PDF/CSV/Clear stay in a fixed footer. Each panel opens and closes on its own; only Partial sheet starts collapsed. Parcel inputs share rows and the parcel list has its own bounded scroll area. Short panels and increased browser zoom retain an internal overflow fallback rather than hiding controls. Fit depends on the widget dimensions assigned by the app builder, not just monitor resolution.
