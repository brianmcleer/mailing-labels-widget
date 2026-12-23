/**
 * The Mailing labels data action: other widgets hand records to this widget and their
 * shapes are used the way a drawn selection is.
 *
 * Pure logic only: no esri or jimu imports, so the node tests can load it. The action
 * (src/actions/mailing-labels-data-action.ts) builds a payload here and the widget reads
 * it back. Shapes travel as plain JSON because the payload goes through the app store.
 */

/** Most records one action takes. Past this the merged shape gets slow to build. */
export const RECORD_ACTION_MAX = 500

export type ShapeKind = 'point' | 'multipoint' | 'polyline' | 'polygon' | 'extent'

export interface RecordActionPayload {
    /** Plain geometry JSON, all of one kind. */
    geometries: any[]
    kind: ShapeKind
    /** Records handed over, before the cap and before records with no shape were left out. */
    received: number
    /** Records left out: no shape, a different kind of shape than the first, or past the cap. */
    skipped: number
    timestamp: number
}

/** Off unless the builder turned it on. Apps built before the setting existed are unchanged. */
export function dataActionEnabled (config: any): boolean {
    return !!config && config.enableDataAction === true
}

/** What kind of shape a plain geometry JSON is, or null when it is not a shape. */
export function shapeKind (json: any): ShapeKind | null {
    if (!json || typeof json !== 'object') return null
    if (Array.isArray(json.rings)) return json.rings.length > 0 ? 'polygon' : null
    if (Array.isArray(json.paths)) return json.paths.length > 0 ? 'polyline' : null
    if (Array.isArray(json.points)) return json.points.length > 0 ? 'multipoint' : null
    if (isFinite(json.xmin) && isFinite(json.ymin) && isFinite(json.xmax) && isFinite(json.ymax) &&
        json.xmin !== null && json.ymin !== null && json.xmax !== null && json.ymax !== null) return 'extent'
    if (typeof json.x === 'number' && typeof json.y === 'number' && isFinite(json.x) && isFinite(json.y)) return 'point'
    return null
}

/** The shape of one framework record as plain JSON, or null when it has none. Never throws. */
export function recordShape (record: any): any {
    try {
        const feature = record?.feature ?? record?.data
        const geometry = feature?.geometry ?? (typeof record?.getGeometry === 'function' ? record.getGeometry() : null) ?? record?.geometry ?? null
        if (!geometry) return null
        const json = typeof geometry.toJSON === 'function' ? geometry.toJSON() : geometry
        if (!shapeKind(json)) return null
        const sr = json.spatialReference ?? geometry.spatialReference?.toJSON?.() ?? geometry.spatialReference ?? null
        // A copy, so the payload never holds a live object from another widget.
        const copy = JSON.parse(JSON.stringify(json))
        if (sr) copy.spatialReference = JSON.parse(JSON.stringify(sr))
        return copy
    } catch (e) {
        return null
    }
}

/**
 * Everything the widget needs to select around the records another widget sent.
 * The first shape decides the kind; shapes of another kind are left out so the rest can
 * be merged into one. Returns null when no record has a shape.
 */
export function buildRecordPayload (records: any[], now: number = Date.now(), max: number = RECORD_ACTION_MAX): RecordActionPayload | null {
    const list = Array.isArray(records) ? records : []
    const geometries: any[] = []
    let kind: ShapeKind | null = null
    for (const record of list) {
        if (geometries.length >= max) break
        const json = recordShape(record)
        if (!json) continue
        const k = shapeKind(json)
        if (!kind) kind = k
        if (k !== kind) continue
        geometries.push(json)
    }
    if (!kind || geometries.length === 0) return null
    return { geometries, kind, received: list.length, skipped: list.length - geometries.length, timestamp: now }
}

/** True when a value read back from the app store is a payload this widget wrote. */
export function isRecordPayload (value: any): value is RecordActionPayload {
    return !!value && Array.isArray(value.geometries) && value.geometries.length > 0 &&
        typeof value.timestamp === 'number' && isFinite(value.timestamp) &&
        value.geometries.every((g: any) => shapeKind(g) === value.kind)
}
