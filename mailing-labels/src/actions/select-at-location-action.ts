/**
 * Select at Location message action (Mailing Labels)
 *
 * Lets other widgets (Search, Map, an assistant, anything that publishes a
 * location or a record selection) hand a place to this widget through the
 * Experience Builder message action framework. Wire it on the sending
 * widget's Action tab.
 *
 * The point is passed to the widget through MutableStoreManager as
 * `actionPoint`, the same payload the widget already reads.
 *
 * A sender may add `distanceFeet` to the message. When it does, that buffer is
 * applied to the selection; when it does not, the widget keeps the buffer the
 * person already has set.
 */
import { AbstractMessageAction, MessageType, MutableStoreManager, getAppStore, appActions } from 'jimu-core'
import type { Message, MessageDescription } from 'jimu-core'

interface PlainPoint { x: number, y: number, spatialReference?: any }

/** A point from whatever geometry a record carries: the point itself, or the middle of its extent. */
function pointOf (geometry: any): PlainPoint | null {
  if (!geometry) return null
  const sr = geometry.spatialReference?.toJSON?.() ?? geometry.spatialReference ?? { wkid: 4326 }
  if (geometry.type === 'point' || (typeof geometry.x === 'number' && typeof geometry.y === 'number')) return { x: geometry.x, y: geometry.y, spatialReference: sr }
  const e = geometry.extent
  if (!e) return null
  const c = e.center
  const x = c?.x ?? (e.xmin + e.xmax) / 2
  const y = c?.y ?? (e.ymin + e.ymax) / 2
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y, spatialReference: sr } : null
}

export default class SelectAtLocationAction extends AbstractMessageAction {
  filterMessageDescription (messageDescription: MessageDescription): boolean {
    return [MessageType.LocationChange, MessageType.DataRecordsSelectionChange].includes(messageDescription.messageType)
  }

  filterMessage (_message: Message): boolean {
    return true
  }

  getSettingComponentUri (): string {
    return null as any
  }

  onExecute (message: Message): Promise<boolean> {
    const m = message as any
    let point: PlainPoint | null = null
    let address: string | null = typeof m.label === 'string' && m.label ? m.label : null
    if (message.type === MessageType.DataRecordsSelectionChange) {
      const record = m.records?.[0]
      const feature = record?.feature ?? record?.data
      point = pointOf(feature?.geometry ?? record?.geometry)
      const a = feature?.attributes ?? record?.getData?.() ?? {}
      address = address ?? a.Match_addr ?? a.address ?? a.Address ?? a.StAddr ?? a.ShortLabel ?? a.PlaceName ?? null
    } else {
      const loc = m.point ?? m.location
      if (loc) point = { x: loc.x ?? loc.longitude, y: loc.y ?? loc.latitude, spatialReference: loc.spatialReference?.toJSON?.() ?? loc.spatialReference ?? { wkid: 4326 } }
    }
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return Promise.resolve(true)
    const feet = Number(m.distanceFeet)
    const payload: any = { point, address, timestamp: Date.now() }
    if (Number.isFinite(feet) && feet > 0) { payload.applyBuffer = true; payload.bufferDistance = feet; payload.bufferUnit = 'feet' }
    MutableStoreManager.getInstance().updateStateValue(this.widgetId, 'actionPoint', payload)
    getAppStore().dispatch(appActions.widgetStatePropChange(this.widgetId, 'actionTriggered', Date.now()))
    return Promise.resolve(true)
  }
}
