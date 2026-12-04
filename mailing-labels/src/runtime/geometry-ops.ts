/**
 * Geometry work through the Maps SDK geometry operators (geometryEngine is deprecated since 4.32).
 *
 * Maps SDK 5.2 (Experience Builder 1.22) renamed each operator's execute() to <name>Execute(),
 * for example bufferOperator.bufferExecute(), and deprecated the old names. Experience Builder
 * 1.20 and 1.21 ship an SDK that only has execute(). Every call below uses the new name when the
 * SDK has it and the old name otherwise, so the widget keeps working on all three releases.
 *
 * The geodesic buffer needs its projection engine loaded first: call loadGeometryOperators()
 * before bufferGeometry(..., geodesic = true). The async flows do; the widget also loads it when
 * it connects to the map, so the one synchronous caller (the multipoint preview) finds it ready.
 */

// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as bufferOperator from 'esri/geometry/operators/bufferOperator'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as geodesicBufferOperator from 'esri/geometry/operators/geodesicBufferOperator'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as intersectsOperator from 'esri/geometry/operators/intersectsOperator'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as equalsOperator from 'esri/geometry/operators/equalsOperator'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as distanceOperator from 'esri/geometry/operators/distanceOperator'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as containsOperator from 'esri/geometry/operators/containsOperator'
// @ts-ignore -- Experience Builder resolves the Maps SDK runtime module.
import * as unionOperator from 'esri/geometry/operators/unionOperator'

/** The SDK 5.2 name of an operator function, else its name before 5.2. */
export function operatorFunction (operator: any, newName: string, oldName: string = 'execute'): (...args: any[]) => any {
    const fn = operator?.[newName] ?? operator?.[oldName]
    if (typeof fn !== 'function') throw new Error(`Geometry operator ${newName} is not available`)
    return fn
}

/** Load what the geodesic buffer needs. Safe to call many times. */
export async function loadGeometryOperators (): Promise<void> {
    const isLoaded = operatorFunction(geodesicBufferOperator, 'geodesicBufferIsLoaded', 'isLoaded')
    if (!isLoaded()) await operatorFunction(geodesicBufferOperator, 'geodesicBufferLoad', 'load')()
}

/**
 * Buffer one geometry by a distance in feet, meters, kilometers or miles. Geodesic for maps in
 * geographic coordinates or Web Mercator, planar otherwise. Null when the result is empty.
 */
export function bufferGeometry (geometry: any, distance: number, unit: string, geodesic: boolean): any {
    const result = geodesic
        ? operatorFunction(geodesicBufferOperator, 'geodesicBufferExecute')(geometry, distance, { unit })
        : operatorFunction(bufferOperator, 'bufferExecute')(geometry, distance, { unit })
    return result || null
}

export function geometriesIntersect (geometry1: any, geometry2: any): boolean {
    return operatorFunction(intersectsOperator, 'intersectsExecute')(geometry1, geometry2) === true
}

export function geometriesEqual (geometry1: any, geometry2: any): boolean {
    return operatorFunction(equalsOperator, 'equalsExecute')(geometry1, geometry2) === true
}

/** True when geometry1 contains geometry2. */
export function geometryContains (geometry1: any, geometry2: any): boolean {
    return operatorFunction(containsOperator, 'containsExecute')(geometry1, geometry2) === true
}

/** Planar distance between two geometries in the given unit. */
export function planarDistance (geometry1: any, geometry2: any, unit: string): number {
    return operatorFunction(distanceOperator, 'distanceExecute')(geometry1, geometry2, { unit })
}

/** One geometry from many; null when there is nothing to join. */
export function unionGeometries (geometries: any[]): any {
    return operatorFunction(unionOperator, 'unionExecuteMany', 'executeMany')(geometries) || null
}
