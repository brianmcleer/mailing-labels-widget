import { ImmutableObject } from 'jimu-core'
import { __t } from './runtime/i18n-t'

/**
 * Widget configuration interface
 * Simplified configuration for the Mailing Labels widget
 */
export interface Config {
  /** Show the question-mark button that opens the help guide. Undefined means on,
   *  so apps configured before this setting existed keep their help button. */
  showHelp?: boolean
  /** Show the runtime Review list (see selected records, remove some before export).
   *  Undefined means on. When off, the card, its help section and any removals are ignored. */
  enableReviewList?: boolean
  /** Offer "Mailing labels" as a data action to other widgets (Table, Select, a right-click menu).
   *  Off unless exactly true, so apps built before this setting existed are unchanged. */
  enableDataAction?: boolean
    /** Array of map widget IDs that this widget can connect to */
    useMapWidgetIds?: string[]

    /** Parcel selection (owner addresses only) */
    enableParcelSearch?: boolean
    /** Which configured address layer holds the parcel polygons. Default 'owner'. */
    parcelSearchLayer?: 'physical' | 'owner'
    parcelSearchField?: string
    /** Label shown above the parcel search box. Empty shows the field name. */
    parcelSearchFieldAlias?: string

    /** Selected layer ID for physical address data */
    selectedLayerId?: string

    /** Selected layer ID for owner address data (optional - can be same as selectedLayerId) */
    ownerLayerId?: string

    /**
     * Where the physical address layer comes from. 'map' (default) uses selectedLayerId,
     * a layer in the web map. 'external' uses selectedLayerUrl, a feature layer that is
     * not in the map, so the map stays free of extra layers.
     */
    selectedLayerSource?: 'map' | 'external'
    /** REST URL of the physical address layer when selectedLayerSource is 'external' */
    selectedLayerUrl?: string
    /** Data source picked in settings for the physical layer (app specific, not exported) */
    selectedLayerDataSource?: any
    /** Optional SQL filter for a physical layer that is not in the map, e.g. STATUS = 'Current' */
    selectedLayerWhere?: string
    /**
     * How records of a physical layer that is not in the map are found. 'shape' (default):
     * by their own shape. 'link': users select on a layer in the map (selectedLayerLinkLayerId)
     * and records are looked up where selectedLayerKeyField equals that layer's
     * selectedLayerLinkField. Needed for tables that have no shapes.
     */
    selectedLayerMatch?: 'shape' | 'link'
    selectedLayerLinkLayerId?: string
    selectedLayerLinkField?: string
    selectedLayerKeyField?: string

    /** Same three settings for the owner address layer */
    ownerLayerSource?: 'map' | 'external'
    ownerLayerUrl?: string
    ownerLayerDataSource?: any
    ownerLayerWhere?: string
    ownerLayerMatch?: 'shape' | 'link'
    ownerLayerLinkLayerId?: string
    ownerLayerLinkField?: string
    ownerLayerKeyField?: string

    /** Physical address field mappings */
    selectedFields?: FieldMappings

    /** Owner address field mappings (simplified - same structure as physical) */
    ownerFields?: FieldMappings

    /**
     * Names for the address parts, when the app builder renames them (Suburb, Postcode).
     * Used for the CSV column headings, the Sort list and the settings rows. Empty keeps the default.
     */
    fieldLabels?: {
        name?: string
        address1?: string
        address2?: string
        city?: string
        state?: string
        zip?: string
    }

    /** Whether geometry selection is enabled */
    enableGeometrySelection?: boolean

    /** Selection method for features */
    selectionMethod?: 'click' | 'draw' | 'both'

    /** Whether buffer is enabled for selections */
    bufferEnabled?: boolean

    /** Buffer distance for selections */
    bufferDistance?: number

    /** Buffer unit for selections */
    bufferUnit?: string

    /** Address type configuration */
    enabledAddressTypes?: {
        physical?: boolean
        owner?: boolean
    }

    /** Default address type */
    defaultAddressType?: 'physical' | 'owner'

    /** Whether to show field validation messages */
    showValidation?: boolean

    /** Maximum number of records to process */
    maxRecords?: number

    /** Whether to remove empty/blank address records from output */
    removeEmptyRecords?: boolean

    /** Whether to remove duplicate mailing labels from output */
    removeDuplicates?: boolean

    /** Whether to accept geometry from the Draw widget via custom event bridge */
    enableDrawWidgetIntegration?: boolean

    /**
     * Whether the widget suppresses map popups while it is open.
     * Default true (preserves original behavior). When false, map popups
     * remain enabled while the widget is open.
     */
    suppressMapPopups?: boolean

    /**
     * URL of an ArcGIS GeocodeServer to power the in-widget address search.
     * Example: https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer
     * If empty, the address search panel is hidden.
     */
    geocodeUrl?: string

    /**
     * Default value for the runtime "Sort" dropdown. Users can still change the
     * sort at runtime; this only controls what is selected when the widget opens.
     * Default 'none' (selection order).
     */
    defaultSortBy?: SortOption

    /**
     * When true, lines that are wider than the label (typically long owner
     * names) wrap onto additional lines, and the font steps down (5pt floor)
     * if the wrapped block would not fit the label height.
     * When false (default), each line stays on one line and is truncated with
     * an ellipsis at the label edge.
     */
    wrapLongLines?: boolean
}

/**
 * Label sort options offered in the runtime Sort dropdown
 */
export type SortOption = 'none' | 'name' | 'city' | 'state' | 'zip'

/**
 * Supported label formats
 */
export type LabelFormat = 'avery5160' | 'avery5161' | 'avery5162' | 'avery5163' | 'avery5164' | 'avery5165' | 'avery5167' | 'avery5168'

/**
 * Field mapping interface for address components
 */
export interface FieldMappings {
    /** Field for recipient name, or the first name when nameLast is set */
    name?: string

    /** Optional last name field, for data that splits names into two fields */
    nameLast?: string

    /** Custom text for name (when no field is available) */
    nameCustomText?: string

    /** Use custom text instead of field for name */
    useCustomName?: boolean

    /** Field for first address line */
    address1?: string

    /** Field for second address line (apt, suite, etc.) */
    address2?: string

    /** Field for city */
    city?: string

    /** Field for state/province */
    state?: string

    /** Field for postal/ZIP code */
    zip?: string

    /** Field for country (optional) */
    country?: string

    /** Field for company/organization name (optional) */
    company?: string

    /** ID shown first on each Review list row, such as the parcel ID (optional, not printed) */
    recordId?: string
}

/**
 * Label format specifications
 */
export interface LabelFormatSpec {
    /** Label width in points */
    width: number

    /** Label height in points */
    height: number

    /** Number of labels per row */
    labelsPerRow: number

    /** Number of rows per page */
    rowsPerPage: number

    /** Left margin in points */
    leftMargin: number

    /** Top margin in points */
    topMargin: number

    /** Horizontal spacing between labels */
    horizontalSpacing: number

    /** Vertical spacing between labels */
    verticalSpacing: number

    /** Description of the format */
    description: string
}

/**
 * Predefined label format specifications
 * Updated with accurate Avery specifications
 */
export const LABEL_FORMATS: Record<LabelFormat, LabelFormatSpec> = {
    avery5160: {
        width: 189, // 2.625 inches
        height: 72, // 1 inch
        labelsPerRow: 3,
        rowsPerPage: 10,
        leftMargin: 13.5,
        topMargin: 36,
        horizontalSpacing: 9,
        verticalSpacing: 0,
        get description () { return __t("avery516030Labels21") }
    },
    avery5161: {
        width: 288, // 4 inches
        height: 72, // 1 inch
        labelsPerRow: 2,
        rowsPerPage: 10,
        leftMargin: 14.25,
        topMargin: 36,
        horizontalSpacing: 13.5,
        verticalSpacing: 0,
        get description () { return __t("avery516120Labels41") }
    },
    avery5162: {
        width: 288, // 4 inches
        height: 96, // 1.33 inches
        labelsPerRow: 2,
        rowsPerPage: 7,
        leftMargin: 14.25,
        topMargin: 50.4,
        horizontalSpacing: 13.5,
        verticalSpacing: 0,
        get description () { return __t("avery516214Labels41") }
    },
    avery5163: {
        width: 288, // 4 inches
        height: 144, // 2 inches
        labelsPerRow: 2,
        rowsPerPage: 5,
        leftMargin: 14.25,
        topMargin: 36,
        horizontalSpacing: 11.5,
        verticalSpacing: 0,
        get description () { return __t("avery516310Labels42") }
    },
    avery5164: {
        width: 240, // 3.33 inches
        height: 288, // 4 inches
        labelsPerRow: 2,
        rowsPerPage: 3,
        leftMargin: 14.25,
        topMargin: 36,
        horizontalSpacing: 13.5,
        verticalSpacing: 0,
        get description () { return __t("avery51646Labels34") }
    },
    avery5165: {
        width: 576, // 8 inches usable
        height: 720, // 10 inches usable
        labelsPerRow: 1,
        rowsPerPage: 1,
        leftMargin: 18,
        topMargin: 36,
        horizontalSpacing: 0,
        verticalSpacing: 0,
        get description () { return __t("avery51651FullSheetLabel") }
    },
    avery5167: {
        width: 126, // 1.75 inches
        height: 36, // 0.5 inches
        labelsPerRow: 4,
        rowsPerPage: 20,
        leftMargin: 21,
        topMargin: 36,
        horizontalSpacing: 22,
        verticalSpacing: 0,
        get description () { return __t("avery516780ReturnAddressLabels") }
    },
    avery5168: {
        width: 252, // 3.5 inches
        height: 360, // 5 inches
        labelsPerRow: 2,
        rowsPerPage: 2,
        leftMargin: 54,
        topMargin: 36,
        horizontalSpacing: 0,
        verticalSpacing: 0,
        get description () { return __t("avery51684ShippingLabels3") }
    }
}

/**
 * Default widget configuration
 */
export const DEFAULT_CONFIG: Config = {
    enableParcelSearch: false,
    parcelSearchLayer: 'owner',
    parcelSearchField: '',
    parcelSearchFieldAlias: '',
    useMapWidgetIds: [],
    selectedLayerId: '',
    ownerLayerId: '',
    selectedLayerSource: 'map',
    selectedLayerUrl: '',
    ownerLayerSource: 'map',
    ownerLayerUrl: '',
    selectedFields: {
        name: '',
        nameCustomText: '',
        useCustomName: false,
        address1: '',
        address2: '',
        city: '',
        state: '',
        zip: '',
        country: '',
        company: ''
    },
    ownerFields: {
        name: '',
        nameCustomText: '',
        useCustomName: false,
        address1: '',
        address2: '',
        city: '',
        state: '',
        zip: '',
        country: '',
        company: ''
    },
    enabledAddressTypes: {
        physical: true,
        owner: true
    },
    defaultAddressType: 'physical',
    enableGeometrySelection: true,
    selectionMethod: 'both',
    bufferEnabled: false,
    bufferDistance: 0,
    bufferUnit: 'feet',
    showValidation: true,
    maxRecords: 2000,
    removeEmptyRecords: true,
    removeDuplicates: false,
    suppressMapPopups: true,
    geocodeUrl: '',
    defaultSortBy: 'none',
    wrapLongLines: false
}

/**
 * Widget state interface for runtime component
 */
export interface WidgetState {
    /** Current map view */
    mapView?: any

    /** Selected layer from the map */
    selectedLayer?: any

    /** Owner layer from the map (can be same as selectedLayer) */
    ownerLayer?: any

    /** Available layers in the map */
    availableLayers: LayerInfo[]

    /** Current field mappings for physical addresses */
    selectedFields: FieldMappings

    /** Current field mappings for owner addresses */
    ownerFields: FieldMappings

    /** Available fields in the selected layer */
    availableFields: FieldInfo[]

    /** Available fields in the owner layer */
    ownerAvailableFields: FieldInfo[]

    /** Whether labels are being generated */
    isGenerating: boolean

    /** Whether drawing mode is active */
    isDrawing: boolean

    /** Selected geometries for spatial filtering */
    selectedGeometries: any[]

    /** Number of features selected */
    selectedFeatureCount: number

    /** Graphics layer for visualizations */
    graphicsLayer?: any

    /** Current drawing tool */
    currentTool: string

    /** Map connection status */
    mapConnectionStatus: 'connecting' | 'connected' | 'error' | null

    /** Error message if any */
    errorMessage?: string

    /** Drawing points for polygon creation */
    drawingPoints: any[]

    /** Active drawing graphics */
    activeDrawingGraphics: any[]

    /** User message display */
    userMessage: { type: 'success' | 'error' | 'warning' | 'info' | null, text: string }

    /** Confirmation dialog state */
    showConfirmDialog: { show: boolean, message: string, onConfirm: () => void }

    /** Buffer distance for selections */
    bufferDistance: number

    /** Buffer unit for selections */
    bufferUnit: string

    /** Highlight handles for feature highlighting */
    highlightHandles: any[]

    /** Selected features */
    selectedFeatures: any[]

    /** Current label format */
    labelFormat: LabelFormat

    /** Current font size */
    fontSize: number

    /** Whether widget is open */
    widgetOpen: boolean

    /** Current label type selection */
    labelType: 'physical' | 'owner'

    /** Validation errors */
    validationErrors: string[]

    /** Whether to remove empty/blank address records from output */
    removeEmptyRecords: boolean

    /** Whether to remove duplicate mailing labels from output */
    removeDuplicates: boolean

    /** Number of records that will be processed */
    recordCount?: number
}

/**
 * Layer information interface
 */
export interface LayerInfo {
    /** Layer ID */
    id: string

    /** Layer title/name */
    title: string

    /** Reference to the actual layer object */
    layer: any

    /** Layer type */
    type: string

    /** Whether the layer is visible */
    visible: boolean

    /** Number of features in the layer */
    featureCount?: number
}

/**
 * Field information interface
 */
export interface FieldInfo {
    /** Field name */
    name: string

    /** Field alias (display name) */
    alias: string

    /** Field data type */
    type: string

    /** Field length */
    length?: number

    /** Whether the field is nullable */
    nullable?: boolean

    /** Whether the field is editable */
    editable?: boolean
}

/**
 * PDF generation options
 */
export interface PDFOptions {
    /** Label format specification */
    format: LabelFormatSpec

    /** Font size */
    fontSize: number

    /** Include header */
    includeHeader: boolean

    /** Header text */
    headerText?: string

    /** Maximum records to process */
    maxRecords: number

    /** Field mappings to use */
    fieldMappings: FieldMappings

    /** Label type being generated */
    labelType: 'physical' | 'owner'
}

/**
 * Validation result interface
 */
export interface ValidationResult {
    /** Whether validation passed */
    isValid: boolean

    /** Array of error messages */
    errors: string[]

    /** Array of warning messages */
    warnings: string[]
}

/**
 * Immutable config type for use with jimu-core
 */
export type IMConfig = ImmutableObject<Config>