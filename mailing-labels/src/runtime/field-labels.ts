/**
 * Names for the parts of an address. The app builder can rename them to match local
 * usage (Suburb for City, Postcode for ZIP) in the settings panel. The names show as
 * the CSV column headings, in the Sort list, and on the field mapping rows in settings.
 * Pure logic: no esri or jimu imports.
 */

export type LabelKey = 'name' | 'address1' | 'address2' | 'city' | 'state' | 'zip'

/** In label order, which is also the CSV column order. */
export const LABEL_KEYS: LabelKey[] = ['name', 'address1', 'address2', 'city', 'state', 'zip']

/** CSV headings when nothing is renamed. Unchanged since the first release, so existing mail merges keep working. */
export const DEFAULT_CSV_HEADERS: { [key in LabelKey]: string } = {
    name: 'Name', address1: 'Address1', address2: 'Address2', city: 'City', state: 'State', zip: 'Zip'
}

/** Longest name kept. Enough for any column heading, short enough for the Sort list. */
export const LABEL_MAX_LENGTH = 40

/** The name the app builder gave an address part, or '' when it was left alone. */
export function customLabel (config: any, key: LabelKey): string {
    const text = String(config?.fieldLabels?.[key] ?? '').replace(/\s+/g, ' ').trim()
    return text.slice(0, LABEL_MAX_LENGTH)
}

/** One CSV cell: quoted when it holds a comma, a quote or a line break. */
export function csvCell (text: string): string {
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** The CSV heading row, in column order. */
export function csvHeaders (config: any): string[] {
    return LABEL_KEYS.map(key => csvCell(customLabel(config, key) || DEFAULT_CSV_HEADERS[key]))
}
