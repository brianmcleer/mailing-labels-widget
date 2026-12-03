/**
 * The recipient name on a label. Shared by the label preview, the PDF, the CSV, the Review
 * list, sorting and duplicate checks, so they can never disagree. No esri or jimu imports.
 *
 * A field mapping can name the recipient three ways:
 *   - custom text (useCustomName + nameCustomText), the same on every label
 *   - one field (name)
 *   - two fields (name = first name, nameLast = last name), for data that splits names
 */

const read = (attributes: any, field: any): any => (field ? attributes?.[field] : '')
const clean = (value: any): string => String(value ?? '').trim()

/** True when the mapping joins a first name field and a last name field. */
export function hasSplitName (mapping: any): boolean {
    return !!mapping?.nameLast && !(mapping?.useCustomName && mapping?.nameCustomText)
}

/** The name as it prints: "First Last" for split names, otherwise the single field or the custom text. */
export function recipientName (attributes: any, mapping: any): any {
    if (mapping?.useCustomName && mapping?.nameCustomText) return mapping.nameCustomText
    const first = read(attributes, mapping?.name)
    // One field: hand the value back untouched, exactly as before split names existed.
    if (!mapping?.nameLast) return first
    return [first, read(attributes, mapping.nameLast)].map(clean).filter(Boolean).join(' ')
}

/** The text Sort by name compares: last name first for split names, so a sheet reads like a directory. */
export function recipientSortKey (attributes: any, mapping: any): string {
    if (!hasSplitName(mapping)) return clean(recipientName(attributes, mapping))
    return [read(attributes, mapping.nameLast), read(attributes, mapping.name)].map(clean).filter(Boolean).join(' ')
}
