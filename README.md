# Mailing Labels Widget

[![License](https://img.shields.io/github/license/brianmcleer/mailing-labels-widget)](LICENSE) [![Release](https://img.shields.io/github/v/release/brianmcleer/mailing-labels-widget?display_name=tag)](https://github.com/brianmcleer/mailing-labels-widget/releases) [![Issues](https://img.shields.io/github/issues/brianmcleer/mailing-labels-widget)](https://github.com/brianmcleer/mailing-labels-widget/issues)

An ArcGIS Experience Builder custom widget that generates print-ready mailing labels from web map layer data. Find features by address search, drawing, or click, then export to PDF or CSV in a standard Avery layout.

Built and tested on Experience Builder Developer Edition 1.22 (React 19, Maps SDK for JavaScript 5.2). It also runs on 1.20 and 1.21. The 1.18 and 1.19 lines are no longer maintained.

## Where to find this widget

- **Esri Community thread** (overview, screenshots, discussion): https://community.esri.com/t5/experience-builder-custom-widgets/mailing-labels-custom-widget/ta-p/1618376
- **GitHub releases** (download the latest zip): https://github.com/brianmcleer/mailing-labels-widget/releases
- **Issues** (bug reports and feature requests): https://github.com/brianmcleer/mailing-labels-widget/issues

## What's new

Recent additions (May 2026):

- Address search with type-ahead suggestions, map zoom, and a pin at the geocoded address
- Print labels button that opens the PDF and triggers the print dialog directly
- Sort options: name, city, state, or ZIP (ZIP for USPS bulk mail)
- Partial sheet support so you can finish a half-used Avery sheet
- Live label preview that uses the first real selected feature
- Three more Avery formats: 5165 (full sheet), 5167 (return address), 5168 (shipping)
- Font sizes 5pt and 6pt for the tiny 5167 labels
- Geocode service URL setting with a Test button
- Accept selection from the Right Click widget via a mailing label action

See the Esri Community thread for the full changelog going back to the original 1.18 release in May 2025.

## Features at a glance

- Eight Avery formats: 5160, 5161, 5162, 5163, 5164, 5165, 5167, 5168
- Address search, drawing tools (point, multipoint, line, polygon, rectangle, circle), and click-to-select
- Optional buffer in feet, meters, kilometers, or miles
- Add and delete modes for refining a selection
- Owner mailing address and physical address support on the same or separate layers
- CSV export, PDF download, and direct print
- Filter empty records and duplicates
- Sort labels for USPS bulk mail
- Collapsible sections, theme-aware typography, WCAG-compliant labeling

## Requirements

- ArcGIS Experience Builder Developer Edition 1.22 (1.20 and 1.21 also work).
- A Feature Layer input. Map services and related tables are not supported.
- Selection cap of 2,000 records.
- jsPDF (installed from the widget's `package.json` when you run `pnpm install` in the EB `client` folder).
- A geocoding service URL if you want address search.

## Install

1. Go to the [Releases page](https://github.com/brianmcleer/mailing-labels-widget/releases) and download the latest `mailing-labels.zip`.
2. Extract the archive and drop the `mailing-labels` folder into:
   ```
   <ExB Install>/client/your-extensions/widgets/mailing-labels/
   ```
3. From the `client` folder, run `pnpm install` (Experience Builder 1.22 uses pnpm; use `npm install` on an older release whose `client` folder has a `package-lock.json`). This installs the widget's dependencies.
4. Restart Experience Builder.

### The release zip and the editor shims

The zip is the widget only. The Visual Studio type shims in the repo (`mailing-labels/src/exb-editor-shims.d.ts`) are left out on purpose: their ambient `declare module` blocks are not file-scoped and would rewrite the react, jimu and esri types for every other widget in your `your-extensions` folder.

If you clone the repository instead of using the zip, delete `mailing-labels/src/exb-editor-shims.d.ts` before building; nothing else depends on it.

## Parcel selection (1.2.0)

Available only when **Owner** addresses are selected. The address-type switch is first, followed by Draw selection, Select parcels, and Output. Compact accordions keep one detail panel open, while export controls remain visible at the bottom.

Enable **Parcel selection** in settings. It inherits the existing address layer, so there is no duplicate layer configuration. Optionally choose a search field, or leave it empty for map picking only.

Users click **Pick parcels on map** and keep clicking to add parcels. Attribute-search matches join the same collection and zoom automatically. Selected boundaries stay outlined; **Zoom to parcels**, **Remove**, and **Clear parcels** manage the list. Set a distance and click **Select around parcels** to buffer all selected boundaries together. Changes to parcels, distance, or address type invalidate old mailing results. **Stop picking** or Escape exits the point tool without losing the parcel set.

## Configure

Open the widget settings in the Builder:

- Pick the layer with your address data and map its fields.
- Optionally pick a second layer if your data has separate property-owner records.
- Paste your ArcGIS GeocodeServer URL if you want address search, and click Test to verify.
- Choose which selection methods are enabled.

## Related widgets

- [Right Click Widget](https://community.esri.com/t5/experience-builder-custom-widgets/right-click-widget/ta-p/) - can pass a clicked feature to Mailing Labels as a selection.
- [Custom Draw Widget](https://community.esri.com/t5/experience-builder-custom-widgets/) - can hand its drawn geometry to Mailing Labels (toggle in settings).

<!-- exb-i18n:languages -->
## Languages

The widget follows the Experience Builder app language: the ArcGIS profile language, the browser, `?locale=xx` in the URL, or the Language Switcher widget. Interface text lives in `src/runtime/translations/default.ts` (and `src/setting/translations/default.ts` for the settings panel), with language files for all 39 Experience Builder locales made by [exb-i18n-kit](https://github.com/brianmcleer/exb-i18n-kit).

- Esri's own Experience Builder translations are used first, so shared words match the out-of-the-box widgets.
- Other strings come from the kit's shared translation memory. Machine translations are marked for review.
- Anything not translated yet shows in English.
- Coverage per language: `mailing-labels/i18n/STATUS.md`.
- To fix a translation for every widget that uses it, open a pull request on `memory/<locale>.json` in exb-i18n-kit.

## License

Apache-2.0. Copyright 2026 City of Grand Junction, CO. See [LICENSE](./LICENSE).
