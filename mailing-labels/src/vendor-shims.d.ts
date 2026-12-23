// vendor-shims.d.ts
// City of Grand Junction GIS Division
//
// Widget-specific editor declarations for the Mailing Labels widget. Sits beside
// the untouched master copy of exb-editor-shims.d.ts so the master can stay
// byte-identical across widgets. Editor only: emits nothing. publish.ps1 keeps
// this file out of the release zip (its ambient blocks would leak into other
// widgets).
//
// Keep this file a script (no top-level import/export) so every block below
// stays ambient and merges with the master shim's declarations.

// jimu-core members the master shim does not list (the Mailing labels data action)
declare module 'jimu-core' {
    export type DataRecordSet = any
    export const DataLevel: any
    export type DataLevel = any
    export abstract class AbstractDataAction {
        id: string
        name: string
        label: string
        widgetId: string
        intl: any
        abstract isSupported (dataSets: DataRecordSet[], dataLevel: DataLevel, widgetId: string): Promise<boolean>
        abstract onExecute (dataSets: DataRecordSet[], dataLevel: DataLevel, widgetId: string, actionConfig?: any): Promise<boolean | any>
    }
}

// The Maps SDK module that turns plain geometry JSON back into a geometry
declare module 'esri/geometry/support/jsonUtils' {
    export function fromJSON (json: any): any
}
