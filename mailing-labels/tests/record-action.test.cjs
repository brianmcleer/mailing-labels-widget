// The Mailing labels data action: the off-by-default setting, the payload built from
// another widget's records, and the wiring that keeps every path behind the setting.
// Run from the widget folder:   node --test tests/record-action.test.cjs
// EXB_CLIENT can override the local Experience Builder client path.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const client = process.env.EXB_CLIENT || 'C:/arcgis-experience-builder-1.22/client'
const ts = createRequire(path.join(client, 'package.json'))('typescript')
const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
function load (file, imports = {}) {
  const code = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
  }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports, require: name => { if (!(name in imports)) throw new Error('unexpected import ' + name); return imports[name] }, console, JSON, Date, isFinite, Number, Array, Promise })
  return exports
}
const ra = load('src/runtime/record-action.ts')

const SR = { wkid: 2232 }
const polygon = (x) => ({ rings: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 0]]], spatialReference: SR })
const point = (x, y) => ({ x, y, spatialReference: SR })
// A framework record the way Table and Select hand it over: a feature with a live geometry.
const record = (json) => ({ feature: { geometry: { ...json, toJSON: () => json } } })

test('off unless enableDataAction is exactly true; the shipped config leaves it off', () => {
  assert.equal(ra.dataActionEnabled({ enableDataAction: true }), true)
  for (const c of [undefined, null, {}, { enableDataAction: false }, { enableDataAction: 'true' }, { enableDataAction: 1 }]) assert.equal(ra.dataActionEnabled(c), false)
  assert.equal(JSON.parse(read('config.json')).enableDataAction, undefined)
})

test('shapeKind tells the five shapes apart and rejects anything else', () => {
  assert.equal(ra.shapeKind(polygon(0)), 'polygon')
  assert.equal(ra.shapeKind({ paths: [[[0, 0], [1, 1]]] }), 'polyline')
  assert.equal(ra.shapeKind({ points: [[0, 0]] }), 'multipoint')
  assert.equal(ra.shapeKind({ xmin: 0, ymin: 0, xmax: 2, ymax: 2 }), 'extent')
  assert.equal(ra.shapeKind(point(1, 2)), 'point')
  for (const bad of [null, undefined, 'x', {}, { rings: [] }, { paths: [] }, { points: [] }, { x: NaN, y: 1 }, { x: '1', y: 2 }, { xmin: null, ymin: 0, xmax: 1, ymax: 1 }]) assert.equal(ra.shapeKind(bad), null)
})

test('recordShape reads the shape from a record as a plain copy with its spatial reference', () => {
  const json = polygon(5)
  const out = ra.recordShape(record(json))
  assert.deepEqual(JSON.parse(JSON.stringify(out)), json)
  assert.notEqual(out, json)
  assert.equal(typeof out.toJSON, 'undefined')
  // A record with getGeometry(), and one whose data is the feature
  assert.equal(ra.shapeKind(ra.recordShape({ getGeometry: () => point(1, 1) })), 'point')
  assert.equal(ra.shapeKind(ra.recordShape({ data: { geometry: point(2, 2) } })), 'point')
  // The spatial reference kept on the live geometry is carried over
  const live = { x: 1, y: 2, toJSON: () => ({ x: 1, y: 2 }), spatialReference: { toJSON: () => SR } }
  assert.deepEqual(JSON.parse(JSON.stringify(ra.recordShape({ feature: { geometry: live } }).spatialReference)), SR)
  for (const bad of [null, {}, { feature: {} }, { feature: { geometry: {} } }, { getGeometry: () => { throw new Error('x') } }]) assert.equal(ra.recordShape(bad), null)
})

test('buildRecordPayload: one kind of shape, records without one left out, counts kept', () => {
  const p = ra.buildRecordPayload([record(polygon(0)), {}, record(point(9, 9)), record(polygon(2))], 1234)
  assert.equal(p.kind, 'polygon')
  assert.equal(p.geometries.length, 2)
  assert.equal(p.received, 4)
  assert.equal(p.skipped, 2)
  assert.equal(p.timestamp, 1234)
  assert.equal(ra.isRecordPayload(p), true)
  assert.equal(ra.buildRecordPayload([{}, null], 1), null)
  assert.equal(ra.buildRecordPayload(undefined, 1), null)
})

test('buildRecordPayload stops at the cap and counts the rest as left out', () => {
  const many = Array.from({ length: 12 }, (_, i) => record(point(i, i)))
  const p = ra.buildRecordPayload(many, 1, 5)
  assert.equal(p.geometries.length, 5)
  assert.equal(p.skipped, 7)
  assert.equal(ra.RECORD_ACTION_MAX, 500)
})

test('isRecordPayload refuses anything the widget did not write', () => {
  for (const bad of [null, {}, { geometries: [], timestamp: 1 }, { geometries: [point(1, 1)], kind: 'polygon', timestamp: 1 }, { geometries: [point(1, 1)], kind: 'point' }, { geometries: [{ junk: 1 }], kind: 'point', timestamp: 1 }]) {
    assert.equal(ra.isRecordPayload(bad), false)
  }
})

test('the action offers nothing while the setting is off, and only for records with a shape', async () => {
  const state = { appConfig: { widgets: { w1: { config: { enableDataAction: false } } } } }
  const stored = []
  const dispatched = []
  class AbstractDataAction { constructor () { this.widgetId = 'w1' } }
  const Action = load('src/actions/mailing-labels-data-action.ts', {
    '../runtime/record-action': ra,
    'jimu-core': {
      AbstractDataAction,
      DataLevel: { Records: 'RECORDS', DataSource: 'DATA_SOURCE' },
      MutableStoreManager: { getInstance: () => ({ updateStateValue: (...a) => stored.push(a) }) },
      getAppStore: () => ({ getState: () => state, dispatch: a => dispatched.push(a) }),
      appActions: { widgetStatePropChange: (...a) => a }
    }
  }).default
  const action = new Action()
  const sets = [{ records: [record(polygon(0)), record(polygon(3))] }]
  assert.equal(await action.isSupported(sets, 'RECORDS'), false)
  assert.equal(await action.onExecute(sets, 'RECORDS'), false)
  assert.equal(stored.length, 0)

  state.appConfig.widgets.w1.config.enableDataAction = true
  assert.equal(await action.isSupported(sets, 'RECORDS'), true)
  assert.equal(await action.isSupported(sets, 'DATA_SOURCE'), false)
  assert.equal(await action.isSupported([{ records: [{}] }], 'RECORDS'), false)
  assert.equal(await action.isSupported([], 'RECORDS'), false)
  assert.equal(await action.onExecute(sets, 'RECORDS'), true)
  assert.equal(stored.length, 1)
  assert.equal(stored[0][0], 'w1')
  assert.equal(stored[0][1], 'actionRecords')
  assert.equal(stored[0][2].geometries.length, 2)
  assert.equal(dispatched.length, 1)
  // The builder reads its config from appStateInBuilder
  const inBuilder = { appStateInBuilder: { appConfig: { widgets: { w1: { config: { enableDataAction: true } } } } } }
  Object.keys(state).forEach(k => delete state[k]); Object.assign(state, inBuilder)
  assert.equal(await action.isSupported(sets, 'RECORDS'), true)
})

test('wiring: the manifest declares the action, and the widget reads records only behind the setting', () => {
  const manifest = JSON.parse(read('manifest.json'))
  assert.deepEqual(manifest.dataActions.map(a => a.name + '|' + a.uri), ['mailingLabels|actions/mailing-labels-data-action'])
  assert.ok(fs.existsSync(path.join(root, 'src', manifest.dataActions[0].icon)))
  const w = read('src/runtime/widget.tsx')
  const at = w.indexOf('private processRecordAction = () => {')
  const body = w.slice(at, w.indexOf('clearParcelMailingResults = () => {'))
  assert.ok(body.indexOf('if (!dataActionEnabled(this.props.config)) return;') < body.indexOf('mutableStateProps?.actionRecords'))
  assert.ok(body.includes('this.handleExternalGeometry('))
  assert.equal(w.split('this.processRightClickAction();\n        this.processRecordAction();').length - 1, 2, 'checked on mount and on update')
  assert.ok(body.includes('if (this.actionRecordsTimer !== null) return;'), 'one wait at a time')
  assert.ok(read('src/setting/setting.tsx').includes("checked={this.props.config?.enableDataAction === true}"))
})

test('help guide and strings: the data action section shows only when the setting is on', () => {
  const messages = load('src/runtime/translations/default.ts').default
  const setting = load('src/setting/translations/default.ts').default
  const help = load('src/runtime/helpSections.ts')
  const t = id => { assert.equal(typeof messages[id], 'string', id); return messages[id] }
  const flags = { mapConnected: true, geometrySelection: true, addressSearch: false, ownerAddresses: false }
  assert.ok(!help.buildHelpSections(t, flags).some(s => s.key === 'data-action'))
  const on = help.buildHelpSections(t, { ...flags, dataAction: true }).find(s => s.key === 'data-action')
  assert.ok(on && on.body.length === 1)
  assert.equal(messages._action_mailingLabels_label, 'Mailing labels')
  for (const key of ['helpDataAction', 'dataActionNoMap', 'dataActionSomeSkipped', 'dataActionFailed']) {
    assert.ok(!/[\u2013\u2014]/.test(messages[key]), key + ' has a dash')
    assert.ok(!/\b(instance|session|persist|sync|toggle|modal)\b/i.test(messages[key]), key + ' uses a banned word')
  }
  assert.ok(messages.dataActionSomeSkipped.includes('{used}') && messages.dataActionSomeSkipped.includes('{received}'))
  for (const key of ['uiOfferDataAction', 'dataActionSettingHelp']) assert.equal(typeof setting[key], 'string', key)
  assert.ok(setting.dataActionSettingHelp.split(/[.!?]\s/).length <= 3, 'setting hint is at most 3 sentences')
})
