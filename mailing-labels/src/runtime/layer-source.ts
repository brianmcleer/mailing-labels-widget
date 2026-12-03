/**
 * Where an address layer comes from: a layer in the web map, or a feature layer that
 * is not in the map (picked from the app's data or entered as a REST URL).
 *
 * Shared by the runtime, the settings panel and the tests, so this file must stay free
 * of esri/* and jimu imports (WIDGETHANDOFF 12.1).
 */

export type LayerKind = 'physical' | 'owner'

/** Marks a layer key that points at a service URL instead of a map layer id. */
export const EXTERNAL_PREFIX = 'url:'

const CONFIG_PREFIX: Record<LayerKind, string> = { physical: 'selected', owner: 'owner' }

/** Config key names for one address type, e.g. selectedLayerUrl / ownerLayerUrl. */
export function layerConfigKeys(kind: LayerKind) {
    const prefix = CONFIG_PREFIX[kind]
    return {
        id: `${prefix}LayerId`,
        source: `${prefix}LayerSource`,
        url: `${prefix}LayerUrl`,
        dataSource: `${prefix}LayerDataSource`,
        where: `${prefix}LayerWhere`,
        match: `${prefix}LayerMatch`,
        linkLayerId: `${prefix}LayerLinkLayerId`,
        linkField: `${prefix}LayerLinkField`,
        keyField: `${prefix}LayerKeyField`
    }
}

/**
 * Accept only an http(s) URL of one feature layer (.../FeatureServer/0 or .../MapServer/3).
 * Query strings (including tokens) and trailing slashes are dropped. Anything else returns ''.
 */
export function normalizeLayerUrl(raw: any): string {
    const text = String(raw ?? '').trim()
    if (!/^https?:\/\//i.test(text)) return ''
    const clean = text.split(/[?#]/)[0].replace(/\/+$/, '')
    return /\/(FeatureServer|MapServer)\/\d+$/i.test(clean) ? clean : ''
}

/** 'map' unless the developer explicitly chose a layer that is not in the map. */
export function layerSource(config: any, kind: LayerKind): 'map' | 'external' {
    return config?.[layerConfigKeys(kind).source] === 'external' ? 'external' : 'map'
}

/**
 * One string that identifies the configured layer for an address type:
 * the map layer id, or 'url:' + service URL, or '' when nothing is configured.
 * No fallback between address types; callers decide that.
 */
export function layerKey(config: any, kind: LayerKind): string {
    const keys = layerConfigKeys(kind)
    if (layerSource(config, kind) === 'external') {
        const url = normalizeLayerUrl(config?.[keys.url])
        return url ? EXTERNAL_PREFIX + url : ''
    }
    return config?.[keys.id] || ''
}

/**
 * The optional filter for a layer that is not in the map. A layer in the map takes its
 * filter from the web map instead, so this is always '' for one.
 */
export function layerWhere(config: any, kind: LayerKind): string {
    if (layerSource(config, kind) !== 'external') return ''
    const text = String(config?.[layerConfigKeys(kind).where] ?? '').trim()
    return text === '1=1' ? '' : text
}

export interface LayerLink {
    /** The layer in the map that users select on. */
    layerId: string
    /** Field in that map layer holding the shared value, for example a parcel ID. */
    linkField: string
    /** Field in the address layer holding the same value. */
    keyField: string
}

/**
 * How records of a layer outside the map are found. Null (the default) means by their own
 * shape. A link means: select on a map layer, then look up the records that share a value
 * with the selected features. Used for tables with no shapes. Null until all three parts are set.
 */
export function layerLink(config: any, kind: LayerKind): LayerLink | null {
    if (layerSource(config, kind) !== 'external') return null
    const keys = layerConfigKeys(kind)
    if (config?.[keys.match] !== 'link') return null
    const link = {
        layerId: String(config?.[keys.linkLayerId] ?? '').trim(),
        linkField: String(config?.[keys.linkField] ?? '').trim(),
        keyField: String(config?.[keys.keyField] ?? '').trim()
    }
    return link.layerId && link.linkField && link.keyField ? link : null
}

/** One string for a link, used in cache ids and change checks. */
export function linkSignature(link: LayerLink | null): string {
    return link ? `link:${link.layerId}:${link.linkField}:${link.keyField}` : ''
}

/** Layer key plus filter and link: everything that decides which records a layer gives. */
export function layerIdentity(config: any, kind: LayerKind): string {
    const key = layerKey(config, kind)
    if (!key) return ''
    return [key, layerWhere(config, kind), linkSignature(layerLink(config, kind))].filter(Boolean).join('|')
}

export function isExternalKey(key: string): boolean {
    return typeof key === 'string' && key.indexOf(EXTERNAL_PREFIX) === 0
}

export function urlOfKey(key: string): string {
    return isExternalKey(key) ? key.slice(EXTERNAL_PREFIX.length) : ''
}

const FIELD_TYPES: { [esriType: string]: string } = {
    esriFieldTypeString: 'string',
    esriFieldTypeOID: 'oid',
    esriFieldTypeSmallInteger: 'small-integer',
    esriFieldTypeInteger: 'integer',
    esriFieldTypeBigInteger: 'big-integer',
    esriFieldTypeSingle: 'single',
    esriFieldTypeDouble: 'double',
    esriFieldTypeGUID: 'guid',
    esriFieldTypeGlobalID: 'global-id',
    esriFieldTypeDate: 'date',
    esriFieldTypeDateOnly: 'date-only',
    esriFieldTypeTimeOnly: 'time-only',
    esriFieldTypeTimestampOffset: 'timestamp-offset',
    esriFieldTypeGeometry: 'geometry',
    esriFieldTypeBlob: 'blob',
    esriFieldTypeRaster: 'raster',
    esriFieldTypeXML: 'xml'
}

const GEOMETRY_TYPES: { [esriType: string]: string } = {
    esriGeometryPoint: 'point',
    esriGeometryMultipoint: 'multipoint',
    esriGeometryPolyline: 'polyline',
    esriGeometryPolygon: 'polygon',
    esriGeometryEnvelope: 'extent'
}

export interface LayerDescription {
    title: string
    geometryType: string
    objectIdField: string
    fields: Array<{ name: string, alias: string, type: string }>
}

/**
 * Turn a REST layer definition (the JSON at .../FeatureServer/0?f=json) into the same
 * field and geometry names the Maps SDK uses, so the settings panel can treat a layer
 * outside the map exactly like one inside it. Throws when the JSON is not a feature layer.
 */
export function describeLayerDefinition(definition: any, url: string = ''): LayerDescription {
    if (!definition || definition.error) throw new Error('layerSourceNotALayer')
    if (!Array.isArray(definition.fields) || definition.type === 'Group Layer') throw new Error('layerSourceNotALayer')
    const fields = definition.fields
        .filter((field: any) => field && typeof field.name === 'string' && field.name)
        .map((field: any) => ({
            name: field.name,
            alias: field.alias || field.name,
            type: FIELD_TYPES[field.type] || String(field.type || '')
        }))
    const oid = definition.objectIdField || fields.find((field: any) => field.type === 'oid')?.name || ''
    return {
        title: String(definition.name || '').trim() || url,
        geometryType: GEOMETRY_TYPES[definition.geometryType] || '',
        objectIdField: oid,
        fields
    }
}
