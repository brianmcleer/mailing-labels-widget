import ParcelSearchSettings from './ParcelSearchSettings'
﻿import { AllWidgetSettingProps } from 'jimu-for-builder'
import { MapWidgetSelector, SettingSection, SettingRow } from 'jimu-ui/advanced/setting-components'
import { TextInput, Label, Switch, Select, Option, Button, Checkbox, Alert } from 'jimu-ui'
import { React, Immutable, DataSourceManager, DataSourceTypes, getAppStore } from 'jimu-core'
import { MapViewManager } from 'jimu-arcgis'
import __i18nDefaults from './translations/default'
import { __setIntl, __tc } from './i18n-t'
import { LabelKey, LABEL_KEYS, LABEL_MAX_LENGTH, customLabel } from '../runtime/field-labels'
import { LayerKind, layerConfigKeys, layerKey, layerSource, layerWhere, layerLink, normalizeLayerUrl, isExternalKey, urlOfKey, describeLayerDefinition } from '../runtime/layer-source'
let __i18nIntl: any = null
/** Provided by the Experience Builder bundler; declared here because the widget tsconfig loads no ambient types. */
declare const require: any
/** Module translator: app language via the widget intl, English from default.ts, {name} values filled. */
const __t = (id: string, values?: { [key: string]: any }): string => {
  const msg: string = (__i18nDefaults as any)[id] ?? id
  if (__i18nIntl && typeof __i18nIntl.formatMessage === 'function') {
    try { return __i18nIntl.formatMessage({ id, defaultMessage: msg }, values) } catch (e) { }
  }
  return msg.replace(/\{(\w+)\}/g, (m: string, k: string) => (values && values[k] != null ? String(values[k]) : m))
}


interface Config {
    showHelp?: boolean
    enableReviewList?: boolean
    enableDataAction?: boolean
    useMapWidgetIds?: string[] | any // Allow both regular array and ImmutableArray
    enableParcelSearch?: boolean
    parcelSearchLayer?: 'physical' | 'owner'
    parcelSearchField?: string
    parcelSearchFieldAlias?: string
    /** Names the app builder gave the address parts (see runtime/field-labels.ts) */
    fieldLabels?: { [key: string]: string }
    selectedLayerId?: string
    ownerLayerId?: string // Separate layer for owner addresses
    // Layers that are not in the map (see runtime/layer-source.ts)
    selectedLayerSource?: 'map' | 'external'
    selectedLayerUrl?: string
    selectedLayerDataSource?: any
    selectedLayerWhere?: string
    selectedLayerMatch?: 'shape' | 'link'
    selectedLayerLinkLayerId?: string
    selectedLayerLinkField?: string
    selectedLayerKeyField?: string
    ownerLayerSource?: 'map' | 'external'
    ownerLayerUrl?: string
    ownerLayerDataSource?: any
    ownerLayerWhere?: string
    ownerLayerMatch?: 'shape' | 'link'
    ownerLayerLinkLayerId?: string
    ownerLayerLinkField?: string
    ownerLayerKeyField?: string
    /** Legacy: a "Selection layer" setting that the widget never used. Kept so old configs still load. */
    selectionLayerId?: string
    selectedFields?: {
        name: string
        nameCustomText: string
        useCustomName: boolean
        address1: string
        address2: string
        city: string
        state: string
        zip: string
    }
    // Owner address fields (same structure as physical)
    ownerFields?: {
        name: string
        nameCustomText: string
        useCustomName: boolean
        address1: string
        address2: string
        city: string
        state: string
        zip: string
    }
    // Address type configuration
    enabledAddressTypes?: {
        physical?: boolean
        owner?: boolean
    }
    defaultAddressType?: 'physical' | 'owner'
    enableGeometrySelection?: boolean
    selectionMethod?: 'click' | 'draw' | 'both'
    enableDrawWidgetIntegration?: boolean
    suppressMapPopups?: boolean
    geocodeUrl?: string
    defaultSortBy?: 'none' | 'name' | 'city' | 'state' | 'zip'
    wrapLongLines?: boolean
}

type SettingProps = AllWidgetSettingProps<Config> & {
    id: string
    useMapWidgetIds?: string[] | any
}

/** What the settings panel knows about a layer that is not in the map, by service URL. */
interface ExternalLayerInfo {
    status: 'loading' | 'ok' | 'error'
    title: string
    geometryType: string
    fields: any[]
    message: string
}

const ADDRESS_KINDS: LayerKind[] = ['physical', 'owner']

interface State {
    config: Config
    externalInfo: { [url: string]: ExternalLayerInfo }
    /** Result of the last Check filter click, by address type. */
    filterCheck: { [kind: string]: { status: 'checking' | 'ok' | 'error', text: string } }
    DataSourceSelector: any
    availableLayers: any[]
    availableFields: any[]
    ownerAvailableFields: any[] // Fields for owner layer
    selectedLayer: any
    ownerSelectedLayer: any // Selected owner layer
    isLoadingLayers: boolean
    layerLoadError: string | null
    geocodeTestStatus: 'idle' | 'testing' | 'ok' | 'error'
    geocodeTestMessage: string
    importExportStatus: string | null
    importExportFailed: boolean
}

export default class Setting extends React.PureComponent<SettingProps, State> {
    /**
     * Visual Studio can resolve `React.PureComponent` as an incomplete type when
     * following Experience Builder 1.21's pnpm symlinks. These declarations are
     * erased by TypeScript and only restore the inherited React instance members
     * for editor analysis; they do not emit fields or change runtime behavior.
     */
    declare readonly props: Readonly<SettingProps>
    declare state: Readonly<State>
    declare setState: (
        state: Partial<State> | ((prevState: Readonly<State>, props: Readonly<SettingProps>) => Partial<State> | State | null),
        callback?: () => void
    ) => void

    private mapViewManager: any

    constructor(props: SettingProps) {
        super(props)
        this.state = {
            config: props.config || {
                selectedFields: {
                    name: '',
                    nameCustomText: '',
                    useCustomName: false,
                    address1: '',
                    address2: '',
                    city: '',
                    state: '',
                    zip: ''
                },
                // Initialize owner address fields
                ownerFields: {
                    name: '',
                    nameCustomText: '',
                    useCustomName: false,
                    address1: '',
                    address2: '',
                    city: '',
                    state: '',
                    zip: ''
                },
                enabledAddressTypes: {
                    physical: true,
                    owner: true
                },
                defaultAddressType: 'physical',
                enableGeometrySelection: false,
                selectionMethod: 'click'
            },
            externalInfo: {},
            filterCheck: {},
            DataSourceSelector: null,
            availableLayers: [],
            availableFields: [],
            ownerAvailableFields: [],
            selectedLayer: null,
            ownerSelectedLayer: null,
            isLoadingLayers: false,
            layerLoadError: null,
            geocodeTestStatus: 'idle',
            geocodeTestMessage: '',
            importExportStatus: null,
            importExportFailed: false
        }
    }

    private unmounted = false

    componentDidMount() {
        // The data picker is loaded on demand so the panel still opens if that bundle is slow.
        // @ts-ignore -- Experience Builder resolves this builder module at runtime.
        import('jimu-ui/advanced/data-source-selector').then((mod: any) => {
            const picker = mod?.DataSourceSelector ?? mod?.default?.DataSourceSelector ?? null
            if (picker && !this.unmounted) this.setState({ DataSourceSelector: picker })
        }).catch(() => { /* The REST URL box still works without the picker. */ })

        ADDRESS_KINDS.forEach(kind => this.loadExternalInfoFor(this.state.config, kind))

        // Give maps more time to initialize when there are multiple maps
        setTimeout(() => {
            this.loadLayersFromMap()
        }, 2000) // First try after 2s

        setTimeout(() => {
            this.loadLayersFromMap()
        }, 5000) // Second try after 5s

        setTimeout(() => {
            this.loadLayersFromMap()
        }, 10000) // Third try after 10s
    }

    componentWillUnmount() {
        this.unmounted = true
    }

    componentDidUpdate(prevProps: SettingProps, prevState?: State) {
        if (prevProps.config?.useMapWidgetIds !== this.props.config?.useMapWidgetIds) {
            setTimeout(() => {
                this.loadLayersFromMap()
            }, 1000)
        }
        // Read the layer definition whenever an address type points at a new layer outside the map.
        if (prevState && prevState.config !== this.state.config) {
            ADDRESS_KINDS.forEach(kind => {
                if (layerKey(prevState.config, kind) !== layerKey(this.state.config, kind)) {
                    this.loadExternalInfoFor(this.state.config, kind)
                }
            })
        }
    }

    // ---------------------------------------------------------------
    // Address layers that are not in the map
    // ---------------------------------------------------------------

    private setExternalInfo = (url: string, info: ExternalLayerInfo) => {
        if (this.unmounted) return
        this.setState(prev => ({ externalInfo: { ...prev.externalInfo, [url]: info } }))
    }

    /**
     * A token for services of the signed-in portal. Public services need none.
     * SessionManager is read lazily instead of imported by name: a named import of
     * something an Experience Builder build does not export fails the whole settings
     * bundle, and here the worst case is only an unsigned request (WIDGETHANDOFF Section 2).
     */
    private tokenFor = async (url: string): Promise<string> => {
        try {
            const core: any = require('jimu-core')
            const session: any = core?.SessionManager?.getInstance?.()?.getSessionByUrl?.(url)
            if (!session) return ''
            const token = typeof session.getToken === 'function' ? await session.getToken(url) : session.token
            return typeof token === 'string' ? token : ''
        } catch (error) {
            return ''
        }
    }

    /**
     * Ask an ArcGIS REST endpoint for JSON. A token goes in a POST form body, never in the
     * address, where it would end up in browser history, proxy and server logs. Public
     * services are asked with a plain GET.
     */
    private restRequest = async (url: string, params: { [key: string]: string }): Promise<Response> => {
        const token = await this.tokenFor(url)
        const body = new URLSearchParams({ ...params, f: 'json' })
        if (!token) return fetch(`${url}?${body.toString()}`, { method: 'GET' })
        body.set('token', token)
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })
    }

    private fetchLayerDefinition = async (url: string): Promise<any> => {
        const resp = await this.restRequest(url, {})
        if (!resp.ok) throw new Error('layerSourceLoadFailed')
        const data = await resp.json()
        // ArcGIS error responses come back as 200s with an `error` payload
        if (data?.error) throw new Error('layerSourceLoadFailed')
        return data
    }

    /** Fallback when the service cannot be read directly: use what the app's data source already knows. */
    private definitionFromDataSource = async (dataSourceId: string): Promise<any> => {
        const ds: any = DataSourceManager.getInstance().getDataSource(dataSourceId)
        if (!ds) return null
        await ds.ready?.()
        const definition = ds.getLayerDefinition?.()
        return Array.isArray(definition?.fields) ? definition : null
    }

    private loadExternalInfoFor = (config: any, kind: LayerKind) => {
        const key = layerKey(config, kind)
        if (!isExternalKey(key)) return
        this.loadExternalInfo(urlOfKey(key), config?.[layerConfigKeys(kind).dataSource]?.dataSourceId)
    }

    private loadExternalInfo = async (url: string, dataSourceId?: string) => {
        const known = this.state.externalInfo[url]
        if (!url || (known && known.status !== 'error')) return
        const empty = { title: '', geometryType: '', fields: [], message: '' }
        this.setExternalInfo(url, { ...empty, status: 'loading' })
        try {
            let definition: any = null
            try {
                definition = await this.fetchLayerDefinition(url)
            } catch (error) {
                definition = dataSourceId ? await this.definitionFromDataSource(dataSourceId) : null
                if (!definition) throw error
            }
            const info = describeLayerDefinition(definition, url)
            this.setExternalInfo(url, { status: 'ok', title: info.title, geometryType: info.geometryType, fields: info.fields, message: '' })
        } catch (error: any) {
            this.setExternalInfo(url, {
                ...empty,
                status: 'error',
                message: error?.message === 'layerSourceNotALayer' ? __t('layerSourceNotALayer') : __t('layerSourceLoadFailed')
            })
        }
    }

    /** Data sources this widget uses: one per address type that points at app data outside the map. */
    private collectUseDataSources = (config: any): any[] => {
        const list: any[] = []
        ADDRESS_KINDS.forEach(kind => {
            const picked = layerSource(config, kind) === 'external' ? config?.[layerConfigKeys(kind).dataSource] : null
            const plain = picked && typeof picked.asMutable === 'function' ? picked.asMutable({ deep: true }) : picked
            if (plain?.dataSourceId && !list.some(item => item.dataSourceId === plain.dataSourceId)) list.push(plain)
        })
        return list
    }

    /** Save layer settings and keep the widget's data source list in step, in one change. */
    private updateLayerConfig = (updates: Partial<Config>) => {
        const newConfig = { ...this.state.config, ...updates }
        this.setState({ config: newConfig })
        this.props.onSettingChange({
            id: this.props.id,
            config: newConfig,
            useDataSources: this.collectUseDataSources(newConfig)
        })
    }

    onLayerSourceChange = (kind: LayerKind, value: string) => {
        this.updateLayerConfig({ [layerConfigKeys(kind).source]: value === 'external' ? 'external' : 'map' } as any)
    }

    onExternalUrlChange = (kind: LayerKind, value: string) => {
        const keys = layerConfigKeys(kind)
        // A typed URL replaces any data picked from the list.
        this.clearFilterCheck(kind)
        this.updateLayerConfig({ [keys.url]: (value || '').trim(), [keys.dataSource]: undefined } as any)
    }

    private clearFilterCheck = (kind: LayerKind) => {
        if (this.state.filterCheck[kind]) this.setState(prev => ({ filterCheck: { ...prev.filterCheck, [kind]: undefined } }))
    }

    onExternalWhereChange = (kind: LayerKind, value: string) => {
        this.clearFilterCheck(kind)
        this.updateLayerConfig({ [layerConfigKeys(kind).where]: value || '' } as any)
    }

    /** Ask the service how many records the filter leaves, so a typo shows up here and not at runtime. */
    checkExternalWhere = async (kind: LayerKind) => {
        const url = urlOfKey(layerKey(this.state.config, kind))
        if (!url) return
        const where = layerWhere(this.state.config, kind) || '1=1'
        const set = (status: 'checking' | 'ok' | 'error', text: string) => {
            if (!this.unmounted) this.setState(prev => ({ filterCheck: { ...prev.filterCheck, [kind]: { status, text } } }))
        }
        set('checking', __t('layerFilterChecking'))
        try {
            const resp = await this.restRequest(`${url}/query`, { where, returnCountOnly: 'true' })
            const data = resp.ok ? await resp.json() : null
            if (!data || data.error || typeof data.count !== 'number') { set('error', __t('layerFilterRejected')); return }
            set('ok', __t('layerFilterCount', { count: data.count }))
        } catch (error) {
            set('error', __t('layerFilterRejected'))
        }
    }

    onExternalDataSourceChange = async (kind: LayerKind, picked: any) => {
        const keys = layerConfigKeys(kind)
        const list: any[] = picked && typeof picked.asMutable === 'function' ? picked.asMutable({ deep: true }) : picked
        const selected = Array.isArray(list) ? list[0] : null
        this.clearFilterCheck(kind)
        if (!selected?.dataSourceId) {
            this.updateLayerConfig({ [keys.url]: '', [keys.dataSource]: undefined, [keys.where]: '' } as any)
            return
        }
        let url = ''
        let where = ''
        try {
            const ds: any = DataSourceManager.getInstance().getDataSource(selected.dataSourceId)
            if (ds) {
                await ds.ready?.()
                url = ds.getDataSourceJson?.()?.url || ds.url || ds.layer?.url || ''
                // Data added to the app can carry its own filter (a data view, for example). Bring it along.
                const own = String(ds.getCurrentQueryParams?.()?.where || ds.getConfigQueryParams?.()?.where || '').trim()
                where = own === '1=1' ? '' : own
            }
        } catch (error) {
            url = url || ''
        }
        this.updateLayerConfig({ [keys.url]: url, [keys.dataSource]: selected, [keys.where]: where } as any)
    }

    /** Fields of a layer in the map, for the matching field list. */
    private mapLayerFields = (layerId: string): any[] => {
        const entry = this.state.availableLayers.find(item => item.id === layerId)
        const fields = entry?.layer?.fields
        if (!fields && entry?.layer?.load && entry.layer.loaded === false) {
            // Loaded layers answer at once; a layer still loading fills the list when it is ready.
            entry.layer.load().then(() => { if (!this.unmounted) this.forceUpdate() }).catch(() => { /* list stays empty */ })
        }
        return (fields || []).map((field: any) => ({ name: field.name, alias: field.alias || field.name, type: field.type }))
    }

    onLayerMatchChange = (kind: LayerKind, value: string) => {
        this.updateLayerConfig({ [layerConfigKeys(kind).match]: value === 'link' ? 'link' : 'shape' } as any)
    }

    onLayerLinkChange = (kind: LayerKind, part: 'linkLayerId' | 'linkField' | 'keyField', value: string) => {
        const keys = layerConfigKeys(kind)
        // A new map layer has other fields, so its field choice starts over.
        const extra = part === 'linkLayerId' ? { [keys.linkField]: '' } : {}
        this.updateLayerConfig({ [keys[part]]: value || '', ...extra } as any)
    }

    /** Fields to offer in the field mapping for an address type, wherever its layer lives. */
    private fieldsFor = (kind: LayerKind): any[] => {
        const key = layerKey(this.state.config, kind)
        if (isExternalKey(key)) return this.state.externalInfo[urlOfKey(key)]?.fields || []
        return kind === 'physical' ? this.state.availableFields : this.state.ownerAvailableFields
    }

    waitForMapView = (mapWidgetId: string, timeout: number): Promise<any> => {
        return new Promise((resolve) => {
            const startTime = Date.now()
            let attempts = 0

            const checkMapView = () => {
                attempts++
                console.log(`Attempt ${attempts}: Checking for map view...`)

                // Check if we've exceeded timeout
                if (Date.now() - startTime > timeout) {
                    console.error('Timeout waiting for map view')
                    resolve(null)
                    return
                }

                // Try multiple approaches to get map view
                let jimuMapView = null

                // Approach 1: Direct from MapViewManager with exact ID
                try {
                    jimuMapView = MapViewManager.getInstance().getJimuMapViewById(mapWidgetId)
                    if (jimuMapView?.view?.ready) {
                        console.log('Found via MapViewManager with exact ID!')
                        resolve(jimuMapView)
                        return
                    }
                } catch (error) {
                    console.log('MapViewManager direct lookup error:', error)
                }

                // Approach 2: Check all available map views
                try {
                    const allMapViews = MapViewManager.getInstance().getAllJimuMapViews()
                    const availableMapViewIds = Object.keys(allMapViews)
                    console.log('All available map views:', availableMapViewIds)

                    // Try exact match first
                    if (allMapViews[mapWidgetId]) {
                        jimuMapView = allMapViews[mapWidgetId]
                        if (jimuMapView?.view?.ready) {
                            console.log('Found exact match in all map views!')
                            resolve(jimuMapView)
                            return
                        }
                    }

                    // Try to find a map view that's actually ready
                    for (const viewId of availableMapViewIds) {
                        const mapView = allMapViews[viewId]
                        if (mapView?.view?.ready) {
                            console.log(`Found ready map view: ${viewId}`)
                            jimuMapView = mapView

                            // If this matches our target ID, great!
                            if (viewId === mapWidgetId) {
                                console.log('This is our target map!')
                                resolve(jimuMapView)
                                return
                            }
                        }
                    }

                    // If we found a ready map view but it's not our target, 
                    // and we're past 10 seconds, use it anyway
                    if (jimuMapView && Date.now() - startTime > 10000) {
                        console.log('Using available ready map view after 10s wait')
                        resolve(jimuMapView)
                        return
                    }

                } catch (error) {
                    console.log('getAllJimuMapViews error:', error)
                }

                // Approach 3: From app store widgets state
                try {
                    const appState = getAppStore().getState()
                    const mapWidgetState = appState?.widgetsState?.[mapWidgetId]
                    if (mapWidgetState?.jimuMapView?.view?.ready) {
                        jimuMapView = mapWidgetState.jimuMapView
                        console.log('Found via app store!')
                        resolve(jimuMapView)
                        return
                    }
                } catch (error) {
                    console.log('App store error:', error)
                }

                // If we have a map view but it's not ready yet, keep waiting
                if (jimuMapView && !jimuMapView.view?.ready) {
                    console.log('Map view exists but not ready yet...')
                } else {
                    console.log('Still waiting for map view...')
                }

                // Check again after delay
                setTimeout(checkMapView, 2000) // Check every 2 seconds
            }

            checkMapView()
        })
    }

    waitForMapLoad = (jimuMapView: any, timeout: number): Promise<void> => {
        return new Promise((resolve) => {
            const startTime = Date.now()

            const checkMapLoad = () => {
                // Check timeout
                if (Date.now() - startTime > timeout) {
                    console.error('Timeout waiting for map to load')
                    resolve()
                    return
                }

                // Check if map and view are ready
                if (jimuMapView?.view?.map && jimuMapView.view.ready) {
                    console.log('Map is ready!')
                    resolve()
                } else {
                    console.log('Waiting for map to load...')
                    setTimeout(checkMapLoad, 500)
                }
            }

            checkMapLoad()
        })
    }

    loadLayersFromMap = async () => {
        const { useMapWidgetIds } = this.props.config || {}
        console.log('Loading layers from map...', useMapWidgetIds)

        // Handle both regular array and ImmutableArray
        const mapWidgetIdsArray = Array.isArray(useMapWidgetIds) ? useMapWidgetIds :
            useMapWidgetIds?.asMutable ? useMapWidgetIds.asMutable() : []

        if (!mapWidgetIdsArray || mapWidgetIdsArray.length === 0) {
            console.log('No map widget IDs configured')
            return
        }

        this.setState({
            isLoadingLayers: true,
            layerLoadError: null
        })

        try {
            const mapWidgetId = mapWidgetIdsArray[0]
            console.log('Map widget ID:', mapWidgetId)

            // Use Promise-based approach to wait for map view
            const jimuMapView = await this.waitForMapView(mapWidgetId, 30000) // 30 second timeout

            if (!jimuMapView) {
                console.error('Failed to get map view after 30 seconds')
                this.setState({
                    isLoadingLayers: false,
                    layerLoadError: __t('mapConnectFailed'),
                    availableLayers: []
                })
                return
            }

            console.log('Found jimuMapView:', jimuMapView)

            // Wait for map to be fully loaded
            await this.waitForMapLoad(jimuMapView, 15000) // 15 second timeout

            console.log('Map available, loading layers...')

            // Get all layers from the map
            const allLayers = jimuMapView.view.map.allLayers || jimuMapView.view.map.layers
            console.log('All layers:', allLayers)

            if (!allLayers) {
                console.log('No layers found in map')
                this.setState({
                    isLoadingLayers: false,
                    layerLoadError: __t('mapHasNoLayers'),
                    availableLayers: []
                })
                return
            }

            // Convert to array and filter for feature layers
            const layerArray = allLayers.toArray ? allLayers.toArray() : Array.from(allLayers)
            console.log(`Processing ${layerArray.length} layers...`)

            const featureLayers = layerArray
                .filter((layer: any, index: number) => {
                    if (index % 50 === 0) console.log(`Processing layer ${index + 1}/${layerArray.length}`)
                    return layer.type === 'feature' || layer.declaredClass?.includes('FeatureLayer')
                })
                .map((layer: any) => ({
                    id: layer.id,
                    title: layer.title || layer.name || __t("layerId", { id: layer.id }),
                    layer: layer
                }))

            console.log(`Found ${featureLayers.length} feature layers out of ${layerArray.length} total layers`)

            this.setState({
                availableLayers: featureLayers,
                isLoadingLayers: false,
                layerLoadError: null
            })

            // If we have a selected layer, load its fields
            if (this.props.config?.selectedLayerId) {
                const selectedLayer = featureLayers.find(l => l.id === this.props.config.selectedLayerId)
                if (selectedLayer) {
                    this.loadFieldsForLayer(selectedLayer, 'physical')
                }
            }

            // If we have a selected owner layer, load its fields
            if (this.props.config?.ownerLayerId) {
                const ownerLayer = featureLayers.find(l => l.id === this.props.config.ownerLayerId)
                if (ownerLayer) {
                    this.loadFieldsForLayer(ownerLayer, 'owner')
                }
            }

        } catch (error) {
            console.error('Error loading layers from map:', error)
            this.setState({
                isLoadingLayers: false,
                layerLoadError: __t('errorWithDetail', { detail: __tc(error.message, "unknownErrorOccurredWhileLoadingLayers") }),
                availableLayers: []
            })
        }
    }

    loadFieldsForLayer = async (layer: any, layerType: 'physical' | 'owner' = 'physical') => {
        console.log(`Loading fields for ${layerType} layer:`, layer)

        try {
            let fields = []

            // Try multiple approaches to get fields
            if (layer.layer.fields) {
                fields = layer.layer.fields
            } else if (layer.layer.getSchema) {
                const schema = await layer.layer.getSchema()
                fields = schema?.fields || []
            } else if (layer.layer.loaded) {
                fields = layer.layer.fields || []
            } else {
                // Load the layer first
                await layer.layer.load()
                fields = layer.layer.fields || []
            }

            console.log(`${layerType} fields found:`, fields)

            if (layerType === 'physical') {
                this.setState({
                    availableFields: fields,
                    selectedLayer: layer
                })
            } else {
                this.setState({
                    ownerAvailableFields: fields,
                    ownerSelectedLayer: layer
                })
            }

        } catch (error) {
            console.error(`Error loading fields for ${layerType} layer:`, error)
            if (layerType === 'physical') {
                this.setState({ availableFields: [] })
            } else {
                this.setState({ ownerAvailableFields: [] })
            }
        }
    }

    onMapWidgetSelected = (useMapWidgetIds: string[]) => {
        console.log('Map widget selected:', useMapWidgetIds)
        // Convert to ImmutableArray for Jimu compatibility
        const immutableIds = Immutable(useMapWidgetIds)
        this.updateConfig({ useMapWidgetIds: immutableIds })

        // Clear previous selections
        this.setState({
            availableLayers: [],
            availableFields: [],
            ownerAvailableFields: [],
            selectedLayer: null,
            ownerSelectedLayer: null,
            isLoadingLayers: false,
            layerLoadError: null
        })

        // Load layers after a brief delay
        setTimeout(() => {
            this.loadLayersFromMap()
        }, 1000)
    }

    onLayerChange = async (evt: React.ChangeEvent<HTMLSelectElement>) => {
        const layerId = evt.target.value
        console.log('Physical layer changed to:', layerId)

        this.updateConfig({ selectedLayerId: layerId })

        if (layerId) {
            const layer = this.state.availableLayers.find(l => l.id === layerId)
            if (layer) {
                await this.loadFieldsForLayer(layer, 'physical')
            }
        } else {
            this.setState({ availableFields: [], selectedLayer: null })
        }
    }

    onOwnerLayerChange = async (evt: React.ChangeEvent<HTMLSelectElement>) => {
        const layerId = evt.target.value
        console.log('Owner layer changed to:', layerId)

        this.updateConfig({ ownerLayerId: layerId })

        if (layerId) {
            const layer = this.state.availableLayers.find(l => l.id === layerId)
            if (layer) {
                await this.loadFieldsForLayer(layer, 'owner')
            }
        } else {
            this.setState({ ownerAvailableFields: [], ownerSelectedLayer: null })
        }
    }

    // Physical address field mapping
    onPhysicalFieldMapping = (labelField: string, dataField: string | boolean) => {
        const currentFields = this.state.config.selectedFields || {
            name: '', nameCustomText: '', useCustomName: false, address1: '', address2: '', city: '', state: '', zip: ''
        }

        this.updateConfig({
            selectedFields: {
                ...currentFields,
                [labelField]: dataField
            }
        })
    }

    // Owner address field mapping
    onOwnerFieldMapping = (labelField: string, dataField: string | boolean) => {
        const currentFields = this.state.config.ownerFields || {
            name: '', nameCustomText: '', useCustomName: false, address1: '', address2: '', city: '', state: '', zip: ''
        }

        this.updateConfig({
            ownerFields: {
                ...currentFields,
                [labelField]: dataField
            }
        })
    }

    onGeometrySelectionToggle = (event: React.ChangeEvent<HTMLInputElement>, checked: boolean) => {
        this.updateConfig({ enableGeometrySelection: checked })
    }

    onSelectionMethodChange = (evt: React.ChangeEvent<HTMLSelectElement>) => {
        this.updateConfig({ selectionMethod: evt.target.value as any })
    }

    onAddressTypeToggle = (addressType: 'physical' | 'owner', enabled: boolean) => {
        const currentTypes = this.state.config.enabledAddressTypes || { physical: true, owner: true }
        this.updateConfig({
            enabledAddressTypes: {
                ...currentTypes,
                [addressType]: enabled
            }
        })
    }

    onDefaultAddressTypeChange = (evt: React.ChangeEvent<HTMLSelectElement>) => {
        this.updateConfig({ defaultAddressType: evt.target.value as 'physical' | 'owner' })
    }

    onGeocodeUrlChange = (value: string) => {
        // Reset any previous test state when the URL is edited
        this.setState({ geocodeTestStatus: 'idle', geocodeTestMessage: '' })
        this.updateConfig({ geocodeUrl: (value || '').trim() })
    }

    testGeocodeUrl = async () => {
        const url = (this.state.config.geocodeUrl || '').trim()
        if (!url) {
            this.setState({ geocodeTestStatus: 'error', geocodeTestMessage: __t('geocodeEnterUrl') })
            return
        }

        // Strip trailing slash to keep things tidy
        const baseUrl = url.replace(/\/+$/, '')
        this.setState({ geocodeTestStatus: 'testing', geocodeTestMessage: __t('geocodeContacting') })

        try {
            // The service root in JSON form returns capabilities/serviceDescription/etc.
            // A secured service gets the signed-in user's token in the request body (restRequest).
            const resp = await this.restRequest(baseUrl, {})
            if (!resp.ok) {
                this.setState({ geocodeTestStatus: 'error', geocodeTestMessage: __t('geocodeHttpStatus', { status: resp.status }) })
                return
            }
            const data = await resp.json()
            // ArcGIS error responses come back as 200s with an `error` payload, so check explicitly
            if (data?.error) {
                const detail = __tc(data.error.message, "serviceReturnedAnError")
                this.setState({ geocodeTestStatus: 'error', geocodeTestMessage: detail })
                return
            }
            // A geocode service should advertise either addressFields or singleLineAddressField
            const looksLikeGeocoder = !!(data?.addressFields || data?.singleLineAddressField || data?.capabilities)
            if (!looksLikeGeocoder) {
                this.setState({ geocodeTestStatus: 'error', geocodeTestMessage: __t('geocodeNotAGeocoder') })
                return
            }
            this.setState({ geocodeTestStatus: 'ok', geocodeTestMessage: __t('geocodeReachable') })
        } catch (err: any) {
            this.setState({ geocodeTestStatus: 'error', geocodeTestMessage: __tc(err?.message, "requestFailed") })
        }
    }

    updateConfig = (updates: Partial<Config>) => {
        const newConfig = {
            ...this.state.config,
            ...updates
        }
        this.setState({ config: newConfig })
        this.props.onSettingChange({
            id: this.props.id,
            config: newConfig
        })
    }

    // ---------------------------------------------------------------
    // Configuration import / export (XML)
    // ---------------------------------------------------------------

    private xmlEscape = (v: any): string => {
        return String(v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
    }

    /** Serialize a plain config object to XML elements (skips arrays and null/undefined). */
    private objectToXml = (obj: any, indent: string): string => {
        let out = ''
        Object.keys(obj || {}).forEach(key => {
            const val = obj[key]
            if (val === undefined || val === null) return
            if (Array.isArray(val)) return
            if (typeof val === 'object') {
                const inner = this.objectToXml(val, indent + '  ')
                out += `${indent}<${key}>\n${inner}${indent}</${key}>\n`
            } else {
                out += `${indent}<${key} type="${typeof val}">${this.xmlEscape(val)}</${key}>\n`
            }
        })
        return out
    }

    /** Parse XML elements back into a plain config object using the type attribute. */
    private xmlToObject = (node: Element): any => {
        const obj: any = {}
        Array.from(node.children).forEach(child => {
            if (child.children.length > 0) {
                obj[child.nodeName] = this.xmlToObject(child)
            } else {
                const t = child.getAttribute('type')
                const raw = child.textContent ?? ''
                obj[child.nodeName] = t === 'boolean' ? raw === 'true' : t === 'number' ? Number(raw) : raw
            }
        })
        return obj
    }

    /** Export the current widget configuration as a downloadable XML file. */
    exportConfigXml = () => {
        try {
            const cfg: any = this.props.config as any
            const plain: any = cfg?.asMutable ? cfg.asMutable({ deep: true }) : { ...cfg }
            // Map bindings are app-specific and are intentionally not exported
            delete plain.useMapWidgetIds
            // Data picked from this app's data list is app-specific too; the layer URL is exported instead
            delete plain.selectedLayerDataSource
            delete plain.ownerLayerDataSource
            const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
                + '<mailingLabelsConfig version="1">\n'
                + this.objectToXml(plain, '  ')
                + '</mailingLabelsConfig>\n'
            const blob = new Blob([xml], { type: 'application/xml' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'mailing-labels-settings.xml'
            document.body.appendChild(a)
            a.click()
            a.remove()
            URL.revokeObjectURL(url)
            this.setState({ importExportFailed: false, importExportStatus: __t('settingsExported', { file: 'mailing-labels-settings.xml' }) })
        } catch (err: any) {
            this.setState({ importExportFailed: true, importExportStatus: __t('settingsExportFailed', { detail: __tc(err?.message, "unknownError") }) })
        }
    }

    private importFileInput: HTMLInputElement | null = null

    /** Open the file picker for importing a settings XML file. */
    triggerImportConfigXml = () => {
        this.importFileInput?.click()
    }

    /** Read, validate, and apply an imported settings XML file. */
    onImportFileSelected = (evt: React.ChangeEvent<HTMLInputElement>) => {
        const file = evt.target.files?.[0]
        evt.target.value = ''
        if (!file) return
        const reader = new FileReader()
        reader.onload = () => {
            try {
                const doc = new DOMParser().parseFromString(String(reader.result), 'application/xml')
                if (doc.getElementsByTagName('parsererror').length > 0) {
                    throw new Error(__t('settingsImportNotXml'))
                }
                const root = doc.documentElement
                if (root.nodeName !== 'mailingLabelsConfig') {
                    throw new Error(__t('settingsImportWrongFile'))
                }
                const imported = this.xmlToObject(root)
                // Never let an import overwrite the map binding for this app
                delete imported.useMapWidgetIds
                delete imported.selectedLayerDataSource
                delete imported.ownerLayerDataSource
                const merged: any = {
                    ...this.state.config,
                    ...imported,
                    useMapWidgetIds: this.state.config.useMapWidgetIds
                }
                // Imported layers outside the map are addressed by URL, not by this app's data list
                if ('selectedLayerUrl' in imported || 'selectedLayerSource' in imported) merged.selectedLayerDataSource = undefined
                if ('ownerLayerUrl' in imported || 'ownerLayerSource' in imported) merged.ownerLayerDataSource = undefined
                this.setState({ config: merged, importExportFailed: false, importExportStatus: __t('settingsImported') })
                this.props.onSettingChange({
                    id: this.props.id,
                    config: merged,
                    useDataSources: this.collectUseDataSources(merged)
                })
            } catch (err: any) {
                this.setState({ importExportFailed: true, importExportStatus: __t('settingsImportFailed', { detail: __tc(err?.message, "unknownError") }) })
            }
        }
        reader.onerror = () => {
            this.setState({ importExportFailed: true, importExportStatus: __t('settingsImportFailed', { detail: __t('settingsImportUnreadable') }) })
        }
        reader.readAsText(file)
    }

    // ---------------------------------------------------------------
    // Render helpers (standard jimu-ui setting layout)
    // ---------------------------------------------------------------

    /** Translation keys for the address field mapping labels */
    private static readonly FIELD_LABEL_KEYS: Record<string, string> = {
        address1: 'fieldLabelAddress1',
        address2: 'fieldLabelAddress2',
        city: 'fieldLabelCity',
        state: 'fieldLabelState',
        zip: 'fieldLabelZip',
        country: 'fieldLabelCountry',
        company: 'fieldLabelCompany'
    }

    /** The built-in name of an address part. */
    private defaultFieldLabel = (key: string): string =>
        key === 'name' ? __t("nameField")
            : Setting.FIELD_LABEL_KEYS[key] ? __t(Setting.FIELD_LABEL_KEYS[key]) : key.charAt(0).toUpperCase() + key.slice(1)

    /** The name shown for an address part: the app builder's own name when one is set. */
    private fieldLabel = (key: string): string =>
        (LABEL_KEYS.includes(key as LabelKey) && customLabel(this.state.config, key as LabelKey)) || this.defaultFieldLabel(key)

    onFieldLabelChange = (key: LabelKey, value: string) => {
        const current: any = this.state.config.fieldLabels || {}
        const plain = typeof current.asMutable === 'function' ? current.asMutable() : { ...current }
        this.updateConfig({ fieldLabels: { ...plain, [key]: (value || '').slice(0, LABEL_MAX_LENGTH) } })
    }

    /** A sort option as the widget will show it: renamed parts under their new name. */
    private sortOptionLabel = (key: LabelKey, defaultId: string): string => {
        const renamed = customLabel(this.state.config, key)
        if (!renamed) return __t(defaultId)
        return key === 'zip' ? renamed : __t("sortByLabelAToZ", { label: renamed })
    }

    /** A label stacked above a full-width control. Keeps every input aligned in the narrow panel. */
    private stackedRow = (labelText: string, control: React.ReactNode, key?: string) => (
        <SettingRow flush key={key}>
            <div className="ml-stack">
                <Label className="ml-field-label">{labelText}</Label>
                {control}
            </div>
        </SettingRow>
    )

    /** A description line under a section title or control. */
    private descRow = (text: React.ReactNode, key?: string) => (
        <SettingRow flush key={key}>
            <p className="ml-desc">{text}</p>
        </SettingRow>
    )

    /** A full-width field Select bound to a mapping handler. */
    private fieldSelect = (
        value: string,
        fields: any[],
        onChange: (val: string) => void,
        ariaLabel: string
    ) => (
        <Select
            className="ml-control"
            size="sm"
            value={value || ''}
            onChange={(evt: any) => onChange(evt.target.value)}
            aria-label={ariaLabel}
        >
            <Option value="">{__t("uiNone")}</Option>
            {fields.map((field: any) => (
                <Option key={field.name} value={field.name}>
                    {field.alias || field.name}
                </Option>
            ))}
        </Select>
    )

    /** Layer source picker for one address type: a layer in the map, or one that is not in the map. */
    private renderLayerPicker = (kind: LayerKind) => {
        const { config, availableLayers, layerLoadError } = this.state
        const keys = layerConfigKeys(kind)
        const source = layerSource(config, kind)
        const layerLabel = kind === 'physical' ? __t("uiPhysicalAddressLayer") : __t("uiOwnerAddressLayer")
        const sourceRow = this.stackedRow(__t("layerSourceLabel"),
            <Select
                className="ml-control"
                size="sm"
                value={source}
                onChange={(evt: any) => this.onLayerSourceChange(kind, evt.target.value)}
                aria-label={`${layerLabel}: ${__t("layerSourceLabel")}`}
            >
                <Option value="map">{__t("layerSourceMap")}</Option>
                <Option value="external">{__t("layerSourceExternal")}</Option>
            </Select>, `${kind}-source`)

        if (source === 'map') {
            return (
                <>
                    {sourceRow}
                    {this.stackedRow(__t("layer"),
                        <Select
                            className="ml-control"
                            size="sm"
                            value={(config as any)[keys.id] || ''}
                            onChange={kind === 'physical' ? this.onLayerChange : this.onOwnerLayerChange}
                            aria-label={layerLabel}
                        >
                            <Option value="">{__t("uiSelectALayer")}</Option>
                            {availableLayers.map(layer => (
                                <Option key={layer.id} value={layer.id}>{layer.title}</Option>
                            ))}
                        </Select>, `${kind}-map-layer`)}

                    {kind === 'physical' && availableLayers.length === 0 && !layerLoadError && (
                        <>
                            {this.descRow(__t("noLayersLoadedYet"))}
                            <SettingRow flush>
                                <Button className="ml-control" size="sm" type="primary" onClick={() => this.loadLayersFromMap()}>
                                    {__t("uiLoadLayers")}
                                </Button>
                            </SettingRow>
                        </>
                    )}
                </>
            )
        }

        const Picker = this.state.DataSourceSelector
        const rawUrl: string = (config as any)[keys.url] || ''
        const url = normalizeLayerUrl(rawUrl)
        const info = url ? this.state.externalInfo[url] : undefined
        const picked = (config as any)[keys.dataSource]
        const pickedPlain = picked && typeof picked.asMutable === 'function' ? picked.asMutable({ deep: true }) : picked
        const check = this.state.filterCheck[kind]
        const linkMode = (config as any)[keys.match] === 'link'
        const linkLayerId: string = (config as any)[keys.linkLayerId] || ''
        // A table: the service describes it without a geometry type
        const noShapes = info?.status === 'ok' && !info.geometryType
        const problem = rawUrl && !url ? __t("layerSourceUrlInvalid")
            : !rawUrl && pickedPlain?.dataSourceId ? __t("layerSourceNoUrl")
                : info?.status === 'error' ? info.message : ''

        return (
            <>
                {sourceRow}
                {this.descRow(__t("layerSourceExternalHelp"), `${kind}-external-help`)}

                {this.stackedRow(__t("layerSourceData"),
                    Picker
                        ? <Picker
                            types={Immutable([DataSourceTypes?.FeatureLayer || 'FEATURE_LAYER'])}
                            useDataSources={Immutable(pickedPlain?.dataSourceId ? [pickedPlain] : [])}
                            mustUseDataSource
                            onChange={(list: any) => { this.onExternalDataSourceChange(kind, list) }}
                            widgetId={this.props.id}
                            isMultiple={false}
                            closeDataSourceListOnChange
                        />
                        : <p className="ml-desc">{__t("layerSourceLoadingPicker")}</p>,
                    `${kind}-external-data`)}

                {this.stackedRow(__t("layerSourceUrl"),
                    <TextInput
                        className="ml-control"
                        size="sm"
                        placeholder="https://.../FeatureServer/0"
                        value={rawUrl}
                        onChange={(evt: any) => this.onExternalUrlChange(kind, evt.target.value)}
                        aria-label={`${layerLabel}: ${__t("layerSourceUrl")}`}
                    />, `${kind}-external-url`)}

                {problem && (
                    <SettingRow flush>
                        <Alert className="ml-alert" type="warning" withIcon text={problem} />
                    </SettingRow>
                )}
                {!problem && info?.status === 'loading' && this.descRow(__t("layerSourceChecking"), `${kind}-external-checking`)}
                {!problem && info?.status === 'ok' && this.descRow(__t("layerSourceReady", { layer: info.title }), `${kind}-external-ready`)}

                {!!url && this.stackedRow(__t("layerFilterLabel"),
                    <TextInput
                        className="ml-control"
                        size="sm"
                        placeholder="STATUS = 'Current'"
                        value={(config as any)[keys.where] || ''}
                        onChange={(evt: any) => this.onExternalWhereChange(kind, evt.target.value)}
                        aria-label={`${layerLabel}: ${__t("layerFilterLabel")}`}
                    />, `${kind}-external-where`)}
                {!!url && (
                    <SettingRow flush>
                        <div className="ml-inline">
                            <Button size="sm" disabled={check?.status === 'checking'} onClick={() => { this.checkExternalWhere(kind) }}>
                                {__t("layerFilterCheck")}
                            </Button>
                            {check && (
                                <span role="status" className={check.status === 'ok' ? 'ml-status ml-status-ok' : check.status === 'error' ? 'ml-status ml-status-error' : 'ml-status'}>
                                    {check.text}
                                </span>
                            )}
                        </div>
                    </SettingRow>
                )}
                {!!url && this.descRow(__t("layerFilterHelp"), `${kind}-external-where-help`)}

                {!!url && noShapes && !linkMode && (
                    <SettingRow flush>
                        <Alert className="ml-alert" type="warning" withIcon text={__t("layerNoShapes")} />
                    </SettingRow>
                )}
                {!!url && this.stackedRow(__t("layerMatchLabel"),
                    <Select
                        className="ml-control"
                        size="sm"
                        value={linkMode ? 'link' : 'shape'}
                        onChange={(evt: any) => this.onLayerMatchChange(kind, evt.target.value)}
                        aria-label={`${layerLabel}: ${__t("layerMatchLabel")}`}
                    >
                        <Option value="shape">{__t("layerMatchShape")}</Option>
                        <Option value="link">{__t("layerMatchLink")}</Option>
                    </Select>, `${kind}-match`)}
                {!!url && this.descRow(__t("layerMatchHelp"), `${kind}-match-help`)}
                {!!url && linkMode && (
                    <>
                        {this.stackedRow(__t("layerLinkLayer"),
                            <Select
                                className="ml-control"
                                size="sm"
                                value={linkLayerId}
                                onChange={(evt: any) => this.onLayerLinkChange(kind, 'linkLayerId', evt.target.value)}
                                aria-label={`${layerLabel}: ${__t("layerLinkLayer")}`}
                            >
                                <Option value="">{__t("uiSelectALayer")}</Option>
                                {availableLayers.map(layer => (
                                    <Option key={layer.id} value={layer.id}>{layer.title}</Option>
                                ))}
                            </Select>, `${kind}-link-layer`)}
                        {this.stackedRow(__t("layerLinkField"),
                            this.fieldSelect((config as any)[keys.linkField], linkLayerId ? this.mapLayerFields(linkLayerId) : [],
                                (v) => this.onLayerLinkChange(kind, 'linkField', v), `${layerLabel}: ${__t("layerLinkField")}`),
                            `${kind}-link-field`)}
                        {this.stackedRow(__t("layerKeyField"),
                            this.fieldSelect((config as any)[keys.keyField], info?.fields || [],
                                (v) => this.onLayerLinkChange(kind, 'keyField', v), `${layerLabel}: ${__t("layerKeyField")}`),
                            `${kind}-key-field`)}
                        {!layerLink(config, kind) && (
                            <SettingRow flush>
                                <Alert className="ml-alert" type="warning" withIcon text={__t("layerLinkIncomplete")} />
                            </SettingRow>
                        )}
                    </>
                )}
            </>
        )
    }

    /** Shared renderer for physical and owner field mapping sections. */
    private renderFieldMapping = (
        kind: 'physical' | 'owner',
        mappings: any,
        fields: any[],
        onMap: (key: string, val: any) => void
    ) => {
        const useCustom = mappings.useCustomName || false
        return (
            <>
                {this.descRow(kind === 'physical'
                    ? __t("mapEachLabelLineToA")
                    : __t("mapEachLabelLineToA2"))}

                <SettingRow tag="label" label={__t("uiUseCustomTextForName")}>
                    <Checkbox
                        checked={useCustom}
                        onChange={(evt: any, checked?: boolean) => onMap('useCustomName', checked ?? evt?.target?.checked)}
                        aria-label={__t("uiUseCustomTextForName")}
                    />
                </SettingRow>

                {useCustom
                    ? this.stackedRow(__t("nameCustomText"),
                        <TextInput
                            className="ml-control"
                            size="sm"
                            placeholder={kind === 'physical' ? __t("eGCurrentResident") : __t("eGPropertyOwner")}
                            value={mappings.nameCustomText || ''}
                            onChange={(evt: any) => onMap('nameCustomText', evt.target.value)}
                            aria-label={__t("uiCustomNameText")}
                        />)
                    : this.stackedRow(this.fieldLabel('name'),
                        this.fieldSelect(mappings.name, fields, (v) => onMap('name', v), __t("nameField2")))}

                {!useCustom && this.stackedRow(__t("nameLastField"),
                    this.fieldSelect(mappings.nameLast, fields, (v) => onMap('nameLast', v), __t("nameLastField")),
                    `${kind}-nameLast`)}
                {!useCustom && this.descRow(__t("nameLastFieldHelp"), `${kind}-nameLast-help`)}

                {Object.keys(mappings)
                    .filter(key => key !== 'name' && key !== 'nameLast' && key !== 'nameCustomText' && key !== 'useCustomName' && key !== 'recordId')
                    .map(key => this.stackedRow(
                        this.fieldLabel(key),
                        this.fieldSelect(mappings[key], fields, (v) => onMap(key, v), __t('fieldSelectAria', { label: this.fieldLabel(key) })),
                        `${kind}-${key}`
                    ))}

                {this.props.config?.enableReviewList !== false && this.stackedRow(__t("reviewIdField"),
                    this.fieldSelect(mappings.recordId, fields, (v) => onMap('recordId', v), __t("reviewIdField")),
                    `${kind}-recordId`)}
                {this.props.config?.enableReviewList !== false && this.descRow(__t("reviewIdFieldHelp"), `${kind}-recordId-help`)}
            </>
        )
    }

    render() {
    __setIntl((this.props as any).intl)
    __i18nIntl = (this.props as any).intl
        const { config, availableLayers, isLoadingLayers, layerLoadError } = this.state
        const {
            useMapWidgetIds = [],
            enableGeometrySelection = false,
            selectionMethod = 'click'
        } = config

        const physicalEnabled = config.enabledAddressTypes?.physical !== false
        const ownerEnabled = config.enabledAddressTypes?.owner === true

        // A layer key is a map layer id, or a service URL for a layer that is not in the map
        const physicalKey = layerKey(config, 'physical')
        const ownerKey = layerKey(config, 'owner')
        const physicalFieldList = this.fieldsFor('physical')
        const ownerFieldList = this.fieldsFor('owner')

        // Handle both regular array and ImmutableArray for useMapWidgetIds
        const mapWidgetIdsArray = Array.isArray(useMapWidgetIds) ? useMapWidgetIds :
            useMapWidgetIds?.asMutable ? useMapWidgetIds.asMutable() : []

        const selectedFields = config.selectedFields || { name: '', nameCustomText: '', useCustomName: false, address1: '', address2: '', city: '', state: '', zip: '' }
        const ownerFields = config.ownerFields || { name: '', nameCustomText: '', useCustomName: false, address1: '', address2: '', city: '', state: '', zip: '' }

        return (
            <div className="widget-setting-mailing-labels">
                {/* Map source */}
                <SettingSection title={__t("uiSource")}>
                    {this.stackedRow(__t("mapWidget"),
                        <MapWidgetSelector
                            onSelect={this.onMapWidgetSelected}
                            useMapWidgetIds={mapWidgetIdsArray}
                            aria-label={__t("uiSelectMapWidget")}
                        />)}

                    {mapWidgetIdsArray.length > 0 && isLoadingLayers && (
                        <SettingRow flush>
                            <Alert
                                className="ml-alert"
                                type="info"
                                withIcon
                                text={__t("uiConnectingToMapWidgetMapsWith")}
                            />
                        </SettingRow>
                    )}

                    {layerLoadError && (
                        <>
                            <SettingRow flush>
                                <Alert
                                    className="ml-alert"
                                    type="warning"
                                    withIcon
                                    text={layerLoadError}
                                />
                            </SettingRow>
                            <SettingRow flush>
                                <Button
                                    className="ml-control"
                                    size="sm"
                                    type="primary"
                                    onClick={() => {
                                        this.setState({ layerLoadError: null })
                                        this.loadLayersFromMap()
                                    }}
                                >
                                    {__t("uiRetryConnection")}
                                </Button>
                            </SettingRow>
                        </>
                    )}
                </SettingSection>

                {mapWidgetIdsArray.length > 0 && !isLoadingLayers && (
                    <>
                        {/* Address types */}
                        <SettingSection title={__t("uiAddressTypes")}>
                            {this.descRow(__t("chooseWhichAddressTypesEndUsers"))}

                            <SettingRow tag="label" label={__t("uiPhysicalMailingAddress")}>
                                <Switch
                                    checked={physicalEnabled}
                                    onChange={(evt: any, checked: boolean) => this.onAddressTypeToggle('physical', checked)}
                                    aria-label={__t("uiEnablePhysicalMailingAddress")}
                                />
                            </SettingRow>

                            <SettingRow tag="label" label={__t("uiOwnerAddress")}>
                                <Switch
                                    checked={ownerEnabled}
                                    onChange={(evt: any, checked: boolean) => this.onAddressTypeToggle('owner', checked)}
                                    aria-label={__t("uiEnableOwnerAddress")}
                                />
                            </SettingRow>

                            {physicalEnabled && ownerEnabled && this.stackedRow(__t("uiDefaultAddressType"),
                                <Select
                                    className="ml-control"
                                    size="sm"
                                    value={config.defaultAddressType || 'physical'}
                                    onChange={this.onDefaultAddressTypeChange}
                                    aria-label={__t("uiDefaultAddressType")}
                                >
                                    <Option value="physical">{__t("uiPhysicalMailingAddress")}</Option>
                                    <Option value="owner">{__t("uiOwnerAddress")}</Option>
                                </Select>)}
                        </SettingSection>

                        {/* Physical address layer */}
                        {physicalEnabled && (
                            <SettingSection title={__t("uiPhysicalAddress")}>
                                {this.descRow(__t("layerContainingPhysicalMailingAddressData"))}

                                {this.renderLayerPicker('physical')}

                                {physicalKey && physicalFieldList.length > 0 &&
                                    this.renderFieldMapping('physical', selectedFields, physicalFieldList, this.onPhysicalFieldMapping)}
                            </SettingSection>
                        )}

                        {/* Owner address layer */}
                        {ownerEnabled && (
                            <SettingSection title={__t("uiOwnerAddress")}>
                                {this.descRow(__t("layerContainingPropertyOwnerAddressData"))}

                                {this.renderLayerPicker('owner')}

                                {ownerKey && ownerFieldList.length > 0 &&
                                    this.renderFieldMapping('owner', ownerFields, ownerFieldList, this.onOwnerFieldMapping)}
                            </SettingSection>
                        )}

                        {/* Field names */}
                        {(physicalKey || ownerKey) && (
                            <SettingSection title={__t("fieldNamesTitle")}>
                                {this.descRow(__t("fieldNamesHelp"))}
                                {LABEL_KEYS.map(key => this.stackedRow(this.defaultFieldLabel(key),
                                    <TextInput
                                        className="ml-control"
                                        size="sm"
                                        maxLength={LABEL_MAX_LENGTH}
                                        placeholder={this.defaultFieldLabel(key)}
                                        value={(config.fieldLabels as any)?.[key] || ''}
                                        onChange={(evt: any) => this.onFieldLabelChange(key, evt.target.value)}
                                        aria-label={__t("fieldNameFor", { label: this.defaultFieldLabel(key) })}
                                    />, `field-name-${key}`))}
                            </SettingSection>
                        )}

                        {/* Selection */}
                        {(physicalKey || ownerKey) && (
                            <SettingSection title={__t("uiSelection")}>
                                <SettingRow tag="label" label={__t("uiGeometrySelection")}>
                                    <Switch
                                        checked={enableGeometrySelection}
                                        onChange={this.onGeometrySelectionToggle}
                                        aria-label={__t("uiEnableGeometrySelection")}
                                    />
                                </SettingRow>
                                {this.descRow(__t("letUsersDrawAreasOnThe"))}

                                {enableGeometrySelection && (
                                    <>
                                        {this.stackedRow(__t("uiSelectionMethod"),
                                            <Select
                                                className="ml-control"
                                                size="sm"
                                                value={selectionMethod}
                                                onChange={this.onSelectionMethodChange}
                                                aria-label={__t("uiSelectionMethod")}
                                            >
                                                <Option value="click">{__t("uiClickToSelect")}</Option>
                                                <Option value="draw">{__t("uiDrawSelectionArea")}</Option>
                                                <Option value="both">{__t("uiClickAndDraw")}</Option>
                                            </Select>)}
                                    </>
                                )}

                                <SettingRow tag="label" label={__t("uiAcceptGeometryFromDrawWidget")}>
                                    <Switch
                                        checked={this.props.config.enableDrawWidgetIntegration === true}
                                        onChange={() => {
                                            this.props.onSettingChange({
                                                id: this.props.id,
                                                config: (this.props.config as any).set('enableDrawWidgetIntegration', !this.props.config.enableDrawWidgetIntegration)
                                            })
                                        }}
                                        aria-label={__t("uiAcceptGeometryFromDrawWidget")}
                                    />
                                </SettingRow>
                                {this.descRow(this.props.config.enableDrawWidgetIntegration
                                    ? __t("shapesDrawnInTheDrawWidget")
                                    : __t("geometryFromTheDrawWidgetIs"))}
                            </SettingSection>
                        )}

                        <ParcelSearchSettings config={config} layers={availableLayers} external={this.state.externalInfo} onChange={this.updateConfig} t={__t} />

                        {/* Output defaults */}
                        <SettingSection title={__t("uiOutputDefaults")}>
                            {this.stackedRow(__t("defaultSort"),
                                <Select
                                    className="ml-control"
                                    size="sm"
                                    value={this.props.config.defaultSortBy || 'none'}
                                    onChange={(evt: any) => {
                                        this.props.onSettingChange({
                                            id: this.props.id,
                                            config: (this.props.config as any).set('defaultSortBy', evt.target.value)
                                        })
                                    }}
                                    aria-label={__t("uiDefaultLabelSort")}
                                >
                                    <Option value="none">{__t("uiNoSortSelectionOrder")}</Option>
                                    <Option value="name">{this.sortOptionLabel('name', "uiNameAToZ")}</Option>
                                    <Option value="city">{this.sortOptionLabel('city', "uiCityAToZ")}</Option>
                                    <Option value="state">{this.sortOptionLabel('state', "uiStateAToZ")}</Option>
                                    <Option value="zip">{this.sortOptionLabel('zip', "uiZipUspsBulkMail")}</Option>
                                </Select>)}
                            {this.descRow(__t("theSortSelectedWhenTheWidget"))}

                            <SettingRow tag="label" label={__t("uiWrapLongLines")}>
                                <Switch
                                    checked={this.props.config.wrapLongLines === true}
                                    onChange={() => {
                                        this.props.onSettingChange({
                                            id: this.props.id,
                                            config: (this.props.config as any).set('wrapLongLines', !this.props.config.wrapLongLines)
                                        })
                                    }}
                                    aria-label={__t("uiWrapLongLinesOntoAdditionalLines")}
                                />
                            </SettingRow>
                            {this.descRow(this.props.config.wrapLongLines
                                ? __t("textWiderThanTheLabelSuch")
                                : __t("eachLineStaysOnOneLine"))}
                            <SettingRow tag="label" label={__t("uiShowReviewList")}>
                                <Switch
                                    checked={this.props.config?.enableReviewList !== false}
                                    onChange={(evt: any) => {
                                        this.props.onSettingChange({
                                            id: this.props.id,
                                            config: (this.props.config as any).set('enableReviewList', evt.target.checked)
                                        })
                                    }}
                                    aria-label={__t("uiShowReviewList")}
                                />
                            </SettingRow>
                            {this.descRow(__t("reviewListSettingHelp"))}
                            <SettingRow tag="label" label={__t("uiOfferDataAction")}>
                                <Switch
                                    checked={this.props.config?.enableDataAction === true}
                                    onChange={(evt: any) => {
                                        this.props.onSettingChange({
                                            id: this.props.id,
                                            config: (this.props.config as any).set('enableDataAction', evt.target.checked)
                                        })
                                    }}
                                    aria-label={__t("uiOfferDataAction")}
                                />
                            </SettingRow>
                            {this.descRow(__t("dataActionSettingHelp"))}
                        </SettingSection>

                        {/* Map behavior */}
                        <SettingSection title={__t("uiMapBehavior")}>
                            <SettingRow tag="label" label={__t("uiSuppressMapPopupsWhileOpen")}>
                                <Switch
                                    checked={this.props.config.suppressMapPopups !== false}
                                    onChange={() => {
                                        this.props.onSettingChange({
                                            id: this.props.id,
                                            config: (this.props.config as any).set('suppressMapPopups', this.props.config.suppressMapPopups === false)
                                        })
                                    }}
                                    aria-label={__t("uiSuppressMapPopupsWhileWidgetIs")}
                                />
                            </SettingRow>
                            {this.descRow(this.props.config.suppressMapPopups !== false
                                ? __t("mapClicksSelectFeaturesInsteadOf")
                                : __t("mapPopupsStayEnabledAndMay"))}
                        </SettingSection>

                        {/* Address search */}
                        <SettingSection title={__t("uiAddressSearch")}>
                            {this.stackedRow(__t("uiGeocodeServiceUrl"),
                                <TextInput
                                    className="ml-control"
                                    size="sm"
                                    placeholder="https://.../GeocodeServer"
                                    value={this.props.config.geocodeUrl || ''}
                                    onChange={(evt: any) => this.onGeocodeUrlChange(evt.target.value)}
                                    aria-label={__t("uiGeocodeServiceUrl")}
                                />)}

                            <SettingRow flush>
                                <div className="ml-inline">
                                    <Button
                                        size="sm"
                                        disabled={!this.props.config.geocodeUrl || this.state.geocodeTestStatus === 'testing'}
                                        onClick={this.testGeocodeUrl}
                                    >
                                        {this.state.geocodeTestStatus === 'testing' ? __t('geocodeTesting') : __t("test")}
                                    </Button>
                                    {this.state.geocodeTestStatus !== 'idle' && (
                                        <span className={
                                            this.state.geocodeTestStatus === 'ok' ? 'ml-status ml-status-ok'
                                                : this.state.geocodeTestStatus === 'error' ? 'ml-status ml-status-error'
                                                    : 'ml-status'
                                        }>
                                            {this.state.geocodeTestMessage}
                                        </span>
                                    )}
                                </div>
                            </SettingRow>
                            {this.descRow(__t("provideAnArcGISGeocodeServerUrlTo"))}
                        </SettingSection>

                        {/* Settings file */}
                        <SettingSection title={__t("uiSettingsFile")}>
                            <SettingRow flush>
                                <div className="ml-inline">
                                    <Button size="sm" onClick={this.exportConfigXml}>{__t("uiExportXml")}</Button>
                                    <Button size="sm" onClick={this.triggerImportConfigXml}>{__t("uiImportXml")}</Button>
                                    <input
                                        ref={(el) => { this.importFileInput = el }}
                                        type="file"
                                        accept=".xml,application/xml,text/xml"
                                        style={{ display: 'none' }}
                                        onChange={this.onImportFileSelected}
                                        aria-hidden="true"
                                        tabIndex={-1}
                                    />
                                </div>
                            </SettingRow>
                            {this.state.importExportStatus && (
                                <SettingRow flush>
                                    <Alert
                                        className="ml-alert"
                                        type={this.state.importExportFailed ? 'error' : 'success'}
                                        withIcon
                                        text={this.state.importExportStatus}
                                    />
                                </SettingRow>
                            )}
                            {this.descRow(__t("exportSavesTheCurrentSettingsTo"))}
                        </SettingSection>
                        <SettingSection title={__t("help")}>
                          <SettingRow tag='label' label={__t("uiShowHelpGuide")}>
                            <Switch
                              checked={this.props.config?.showHelp !== false}
                              onChange={(evt) => { this.props.onSettingChange({ id: this.props.id, config: (this.props.config as any).set('showHelp', evt.target.checked) }) }}
                              aria-label={__t("uiShowTheQuestionMarkButtonThat")}
                            />
                          </SettingRow>
                        </SettingSection>
                    </>
                )}
            </div>
        )
    }
}
