import { React, AllWidgetProps, css, jsx, appActions } from 'jimu-core'
import { SELECTION_ORDER, showParcelSelection } from './layout'
import { inheritedParcelLayerId } from './parcel-selection'
import { layerKey, layerWhere, layerLink, linkSignature, layerIdentity, isExternalKey, urlOfKey } from './layer-source'
import type { LayerLink } from './layer-source'
import { LINK_MAX_RECORDS, uniqueLinkValues, linkWhereClauses, andWhere, attachShapes, linkKey, shapeFilterIgnored } from './linked-records'
import { recipientName, recipientSortKey } from './name-field'
import { csvHeaders, customLabel } from './field-labels'
import { PopupHold, closeOpenPopup } from './popup-hold'
import type { PopupTarget } from './popup-hold'
import { loadGeometryOperators, bufferGeometry, geometriesIntersect, geometriesEqual, geometryContains, planarDistance, unionGeometries } from './geometry-ops'
import { dataActionEnabled, isRecordPayload } from './record-action'
import { WorkCanceller, isAbortError } from './abort-work'
import type { LabelKey } from './field-labels'
import ParcelSearch from './components/ParcelSearch'
import ReviewList, { ReviewRow } from './components/ReviewList'
import { JimuMapViewComponent, JimuMapView } from 'jimu-arcgis'
import { Button, Alert, TextInput, Select, Option, Checkbox, Modal, ModalHeader, ModalBody, ModalFooter } from 'jimu-ui'

// Import config types - simplified, no complex owner address config
import { Config, LabelFormat, FieldMappings, LABEL_FORMATS, SortOption } from '../config'

// In-widget help guide (shared pattern; see WIDGETHANDOFF Section 10)
import HelpPopup from './components/HelpPopup'
import { buildHelpSections, HelpFeatures } from './helpSections'
import { CalciteIcon, CalciteChip, CalciteLoader } from 'calcite-components'
import ThemeScope from './components/ThemeScope'
import type { Tokens } from './theme'
import defaultMessages from './translations/default'
import { beacon } from '../shared/beacon'
import type { BeaconHandle } from '../shared/beacon'

// Import ArcGIS modules - simplified to avoid conflicts
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import Graphic from 'esri/Graphic'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import GraphicsLayer from 'esri/layers/GraphicsLayer'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import FeatureLayer from 'esri/layers/FeatureLayer'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import Polygon from 'esri/geometry/Polygon'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import Point from 'esri/geometry/Point'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import SpatialReference from 'esri/geometry/SpatialReference'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import { fromJSON as geometryFromJSON } from 'esri/geometry/support/jsonUtils'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS 5.x declaration; webpack resolves the runtime module.
import SketchViewModel from "esri/widgets/Sketch/SketchViewModel";
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS declaration; webpack resolves it.
import type { GraphicHit } from 'esri/views/types'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS declaration; webpack resolves it.
import type { ClickEvent as ViewClickEvent } from 'esri/views/input/types'
// @ts-ignore -- EB 1.21/Visual Studio misclassifies this ArcGIS declaration; webpack resolves it.
import type { CreateEvent as SketchCreateEvent } from 'esri/widgets/Sketch/types'
// NOTE: Geocoding is intentionally done with plain fetch+POST against the REST
// endpoints rather than esri/rest/locator. The locator module has a Windows-only
// casing conflict on JSAPI 5.x that breaks the very tools using it. Plain fetch
// also works around URL-length issues some networks have with searchExtent JSON.

// Import draw icons from assets folder
import PinIcon from './assets/pin.svg';
import LineIcon from './assets/line.svg';
import PolygonIcon from './assets/polygon.svg';
import RectangleIcon from './assets/rectangle.svg';
import CircleIcon from './assets/circle.svg';
import MultipointIcon from './assets/multipoint.svg';

// jsPDF is declared in package.json; EB 1.21 installs widget dependencies during the client-level 'pnpm ci'.
import jsPDF from 'jspdf';

// Webpack provides require; used to read SessionManager lazily (see geocodeToken)
declare const require: any
import { __setIntl, __t, __tc } from './i18n-t'

// PDF Generation
declare global {
    interface Window {
        jsPDF: any;
    }
}

type ArcGISGeometry = NonNullable<Graphic['geometry']>
type RemovableHandle = { remove: () => void }

// Experience Builder injects `id` at runtime, but the EB 1.21 editor can omit it
// from AllWidgetProps when resolving pnpm-linked declarations. This is type-only.
type RuntimeWidgetProps = AllWidgetProps<Config> & { id: string }

// Selection object to track geometry and its selected features
interface Selection {
    selectionId: string;
    geometry: ArcGISGeometry;
    featureObjectIds: number[];
    features: Graphic[];
}

// Helper functions - simplified for layer-based addresses only
function extractOwnerAddress(feature: any, fallbackFields?: any): any {
    // Simplified - only use layer-based fallback fields since no REST service
    if (fallbackFields) {
        return {
            name: recipientName(feature.attributes, fallbackFields) || '',
            address1: feature.attributes[fallbackFields.address1] || '',
            address2: feature.attributes[fallbackFields.address2] || '',
            city: feature.attributes[fallbackFields.city] || '',
            state: feature.attributes[fallbackFields.state] || '',
            zip: feature.attributes[fallbackFields.zip] || '',
            country: feature.attributes[fallbackFields.country] || '',
            company: feature.attributes[fallbackFields.company] || ''
        }
    }

    return {
        name: '', address1: '', address2: '', city: '', state: '', zip: '', country: '', company: ''
    }
}

// Updated SimplePDFGenerator class with ACCURATE Avery specifications
class SimplePDFGenerator {
    private pageWidth = 612;  // 8.5 inches in points
    private pageHeight = 792; // 11 inches in points

    /**
     * @param startPosition  1-based label slot to start at (e.g. 5 = skip first 4 slots).
     *                       Useful for partial sheets that have already been used.
     * @param mode           'download' triggers a normal PDF save. 'print' opens the PDF
     *                       in a new tab with the print dialog primed.
     */
    generateLabelsPDF(features: any[], selectedFields: any, labelFormat: string, fontSize: number = 10, startPosition: number = 1, mode: 'download' | 'print' = 'download', wrapLongLines: boolean = false): void {
        try {
            const labelSpecs = this.getLabelSpecs(labelFormat);
            const labelContent = features.map(feature => this.formatAddressLines(feature.attributes, selectedFields));
            this.createPDF(labelContent, labelSpecs, fontSize, startPosition, mode, wrapLongLines);
        } catch (error) {
            throw error;
        }
    }

    private getLabelSpecs(labelFormat: string) {
        const specs = {
            avery5160: { labelWidth: 189, labelHeight: 72, labelsPerRow: 3, labelsPerCol: 10, horizontalSpacing: 9, verticalSpacing: 0 },
            avery5161: { labelWidth: 288, labelHeight: 72, labelsPerRow: 2, labelsPerCol: 10, horizontalSpacing: 13.5, verticalSpacing: 0 },
            avery5162: { labelWidth: 288, labelHeight: 96, labelsPerRow: 2, labelsPerCol: 7, horizontalSpacing: 13.5, verticalSpacing: 0 },
            avery5163: { labelWidth: 288, labelHeight: 144, labelsPerRow: 2, labelsPerCol: 5, horizontalSpacing: 11.5, verticalSpacing: 0 },
            avery5164: { labelWidth: 240, labelHeight: 288, labelsPerRow: 2, labelsPerCol: 3, horizontalSpacing: 13.5, verticalSpacing: 0 },
            avery5165: { labelWidth: 576, labelHeight: 720, labelsPerRow: 1, labelsPerCol: 1, horizontalSpacing: 0, verticalSpacing: 0 },
            avery5167: { labelWidth: 126, labelHeight: 36, labelsPerRow: 4, labelsPerCol: 20, horizontalSpacing: 22, verticalSpacing: 0 },
            avery5168: { labelWidth: 252, labelHeight: 360, labelsPerRow: 2, labelsPerCol: 2, horizontalSpacing: 0, verticalSpacing: 0 }
        };
        return specs[labelFormat] || specs.avery5160;
    }

    private formatAddressLines(attributes: any, selectedFields: any): string[] {
        const lines = [];
        const name = this.getNameValue(attributes, selectedFields);
        const addr1 = this.getFieldValue(attributes, selectedFields.address1);
        const addr2 = this.getFieldValue(attributes, selectedFields.address2);
        const city = this.getFieldValue(attributes, selectedFields.city);
        const state = this.getFieldValue(attributes, selectedFields.state);
        const zip = this.getFieldValue(attributes, selectedFields.zip);

        if (name) lines.push(name);
        if (addr1) lines.push(addr1);
        if (addr2) lines.push(addr2);

        let cityStateZip = [city, state].filter(Boolean).join(', ');
        if (zip) cityStateZip = cityStateZip ? `${cityStateZip} ${zip}` : zip;
        if (cityStateZip) lines.push(cityStateZip);

        return lines.filter(line => line.trim()).slice(0, 4);
    }

    private getFieldValue(attributes: any, fieldName: string): string {
        return fieldName ? (attributes[fieldName] || '').toString() : '';
    }

    private getNameValue(attributes: any, fieldMappings: any): string {
        return (recipientName(attributes, fieldMappings) || '').toString();
    }

    private createPDF(labelContent: string[][], specs: any, fontSize: number, startPosition: number, mode: 'download' | 'print', wrapLongLines: boolean = false): void {
        const { pageWidth, pageHeight } = this;
        const { labelWidth, labelHeight, labelsPerRow, labelsPerCol, horizontalSpacing, verticalSpacing } = specs;
        const labelsPerPage = labelsPerRow * labelsPerCol;
        const lineSpacing = 2;

        // Clamp start position to a valid 0-based offset within a single sheet
        const safeStart = Math.max(1, Math.min(startPosition || 1, labelsPerPage));
        const offset = safeStart - 1;

        const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: [pageWidth, pageHeight] });

        const totalLabelWidth = (labelsPerRow * labelWidth) + ((labelsPerRow - 1) * horizontalSpacing);
        const totalLabelHeight = (labelsPerCol * labelHeight) + ((labelsPerCol - 1) * verticalSpacing);

        const leftMargin = (pageWidth - totalLabelWidth) / 2;
        const topMargin = (pageHeight - totalLabelHeight) / 2;

        labelContent.forEach((lines, contentIndex) => {
            // Push the slot index forward so the first label lands at safeStart
            const slotIndex = contentIndex + offset;
            if (slotIndex > 0 && slotIndex % labelsPerPage === 0) {
                pdf.addPage();
            }

            const labelIndex = slotIndex % labelsPerPage;
            const row = Math.floor(labelIndex / labelsPerRow);
            const col = labelIndex % labelsPerRow;

            const x = leftMargin + col * (labelWidth + horizontalSpacing);
            const yStart = topMargin + row * (labelHeight + verticalSpacing);

            // Horizontal padding so text never touches the label edge (and never
            // bleeds into the neighbouring label or off the sheet).
            const sidePadding = 6;
            const maxWidth = labelWidth - sidePadding * 2;
            const minFontSize = 5;

            let currentFontSize = fontSize;
            let lineHeight = currentFontSize + lineSpacing;
            let maxLines = 1;
            let linesToRender: string[] = [];

            if (wrapLongLines) {
                // Settings > Output defaults > "Wrap long lines" is ON.
                // Word-wrap every line to the label width so a long owner name
                // continues on a second line instead of being clipped. If the
                // wrapped block is taller than the label, step the font size down
                // (to a 5pt floor) before dropping any line.
                let wrappedLines: string[] = [];
                for (;;) {
                    pdf.setFontSize(currentFontSize);
                    lineHeight = currentFontSize + lineSpacing;
                    maxLines = Math.max(1, Math.floor(labelHeight / lineHeight));

                    wrappedLines = [];
                    lines.forEach(line => {
                        const text = (line ?? '').toString();
                        if (!text.trim()) return; // skip blank lines so they don't eat label height
                        // splitTextToSize wraps at word boundaries using the current
                        // font metrics, and hard-breaks a single word wider than maxWidth.
                        const parts = (pdf as any).splitTextToSize(text, maxWidth) as string[];
                        if (Array.isArray(parts) && parts.length) {
                            wrappedLines.push(...parts);
                        } else {
                            wrappedLines.push(text);
                        }
                    });

                    if (wrappedLines.length <= maxLines || currentFontSize <= minFontSize) break;
                    currentFontSize = Math.max(minFontSize, currentFontSize - 0.5);
                }
                linesToRender = wrappedLines.slice(0, maxLines);
            } else {
                // "Wrap long lines" is OFF (default): one line per field, trimmed
                // with an ellipsis at the label edge. Trim by measuring the actual
                // string width rather than estimating characters, so the result
                // really does stay inside the label.
                pdf.setFontSize(currentFontSize);
                lineHeight = currentFontSize + lineSpacing;
                maxLines = Math.max(1, Math.floor(labelHeight / lineHeight));

                const ellipsis = '…';
                const fits = (s: string) => pdf.getStringUnitWidth(s) * currentFontSize <= maxWidth;
                linesToRender = lines.slice(0, maxLines).map(line => {
                    const text = (line ?? '').toString();
                    if (fits(text)) return text;
                    let cut = text;
                    while (cut.length > 0 && !fits(cut.trimEnd() + ellipsis)) {
                        cut = cut.slice(0, -1);
                    }
                    return cut.trimEnd() + ellipsis;
                });
            }

            const textBlockHeight = linesToRender.length * lineHeight;
            let y = yStart + (labelHeight - textBlockHeight) / 2 + currentFontSize;

            linesToRender.forEach(textToRender => {
                const textWidth = pdf.getStringUnitWidth(textToRender) * currentFontSize;
                // Center within the padded area; clamp so a hard-broken word can't
                // start left of the label edge.
                const textX = Math.max(x + sidePadding, x + (labelWidth - textWidth) / 2);
                pdf.text(textToRender, textX, y);
                y += lineHeight;
            });
        });

        if (mode === 'print') {
            // Prime the print dialog and open the PDF in a new tab. autoPrint() sets
            // the OpenAction so most viewers raise the print dialog automatically.
            try {
                pdf.autoPrint();
                const blobUrl = pdf.output('bloburl');
                const win = window.open(blobUrl as any, '_blank');
                if (!win) {
                    // Popup blocked - fall back to a download so the user still gets the file
                    pdf.save('mailing_labels.pdf');
                }
            } catch (_) {
                pdf.save('mailing_labels.pdf');
            }
        } else {
            pdf.save('mailing_labels.pdf');
        }
    }
}

interface State {
    mapView: JimuMapView | null
    selectedLayer: any
    ownerLayer: any  // Added separate owner layer
    isGenerating: boolean
    isDrawing: boolean
    selections: Selection[]  // Changed from selectedGeometries to track features
    selectedFeatureCount: number
    graphicsLayer: any
    currentTool: string
    mapConnectionStatus: 'connecting' | 'connected' | 'error' | null
    errorMessage: string
    drawingPoints: any[]
    activeDrawingGraphics: any[]
    multipointLocations: any[]
    userMessage: { type: 'success' | 'error' | 'warning' | 'info' | null, text: string }
    showConfirmDialog: { show: boolean, message: string, onConfirm: () => void }
    bufferDistance: number
    bufferUnit: string
    selectedFeatures: any[]
    // User-selectable options moved from config to state
    labelFormat: LabelFormat
    fontSize: number
    widgetOpen: boolean
    // Label type selection
    labelType: 'physical' | 'owner'
    // Remove empty records from output
    removeEmptyRecords: boolean
    // Remove duplicate labels from output
    removeDuplicates: boolean
    // Delete mode for removing individual geometries
    isDeleteMode: boolean
    // Add mode for adding individual features to existing selections
    isAddMode: boolean
    isPickingParcels: boolean
    // Address search (geocoder) state
    addressSearchText: string
    addressSuggestions: Array<{ text: string, magicKey: string }>
    addressSearchLoading: boolean
    addressSuggestionsOpen: boolean
    searchedAddress: { point: any, label: string } | null
    addressSearchError: string | null
    // Output sort key (useful e.g. for zip-sorted bulk mail)
    sortBy: 'none' | 'name' | 'city' | 'state' | 'zip'
    // 1-based starting label slot on the first sheet (partial-sheet support)
    startPosition: number
    // Per-section collapsed flags. Keys = card 'key' attribute; true = collapsed.
    collapsedSections: { [k: string]: boolean }
    // Custom Format dropdown open/closed state (HTML select can't show short text
    // closed and long text open, so we render our own).
    // In-widget help guide
    helpOpen: boolean
    helpHintDismissed: boolean
    // Review list: records the user left out of the export, keyed by object ID
    excludedKeys: { [key: string]: boolean }
    reviewFilter: string
}

// Generate unique IDs for form elements (WCAG accessibility)
let idCounter = 0;
const generateId = (prefix: string) => `${prefix}-${++idCounter}`;

export default class MailingLabelWidget extends React.PureComponent<RuntimeWidgetProps, State> {
    /**
     * Visual Studio can resolve React.PureComponent as an incomplete type when
     * following Experience Builder 1.21 pnpm symlinks. These declarations are
     * type-only and are erased during compilation.
     */
    declare readonly props: Readonly<RuntimeWidgetProps>
    declare state: Readonly<State>
    declare setState: (
        state: Partial<State> | ((prevState: Readonly<State>, props: Readonly<RuntimeWidgetProps>) => Partial<State> | State | null),
        callback?: () => void
    ) => void

    private parcelSearchRevision = 0;

    /** Layer queries, goTo and address lookups in progress. cancelWork() stops them all (abort-work.ts). */
    private work = new WorkCanceller();

    /** Stop everything in progress: results that would be ignored are not waited for either. */
    private cancelWork = (): void => {
        this.parcelSearchRevision++;
        this.work.cancel();
    };

    /** Request options for a query or goTo that should stop when the widget's work is cancelled. */
    private workOptions = (): { signal: AbortSignal } => ({ signal: this.work.signal });

    /** Address layers that are not in the map, by service URL and filter. Created once and reused. */
    private externalLayers: { [id: string]: any } = {};
    /** When the last drawn shape finished, to ignore the map click that finished it. */
    private lastSketchFinishedAt = 0;
    /** Map popups are turned off by name (widget, add, delete, parcel) and restored after the last one. */
    private popupHold = new PopupHold();
    /** Layers whose records are found through a map layer (a shared value) instead of by shape. */
    private layerLinks = new Map<any, LayerLink>();
    /** A specific reason the last selection failed; shown in place of the generic message. */
    private selectionProblem: string | null = null;
    private selectionProblemAt = 0;
    /** Bumped on every layer lookup so a slow load cannot overwrite a newer choice. */
    private layerResolveToken = 0;

    private beacon: BeaconHandle | null = null

    private drawingHandlers: any[] = []
    private sketchLayer: GraphicsLayer | null = null;
    private sketchVM: SketchViewModel | null = null;
    private deleteClickHandler: RemovableHandle | null = null;
    private addClickHandler: RemovableHandle | null = null;

    // Unique IDs for form elements (WCAG 1.3.1, 4.1.2)
    private bufferInputId = generateId('buffer-distance');
    private bufferUnitId = generateId('buffer-unit');
    private labelFormatId = generateId('label-format');
    private fontSizeId = generateId('font-size');
    private labelTypeGroupId = generateId('label-type');
    private addressSearchInputId = generateId('address-search');
    private sortById = generateId('sort-by');
    private startPositionId = generateId('start-position');

    // Address search machinery
    private suggestDebounceTimer: number | null = null;
    private suggestAbortController: AbortController | null = null;
    private addressSearchMarker: Graphic | null = null;

    // Right-Click integration. The Right-Click widget pushes an `actionPoint`
    // payload into our `mutableStateProps` via MutableStoreManager. The payload
    // looks like:
    //   { point: { x, y, spatialReference }, applyBuffer: boolean, timestamp: number, ... }
    // We dedupe by timestamp so a single right-click action only triggers one
    // selection, even though the sender does staggered retries.
    private lastActionPointTimestamp: number = 0;
    // Mailing labels data action: the same idea for records another widget sent.
    private lastActionRecordsTimestamp: number = 0;
    private actionRecordsRetries: number = 0;
    private actionRecordsTimer: number | null = null;

    /** Valid values for the Sort dropdown; anything else falls back to 'none'. */
    private static readonly SORT_OPTIONS: SortOption[] = ['none', 'name', 'city', 'state', 'zip'];
    /** How long after a drawing finishes a map click is still treated as part of that drawing. */
    private static readonly SKETCH_CLICK_GUARD_MS = 600;

    /**
     * Resolve the configured default sort (Settings > Output defaults) to a valid
     * SortOption. Guards against a missing or malformed config value, including
     * values coming from an imported settings XML file.
     */
    private static resolveDefaultSort(config: any): SortOption {
        const raw = config?.defaultSortBy;
        return MailingLabelWidget.SORT_OPTIONS.indexOf(raw) > -1 ? raw as SortOption : 'none';
    }

    constructor(props: RuntimeWidgetProps) {
        super(props)

        // Determine which address types are enabled
        const enabledTypes = props.config?.enabledAddressTypes || { physical: true, owner: true };
        const physicalEnabled = enabledTypes.physical !== false;
        const ownerEnabled = enabledTypes.owner === true;

        // Determine the appropriate starting address type
        let initialAddressType: 'physical' | 'owner';

        if (physicalEnabled && ownerEnabled) {
            // Both enabled: use configured default
            initialAddressType = props.config?.defaultAddressType || 'physical';
        } else if (ownerEnabled) {
            // Only owner enabled
            initialAddressType = 'owner';
        } else {
            // Only physical enabled (or neither, default to physical)
            initialAddressType = 'physical';
        }

        // First-run help hint: dismissed state is stored per browser and namespaced
        // by widget id so two copies of the widget do not share a dismissal.
        let hintDismissed = false;
        try {
            hintDismissed = typeof localStorage !== 'undefined' &&
                localStorage.getItem(`mailingLabels.helpHintDismissed.${props.id}`) === '1';
        } catch (e) {
            hintDismissed = false;
        }

        this.state = {
            mapView: null,
            selectedLayer: null,
            ownerLayer: null,  // Added owner layer state
            isGenerating: false,
            isDrawing: false,
            selections: [],  // Changed from selectedGeometries
            selectedFeatureCount: 0,
            graphicsLayer: null,
            currentTool: '',
            mapConnectionStatus: null,
            errorMessage: '',
            drawingPoints: [],
            activeDrawingGraphics: [],
            multipointLocations: [],
            userMessage: { type: null, text: '' },
            showConfirmDialog: { show: false, message: '', onConfirm: () => { } },
            bufferDistance: 0,
            bufferUnit: 'feet',
            selectedFeatures: [],
            labelFormat: 'avery5160',
            fontSize: 10,
            widgetOpen: false,
            labelType: initialAddressType,
            removeEmptyRecords: props.config?.removeEmptyRecords !== false,
            removeDuplicates: props.config?.removeDuplicates !== false,
            isDeleteMode: false,
            isAddMode: false,
            isPickingParcels: false,
            addressSearchText: '',
            addressSuggestions: [],
            addressSearchLoading: false,
            addressSuggestionsOpen: false,
            searchedAddress: null,
            addressSearchError: null,
            sortBy: MailingLabelWidget.resolveDefaultSort(props.config),
            startPosition: 1,
            // Default collapse state: only Partial sheet starts collapsed. Every other card
            // is open and toggles independently, so select, configure and export all stay
            // visible at once instead of a one-card-at-a-time accordion.
            collapsedSections: { 'start-position': true },
            helpOpen: false,
            helpHintDismissed: hintDismissed,
            excludedKeys: {},
            reviewFilter: ''
        }
    }

    // -- In-widget help guide --------------------------------------------------------
    /** Translate a key from the widget's messages, with {token} interpolation. */
    private t = (id: string, values?: Record<string, string>): string => {
        const __intl: any = (this.props as any).intl; if (__intl && typeof __intl.formatMessage === "function") { try { return __intl.formatMessage({ id, defaultMessage: (defaultMessages as any)[id] ?? id }, values) } catch (e) { } }
        const msgs: any = defaultMessages;
        let s: string = (msgs && msgs[id] != null) ? String(msgs[id]) : id;
        if (values) {
            for (const k of Object.keys(values)) {
                s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), values[k]);
            }
        }
        return s;
    }

    private hintStorageKey = (): string => `mailingLabels.helpHintDismissed.${this.props.id}`;

    /** Opening the guide also answers the first-run hint. */
    private openHelp = (): void => {
        this.dismissHint();
        this.setState({ helpOpen: true });
    }

    private closeHelp = (): void => {
        this.setState({ helpOpen: false });
    }

    private dismissHint = (): void => {
        try { localStorage.setItem(this.hintStorageKey(), '1'); } catch (e) { /* private browsing */ }
        this.setState({ helpHintDismissed: true });
    }

    componentDidMount() {
        this.beacon = beacon.init(this.props);
        document.addEventListener('keydown', this.handleKeyDown);

        // Listen for external geometry from draw widget (only if enabled in config)
        if (this.props.config?.enableDrawWidgetIntegration) {
            window.addEventListener('drawWidget:mailingLabels', this.handleExternalGeometry as EventListener);

            // Check for pending geometry that was dispatched before this widget mounted
            // (e.g. when opened from a Widget Controller by the draw widget)
            this.checkPendingGeometry();
        }

        // Right-Click integration: handle the case where the Right-Click widget
        // pushed an actionPoint into our mutableStateProps before we mounted.
        // The sender does staggered retries, so this is mostly belt-and-suspenders.
        this.processRightClickAction();
        this.processRecordAction();

        // Debug: Log the configuration to verify default address type

        if (this.props.dispatch) {
            this.props.dispatch(appActions.widgetStatePropChange(this.props.id, "state", "OPENED"));
        }
    }

    componentDidUpdate(prevProps: RuntimeWidgetProps, prevState?: State) {
        // Review list removals belong to one selection on one layer. Forget them when the
        // selection is cleared or the address type (and so the layer) changes.
        if (prevState && Object.keys(this.state.excludedKeys).length > 0 &&
            ((prevState.selections.length > 0 && this.state.selections.length === 0) || prevState.labelType !== this.state.labelType)) {
            this.setState({ excludedKeys: {}, reviewFilter: '' });
        }
        if (this.props.state === "CLOSED" && prevProps.state !== "CLOSED") {
            this.handleWidgetClose();
        }
        if (this.props.state === "OPENED" && prevProps.state !== "OPENED") {
            this.handleWidgetReopen();
        }

        // The "suppress map popups" setting changed while the widget is open
        if ((prevProps.config as any)?.suppressMapPopups !== (this.props.config as any)?.suppressMapPopups && this.state.mapView && this.state.widgetOpen) {
            if (this.shouldSuppressPopups()) this.holdPopups('widget');
            else this.releasePopups('widget');
        }

        // Check if layer configuration changed
        if ((layerIdentity(prevProps.config, 'physical') !== layerIdentity(this.props.config, 'physical') ||
            layerIdentity(prevProps.config, 'owner') !== layerIdentity(this.props.config, 'owner')) && this.state.mapView) {
            this.findSelectedLayer(this.state.mapView)
            // Selections are highlighted with graphics, so make sure the graphics layer is there.
            if (!this.state.graphicsLayer) this.setupGraphicsLayer(this.state.mapView)
        }

        // Check if address type configuration changed
        const prevEnabledTypes = prevProps.config?.enabledAddressTypes || { physical: true, owner: true };
        const currentEnabledTypes = this.props.config?.enabledAddressTypes || { physical: true, owner: true };

        if (prevEnabledTypes.physical !== currentEnabledTypes.physical ||
            prevEnabledTypes.owner !== currentEnabledTypes.owner ||
            prevProps.config?.defaultAddressType !== this.props.config?.defaultAddressType) {

            const physicalEnabled = currentEnabledTypes.physical !== false;
            const ownerEnabled = currentEnabledTypes.owner === true;

            let newAddressType: 'physical' | 'owner';

            if (physicalEnabled && ownerEnabled) {
                // Both enabled: use configured default
                newAddressType = this.props.config?.defaultAddressType || 'physical';
            } else if (ownerEnabled) {
                // Only owner enabled
                newAddressType = 'owner';
            } else {
                // Only physical enabled
                newAddressType = 'physical';
            }

            this.clearParcelMailingResults();
            this.setState({ labelType: newAddressType });
        }

        // Default sort changed in Settings > Output defaults: apply it to the
        // runtime Sort dropdown so the builder preview reflects the new default.
        if (prevProps.config?.defaultSortBy !== this.props.config?.defaultSortBy) {
            this.setState({ sortBy: MailingLabelWidget.resolveDefaultSort(this.props.config) });
        }

        // Handle draw widget integration toggle changes
        if (prevProps.config?.enableDrawWidgetIntegration !== this.props.config?.enableDrawWidgetIntegration) {
            if (this.props.config?.enableDrawWidgetIntegration) {
                window.addEventListener('drawWidget:mailingLabels', this.handleExternalGeometry as EventListener);
                this.checkPendingGeometry();
            } else {
                window.removeEventListener('drawWidget:mailingLabels', this.handleExternalGeometry as EventListener);
            }
        }

        // Right-Click integration: check for a new actionPoint pushed via
        // MutableStoreManager. Dedupe inside processRightClickAction by
        // timestamp so the sender's staggered retries don't double-fire.
        this.processRightClickAction();
        this.processRecordAction();
    }

    componentWillUnmount() {
        if (this.actionRecordsTimer !== null) { window.clearTimeout(this.actionRecordsTimer); this.actionRecordsTimer = null; }
        this.cancelWork();
        this.layerResolveToken++;
        document.removeEventListener('keydown', this.handleKeyDown)
        window.removeEventListener('drawWidget:mailingLabels', this.handleExternalGeometry as EventListener);
        this.clearDrawingHandlers()

        // Cancel any in-flight geocode request and pending debounce
        if (this.suggestAbortController) {
            this.suggestAbortController.abort();
            this.suggestAbortController = null;
        }
        if (this.suggestDebounceTimer !== null) {
            window.clearTimeout(this.suggestDebounceTimer);
            this.suggestDebounceTimer = null;
        }

        // Reset cursor if delete mode was active
        if (this.state.isDeleteMode && this.state.mapView?.view) {
            this.state.mapView.view.container.style.cursor = 'default';
        }

        // Remove delete click handler
        if (this.deleteClickHandler) {
            this.deleteClickHandler.remove();
            this.deleteClickHandler = null;
        }

        this.handleWidgetClose()

        if (this.state.graphicsLayer && this.state.mapView?.view?.map) {
            this.state.mapView.view.map.remove(this.state.graphicsLayer)
        }

        if (this.sketchLayer && this.state.mapView?.view?.map) {
            this.state.mapView.view.map.remove(this.sketchLayer)
        }

        // Layers this widget created from a URL were never in the map, so nothing else owns them.
        Object.keys(this.externalLayers).forEach(url => {
            try { this.externalLayers[url]?.destroy?.() } catch (error) { /* already destroyed */ }
        });
        this.externalLayers = {};
        this.layerLinks.clear();
    }

    handleWidgetClose = () => {
        this.cancelWork();
        const jmv = this.state.mapView;

        if (jmv?.view) {
            const view = jmv.view;

            // Clean up delete mode if active
            if (this.state.isDeleteMode) {

                // Remove delete click handler
                if (this.deleteClickHandler) {
                    this.deleteClickHandler.remove();
                    this.deleteClickHandler = null;
                }

                // Reset cursor
                view.container.style.cursor = 'default';

                // Update state
                this.setState({ isDeleteMode: false });
            }

            // Clean up add mode if active
            if (this.state.isAddMode) {

                // Remove add click handler
                if (this.addClickHandler) {
                    this.addClickHandler.remove();
                    this.addClickHandler = null;
                }

                // Reset cursor
                view.container.style.cursor = 'default';

                // Update state
                this.setState({ isAddMode: false });
            }

            // Popups go back to what the app had; they are never forced on.
            this.popupHold.releaseAll();

            // The widget's highlight is its own graphics; the map's highlight settings were never changed.
            this.clearAllHighlights();
            // view.graphics is shared with other widgets (Search pin, highlights) and this
            // widget never draws there, so it is left alone (WIDGETHANDOFF 12.14).
        }

        this.resetWidgetState();
        this.setState({
            widgetOpen: false
        });
    };

    /**
     * Whether map popups should be suppressed while the widget is open.
     * Controlled by the suppressMapPopups setting (default: true).
     */
    shouldSuppressPopups = (): boolean => {
        return (this.props.config as any)?.suppressMapPopups !== false;
    };

    /** The popup switch for the connected map: the arcgis-map component when there is one, else the view. */
    private popupTarget = (jimuMapView: any = this.state.mapView): PopupTarget | null =>
        jimuMapView ? { mapComponent: jimuMapView.mapComponent, view: jimuMapView.view } : null;

    /** Popups off for `reason` (see popup-hold.ts). */
    private holdPopups = (reason: string, jimuMapView: any = this.state.mapView): void => {
        this.popupHold.hold(this.popupTarget(jimuMapView), reason);
    };

    /** Popups back for `reason`; the app's own setting returns after the last hold. */
    private releasePopups = (reason: string): void => {
        this.popupHold.release(reason);
    };

    handleWidgetReopen = () => {
        const { mapView } = this.state;

        if (mapView?.view && this.shouldSuppressPopups()) {
            // Holding closes an open popup too; closing here also covers a hold kept from before
            this.holdPopups('widget', mapView);
            closeOpenPopup(this.popupTarget(mapView));
        }

        this.setState({
            widgetOpen: true
        });
    };

    resetWidgetState = () => {
        this.cancelWork();
        if (this.state.isDrawing) {
            this.cancelDrawing();
        }

        this.clearAllHighlights();

        if (this.state.graphicsLayer) {
            this.state.graphicsLayer.removeAll();
        }

        if (this.sketchLayer) {
            this.sketchLayer.removeAll();
        }

        this.setState({
            selections: [],
            selectedFeatureCount: 0,
            isDrawing: false,
            currentTool: '',
            drawingPoints: [],
            activeDrawingGraphics: [],
            multipointLocations: [],
            userMessage: { type: null, text: '' }
        });
    };

    escapeHtml = (text: string): string => {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    clearAllHighlights = () => {
        if (this.state.graphicsLayer) {
            const graphicsToRemove = this.state.graphicsLayer.graphics.filter(graphic =>
                graphic.attributes && graphic.attributes.isHighlight
            );

            graphicsToRemove.forEach(graphic => {
                this.state.graphicsLayer.remove(graphic);
            });
        }

        this.setState({
            selectedFeatures: []
        });
    }

    addFallbackHighlightGraphics = (features: any[], layer = this.state.selectedLayer) => {
        if (!features || !features.length || !this.state.graphicsLayer) {
            return;
        }

        features.forEach((feature, index) => {
            if (feature.geometry) {
                const highlightGraphic = new Graphic({
                    geometry: feature.geometry,
                    symbol: this.getFallbackHighlightSymbol(feature.geometry.type),
                    attributes: {
                        isHighlight: true,
                        originalObjectId: feature.attributes[layer?.objectIdField || 'OBJECTID']
                    }
                });

                this.state.graphicsLayer.add(highlightGraphic);
            }
        });

        this.showMessage('success', __t("lengthFeaturesHighlightedWithEnhancedVisualization", { length: features.length }));
    }

    /**
     * Show the selected records on the map. The highlight is drawn as graphics in the widget's own
     * graphics layer, never through the map's highlight settings: it works the same for layers in
     * the map, layers that are hidden or out of scale, and layers that are not in the map, and
     * Delete mode finds a clicked record through these graphics. The map's highlight groups, the
     * layers' visibility and other widgets' highlights are left alone (Maps SDK 5.x).
     */
    highlightSelectedFeatures = async (features: any[], layer = this.state.selectedLayer, isCurrent = () => true) => {
        if (!isCurrent()) return;
        if (!this.state.mapView?.view || !layer || !features.length) {
            return;
        }

        // Query results name the layer they came from, which gives the right object ID field
        // when one address type is in the map and the other is not.
        const sourceLayer = features[0]?.layer;
        const recordLayer = this.isOutsideMap(sourceLayer) ? sourceLayer : layer;
        this.clearAllHighlights();
        this.setState({ selectedFeatures: features });
        this.addFallbackHighlightGraphics(features, recordLayer);
    }

    /**
     * Redraw the highlight for every record in every selection. Used whenever a selection is
     * added to or taken away from, so the records selected earlier stay highlighted (a plain
     * highlightSelectedFeatures call would show only the newest ones). A record in two
     * overlapping selections is drawn once.
     */
    highlightSelections = (selections: Selection[], layer = this.state.selectedLayer) => {
        this.clearAllHighlights();
        const features: any[] = [];
        const seen = new Set<string>();
        let recordLayer = layer;
        for (const selection of selections || []) {
            for (const feature of selection?.features || []) {
                if (!feature) continue;
                const sourceLayer = feature.layer;
                const ownLayer = this.isOutsideMap(sourceLayer) ? sourceLayer : layer;
                if (!features.length) recordLayer = ownLayer;
                const oid = feature.attributes?.[ownLayer?.objectIdField || 'OBJECTID'];
                const key = oid === undefined || oid === null ? '' : `${ownLayer?.url || ownLayer?.id || ''}|${oid}`;
                if (key && seen.has(key)) continue;
                if (key) seen.add(key);
                features.push(feature);
            }
        }
        this.setState({ selectedFeatures: features });
        if (features.length) this.addFallbackHighlightGraphics(features, recordLayer);
    }

    getFallbackHighlightSymbol = (geometryType: string): any => {
        switch (geometryType) {
            case 'point':
                return {
                    type: "simple-marker" as const,
                    color: [255, 255, 0, 0.8],
                    size: 12,
                    outline: {
                        color: [255, 0, 0, 1],
                        width: 3
                    }
                };
            case 'polyline':
                return {
                    type: "simple-line" as const,
                    color: [255, 0, 0, 0.9],
                    width: 4,
                    style: "solid" as const
                };
            case 'polygon':
            default:
                return {
                    type: "simple-fill" as const,
                    color: [255, 255, 0, 0.3],
                    outline: {
                        color: [255, 0, 0, 0.9],
                        width: 3,
                        style: "solid" as const
                    }
                };
        }
    }

    showMessage = (type: 'success' | 'error' | 'warning' | 'info', text: string) => {
        // A selection that failed for a known reason says why, in place of "failed to select".
        if (this.selectionProblem) {
            // Only for the message that follows the failure, never a later unrelated one
            if (Date.now() - this.selectionProblemAt < 3000) {
                type = 'error'
                text = this.selectionProblem
            }
            this.selectionProblem = null
        }
        this.setState({ userMessage: { type, text } })
        setTimeout(() => {
            this.setState({ userMessage: { type: null, text: '' } })
        }, 5000)
    }

    toggleSection = (key: string) => {
        this.setState(prev => ({
            collapsedSections: { ...prev.collapsedSections, [key]: !prev.collapsedSections[key] }
        }));
    }

    // -- Review list: see every selected record and leave some out before export --------

    /** Stable per-record key: the object ID on the active layer. */
    getRecordKey = (feature: any): string => {
        const oidField = this.getCurrentActiveLayer()?.objectIdField;
        const value = oidField ? feature?.attributes?.[oidField] : undefined;
        return value != null ? String(value) : '';
    }

    /** Every selected record once, in selection order. */
    getSelectedRecords = (): any[] => {
        const seen = new Set<string>();
        const records: any[] = [];
        this.state.selections.forEach(selection => (selection.features || []).forEach((feature: any) => {
            const key = this.getRecordKey(feature);
            if (key && seen.has(key)) return;
            if (key) seen.add(key);
            records.push(feature);
        }));
        return records;
    }

    /** Review list is on unless the developer turned it off in settings. */
    reviewListEnabled = (): boolean => this.props.config?.enableReviewList !== false;

    /** Drop records the user removed in the Review list. Applied to PDF, Print, CSV and the preview.
     *  When the Review list is turned off, removals are ignored so nothing is silently left out. */
    applyReviewExclusions = (features: any[]): any[] => {
        if (!this.reviewListEnabled()) return features;
        const excluded = this.state.excludedKeys;
        if (!excluded || Object.keys(excluded).length === 0) return features;
        return features.filter(feature => !excluded[this.getRecordKey(feature)]);
    }

    toggleRecordExcluded = (key: string) => {
        if (!key) return;
        if (!this.state.excludedKeys[key]) this.beacon?.action('review-remove');
        this.setState(prev => {
            const next = { ...prev.excludedKeys };
            if (next[key]) delete next[key]; else next[key] = true;
            return { excludedKeys: next };
        });
    }

    restoreAllRecords = () => { this.setState({ excludedKeys: {} }); }

    showConfirmDialog = (message: string, onConfirm: () => void) => {
        this.setState({
            showConfirmDialog: { show: true, message, onConfirm }
        })
    }

    hideConfirmDialog = () => {
        this.setState({
            showConfirmDialog: { show: false, message: '', onConfirm: () => { } }
        })
    }

    confirmAndExecute = () => {
        this.state.showConfirmDialog.onConfirm()
        this.hideConfirmDialog()
    }

    handleKeyDown = (event: KeyboardEvent) => {
        // Parcel picking owns Escape; stopping it must not erase the parcel collection.
        if (event.key === 'Escape' && this.state.isPickingParcels) return;
        if (event.key === 'Escape' && this.state.isDrawing) {
            this.cancelDrawing()
        }
        if (event.key === 'Escape' && this.state.widgetOpen) {
            this.resetWidgetState();
        }
    }

    onActiveViewChange = (jimuMapView: JimuMapView) => {
        this.cancelWork();
        if (jimuMapView) {
            // A new map: the old one gets its popups back, then the new one is held
            this.popupHold.releaseAll();
            if (this.shouldSuppressPopups()) {
                this.holdPopups('widget', jimuMapView);
            }

            // The map's own highlights, feature effects and layer view filters belong to the app
            // and to other widgets, so they are left as they are.

            this.setState({
                mapView: jimuMapView,
                mapConnectionStatus: 'connected',
                widgetOpen: true
            })

            this.initializeMapFeatures(jimuMapView)
        } else {
            this.popupHold.releaseAll();
            this.setState({
                mapView: null,
                mapConnectionStatus: null,
                widgetOpen: false
            })
        }
    }

    /**
     * Handle geometry sent from the draw widget via custom event.
     * Processes it exactly like a completed sketch: buffer → query → highlight → select.
     */
    /**
     * Check for geometry that was dispatched before this widget mounted
     * (handles Widget Controller / sidebar timing issue)
     */
    checkPendingGeometry = () => {
        const pending = (window as any).__pendingMailingLabelsGeometry;
        if (pending) {
            // Small delay to ensure mapView is initialized
            setTimeout(() => {
                if ((window as any).__pendingMailingLabelsGeometry) {
                    this.handleExternalGeometry(
                        new CustomEvent('drawWidget:mailingLabels', {
                            detail: { geometry: (window as any).__pendingMailingLabelsGeometry }
                        })
                    );
                }
            }, 500);
        }
    };

    // Right-Click widget integration. The Right-Click widget pushes an action
    // payload into our `mutableStateProps.actionPoint` via MutableStoreManager.
    // We read it here, dedupe by timestamp, apply the user's buffer choice to
    // state, and then route the point through the existing handleExternalGeometry
    // pipeline so all the downstream selection / highlight / query logic is
    // reused unchanged.
    //
    // Payload shape (from Right-Click widget):
    //   {
    //     point:          { x, y, spatialReference },
    //     applyBuffer:    boolean,
    //     bufferDistance: number | null,   // only meaningful when applyBuffer === true
    //     bufferUnit:     'feet' | 'meters' | 'kilometers' | 'miles',
    //     timestamp:      number
    //   }
    //
    // Buffer-choice semantics:
    //   applyBuffer === false → force bufferDistance to 0 for this selection.
    //   applyBuffer === true  → use the distance/unit the user typed in the dialog.
    //                           Falls back to whatever the widget currently has if
    //                           the sender omitted the values (older sender, or a
    //                           future code path).
    private processRightClickAction = () => {
        try {
            const actionData = (this.props as any).mutableStateProps?.actionPoint;
            if (!actionData || !actionData.point) return;

            const { point: pointData, applyBuffer, bufferDistance: payloadBufferDistance, bufferUnit: payloadBufferUnit, timestamp } = actionData;

            // Dedupe: the sender does staggered retries (200ms / 800ms / 1500ms)
            // to handle the case where the widget hasn't fully mounted yet.
            if (typeof timestamp !== 'number' || timestamp === this.lastActionPointTimestamp) return;

            // If the map view isn't ready yet, defer. The sender's retry pulses
            // will normally rescue us: but we also stash a one-shot timer just
            // in case this is the last retry and the map is mid-init.
            if (!this.state.mapView?.view) {
                window.setTimeout(() => this.processRightClickAction(), 400);
                return;
            }

            this.lastActionPointTimestamp = timestamp;

            // Rebuild the ArcGIS Point from the serialized payload. The Right-Click
            // widget captures mapPoint directly off the map view, so the SR is
            // already in the map's SR: no projection needed.
            const actionPoint = new Point({
                x: pointData.x,
                y: pointData.y,
                spatialReference: pointData.spatialReference
                    ? new SpatialReference(pointData.spatialReference)
                    : new SpatialReference({ wkid: 4326 })
            });

            // Decide the buffer to use for THIS selection, based on the dialog.
            const currentBuffer = this.state.bufferDistance;
            const currentUnit = this.state.bufferUnit;
            let nextBufferDistance: number;
            let nextBufferUnit: string = currentUnit;

            if (applyBuffer === false) {
                // "Cancel buffer" → force off; keep the unit untouched so the
                // user's UI doesn't visibly snap to something unexpected.
                nextBufferDistance = 0;
            } else if (applyBuffer === true) {
                // The sender supplies the typed distance + unit. Validate
                // defensively: if anything looks off, fall back to the
                // widget's current values rather than crashing the selection.
                if (typeof payloadBufferDistance === 'number' && isFinite(payloadBufferDistance) && payloadBufferDistance > 0) {
                    nextBufferDistance = payloadBufferDistance;
                } else {
                    nextBufferDistance = currentBuffer > 0 ? currentBuffer : 100;
                }
                if (typeof payloadBufferUnit === 'string' &&
                    (payloadBufferUnit === 'feet' || payloadBufferUnit === 'meters' ||
                        payloadBufferUnit === 'kilometers' || payloadBufferUnit === 'miles')) {
                    nextBufferUnit = payloadBufferUnit;
                }
            } else {
                // applyBuffer not specified (older sender) → leave as-is.
                nextBufferDistance = currentBuffer;
            }

            // Make sure the widget is in its open/ready state.
            const needsWidgetOpen = !this.state.widgetOpen;

            // Apply the buffer choice, THEN dispatch the synthetic geometry event
            // inside the setState callback so handleExternalGeometry sees the
            // updated bufferDistance / bufferUnit when it reads this.state.
            this.setState(
                {
                    bufferDistance: nextBufferDistance,
                    bufferUnit: nextBufferUnit,
                    ...(needsWidgetOpen ? { widgetOpen: true } : {})
                },
                () => {
                    this.handleExternalGeometry(
                        new CustomEvent('drawWidget:mailingLabels', {
                            detail: { geometry: actionPoint }
                        })
                    );
                }
            );
        } catch (err) {
            console.error('Mailing Labels: Error processing right-click action', err);
        }
    };

    // Mailing labels data action. Another widget (a Table, a Select widget, a right-click
    // menu) handed over records; their shapes arrive as plain JSON in
    // `mutableStateProps.actionRecords`. Several shapes are merged into one, and that one
    // goes through handleExternalGeometry like a drawn shape, so the buffer the person has
    // set, the highlights and the address query are all reused unchanged.
    private processRecordAction = () => {
        try {
            if (!dataActionEnabled(this.props.config)) return;
            const payload = (this.props as any).mutableStateProps?.actionRecords;
            if (!isRecordPayload(payload) || payload.timestamp === this.lastActionRecordsTimestamp) return;

            // The action itself can open the widget, so the records can arrive before the map
            // is connected and before the address layer has been found. Wait for both.
            const viewReady = !!this.state.mapView?.view;
            if (!viewReady || !this.getCurrentActiveLayer()) {
                // One wait at a time: every re-render calls this too.
                if (this.actionRecordsTimer !== null) return;
                if (this.actionRecordsRetries < 30) {
                    this.actionRecordsRetries++;
                    this.actionRecordsTimer = window.setTimeout(() => { this.actionRecordsTimer = null; this.processRecordAction(); }, 400);
                    return;
                }
                if (!viewReady) {
                    this.actionRecordsRetries = 0;
                    this.lastActionRecordsTimestamp = payload.timestamp;
                    this.showMessage('error', __t("dataActionNoMap"));
                    return;
                }
                // The map is there but no address layer was found: go on, and the selection
                // step says so the same way it does for a drawn shape.
            }
            this.actionRecordsRetries = 0;
            this.lastActionRecordsTimestamp = payload.timestamp;
            this.beacon?.action('data-action');

            const shapes = payload.geometries.map((json: any) => geometryFromJSON(json)).filter((g: any) => !!g);
            if (shapes.length === 0) { this.showMessage('error', __t("dataActionFailed")); return; }
            let geometry: any = shapes[0];
            if (shapes.length > 1) {
                // An extent cannot be merged; its outline can.
                const mergeable = shapes.map((g: any) => (g.type === 'extent' ? Polygon.fromExtent(g) : g));
                geometry = unionGeometries(mergeable) || mergeable[0];
            }

            const run = () => {
                void this.handleExternalGeometry(new CustomEvent('data-action', { detail: { geometry } }));
                if (payload.skipped > 0) {
                    this.showMessage('warning', __t("dataActionSomeSkipped", { used: payload.geometries.length, received: payload.received }));
                }
            };
            if (!this.state.widgetOpen) this.setState({ widgetOpen: true }, run); else run();
        } catch (err) {
            console.error('Mailing Labels: Error processing records from a data action', err);
            this.showMessage('error', __t("dataActionFailed"));
        }
    };

    clearParcelMailingResults = () => {
        this.sketchLayer?.removeAll();
        this.clearAllHighlights();
        this.setState({ selections: [], selectedFeatureCount: 0 });
    };

    setParcelPicking = (active: boolean) => {
        if (active) {
            this.sketchVM?.cancel();
            this.clearDrawingHandlers();
            this.deleteClickHandler?.remove();
            this.addClickHandler?.remove();
            this.deleteClickHandler = null;
            this.addClickHandler = null;
            this.setState({ isDrawing: false, currentTool: '', isDeleteMode: false, isAddMode: false });
            this.releasePopups('delete');
            this.releasePopups('add');
        }
        this.setState({ isPickingParcels: active });
        if (active) this.holdPopups('parcel');
        else this.releasePopups('parcel');
    };

    applyParcelGeometry = async (geometry: any, isCurrent: () => boolean) => {
        const revision = this.parcelSearchRevision;
        const config = this.props.config;
        const layer = this.getCurrentActiveLayer();
        const view = this.state.mapView?.view;
        const valid = () => isCurrent() && revision === this.parcelSearchRevision &&
            config?.enableParcelSearch === this.props.config?.enableParcelSearch &&
            inheritedParcelLayerId(config) === inheritedParcelLayerId(this.props.config) &&
            config?.parcelSearchField === this.props.config?.parcelSearchField &&
            layer === this.getCurrentActiveLayer() && view === this.state.mapView?.view;
        await this.handleExternalGeometry(new CustomEvent('parcel-selection', { detail: { geometry, isCurrent: valid, parcel: true } }));
    };

    handleExternalGeometry = async (event: CustomEvent) => {

        const isCurrent = event.detail?.isCurrent || (() => true);
        if (!isCurrent()) return;
        const geometry = event.detail?.geometry;
        if (!geometry) {
            return;
        }

        // Clear the pending geometry flag so it's not processed again
        (window as any).__pendingMailingLabelsGeometry = null;

        const view = this.state.mapView?.view;
        if (!view) {
            this.showMessage('error', __t("mapIsNotReadyPleaseOpen"));
            return;
        }

        const layer = this.getCurrentActiveLayer();
        if (!layer) {
            this.showMessage('error', __t("noParcelLayerConfiguredOpenThe"));
            return;
        }


        // Ensure the widget is in an open/ready state
        if (!this.state.widgetOpen) {
            this.setState({ widgetOpen: true });
        }

        // Cancel any active sketch drawing
        if (this.sketchVM) {
            try { this.sketchVM.cancel(); } catch { /* no-op */ }
        }

        // Clear previous selection
        if (this.sketchLayer) {
            this.sketchLayer.removeAll();
        }
        this.clearAllHighlights();

        const { bufferDistance, bufferUnit } = this.state;
        let bufferedGeometry = geometry;

        // Generate unique selection ID
        const selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        (bufferedGeometry as any).selectionId = selectionId;

        // Apply buffer if configured
        if (bufferDistance > 0) {
            try {
                const isGeographic = view.spatialReference?.isWGS84 || view.spatialReference?.isWebMercator;
                if (isGeographic) await loadGeometryOperators();
                let bufferResult = bufferGeometry(geometry, bufferDistance, bufferUnit, isGeographic);

                if (Array.isArray(bufferResult)) {
                    bufferResult = bufferResult[0];
                }

                if (!bufferResult) throw new Error('Empty buffer');
                bufferedGeometry = bufferResult;
                (bufferedGeometry as any).selectionId = selectionId;

                // Show buffer area graphic (blue)
                if (this.sketchLayer) {
                    this.sketchLayer.add(new Graphic({
                        geometry: bufferedGeometry,
                        symbol: {
                            type: 'simple-fill',
                            color: [0, 0, 255, 0.1],
                            outline: { color: [0, 0, 255, 0.8], width: 2 }
                        },
                        attributes: { selectionId: selectionId }
                    }));

                    // Show original geometry (orange)
                    let originalSymbol: any;
                    if (geometry.type === 'point') {
                        originalSymbol = {
                            type: 'simple-marker',
                            color: [255, 140, 0, 0.8],
                            size: 10,
                            outline: { color: [255, 140, 0, 1], width: 2 }
                        };
                    } else if (geometry.type === 'polyline') {
                        originalSymbol = {
                            type: 'simple-line',
                            color: [255, 140, 0, 1],
                            width: 3
                        };
                    } else {
                        originalSymbol = {
                            type: 'simple-fill',
                            color: [255, 140, 0, 0.2],
                            outline: { color: [255, 140, 0, 1], width: 2 }
                        };
                    }

                    this.sketchLayer.add(new Graphic({
                        geometry: geometry,
                        symbol: originalSymbol,
                        attributes: { selectionId: selectionId }
                    }));
                }
            } catch (err) {
                this.showMessage('error', __t("errorCreatingBufferGeometry"));
                return;
            }
        } else {
            // No buffer: show the geometry as selection area
            if (this.sketchLayer) {
                this.sketchLayer.add(new Graphic({
                    geometry: geometry,
                    symbol: {
                        type: 'simple-fill',
                        color: [0, 0, 255, 0.1],
                        outline: { color: [0, 0, 255, 0.8], width: 2 }
                    },
                    attributes: { selectionId: selectionId }
                }));
            }
        }

        // Query features
        try {
            const query = this.createLayerQuery(layer);
            query.geometry = bufferedGeometry;
            query.spatialRelationship = 'intersects';
            query.returnGeometry = true;
            query.outFields = ['*'];
            if (event.detail?.parcel) query.num = Math.min(this.props.config?.maxRecords || 2000, 2000);

            const result = await this.runLayerQuery(layer, query);
            if (!isCurrent()) return;

            if (result.features && result.features.length > 0) {
                await this.highlightSelectedFeatures(result.features, event.detail?.parcel ? layer : this.state.selectedLayer, isCurrent);
            } else {
                this.clearAllHighlights();
            }

            if (!isCurrent()) return;

            // Create Selection object with features
            const objectIdField = layer.objectIdField || 'OBJECTID';
            const selection: Selection = {
                selectionId: selectionId,
                geometry: bufferedGeometry,
                featureObjectIds: result.features?.map(f => f.attributes[objectIdField]) || [],
                features: result.features || []
            };

            this.setState({
                selections: [selection],
                selectedFeatureCount: result.features?.length || 0,
                isDrawing: false,
                currentTool: ''
            });

            if (event.detail?.parcel && result.exceededTransferLimit) this.showMessage('warning', __t('parcelSearchSelectionLimited'));
            else this.showMessage('success', __t(event.detail?.parcel ? 'parcelSearchSelected' : 'valueFeaturesSelectedFromDrawingGeometry', { value: result.features?.length || 0 }));
        } catch (err) {
            if (!isCurrent() || isAbortError(err)) return;
            console.error('[Mailing Labels] Query failed for external geometry:', err);
            this.showMessage('error', __t(event.detail?.parcel ? 'parcelSearchSelectionFailed' : 'failedToSelectFeaturesFromDrawing'));
        }
    };

    initializeMapFeatures = async (jimuMapView: JimuMapView) => {
        try {
            await jimuMapView.view.when();

            const view = jimuMapView.view;

            if (this.shouldSuppressPopups()) {
                this.holdPopups('widget', jimuMapView);
            }
            // Ready the geodesic buffer now, so drawing previews can buffer at once (geometry-ops.ts)
            try { await loadGeometryOperators(); } catch (error) { console.warn('[Mailing Labels] Geodesic buffer could not load', error); }

            this.sketchLayer = new GraphicsLayer({ title: __t('sketchLayerTitle'), listMode: 'hide' });
            view.map.add(this.sketchLayer);

            this.sketchVM = new SketchViewModel({
                view: view,
                layer: this.sketchLayer
            });

            this.sketchVM.on("create", async (event: SketchCreateEvent) => {
                if (event.state !== "complete") return;
                this.lastSketchFinishedAt = Date.now();

                const { bufferDistance, bufferUnit } = this.state;
                const geometry = event.graphic.geometry;
                const layer = this.getCurrentActiveLayer(); // Use current active layer based on address type

                if (!geometry || !view || !layer) {
                    return;
                }

                this.sketchLayer!.removeAll();

                let bufferedGeometry = geometry;

                if (bufferDistance > 0) {
                    try {
                        const isGeographic = view.spatialReference?.isWGS84 || view.spatialReference?.isWebMercator;
                        if (isGeographic) await loadGeometryOperators();
                        let bufferResult = bufferGeometry(geometry, bufferDistance, bufferUnit, isGeographic);

                        if (Array.isArray(bufferResult)) {
                            bufferResult = bufferResult[0];
                        }

                        bufferedGeometry = bufferResult;

                        // Generate unique ID for this selection
                        const selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                        (bufferedGeometry as any).selectionId = selectionId;

                        // Add buffer area graphic (blue)
                        this.sketchLayer!.add(new Graphic({
                            geometry: bufferedGeometry,
                            symbol: {
                                type: 'simple-fill',
                                color: [0, 0, 255, 0.1],
                                outline: { color: [0, 0, 255, 0.8], width: 2 }
                            },
                            attributes: {
                                selectionId: selectionId
                            }
                        }));

                        // Add original drawn geometry graphic (orange)
                        // Use appropriate symbol based on geometry type
                        let originalSymbol: any;
                        if (geometry.type === 'point') {
                            originalSymbol = {
                                type: 'simple-marker',
                                color: [255, 140, 0, 0.8],
                                size: 10,
                                outline: { color: [255, 140, 0, 1], width: 2 }
                            };
                        } else if (geometry.type === 'polyline') {
                            originalSymbol = {
                                type: 'simple-line',
                                color: [255, 140, 0, 1],
                                width: 3
                            };
                        } else {
                            originalSymbol = {
                                type: 'simple-fill',
                                color: [255, 140, 0, 0.2],
                                outline: { color: [255, 140, 0, 1], width: 2 }
                            };
                        }

                        this.sketchLayer!.add(new Graphic({
                            geometry: geometry,
                            symbol: originalSymbol,
                            attributes: {
                                selectionId: selectionId
                            }
                        }));
                    } catch (err) {
                        this.showMessage('error', __t("errorCreatingBufferGeometry"));
                        return;
                    }
                } else {
                    // Generate unique ID for this selection
                    const selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                    (geometry as any).selectionId = selectionId;

                    const styledGraphic = new Graphic({
                        geometry: geometry,
                        symbol: {
                            type: 'simple-fill',
                            color: [0, 0, 255, 0.1],
                            outline: {
                                color: [0, 0, 255, 0.8],
                                width: 2
                            }
                        },
                        attributes: {
                            selectionId: selectionId
                        }
                    });
                    this.sketchLayer!.add(styledGraphic);
                    bufferedGeometry = geometry;
                }

                try {
                    const query = this.createLayerQuery(layer);
                    query.geometry = bufferedGeometry;
                    query.spatialRelationship = 'intersects';
                    query.returnGeometry = true;
                    query.outFields = ['*'];

                    const result = await this.runLayerQuery(layer, query);

                    if (result.features && result.features.length > 0) {
                        await this.highlightSelectedFeatures(result.features);
                    } else {
                        this.clearAllHighlights();
                    }

                    // Create Selection object with geometry and features
                    const selectionId = (bufferedGeometry as any).selectionId;
                    const objectIdField = layer.objectIdField || 'OBJECTID';

                    const selection: Selection = {
                        selectionId: selectionId,
                        geometry: bufferedGeometry,
                        featureObjectIds: result.features?.map(f => f.attributes[objectIdField]) || [],
                        features: result.features || []
                    };

                    // Stamp again now that the results are in: the query may have taken a while.
                    this.lastSketchFinishedAt = Date.now();
                    this.setState({
                        selections: [selection],  // Store as Selection object
                        selectedFeatureCount: result.features?.length || 0,
                        isDrawing: false,
                        currentTool: ''
                    });

                    this.showMessage('success', __t("valueFeaturesSelectedAndHighlighted", { value: result.features?.length || 0 }));
                } catch (err) {
                    this.lastSketchFinishedAt = Date.now();
                    if (isAbortError(err)) return; // cancelled: the selection was cleared or the widget closed
                    this.showMessage('error', __t("failedToSelectFeatures"));
                }
            });

            this.findSelectedLayer(jimuMapView);
            this.setupGraphicsLayer(jimuMapView);

        } catch (error) {
            this.setState({
                mapConnectionStatus: 'error',
                errorMessage: __t("failedToInitializeMapFeatures")
            });
        }
    }

    /** True when either address layer is configured as a layer that is not in the map. */
    private usesOutsideLayer = (): boolean =>
        isExternalKey(layerKey(this.props.config, 'physical')) || isExternalKey(layerKey(this.props.config, 'owner'));

    /** True for a layer this widget created from a URL (it is not in the map). */
    private isOutsideMap = (layer: any): boolean => {
        if (!layer) return false;
        return Object.keys(this.externalLayers).some(id => this.externalLayers[id] === layer);
    }

    /**
     * New query for a layer, limited to what the user can see.
     * - A layer outside the map has no layer view, so the service is asked for geometry in
     *   the map's spatial reference. Its filter is already on the layer.
     * - A layer in the map: createQuery() carries the layer's own filter. A filter another
     *   widget put on the layer view and the map's time extent are added here, so records
     *   hidden on the map are not selected (WIDGETHANDOFF 12.16).
     */
    private createLayerQuery = (layer: any): any => {
        const query = layer.createQuery();
        const view = this.state.mapView?.view;
        if (this.isOutsideMap(layer)) {
            if (view?.spatialReference && !query.outSpatialReference) query.outSpatialReference = view.spatialReference;
            return query;
        }
        try {
            const layerView = view?.allLayerViews?.find((item: any) => item.layer === layer);
            const viewWhere = String(layerView?.filter?.where || '').trim();
            if (viewWhere) query.where = query.where ? `(${query.where}) AND (${viewWhere})` : viewWhere;
            if (layer.timeInfo && layer.useViewTime !== false && view?.timeExtent && !query.timeExtent) {
                query.timeExtent = view.timeExtent;
            }
        } catch (error) {
            // Keep the plain layer query
        }
        return query;
    }

    /** Cache id for a layer outside the map: its URL, its filter and how its records are found. */
    private externalId = (url: string, where: string, link: LayerLink | null = null): string =>
        [url, where, linkSignature(link)].filter(Boolean).join('|');

    /** Load (once) the feature layer behind a URL. Resolves to null when it cannot be loaded. */
    private loadExternalLayer = async (url: string, where: string = '', link: LayerLink | null = null): Promise<any> => {
        const id = this.externalId(url, where, link);
        let layer = this.externalLayers[id];
        if (!layer) {
            layer = new FeatureLayer({ url, outFields: ['*'], listMode: 'hide', ...(where ? { definitionExpression: where } : {}) });
            this.externalLayers[id] = layer;
            if (link) this.layerLinks.set(layer, link);
        }
        try {
            await layer.load();
            return layer;
        } catch (error) {
            if (this.externalLayers[id] === layer) delete this.externalLayers[id];
            this.layerLinks.delete(layer);
            return null;
        }
    }

    /** A layer with no shapes (a table) cannot be searched with a shape. */
    private hasNoShapes = (layer: any): boolean => !!layer && (layer.isTable === true || !layer.geometryType);

    /** Stop a selection with a reason the user can act on. See showMessage. */
    private failSelection = (messageId: string): never => {
        this.selectionProblem = __t(messageId);
        this.selectionProblemAt = Date.now();
        throw new Error(messageId);
    }

    /**
     * Run a selection query. Three cases:
     * - The layer is linked to a map layer: select there, then look the records up (queryLinkedRecords).
     * - A layer outside the map with no shapes and no link: nothing can be selected on the map, say so.
     * - Anything else: ask the layer, then make sure a layer outside the map really applied the shape.
     *   A service that ignores it returns every record it has, which would print labels for everyone.
     */
    private runLayerQuery = async (layer: any, query: any): Promise<any> => {
        if (!query?.geometry) return layer.queryFeatures(query, this.workOptions());
        const link = this.layerLinks.get(layer);
        if (link) return this.queryLinkedRecords(layer, link, query);
        if (!this.isOutsideMap(layer)) return layer.queryFeatures(query, this.workOptions());
        if (this.hasNoShapes(layer)) this.failSelection('layerHasNoShapes');

        const result = await layer.queryFeatures(query, this.workOptions());
        const features: any[] = result?.features || [];
        if (features.length >= 10) {
            let checked = 0;
            let inside = 0;
            try {
                for (const feature of features) {
                    if (!feature.geometry) continue;
                    checked++;
                    if (geometriesIntersect(query.geometry, feature.geometry)) inside++;
                }
            } catch (error) {
                checked = 0; // shapes that cannot be compared here prove nothing
            }
            if (shapeFilterIgnored(checked, inside)) {
                console.warn('[Mailing Labels] The service returned records outside the selection shape.', { url: layer.url, returned: features.length, inside });
                this.failSelection('layerFilterIgnored');
            }
        }
        return result;
    }

    /**
     * Records of a linked layer for a selection shape: select on the map layer, collect the
     * shared values, fetch the records that hold them, and give each record the shape it was
     * found through so it can be outlined.
     */
    private queryLinkedRecords = async (layer: any, link: LayerLink, query: any): Promise<any> => {
        const view = this.state.mapView?.view;
        const mapLayer = view?.map?.findLayerById(link.layerId);
        if (!mapLayer) this.failSelection('layerLinkMissing');
        await mapLayer.load?.();

        const shapeQuery = this.createLayerQuery(mapLayer);
        shapeQuery.geometry = query.geometry;
        shapeQuery.spatialRelationship = query.spatialRelationship || 'intersects';
        shapeQuery.returnGeometry = true;
        shapeQuery.outFields = [link.linkField];
        if (view?.spatialReference) shapeQuery.outSpatialReference = view.spatialReference;
        if (query.num) shapeQuery.num = query.num;
        const shapes = await mapLayer.queryFeatures(shapeQuery, this.workOptions());

        const shapeByKey: { [key: string]: any } = {};
        for (const feature of shapes?.features || []) {
            const key = linkKey(feature.attributes?.[link.linkField]);
            if (key && !shapeByKey[key]) shapeByKey[key] = feature.geometry;
        }
        const values = uniqueLinkValues(shapes?.features || [], link.linkField);
        if (!values.length) return { features: [], exceededTransferLimit: false };

        const keyField = (layer.fields || []).find((field: any) => field.name === link.keyField);
        let clauses: string[] = [];
        try {
            clauses = linkWhereClauses(keyField, values);
        } catch (error) {
            this.failSelection('layerLinkConfiguration');
        }

        const records: any[] = [];
        let limited = !!shapes?.exceededTransferLimit;
        for (const clause of clauses) {
            const recordQuery = this.createLayerQuery(layer);
            recordQuery.where = andWhere(recordQuery.where, clause);
            recordQuery.outFields = ['*'];
            recordQuery.returnGeometry = !this.hasNoShapes(layer);
            const page = await layer.queryFeatures(recordQuery, this.workOptions());
            records.push(...(page?.features || []));
            if (page?.exceededTransferLimit) limited = true;
            if (records.length >= LINK_MAX_RECORDS) { limited = true; break; }
        }
        return { features: attachShapes(records.slice(0, LINK_MAX_RECORDS), link.keyField, shapeByKey), exceededTransferLimit: limited };
    }

    /** The parcel layer when it is one of the layers outside the map; undefined when it is in the map. */
    private outsideParcelLayer = (): any => {
        // A linked layer is picked through its map layer, so there is nothing to hand over.
        if (!isExternalKey(inheritedParcelLayerId(this.props.config))) return undefined;
        const usePhysical = this.props.config?.parcelSearchLayer === 'physical' && !!layerKey(this.props.config, 'physical');
        const layer = usePhysical ? this.state.selectedLayer : this.state.ownerLayer;
        return this.isOutsideMap(layer) ? layer : undefined;
    }

    findSelectedLayer = (jimuMapView: JimuMapView) => {
        const view = jimuMapView?.view
        if (!view) return

        const config = this.props.config
        const describe = (kind: 'physical' | 'owner') => ({ key: layerKey(config, kind), where: layerWhere(config, kind), link: layerLink(config, kind) })
        const physicalSpec = describe('physical')
        // If no specific owner layer is set, use the same layer for both
        const ownOwner = describe('owner')
        const ownerSpec = ownOwner.key ? ownOwner : physicalSpec
        const token = ++this.layerResolveToken

        // undefined means "a layer outside the map that still has to load"
        const immediate = (spec: { key: string, where: string, link: LayerLink | null }): any => {
            if (!spec.key) return null
            if (!isExternalKey(spec.key)) return view.map.findLayerById(spec.key) || null
            const cached = this.externalLayers[this.externalId(urlOfKey(spec.key), spec.where, spec.link)]
            return cached?.loaded ? cached : undefined
        }

        const physical = immediate(physicalSpec)
        const owner = immediate(ownerSpec)
        this.setState({ selectedLayer: physical || null, ownerLayer: owner || null })
        if (physical !== undefined && owner !== undefined) return

        const resolve = (spec: { key: string, where: string, link: LayerLink | null }, value: any): Promise<any> =>
            value !== undefined ? Promise.resolve(value) : this.loadExternalLayer(urlOfKey(spec.key), spec.where, spec.link)

        Promise.all([resolve(physicalSpec, physical), resolve(ownerSpec, owner)]).then(([selectedLayer, ownerLayer]) => {
            if (token !== this.layerResolveToken) return
            this.setState({ selectedLayer, ownerLayer })
            if ((physical === undefined && !selectedLayer) || (owner === undefined && !ownerLayer)) {
                this.showMessage('error', __t('layerSourceLoadFailed'))
            } else if ([selectedLayer, ownerLayer].some(layer => this.isOutsideMap(layer) && this.hasNoShapes(layer) && !this.layerLinks.get(layer))) {
                // Tell the app builder at once, not at the first selection
                this.showMessage('error', __t('layerHasNoShapes'))
            }
        })
    }

    setupGraphicsLayer = (jimuMapView: JimuMapView) => {
        // Every selection is highlighted with graphics, so the layer is needed even when drawing is off.
        try {
            const graphicsLayer = new GraphicsLayer({
                title: __t('selectionLayerTitle'),
                listMode: 'hide'
            })
            jimuMapView.view.map.add(graphicsLayer)

            this.setState({ graphicsLayer })

            const { selectionMethod, enableGeometrySelection } = this.props.config || {}
            if (enableGeometrySelection && (selectionMethod === 'click' || selectionMethod === 'both')) {
                jimuMapView.view.on('click', (event: ViewClickEvent) => {
                    if (this.state.isPickingParcels) return;
                    if (this.state.widgetOpen) {
                        event.stopPropagation();
                        this.onMapClick(event);
                    }
                });
            }

        } catch (error) {
            // Handle silently
        }
    }

    startDrawing = (tool: 'polygon' | 'rectangle' | 'circle') => {
        if (!this.state.mapView?.view || this.state.isDrawing) {
            return
        }

        this.setState({
            isDrawing: true,
            currentTool: tool,
            drawingPoints: [],
            activeDrawingGraphics: []
        })

        this.clearDrawingHandlers()

        switch (tool) {
            case 'polygon':
                this.startPolygonDrawing()
                break
            case 'rectangle':
                this.startRectangleDrawing()
                break
            case 'circle':
                this.startCircleDrawing()
                break
        }
    }

    startPolygonDrawing = () => {
        const view = this.state.mapView!.view

        const clickHandler = view.on('click', (event: any) => {
            if (this.state.widgetOpen) {
                event.stopPropagation();
            }

            try {
                const mapPoint = view.toMap({
                    x: event.x,
                    y: event.y
                })

                if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                    const points = [...this.state.drawingPoints, [mapPoint.x, mapPoint.y]]
                    this.setState({ drawingPoints: points })

                    this.addPointGraphic(mapPoint)
                    this.updatePolygonPreview(points)
                }
            } catch (error) {
                // Handle silently
            }
        })

        const doubleClickHandler = view.on('double-click', (event: any) => {
            if (this.state.widgetOpen) {
                event.stopPropagation();
            }

            if (this.state.drawingPoints.length >= 3) {
                this.finishPolygonDrawing()
            } else {
                this.showMessage('warning', __t("needAtLeast3PointsFor"))
                this.cancelDrawing()
            }
        })

        this.drawingHandlers = [clickHandler, doubleClickHandler]
    }

    startRectangleDrawing = () => {
        const view = this.state.mapView!.view
        let startPoint: any = null
        let isMouseDown = false

        const pointerDownHandler = view.on('pointer-down', (event: any) => {
            const mapPoint = view.toMap({
                x: event.x,
                y: event.y
            })
            if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                startPoint = mapPoint
                isMouseDown = true
            }
        })

        const pointerMoveHandler = view.on('pointer-move', (event: any) => {
            if (!isMouseDown || !startPoint) return

            const mapPoint = view.toMap({
                x: event.x,
                y: event.y
            })
            if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                this.updateRectanglePreview(startPoint, mapPoint)
            }
        })

        const pointerUpHandler = view.on('pointer-up', (event: any) => {
            if (!isMouseDown || !startPoint) return

            const mapPoint = view.toMap({
                x: event.x,
                y: event.y
            })
            if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                this.finishRectangleDrawing(startPoint, mapPoint)
            }
        })

        this.drawingHandlers = [pointerDownHandler, pointerMoveHandler, pointerUpHandler]
    }

    startCircleDrawing = () => {
        const view = this.state.mapView!.view
        let centerPoint: any = null
        let isMouseDown = false

        const pointerDownHandler = view.on('pointer-down', (event: any) => {
            const mapPoint = view.toMap({
                x: event.x,
                y: event.y
            })
            if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                centerPoint = mapPoint
                isMouseDown = true
            }
        })

        const pointerMoveHandler = view.on('pointer-move', (event: any) => {
            if (!isMouseDown || !centerPoint) return

            const mapPoint = view.toMap({
                x: event.x,
                y: event.y
            })
            if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                this.updateCirclePreview(centerPoint, mapPoint)
            }
        })

        const pointerUpHandler = view.on('pointer-up', (event: any) => {
            if (!isMouseDown || !centerPoint) return

            const mapPoint = view.toMap({
                x: event.x,
                y: event.y
            })
            if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                this.finishCircleDrawing(centerPoint, mapPoint)
            }
        })

        this.drawingHandlers = [pointerDownHandler, pointerMoveHandler, pointerUpHandler]
    }

    addPointGraphic = (point: any) => {
        if (!this.state.graphicsLayer) return

        const graphic = new Graphic({
            geometry: point,
            symbol: {
                type: 'simple-marker',
                color: [255, 255, 0, 0.8],
                size: 8,
                outline: {
                    color: [255, 255, 255],
                    width: 2
                }
            }
        })

        this.state.graphicsLayer.add(graphic)
        this.setState({
            activeDrawingGraphics: [...this.state.activeDrawingGraphics, graphic]
        })
    }

    updatePolygonPreview = (points: number[][]) => {
        if (!this.state.graphicsLayer || points.length < 2) return

        this.clearPreviewGraphics()

        const previewGraphic = new Graphic({
            geometry: {
                type: 'polyline',
                paths: [points],
                spatialReference: this.state.mapView!.view.spatialReference
            },
            symbol: {
                type: 'simple-line',
                color: [255, 255, 0, 0.8],
                width: 2,
                style: 'dash'
            }
        })

        this.state.graphicsLayer.add(previewGraphic)
        this.setState({
            activeDrawingGraphics: [...this.state.activeDrawingGraphics, previewGraphic]
        })
    }

    updateRectanglePreview = (startPoint: any, endPoint: any) => {
        if (!this.state.graphicsLayer) return

        this.clearPreviewGraphics()

        const rectangle = new Polygon({
            rings: [[
                [startPoint.x, startPoint.y],
                [endPoint.x, startPoint.y],
                [endPoint.x, endPoint.y],
                [startPoint.x, endPoint.y],
                [startPoint.x, startPoint.y]
            ]],
            spatialReference: this.state.mapView!.view.spatialReference
        })

        const previewGraphic = new Graphic({
            geometry: rectangle,
            symbol: {
                type: 'simple-fill',
                color: [255, 255, 0, 0.3],
                outline: {
                    color: [255, 255, 0, 0.8],
                    width: 2,
                    style: 'dash'
                }
            }
        })

        this.state.graphicsLayer.add(previewGraphic)
        this.setState({
            activeDrawingGraphics: [...this.state.activeDrawingGraphics, previewGraphic]
        })
    }

    updateCirclePreview = (center: any, radiusPoint: any) => {
        if (!this.state.graphicsLayer) return

        this.clearPreviewGraphics()

        const radius = Math.sqrt(
            Math.pow(radiusPoint.x - center.x, 2) +
            Math.pow(radiusPoint.y - center.y, 2)
        )

        const points = []
        const numPoints = 32
        for (let i = 0; i <= numPoints; i++) {
            const angle = (i / numPoints) * 2 * Math.PI
            const x = center.x + radius * Math.cos(angle)
            const y = center.y + radius * Math.sin(angle)
            points.push([x, y])
        }

        const circle = new Polygon({
            rings: [points],
            spatialReference: this.state.mapView!.view.spatialReference
        })

        const previewGraphic = new Graphic({
            geometry: circle,
            symbol: {
                type: 'simple-fill',
                color: [255, 255, 0, 0.3],
                outline: {
                    color: [255, 255, 0, 0.8],
                    width: 2,
                    style: 'dash'
                }
            }
        })

        this.state.graphicsLayer.add(previewGraphic)
        this.setState({
            activeDrawingGraphics: [...this.state.activeDrawingGraphics, previewGraphic]
        })
    }

    finishPolygonDrawing = () => {
        const points = this.state.drawingPoints
        if (points.length >= 3) {
            const closedPoints = [...points, points[0]]

            const polygon = new Polygon({
                rings: [closedPoints],
                spatialReference: this.state.mapView!.view.spatialReference
            })

            this.addSelectedGeometry(polygon)
        }

        this.clearDrawing()
    }

    finishRectangleDrawing = (startPoint: any, endPoint: any) => {
        const rectangle = new Polygon({
            rings: [[
                [startPoint.x, startPoint.y],
                [endPoint.x, startPoint.y],
                [endPoint.x, endPoint.y],
                [startPoint.x, endPoint.y],
                [startPoint.x, startPoint.y]
            ]],
            spatialReference: this.state.mapView!.view.spatialReference
        })

        this.addSelectedGeometry(rectangle)
        this.clearDrawing()
    }

    finishCircleDrawing = (center: any, radiusPoint: any) => {
        const radius = Math.sqrt(
            Math.pow(radiusPoint.x - center.x, 2) +
            Math.pow(radiusPoint.y - center.y, 2)
        )

        const points = []
        const numPoints = 32
        for (let i = 0; i <= numPoints; i++) {
            const angle = (i / numPoints) * 2 * Math.PI
            const x = center.x + radius * Math.cos(angle)
            const y = center.y + radius * Math.sin(angle)
            points.push([x, y])
        }

        const circle = new Polygon({
            rings: [points],
            spatialReference: this.state.mapView!.view.spatialReference
        })

        this.addSelectedGeometry(circle)
        this.clearDrawing()
    }

    clearPreviewGraphics = () => {
        if (this.state.activeDrawingGraphics.length > 0) {
            const lastGraphic = this.state.activeDrawingGraphics[this.state.activeDrawingGraphics.length - 1]
            if (this.state.graphicsLayer && lastGraphic) {
                this.state.graphicsLayer.remove(lastGraphic)
                this.setState({
                    activeDrawingGraphics: this.state.activeDrawingGraphics.slice(0, -1)
                })
            }
        }
    }

    clearDrawing = () => {
        this.clearDrawingHandlers()

        this.state.activeDrawingGraphics.forEach(graphic => {
            if (this.state.graphicsLayer) {
                this.state.graphicsLayer.remove(graphic)
            }
        })

        // Also remove any multipoint-tagged graphics
        if (this.state.graphicsLayer) {
            const multipointGraphics = this.state.graphicsLayer.graphics.filter(
                (g: any) => g.attributes && g.attributes.isMultipoint
            );
            multipointGraphics.forEach((g: any) => this.state.graphicsLayer.remove(g));
        }

        this.setState({
            isDrawing: false,
            currentTool: '',
            drawingPoints: [],
            activeDrawingGraphics: [],
            multipointLocations: []
        })
    }

    cancelDrawing = () => {
        this.clearDrawing()
    }

    clearDrawingHandlers = () => {
        this.drawingHandlers.forEach(handler => {
            if (handler && handler.remove) {
                handler.remove()
            }
        })
        this.drawingHandlers = []
    }

    onMapClick = async (event: any) => {
        // Handle delete mode clicks first
        if (this.state.isDeleteMode) {
            // Stop event propagation to prevent popups and other handlers
            event.stopPropagation();
            await this.handleGraphicClick(event);
            return;
        }

        const { selectionMethod } = this.props.config || {}

        if (!this.state.selectedLayer || this.state.isDrawing || !this.state.widgetOpen) {
            return
        }

        // The click that places a point or closes a shape reaches this handler a moment after
        // the drawing finishes. It belongs to the drawing, so it must not add a second selection.
        if (Date.now() - this.lastSketchFinishedAt < MailingLabelWidget.SKETCH_CLICK_GUARD_MS) {
            return
        }

        if (selectionMethod === 'click' || selectionMethod === 'both') {
            if (this.isOutsideMap(this.state.selectedLayer)) {
                await this.selectOutsideLayerAtClick(event)
                return
            }
            try {
                const response = await this.state.mapView!.view.hitTest(event)

                if (response.results.length > 0) {
                    const graphicHits = response.results.filter(result => result.type === 'graphic')

                    for (const hit of graphicHits) {
                        const graphicHit = hit as GraphicHit

                        if (graphicHit.graphic && graphicHit.graphic.layer === this.state.selectedLayer) {
                            const objectId = graphicHit.graphic.attributes[this.state.selectedLayer.objectIdField];

                            if (objectId) {
                                const query = this.createLayerQuery(this.state.selectedLayer);
                                query.where = `${this.state.selectedLayer.objectIdField} = ${objectId}`;
                                query.outFields = ['*'];
                                query.returnGeometry = true;

                                const result = await this.state.selectedLayer.queryFeatures(query, this.workOptions());
                                if (result.features && result.features.length > 0) {
                                    // Adds to the selection and highlights it with the earlier records
                                    this.addClickedRecord(result.features[0], graphicHit.graphic.geometry);
                                }
                            }
                            break
                        }
                    }
                }
            } catch (error) {
                // Handle silently
            }
        }
    }

    /** Click selection for a layer that is not in the map. Nothing is drawn to hit-test,
     *  so ask the service which feature is under the pointer (about 6 pixels of slack). */
    private selectOutsideLayerAtClick = async (event: any) => {
        const view = this.state.mapView?.view
        const layer = this.state.selectedLayer
        const point = event?.mapPoint
        if (!view || !layer || !point) return

        try {
            const slack = (view.resolution || 0) * 6
            const query = this.createLayerQuery(layer)
            query.geometry = slack > 0
                ? new Polygon({
                    rings: [[
                        [point.x - slack, point.y - slack],
                        [point.x - slack, point.y + slack],
                        [point.x + slack, point.y + slack],
                        [point.x + slack, point.y - slack],
                        [point.x - slack, point.y - slack]
                    ]],
                    spatialReference: point.spatialReference
                })
                : point
            query.spatialRelationship = 'intersects'
            query.outFields = ['*']
            query.returnGeometry = true
            query.num = 1

            const result = await this.runLayerQuery(layer, query)
            // One record for a layer searched by shape. A linked layer can hold several
            // records for the one clicked map feature (several owners), and all of them count.
            const found: any[] = this.layerLinks.get(layer) ? (result.features || []) : (result.features || []).slice(0, 1)
            const shape = found.find(item => item?.geometry)?.geometry
            if (!found.length || !shape) return

            // Adds to the selection and highlights it with the earlier records
            this.addClickedRecords(found, shape)
        } catch (error) {
            if (isAbortError(error)) return
            // A known problem (no shapes, missing map layer) still has to reach the user
            if (this.selectionProblem) this.showMessage('error', this.selectionProblem)
        }
    }

    /**
     * Add one clicked record to the selection. When the clicked layer is the layer the labels
     * come from, the record itself is the selection: asking the layer again with the record's
     * shape would also return every neighbor that shares a boundary with it. When the labels
     * come from the other address layer, that layer is searched with the clicked shape.
     */
    private addClickedRecord = (feature: any, geometry: any) => this.addClickedRecords(feature ? [feature] : [], geometry)

    private addClickedRecords = (features: any[], geometry: any) => {
        const layer = this.getCurrentActiveLayer()
        if (!features.length || !geometry || !layer) return
        if (layer !== this.state.selectedLayer) {
            this.addSelectedGeometry(geometry)
            return
        }

        const selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        (geometry as any).selectionId = selectionId
        const objectIdField = layer.objectIdField || 'OBJECTID'
        const selection: Selection = {
            selectionId,
            geometry,
            featureObjectIds: features.map(item => item.attributes?.[objectIdField]),
            features
        }
        const newSelections = [...this.state.selections, selection]
        this.addSelectionGraphic(geometry)
        this.highlightSelections(newSelections)
        this.setState({
            selections: newSelections,
            selectedFeatureCount: newSelections.reduce((sum, item) => sum + item.featureObjectIds.length, 0)
        })
    }

    addSelectedGeometry = async (geometry: any) => {
        if (!geometry) {
            return
        }

        // This is a legacy method - for compatibility, query features and create a Selection
        const layer = this.getCurrentActiveLayer();
        if (!layer) {
            return;
        }

        try {
            // Query features for this geometry
            const query = this.createLayerQuery(layer);
            query.geometry = geometry;
            query.spatialRelationship = 'intersects';
            query.returnGeometry = true;
            query.outFields = ['*'];

            const result = await this.runLayerQuery(layer, query);

            // Generate selection ID
            const selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            (geometry as any).selectionId = selectionId;

            const objectIdField = layer.objectIdField || 'OBJECTID';
            const selection: Selection = {
                selectionId: selectionId,
                geometry: geometry,
                featureObjectIds: result.features?.map(f => f.attributes[objectIdField]) || [],
                features: result.features || []
            };

            // Add to selections array
            const newSelections = [...this.state.selections, selection];
            const totalCount = newSelections.reduce((sum, s) => sum + s.featureObjectIds.length, 0);

            this.addSelectionGraphic(geometry);

            // Every selection stays highlighted, not only the one just added
            this.highlightSelections(newSelections);

            this.setState({
                selections: newSelections,
                selectedFeatureCount: totalCount
            });
        } catch (err) {
            if (isAbortError(err)) return;
            console.error('Error in addSelectedGeometry:', err);
        }
    }

    addSelectionGraphic = (geometry: any) => {
        if (!this.state.graphicsLayer) return

        // Use existing selectionId from geometry if it exists, otherwise generate new one
        let selectionId = (geometry as any).selectionId;
        if (!selectionId) {
            selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            (geometry as any).selectionId = selectionId;
        }


        const graphic = new Graphic({
            geometry: geometry,
            symbol: {
                type: 'simple-fill',
                color: [0, 255, 255, 0.3],
                outline: {
                    color: [0, 255, 255, 0.8],
                    width: 2
                }
            },
            attributes: {
                selectionId: selectionId  // Add the ID to track this selection
            }
        })


        this.state.graphicsLayer.add(graphic)
    }

    updateFeatureCount = async (geometries: any[]) => {
        if (!this.state.selectedLayer || geometries.length === 0) {
            this.setState({ selectedFeatureCount: 0 })
            return
        }

        try {
            let totalCount = 0

            for (const geometry of geometries) {
                if (this.isGeometryTooSmall(geometry)) {
                    continue
                }

                let geometryCount = 0

                try {
                    let queryGeometry = geometry
                    if (!geometry.spatialReference && this.state.mapView?.view?.spatialReference) {
                        queryGeometry = {
                            ...geometry,
                            spatialReference: this.state.mapView.view.spatialReference
                        }
                    }

                    const query = this.createLayerQuery(this.state.selectedLayer)
                    query.geometry = queryGeometry
                    query.spatialRelationship = 'intersects'
                    query.returnGeometry = false
                    query.num = 2000

                    const result = await this.state.selectedLayer.queryFeatureCount(query, this.workOptions())
                    geometryCount = result || 0
                } catch (queryError) {
                    if (isAbortError(queryError)) throw queryError
                    try {
                        const simpleQuery = this.createLayerQuery(this.state.selectedLayer)
                        simpleQuery.returnGeometry = false
                        simpleQuery.num = 100

                        const allFeatures = await this.state.selectedLayer.queryFeatures(simpleQuery, this.workOptions())

                        let intersectCount = 0
                        if (allFeatures.features && allFeatures.features.length > 0) {
                            intersectCount = Math.min(allFeatures.features.length, 10)
                        }

                        geometryCount = intersectCount
                    } catch (fallbackError) {
                        geometryCount = 1
                    }
                }

                totalCount += geometryCount
            }

            this.setState({ selectedFeatureCount: totalCount })
        } catch (error) {
            if (isAbortError(error)) return
            this.setState({ selectedFeatureCount: 1 })
        }
    }

    isGeometryTooSmall = (geometry: any): boolean => {
        try {
            if (geometry.type === 'polygon' && geometry.rings && geometry.rings[0]) {
                const ring = geometry.rings[0]
                if (ring.length < 3) return true

                const firstPoint = ring[0]
                const allSame = ring.every((point: number[]) =>
                    Math.abs(point[0] - firstPoint[0]) < 0.1 &&
                    Math.abs(point[1] - firstPoint[1]) < 0.1
                )

                return allSame
            }
            return false
        } catch (error) {
            return false
        }
    }

    clearSelection = () => {
        this.cancelWork();
        if (this.state.isDrawing) {
            this.cancelDrawing()
        }

        // Turn off delete mode and re-enable popups
        if (this.state.isDeleteMode) {
            if (this.state.mapView?.view) {
                this.state.mapView.view.container.style.cursor = 'default';

            }
            this.releasePopups('delete');

            // Remove delete click handler
            if (this.deleteClickHandler) {
                this.deleteClickHandler.remove();
                this.deleteClickHandler = null;
            }
        }

        // Turn off add mode and re-enable popups
        if (this.state.isAddMode) {
            if (this.state.mapView?.view) {
                this.state.mapView.view.container.style.cursor = 'default';

            }
            this.releasePopups('add');

            // Remove add click handler
            if (this.addClickHandler) {
                this.addClickHandler.remove();
                this.addClickHandler = null;
            }
        }

        if (this.state.graphicsLayer) {
            const graphicsToRemove = this.state.graphicsLayer.graphics.filter(graphic =>
                !graphic.attributes || !graphic.attributes.isHighlight
            );
            graphicsToRemove.forEach(graphic => {
                this.state.graphicsLayer.remove(graphic);
            });
        }

        if (this.sketchLayer) {
            this.sketchLayer.removeAll()
        }
        // sketchLayer.removeAll() above already wiped any address-search marker
        this.addressSearchMarker = null;

        this.clearAllHighlights()

        this.setState({
            selections: [],  // Changed from selectedGeometries
            selectedFeatureCount: 0,
            isDeleteMode: false,
            isAddMode: false,
            // Drop any geocoded address; the marker is already gone from the map
            searchedAddress: null,
            addressSearchText: '',
            addressSuggestions: [],
            addressSuggestionsOpen: false,
            addressSearchLoading: false
        })
    }

    toggleDeleteMode = () => {
        if (this.state.isPickingParcels) return;
        const newDeleteMode = !this.state.isDeleteMode;


        // Turn off add mode if delete mode is being turned on
        if (newDeleteMode && this.state.isAddMode) {
            this.setState({ isAddMode: false });
            this.releasePopups('add');
            if (this.addClickHandler) {
                this.addClickHandler.remove();
                this.addClickHandler = null;
            }
        }

        // Cancel any active drawing when entering delete mode
        if (newDeleteMode && this.state.isDrawing) {
            this.cancelDrawing();
        }

        if (!this.state.mapView?.view) {
            console.error('No map view available');
            return;
        }

        const view = this.state.mapView.view;

        if (newDeleteMode) {
            // ENTERING DELETE MODE

            // Update cursor
            view.container.style.cursor = 'pointer';

            // Popups off while picking areas to delete
            this.holdPopups('delete');

            // Remove any existing delete click handler
            if (this.deleteClickHandler) {
                this.deleteClickHandler.remove();
            }

            // Add dedicated click handler for delete mode with HIGH priority
            this.deleteClickHandler = view.on('click', (event: any) => {

                // Stop propagation immediately
                event.stopPropagation();

                // Call our handler
                this.handleGraphicClick(event);
            }, { priority: 100 }); // High priority to run before other handlers


        } else {
            // EXITING DELETE MODE

            // Reset cursor
            view.container.style.cursor = 'default';

            this.releasePopups('delete');

            // Remove the delete click handler
            if (this.deleteClickHandler) {
                this.deleteClickHandler.remove();
                this.deleteClickHandler = null;
            }
        }

        this.setState({
            isDeleteMode: newDeleteMode,
            currentTool: newDeleteMode ? 'delete' : ''
        });

        this.showMessage('info', newDeleteMode
            ? __t("deleteModeActiveClickOnAny")
            : __t("deleteModeDisabled"));
    }

    toggleAddMode = () => {
        if (this.state.isPickingParcels) return;
        const newAddMode = !this.state.isAddMode;


        // Turn off delete mode if add mode is being turned on
        if (newAddMode && this.state.isDeleteMode) {
            this.setState({ isDeleteMode: false });
            this.releasePopups('delete');
            if (this.deleteClickHandler) {
                this.deleteClickHandler.remove();
                this.deleteClickHandler = null;
            }
        }

        // Cancel any active drawing when entering add mode
        if (newAddMode && this.state.isDrawing) {
            this.cancelDrawing();
        }

        if (!this.state.mapView?.view) {
            console.error('No map view available');
            return;
        }

        const view = this.state.mapView.view;

        if (newAddMode) {
            // ENTERING ADD MODE

            // Update cursor
            view.container.style.cursor = 'crosshair';

            // Popups off while picking features to add
            this.holdPopups('add');

            // Remove any existing add click handler
            if (this.addClickHandler) {
                this.addClickHandler.remove();
            }

            // Add dedicated click handler for add mode with HIGH priority
            this.addClickHandler = view.on('click', (event: any) => {

                // Stop propagation immediately
                event.stopPropagation();

                // Call our handler
                this.handleAddFeatureClick(event);
            }, { priority: 100 }); // High priority to run before other handlers


        } else {
            // EXITING ADD MODE

            // Reset cursor
            view.container.style.cursor = 'default';

            this.releasePopups('add');

            // Remove the add click handler
            if (this.addClickHandler) {
                this.addClickHandler.remove();
                this.addClickHandler = null;
            }
        }

        this.setState({
            isAddMode: newAddMode,
            currentTool: newAddMode ? 'add' : ''
        });

        this.showMessage('info', newAddMode
            ? __t("addModeActiveClickOnFeatures")
            : __t("addModeDisabled"));
    }

    handleAddFeatureClick = async (event: any) => {
        if (!this.state.isAddMode || !this.state.mapView?.view) {
            return;
        }


        if (this.state.selections.length === 0) {
            this.showMessage('warning', __t("pleaseDrawASelectionAreaFirst"));
            return;
        }

        try {
            const layer = this.getCurrentActiveLayer();
            if (!layer) {
                this.showMessage('error', __t("noLayerAvailable"));
                return;
            }

            // Get the map point from the click
            const mapPoint = this.state.mapView.view.toMap({ x: event.x, y: event.y });
            if (!mapPoint) {
                return;
            }


            // Create a small buffer around the click point for tolerance
            const clickTolerance = this.state.mapView.view.resolution * 10; // 10 pixels
            let queryGeometry;

            try {
                queryGeometry = bufferGeometry(mapPoint, clickTolerance, 'meters', false) || mapPoint;
            } catch (err) {
                queryGeometry = mapPoint;
            }

            // Query the layer at this location
            const query = this.createLayerQuery(layer);
            query.geometry = queryGeometry;
            query.spatialRelationship = 'intersects';
            query.returnGeometry = true;
            query.outFields = ['*'];
            query.num = 1; // Only need the first feature

            const result = await this.runLayerQuery(layer, query);

            if (!result.features || result.features.length === 0) {
                this.showMessage('info', __t("noFeatureFoundAtThisLocation"));
                return;
            }

            const clickedFeature = result.features[0];
            const objectIdField = layer.objectIdField || 'OBJECTID';
            const clickedObjectId = clickedFeature.attributes[objectIdField];


            // Check if this feature is already in any selection
            let alreadySelected = false;
            for (const selection of this.state.selections) {
                if (selection.featureObjectIds.includes(clickedObjectId)) {
                    alreadySelected = true;
                    break;
                }
            }

            if (alreadySelected) {
                this.showMessage('info', __t("featureIsAlreadyInYourSelection"));
                return;
            }

            // Add to the most recent selection (last one in array)
            const targetSelection = this.state.selections[this.state.selections.length - 1];


            // Update the selection with the new feature
            const updatedSelection: Selection = {
                ...targetSelection,
                featureObjectIds: [...targetSelection.featureObjectIds, clickedObjectId],
                features: [...targetSelection.features, clickedFeature]
            };

            // Update selections array
            const updatedSelections = [...this.state.selections];
            updatedSelections[updatedSelections.length - 1] = updatedSelection;

            // Re-highlight every selection, the added record included
            this.highlightSelections(updatedSelections);

            // Calculate total feature count
            const totalCount = updatedSelections.reduce((sum, s) => sum + s.featureObjectIds.length, 0);

            // Update state
            this.setState({
                selections: updatedSelections,
                selectedFeatureCount: totalCount
            });

            this.showMessage('success', __t("featureAddedTotalTotalCountFeatures", { totalCount: totalCount }));
        } catch (error) {
            if (isAbortError(error)) return;
            console.error('Error in handleAddFeatureClick:', error);
            this.showMessage('error', __t("errorAddingFeaturePleaseTryAgain"));
        }
    }

    removeGraphic = (graphic: Graphic) => {
        if (!this.state.graphicsLayer) return;

        // Remove the graphic from the graphics layer
        this.state.graphicsLayer.remove(graphic);

        // Remove from selections array (legacy - not currently used)
        const updatedSelections = this.state.selections.filter(s => s.geometry !== graphic);

        // Calculate total feature count
        const totalCount = updatedSelections.reduce((sum, s) => sum + s.featureObjectIds.length, 0);

        this.setState({
            selections: updatedSelections,
            selectedFeatureCount: totalCount
        });

        this.showMessage('success', __t("selectionAreaRemoved"));
    }

    handleGraphicClick = async (event: any) => {
        if (!this.state.isDeleteMode || !this.state.mapView?.view) {
            return;
        }


        try {
            // Use hitTest to find what was clicked
            const hitTestResponse = await this.state.mapView.view.hitTest(event);

            if (hitTestResponse.results.length === 0) {
                return;
            }

            // Look for a highlighted feature
            for (const result of hitTestResponse.results) {
                if (result.type === 'graphic') {
                    const graphic = (result as GraphicHit).graphic;

                    // Check if this is a highlighted feature
                    if (graphic.attributes?.isHighlight && graphic.attributes?.originalObjectId) {
                        const clickedObjectId = graphic.attributes.originalObjectId;

                        // Find which selection contains this feature
                        const objectIdField = this.state.selectedLayer?.objectIdField || 'OBJECTID';

                        for (let i = 0; i < this.state.selections.length; i++) {
                            const selection = this.state.selections[i];

                            if (selection.featureObjectIds.includes(clickedObjectId)) {

                                // Remove this feature from the selection
                                const updatedFeatureIds = selection.featureObjectIds.filter(id => id !== clickedObjectId);
                                const updatedFeatures = selection.features.filter(f =>
                                    f.attributes[objectIdField] !== clickedObjectId
                                );


                                // If no features left, remove the entire selection
                                if (updatedFeatureIds.length === 0) {
                                    await this.removeSelectionById(selection.selectionId);
                                    return;
                                }

                                // Update the selection
                                const updatedSelection: Selection = {
                                    ...selection,
                                    featureObjectIds: updatedFeatureIds,
                                    features: updatedFeatures
                                };

                                // Update selections array
                                const updatedSelections = [...this.state.selections];
                                updatedSelections[i] = updatedSelection;

                                // Re-highlight every selection, not only the one that lost a record
                                this.highlightSelections(updatedSelections);

                                // Calculate total feature count
                                const totalCount = updatedSelections.reduce((sum, s) => sum + s.featureObjectIds.length, 0);

                                // Update state
                                this.setState({
                                    selections: updatedSelections,
                                    selectedFeatureCount: totalCount
                                });

                                this.showMessage('success', __t("featureRemovedFromSelection"));
                                return;
                            }
                        }

                        return;
                    }
                }
            }

        } catch (error) {
            console.error('Error in handleGraphicClick:', error);
        }
    }

    removeSelectionById = async (selectionId: string) => {

        // Remove ONLY graphics with this specific selectionId
        if (this.state.graphicsLayer) {
            const graphicsToRemove = this.state.graphicsLayer.graphics.filter((g: Graphic) =>
                g.attributes?.selectionId === selectionId
            );
            graphicsToRemove.forEach((g: Graphic) => {
                this.state.graphicsLayer.remove(g);
            });
        }

        if (this.sketchLayer) {
            const graphicsToRemove = this.sketchLayer.graphics.filter((g: Graphic) =>
                g.attributes?.selectionId === selectionId
            );
            graphicsToRemove.forEach((g: Graphic) => {
                this.sketchLayer.remove(g);
            });
        }

        // Remove the selection from selections array
        const updatedSelections = this.state.selections.filter(s => s.selectionId !== selectionId);


        // Update state
        this.setState({ selections: updatedSelections });

        // Re-highlight the records of every remaining selection (none left: nothing is drawn)
        this.highlightSelections(updatedSelections);

        // Calculate total feature count
        const totalCount = updatedSelections.reduce((sum, s) => sum + s.featureObjectIds.length, 0);
        this.setState({ selectedFeatureCount: totalCount });

        this.showMessage('success', __t("selectionAreaRemoved"));
    }

    // Helper to compare if two geometries are the same
    areGeometriesEqual = (geom1: any, geom2: any): boolean => {
        if (!geom1 || !geom2) return false;
        if (geom1.type !== geom2.type) return false;

        // Same reference = definitely equal
        if (geom1 === geom2) return true;

        try {
            // First try the equals operator
            return geometriesEqual(geom1, geom2);
        } catch (e) {
            // If that fails, try JSON comparison
            try {
                const json1 = JSON.stringify(geom1.toJSON());
                const json2 = JSON.stringify(geom2.toJSON());
                return json1 === json2;
            } catch (e2) {
                // Last resort: compare basic properties
                try {
                    if (geom1.type === 'point' && geom2.type === 'point') {
                        return Math.abs(geom1.x - geom2.x) < 0.0001 && Math.abs(geom1.y - geom2.y) < 0.0001;
                    } else if (geom1.type === 'polygon' && geom2.type === 'polygon') {
                        // Compare ring count and first few coordinates
                        const rings1 = geom1.rings;
                        const rings2 = geom2.rings;
                        if (rings1?.length !== rings2?.length) return false;
                        if (rings1?.length > 0 && rings2?.length > 0) {
                            const firstRing1 = rings1[0];
                            const firstRing2 = rings2[0];
                            if (firstRing1?.length !== firstRing2?.length) return false;
                            // Compare first point
                            if (firstRing1?.length > 0 && firstRing2?.length > 0) {
                                return Math.abs(firstRing1[0][0] - firstRing2[0][0]) < 0.0001 &&
                                    Math.abs(firstRing1[0][1] - firstRing2[0][1]) < 0.0001;
                            }
                        }
                    } else if (geom1.type === 'polyline' && geom2.type === 'polyline') {
                        const paths1 = geom1.paths;
                        const paths2 = geom2.paths;
                        if (paths1?.length !== paths2?.length) return false;
                        if (paths1?.length > 0 && paths2?.length > 0) {
                            const firstPath1 = paths1[0];
                            const firstPath2 = paths2[0];
                            if (firstPath1?.length !== firstPath2?.length) return false;
                            if (firstPath1?.length > 0 && firstPath2?.length > 0) {
                                return Math.abs(firstPath1[0][0] - firstPath2[0][0]) < 0.0001 &&
                                    Math.abs(firstPath1[0][1] - firstPath2[0][1]) < 0.0001;
                            }
                        }
                    }
                } catch (e3) {
                    console.error('Error in geometry comparison fallback:', e3);
                }
            }
        }

        return false;
    }

    doesGraphicContainPoint = (graphic: Graphic, point: Point): boolean => {
        if (!graphic.geometry || !point) return false;

        try {
            const geomType = graphic.geometry.type;

            if (geomType === 'point') {
                // For point geometries, check if click is within a reasonable distance
                const distance = planarDistance(point, graphic.geometry, 'meters');
                // Use a more generous tolerance - about 20-30 pixels worth at typical scales
                const pixelTolerance = 25;
                const tolerance = this.state.mapView?.view?.resolution
                    ? this.state.mapView.view.resolution * pixelTolerance
                    : 50; // fallback tolerance in meters
                return distance < tolerance;
            }
            else if (geomType === 'polyline') {
                // For polylines, check if click is near the line
                const distance = planarDistance(point, graphic.geometry, 'meters');
                const pixelTolerance = 25;
                const tolerance = this.state.mapView?.view?.resolution
                    ? this.state.mapView.view.resolution * pixelTolerance
                    : 50;
                return distance < tolerance;
            }
            else if (geomType === 'polygon') {
                // For polygons, check if point is contained within or very close to the polygon
                const contained = geometryContains(graphic.geometry, point);
                if (contained) return true;

                // Also check if near the boundary
                const distance = planarDistance(point, graphic.geometry, 'meters');
                const pixelTolerance = 25;
                const tolerance = this.state.mapView?.view?.resolution
                    ? this.state.mapView.view.resolution * pixelTolerance
                    : 50;
                return distance < tolerance;
            }
        } catch (error) {
            console.error('Error checking graphic contains point:', error);
        }
        return false;
    }

    toggleLayerVisibility = () => {
        if (this.state.selectedLayer) {
            const newVisibility = !this.state.selectedLayer.visible;
            this.state.selectedLayer.visible = newVisibility;
            this.showMessage('info', __t("layerVisibilityValue", { value: newVisibility ? __t('on') : __t('off') }));
        }
    }

    onLabelTypeChange = (newLabelType: 'physical' | 'owner') => {

        // Clear any existing selection when switching address types
        if (this.state.selections.length > 0 || this.state.isDrawing) {
            if (this.props.config?.enableParcelSearch && !this.state.isDrawing) this.clearParcelMailingResults();
            else this.clearSelection();
        }

        // Update the label type
        this.setState({ labelType: newLabelType });

        // Show a brief message to indicate the switch and clearing
        this.showMessage('info', __t("switchedToValuePreviousSelectionCleared", { value: newLabelType === 'owner' ? __t("ownerAddress") : __t("physicalMailingAddress") }));
    }

    getCurrentActiveLayer = () => {
        // Use the CORRECT layer based on address type (no more swapping)
        if (this.state.labelType === 'owner') {
            return this.state.ownerLayer || this.state.selectedLayer;
        } else {
            return this.state.selectedLayer;
        }
    }

    // ----- Address search (geocoder) -----

    private getGeocodeBaseUrl = (): string | null => {
        const raw = (this.props.config as any)?.geocodeUrl;
        if (!raw || typeof raw !== 'string') return null;
        const trimmed = raw.trim();
        if (!trimmed) return null;
        return trimmed.replace(/\/+$/, '');
    }

    handleAddressSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        this.setState({ addressSearchText: value, addressSuggestionsOpen: true, addressSearchError: null });

        // Clear any previously pending request/debounce
        if (this.suggestDebounceTimer !== null) {
            window.clearTimeout(this.suggestDebounceTimer);
            this.suggestDebounceTimer = null;
        }

        const trimmed = value.trim();
        if (trimmed.length < 2) {
            this.setState({ addressSuggestions: [], addressSearchLoading: false });
            return;
        }

        // Debounce so we don't fire on every keystroke
        this.suggestDebounceTimer = window.setTimeout(() => {
            this.fetchAddressSuggestions(trimmed);
        }, 250);
    }

    /**
     * Low-level GET against the geocoder using XMLHttpRequest.
     *
     * We deliberately avoid the global fetch(). The host Experience Builder
     * deployment overrides window.fetch / self.fetch with a CDN cache shim that
     * prepends its own path to every requested URL, e.g. it turns
     *   https://gis.example.org/arcgis/.../GeocodeServer/suggest
     * into
     *   https://gis.example.org/MapApp/cdn/17/9https://gis.example.org/arcgis/.../suggest
     * which the server rejects with HTTP 400 Bad Request. XMLHttpRequest is not
     * touched by that shim, which is also why the stock JSAPI Search widget works.
     *
     * A secured address service gets the signed-in user's token (geocodeToken). The token goes
     * in a POST form body, never in the address, where it would end up in browser history and
     * server logs. Public services are asked with a plain GET as before.
     *
     * Resolves with the parsed JSON body. Rejects with an Error named
     * 'AbortError' when the optional signal aborts, so callers can ignore it.
     */
    private geocodeGet = async (url: string, params: Record<string, string>, signal?: AbortSignal): Promise<any> => {
        const token = await this.geocodeToken(url);
        return this.geocodeXhr(url, token ? { ...params, token } : params, !!token, signal);
    }

    /**
     * The signed-in user's token for the address service, or '' for a public service.
     * Experience Builder's session covers its portal and the servers federated with it.
     * SessionManager is read lazily, as in the settings panel: a named import of something a
     * build does not export would fail the whole widget (WIDGETHANDOFF Section 2).
     */
    private geocodeToken = async (url: string): Promise<string> => {
        try {
            const core: any = require('jimu-core');
            const session: any = core?.SessionManager?.getInstance?.()?.getSessionByUrl?.(url);
            if (!session) return '';
            const token = typeof session.getToken === 'function' ? await session.getToken(url) : session.token;
            return typeof token === 'string' ? token : '';
        } catch (error) {
            // No session for this service: ask it without a token
            return '';
        }
    }

    private geocodeXhr = (url: string, params: Record<string, string>, post: boolean, signal?: AbortSignal): Promise<any> => {
        return new Promise((resolve, reject) => {
            const qs = Object.keys(params)
                .map(k => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
                .join('&');

            const makeAbortError = (): Error => {
                const e = new Error('Aborted');
                e.name = 'AbortError';
                return e;
            };

            if (signal?.aborted) {
                reject(makeAbortError());
                return;
            }

            const xhr = new XMLHttpRequest();
            xhr.open(post ? 'POST' : 'GET', post ? url : `${url}?${qs}`, true);
            if (post) xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
            xhr.responseType = 'json';

            const onAbort = () => xhr.abort();
            if (signal) {
                signal.addEventListener('abort', onAbort, { once: true });
            }
            const cleanup = () => {
                if (signal) signal.removeEventListener('abort', onAbort);
            };

            xhr.onload = () => {
                cleanup();
                if (xhr.status >= 200 && xhr.status < 300) {
                    // responseType 'json' yields a parsed object in modern browsers;
                    // fall back to manual parse if the environment handed back text.
                    let data: any = xhr.response;
                    if (typeof data === 'string') {
                        try { data = JSON.parse(data); } catch (_) { data = null; }
                    }
                    resolve(data);
                } else {
                    reject(new Error(__t("geocoderHttpStatus", { status: xhr.status })));
                }
            };
            xhr.onerror = () => { cleanup(); reject(new Error(__t("geocoderNetworkError"))); };
            xhr.onabort = () => { cleanup(); reject(makeAbortError()); };

            xhr.send(post ? qs : null);
        });
    }

    fetchAddressSuggestions = async (text: string) => {
        const baseUrl = this.getGeocodeBaseUrl();
        if (!baseUrl) return;

        // Cancel any prior in-flight request
        if (this.suggestAbortController) {
            this.suggestAbortController.abort();
        }
        const controller = new AbortController();
        this.suggestAbortController = controller;

        this.setState({ addressSearchLoading: true, addressSearchError: null });

        // Build the /suggest query. Use the map view center as the proximity-bias
        // `location` (a single point, the same shape the official Search widget uses).
        const params: Record<string, string> = { f: 'json', text, maxSuggestions: '6' };
        const center = this.state.mapView?.view?.center;
        // Number.isFinite (not typeof === 'number'): NaN is typeof number, and a
        // NaN center serializes to {"x":null} which the geocoder rejects.
        if (center && Number.isFinite(center.x) && Number.isFinite(center.y)) {
            const wkid = center.spatialReference?.wkid;
            params.location = JSON.stringify(wkid
                ? { x: center.x, y: center.y, spatialReference: { wkid } }
                : { x: center.x, y: center.y }
            );
        }

        try {
            // NOTE: this uses geocodeGet (XMLHttpRequest), NOT the global fetch().
            // The host EXB deployment overrides window.fetch/self.fetch with a CDN
            // cache shim that concatenates its own path onto every URL, e.g.
            // https://gis.example.org/MapApp/cdn/17/9<absolute-url>,
            // corrupting our absolute geocode URL into a 400 Bad Request. XHR is not
            // intercepted by that shim, which is why the stock JSAPI Search widget works.
            const data = await this.geocodeGet(`${baseUrl}/suggest`, params, controller.signal);
            if (data?.error) {
                throw new Error(data.error.message || __t("geocoderErrorCode", { code: data.error.code || '' }));
            }

            // Bail if a newer request has superseded us
            if (this.suggestAbortController !== controller) return;

            const list = Array.isArray(data?.suggestions)
                ? data.suggestions
                    .filter((s: any) => s && typeof s.text === 'string')
                    .map((s: any) => ({ text: s.text, magicKey: s.magicKey || '' }))
                : [];

            this.setState({ addressSuggestions: list, addressSearchLoading: false });
        } catch (err: any) {
            if (err?.name === 'AbortError') return;
            if (this.suggestAbortController !== controller) return;
            // eslint-disable-next-line no-console
            console.error('[mailing-labels] /suggest failed:', err);
            this.setState({
                addressSuggestions: [],
                addressSearchLoading: false,
                addressSearchError: __tc(err?.message, "addressLookupFailed")
            });
        }
    }

    pickAddressSuggestion = async (suggestion: { text: string, magicKey: string }) => {
        const baseUrl = this.getGeocodeBaseUrl();
        const view = this.state.mapView?.view;
        if (!baseUrl || !view) return;
        // Stops when the selection is cleared, the widget closes or the map changes
        const signal = this.work.signal;

        this.setState({
            addressSearchText: suggestion.text,
            addressSuggestions: [],
            addressSuggestionsOpen: false,
            addressSearchLoading: true,
            addressSearchError: null
        });

        // /findAddressCandidates. Prefer magicKey when the suggest call returned
        // one (better accuracy / more tightly bound to the suggestion); fall back
        // to SingleLine otherwise.
        const params: Record<string, string> = { f: 'json', maxLocations: '1', outFields: 'Match_addr' };
        if (suggestion.magicKey) {
            params.magicKey = suggestion.magicKey;
            // Some locators require both magicKey and SingleLine; passing both is harmless.
            params.SingleLine = suggestion.text;
        } else {
            params.SingleLine = suggestion.text;
        }

        try {
            // geocodeGet (XMLHttpRequest), NOT the global fetch(): see the note in
            // fetchAddressSuggestions: the host app's fetch shim corrupts absolute URLs.
            const data = await this.geocodeGet(`${baseUrl}/findAddressCandidates`, params, signal);
            if (data?.error) {
                throw new Error(data.error.message || __t("geocoderErrorCode", { code: data.error.code || '' }));
            }

            const candidate = Array.isArray(data?.candidates) ? data.candidates[0] : null;
            if (!candidate?.location) {
                this.setState({ addressSearchLoading: false });
                this.showMessage('warning', __t("noLocationReturnedForThatAddress"));
                return;
            }

            const sr = data?.spatialReference?.wkid || 4326;
            const point = new Point({
                x: candidate.location.x,
                y: candidate.location.y,
                spatialReference: { wkid: sr }
            });

            this.removeAddressSearchMarker();
            const marker = new Graphic({
                geometry: point,
                symbol: {
                    type: 'simple-marker',
                    style: 'circle',
                    color: [220, 53, 69, 0.85],
                    size: 12,
                    outline: { color: [255, 255, 255, 1], width: 2 }
                } as any,
                attributes: { isAddressSearchMarker: true }
            });
            if (this.sketchLayer) {
                this.sketchLayer.add(marker);
            }
            this.addressSearchMarker = marker;

            try {
                await view.goTo({ target: point, zoom: Math.max(view.zoom ?? 0, 17) }, { duration: 600, signal });
            } catch (_) {
                // Pan during the animation can reject: harmless
            }
            if (signal.aborted) {
                this.setState({ addressSearchLoading: false });
                return;
            }

            this.setState({
                searchedAddress: { point, label: candidate.address || suggestion.text },
                addressSearchLoading: false
            });
        } catch (err: any) {
            if (isAbortError(err)) {
                this.setState({ addressSearchLoading: false });
                return;
            }
            // eslint-disable-next-line no-console
            console.error('[mailing-labels] /findAddressCandidates failed:', err);
            this.setState({
                addressSearchLoading: false,
                addressSearchError: __tc(err?.message, "couldNotResolveThatAddress")
            });
        }
    }

    selectFeaturesAtSearchedAddress = async () => {
        const searched = this.state.searchedAddress;
        const layer = this.getCurrentActiveLayer();
        const view = this.state.mapView?.view;

        if (!searched || !layer || !view) {
            this.showMessage('warning', __t("searchForAnAddressFirst"));
            return;
        }

        this.beacon?.action('search');

        const { bufferDistance, bufferUnit } = this.state;

        // Only buffer when the user has explicitly set a distance. A "be safe"
        // fallback (e.g. 25 ft) is too large on tight urban parcels: it spills
        // across boundaries and pulls in neighbors. The raw point will land
        // inside exactly one parcel for normal address-on-parcel data.
        let queryGeometry: any = searched.point;
        if (bufferDistance > 0) {
            try {
                const isGeographic = view.spatialReference?.isWGS84 || view.spatialReference?.isWebMercator;
                if (isGeographic) await loadGeometryOperators();
                let bufferResult = bufferGeometry(searched.point, bufferDistance, bufferUnit, isGeographic);
                if (Array.isArray(bufferResult)) bufferResult = bufferResult[0];
                if (bufferResult) queryGeometry = bufferResult;
            } catch (_) {
                // Buffer failed; fall through with the raw point geometry
            }
        }

        try {
            const query = this.createLayerQuery(layer);
            query.geometry = queryGeometry;
            // 'intersects' is the safe, broadly-supported relationship and is
            // what the multipoint click flow uses. With a raw point it returns
            // the one parcel containing the point; with a user buffer it
            // returns parcels touching the buffered area.
            query.spatialRelationship = 'intersects';
            query.returnGeometry = true;
            query.outFields = ['*'];

            const result = await this.runLayerQuery(layer, query);
            const features = result?.features || [];

            if (!features.length) {
                this.showMessage('warning', bufferDistance > 0
                    ? __t("noFeaturesAtThatAddressTry")
                    : __t("noFeaturesAtThatAddress"));
                return;
            }

            await this.highlightSelectedFeatures(features);

            const objectIdField = layer.objectIdField || 'OBJECTID';
            const selection: Selection = {
                selectionId: `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                geometry: queryGeometry,
                featureObjectIds: features.map((f: any) => f.attributes[objectIdField]),
                features
            };

            // Replace existing selections to keep semantics consistent with other tools
            this.setState({
                selections: [selection],
                selectedFeatureCount: features.length
            });

            // Peek at the features against the active field mappings so we can warn
            // up-front if a parcel was found but its mailing fields are blank
            // (typical for confidential / unmapped owner records). Otherwise the
            // user only finds out at export time, which feels misleading.
            const { selectedFields, ownerFields } = this.props.config || {};
            const activeFields = this.state.labelType === 'owner' ? ownerFields : selectedFields;
            let withMailing = features.length;
            if (activeFields) {
                withMailing = this.filterEmptyRecords(features, activeFields).length;
            }
            const missing = features.length - withMailing;

            if (missing === features.length) {
                // Found a parcel but it has no mailing data
                this.showMessage('warning', features.length === 1
                    ? __t("selectedLabelButNoMailingData", { label: searched.label })
                    : __t("selectedLengthFeatureSAtLabel", { length: features.length, label: searched.label })
                );
            } else if (missing > 0) {
                // Some mixed
                this.showMessage('info',
                    __t("withMailingOfLengthSelectedFeatureS", { withMailing: withMailing, length: features.length, missing: missing })
                );
            } else {
                this.showMessage('success', __t("lengthFeatureSSelectedAtLabel", { length: features.length, label: searched.label }));
            }
        } catch (err: any) {
            if (isAbortError(err)) return;
            this.beacon?.error(err, 'search');
            this.showMessage('error', __t("failedToQueryFeaturesAtThat"));
        }
    }

    private removeAddressSearchMarker = () => {
        if (this.addressSearchMarker && this.sketchLayer) {
            try { this.sketchLayer.remove(this.addressSearchMarker); } catch (_) { /* noop */ }
        }
        this.addressSearchMarker = null;
    }

    clearAddressSearch = () => {
        this.removeAddressSearchMarker();
        if (this.suggestAbortController) {
            this.suggestAbortController.abort();
            this.suggestAbortController = null;
        }
        if (this.suggestDebounceTimer !== null) {
            window.clearTimeout(this.suggestDebounceTimer);
            this.suggestDebounceTimer = null;
        }
        this.setState({
            addressSearchText: '',
            addressSuggestions: [],
            addressSuggestionsOpen: false,
            addressSearchLoading: false,
            addressSearchError: null,
            searchedAddress: null
        });
    }

    generateLabels = async () => {
        const currentLayer = this.getCurrentActiveLayer();

        if (!currentLayer) {
            this.showMessage('error', __t("noLayerSelectedForCurrentAddress"))
            return
        }

        if (this.state.selections.length === 0) {  // Changed from selectedGeometries
            this.showConfirmDialog(
                __t("generateForAllConfirm"),
                () => this.executeGenerateLabels()
            )
            return
        }

        this.executeGenerateLabels()
    }

    executeGenerateLabels = async () => {
        this.setState({ isGenerating: true })

        try {
            const { selectedFields, ownerFields } = this.props.config || {}
            const currentLayer = this.getCurrentActiveLayer();

            if (!currentLayer) {
                this.showMessage('error', __t("noLayerAvailableForCurrentAddress"))
                return
            }

            // Use the CORRECT field mappings (remove the temporary swap)
            const fieldsToUse = this.state.labelType === 'owner' ? ownerFields : selectedFields;

            if (!fieldsToUse) {
                this.showMessage('error', __t("noValueFieldsConfigured", { value: this.state.labelType === 'owner' ? __t('owner') : __t('physicalAddress') }))
                return
            }

            // ... rest of the method remains the same
            let features = []

            if (this.state.selections.length > 0) {
                // Get all features from all selections (already stored!)
                features = this.state.selections.flatMap(selection => selection.features);

                // Deduplicate by OBJECTID
                if (features.length > 0) {
                    const uniqueFeatures = features.filter((feature, index, self) =>
                        index === self.findIndex(f =>
                            f.attributes[currentLayer.objectIdField] ===
                            feature.attributes[currentLayer.objectIdField]
                        )
                    )
                    features = uniqueFeatures
                }

                // Leave out records removed in the Review list
                const beforeReview = features.length
                features = this.applyReviewExclusions(features)
                if (beforeReview > 0 && features.length === 0) {
                    this.showMessage('warning', __t("reviewAllRemoved"))
                    return
                }
            } else {
                try {
                    features = await this.queryAllFeaturesWithPagination(undefined, currentLayer)
                } catch (allFeaturesError) {
                    if (isAbortError(allFeaturesError)) return
                    this.showMessage('error', __t("unableToRetrieveFeaturesFromThe"))
                    return
                }
            }

            if (features.length === 0) {
                this.showMessage('warning', __t("noFeaturesFoundInSelectionThe"))
                return
            }

            // Filter empty records if enabled
            let outputFeatures = features
            if (this.state.removeEmptyRecords) {
                outputFeatures = this.filterEmptyRecords(features, fieldsToUse)
                const removed = features.length - outputFeatures.length
                if (removed > 0) {
                    this.showMessage('info', __t("removedRemovedEmptyRecordSFrom", { removed: removed, length: features.length }))
                }
                if (outputFeatures.length === 0) {
                    // Distinguish "nothing was selected" from "selected, but no mailing data"
                    this.showMessage('warning',
                        features.length === 1
                            ? __t("theSelectedFeatureHasNoMailing")
                            : __t("lengthFeatureSSelectedButNone", { length: features.length })
                    )
                    return
                }
            }

            // Remove duplicate labels if enabled
            if (this.state.removeDuplicates) {
                const beforeDedup = outputFeatures.length
                outputFeatures = this.filterDuplicateRecords(outputFeatures, fieldsToUse)
                const dupsRemoved = beforeDedup - outputFeatures.length
                if (dupsRemoved > 0) {
                    this.showMessage('info', __t("removedDupsRemovedDuplicateLabelSFrom", { dupsRemoved: dupsRemoved, beforeDedup: beforeDedup }))
                }
            }

            // Apply sort if selected (e.g. zip-sort for USPS bulk mail)
            outputFeatures = this.sortFeatures(outputFeatures, fieldsToUse, this.state.sortBy)

            // Generate CSV with appropriate field handling
            this.generateCSV(outputFeatures, fieldsToUse)

        } catch (error) {
            this.showMessage('error', __t("errorGeneratingMailingLabelsThisMay"))
        } finally {
            this.setState({ isGenerating: false })
        }
    }

    executeGeneratePDFLabels = async (mode: 'download' | 'print' = 'download') => {
        this.setState({ isGenerating: true });

        try {
            const { selectedFields, ownerFields } = this.props.config || {}

            // Use the CORRECT field mappings (remove the temporary swap)
            const fieldsToUse = this.state.labelType === 'owner' ? ownerFields : selectedFields;

            if (!fieldsToUse) {
                this.showMessage('error', __t("noValueFieldsConfigured", { value: this.state.labelType === 'owner' ? __t('owner') : __t('physicalAddress') }))
                return
            }

            let features = [];

            if (this.state.selections.length > 0) {
                // Get all features from all selections (already stored!)
                features = this.state.selections.flatMap(selection => selection.features);

                if (features.length > 0) {
                    const uniqueFeatures = features.filter((feature, index, self) =>
                        index === self.findIndex(f =>
                            f.attributes[this.state.selectedLayer.objectIdField] ===
                            feature.attributes[this.state.selectedLayer.objectIdField]
                        )
                    );
                    features = uniqueFeatures;
                }

                // Leave out records removed in the Review list
                const beforeReview = features.length;
                features = this.applyReviewExclusions(features);
                if (beforeReview > 0 && features.length === 0) {
                    this.showMessage('warning', __t("reviewAllRemoved"));
                    return;
                }
            } else {
                try {
                    features = await this.queryAllFeaturesWithPagination()
                } catch (allFeaturesError) {
                    if (isAbortError(allFeaturesError)) return;
                    this.showMessage('error', __t("unableToRetrieveFeaturesFromThe"));
                    return;
                }
            }

            if (features.length === 0) {
                this.showMessage('warning', __t("noFeaturesFoundInSelection"));
                return;
            }

            // Filter empty records if enabled
            if (this.state.removeEmptyRecords) {
                const beforeCount = features.length
                features = this.filterEmptyRecords(features, fieldsToUse)
                const removed = beforeCount - features.length
                if (removed > 0) {
                    this.showMessage('info', __t("removedRemovedEmptyRecordSFrom2", { removed: removed, beforeCount: beforeCount }))
                }
                if (features.length === 0) {
                    // Distinguish "nothing was selected" from "selected, but no mailing data"
                    this.showMessage('warning',
                        beforeCount === 1
                            ? __t("theSelectedFeatureHasNoMailing2")
                            : __t("beforeCountFeatureSSelectedButNone", { beforeCount: beforeCount })
                    )
                    return
                }
            }

            // Remove duplicate labels if enabled
            if (this.state.removeDuplicates) {
                const beforeDedup = features.length
                features = this.filterDuplicateRecords(features, fieldsToUse)
                const dupsRemoved = beforeDedup - features.length
                if (dupsRemoved > 0) {
                    this.showMessage('info', __t("removedDupsRemovedDuplicateLabelSFrom", { dupsRemoved: dupsRemoved, beforeDedup: beforeDedup }))
                }
            }

            // Apply sort if selected (e.g. zip-sort for USPS bulk mail)
            features = this.sortFeatures(features, fieldsToUse, this.state.sortBy)

            // Generate PDF with appropriate field handling
            await this.generatePDF(features, fieldsToUse, mode);

        } catch (error) {
            this.showMessage('error', __t("pdfGenerationFailedPleaseTryCsv"));
        } finally {
            this.setState({ isGenerating: false });
        }
    };

    /** Convenience wrapper bound to the print button */
    executePrintPDFLabels = () => this.executeGeneratePDFLabels('print');

    queryAllFeaturesWithPagination = async (geometry?: any, layer?: any): Promise<any[]> => {
        const targetLayer = layer || this.getCurrentActiveLayer();

        if (!targetLayer) {
            throw new Error('No layer available for query');
        }

        const maxFeatures = 2000;
        const pageSize = 500;
        let allFeatures = [];
        let start = 0;
        let hasMoreFeatures = true;
        let queryCount = 0;

        this.showMessage('info', __t("startingPaginatedQueryTargetMaxFeaturesRecords", { maxFeatures: maxFeatures }));

        while (hasMoreFeatures && allFeatures.length < maxFeatures && queryCount < 10) {
            queryCount++;
            try {
                const query = this.createLayerQuery(targetLayer);
                query.outFields = ['*'];
                query.returnGeometry = false;
                query.start = start;
                query.num = Math.min(pageSize, maxFeatures - allFeatures.length);

                if (geometry) {
                    query.geometry = geometry;
                    query.spatialRelationship = 'intersects';
                }

                this.showMessage('info', __t("queryQueryCountRequestingNumRecordsStarting", { queryCount: queryCount, num: query.num, start: start }));

                const result = await targetLayer.queryFeatures(query, this.workOptions());

                this.showMessage('info', __t("queryQueryCountReceivedValueRecordsExceededTransferLimit", { queryCount: queryCount, value: result.features?.length || 0, exceededTransferLimit: result.exceededTransferLimit }));

                if (result.features && result.features.length > 0) {
                    allFeatures.push(...result.features);
                    start += result.features.length;

                    if (result.features.length < pageSize || !result.exceededTransferLimit) {
                        hasMoreFeatures = false;
                        this.showMessage('info', __t("queryCompleteNoMoreFeaturesAvailable"));
                    }
                } else {
                    hasMoreFeatures = false;
                    this.showMessage('info', __t("queryReturnedNoFeaturesStoppingPagination"));
                }

                if (start > maxFeatures * 2) {
                    this.showMessage('warning', __t("safetyLimitReachedStoppingPagination"));
                    break;
                }
            } catch (error: any) {
                if (isAbortError(error)) throw error;
                this.showMessage('error', __t("queryQueryCountFailedMessage", { queryCount: queryCount, message: error.message }));

                if (start === 0) {
                    try {
                        this.showMessage('info', __t("tryingFallbackQueryWithoutPagination"));
                        const simpleQuery = this.createLayerQuery(targetLayer);
                        simpleQuery.outFields = ['*'];
                        simpleQuery.returnGeometry = false;
                        simpleQuery.num = maxFeatures;

                        if (geometry) {
                            simpleQuery.geometry = geometry;
                            simpleQuery.spatialRelationship = 'intersects';
                        }

                        const fallbackResult = await targetLayer.queryFeatures(simpleQuery, this.workOptions());
                        this.showMessage('info', __t("fallbackQueryReturnedValueRecords", { value: fallbackResult.features?.length || 0 }));
                        return fallbackResult.features || [];
                    } catch (fallbackError: any) {
                        if (isAbortError(fallbackError)) throw fallbackError;
                        this.showMessage('error', __t("fallbackQueryAlsoFailedMessage", { message: fallbackError.message }));
                        throw fallbackError;
                    }
                } else {
                    break;
                }
            }
        }

        const finalCount = allFeatures.slice(0, maxFeatures).length;
        this.showMessage('success', __t("paginationCompleteTotalFeaturesCollectedFinalCount", { finalCount: finalCount }));
        return allFeatures.slice(0, maxFeatures);
    }

    generatePDF = async (features: any[], selectedFields: any, mode: 'download' | 'print' = 'download') => {
        if (!selectedFields) {
            this.showMessage('error', __t("noMailingFieldsConfigured"));
            return;
        }

        this.beacon?.action(mode === 'print' ? 'print' : 'export-pdf');

        try {
            const verb = mode === 'print' ? __t('printing') : __t('downloading');
            this.showMessage('info', __t("pdfGenerationProcessingLengthFeaturesFor", { length: features.length, verb: verb }));

            const pdfGenerator = new SimplePDFGenerator();

            pdfGenerator.generateLabelsPDF(
                features,
                selectedFields,
                this.state.labelFormat,
                this.state.fontSize,
                this.state.startPosition,
                mode,
                (this.props.config as any)?.wrapLongLines === true
            );

            const successMsg = mode === 'print'
                ? __t("sentLengthLabelSToYour", { length: features.length })
                : __t("generatedMailingLabelsPdfWithLength", { length: features.length });
            this.showMessage('success', successMsg);

        } catch (error: any) {
            this.beacon?.error(error, 'export-pdf');
            this.showMessage('error', __t("pdfGenerationFailedMessage", { message: error.message }));
        }
    };

    formatAddressLines = (attributes: any, selectedFields: any) => {
        const lines = []

        const name = this.getNameValue(attributes, selectedFields)
        if (name) lines.push(name)

        const addr1 = this.getFieldValue(attributes, selectedFields.address1)
        if (addr1) lines.push(addr1)

        const addr2 = this.getFieldValue(attributes, selectedFields.address2)
        if (addr2) lines.push(addr2)

        const city = this.getFieldValue(attributes, selectedFields.city)
        const state = this.getFieldValue(attributes, selectedFields.state)
        const zip = this.getFieldValue(attributes, selectedFields.zip)

        let cityStateZip = ''
        if (city) cityStateZip += city
        if (state) {
            if (cityStateZip) cityStateZip += ', '
            cityStateZip += state
        }
        if (zip) {
            if (cityStateZip) cityStateZip += ' '
            cityStateZip += zip
        }

        if (cityStateZip) lines.push(cityStateZip)

        return lines.filter(line => line.trim()).slice(0, 4)
    }

    /**
     * Filter out features where all address fields are empty/blank
     * A record is considered empty if address1, city, state, and zip are all empty
     */
    filterEmptyRecords = (features: any[], selectedFields: any): any[] => {
        return features.filter(feature => {
            const attrs = feature.attributes
            const name = this.getNameValue(attrs, selectedFields)
            const addr1 = this.getFieldValue(attrs, selectedFields.address1)
            const city = this.getFieldValue(attrs, selectedFields.city)
            const state = this.getFieldValue(attrs, selectedFields.state)
            const zip = this.getFieldValue(attrs, selectedFields.zip)

            // Keep the record if at least address1 OR (city/state/zip combo) has content
            const hasAddress = addr1 && addr1.toString().trim()
            const hasCityStateZip = (city && city.toString().trim()) ||
                (state && state.toString().trim()) ||
                (zip && zip.toString().trim())

            return hasAddress || hasCityStateZip
        })
    }

    /**
     * Remove duplicate records where the resulting mailing label would be 100% identical.
     * Builds a normalized label string from all mapped fields and deduplicates on that key.
     */
    filterDuplicateRecords = (features: any[], selectedFields: any): any[] => {
        const seen = new Set<string>()
        return features.filter(feature => {
            const attrs = feature.attributes
            const parts = [
                (this.getNameValue(attrs, selectedFields) || '').toString().trim().toUpperCase(),
                (this.getFieldValue(attrs, selectedFields.address1) || '').toString().trim().toUpperCase(),
                (this.getFieldValue(attrs, selectedFields.address2) || '').toString().trim().toUpperCase(),
                (this.getFieldValue(attrs, selectedFields.city) || '').toString().trim().toUpperCase(),
                (this.getFieldValue(attrs, selectedFields.state) || '').toString().trim().toUpperCase(),
                (this.getFieldValue(attrs, selectedFields.zip) || '').toString().trim().toUpperCase()
            ]
            const key = parts.join('|')
            if (seen.has(key)) {
                return false
            }
            seen.add(key)
            return true
        })
    }

    /**
     * Sort features by a chosen address field. Mutates a copy, returns it.
     * Sorts are stable (Array.prototype.sort is stable in modern JS engines).
     * For 'zip', sorts as strings so leading-zero zips like "01234" group correctly.
     */
    sortFeatures = (features: any[], selectedFields: any, sortBy: 'none' | 'name' | 'city' | 'state' | 'zip'): any[] => {
        if (sortBy === 'none' || !features || features.length < 2) return features;

        const keyFor = (f: any): string => {
            const attrs = f.attributes || {};
            switch (sortBy) {
                // Split names sort by last name, then first name
                case 'name': return recipientSortKey(attrs, selectedFields).toUpperCase();
                case 'city': return (this.getFieldValue(attrs, selectedFields.city) || '').toString().trim().toUpperCase();
                case 'state': return (this.getFieldValue(attrs, selectedFields.state) || '').toString().trim().toUpperCase();
                case 'zip': return (this.getFieldValue(attrs, selectedFields.zip) || '').toString().trim();
                default: return '';
            }
        };

        // Decorate-sort-undecorate so we don't recompute the key per comparison
        return features
            .map((f, i) => ({ f, i, k: keyFor(f) }))
            .sort((a, b) => {
                if (a.k === b.k) return a.i - b.i;       // stable tiebreak
                if (a.k === '') return 1;                 // empty keys to the end
                if (b.k === '') return -1;
                return a.k < b.k ? -1 : 1;
            })
            .map(x => x.f);
    }

    generateCSV = (features: any[], selectedFields: any) => {
        if (!selectedFields) {
            this.showMessage('error', __t("noMailingFieldsConfigured"));
            return;
        }

        this.beacon?.action('export-csv');

        // Column headings: the defaults, or the names the app builder gave the address parts
        const headers = csvHeaders(this.props.config);
        const csvContent = [headers.join(',')];

        features.forEach(feature => {
            const attrs = feature.attributes;
            const row = [
                this.getNameValue(attrs, selectedFields),
                this.getFieldValue(attrs, selectedFields.address1),
                this.getFieldValue(attrs, selectedFields.address2),
                this.getFieldValue(attrs, selectedFields.city),
                this.getFieldValue(attrs, selectedFields.state),
                this.getFieldValue(attrs, selectedFields.zip)
            ];

            const csvRow = row.map(value => `"${(value || '').toString().replace(/"/g, '""')}"`);
            csvContent.push(csvRow.join(','));
        });

        const csvString = csvContent.join('\n');
        const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);

        const filename = this.getUniqueFilename('mailing_labels', '.csv');

        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        this.showMessage('success', __t("generatedFilenameWithLengthMailingLabels", { filename: filename, length: features.length }));
    };

    activateDrawTool = (tool: 'point' | 'polyline' | 'polygon' | 'rectangle' | 'circle' | 'multipoint') => {
        if (this.state.isPickingParcels) return;
        if (!this.sketchVM || !this.state.mapView) {
            return;
        }

        this.beacon?.action('draw', tool);

        // Turn off delete mode if active and re-enable popups
        if (this.state.isDeleteMode) {
            this.setState({ isDeleteMode: false });
            if (this.state.mapView?.view) {
                this.state.mapView.view.container.style.cursor = 'default';

            }
            this.releasePopups('delete');

            // Remove delete click handler
            if (this.deleteClickHandler) {
                this.deleteClickHandler.remove();
                this.deleteClickHandler = null;
            }
        }

        this.clearSelection();

        // Multipoint uses custom click-based drawing, not SketchVM
        if (tool === 'multipoint') {
            this.setState({
                currentTool: 'multipoint',
                isDrawing: true,
                multipointLocations: [],
                drawingPoints: [],
                activeDrawingGraphics: []
            });
            this.startMultipointDrawing();
            return;
        }

        this.setState({ currentTool: tool, isDrawing: true });

        this.sketchVM.create(tool);
    };

    startMultipointDrawing = () => {
        const view = this.state.mapView!.view;

        this.clearDrawingHandlers();

        const clickHandler = view.on('click', (event: any) => {
            if (this.state.widgetOpen) {
                event.stopPropagation();
            }

            try {
                const mapPoint = view.toMap({
                    x: event.x,
                    y: event.y
                });

                if (mapPoint && mapPoint.x !== undefined && mapPoint.y !== undefined) {
                    // Add a visible point marker on the map
                    this.addMultipointGraphic(mapPoint);

                    // Store this point location
                    const updatedLocations = [...this.state.multipointLocations, mapPoint];
                    this.setState({ multipointLocations: updatedLocations });

                    this.showMessage('info', __t("lengthPointSPlacedDoubleClick", { length: updatedLocations.length }));
                }
            } catch (error) {
                // Handle silently
            }
        });

        const doubleClickHandler = view.on('double-click', (event: any) => {
            if (this.state.widgetOpen) {
                event.stopPropagation();
            }

            if (this.state.multipointLocations.length >= 1) {
                this.finishMultipointDrawing();
            } else {
                this.showMessage('warning', __t("placeAtLeast1PointBefore"));
            }
        });

        this.drawingHandlers = [clickHandler, doubleClickHandler];
    };

    addMultipointGraphic = (point: any) => {
        if (!this.state.graphicsLayer) return;

        const pointCount = this.state.multipointLocations.length + 1;

        // Point marker
        const graphic = new Graphic({
            geometry: point,
            symbol: {
                type: 'simple-marker',
                color: [0, 121, 193, 0.9],
                size: 12,
                outline: {
                    color: [255, 255, 255],
                    width: 2
                }
            },
            attributes: { isMultipoint: true, pointIndex: pointCount }
        });

        this.state.graphicsLayer.add(graphic);
        this.setState({
            activeDrawingGraphics: [...this.state.activeDrawingGraphics, graphic]
        });

        // If buffer distance is set, show a preview buffer circle around the point
        const { bufferDistance, bufferUnit } = this.state;
        if (bufferDistance > 0) {
            try {
                const view = this.state.mapView!.view;
                const isGeographic = view.spatialReference?.isWGS84 || view.spatialReference?.isWebMercator;
                let bufferResult = bufferGeometry(point, bufferDistance, bufferUnit, isGeographic);

                if (Array.isArray(bufferResult)) {
                    bufferResult = bufferResult[0];
                }

                if (bufferResult) {
                    const bufferGraphic = new Graphic({
                        geometry: bufferResult,
                        symbol: {
                            type: 'simple-fill',
                            color: [0, 121, 193, 0.1],
                            outline: { color: [0, 121, 193, 0.5], width: 1, style: 'dash' }
                        },
                        attributes: { isMultipoint: true, isBufferPreview: true }
                    });
                    this.state.graphicsLayer.add(bufferGraphic);
                    this.setState({
                        activeDrawingGraphics: [...this.state.activeDrawingGraphics, bufferGraphic]
                    });
                }
            } catch (err) {
                // Buffer preview failed, continue without it
            }
        }
    };

    finishMultipointDrawing = async () => {
        const points = this.state.multipointLocations;
        if (points.length === 0) {
            this.showMessage('warning', __t("noPointsPlaced"));
            this.clearDrawing();
            return;
        }

        this.clearDrawingHandlers();
        this.showMessage('info', __t("processingLengthPointS", { length: points.length }));

        const { bufferDistance, bufferUnit } = this.state;
        const view = this.state.mapView!.view;
        const layer = this.getCurrentActiveLayer();

        if (!layer) {
            this.showMessage('error', __t("noLayerAvailableForQuery"));
            this.clearDrawing();
            return;
        }

        // Clear the drawing state but keep graphics visible
        this.setState({
            isDrawing: false,
            currentTool: ''
        });

        try {
            let allFeatures: any[] = [];
            let allGeometries: any[] = [];

            for (const point of points) {
                let queryGeometry: any = point;

                // Apply buffer if configured
                if (bufferDistance > 0) {
                    try {
                        const isGeographic = view.spatialReference?.isWGS84 || view.spatialReference?.isWebMercator;
                        if (isGeographic) await loadGeometryOperators();
                        let bufferResult = bufferGeometry(point, bufferDistance, bufferUnit, isGeographic);

                        if (Array.isArray(bufferResult)) {
                            bufferResult = bufferResult[0];
                        }

                        if (bufferResult) {
                            queryGeometry = bufferResult;

                            // Add buffer area graphic (blue fill)
                            if (this.sketchLayer) {
                                this.sketchLayer.add(new Graphic({
                                    geometry: bufferResult,
                                    symbol: {
                                        type: 'simple-fill',
                                        color: [0, 0, 255, 0.1],
                                        outline: { color: [0, 0, 255, 0.8], width: 2 }
                                    }
                                }));
                            }
                        }
                    } catch (err) {
                        // Buffer failed for this point, use point geometry directly
                    }
                }

                // Add the point marker to sketch layer (orange)
                if (this.sketchLayer) {
                    this.sketchLayer.add(new Graphic({
                        geometry: point,
                        symbol: {
                            type: 'simple-marker',
                            color: [255, 140, 0, 0.8],
                            size: 10,
                            outline: { color: [255, 140, 0, 1], width: 2 }
                        }
                    }));
                }

                // Query features at this point/buffer
                try {
                    const query = this.createLayerQuery(layer);
                    query.geometry = queryGeometry;
                    query.spatialRelationship = 'intersects';
                    query.returnGeometry = true;
                    query.outFields = ['*'];

                    const result = await this.runLayerQuery(layer, query);

                    if (result.features && result.features.length > 0) {
                        allFeatures.push(...result.features);
                    }

                    allGeometries.push(queryGeometry);
                } catch (err) {
                    // Cancelled: stop the whole drawing. Otherwise carry on with the other points.
                    if (isAbortError(err)) return;
                }
            }

            // Deduplicate features by object ID
            if (allFeatures.length > 0 && layer.objectIdField) {
                const seen = new Set();
                allFeatures = allFeatures.filter(f => {
                    const oid = f.attributes[layer.objectIdField];
                    if (seen.has(oid)) return false;
                    seen.add(oid);
                    return true;
                });
            }

            // Clear temporary multipoint graphics
            if (this.state.graphicsLayer) {
                const multipointGraphics = this.state.graphicsLayer.graphics.filter(
                    (g: any) => g.attributes && g.attributes.isMultipoint
                );
                multipointGraphics.forEach((g: any) => this.state.graphicsLayer.remove(g));
            }

            // Highlight and update state
            if (allFeatures.length > 0) {
                await this.highlightSelectedFeatures(allFeatures);
            } else {
                this.clearAllHighlights();
            }

            // Create a single Selection object for all multipoint geometries
            // Note: This treats all points as one selection area for simplicity
            const selectionId = `selection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            const objectIdField = layer.objectIdField || 'OBJECTID';

            // Create a multipolygon that represents all the query geometries
            const combinedGeometry = allGeometries.length === 1 ? allGeometries[0] : {
                type: 'multipoint',
                points: points,
                spatialReference: this.state.mapView.view.spatialReference
            };

            const selection: Selection = {
                selectionId: selectionId,
                geometry: combinedGeometry,
                featureObjectIds: allFeatures.map(f => f.attributes[objectIdField]),
                features: allFeatures
            };

            this.setState({
                selections: [selection],
                selectedFeatureCount: allFeatures.length,
                multipointLocations: [],
                drawingPoints: [],
                activeDrawingGraphics: []
            });

            this.showMessage('success', __t("lengthFeatureSSelectedFromLength2", { length: allFeatures.length, length2: points.length }));
        } catch (err) {
            this.showMessage('error', __t("failedToProcessMultipointSelection"));
            this.setState({
                multipointLocations: [],
                drawingPoints: [],
                activeDrawingGraphics: [],
                isDrawing: false,
                currentTool: ''
            });
        }
    };

    getUniqueFilename = (baseName: string, extension: string) => {
        return baseName + extension
    }

    getFieldValue = (attributes: any, fieldName: string) => {
        return fieldName ? attributes[fieldName] : ''
    }

    getNameValue = (attributes: any, fieldMappings: any): string => {
        return recipientName(attributes, fieldMappings);
    }

    render() {
        __setIntl((this.props as any).intl)
        // A class cannot call the theme hook, so a small function component reads the
        // Experience theme and hands the tokens to the body (WIDGETHANDOFF 11.2).
        return jsx(ThemeScope, { children: (tokens: Tokens) => this.renderBody(tokens) })
    }

    /**
     * The whole panel. Every color comes from the theme tokens (11.2) and every control
     * is a jimu-ui or Calcite component (11.1). The only raw button is the first-run
     * hint link, which Section 10.5 prescribes verbatim.
     */
    renderBody = (tokens: Tokens) => {
        const { useMapWidgetIds, selectedFields, ownerFields, enableGeometrySelection, enabledAddressTypes } = this.props.config || {};
        const mapWidgetId = useMapWidgetIds?.[0] || null;

        // Determine which address types are enabled
        const physicalEnabled = enabledAddressTypes?.physical !== false;
        const ownerEnabled = enabledAddressTypes?.owner === true;
        const showAddressTypeSelection = physicalEnabled && ownerEnabled; // Only show selection if both are enabled

        // The layer and field mapping that belong to the active address type
        const currentLayer = this.state.labelType === 'owner'
            ? (this.state.ownerLayer || this.state.selectedLayer)
            : this.state.selectedLayer;
        const currentFields = this.state.labelType === 'owner' ? ownerFields : selectedFields;

        // Feature flags, computed once and passed down (WIDGETHANDOFF 12.7).
        const reviewListOn = this.reviewListEnabled();
        const parcelLayerKey = inheritedParcelLayerId(this.props.config);
        const parcelVisible = showParcelSelection(this.props.config, this.state.labelType, parcelLayerKey, !!currentLayer && !!this.state.mapView?.view && this.state.widgetOpen);

        const labelFormatOptions = [
            { value: 'avery5160', short: __t("avery5160"), long: __t("_2130Labels") },
            { value: 'avery5161', short: __t("avery5161"), long: __t("_4120Labels") },
            { value: 'avery5162', short: __t("avery5162"), long: __t("_4114Labels") },
            { value: 'avery5163', short: __t("avery5163"), long: __t("_4210Labels") },
            { value: 'avery5164', short: __t("avery5164"), long: __t("_346Labels") },
            { value: 'avery5165', short: __t("avery5165"), long: __t("_8101FullSheetLabel") },
            { value: 'avery5167', short: __t("avery5167"), long: __t("_180ReturnAddressLabels") },
            { value: 'avery5168', short: __t("avery5168"), long: __t("_354ShippingLabels") }
        ] as const;
        const currentFormatLong = labelFormatOptions.find(o => o.value === this.state.labelFormat)?.long || '';

        const drawTools = [
            { tool: 'point', icon: PinIcon, label: __t("point") },
            { tool: 'multipoint', icon: MultipointIcon, label: __t("multipoint") },
            { tool: 'polyline', icon: LineIcon, label: __t("line") },
            { tool: 'polygon', icon: PolygonIcon, label: __t("polygon") },
            { tool: 'rectangle', icon: RectangleIcon, label: __t("rectangle") },
            { tool: 'circle', icon: CircleIcon, label: __t("circle") }
        ];

        // -- Shared styles (theme tokens only) -------------------------------------------
        const panelStyle: any = {
            marginBottom: '4px',
            padding: '5px 8px',
            background: tokens.surface,
            borderRadius: tokens.radiusLg,
            border: `1px solid ${tokens.divider}`,
            boxShadow: tokens.shadow
        };
        const headingStyle: any = {
            fontWeight: 600,
            fontSize: '11px',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: tokens.textSecondary,
            marginBottom: '8px'
        };
        const smallLabelStyle: any = {
            fontSize: '10.5px',
            fontWeight: 600,
            color: tokens.textSecondary,
            letterSpacing: '0.04em',
            textTransform: 'uppercase'
        };
        const hiddenStyle: any = { position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0 };
        const iconTextStyle: any = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' };

        // Banner recipe from Section 11.2: tinted background, explicit text color, accent bar.
        const bannerStyle = (accent: string, background: string): any => ({
            padding: '8px 10px',
            background,
            color: tokens.text,
            border: `1px solid ${tokens.divider}`,
            borderLeft: `3px solid ${accent}`,
            borderRadius: tokens.radius,
            fontSize: '12px',
            lineHeight: 1.4
        });

        // A bundled SVG drawn in the button's own text color, so it follows the theme
        // and the pressed state without a second set of icon files.
        const maskIcon = (src: string, key: string) => jsx('span', {
            key,
            'aria-hidden': 'true',
            style: {
                display: 'inline-block',
                width: '16px',
                height: '16px',
                backgroundColor: 'currentColor',
                WebkitMask: `url("${src}") center / contain no-repeat`,
                mask: `url("${src}") center / contain no-repeat`
            }
        });

        // Section pill: slim divider used between groups of cards
        const sectionPill = (label: string, key: string) => jsx('div', {
            key,
            role: 'separator',
            'aria-label': label,
            style: {
                fontSize: '10px',
                fontWeight: 700,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: tokens.textSecondary,
                margin: '4px 4px 4px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
            },
            children: [
                jsx('span', { key: 'lbl', children: label }),
                jsx('span', {
                    key: 'rule',
                    style: { flex: 1, height: '1px', background: tokens.divider }
                })
            ]
        });

        // Collapsible card wrapper: the header is a button that shows or hides `body`.
        // Each card's `key` (also used by the partition step) is its collapse-state id.
        const collapsibleCard = (key: string, title: string, body: any[], opts?: { headingId?: string, keepMounted?: boolean }) => {
            const collapsed = !!this.state.collapsedSections[key];
            const headingId = opts?.headingId || `${key}-heading`;
            const bodyId = `${key}-body`;
            return jsx('section', {
                key,
                'aria-labelledby': headingId,
                style: panelStyle,
                children: [
                    jsx(Button, {
                        key: 'card-toggle',
                        id: headingId,
                        type: 'tertiary',
                        size: 'sm',
                        onClick: () => this.toggleSection(key),
                        'aria-expanded': collapsed ? 'false' : 'true',
                        'aria-controls': bodyId,
                        style: {
                            ...headingStyle,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            width: '100%',
                            height: 'auto',
                            minHeight: 0,
                            padding: 0,
                            // No bottom margin when collapsed: the body is hidden, save the gap
                            marginBottom: collapsed ? 0 : '5px',
                            textAlign: 'left'
                        },
                        children: [
                            jsx('span', { key: 't', children: title }),
                            jsx(CalciteIcon, { key: 'caret', icon: collapsed ? 'chevron-right' : 'chevron-down', scale: 's', 'aria-hidden': 'true' })
                        ]
                    }),
                    // keepMounted: hide instead of unmount so a card that owns live state
                    // (the parcel picker and its map overlay) survives being collapsed.
                    (!collapsed || opts?.keepMounted) && jsx('div', {
                        key: 'card-body',
                        hidden: collapsed,
                        id: bodyId,
                        children: body
                    })
                ]
            });
        };

        const children = [];

        // -- Title + selection state -----------------------------------------------------
        const selCount = this.state.selectedFeatureCount;
        const selAreas = this.state.selections.length;
        const hasSelection = selAreas > 0 && selCount > 0;

        children.push(jsx('div', {
            key: 'header',
            role: 'banner',
            style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 12px',
                marginBottom: '8px',
                background: tokens.surface,
                border: `1px solid ${tokens.divider}`,
                borderRadius: tokens.radiusLg
            },
            children: [
                jsx('div', {
                    key: 'title-block',
                    style: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 },
                    children: [
                        jsx('div', {
                            key: 'title',
                            style: { fontSize: '13px', fontWeight: 700, color: tokens.text, lineHeight: 1.1 },
                            children: __t("_widgetLabel")
                        }),
                        jsx('div', {
                            key: 'subtitle',
                            style: { fontSize: '10.5px', color: tokens.textSecondary, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                            children: hasSelection
                                ? __t("selCountFeatureValueReadyToExport", { selCount: selCount, value: selCount === 1 ? '' : 's' })
                                : __t("selectFeaturesOnTheMapThen")
                        })
                    ]
                }),
                jsx('div', {
                    key: 'header-right',
                    style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 },
                    children: [
                        // Status chip (11.1): brand when there is a selection. Results are
                        // announced through the single live region below, not from here.
                        jsx(CalciteChip, {
                            key: 'count-badge',
                            scale: 's',
                            kind: hasSelection ? 'brand' : 'neutral',
                            value: hasSelection ? 'selected' : 'none',
                            label: hasSelection ? __t("selectedCount", { count: selCount }) : __t("noSelection"),
                            title: hasSelection
                                ? __t("selCountFeatureValueAcrossSelAreasSelection", { selCount: selCount, value: selCount === 1 ? '' : 's', selAreas: selAreas, value2: selAreas === 1 ? '' : 's' })
                                : undefined,
                            children: hasSelection ? __t("selectedCount", { count: selCount }) : __t("noSelection")
                        }),
                        this.props.config?.showHelp !== false && jsx(Button, {
                            key: 'help-btn',
                            size: 'sm',
                            type: 'tertiary',
                            icon: true,
                            onClick: this.openHelp,
                            title: this.t('helpTitle'),
                            'aria-label': this.t('helpTitle'),
                            style: { flexShrink: 0 },
                            children: jsx(CalciteIcon, { icon: 'question', scale: 's' })
                        })
                    ]
                })
            ]
        }));

        // First-run help hint: markup from Section 10.5, shown until dismissed once.
        if (!this.state.helpHintDismissed && this.props.config?.showHelp !== false) {
            children.push(jsx('div', {
                key: 'first-run-hint',
                role: 'note',
                style: {
                    margin: '0 0 8px 0',
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    background: tokens.infoBg,
                    color: tokens.text,
                    border: `1px solid ${tokens.divider}`,
                    borderLeft: `3px solid ${tokens.primary}`,
                    borderRadius: tokens.radius,
                    fontSize: '12px',
                    lineHeight: 1.5
                },
                children: [
                    jsx('span', {
                        key: 'hint-icon',
                        'aria-hidden': 'true',
                        style: { color: tokens.primary, marginTop: '1px' },
                        children: jsx(CalciteIcon, { icon: 'lightbulb', scale: 's' })
                    }),
                    jsx('span', {
                        key: 'hint-text',
                        style: { flex: 1, minWidth: 0 },
                        children: [
                            jsx('strong', { key: 'lead', style: { display: 'block', marginBottom: '2px' }, children: this.t('firstRunTitle') }),
                            this.t('firstRunBody'),
                            ' ',
                            jsx('button', {
                                key: 'hint-link',
                                type: 'button',
                                onClick: this.openHelp,
                                style: { border: 'none', background: 'transparent', padding: 0, color: tokens.primary, cursor: 'pointer', textDecoration: 'underline', font: 'inherit' },
                                children: this.t('firstRunHelpLink')
                            })
                        ]
                    }),
                    jsx(Button, {
                        key: 'hint-dismiss',
                        size: 'sm',
                        type: 'tertiary',
                        icon: true,
                        onClick: this.dismissHint,
                        title: this.t('firstRunDismiss'),
                        'aria-label': this.t('firstRunDismiss'),
                        children: jsx(CalciteIcon, { icon: 'x', scale: 's' })
                    })
                ]
            }));
        }

        // Help guide modal (renders null until opened). Flags are computed from the
        // same checks the UI uses so the guide never describes a hidden control.
        {
            const helpFeatures: HelpFeatures = {
                mapConnected: !!mapWidgetId,
                geometrySelection: (enableGeometrySelection !== false) && !!mapWidgetId,
                parcelSearch: parcelVisible,
                dataAction: dataActionEnabled(this.props.config),
                reviewList: reviewListOn,
                addressSearch: !!(this.props.config?.geocodeUrl && String(this.props.config.geocodeUrl).trim()),
                ownerAddresses: showAddressTypeSelection,
                outsideLayer: this.usesOutsideLayer(),
                zipLabel: customLabel(this.props.config, 'zip')
            };
            children.push(jsx(HelpPopup, {
                key: 'help-popup',
                open: this.state.helpOpen,
                onClose: this.closeHelp,
                sections: buildHelpSections(this.t, helpFeatures),
                title: this.t('helpTitle'),
                intro: this.t('helpIntro'),
                searchPlaceholder: this.t('helpSearchPlaceholder'),
                noMatches: this.t('helpNoMatches'),
                closeLabel: this.t('close')
            }));
        }

        // Map component (invisible, for data binding only)
        if (mapWidgetId) {
            children.push(jsx(JimuMapViewComponent, {
                key: 'map',
                useMapWidgetId: mapWidgetId,
                onActiveViewChange: this.onActiveViewChange
            }));
        }

        // Output settings: one card for format, font, sort and output filters
        {
            // Compact label/control row helper used inside this card
            const formRow = (key: string, labelText: string, controlNode: any) => jsx('div', {
                key,
                style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' },
                children: [
                    jsx('span', {
                        key: 'lbl',
                        style: { ...smallLabelStyle, width: '54px', flexShrink: 0 },
                        children: labelText
                    }),
                    jsx('div', {
                        key: 'ctl',
                        style: { flex: 1, display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 },
                        children: controlNode
                    })
                ]
            });

            const outputRows: any[] = [];

            // Address type sits in its own small card above the selection tools, because
            // it decides which of them apply (parcel search is owner-only). Two pressed-state
            // buttons (11.4), only when both address types are enabled.
            if (showAddressTypeSelection) {
                const typeButton = (kind: 'owner' | 'physical') => jsx(Button, {
                    key: `opt-${kind}`,
                    size: 'sm',
                    type: this.state.labelType === kind ? 'primary' : 'default',
                    'aria-pressed': this.state.labelType === kind ? 'true' : 'false',
                    title: kind === 'owner' ? __t("usePropertyOwnerMailingAddresses") : __t("usePhysicalPropertyAddresses"),
                    onClick: () => { if (this.state.labelType !== kind) this.onLabelTypeChange(kind); },
                    children: kind === 'owner' ? __t("owner") : __t("physical")
                });
                children.push(jsx('div', {
                    key: 'row-type',
                    style: { ...panelStyle, display: 'flex', alignItems: 'center', gap: '10px' },
                    children: [
                        jsx('span', { key: 'lbl', id: this.labelTypeGroupId, style: { ...headingStyle, marginBottom: 0, flexShrink: 0 }, children: __t("type") }),
                        jsx('div', {
                            key: 'type-group',
                            role: 'group',
                            'aria-label': __t("labelType"),
                            style: { flex: 1, display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flexWrap: 'wrap' },
                            children: [typeButton('owner'), typeButton('physical')]
                        })
                    ]
                }));
            }

            // Row: format + font, with the full description of the chosen format below
            outputRows.push(formRow('row-fmt', __t("format"), jsx('div', {
                key: 'fmt-col',
                style: { display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: 0 },
                children: [
                    jsx('div', {
                        key: 'fmt-row',
                        style: { display: 'flex', gap: '6px', flex: 1, minWidth: 0 },
                        children: [
                            jsx('div', {
                                key: 'fmt-wrap',
                                style: { flex: 1, minWidth: 0 },
                                children: jsx(Select, {
                                    id: this.labelFormatId,
                                    size: 'sm',
                                    value: this.state.labelFormat,
                                    'aria-label': __t("labelFormat"),
                                    title: currentFormatLong || __t("labelFormat"),
                                    onChange: (e: any) => {
                                        const value = e.target.value as LabelFormat;
                                        const spec = LABEL_FORMATS[value];
                                        const perSheet = spec ? spec.labelsPerRow * spec.rowsPerPage : 30;
                                        // Keep the partial-sheet start inside the new sheet
                                        this.setState({ labelFormat: value, startPosition: Math.min(this.state.startPosition || 1, perSheet) });
                                    },
                                    children: labelFormatOptions.map(o => jsx(Option, { key: o.value, value: o.value, children: `${o.short}: ${o.long}` }))
                                })
                            }),
                            jsx('div', {
                                key: 'font-wrap',
                                style: { width: '76px', flexShrink: 0 },
                                children: jsx(Select, {
                                    id: this.fontSizeId,
                                    size: 'sm',
                                    'aria-label': __t("fontSize"),
                                    title: __t("fontSize"),
                                    value: this.state.fontSize.toString(),
                                    onChange: (e: any) => this.setState({ fontSize: parseInt(e.target.value, 10) }),
                                    children: [5, 6, 7, 8, 9, 10, 11, 12, 14, 16].map(size => jsx(Option, { key: size, value: size.toString(), children: `${size}pt` }))
                                })
                            })
                        ]
                    }),
                    currentFormatLong ? jsx('div', {
                        key: 'fmt-desc',
                        style: {
                            fontSize: '10.5px',
                            color: tokens.textSecondary,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                        },
                        title: currentFormatLong,
                        children: currentFormatLong
                    }) : null
                ]
            })));

            // Row: sort. An address part the app builder renamed shows under its new name.
            const sortLabel = (key: LabelKey, defaultId: string): string => {
                const renamed = customLabel(this.props.config, key);
                if (!renamed) return __t(defaultId);
                return key === 'zip' ? renamed : __t("sortByLabelAZ", { label: renamed });
            };
            outputRows.push(formRow('row-sort', __t("sort"), jsx('div', {
                key: 'sort-wrap',
                style: { flex: 1, minWidth: 0 },
                children: jsx(Select, {
                    id: this.sortById,
                    size: 'sm',
                    'aria-label': __t("sortLabels"),
                    title: __t("sortLabelsZipSortIsRequired"),
                    value: this.state.sortBy,
                    onChange: (e: any) => this.setState({ sortBy: e.target.value as State['sortBy'] }),
                    children: [
                        jsx(Option, { key: 'none', value: 'none', children: __t("noSortSelectionOrder") }),
                        jsx(Option, { key: 'name', value: 'name', children: sortLabel('name', "nameAZ") }),
                        jsx(Option, { key: 'city', value: 'city', children: sortLabel('city', "cityAZ") }),
                        jsx(Option, { key: 'state', value: 'state', children: sortLabel('state', "stateAZ") }),
                        jsx(Option, { key: 'zip', value: 'zip', children: sortLabel('zip', "zipUspsBulkMail") })
                    ]
                })
            })));

            // Row: output filters. Each checkbox sits in a label so its text is clickable (11.4).
            const filterCheckbox = (key: string, text: string, hint: string, checked: boolean, onToggle: (next: boolean) => void) => jsx('label', {
                key,
                title: hint,
                style: { display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', margin: 0 },
                children: [
                    jsx(Checkbox, {
                        key: 'i',
                        checked,
                        onChange: (evt: any, next?: boolean) => onToggle(next ?? !!evt?.target?.checked)
                    }),
                    jsx('span', { key: 't', children: text })
                ]
            });
            outputRows.push(formRow('row-filters', __t("filter"), jsx('div', {
                key: 'filters',
                style: { display: 'flex', gap: '14px', alignItems: 'center', fontSize: '12px', color: tokens.text, flexWrap: 'wrap' },
                children: [
                    filterCheckbox('no-empty', __t("noEmpty"), __t("excludeRecordsWithNoAddressData"), this.state.removeEmptyRecords,
                        next => this.setState({ removeEmptyRecords: next })),
                    filterCheckbox('no-dupes', __t("noDuplicates"), __t("excludeLabelsWhereAllAddressFields"), this.state.removeDuplicates,
                        next => this.setState({ removeDuplicates: next }))
                ]
            })));

            children.push(collapsibleCard('output-settings', __t("output"), outputRows));
        }

        // Partial sheet start position: number box and a clickable sheet side by side
        {
            const fmtSpec = LABEL_FORMATS[this.state.labelFormat] || LABEL_FORMATS.avery5160;
            const cols = fmtSpec.labelsPerRow;
            const rows = fmtSpec.rowsPerPage;
            const labelsPerSheet = cols * rows;
            const start = Math.max(1, Math.min(this.state.startPosition, labelsPerSheet));

            // Tight sizing: grid at most 110px wide, cells no taller than 14px
            const maxGridWidth = 110;
            const cellW = Math.max(7, Math.floor(maxGridWidth / cols));
            const aspect = fmtSpec.height / fmtSpec.width;
            const rawCellH = Math.round(cellW * aspect);
            const cellH = Math.max(5, Math.min(rawCellH, 14));

            const cells = [];
            for (let i = 1; i <= labelsPerSheet; i++) {
                const isStart = i === start;
                const isSkipped = i < start;
                cells.push(jsx(Button, {
                    key: `cell-${i}`,
                    icon: true,
                    size: 'sm',
                    type: isStart ? 'primary' : 'default',
                    onClick: () => this.setState({ startPosition: i }),
                    title: __t("startAtLabelI", { i: i }),
                    'aria-label': __t("startAtLabelI", { i: i }),
                    'aria-pressed': isStart ? 'true' : 'false',
                    // The cell is a miniature label, so the box is fixed here; colors are tokens.
                    style: {
                        width: `${cellW}px`,
                        height: `${cellH}px`,
                        minWidth: 0,
                        minHeight: 0,
                        padding: 0,
                        borderRadius: 0,
                        border: `1px solid ${isStart ? tokens.primary : tokens.divider}`,
                        background: isStart ? tokens.primary : (isSkipped ? tokens.background : tokens.surface),
                        boxSizing: 'border-box'
                    }
                }));
            }

            children.push(collapsibleCard('start-position', __t("partialSheet"), [
                jsx('div', {
                    key: 'sp-row',
                    style: { display: 'flex', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' },
                    children: [
                        jsx('div', {
                            key: 'sp-controls',
                            style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 },
                            children: [
                                jsx('span', {
                                    key: 'sp-input-label',
                                    'aria-hidden': 'true',
                                    style: { fontSize: '11px', color: tokens.textSecondary },
                                    children: __t("start")
                                }),
                                jsx('div', {
                                    key: 'sp-input-wrap',
                                    style: { width: '64px' },
                                    children: jsx(TextInput, {
                                        id: this.startPositionId,
                                        type: 'number',
                                        size: 'sm',
                                        min: 1,
                                        max: labelsPerSheet,
                                        'aria-label': __t("startPositionLabel", { total: labelsPerSheet }),
                                        value: String(this.state.startPosition),
                                        onChange: (e: any) => {
                                            const raw = parseInt(e.target.value, 10);
                                            this.setState({ startPosition: Number.isFinite(raw) ? Math.max(1, Math.min(raw, labelsPerSheet)) : 1 });
                                        }
                                    })
                                }),
                                jsx('span', {
                                    key: 'sp-of',
                                    'aria-hidden': 'true',
                                    style: { fontSize: '11px', color: tokens.textSecondary },
                                    children: __t("ofTotal", { total: labelsPerSheet })
                                })
                            ]
                        }),
                        jsx('div', {
                            key: 'sp-grid',
                            role: 'group',
                            'aria-label': __t("clickASlotToChooseWhere"),
                            title: start === 1
                                ? __t("clickACellToStartMid")
                                : __t("skippingTheFirstValueLabelValue2", { value: start - 1, value2: start - 1 === 1 ? '' : 's' }),
                            style: {
                                display: 'grid',
                                gridTemplateColumns: `repeat(${cols}, ${cellW}px)`,
                                gridAutoRows: `${cellH}px`,
                                gap: '1px',
                                padding: '4px',
                                background: tokens.surface,
                                border: `1px solid ${tokens.divider}`,
                                borderRadius: tokens.radius,
                                width: 'fit-content'
                            },
                            children: cells
                        })
                    ]
                })
            ]));
        }

        // Address search card (only when a geocode URL is configured)
        const geocodeUrl = (this.props.config as any)?.geocodeUrl as string | undefined;
        if (geocodeUrl && geocodeUrl.trim() && currentLayer) {
            const suggestionsListId = `${this.addressSearchInputId}-suggestions`;
            const hasSuggestions = this.state.addressSuggestionsOpen
                && this.state.addressSearchText.trim().length >= 2
                && this.state.addressSuggestions.length > 0;

            const searchRow = jsx('div', {
                key: 'address-search-row',
                style: { display: 'flex', alignItems: 'center', gap: '6px' },
                children: [
                    jsx('span', {
                        key: 'addr-search-icon',
                        'aria-hidden': 'true',
                        style: { display: 'flex', color: tokens.textSecondary, flexShrink: 0 },
                        children: jsx(CalciteIcon, { icon: 'search', scale: 's' })
                    }),
                    jsx('div', {
                        key: 'addr-input-wrap',
                        style: { flex: 1, minWidth: 0 },
                        children: jsx(TextInput, {
                            id: this.addressSearchInputId,
                            size: 'sm',
                            type: 'text',
                            role: 'combobox',
                            'aria-expanded': hasSuggestions ? 'true' : 'false',
                            'aria-controls': suggestionsListId,
                            'aria-autocomplete': 'list',
                            'aria-label': __t("addressSearch"),
                            placeholder: __t("searchByAddress"),
                            value: this.state.addressSearchText,
                            onChange: this.handleAddressSearchChange,
                            onFocus: () => this.setState({ addressSuggestionsOpen: true }),
                            onBlur: () => {
                                // Defer so a click on a suggestion can register before the list closes
                                window.setTimeout(() => this.setState({ addressSuggestionsOpen: false }), 150);
                            }
                        })
                    }),
                    // Clear button, only when there is text
                    this.state.addressSearchText ? jsx(Button, {
                        key: 'addr-clear-x',
                        size: 'sm',
                        type: 'tertiary',
                        icon: true,
                        title: __t("clearAddress"),
                        'aria-label': __t("clearAddress"),
                        onClick: this.clearAddressSearch,
                        style: { flexShrink: 0 },
                        children: jsx(CalciteIcon, { icon: 'x', scale: 's' })
                    }) : null
                ]
            });

            const suggestionsList = hasSuggestions ? jsx('ul', {
                key: 'address-suggestions',
                id: suggestionsListId,
                role: 'listbox',
                'aria-label': __t("addressSearch"),
                style: {
                    listStyle: 'none',
                    margin: '6px 0 0',
                    padding: '4px 0',
                    border: `1px solid ${tokens.divider}`,
                    borderRadius: tokens.radius,
                    background: tokens.surface,
                    color: tokens.text,
                    maxHeight: '200px',
                    overflowY: 'auto',
                    boxShadow: tokens.shadowHover,
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: '100%',
                    zIndex: 5
                },
                children: this.state.addressSuggestions.map((s, i) => jsx('li', {
                    key: `sugg-${i}`,
                    role: 'option',
                    'aria-selected': 'false',
                    tabIndex: 0,
                    onMouseDown: (e: any) => { e.preventDefault(); this.pickAddressSuggestion(s); },
                    onKeyDown: (e: any) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            this.pickAddressSuggestion(s);
                        }
                    },
                    onMouseEnter: (e: any) => { e.currentTarget.style.background = tokens.background; },
                    onMouseLeave: (e: any) => { e.currentTarget.style.background = 'transparent'; },
                    style: { padding: '8px 12px', fontSize: '12.5px', cursor: 'pointer' },
                    children: s.text
                }))
            }) : null;

            // Status line renders only when there is something to say (error, searching,
            // found, hint). No reserved height, so the idle card stays compact.
            const statusContent = this.state.addressSearchError
                ? jsx('div', {
                    key: 'addr-error',
                    role: 'alert',
                    style: { ...bannerStyle(tokens.danger, tokens.surface), display: 'flex', flexDirection: 'column', gap: '4px' },
                    children: [
                        jsx('div', { key: 'h', style: { fontWeight: 600 }, children: __t("geocoderError") }),
                        jsx('div', { key: 'd', style: { fontSize: '11px', wordBreak: 'break-word' }, children: this.state.addressSearchError }),
                        jsx('div', { key: 't', style: { fontSize: '11px', color: tokens.textSecondary }, children: __t("openTheBrowserConsoleForFull") })
                    ]
                })
                : this.state.addressSearchLoading
                    ? jsx('div', {
                        key: 'addr-loading',
                        style: { fontSize: '11.5px', color: tokens.textSecondary, display: 'flex', alignItems: 'center', gap: '6px' },
                        children: [
                            jsx(CalciteLoader, { key: 'spin', inline: true, label: __t("searching") }),
                            jsx('span', { key: 't', children: __t("searching") })
                        ]
                    })
                    : (this.state.searchedAddress
                        ? jsx('div', {
                            key: 'addr-found',
                            style: { ...bannerStyle(tokens.primary, tokens.infoBg), padding: '6px 10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                            children: this.state.searchedAddress.label
                        })
                        : (this.state.addressSearchText.trim().length > 0
                            && this.state.addressSearchText.trim().length < 2
                            ? jsx('div', {
                                key: 'addr-hint',
                                style: { fontSize: '11.5px', color: tokens.textSecondary },
                                children: __t("typeAtLeast2Characters")
                            })
                            : null));
            const statusLine = statusContent
                ? jsx('div', { key: 'addr-status-slot', style: { marginTop: '6px' }, children: statusContent })
                : null;

            const actionRow = jsx('div', {
                key: 'addr-actions',
                style: { display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' },
                children: [
                    jsx(Button, {
                        key: 'addr-select',
                        size: 'sm',
                        type: 'primary',
                        disabled: !this.state.searchedAddress,
                        title: __t("selectFeaturesAtTheSearchedAddress"),
                        'aria-label': __t("selectFeaturesAtTheSearchedAddress2"),
                        onClick: this.selectFeaturesAtSearchedAddress,
                        children: __t("selectFeaturesHere")
                    }),
                    jsx(Button, {
                        key: 'addr-clear',
                        size: 'sm',
                        type: 'default',
                        disabled: !this.state.searchedAddress && !this.state.addressSearchText,
                        title: __t("clearTheSearchedAddress"),
                        'aria-label': __t("clearTheSearchedAddress"),
                        onClick: this.clearAddressSearch,
                        children: __t("clear")
                    })
                ]
            });

            children.push(collapsibleCard('address-search-section', __t("addressSearch"), [
                jsx('div', {
                    key: 'address-search-wrapper',
                    style: { position: 'relative' },
                    children: [searchRow, suggestionsList]
                }),
                statusLine,
                actionRow
            ]));
        }

        if (parcelVisible) {
            children.push(collapsibleCard('parcel-search-section', __t('parcelSelectionTitle'), [
                jsx(ParcelSearch, {
                    key: [this.parcelSearchRevision, parcelLayerKey, this.props.config.parcelSearchField].join(':'),
                    view: this.state.mapView.view,
                    layerId: parcelLayerKey,
                    // A parcel layer that is not in the map is handed over directly
                    layer: this.outsideParcelLayer(),
                    fieldName: this.props.config.parcelSearchField,
                    fieldLabel: this.props.config.parcelSearchFieldAlias,
                    bufferDistance: this.state.bufferDistance,
                    bufferUnit: this.state.bufferUnit,
                    onBufferChange: (distance: number, unit: string) => this.setState({ bufferDistance: distance, bufferUnit: unit }),
                    onApply: this.applyParcelGeometry,
                    onPickingChange: this.setParcelPicking,
                    addressType: this.state.labelType,
                    active: !this.state.collapsedSections['parcel-search-section'],
                    onSelectionChange: this.clearParcelMailingResults,
                    t: __t
                })
            ], { keepMounted: true }));
        }

        // Drawing tools card
        if (enableGeometrySelection && currentLayer) {
            const drawSectionChildren = [
                jsx('div', {
                    key: 'draw-tools',
                    role: 'toolbar',
                    'aria-label': __t("drawSelection"),
                    style: { display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '4px' },
                    children: [
                        ...drawTools.map(({ tool, icon, label }) =>
                            jsx(Button, {
                                key: tool,
                                icon: true,
                                size: 'sm',
                                type: this.state.currentTool === tool ? 'primary' : 'default',
                                onClick: () => this.activateDrawTool(tool as "polygon" | "point" | "rectangle" | "circle" | "polyline" | "multipoint"),
                                disabled: this.state.isPickingParcels || (this.state.isDrawing && this.state.currentTool !== tool),
                                title: __t("drawToLowerCaseSelection", { toLowerCase: label.toLowerCase() }),
                                'aria-label': __t("drawToLowerCaseSelection", { toLowerCase: label.toLowerCase() }),
                                'aria-pressed': this.state.currentTool === tool ? 'true' : 'false',
                                children: maskIcon(icon, 'i')
                            })
                        ),
                        // Add mode: add individual features to the existing selection
                        this.state.selections.length > 0 && jsx(Button, {
                            key: 'add-mode',
                            icon: true,
                            size: 'sm',
                            type: this.state.isAddMode ? 'primary' : 'default',
                            onClick: this.toggleAddMode,
                            disabled: this.state.isPickingParcels || this.state.isDrawing,
                            title: this.state.isAddMode ? __t("exitAddMode") : __t("addFeaturesToSelection"),
                            'aria-label': this.state.isAddMode ? __t("exitAddMode") : __t("addFeaturesToSelection"),
                            'aria-pressed': this.state.isAddMode ? 'true' : 'false',
                            children: jsx(CalciteIcon, { icon: 'plus', scale: 's' })
                        }),
                        // Delete mode: remove individual selection areas
                        this.state.selections.length > 0 && jsx(Button, {
                            key: 'delete-mode',
                            icon: true,
                            size: 'sm',
                            type: this.state.isDeleteMode ? 'danger' : 'default',
                            onClick: this.toggleDeleteMode,
                            disabled: this.state.isPickingParcels || this.state.isDrawing,
                            title: this.state.isDeleteMode ? __t("exitDeleteMode") : __t("removeIndividualSelectionAreas"),
                            'aria-label': this.state.isDeleteMode ? __t("exitDeleteMode") : __t("removeIndividualSelectionAreas"),
                            'aria-pressed': this.state.isDeleteMode ? 'true' : 'false',
                            children: jsx(CalciteIcon, { icon: 'trash', scale: 's' })
                        })
                    ]
                }),
                jsx('div', {
                    key: 'buffer-controls',
                    style: { display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px' },
                    children: [
                        jsx('span', {
                            key: 'buffer-label-inline',
                            'aria-hidden': 'true',
                            style: { ...smallLabelStyle, fontSize: '11px', flexShrink: 0 },
                            children: __t("buffer")
                        }),
                        jsx('div', {
                            key: 'buffer-input-wrap',
                            style: { width: '72px', flexShrink: 0 },
                            children: jsx(TextInput, {
                                id: this.bufferInputId,
                                type: 'number',
                                size: 'sm',
                                min: 0,
                                'aria-label': __t("bufferDistance"),
                                title: __t("bufferDistance"),
                                value: this.state.bufferDistance.toString(),
                                onChange: (e: any) => this.setState({ bufferDistance: Number(e.target.value) })
                            })
                        }),
                        jsx('div', {
                            key: 'buffer-unit-wrap',
                            style: { flex: 1, minWidth: 0 },
                            children: jsx(Select, {
                                id: this.bufferUnitId,
                                size: 'sm',
                                value: this.state.bufferUnit,
                                onChange: (e: any) => this.setState({ bufferUnit: e.target.value }),
                                title: __t("bufferDistanceUnit"),
                                'aria-label': __t("bufferDistanceUnit"),
                                children: ['feet', 'meters', 'kilometers', 'miles'].map(u => jsx(Option, { key: u, value: u, children: __t(`parcelUnit_${u}`) }))
                            })
                        })
                    ]
                })
            ];

            if (this.state.isDrawing) {
                const isMultipoint = this.state.currentTool === 'multipoint';
                const multipointCount = this.state.multipointLocations.length;

                const alertChildren: any[] = [
                    jsx('span', {
                        key: 'alert-text',
                        children: isMultipoint
                            ? __t("multipointMultipointCountPointSPlacedClick", { multipointCount: multipointCount })
                            : __t("drawingCurrentToolPressEscToCancel", { currentTool: this.state.currentTool })
                    })
                ];

                if (isMultipoint) {
                    // Second row of the banner: the buttons wrap under the text (11.3)
                    alertChildren.push(
                        jsx('div', {
                            key: 'multipoint-actions',
                            style: { display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' },
                            children: [
                                jsx(Button, {
                                    key: 'finish-multipoint',
                                    type: 'primary',
                                    size: 'sm',
                                    disabled: multipointCount === 0,
                                    onClick: this.finishMultipointDrawing,
                                    title: __t("finishMultipointSelection"),
                                    'aria-label': __t("finishMultipointSelectionWithMultipointCountPoints", { multipointCount: multipointCount }),
                                    children: __t("finishMultipointCount", { multipointCount: multipointCount })
                                }),
                                jsx(Button, {
                                    key: 'cancel-multipoint',
                                    type: 'default',
                                    size: 'sm',
                                    onClick: () => this.cancelDrawing(),
                                    title: __t("cancelMultipointSelection"),
                                    'aria-label': __t("cancelMultipointSelection"),
                                    style: { marginLeft: 'auto' },
                                    children: __t("cancel")
                                })
                            ]
                        })
                    );
                }

                drawSectionChildren.push(
                    jsx('div', {
                        key: 'drawing-alert',
                        role: 'status',
                        style: { ...bannerStyle(tokens.warning, tokens.warningBg), marginTop: '8px' },
                        children: alertChildren
                    })
                );
            }

            children.push(collapsibleCard('draw-section', __t("drawSelection"), drawSectionChildren));
        }

        // Review list: every selected record with its ID, name and address, and a Remove/Restore
        // button per row so users can leave specific records out of the export. The widget owns
        // the exclusions; ReviewList only presents them (WIDGETHANDOFF 11.1, 11.2, 12.7).
        if (reviewListOn && this.state.selections.length > 0 && currentFields) {
            // Same order as the export: the active Sort applies to the list too.
            const records = this.sortFeatures(this.getSelectedRecords(), currentFields, this.state.sortBy);
            const idField = (currentFields as any).recordId as string | undefined;
            const excluded = this.state.excludedKeys;
            const rows: ReviewRow[] = records.map((feature: any) => {
                const key = this.getRecordKey(feature);
                return {
                    key,
                    idValue: idField ? String(this.getFieldValue(feature.attributes, idField) ?? '').trim() : '',
                    lines: this.formatAddressLines(feature.attributes, currentFields).map((line: any) => String(line)),
                    isOut: !!excluded[key]
                };
            });
            children.push(collapsibleCard('review-list', __t('reviewListTitle'), [
                jsx(ReviewList, {
                    key: 'review',
                    rows,
                    filter: this.state.reviewFilter,
                    onFilterChange: (value: string) => this.setState({ reviewFilter: value }),
                    onToggle: this.toggleRecordExcluded,
                    onRestoreAll: this.restoreAllRecords,
                    busy: this.state.isGenerating,
                    t: __t
                })
            ]));
        }

        // Live label preview: what one label will look like with the current settings.
        {
            const fmtSpec = LABEL_FORMATS[this.state.labelFormat] || LABEL_FORMATS.avery5160;

            // Pick the first available feature for real preview data; fall back to sample text.
            let previewLines: string[] = [];
            const firstFeature = this.state.selections.length > 0
                ? this.state.selections[0].features[0]
                : null;

            if (firstFeature && currentFields) {
                // Apply the active sort first so the user sees the first label that will print
                const sorted = this.sortFeatures(
                    this.applyReviewExclusions(this.state.selections.flatMap(s => s.features)),
                    currentFields,
                    this.state.sortBy
                );
                const top = sorted[0];
                if (top) previewLines = this.formatAddressLines(top.attributes, currentFields);
            }

            const usingSample = previewLines.length === 0;
            if (usingSample) {
                previewLines = [__t("sampleRecipient"), __t("sampleStreet"), __t("sampleCityLine")];
            }

            // Scale: aim for a preview about 260px wide
            const targetMaxWidth = 260;
            const scale = Math.min(targetMaxWidth / fmtSpec.width, 1.4);
            const boxW = Math.round(fmtSpec.width * scale);
            const boxH = Math.round(fmtSpec.height * scale);
            // Let small font sizes (down to 5pt) scale in proportion in the preview
            const previewFontPx = Math.max(6, Math.round(this.state.fontSize * scale));

            children.push(collapsibleCard('preview-panel', __t("preview"), [
                jsx('div', {
                    key: 'preview-meta',
                    style: { fontSize: '11px', color: tokens.textSecondary, marginBottom: '8px' },
                    children: __t("toUpperCaseFontSizePtValue", { toUpperCase: this.state.labelFormat.toUpperCase(), fontSize: this.state.fontSize, value: usingSample ? ` · ${__t("sampleData")}` : '' })
                }),
                jsx('div', {
                    key: 'preview-stage',
                    style: {
                        display: 'flex',
                        justifyContent: 'center',
                        background: tokens.background,
                        border: `1px dashed ${tokens.divider}`,
                        borderRadius: tokens.radius,
                        padding: '10px'
                    },
                    children: jsx('div', {
                        key: 'preview-label',
                        'aria-label': __t("singleLabelPreview"),
                        style: {
                            width: `${boxW}px`,
                            height: `${boxH}px`,
                            border: `1px solid ${tokens.divider}`,
                            borderRadius: '2px',
                            background: tokens.surface,
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            alignItems: 'center',
                            padding: '4px',
                            fontFamily: 'Helvetica, Arial, sans-serif',
                            fontSize: `${previewFontPx}px`,
                            lineHeight: '1.2',
                            color: tokens.text,
                            overflow: 'hidden',
                            textAlign: 'center',
                            boxSizing: 'border-box'
                        },
                        // Mirror the PDF: wrap long lines when the "Wrap long lines"
                        // setting is on, otherwise keep one line with an ellipsis.
                        children: previewLines.map((line, i) => jsx('div', {
                            key: `pl-${i}`,
                            style: (this.props.config as any)?.wrapLongLines === true
                                ? { whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word', maxWidth: '100%' }
                                : { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' },
                            children: line
                        }))
                    })
                })
            ]));
        }

        // Export buttons: Print is the main action, the rest follow.
        const isBusy = this.state.isGenerating;
        const noSelection = !this.state.selections.length && !this.state.isDrawing;
        const actionButton = (key: string, icon: string, text: string, extra: any) => jsx(Button, {
            key,
            size: 'sm',
            type: 'default',
            ...extra,
            style: { ...iconTextStyle, ...(extra.style || {}) },
            children: [
                jsx(CalciteIcon, { key: 'i', icon, scale: 's', 'aria-hidden': 'true' }),
                jsx('span', { key: 'lbl', children: text })
            ]
        });

        children.push(jsx('div', {
            key: 'action-buttons',
            role: 'toolbar',
            'aria-label': __t("exportPrintAndClearActions"),
            style: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
            children: [
                actionButton('print-button', 'print', isBusy ? __t("working") : __t("printLabels"), {
                    type: 'primary',
                    onClick: this.executePrintPDFLabels,
                    disabled: isBusy,
                    title: __t("openThePdfAndPrintDirectly"),
                    'aria-label': __t("printLabels"),
                    'aria-busy': isBusy,
                    style: { flex: '1 1 130px' }
                }),
                actionButton('pdf-button', 'download', 'PDF', {
                    onClick: () => this.executeGeneratePDFLabels('download'),
                    disabled: isBusy,
                    title: __t("downloadAPdfOfTheLabels"),
                    'aria-label': __t("downloadPdf"),
                    'aria-busy': isBusy
                }),
                actionButton('csv-button', 'file', 'CSV', {
                    onClick: this.generateLabels,
                    disabled: isBusy,
                    title: __t("exportLabelsAsCsv"),
                    'aria-label': __t("exportCsv"),
                    'aria-busy': isBusy
                }),
                actionButton('clear-button', 'trash', __t("clear"), {
                    onClick: this.clearSelection,
                    disabled: noSelection,
                    title: __t("clearAllSelections"),
                    'aria-label': __t("clearSelection")
                })
            ]
        }));

        // The one polite live region for results (11.4). Every message the widget shows
        // is also written here, so screen readers hear it once.
        children.push(jsx('div', {
            key: 'live-region',
            role: 'status',
            'aria-live': 'polite',
            'aria-atomic': 'true',
            style: hiddenStyle,
            children: this.state.userMessage.type ? this.state.userMessage.text : ''
        }));

        // The visible message: a jimu-ui Alert pinned to the corner. It is hidden from
        // assistive technology because the live region above already carries the text.
        if (this.state.userMessage.type) {
            children.push(jsx('div', {
                key: 'user-message',
                'aria-hidden': 'true',
                style: {
                    position: 'fixed',
                    top: '16px',
                    right: '16px',
                    zIndex: 9999,
                    width: '300px',
                    maxWidth: 'calc(100vw - 32px)',
                    boxShadow: tokens.shadowHover,
                    borderRadius: tokens.radius
                },
                children: jsx(Alert, {
                    type: this.state.userMessage.type,
                    withIcon: true,
                    text: this.state.userMessage.text,
                    style: { width: '100%' }
                })
            }));
        }

        // Confirm dialog: the jimu-ui Modal family, the same one the help guide uses.
        if (this.state.showConfirmDialog.show) {
            children.push(jsx(Modal, {
                key: 'confirm-dialog',
                isOpen: true,
                centered: true,
                size: 'sm',
                toggle: this.hideConfirmDialog,
                children: [
                    jsx(ModalHeader, { key: 'confirm-title', toggle: this.hideConfirmDialog, children: __t("confirmationRequired") }),
                    jsx(ModalBody, { key: 'confirm-message', children: this.state.showConfirmDialog.message }),
                    jsx(ModalFooter, {
                        key: 'confirm-buttons',
                        children: [
                            jsx(Button, {
                                key: 'yes',
                                type: 'primary',
                                size: 'sm',
                                onClick: this.confirmAndExecute,
                                title: __t("confirmAndProceed"),
                                'aria-label': __t("confirmAndProceed"),
                                children: __t("yes")
                            }),
                            jsx(Button, {
                                key: 'cancel',
                                type: 'default',
                                size: 'sm',
                                onClick: this.hideConfirmDialog,
                                title: __t("cancelThisAction"),
                                'aria-label': __t("cancelThisAction"),
                                children: __t("cancel")
                            })
                        ]
                    })
                ]
            }));
        }

        // -- Partition + reorder into a sensible flow --------------------------------
        // 1. Header / map / layer status
        // 2. FIND FEATURES: address search, drawing tools, parcel selection
        // 3. CONFIGURE OUTPUT: format and font, partial sheet, options
        // 4. PREVIEW & EXPORT: review list, live preview, action buttons
        // 5. Overlays (live region, message, confirm dialog) stay last
        const partitioned: { header: any[]; find: any[]; configure: any[]; exportPart: any[]; overlay: any[] } = {
            header: [], find: [], configure: [], exportPart: [], overlay: []
        };
        const FIND_KEYS = new Set(SELECTION_ORDER);
        const CONFIGURE_KEYS = new Set(['output-settings', 'start-position']);
        const EXPORT_KEYS = new Set(['review-list', 'preview-panel', 'action-buttons']);
        const OVERLAY_KEYS = new Set(['live-region', 'user-message', 'confirm-dialog']);

        for (const c of children) {
            const k = (c && (c as any).key) || '';
            if (FIND_KEYS.has(k)) partitioned.find.push(c);
            else if (CONFIGURE_KEYS.has(k)) partitioned.configure.push(c);
            else if (EXPORT_KEYS.has(k)) partitioned.exportPart.push(c);
            else if (OVERLAY_KEYS.has(k)) partitioned.overlay.push(c);
            else partitioned.header.push(c);
        }

        partitioned.find.sort((a, b) => SELECTION_ORDER.indexOf(a.key) - SELECTION_ORDER.indexOf(b.key));
        const ordered: any[] = [...partitioned.header];
        if (partitioned.find.length) {
            ordered.push(sectionPill(__t("findFeatures"), 'sec-find'));
            ordered.push(...partitioned.find);
        }
        if (partitioned.configure.length) {
            ordered.push(sectionPill(__t("configureOutput"), 'sec-cfg'));
            ordered.push(...partitioned.configure);
        }
        if (partitioned.exportPart.length) {
            ordered.push(sectionPill(__t("previewExport"), 'sec-exp'));
            ordered.push(...partitioned.exportPart);
        }
        ordered.push(...partitioned.overlay);

        return jsx('div', {
            style: {
                height: '100%',
                padding: '10px',
                boxSizing: 'border-box',
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                background: tokens.background,
                overflow: 'hidden',
                color: tokens.text
            },
            className: 'jimu-widget widget-mailing-labels',
            role: 'region',
            'aria-label': __t("mailingLabelsWidget"),
            children: [
                jsx('div', {
                    key: 'workflow',
                    style: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto' },
                    children: ordered.filter(item => item.key !== 'action-buttons')
                }),
                jsx('div', {
                    key: 'export-footer',
                    style: { flex: '0 0 auto', paddingTop: '8px', background: tokens.background },
                    children: ordered.filter(item => item.key === 'action-buttons')
                })
            ]
        });
    }
}
