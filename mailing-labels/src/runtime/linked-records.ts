/**
 * Finding address records through a map layer instead of by their own shape.
 *
 * Some address data has no shapes at all (an owner table), or sits on a service that does
 * not answer shape searches. Such a layer can be linked to a layer in the map by a shared
 * value, for example a parcel ID: the user selects on the map layer, and the records with
 * the same values are looked up. Pure logic only: no esri or jimu imports, so the node
 * tests can load it.
 */

/** Values asked for per request. Keeps the request well under URL and SQL limits. */
export const LINK_CHUNK = 200
/** Most records one selection keeps, the same cap the widget uses elsewhere. */
export const LINK_MAX_RECORDS = 2000

const TEXT_TYPES = ['string', 'guid', 'global-id']
const NUMBER_TYPES = ['oid', 'small-integer', 'integer', 'big-integer', 'single', 'double']
const FIELD_NAME = /^[a-zA-Z_][a-zA-Z0-9_.]*$/

/** Text form of a link value, so 12 in the map layer matches '12' in the table. */
export function linkKey (value: any): string {
    return value === null || value === undefined ? '' : String(value).trim()
}

/** The distinct, non-empty link values of the selected map features, in first-seen order. */
export function uniqueLinkValues (features: any[], fieldName: string): string[] {
    const seen: { [key: string]: boolean } = {}
    const values: string[] = []
    for (const feature of features || []) {
        const key = linkKey(feature?.attributes?.[fieldName])
        if (!key || seen[key]) continue
        seen[key] = true
        values.push(key)
    }
    return values
}

/**
 * WHERE clauses that fetch the records whose key field holds one of the values, a chunk at a
 * time. Text values are quoted and escaped; number fields only take values that are numbers.
 * Throws 'layerLinkConfiguration' when the field is missing or cannot be matched on.
 */
export function linkWhereClauses (field: any, values: string[], chunk: number = LINK_CHUNK): string[] {
    const name = field?.name
    if (!name || !FIELD_NAME.test(name)) throw new Error('layerLinkConfiguration')
    let literals: string[]
    if (TEXT_TYPES.includes(field.type)) {
        literals = values.map(value => `'${value.replace(/'/g, "''")}'`)
    } else if (NUMBER_TYPES.includes(field.type)) {
        // Keep integers as text so 64-bit ids are not rounded
        literals = values.filter(value => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))
    } else {
        throw new Error('layerLinkConfiguration')
    }
    const clauses: string[] = []
    for (let start = 0; start < literals.length; start += chunk) {
        clauses.push(`${name} IN (${literals.slice(start, start + chunk).join(', ')})`)
    }
    return clauses
}

/** Combine a layer's own filter with one more condition. */
export function andWhere (base: any, extra: string): string {
    const first = String(base ?? '').trim()
    return first && first !== '1=1' ? `(${first}) AND (${extra})` : extra
}

/**
 * Give each record the shape of the map feature it was found through, so it can be
 * outlined on the map like any other selected record. Records that already have a
 * shape keep it.
 */
export function attachShapes (records: any[], keyField: string, shapeByKey: { [key: string]: any }): any[] {
    for (const record of records || []) {
        if (record && !record.geometry) {
            const shape = shapeByKey[linkKey(record.attributes?.[keyField])]
            if (shape) record.geometry = shape
        }
    }
    return records
}

/**
 * True when a service clearly did not apply the shape it was asked to search with: most of
 * what came back lies outside it. A few edge cases are not enough; shapes that only touch
 * can be judged differently by the service and the browser.
 */
export function shapeFilterIgnored (returned: number, inside: number): boolean {
    return returned >= 10 && inside * 2 < returned
}
