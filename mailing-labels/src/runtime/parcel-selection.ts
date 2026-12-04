import { layerKey, layerLink } from './layer-source'

export interface SelectedParcel {
    id: string
    objectId: number | string
    label: string
    geometry: any
}

/** The configured address layer that holds the parcel polygons (parcelSearchLayer, default owner),
 *  falling back to the other address layer when the chosen one is not set.
 *  Returns a layer key: a map layer id, or 'url:' + service URL for a layer that is not in the map. */
export function inheritedParcelLayerId(config: any): string {
    // An address layer that is linked to a map layer is selected through that map layer,
    // so that map layer is where parcels are picked.
    const parcelKey = (kind: 'physical' | 'owner'): string => layerLink(config, kind)?.layerId || layerKey(config, kind)
    const physical = parcelKey('physical')
    const owner = parcelKey('owner')
    return config?.parcelSearchLayer === 'physical' ? physical || owner : owner || physical
}

/** Fetch full boundaries in the map's spatial reference, never display-generalized geometry.
 *  The optional signal cancels the request when the lookup is no longer wanted. */
export async function queryParcelGeometry(layer: any, objectId: number | string, spatialReference: any, signal?: AbortSignal): Promise<any> {
    const query = layer.createQuery()
    query.objectIds = [objectId]
    query.returnGeometry = true
    query.outFields = [layer.objectIdField]
    query.outSpatialReference = spatialReference
    const result = await layer.queryFeatures(query, signal ? { signal } : undefined)
    const geometry = result.features[0]?.geometry
    if (geometry?.type !== 'polygon') throw new Error('parcelSearchNoGeometry')
    return geometry
}

export function combinedParcelGeometry(parcels: SelectedParcel[], union: (geometries: any[]) => any): any {
    if (!parcels.length) throw new Error('parcelSearchNoGeometry')
    const geometry = parcels.length === 1 ? parcels[0].geometry : union(parcels.map(parcel => parcel.geometry))
    if (geometry?.type !== 'polygon') throw new Error('parcelSearchNoGeometry')
    return geometry
}
