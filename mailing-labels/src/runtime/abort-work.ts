/**
 * Cancelling map work (layer queries, goTo, address lookups) that nobody is waiting for any more:
 * the widget closed, the selection was cleared, the map changed or the widget was removed.
 * Esri's guidance: pass an AbortSignal, cancel old work, and never treat a cancelled request as
 * a failure. Pure logic with no esri or jimu imports, so the node tests can load it.
 */

/** True for the error a request throws when its signal aborts (Maps SDK, fetch and the geocoder XHR). */
export function isAbortError (error: any): boolean {
    if (!error) return false
    return error.name === 'AbortError' || error?.details?.name === 'AbortError'
}

/** One AbortController at a time: cancel() aborts everything started so far and starts afresh. */
export class WorkCanceller {
    private controller = new AbortController()

    /** The signal for work started now. */
    get signal (): AbortSignal {
        return this.controller.signal
    }

    cancel (): void {
        this.controller.abort()
        this.controller = new AbortController()
    }
}
