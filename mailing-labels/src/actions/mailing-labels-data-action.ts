/**
 * Mailing labels data action (Mailing Labels)
 *
 * Offers "Mailing labels" wherever Experience Builder lists data actions: a Table, a
 * Select or List widget, a right-click menu. The records' shapes are handed to this
 * widget, which selects addresses with them the way it does with a drawn shape, using
 * the buffer distance the person has set.
 *
 * Nothing is offered unless the builder turned on "Offer Mailing labels as a data action"
 * in the widget settings, so apps built before the setting existed are unchanged.
 *
 * The shapes are passed through MutableStoreManager as `actionRecords`. The framework
 * opens this widget after the action runs.
 */
import { AbstractDataAction, DataLevel, MutableStoreManager, getAppStore, appActions } from 'jimu-core'
import type { DataRecordSet } from 'jimu-core'
import { dataActionEnabled, buildRecordPayload, recordShape } from '../runtime/record-action'

export default class MailingLabelsDataAction extends AbstractDataAction {
  private enabled (): boolean {
    const state: any = getAppStore().getState()
    const appConfig = state?.appStateInBuilder?.appConfig ?? state?.appConfig
    return dataActionEnabled(appConfig?.widgets?.[this.widgetId]?.config)
  }

  private recordsOf (dataSets: DataRecordSet[]): any[] {
    const out: any[] = []
    ;(dataSets || []).forEach((set: any) => { (set?.records || []).forEach((r: any) => out.push(r)) })
    return out
  }

  isSupported (dataSets: DataRecordSet[], dataLevel: DataLevel): Promise<boolean> {
    try {
      if (!this.enabled() || dataLevel !== DataLevel.Records) return Promise.resolve(false)
      return Promise.resolve(this.recordsOf(dataSets).some(r => recordShape(r) !== null))
    } catch (e) {
      return Promise.resolve(false)
    }
  }

  onExecute (dataSets: DataRecordSet[], dataLevel: DataLevel): Promise<boolean> {
    if (!this.enabled() || dataLevel !== DataLevel.Records) return Promise.resolve(false)
    const payload = buildRecordPayload(this.recordsOf(dataSets))
    if (!payload) return Promise.resolve(false)
    MutableStoreManager.getInstance().updateStateValue(this.widgetId, 'actionRecords', payload)
    getAppStore().dispatch(appActions.widgetStatePropChange(this.widgetId, 'actionTriggered', payload.timestamp))
    return Promise.resolve(true)
  }
}
