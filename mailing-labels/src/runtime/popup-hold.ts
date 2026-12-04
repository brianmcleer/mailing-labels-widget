/**
 * Turning map popups off while the widget needs map clicks, and putting them back afterwards.
 *
 * Experience Builder 1.22 draws the map with the arcgis-map component, whose `popupDisabled`
 * property is the supported switch. The view's `popupEnabled` is used only when there is no map
 * component. Several parts of the widget can need popups off at once (the open widget, Add and
 * Delete modes, parcel picking), so each one holds them by name. Popups come back only when the
 * last hold is released, and they come back to what the app had before the first hold: never
 * forced on, so an app that keeps popups off stays that way.
 *
 * Pure logic with no esri or jimu imports, so the node tests can load it.
 */

/** Where the popup switch lives: the JimuMapView's map component, else its view. */
export interface PopupTarget {
    mapComponent?: any
    view?: any
}

/** True when popups are currently off on the target. */
export function readPopupDisabled (target: PopupTarget | null | undefined): boolean {
    const component = target?.mapComponent
    if (component && 'popupDisabled' in component) return component.popupDisabled === true
    return target?.view ? target.view.popupEnabled === false : false
}

/** Turn popups off or on through the map component, falling back to the view. */
export function writePopupDisabled (target: PopupTarget | null | undefined, disabled: boolean): void {
    const component = target?.mapComponent
    if (component && 'popupDisabled' in component) {
        component.popupDisabled = disabled
        return
    }
    if (target?.view) target.view.popupEnabled = !disabled
}

/** Close a popup that is already open, so it does not linger while popups are off. */
export function closeOpenPopup (target: PopupTarget | null | undefined): void {
    try {
        const component = target?.mapComponent
        if (component && typeof component.closePopup === 'function') { component.closePopup(); return }
        const view = target?.view
        if (view && typeof view.closePopup === 'function') { view.closePopup(); return }
        // Maps SDK 4.x: the popup object exists from the start
        if (view?.popup && 'visible' in view.popup) view.popup.visible = false
    } catch (error) {
        // No popup to close on this map
    }
}

export class PopupHold {
    private reasons = new Set<string>()
    private prior: boolean | null = null
    private target: PopupTarget | null = null

    /** Turn popups off for `reason`. The first hold remembers what the app had. */
    hold (target: PopupTarget | null | undefined, reason: string): void {
        if (!target || (!target.mapComponent && !target.view)) return
        // A different map: give the old one its popups back before taking over the new one
        if (this.target && !sameTarget(this.target, target)) this.releaseAll()
        if (this.reasons.size === 0) {
            this.target = target
            this.prior = readPopupDisabled(target)
            writePopupDisabled(target, true)
            closeOpenPopup(target)
        }
        this.reasons.add(reason)
    }

    /** Drop the hold for `reason`. The last release puts the app's own setting back. */
    release (reason: string): void {
        if (!this.reasons.delete(reason)) return
        if (this.reasons.size === 0) this.restore()
    }

    /** Drop every hold, for example when the widget closes or the map changes. */
    releaseAll (): void {
        if (this.reasons.size === 0) return
        this.reasons.clear()
        this.restore()
    }

    isHolding (reason?: string): boolean {
        return reason ? this.reasons.has(reason) : this.reasons.size > 0
    }

    private restore (): void {
        if (this.target && this.prior !== null) writePopupDisabled(this.target, this.prior)
        this.target = null
        this.prior = null
    }
}

function sameTarget (a: PopupTarget, b: PopupTarget): boolean {
    return (a.mapComponent || a.view) === (b.mapComponent || b.view)
}
