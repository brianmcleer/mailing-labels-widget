// Run with Node 22.18+ from the widget folder. EXB_CLIENT can override the local SDK path.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const client = process.env.EXB_CLIENT || 'C:/arcgis-experience-builder-1.22/client'
const sdkRequire = createRequire(path.join(client, 'package.json'))
const ts = sdkRequire('typescript')
const root = path.resolve(__dirname, '..')
function load(file, imports = {}) {
    const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
    }).outputText
    const exports = {}
    const fallback = new Proxy(function () {}, { get: (_target, key) => key === '__esModule' ? false : fallback })
    vm.runInNewContext(code, { exports, require: name => imports[name] || fallback, console,
        window: { addEventListener() {}, removeEventListener() {} }, document: { addEventListener() {}, removeEventListener() {} }, localStorage: { getItem: () => null },
        CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail } },
        setTimeout: () => 0, clearTimeout() {}, URL, URLSearchParams, Blob, AbortController, XMLHttpRequest: class { constructor() { return new globalThis.TestXHR() } }, fetch: (...args) => globalThis.fetch(...args) })
    return exports
}
const { parcelWhere } = load('src/runtime/parcel-query.ts')
const layerSource = load('src/runtime/layer-source.ts')
const nameField = load('src/runtime/name-field.ts')
const linked = load('src/runtime/linked-records.ts')
const fieldLabels = load('src/runtime/field-labels.ts')
const popupHold = load('src/runtime/popup-hold.ts')
const abortWork = load('src/runtime/abort-work.ts')
const parcelSelection = load('src/runtime/parcel-selection.ts', { './layer-source': layerSource })
const layer = { fields: [{ name: 'PARCEL', type: 'string' }, { name: 'ID', type: 'big-integer' }, { name: 'VALUE', type: 'double' }] }
test('exact text query preserves leading zeros, escapes apostrophes and treats wildcards literally', () => {
    assert.equal(parcelWhere(layer, 'PARCEL', ' 00123 '), "PARCEL = '00123'")
    assert.equal(parcelWhere(layer, 'PARCEL', "O'Brien"), "PARCEL = 'O''Brien'")
    assert.equal(parcelWhere(layer, 'PARCEL', '%_'), "PARCEL = '%_'")
})
test('numeric identifiers retain precision and reject SQL, non-finite values, blanks and invalid fields', () => {
    assert.equal(parcelWhere(layer, 'ID', '9223372036854775807'), 'ID = 9223372036854775807')
    assert.equal(parcelWhere(layer, 'VALUE', '12.5'), 'VALUE = 12.5')
    for (const value of ['1 OR 1=1', 'NaN', 'Infinity', '', '1.5']) assert.throws(() => parcelWhere(layer, 'ID', value))
    assert.throws(() => parcelWhere(layer, 'MISSING', '1'))
})
const messages = load('src/runtime/translations/default.ts').default
const help = load('src/runtime/helpSections.ts')
test('parcel help is gated and every message resolves', () => {
    const flags = { mapConnected: true, geometrySelection: false, addressSearch: false, ownerAddresses: false }
    const t = id => { assert.equal(typeof messages[id], 'string', id); return messages[id] }
    assert.ok(!help.buildHelpSections(t, flags).some(s => s.key === 'parcel-search'))
    assert.ok(help.buildHelpSections(t, { ...flags, parcelSearch: true }).some(s => s.key === 'parcel-search'))
})
// The class renders through ThemeScope (theme tokens, WIDGETHANDOFF 11.2); tests call the body with fixed tokens.
const TOKENS = { primary: 'PRIMARY', primaryText: 'PRIMARY_TEXT', surface: 'SURFACE', background: 'BACKGROUND', text: 'TEXT', textSecondary: 'TEXT_SECONDARY',
    divider: 'DIVIDER', danger: 'DANGER', warning: 'WARNING', warningBg: 'WARNING_BG', info: 'INFO', infoBg: 'INFO_BG', radius: 'RADIUS', radiusLg: 'RADIUS_LG', shadow: 'SHADOW', shadowHover: 'SHADOW_HOVER' }
const renderTree = instance => instance.render().props.children(TOKENS)
function fixture(queryFeatures, extraImports = {}) {
    const buffered = { type: 'polygon', rings: [[[10, 10]]] }
    const buffers = []
    class Component { constructor(props) { this.props = props } }
    class Graphic { constructor(options) { Object.assign(this, options) } }
    const Widget = load('src/runtime/widget.tsx', {
        'jimu-core': { React: { PureComponent: Component }, jsx: (type, props) => ({ type, key: props?.key, props }) },
        'esri/Graphic': Graphic,
        './geometry-ops': { loadGeometryOperators: async () => {}, bufferGeometry: (g, d, u, geodesic) => { buffers.push([g, d, u, geodesic]); return buffered } },
        './abort-work': abortWork,
        './translations/default': messages,
        './i18n-t': { __setIntl() {}, __t: id => messages[id] || id, __tc: value => value },
        './parcel-selection': parcelSelection,
        './layer-source': layerSource,
        './name-field': nameField,
        './linked-records': linked,
        './field-labels': fieldLabels,
        './popup-hold': popupHold,
        './layout': load('src/runtime/layout.ts'),
        ...extraImports,
        '../config': { LABEL_FORMATS: { avery5160: { width: 189, height: 72, labelsPerRow: 3, rowsPerPage: 10 } } }
    }).default
    const instance = new Widget({ id: 'test', config: {} })
    instance.setState = update => { Object.assign(instance.state, typeof update === 'function' ? update(instance.state) : update) }
    const layer = { objectIdField: 'OID', createQuery: () => ({}), queryFeatures }
    instance.state.mapView = { view: { spatialReference: { isWebMercator: true } } }
    instance.state.bufferDistance = 100
    instance.state.bufferUnit = 'feet'
    instance.state.widgetOpen = true
    instance.getCurrentActiveLayer = () => layer
    instance.realClearAllHighlights = instance.clearAllHighlights
    instance.clearAllHighlights = () => {}
    instance.realHighlightSelectedFeatures = instance.highlightSelectedFeatures
    instance.highlightSelectedFeatures = async (_features, target) => { assert.equal(target, layer) }
    instance.showMessage = () => {}
    return { instance, buffers, buffered }
}
test('full multipart parcel polygon drives the buffer and selected owner/physical target', async () => {
    let query
    const f = fixture(async q => { query = q; return { features: [{ attributes: { OID: 7 } }] } })
    const polygon = { type: 'polygon', rings: [[[1, 1]], [[3, 3]]] }
    await f.instance.applyParcelGeometry(polygon, () => true)
    assert.equal(f.buffers[0][0], polygon)
    assert.equal(f.buffers[0][1], 100)
    assert.equal(query.geometry, f.buffered)
    assert.equal(query.num, 2000)
    assert.equal(f.instance.state.selections[0].featureObjectIds[0], 7)
})
test('zero buffer uses the parcel polygon directly', async () => {
    let query
    const f = fixture(async q => { query = q; return { features: [] } })
    f.instance.state.bufferDistance = 0
    const polygon = { type: 'polygon', rings: [] }
    await f.instance.applyParcelGeometry(polygon, () => true)
    assert.equal(query.geometry, polygon)
    assert.equal(f.buffers.length, 0)
    assert.equal(f.instance.state.selectedFeatureCount, 0)
})
test('invalidating an in-flight selection prevents it restoring records', async () => {
    let finish
    const f = fixture(() => new Promise(resolve => { finish = resolve }))
    const pending = f.instance.applyParcelGeometry({ type: 'polygon' }, () => true)
    await new Promise(resolve => setImmediate(resolve))
    f.instance.parcelSearchRevision++
    finish({ features: [{ attributes: { OID: 9 } }] })
    await pending
    assert.equal(f.instance.state.selectedFeatureCount, 0)
})

test('parcel layer inherits original configuration, including owner-only apps', () => {
    assert.equal(parcelSelection.inheritedParcelLayerId({ selectedLayerId: 'primary', parcelSearchLayerId: 'obsolete' }), 'primary')
    assert.equal(parcelSelection.inheritedParcelLayerId({ ownerLayerId: 'owners' }), 'owners')
    assert.equal(parcelSelection.inheritedParcelLayerId({ selectedLayerId: 'primary', ownerLayerId: 'owners', enabledAddressTypes: { physical: false } }), 'owners')
})

function panelFixture(options = {}) {
    const slots = [], effects = [], overlays = [], zooms = [], queries = [], signals = [], clicks = new Set()
    let cursor = 0, output, invalidations = 0, applied, picking = false
    const React = {
        useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
        useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial } },
        useEffect(fn, deps) {
            const i = cursor++, old = slots[i]
            if (!old || deps.some((dep, n) => old.deps[n] !== dep)) effects.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: fn() } })
        }
    }
    const jsx = (type, props) => ({ type, props })
    const geometries = [1, 2, 3].map(id => ({ type: 'polygon', id, extent: { expand: () => ({ extentOf: id }) } }))
    const union = { type: 'polygon', union: true, extent: { expand: () => ({ all: true }) } }
    const Search = load('src/runtime/components/ParcelSearch.tsx', {
        'jimu-core': { React }, 'jimu-ui': { Button: 'button', TextInput: 'input', Select: 'select', Option: 'option' },
        'react/jsx-runtime': { jsx, jsxs: jsx }, '../theme': { useTokens: () => ({ primary: '#123456' }) },
        '../parcel-query': { parcelWhere }, '../parcel-selection': parcelSelection,
        '../geometry-ops': { unionGeometries: items => { union.parts = items; return union } },
        'esri/Graphic': class { constructor(properties) { Object.assign(this, properties) } },
        'esri/layers/GraphicsLayer': class {
            graphics = []
            add(graphic) { this.graphics.push(graphic) }
            removeAll() { this.graphics = [] }
            destroy() { this.destroyed = true }
        }
    }).default
    const source = {
        type: 'feature', geometryType: 'polygon', fields: layer.fields, objectIdField: 'OID', load: async () => {},
        createQuery: () => ({ where: 'ACTIVE = 1' }),
        queryFeatures: async (query, requestOptions) => {
            queries.push(query); signals.push(requestOptions?.signal)
            if (options.query) return options.query(query, geometries)
            const ids = query.geometry ? [query.geometry.id] : query.objectIds || (options.single ? [1] : [1, 2])
            return { features: ids.map(id => ({ attributes: { PARCEL: '00' + id, OID: id }, geometry: geometries[id - 1] })) }
        }
    }
    const props = {
        view: { map: { findLayerById: () => source, add: layer => overlays.push(layer), remove: layer => overlays.splice(overlays.indexOf(layer), 1) },
            on: (_event, fn) => { clicks.add(fn); return { remove: () => clicks.delete(fn) } },
            goTo: async target => { zooms.push(target); if (options.interruptedZoom) throw new Error('AbortError') },
            container: { style: { cursor: 'default' } }, popupEnabled: true, spatialReference: { wkid: 3857 } },
        layerId: 'primary', fieldName: options.mapOnly ? '' : 'PARCEL', bufferDistance: 20, bufferUnit: 'feet',
        t: (id, values) => values?.count !== undefined ? `${id}:${values.count}` : id,
        onBufferChange() {}, onPickingChange: active => { picking = active }, onSelectionChange: () => { invalidations++ },
        onApply: async (geometry, valid) => { applied = { geometry, valid } }
    }
    function flatten(node, result = []) {
        if (Array.isArray(node)) node.forEach(child => flatten(child, result))
        else if (node && typeof node === 'object') { result.push(node); flatten(node.props?.children, result) }
        return result
    }
    function render() { cursor = 0; output = Search(props); effects.splice(0).forEach(fn => fn()); return flatten(output) }
    const button = key => render().find(node => node.type === 'button' && node.props.children === key).props
    const nodes = () => render()
    const input = () => render().find(node => node.type === 'input' && node.props.type !== 'number').props
    const choose = id => render().find(node => node.type === 'select' && node.props['aria-label'] === 'parcelSearchMatch').props.onChange({ target: { value: String(id) } })
    const click = id => { [...clicks].forEach(fn => fn({ mapPoint: { id }, stopPropagation() {} })) }
    const flush = async () => { await new Promise(resolve => setImmediate(resolve)); render() }
    const cleanup = () => slots.forEach(slot => slot?.cleanup?.())
    render()
    return { props, nodes, button, input, choose, click, flush, cleanup, overlays, zooms, queries, signals, geometries,
        get invalidations() { return invalidations }, get applied() { return applied }, get picking() { return picking } }
}

for (const single of [false, true]) test(single ? 'single search match highlights and zooms automatically' : 'duplicate choices add full geometry without replacing earlier parcels', async () => {
    const f = panelFixture({ single, interruptedZoom: true })
    f.input().onChange({ target: { value: '001' } })
    await f.button('parcelSearchFind').onClick()
    assert.equal(f.queries[0].where, "(ACTIVE = 1) AND (PARCEL = '001')")
    if (!single) { await f.choose(1); await f.choose(2) }
    assert.equal(f.overlays[0].graphics.length, single ? 1 : 2)
    assert.ok(f.zooms.length > 0)
    await f.button('parcelApplySelected').onClick()
    assert.equal(f.applied.geometry.type, 'polygon')
    if (!single) assert.equal(f.applied.geometry.parts.length, 2)
    f.input().onChange({ target: { value: 'another parcel' } })
    assert.equal(f.overlays[0].graphics.length, single ? 1 : 2)
    f.cleanup(); assert.equal(f.overlays.length, 0)
})

test('rapid map clicks accumulate, deduplicate and buffer all parcels without moving the map', async () => {
    const f = panelFixture({ mapOnly: true })
    assert.ok(!f.nodes().some(n => n.type === 'input' && n.props.type !== 'number'))
    f.button('parcelPickOnMap').onClick(); f.nodes()
    assert.equal(f.picking, true)
    f.click(1); f.click(2); f.click(1)
    await f.flush()
    assert.equal(f.overlays[0].graphics.length, 2)
    assert.equal(f.zooms.length, 0)
    assert.equal(f.queries[0].spatialRelationship, 'intersects')
    assert.equal(f.queries[0].where, 'ACTIVE = 1')
    assert.equal(f.button('parcelApplySelected').disabled, false)
    await f.button('parcelApplySelected').onClick(); f.nodes()
    assert.equal(f.picking, false)
    assert.equal(f.applied.geometry.parts.length, 2)
    assert.equal(f.props.view.container.style.cursor, 'default')
    assert.equal(f.props.view.popupEnabled, true)
    const oldInvalidations = f.invalidations
    f.nodes().find(n => n.type === 'button' && n.props.children === 'parcelRemove').props.onClick()
    assert.equal(f.overlays[0].graphics.length, 1)
    assert.ok(f.invalidations > oldInvalidations)
    assert.equal(f.applied.valid(), false)
    f.button('parcelClearSelected').onClick(); f.nodes()
    assert.equal(f.overlays[0].graphics.length, 0)
    f.cleanup()
})

test('stopping map picks discards late service responses and restores map controls', async () => {
    let finish
    const f = panelFixture({ query: () => new Promise(resolve => { finish = resolve }) })
    f.button('parcelPickOnMap').onClick(); f.nodes(); f.click(1)
    await f.flush()
    assert.equal(f.signals[0].aborted, false)
    f.button('parcelStopPicking').onClick(); f.nodes()
    // The pick query is cancelled, not only ignored
    assert.equal(f.signals[0].aborted, true)
    finish({ features: [{ attributes: { OID: 1, PARCEL: '001' }, geometry: f.geometries[0] }] })
    await f.flush()
    assert.equal(f.overlays[0].graphics.length, 0)
    assert.equal(f.picking, false)
    f.cleanup()
})

test('changing buffer invalidates earlier mailing selection without losing source parcels', async () => {
    const f = panelFixture({ single: true })
    f.input().onChange({ target: { value: '001' } }); await f.button('parcelSearchFind').onClick()
    await f.button('parcelApplySelected').onClick()
    const before = f.invalidations
    f.props.bufferDistance = 200; f.nodes()
    assert.ok(f.invalidations > before)
    assert.equal(f.applied.valid(), false)
    assert.equal(f.overlays[0].graphics.length, 1)
    f.cleanup()
})

test('collapsing the parcel section stops picking but retains its collection and outline', async () => {
    const f = panelFixture()
    f.button('parcelPickOnMap').onClick(); f.nodes(); f.click(1); await f.flush()
    f.props.active = false; f.nodes(); f.nodes()
    assert.equal(f.picking, false)
    assert.equal(f.overlays[0].graphics.length, 1)
    f.props.active = true; f.nodes()
    assert.equal(f.button('parcelApplySelected').disabled, false)
    f.cleanup()
})

test('Escape in parcel picking does not trigger the legacy full reset', () => {
    const f = fixture(async () => ({ features: [] }))
    f.instance.state.isPickingParcels = true
    f.instance.resetWidgetState = () => assert.fail('Escape erased the parcel set')
    f.instance.handleKeyDown({ key: 'Escape' })
})

test('switching mailing address type preserves parcels while invalidating mailing results', async () => {
    const f = panelFixture({ single: true })
    f.input().onChange({ target: { value: '001' } }); await f.button('parcelSearchFind').onClick()
    await f.button('parcelApplySelected').onClick()
    f.props.addressType = 'owner'; f.nodes()
    assert.equal(f.overlays[0].graphics.length, 1)
    assert.equal(f.applied.valid(), false)
    f.cleanup()
})

test('all parcel controls and help strings exist in all shipped locale catalogs', () => {
    const runtimeKeys = [...fs.readFileSync(path.join(root, 'src/runtime/components/ParcelSearch.tsx'), 'utf8').matchAll(/'((?:parcel|helpParcel)\w+)'/g)].map(match => match[1])
    const settings = load('src/setting/translations/default.ts').default
    const settingsKeys = [...fs.readFileSync(path.join(root, 'src/setting/ParcelSearchSettings.tsx'), 'utf8').matchAll(/'((?:parcel)\w+)'/g)].map(match => match[1])
    for (const [part, keys, defaults] of [['runtime', runtimeKeys, messages], ['setting', settingsKeys, settings]]) {
        for (const key of keys) assert.equal(typeof defaults[key], 'string', key)
        for (const name of fs.readdirSync(path.join(root, `src/${part}/translations`)).filter(name => name.endsWith('.js'))) {
            let catalog
            vm.runInNewContext(fs.readFileSync(path.join(root, `src/${part}/translations/${name}`), 'utf8'), {
                System: { register: (_deps, fn) => fn(value => { catalog = value }).execute() }
            })
            for (const key of keys) assert.equal(typeof catalog[key], 'string', `${part}/${name}: ${key}`)
        }
    }
})

test('parcel visibility is owner-only and selection cards keep their order', () => {
    const layout = load('src/runtime/layout.ts')
    const config = { enableParcelSearch: true }
    assert.equal(layout.showParcelSelection(config, 'owner', 'parcels', true), true)
    assert.equal(layout.showParcelSelection(config, 'physical', 'parcels', true), false)
    assert.equal(layout.showParcelSelection(config, 'owner', 'parcels', false), false)
    assert.equal(layout.SELECTION_ORDER.join(','), 'address-search-section,draw-section,parcel-search-section')
    // Cards collapse independently (Oct 2026 UX fix): no one-at-a-time accordion helper.
    assert.equal(layout.compactSections, undefined)
})

test('render places owner parcels after drawing, before output, with persistent export footer', () => {
    const { instance } = fixture(async () => ({ features: [] }))
    instance.props.config = { enableParcelSearch: true, selectedLayerId: 'parcels', enableGeometrySelection: true,
        enabledAddressTypes: { physical: true, owner: true }, selectedFields: {}, ownerFields: {}, useMapWidgetIds: ['map'] }
    instance.state.selectedLayer = { id: 'parcels' }
    instance.state.labelType = 'owner'
    instance.state.collapsedSections = { 'start-position': true }
    const root = renderTree(instance)
    const workflow = root.props.children[0]
    const keys = workflow.props.children.map(item => item.key)
    assert.ok(keys.indexOf('row-type') < keys.indexOf('draw-section'))
    assert.ok(keys.indexOf('draw-section') < keys.indexOf('parcel-search-section'))
    assert.ok(keys.indexOf('parcel-search-section') < keys.indexOf('output-settings'))
    assert.equal(root.props.children[1].props.children[0].key, 'action-buttons')
    instance.state.labelType = 'physical'
    const physical = renderTree(instance).props.children[0].props.children.map(item => item.key)
    assert.equal(physical.includes('parcel-search-section'), false)
})






// ---- Review list (Esri Community request: see selected records, remove some before export) ----
function reviewFixture() {
    const f = fixture(async () => ({ features: [] }))
    const ann = { attributes: { OID: 1, PID: 'A1', NAME: 'Ann', ADDR: '1 Main St' } }
    const bob = { attributes: { OID: 2, PID: 'B2', NAME: 'Bob', ADDR: '2 Main St' } }
    f.instance.props.config = { selectedLayerId: 'parcels', enabledAddressTypes: { physical: true }, useMapWidgetIds: ['map'],
        selectedFields: { name: 'NAME', address1: 'ADDR', recordId: 'PID' } }
    f.instance.state.selectedLayer = { id: 'parcels', objectIdField: 'OID' }
    f.instance.state.labelType = 'physical'
    f.instance.state.sortBy = 'none'
    f.instance.state.selections = [
        { selectionId: 's1', features: [ann, bob], featureObjectIds: [1, 2] },
        { selectionId: 's2', features: [{ attributes: { ...ann.attributes } }], featureObjectIds: [1] }
    ]
    return f
}
const findByKey = (node, key) => {
    if (!node || typeof node !== 'object') return null
    if (node.key === key) return node
    const kids = node.props && node.props.children
    for (const child of Array.isArray(kids) ? kids : [kids]) { const hit = findByKey(child, key); if (hit) return hit }
    return null
}

const reviewRows = instance => {
    const workflow = renderTree(instance).props.children[0]
    const card = workflow.props.children.find(item => item.key === 'review-list')
    return card ? findByKey(card, 'review').props.rows : null
}

test('review list dedupes records and Remove/Restore drive the exclusions', () => {
    const { instance } = reviewFixture()
    const records = instance.getSelectedRecords()
    assert.deepEqual([...records].map(r => r.attributes.OID), [1, 2])
    instance.toggleRecordExcluded('2')
    assert.deepEqual([...instance.applyReviewExclusions(records)].map(r => r.attributes.OID), [1])
    instance.toggleRecordExcluded('2')
    assert.deepEqual([...instance.applyReviewExclusions(records)].map(r => r.attributes.OID), [1, 2])
    instance.toggleRecordExcluded('1'); instance.toggleRecordExcluded('2')
    instance.restoreAllRecords()
    assert.equal(instance.applyReviewExclusions(records).length, 2)
})

test('review list follows the active Sort, matching the export order', () => {
    const { instance } = reviewFixture()
    const ann = { attributes: { OID: 1, PID: 'A1', NAME: 'Ann', ADDR: '1 Main St' } }
    const bob = { attributes: { OID: 2, PID: 'B2', NAME: 'Bob', ADDR: '2 Main St' } }
    instance.state.selections = [{ selectionId: 's1', features: [bob, ann], featureObjectIds: [2, 1] }]
    instance.state.sortBy = 'none'
    assert.equal(reviewRows(instance)[0].idValue, 'B2')
    instance.state.sortBy = 'name'
    assert.equal(reviewRows(instance)[0].idValue, 'A1')
})

test('developer can turn the Review list off: no card, no help section, removals ignored', async () => {
    const { instance } = reviewFixture()
    instance.toggleRecordExcluded('2')
    instance.props.config = { ...instance.props.config, enableReviewList: false }
    const keys = renderTree(instance).props.children[0].props.children.map(item => item.key)
    assert.equal(keys.includes('review-list'), false)
    let printed = null
    instance.generatePDF = async features => { printed = features }
    await instance.executeGeneratePDFLabels('download')
    assert.deepEqual([...printed].map(r => r.attributes.OID), [1, 2])
    const base = { mapConnected: true, geometrySelection: true, addressSearch: false, ownerAddresses: false }
    assert.equal(help.buildHelpSections(id => id, { ...base, reviewList: false }).some(s => s.key === 'review'), false)
    assert.equal(help.buildHelpSections(id => id, { ...base, reviewList: true }).some(s => s.key === 'review'), true)
})

test('removed records never reach the PDF, and removing every record blocks export with a message', async () => {
    const { instance } = reviewFixture()
    let printed = null
    const messages = []
    instance.generatePDF = async features => { printed = features }
    instance.showMessage = (type, text) => messages.push([type, text])
    instance.toggleRecordExcluded('2')
    await instance.executeGeneratePDFLabels('download')
    assert.deepEqual(printed.map(r => r.attributes.OID), [1])
    printed = null
    instance.toggleRecordExcluded('1')
    await instance.executeGeneratePDFLabels('download')
    assert.equal(printed, null)
    assert.ok(messages.some(([type, text]) => type === 'warning' && /Review list/.test(text)))
})

test('review card renders above the preview with ID, name and address, and clears with the selection', () => {
    const { instance } = reviewFixture()
    instance.toggleRecordExcluded('2')
    const workflow = renderTree(instance).props.children[0]
    const keys = workflow.props.children.map(item => item.key)
    assert.ok(keys.includes('review-list'))
    assert.ok(keys.indexOf('review-list') < keys.indexOf('preview-panel'))
    const rows = reviewRows(instance)
    assert.equal(rows.length, 2)
    assert.equal(rows[0].idValue, 'A1')
    assert.equal(rows[0].lines[0], 'Ann')
    assert.equal(rows[0].isOut, false)
    assert.equal(rows[1].isOut, true)
    const before = { ...instance.state }
    instance.state.selections = []
    instance.componentDidUpdate(instance.props, before)
    assert.equal(Object.keys(instance.state.excludedKeys).length, 0)
})


// ReviewList component on its own: jimu-ui controls, theme tokens, filter, cap, two-row action.
function renderReviewList(props) {
    const el = (type, p, key) => ({ type, key, props: p || {} })
    const tokens = { text: 'T', textSecondary: 'T2', divider: 'D', radius: '4px', surface: 'S', primary: 'P' }
    const mod = load('src/runtime/components/ReviewList.tsx', {
        'jimu-core': { React: {} },
        'jimu-ui': { Button: 'Button', TextInput: 'TextInput' },
        '../theme': { useTokens: () => tokens },
        'react/jsx-runtime': { jsx: el, jsxs: el, Fragment: 'Fragment' }
    })
    const calls = []
    const tree = mod.default({ rows: [], filter: '', busy: false, t: (id, v) => v ? `${id}:${JSON.stringify(v)}` : id,
        onFilterChange: v => calls.push(['filter', v]), onToggle: k => calls.push(['toggle', k]), onRestoreAll: () => calls.push(['restore']), ...props })
    return { tree, calls, mod }
}
const collect = (node, pred, out = []) => {
    if (!node || typeof node !== 'object') return out
    if (pred(node)) out.push(node)
    const kids = node.props && node.props.children
    for (const child of Array.isArray(kids) ? kids : [kids]) collect(child, pred, out)
    return out
}
const row = (key, id, name, isOut = false) => ({ key, idValue: id, lines: [name, '1 Main St'], isOut })

test('ReviewList uses jimu-ui Buttons, no hand-rolled controls, and wires Remove/Restore', () => {
    const { tree, calls } = renderReviewList({ rows: [row('1', 'A1', 'Ann'), row('2', 'B2', 'Bob', true)] })
    assert.equal(tree.type, 'section')
    assert.equal(collect(tree, n => n.type === 'button' || n.type === 'input').length, 0)
    const buttons = collect(tree, n => n.type === 'Button')
    const rowButtons = buttons.filter(b => b.props['aria-pressed'] !== undefined)
    assert.deepEqual(rowButtons.map(b => b.props['aria-pressed']), [false, true])
    rowButtons[1].props.onClick()
    assert.deepEqual(calls.pop(), ['toggle', '2'])
    // Restore all sits on its own row, below the count (WIDGETHANDOFF 11.3)
    const restore = buttons.find(b => b.props.children === 'reviewRestoreAll')
    assert.ok(restore)
    restore.props.onClick()
    assert.deepEqual(calls.pop(), ['restore'])
})

test('ReviewList filter appears only for longer lists and matches ID, name or address', () => {
    const few = renderReviewList({ rows: [row('1', 'A1', 'Ann')] })
    assert.equal(collect(few.tree, n => n.type === 'TextInput').length, 0)
    const many = Array.from({ length: 12 }, (_, i) => row(String(i), `P${i}`, `Name ${i}`))
    const filtered = renderReviewList({ rows: many, filter: 'p11' })
    assert.equal(collect(filtered.tree, n => n.type === 'TextInput').length, 1)
    assert.equal(collect(filtered.tree, n => n.type === 'li').length, 1)
    const none = renderReviewList({ rows: many, filter: 'zzz' })
    assert.equal(collect(none.tree, n => n.type === 'li').length, 0)
    assert.ok(collect(none.tree, n => n.props.children === 'reviewNoMatches').length)
})

test('ReviewList caps rendered rows and says how to find the rest', () => {
    const { mod } = renderReviewList({})
    const big = Array.from({ length: mod.REVIEW_ROW_CAP + 5 }, (_, i) => row(String(i), `P${i}`, `N${i}`))
    const { tree } = renderReviewList({ rows: big })
    assert.equal(collect(tree, n => n.type === 'li').length, mod.REVIEW_ROW_CAP)
    assert.ok(collect(tree, n => typeof n.props.children === 'string' && n.props.children.startsWith('reviewRowCap')).length)
})

test('Review list strings follow the help writing rules: no em or en dashes, ICU placeholders intact', () => {
    const keys = Object.keys(messages).filter(k => /^(review|helpReview)/.test(k))
    assert.ok(keys.length >= 15)
    for (const k of keys) assert.doesNotMatch(messages[k], /[\u2013\u2014]/, k)
    assert.match(messages.reviewIncludedCount, /\{included\}.*\{total\}/)
    assert.match(messages.reviewRemoveNamed, /\{label\}/)
})

// ---- Address layers that are not in the map (Esri Community request, 1.5.0) ----
const URL0 = 'https://example.org/arcgis/rest/services/Parcels/FeatureServer/0'
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

test('layer URLs are normalized to one feature layer and anything else is refused', () => {
    assert.equal(layerSource.normalizeLayerUrl(` ${URL0}/?token=abc#x `), URL0)
    assert.equal(layerSource.normalizeLayerUrl('https://example.org/arcgis/rest/services/Roads/MapServer/12'), 'https://example.org/arcgis/rest/services/Roads/MapServer/12')
    for (const bad of ['', null, undefined, 'ftp://example.org/FeatureServer/0', 'javascript:alert(1)', 'https://example.org/arcgis/rest/services/Parcels/FeatureServer',
        'https://example.org/arcgis/rest/services/Parcels/GeocodeServer', '/FeatureServer/0']) assert.equal(layerSource.normalizeLayerUrl(bad), '', String(bad))
})

test('layer keys: map layer id by default, service URL only when the source is external', () => {
    const key = layerSource.layerKey
    assert.equal(key({ selectedLayerId: 'a' }, 'physical'), 'a')
    assert.equal(key({ selectedLayerId: 'a', selectedLayerUrl: URL0 }, 'physical'), 'a')
    assert.equal(key({ selectedLayerId: 'a', selectedLayerSource: 'external', selectedLayerUrl: URL0 + '/' }, 'physical'), 'url:' + URL0)
    assert.equal(key({ selectedLayerId: 'a', selectedLayerSource: 'external', selectedLayerUrl: 'not a url' }, 'physical'), '')
    assert.equal(key({ ownerLayerSource: 'external', ownerLayerUrl: URL0 }, 'owner'), 'url:' + URL0)
    assert.equal(key({ ownerLayerSource: 'external', ownerLayerUrl: URL0 }, 'physical'), '')
    assert.equal(key(undefined, 'owner'), '')
    assert.equal(layerSource.isExternalKey('url:' + URL0), true)
    assert.equal(layerSource.isExternalKey('a'), false)
    assert.equal(layerSource.urlOfKey('url:' + URL0), URL0)
    assert.equal(layerSource.urlOfKey('a'), '')
})

test('the parcel layer follows a layer outside the map and still falls back between address types', () => {
    const pick = parcelSelection.inheritedParcelLayerId
    assert.equal(pick({ ownerLayerSource: 'external', ownerLayerUrl: URL0, selectedLayerId: 'points' }), 'url:' + URL0)
    assert.equal(pick({ parcelSearchLayer: 'physical', ownerLayerSource: 'external', ownerLayerUrl: URL0, selectedLayerId: 'points' }), 'points')
    assert.equal(pick({ ownerLayerSource: 'external', ownerLayerUrl: '', selectedLayerId: 'points' }), 'points')
})

test('a REST layer definition is described with the Maps SDK field and geometry names', () => {
    const info = layerSource.describeLayerDefinition({
        name: 'Tax Parcels', geometryType: 'esriGeometryPolygon', objectIdField: 'OBJECTID',
        fields: [{ name: 'OBJECTID', type: 'esriFieldTypeOID' }, { name: 'PID', alias: 'Parcel ID', type: 'esriFieldTypeString' },
            { name: 'ACRES', type: 'esriFieldTypeDouble' }, { name: 'BIG', type: 'esriFieldTypeBigInteger' }, { name: 'UPDATED', type: 'esriFieldTypeDate' }, { type: 'esriFieldTypeString' }]
    }, URL0)
    assert.equal(info.title, 'Tax Parcels')
    assert.equal(info.geometryType, 'polygon')
    assert.equal(info.objectIdField, 'OBJECTID')
    assert.deepEqual(info.fields.map(f => [f.name, f.alias, f.type]), [['OBJECTID', 'OBJECTID', 'oid'], ['PID', 'Parcel ID', 'string'],
        ['ACRES', 'ACRES', 'double'], ['BIG', 'BIG', 'big-integer'], ['UPDATED', 'UPDATED', 'date']])
    // The same check the parcel settings use: only searchable field types are offered
    const { isParcelSearchField } = load('src/runtime/parcel-query.ts')
    assert.deepEqual(info.fields.filter(isParcelSearchField).map(f => f.name), ['OBJECTID', 'PID', 'ACRES', 'BIG'])
    assert.equal(layerSource.describeLayerDefinition({ fields: [] }, URL0).title, URL0)
    for (const bad of [null, { error: { code: 499 } }, { layers: [] }, { type: 'Group Layer', fields: [] }]) {
        assert.throws(() => layerSource.describeLayerDefinition(bad, URL0), /layerSourceNotALayer/)
    }
})

function outsideFixture(options = {}) {
    const created = []
    class FeatureLayer {
        constructor(properties) { Object.assign(this, properties); this.loaded = false; this.objectIdField = 'OID'; this.queries = []
            this.geometryType = 'geometryType' in options ? options.geometryType : 'polygon'; this.fields = options.fields || []; created.push(this) }
        async load() { if (options.fail) throw new Error('offline'); this.loaded = true; return this }
        createQuery() { return { where: this.definitionExpression || '1=1' } }
        async queryFeatures(query) { this.queries.push(query); return options.answer ? options.answer(query, this) : { features: options.features || [] } }
        destroy() { this.destroyed = true }
    }
    class Polygon { constructor(properties) { Object.assign(this, properties); this.type = 'polygon' } }
    const f = fixture(async () => ({ features: [] }), { 'esri/layers/FeatureLayer': FeatureLayer, 'esri/geometry/Polygon': Polygon,
        ...(options.intersects ? { './geometry-ops': { geometriesIntersect: options.intersects } } : {}) })
    const mapLayers = { points: { id: 'points', objectIdField: 'OID', createQuery: () => ({}) } }
    const messages = []
    f.instance.showMessage = (type, text) => messages.push([type, text])
    f.instance.state.mapView = { view: { spatialReference: { wkid: 2232 }, resolution: 2, map: { findLayerById: id => mapLayers[id] } } }
    return { ...f, created, messages, mapLayers, settle: () => new Promise(resolve => setImmediate(resolve)) }
}

test('a layer outside the map is created once from its URL, loaded, and shared by both address types', async () => {
    const f = outsideFixture()
    f.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    assert.equal(f.instance.state.selectedLayer, null)
    await f.settle()
    assert.equal(f.created.length, 1)
    assert.equal(f.created[0].url, URL0)
    assert.equal(f.created[0].listMode, 'hide')
    assert.equal(f.instance.state.selectedLayer, f.created[0])
    assert.equal(f.instance.state.ownerLayer, f.created[0])
    // A second lookup reuses the loaded layer at once
    f.instance.findSelectedLayer(f.instance.state.mapView)
    assert.equal(f.created.length, 1)
    assert.equal(f.instance.state.selectedLayer, f.created[0])
    assert.deepEqual(f.messages, [])
    f.instance.handleWidgetClose = () => {}
    f.instance.componentWillUnmount()
    assert.equal(f.created[0].destroyed, true)
})

test('map and outside layers mix: physical in the map, owner by URL', async () => {
    const f = outsideFixture()
    f.instance.props.config = { selectedLayerId: 'points', ownerLayerSource: 'external', ownerLayerUrl: URL0 }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    assert.equal(f.instance.state.selectedLayer, f.mapLayers.points)
    await f.settle()
    assert.equal(f.instance.state.selectedLayer, f.mapLayers.points)
    assert.equal(f.instance.state.ownerLayer, f.created[0])
    assert.equal(f.instance.isOutsideMap(f.mapLayers.points), false)
    assert.equal(f.instance.isOutsideMap(f.created[0]), true)
})

test('a layer that cannot be loaded leaves no layer, shows one message, and a newer choice wins', async () => {
    const failed = outsideFixture({ fail: true })
    failed.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    failed.instance.findSelectedLayer(failed.instance.state.mapView)
    await failed.settle()
    assert.equal(failed.instance.state.selectedLayer, null)
    assert.deepEqual(failed.messages.map(m => m[0]), ['error'])
    assert.equal(typeof messages.layerSourceLoadFailed, 'string')

    const raced = outsideFixture()
    raced.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    raced.instance.findSelectedLayer(raced.instance.state.mapView)
    raced.instance.props.config = { selectedLayerId: 'points' }
    raced.instance.findSelectedLayer(raced.instance.state.mapView)
    await raced.settle()
    assert.equal(raced.instance.state.selectedLayer, raced.mapLayers.points)
})

test('queries on a layer outside the map ask for the map spatial reference; map layers are left alone', async () => {
    const f = outsideFixture()
    f.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    await f.settle()
    assert.deepEqual(f.instance.createLayerQuery(f.created[0]).outSpatialReference, { wkid: 2232 })
    assert.equal(f.instance.createLayerQuery(f.mapLayers.points).outSpatialReference, undefined)
    assert.doesNotMatch(read('src/runtime/widget.tsx').replace('const query = layer.createQuery();', ''), /\.createQuery\(\)/)
})

test('a layer outside the map is highlighted with graphics and never asks for a layer view', async () => {
    const f = fixture(async () => ({ features: [] }))
    const outside = { objectIdField: 'OID' }
    f.instance.externalLayers = { [URL0]: outside }
    const drawn = []
    f.instance.addFallbackHighlightGraphics = (features, target) => drawn.push([features, target])
    f.instance.state.mapView = { view: { whenLayerView: () => { throw new Error('no layer view for a layer outside the map') } } }
    const features = [{ attributes: { OID: 1 }, geometry: { type: 'point' } }]
    // The fixture stubs highlightSelectedFeatures; this is the real one.
    await f.instance.realHighlightSelectedFeatures(features, outside)
    assert.equal(drawn.length, 1)
    assert.equal(drawn[0][0], features)
    assert.equal(drawn[0][1], outside)
    assert.equal(f.instance.state.selectedFeatures, features)
    // Mixed setup: the caller names the map layer, but the records came from the outside one
    const fromOutside = [{ attributes: { OID: 2 }, geometry: { type: 'point' }, layer: outside }]
    await f.instance.realHighlightSelectedFeatures(fromOutside, { id: 'points', visible: true })
    assert.equal(drawn.length, 2)
    assert.equal(drawn[1][1], outside)
})

test('click selection on a layer outside the map queries the service around the click', async () => {
    const hit = { attributes: { OID: 5 }, geometry: { type: 'point', x: 10, y: 20 } }
    const f = outsideFixture({ features: [hit] })
    f.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0, selectionMethod: 'click', enableGeometrySelection: true }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    await f.settle()
    const added = []
    f.instance.addSelectedGeometry = geometry => { added.push(geometry) }
    f.instance.state.mapView.view.hitTest = () => { throw new Error('nothing to hit-test for a layer outside the map') }
    await f.instance.onMapClick({ mapPoint: { x: 100, y: 200, spatialReference: { wkid: 2232 } }, stopPropagation() {} })
    const query = f.created[0].queries[0]
    assert.equal(query.spatialRelationship, 'intersects')
    assert.equal(query.num, 1)
    assert.deepEqual(query.outSpatialReference, { wkid: 2232 })
    // 6 pixels of slack at a resolution of 2 map units per pixel
    assert.deepEqual([...query.geometry.rings[0][0]], [88, 188])
    assert.deepEqual([...query.geometry.rings[0][2]], [112, 212])
    // The selection it is added to does the highlighting, together with the earlier records
    assert.equal(added[0], hit.geometry)
})

test('the graphics layer that carries the highlight exists even with drawing off, with a translated title', () => {
    const made = []
    class GraphicsLayer { constructor(properties) { Object.assign(this, properties); made.push(this) } }
    const f = fixture(async () => ({ features: [] }), { 'esri/layers/GraphicsLayer': GraphicsLayer })
    const clicks = []
    const view = { map: { add() {} }, on: (name, fn) => clicks.push(name) }
    f.instance.props.config = { enableGeometrySelection: false, selectionMethod: 'both', selectedLayerId: 'points' }
    f.instance.setupGraphicsLayer({ view })
    assert.equal(made.length, 1)
    assert.equal(made[0].title, messages.selectionLayerTitle)
    assert.equal(made[0].listMode, 'hide')
    assert.deepEqual(clicks, [])
    f.instance.props.config = { ...f.instance.props.config, enableGeometrySelection: true }
    f.instance.setupGraphicsLayer({ view })
    assert.deepEqual(clicks, ['click'])
})

test('parcel selection uses the layer it is handed when the parcel layer is not in the map', async () => {
    const f = panelFixture({ single: true })
    const inMap = f.props.view.map.findLayerById()
    f.props.layer = { ...inMap, marker: 'outside' }
    f.props.layerId = 'url:' + URL0
    f.props.view.map.findLayerById = () => undefined
    f.input().onChange({ target: { value: '001' } })
    await f.button('parcelSearchFind').onClick()
    assert.equal(f.queries.length >= 2, true)
    assert.equal(f.overlays[0].graphics.length, 1)
    f.cleanup()
})

test('settings stay free of the Maps SDK and offer the layer source the same way for both address types', () => {
    for (const file of ['src/setting/setting.tsx', 'src/setting/ParcelSearchSettings.tsx', 'src/runtime/layer-source.ts', 'src/runtime/parcel-selection.ts', 'src/runtime/parcel-query.ts']) {
        assert.doesNotMatch(read(file), /from ['"](esri|@arcgis)\//, file)
    }
    const setting = read('src/setting/setting.tsx')
    assert.match(setting, /this\.renderLayerPicker\('physical'\)/)
    assert.match(setting, /this\.renderLayerPicker\('owner'\)/)
    assert.match(setting, /delete plain\.selectedLayerDataSource/)
    assert.match(setting, /delete plain\.ownerLayerDataSource/)
    const strings = load('src/setting/translations/default.ts').default
    for (const id of setting.match(/__t\(['"]\w+['"]/g).map(call => call.slice(5, -1))) assert.equal(typeof strings[id], 'string', id)
})

// ---- Playbook pins (WIDGETHANDOFF Sections 10.8, 11 and 20) ----
function standardsTree(mutate) {
    const f = fixture(async () => ({ features: [] }), {
        'jimu-ui': { Button: 'Button', Alert: 'Alert', TextInput: 'TextInput', Select: 'Select', Option: 'Option', Checkbox: 'Checkbox',
            Modal: 'Modal', ModalHeader: 'ModalHeader', ModalBody: 'ModalBody', ModalFooter: 'ModalFooter' },
        'calcite-components': { CalciteIcon: 'CalciteIcon', CalciteChip: 'CalciteChip', CalciteLoader: 'CalciteLoader' }
    })
    const i = f.instance
    i.props.config = { enableParcelSearch: true, selectedLayerId: 'parcels', enableGeometrySelection: true, geocodeUrl: 'https://example.org/GeocodeServer',
        enabledAddressTypes: { physical: true, owner: true }, selectedFields: { name: 'NAME' }, ownerFields: { name: 'NAME' }, useMapWidgetIds: ['map'] }
    i.state.selectedLayer = { id: 'parcels' }
    i.state.collapsedSections = {}
    i.state.selections = [{ selectionId: 's', geometry: {}, featureObjectIds: [1], features: [{ attributes: { OID: 1, NAME: 'Ann' } }] }]
    i.state.selectedFeatureCount = 1
    i.state.isDrawing = true; i.state.currentTool = 'multipoint'; i.state.multipointLocations = [1]
    i.state.userMessage = { type: 'success', text: 'Done' }
    i.state.showConfirmDialog = { show: true, message: 'Sure?', onConfirm() {} }
    i.state.addressSearchText = 'main'; i.state.addressSearchLoading = true
    i.state.helpHintDismissed = false
    if (mutate) mutate(i)
    return { instance: i, tree: renderTree(i) }
}

test('runtime panel is built from jimu-ui and Calcite controls only (11.1)', () => {
    const { tree } = standardsTree()
    const raw = collect(tree, n => ['button', 'input', 'select', 'textarea', 'img', 'svg'].includes(n.type))
    // The one exception is the first-run hint link, whose markup Section 10.5 prescribes.
    assert.deepEqual(raw.map(n => n.key), ['hint-link'])
    for (const type of ['Button', 'Select', 'TextInput', 'Checkbox', 'Alert', 'Modal', 'CalciteChip', 'CalciteLoader']) {
        assert.ok(collect(tree, n => n.type === type).length > 0, type)
    }
    // Icon-only buttons carry the same text in title and aria-label
    for (const button of collect(tree, n => n.type === 'Button' && n.props.icon === true)) {
        assert.ok(button.props['aria-label'], button.key)
        assert.equal(button.props.title, button.props['aria-label'], button.key)
    }
    for (const control of collect(tree, n => n.type === 'Select' || n.type === 'TextInput')) assert.ok(control.props['aria-label'], control.props.id)
})

test('runtime colors come from theme tokens through ThemeScope (11.2)', () => {
    const source = read('src/runtime/widget.tsx')
    assert.match(source, /jsx\(ThemeScope, \{ children: \(tokens: Tokens\) => this\.renderBody\(tokens\) \}\)/)
    const body = source.slice(source.indexOf('renderBody = (tokens: Tokens) =>'))
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/)
    assert.doesNotMatch(body, /rgba?\(/)
    assert.match(read('src/runtime/components/ThemeScope.tsx'), /props\.children\(useTokens\(\)\)/)
    const { tree } = standardsTree()
    assert.equal(tree.props.style.background, 'BACKGROUND')
    assert.equal(tree.props.style.color, 'TEXT')
})

test('one polite live region carries the latest message (11.4)', () => {
    const { tree } = standardsTree()
    const live = collect(tree, n => n.props && n.props['aria-live'])
    assert.equal(live.length, 1)
    assert.equal(live[0].props.role, 'status')
    assert.equal(live[0].props['aria-live'], 'polite')
    assert.equal(live[0].props['aria-atomic'], 'true')
    assert.equal(live[0].props.children, 'Done')
    assert.equal(findByKey(tree, 'user-message').props['aria-hidden'], 'true')
    const quiet = standardsTree(i => { i.state.userMessage = { type: null, text: '' } }).tree
    assert.equal(findByKey(quiet, 'live-region').props.children, '')
    assert.equal(findByKey(quiet, 'user-message'), null)
})

test('the address type switch is two pressed-state buttons and changes the type once', () => {
    const { instance, tree } = standardsTree(i => { i.state.labelType = 'physical' })
    const changes = []
    instance.onLabelTypeChange = kind => changes.push(kind)
    const owner = findByKey(tree, 'opt-owner'), physical = findByKey(tree, 'opt-physical')
    assert.deepEqual([owner.props['aria-pressed'], physical.props['aria-pressed']], ['false', 'true'])
    physical.props.onClick(); owner.props.onClick()
    assert.deepEqual(changes, ['owner'])
})

test('no em or en dashes in any shipped text, and every runtime string resolves (10.8, 20)', () => {
    const settings = load('src/setting/translations/default.ts').default
    for (const [name, strings] of [['runtime', messages], ['setting', settings]]) {
        for (const [key, value] of Object.entries(strings)) assert.doesNotMatch(String(value), /[\u2013\u2014]/, `${name}.${key}`)
    }
    for (const file of ['src/runtime/widget.tsx', 'src/setting/setting.tsx', 'src/runtime/layer-source.ts', 'src/runtime/components/ThemeScope.tsx', 'README.md', 'CHANGELOG.md']) {
        assert.doesNotMatch(read(file), /[\u2013\u2014]/, file)
    }
    const source = read('src/runtime/widget.tsx')
    for (const id of source.match(/__t\(["']\w+["']/g).map(call => call.slice(5, -1))) assert.equal(typeof messages[id], 'string', id)
    for (const unit of ['feet', 'meters', 'kilometers', 'miles']) assert.equal(typeof messages[`parcelUnit_${unit}`], 'string')
    assert.match(messages.selectedCount, /\{count\}/)
    assert.match(messages.ofTotal, /\{total\}/)
})

test('help guide mentions a layer that does not load only when a layer outside the map is used', () => {
    const flags = { mapConnected: true, geometrySelection: true, addressSearch: false, ownerAddresses: false }
    const t = id => { assert.equal(typeof messages[id], 'string', id); return messages[id] }
    const trouble = on => help.buildHelpSections(t, { ...flags, outsideLayer: on }).find(s => s.key === 'trouble').body
    assert.equal(trouble(false).includes(messages.helpTroubleLayer), false)
    const lines = trouble(true)
    assert.ok(lines.includes(messages.helpTroubleLayer))
    assert.equal(lines[lines.length - 1], messages.helpTroubleContact)
    assert.match(messages.helpTroubleLayer, /^[^:]+: .+\.$/)
    for (const word of ['instance', 'session', 'persist', 'sync', 'toggle', 'modal']) assert.doesNotMatch(messages.helpTroubleLayer.toLowerCase(), new RegExp(`\\b${word}`))
    // Buttons are named exactly as the interface shows them (10.8 rule 2)
    assert.ok(messages.helpExport2.includes(messages.printLabels))
})

// ---- 1.6.0: split names, filters for layers outside the map, tighter selection ----
test('a first name and a last name field print together and sort by last name', () => {
    const split = { name: 'FIRST', nameLast: 'LAST' }
    assert.equal(nameField.recipientName({ FIRST: ' Ann ', LAST: 'Zed' }, split), 'Ann Zed')
    assert.equal(nameField.recipientName({ FIRST: null, LAST: 'Zed' }, split), 'Zed')
    assert.equal(nameField.recipientName({ FIRST: 'Ann', LAST: '' }, split), 'Ann')
    assert.equal(nameField.recipientSortKey({ FIRST: 'Ann', LAST: 'Zed' }, split), 'Zed Ann')
    // One field: the value comes back untouched, as before
    assert.equal(nameField.recipientName({ OWNER: 'SMITH JOHN' }, { name: 'OWNER' }), 'SMITH JOHN')
    assert.equal(nameField.recipientName({ OWNER: null }, { name: 'OWNER' }), null)
    assert.equal(nameField.recipientSortKey({ OWNER: ' Smith ' }, { name: 'OWNER' }), 'Smith')
    // Custom text wins over both fields
    const custom = { ...split, useCustomName: true, nameCustomText: 'Current Resident' }
    assert.equal(nameField.recipientName({ FIRST: 'Ann', LAST: 'Zed' }, custom), 'Current Resident')
    assert.equal(nameField.hasSplitName(custom), false)
    assert.equal(nameField.hasSplitName(split), true)
})

test('split names reach the label lines, the sort and the settings panel', () => {
    const { instance } = fixture(async () => ({ features: [] }))
    const fields = { name: 'FIRST', nameLast: 'LAST', address1: 'ADDR' }
    const ann = { attributes: { OID: 1, FIRST: 'Ann', LAST: 'Zed', ADDR: '1 Main St' } }
    const bob = { attributes: { OID: 2, FIRST: 'Zoe', LAST: 'Abel', ADDR: '2 Main St' } }
    assert.equal(instance.formatAddressLines(ann.attributes, fields)[0], 'Ann Zed')
    assert.equal(instance.sortFeatures([ann, bob], fields, 'name')[0], bob)
    const setting = read('src/setting/setting.tsx')
    assert.match(setting, /onMap\('nameLast', v\)/)
    assert.match(setting, /key !== 'nameLast'/)
})

test('a layer outside the map carries its own filter, and the same service can be read twice with different filters', async () => {
    assert.equal(layerSource.layerWhere({ selectedLayerSource: 'external', selectedLayerWhere: " STATUS = 'Current' " }, 'physical'), "STATUS = 'Current'")
    assert.equal(layerSource.layerWhere({ selectedLayerWhere: "STATUS = 'Current'" }, 'physical'), '')
    assert.equal(layerSource.layerWhere({ selectedLayerSource: 'external', selectedLayerWhere: '1=1' }, 'physical'), '')
    assert.equal(layerSource.layerIdentity({ selectedLayerSource: 'external', selectedLayerUrl: URL0, selectedLayerWhere: 'A = 1' }, 'physical'), `url:${URL0}|A = 1`)
    assert.equal(layerSource.layerIdentity({ selectedLayerId: 'points', selectedLayerWhere: 'A = 1' }, 'physical'), 'points')

    const f = outsideFixture()
    f.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0, selectedLayerWhere: "KIND = 'Situs'",
        ownerLayerSource: 'external', ownerLayerUrl: URL0, ownerLayerWhere: "KIND = 'Owner'" }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    await f.settle()
    assert.equal(f.created.length, 2)
    assert.equal(f.instance.state.selectedLayer.definitionExpression, "KIND = 'Situs'")
    assert.equal(f.instance.state.ownerLayer.definitionExpression, "KIND = 'Owner'")
    assert.notEqual(f.instance.state.selectedLayer, f.instance.state.ownerLayer)
    // No owner layer of its own: the physical layer and its filter serve both
    const shared = outsideFixture()
    shared.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0, selectedLayerWhere: 'A = 1' }
    shared.instance.findSelectedLayer(shared.instance.state.mapView)
    await shared.settle()
    assert.equal(shared.created.length, 1)
    assert.equal(shared.instance.state.ownerLayer, shared.instance.state.selectedLayer)
    assert.equal(shared.created[0].definitionExpression, 'A = 1')
})

test('queries on a map layer are limited to what the map shows: layer view filter and time extent', () => {
    const f = outsideFixture()
    const plain = { id: 'plain', createQuery: () => ({ where: "TYPE = 'A'" }) }
    const timed = { id: 'timed', timeInfo: {}, createQuery: () => ({}) }
    const offTime = { id: 'off', timeInfo: {}, useViewTime: false, createQuery: () => ({}) }
    const views = [{ layer: plain, filter: { where: 'ACTIVE = 1' } }, { layer: timed }, { layer: offTime }]
    f.instance.state.mapView.view.allLayerViews = { find: fn => views.find(fn) }
    f.instance.state.mapView.view.timeExtent = { start: 1, end: 2 }
    assert.equal(f.instance.createLayerQuery(plain).where, "(TYPE = 'A') AND (ACTIVE = 1)")
    assert.equal(f.instance.createLayerQuery(plain).timeExtent, undefined)
    assert.equal(f.instance.createLayerQuery(timed).timeExtent, f.instance.state.mapView.view.timeExtent)
    assert.equal(f.instance.createLayerQuery(timed).where, undefined)
    assert.equal(f.instance.createLayerQuery(offTime).timeExtent, undefined)
    // A view with no layer views yet must not break the query
    f.instance.state.mapView.view.allLayerViews = undefined
    assert.equal(f.instance.createLayerQuery(plain).where, "TYPE = 'A'")
})

test('clicking a record selects that record only, not the neighbors that touch it', async () => {
    const f = fixture(async () => { throw new Error('the layer must not be searched again with the clicked shape') })
    const parcels = { id: 'parcels', objectIdField: 'OID' }
    f.instance.state.selectedLayer = parcels
    f.instance.getCurrentActiveLayer = () => parcels
    const graphics = []
    f.instance.addSelectionGraphic = geometry => graphics.push(geometry)
    const clicked = { attributes: { OID: 7 } }, shape = { type: 'polygon' }
    f.instance.addClickedRecord(clicked, shape)
    assert.equal(f.instance.state.selections.length, 1)
    assert.equal(f.instance.state.selections[0].features[0], clicked)
    assert.equal(f.instance.state.selectedFeatureCount, 1)
    assert.equal(graphics[0], shape)
    // Labels from the other address layer: that layer is searched with the clicked shape
    const owners = { id: 'owners', objectIdField: 'OID' }
    const searched = []
    f.instance.getCurrentActiveLayer = () => owners
    f.instance.addSelectedGeometry = geometry => searched.push(geometry)
    f.instance.addClickedRecord(clicked, shape)
    assert.equal(searched[0], shape)
    assert.equal(f.instance.state.selections.length, 1)
})

test('the map click that finishes a drawing does not add a second selection', async () => {
    const f = outsideFixture()
    f.instance.props.config = { selectedLayerId: 'points', selectionMethod: 'both', enableGeometrySelection: true }
    f.instance.state.selectedLayer = f.mapLayers.points
    let hitTests = 0
    f.instance.state.mapView.view.hitTest = async () => { hitTests++; return { results: [] } }
    const click = { mapPoint: { x: 1, y: 2 }, stopPropagation() {} }
    f.instance.lastSketchFinishedAt = Date.now()
    await f.instance.onMapClick(click)
    assert.equal(hitTests, 0)
    f.instance.lastSketchFinishedAt = Date.now() - 5000
    await f.instance.onMapClick(click)
    assert.equal(hitTests, 1)
    assert.match(read('src/runtime/widget.tsx'), /if \(event\.state !== "complete"\) return;\s+this\.lastSketchFinishedAt = Date\.now\(\);/)
})

test('the unused Selection layer setting is gone and the filter box is offered for layers outside the map', () => {
    const setting = read('src/setting/setting.tsx')
    assert.doesNotMatch(setting, /uiSelectionLayer/)
    assert.doesNotMatch(setting, /onSelectionLayerChange/)
    assert.match(setting, /onExternalWhereChange\(kind, evt\.target\.value\)/)
    assert.match(setting, /returnCountOnly: 'true'/)
    assert.doesNotMatch(read('src/runtime/widget.tsx'), /selectionLayerId/)
})

// ---- 1.7.0: tables and other layers that cannot be searched by shape ----
test('link values are collected once, matched as text, and turned into safe WHERE clauses', () => {
    const features = [{ attributes: { PID: 12 } }, { attributes: { PID: '12 ' } }, { attributes: { PID: null } }, { attributes: { PID: "O'Brien" } }, {}]
    assert.deepEqual([...linked.uniqueLinkValues(features, 'PID')], ['12', "O'Brien"])
    assert.deepEqual([...linked.linkWhereClauses({ name: 'PARCEL_ID', type: 'string' }, ['12', "O'Brien"])], ["PARCEL_ID IN ('12', 'O''Brien')"])
    // Number fields take numbers only, and big ids keep every digit
    assert.deepEqual([...linked.linkWhereClauses({ name: 'PID', type: 'big-integer' }, ['9223372036854775807', '1 OR 1=1', 'abc'])], ['PID IN (9223372036854775807)'])
    assert.equal(linked.linkWhereClauses({ name: 'PID', type: 'integer' }, Array.from({ length: 450 }, (_, i) => String(i))).length, 3)
    assert.equal(linked.linkWhereClauses({ name: 'PID', type: 'integer' }, ['x']).length, 0)
    for (const bad of [undefined, { name: 'PID; DROP', type: 'string' }, { name: 'SHAPE', type: 'geometry' }, { name: 'WHEN', type: 'date' }]) {
        assert.throws(() => linked.linkWhereClauses(bad, ['1']), /layerLinkConfiguration/)
    }
    assert.equal(linked.andWhere('1=1', 'PID IN (1)'), 'PID IN (1)')
    assert.equal(linked.andWhere("STATUS = 'Current'", 'PID IN (1)'), "(STATUS = 'Current') AND (PID IN (1))")
    const records = [{ attributes: { K: '12' } }, { attributes: { K: 99 } }, { attributes: { K: '12' }, geometry: 'own' }]
    linked.attachShapes(records, 'K', { 12: 'parcel-12' })
    assert.deepEqual(records.map(r => r.geometry), ['parcel-12', undefined, 'own'])
    // Only a gross mismatch counts as an ignored shape filter
    assert.equal(linked.shapeFilterIgnored(2000, 3), true)
    assert.equal(linked.shapeFilterIgnored(40, 38), false)
    assert.equal(linked.shapeFilterIgnored(4, 0), false)
})

test('a link needs all three parts, changes the layer identity, and moves parcel picking to the map layer', () => {
    const base = { ownerLayerSource: 'external', ownerLayerUrl: URL0, ownerLayerMatch: 'link', ownerLayerLinkLayerId: 'parcels', ownerLayerLinkField: 'PID', ownerLayerKeyField: 'PARCEL_ID' }
    assert.deepEqual({ ...layerSource.layerLink(base, 'owner') }, { layerId: 'parcels', linkField: 'PID', keyField: 'PARCEL_ID' })
    assert.equal(layerSource.layerLink({ ...base, ownerLayerKeyField: '' }, 'owner'), null)
    assert.equal(layerSource.layerLink({ ...base, ownerLayerMatch: 'shape' }, 'owner'), null)
    assert.equal(layerSource.layerLink({ ...base, ownerLayerSource: 'map' }, 'owner'), null)
    assert.equal(layerSource.layerLink(base, 'physical'), null)
    assert.notEqual(layerSource.layerIdentity(base, 'owner'), layerSource.layerIdentity({ ...base, ownerLayerMatch: 'shape' }, 'owner'))
    assert.equal(parcelSelection.inheritedParcelLayerId(base), 'parcels')
    assert.equal(parcelSelection.inheritedParcelLayerId({ ...base, ownerLayerMatch: 'shape' }), 'url:' + URL0)
})

test('a table with no shapes is never searched by shape: the user is told why and nothing is selected', async () => {
    const f = outsideFixture({ geometryType: '', features: Array.from({ length: 2000 }, (_, i) => ({ attributes: { OID: i } })) })
    f.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    await f.settle()
    // Said once on load, for the app builder
    assert.deepEqual(f.messages.map(m => m[1]), [messages.layerHasNoShapes])
    const table = f.created[0]
    const shown = []
    delete f.instance.showMessage
    f.instance.showMessage = Object.getPrototypeOf(f.instance).showMessage || f.instance.showMessage
    const query = { geometry: { type: 'polyline' }, spatialRelationship: 'intersects' }
    await assert.rejects(() => f.instance.runLayerQuery(table, query), /layerHasNoShapes/)
    assert.equal(table.queries.length, 0)
    assert.equal(f.instance.selectionProblem, messages.layerHasNoShapes)
    // A query with no shape (print everything) still works on a table
    await f.instance.runLayerQuery(table, { where: '1=1' })
    assert.equal(table.queries.length, 1)
})

test('a service that ignores the selection shape is caught instead of selecting every record', async () => {
    const everything = Array.from({ length: 2000 }, (_, i) => ({ attributes: { OID: i }, geometry: { id: i } }))
    const ignoring = outsideFixture({ features: everything, intersects: (shape, geometry) => geometry.id < 3 })
    ignoring.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    ignoring.instance.findSelectedLayer(ignoring.instance.state.mapView)
    await ignoring.settle()
    await assert.rejects(() => ignoring.instance.runLayerQuery(ignoring.created[0], { geometry: { type: 'polyline' } }), /layerFilterIgnored/)
    assert.equal(ignoring.instance.selectionProblem, messages.layerFilterIgnored)
    // An honest service: what it returns is kept as it is, edge cases included
    const honest = outsideFixture({ features: everything.slice(0, 40), intersects: (shape, geometry) => geometry.id !== 7 })
    honest.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0 }
    honest.instance.findSelectedLayer(honest.instance.state.mapView)
    await honest.settle()
    const result = await honest.instance.runLayerQuery(honest.created[0], { geometry: { type: 'polyline' } })
    assert.equal(result.features.length, 40)
    // Layers in the map are not second-guessed
    const mapLayer = { queryFeatures: async () => ({ features: everything }) }
    assert.equal((await honest.instance.runLayerQuery(mapLayer, { geometry: {} })).features.length, 2000)
})

test('a linked table is searched through the map layer: select parcels, look up their records, outline the parcels', async () => {
    const rows = [{ attributes: { OID: 1, PARCEL_ID: '10', OWNER: 'Ann' } }, { attributes: { OID: 2, PARCEL_ID: '10', OWNER: 'Bob' } }, { attributes: { OID: 3, PARCEL_ID: '11', OWNER: 'Cy' } }]
    const f = outsideFixture({ geometryType: '', fields: [{ name: 'PARCEL_ID', type: 'string' }],
        answer: query => ({ features: rows.filter(row => query.where.includes(`'${row.attributes.PARCEL_ID}'`)).map(row => ({ attributes: { ...row.attributes } })) }) })
    const parcelQueries = []
    f.mapLayers.parcels = { id: 'parcels', objectIdField: 'OBJECTID', load: async () => {}, createQuery: () => ({ where: "TYPE = 'Lot'" }),
        queryFeatures: async query => { parcelQueries.push(query); return { features: [{ attributes: { PID: 10 }, geometry: 'shape-10' }, { attributes: { PID: 11 }, geometry: 'shape-11' }, { attributes: { PID: null }, geometry: 'road' }] } } }
    f.instance.props.config = { ownerLayerSource: 'external', ownerLayerUrl: URL0, ownerLayerWhere: "STATUS = 'Current'", ownerLayerMatch: 'link',
        ownerLayerLinkLayerId: 'parcels', ownerLayerLinkField: 'PID', ownerLayerKeyField: 'PARCEL_ID', selectedLayerId: 'points' }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    await f.settle()
    assert.deepEqual(f.messages, [])
    const table = f.instance.state.ownerLayer
    const line = { type: 'polyline' }
    const result = await f.instance.runLayerQuery(table, { geometry: line, spatialRelationship: 'intersects', where: '1=1' })
    // Step 1: the shape goes to the map layer, with the map layer's own filter intact
    assert.equal(parcelQueries.length, 1)
    assert.equal(parcelQueries[0].geometry, line)
    assert.equal(parcelQueries[0].where, "TYPE = 'Lot'")
    assert.deepEqual([...parcelQueries[0].outFields], ['PID'])
    assert.deepEqual(parcelQueries[0].outSpatialReference, { wkid: 2232 })
    // Step 2: the table is asked by value, never by shape, with its own filter kept
    assert.equal(table.queries.length, 1)
    assert.equal(table.queries[0].geometry, undefined)
    assert.equal(table.queries[0].where, "(STATUS = 'Current') AND (PARCEL_ID IN ('10', '11'))")
    assert.equal(table.queries[0].returnGeometry, false)
    // Every owner of the selected parcels, each with the parcel shape for the outline
    assert.equal(result.features.map(r => `${r.attributes.OWNER}:${r.geometry}`).join(), 'Ann:shape-10,Bob:shape-10,Cy:shape-11')
    assert.equal(result.exceededTransferLimit, false)
    // The parcel card picks on the map layer, so no outside layer is handed to it
    assert.equal(f.instance.outsideParcelLayer(), undefined)
})

test('a linked layer reports a missing map layer or unusable fields instead of failing silently', async () => {
    const f = outsideFixture({ geometryType: '', fields: [{ name: 'WHEN', type: 'date' }] })
    f.instance.props.config = { selectedLayerSource: 'external', selectedLayerUrl: URL0, selectedLayerMatch: 'link',
        selectedLayerLinkLayerId: 'gone', selectedLayerLinkField: 'PID', selectedLayerKeyField: 'WHEN' }
    f.instance.findSelectedLayer(f.instance.state.mapView)
    await f.settle()
    const table = f.instance.state.selectedLayer
    await assert.rejects(() => f.instance.runLayerQuery(table, { geometry: {} }), /layerLinkMissing/)
    f.mapLayers.gone = { id: 'gone', createQuery: () => ({}), queryFeatures: async () => ({ features: [{ attributes: { PID: 1 }, geometry: 'g' }] }) }
    await assert.rejects(() => f.instance.runLayerQuery(table, { geometry: {} }), /layerLinkConfiguration/)
    for (const id of ['layerHasNoShapes', 'layerFilterIgnored', 'layerLinkMissing', 'layerLinkConfiguration']) {
        assert.equal(typeof messages[id], 'string', id)
        assert.doesNotMatch(messages[id], /[\u2013\u2014]/)
    }
})

test('a known selection problem replaces the generic failure message once, and only right away', () => {
    const { instance } = fixture(async () => ({ features: [] }))
    const real = new instance.constructor({ id: 'm', config: {} })
    real.setState = update => { Object.assign(real.state, update) }
    real.selectionProblem = 'Specific reason'; real.selectionProblemAt = Date.now()
    real.showMessage('error', 'Failed to select features')
    assert.deepEqual({ ...real.state.userMessage }, { type: 'error', text: 'Specific reason' })
    real.showMessage('success', '3 features selected')
    assert.equal(real.state.userMessage.text, '3 features selected')
    real.selectionProblem = 'Old reason'; real.selectionProblemAt = Date.now() - 60000
    real.showMessage('success', 'Later message')
    assert.equal(real.state.userMessage.text, 'Later message')
    assert.equal(real.selectionProblem, null)
})

test('settings offer the link for layers outside the map and warn when a layer has no shapes', () => {
    const setting = read('src/setting/setting.tsx')
    for (const id of ['layerMatchLabel', 'layerMatchShape', 'layerMatchLink', 'layerNoShapes', 'layerLinkLayer', 'layerLinkField', 'layerKeyField', 'layerLinkIncomplete']) {
        assert.match(setting, new RegExp(`__t\\("${id}"\\)`), id)
    }
    assert.match(setting, /const noShapes = info\?\.status === 'ok' && !info\.geometryType/)
    assert.doesNotMatch(read('src/runtime/linked-records.ts'), /from ['"](esri|jimu)/)
})

// ---- 1.8.0: the app builder can rename the address parts ----
test('renamed address parts become the CSV headings; untouched ones keep the original headings', () => {
    assert.equal(fieldLabels.csvHeaders({}).join(','), 'Name,Address1,Address2,City,State,Zip')
    assert.equal(fieldLabels.csvHeaders(undefined).join(','), 'Name,Address1,Address2,City,State,Zip')
    const config = { fieldLabels: { city: ' Suburb ', zip: 'Postcode', address1: 'Street, unit', name: '  ', state: 'The "State"' } }
    assert.equal(fieldLabels.csvHeaders(config).join(','), 'Name,"Street, unit",Address2,Suburb,"The ""State""",Postcode')
    assert.equal(fieldLabels.customLabel(config, 'city'), 'Suburb')
    assert.equal(fieldLabels.customLabel(config, 'name'), '')
    assert.equal(fieldLabels.customLabel({ fieldLabels: { city: 'x'.repeat(90) } }, 'city').length, fieldLabels.LABEL_MAX_LENGTH)
    assert.equal(fieldLabels.customLabel({ fieldLabels: { city: 'Two\n lines' } }, 'city'), 'Two lines')
    assert.match(read('src/runtime/widget.tsx'), /const headers = csvHeaders\(this\.props\.config\);/)
})

test('the Sort list and the help guide use the renamed address parts', () => {
    const sortOptions = tree => collect(tree, n => n.type === 'Select' && n.props['aria-label'] === messages.sortLabels)[0].props.children.map(o => o.props.children)
    const plain = standardsTree().tree
    assert.deepEqual([...sortOptions(plain)], [messages.noSortSelectionOrder, messages.nameAZ, messages.cityAZ, messages.stateAZ, messages.zipUspsBulkMail])
    const renamed = standardsTree(i => { i.props.config = { ...i.props.config, fieldLabels: { city: 'Suburb', zip: 'Postcode' } } }).tree
    const labels = [...sortOptions(renamed)]
    assert.equal(labels[1], messages.nameAZ)
    assert.equal(labels[2], messages.sortByLabelAZ)   // the test translator leaves {label} unfilled; the real one fills it
    assert.equal(labels[4], 'Postcode')
    assert.match(messages.sortByLabelAZ, /\{label\}/)
    const flags = { mapConnected: true, geometrySelection: true, addressSearch: false, ownerAddresses: false }
    const t = (id, values) => String(messages[id]).replace(/\{(\w+)\}/g, (m, k) => values?.[k] ?? m)
    const format = zipLabel => help.buildHelpSections(t, { ...flags, zipLabel }).find(s => s.key === 'format').body.join(' ')
    assert.ok(format('').includes(messages.zipUspsBulkMail))
    assert.ok(format('Postcode').includes('Choose Postcode'))
    assert.equal(format('Postcode').includes('ZIP'), false)
})

test('settings offer a name for each address part and show the new names on the mapping rows', () => {
    const setting = read('src/setting/setting.tsx')
    assert.match(setting, /LABEL_KEYS\.map\(key => this\.stackedRow\(this\.defaultFieldLabel\(key\)/)
    assert.match(setting, /onFieldLabelChange\(key, evt\.target\.value\)/)
    assert.match(setting, /this\.stackedRow\(this\.fieldLabel\('name'\)/)
    assert.doesNotMatch(read('src/runtime/field-labels.ts'), /from ['"](esri|jimu)/)
    const strings = load('src/setting/translations/default.ts').default
    for (const id of ['fieldNamesTitle', 'fieldNamesHelp', 'fieldNameFor', 'sortByLabelAToZ']) assert.equal(typeof strings[id], 'string', id)
})

// ---- 1.8.2: Esri check (Maps SDK 5.2 in Experience Builder 1.22) ----
const mapComponent = (disabled = false) => ({ popupDisabled: disabled, closed: 0, closePopup () { this.closed++ } })
const plainView = (enabled = true) => ({ popupEnabled: enabled, closed: 0, closePopup () { this.closed++ } })

test('popups go through the arcgis-map component, and fall back to the view only without one', () => {
    const component = mapComponent(false), view = plainView(true)
    popupHold.writePopupDisabled({ mapComponent: component, view }, true)
    assert.equal(component.popupDisabled, true)
    assert.equal(view.popupEnabled, true)   // the view is left alone when the component exists
    assert.equal(popupHold.readPopupDisabled({ mapComponent: component, view }), true)
    popupHold.writePopupDisabled({ view }, true)
    assert.equal(view.popupEnabled, false)
    assert.equal(popupHold.readPopupDisabled({ view }), true)
    assert.equal(popupHold.readPopupDisabled(null), false)
    popupHold.writePopupDisabled(null, true)   // no map: nothing to do, no error
})

test('popups come back to what the app had, never forced on, after the last hold', () => {
    const component = mapComponent(false), target = { mapComponent: component, view: plainView() }
    const hold = new popupHold.PopupHold()
    hold.hold(target, 'widget')
    assert.equal(component.popupDisabled, true)
    assert.equal(component.closed, 1)   // an open popup is closed when popups go off
    hold.hold(target, 'delete')
    hold.release('widget')
    assert.equal(component.popupDisabled, true)   // Delete mode still needs them off
    hold.release('delete')
    assert.equal(component.popupDisabled, false)
    hold.release('delete')   // releasing twice changes nothing
    assert.equal(component.popupDisabled, false)

    // An app that keeps popups off: the widget must not turn them on
    const off = mapComponent(true), hold2 = new popupHold.PopupHold()
    hold2.hold({ mapComponent: off }, 'widget')
    hold2.releaseAll()
    assert.equal(off.popupDisabled, true)

    // A new map: the first one gets its popups back before the second is held
    const first = mapComponent(false), second = mapComponent(false), hold3 = new popupHold.PopupHold()
    hold3.hold({ mapComponent: first }, 'widget')
    hold3.hold({ mapComponent: second }, 'widget')
    assert.equal(first.popupDisabled, false)
    assert.equal(second.popupDisabled, true)
    assert.equal(hold3.isHolding('widget'), true)
})

test('the widget holds popups while open and in Add, Delete and parcel picking, and gives them back on close', () => {
    const f = fixture(async () => ({ features: [] }))
    const i = f.instance
    const component = mapComponent(false)
    const view = { ...plainView(true), container: { style: { cursor: '' } }, on: () => ({ remove () {} }),
        map: { layers: { forEach () {} } }, graphics: { removeAll () { throw new Error('view.graphics must not be cleared') } } }
    i.state.mapView = { mapComponent: component, view }
    i.state.widgetOpen = true
    i.state.selections = []
    i.clearAllHighlights = () => {}
    i.setMapHighlightsHidden = () => {}
    i.resetWidgetState = () => {}
    i.handleWidgetReopen()
    assert.equal(component.popupDisabled, true)
    i.state.isDeleteMode = false
    i.toggleDeleteMode()
    i.state.isDeleteMode = true
    i.setParcelPicking(true)   // parcel picking ends Delete mode
    i.setParcelPicking(false)
    assert.equal(component.popupDisabled, true)   // still open: the widget hold remains
    i.handleWidgetClose()
    assert.equal(component.popupDisabled, false)
    assert.equal(view.popupEnabled, true)

    // With "suppress map popups" off, the open widget leaves popups as they are
    i.props.config = { suppressMapPopups: false }
    i.handleWidgetReopen()
    assert.equal(component.popupDisabled, false)
    const source = read('src/runtime/widget.tsx')
    assert.doesNotMatch(source, /popupEnabled\s*=/)
    assert.doesNotMatch(source, /autoOpenEnabled|autoCloseEnabled/)
    assert.doesNotMatch(source, /view\.graphics\.removeAll/)
    assert.doesNotMatch(read('src/runtime/components/ParcelSearch.tsx'), /popupEnabled/)
})

test('settings send a portal token in a POST body, never in the address', async () => {
    const calls = []
    const Setting = load('src/setting/setting.tsx', {
        './translations/default': { __esModule: true, default: load('src/setting/translations/default.ts').default },
        '../runtime/layer-source': layerSource, '../runtime/field-labels': fieldLabels
    }).default
    const fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ count: 3, fields: [] }) } }
    const run = async token => {
        const instance = new Setting({ id: 's', config: {}, onSettingChange () {} })
        instance.tokenFor = async () => token   // the signed-in portal's token, or none for a public service
        const previous = globalThis.fetch
        globalThis.fetch = fetch
        try { return await instance.restRequest(URL0 + '/query', { where: "NAME = 'O''Hara'", returnCountOnly: 'true' }) } finally { globalThis.fetch = previous }
    }
    await run('secret-token')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].url, URL0 + '/query')
    assert.doesNotMatch(calls[0].url, /token/)
    const body = new URLSearchParams(calls[0].init.body)
    assert.equal(body.get('token'), 'secret-token')
    assert.equal(body.get('f'), 'json')
    assert.equal(body.get('where'), "NAME = 'O''Hara'")
    await run('')
    assert.equal(calls[1].init.method, 'GET')
    assert.doesNotMatch(calls[1].url, /token/)
    assert.equal(new URL(calls[1].url).searchParams.get('returnCountOnly'), 'true')
    assert.doesNotMatch(read('src/setting/setting.tsx'), /[?&]token=/)
})

test('address service errors reach the user through the translator', () => {
    const source = read('src/runtime/widget.tsx')
    assert.doesNotMatch(source, /new Error\(`HTTP /)
    assert.doesNotMatch(source, /Network error contacting the geocoder/)
    assert.doesNotMatch(source, /`Geocoder error \$\{/)
    for (const id of ['geocoderHttpStatus', 'geocoderNetworkError', 'geocoderErrorCode']) assert.equal(typeof messages[id], 'string', id)
    assert.match(messages.geocoderHttpStatus, /\{status\}/)
})

// ---- 1.8.2 Esri check, part 2: operators, highlights, cancelling, geocoder token, layer titles ----

const widgetSource = fs.readFileSync(path.join(root, 'src/runtime/widget.tsx'), 'utf8')
const panelSource = fs.readFileSync(path.join(root, 'src/runtime/components/ParcelSearch.tsx'), 'utf8')

function operatorModules(names) {
    const calls = []
    const make = (prefix, result) => names === 'new'
        ? { [`${prefix}Execute`]: (...args) => { calls.push([`${prefix}Execute`, ...args]); return result } }
        : { execute: (...args) => { calls.push(['execute', ...args]); return result } }
    let loaded = false
    const geodesic = names === 'new'
        ? { ...make('geodesicBuffer', { type: 'polygon', geodesic: true }), geodesicBufferIsLoaded: () => loaded, geodesicBufferLoad: async () => { calls.push(['load']); loaded = true } }
        : { ...make('geodesicBuffer', { type: 'polygon', geodesic: true }), isLoaded: () => loaded, load: async () => { calls.push(['load']); loaded = true } }
    const union = names === 'new'
        ? { unionExecuteMany: items => { calls.push(['unionExecuteMany', items]); return { type: 'polygon', parts: items } } }
        : { executeMany: items => { calls.push(['executeMany', items]); return { type: 'polygon', parts: items } } }
    const ops = load('src/runtime/geometry-ops.ts', {
        'esri/geometry/operators/bufferOperator': make('buffer', { type: 'polygon', planar: true }),
        'esri/geometry/operators/geodesicBufferOperator': geodesic,
        'esri/geometry/operators/intersectsOperator': make('intersects', true),
        'esri/geometry/operators/equalsOperator': make('equals', true),
        'esri/geometry/operators/distanceOperator': make('distance', 42),
        'esri/geometry/operators/containsOperator': make('contains', false),
        'esri/geometry/operators/unionOperator': union
    })
    return { ops, calls }
}

for (const names of ['new', 'old']) test(`geometry operators use the ${names === 'new' ? 'SDK 5.2 *Execute names' : 'execute() names of EB 1.20 and 1.21'}`, async () => {
    const { ops, calls } = operatorModules(names)
    const shape = { type: 'point' }
    assert.equal(ops.bufferGeometry(shape, 100, 'feet', false).planar, true)
    assert.equal(JSON.stringify(calls.at(-1)), JSON.stringify([names === 'new' ? 'bufferExecute' : 'execute', shape, 100, { unit: 'feet' }]))
    await ops.loadGeometryOperators(); await ops.loadGeometryOperators()
    assert.equal(calls.filter(call => call[0] === 'load').length, 1)
    assert.equal(ops.bufferGeometry(shape, 2, 'miles', true).geodesic, true)
    assert.equal(JSON.stringify(calls.at(-1)), JSON.stringify([names === 'new' ? 'geodesicBufferExecute' : 'execute', shape, 2, { unit: 'miles' }]))
    assert.equal(ops.geometriesIntersect(shape, shape), true)
    assert.equal(ops.geometriesEqual(shape, shape), true)
    assert.equal(ops.geometryContains(shape, shape), false)
    assert.equal(ops.planarDistance(shape, shape, 'meters'), 42)
    assert.equal(JSON.stringify(calls.at(-1)), JSON.stringify([names === 'new' ? 'distanceExecute' : 'execute', shape, shape, { unit: 'meters' }]))
    assert.equal(ops.unionGeometries([1, 2]).parts.length, 2)
    assert.equal(calls.at(-1)[0], names === 'new' ? 'unionExecuteMany' : 'executeMany')
    assert.throws(() => ops.operatorFunction({}, 'missingExecute'), /not available/)
})

test('no deprecated geometryEngine, layer view highlightOptions or private highlight state remains', () => {
    for (const source of [widgetSource, panelSource]) {
        assert.ok(!/geometryEngine\s*[.(]|from 'esri\/geometry\/geometryEngine'/.test(source))
        assert.ok(!/highlightOptions|_highlightIds|setMapHighlightsHidden/.test(source))
        assert.ok(!/view\.highlights/.test(source), 'the map\'s highlight groups are left alone')
    }
    // Other widgets' feature effects and layer view filters are not cleared on map change
    assert.ok(!/featureEffect\s*=\s*null|\.filter\s*=\s*null/.test(widgetSource))
})

test('highlighting draws graphics only: no layer view highlight and hidden layers stay hidden', async () => {
    const f = fixture(async () => ({ features: [] }))
    const added = []
    f.instance.state.graphicsLayer = { graphics: { filter: () => [] }, add: graphic => added.push(graphic), remove() {} }
    f.instance.clearAllHighlights = () => {}
    let whenLayerView = 0
    f.instance.state.mapView = { view: { whenLayerView: async () => { whenLayerView++; return { highlight() { throw new Error('not used') } } } } }
    const hidden = { visible: false, objectIdField: 'OID' }
    let toggled = 0
    const watched = new Proxy(hidden, { set(target, key, value) { if (key === 'visible') toggled++; target[key] = value; return true } })
    const features = [{ attributes: { OID: 4 }, geometry: { type: 'polygon' } }, { attributes: { OID: 5 }, geometry: { type: 'point' } }]
    await f.instance.realHighlightSelectedFeatures(features, watched)
    assert.equal(whenLayerView, 0)
    assert.equal(toggled, 0)
    assert.equal(hidden.visible, false)
    assert.deepEqual(added.map(graphic => graphic.attributes.originalObjectId), [4, 5])
    assert.ok(added.every(graphic => graphic.attributes.isHighlight))
    assert.equal(f.instance.state.selectedFeatures, features)
})

test('abort helpers recognise cancelled requests and hand out a fresh signal after cancel', () => {
    assert.equal(abortWork.isAbortError({ name: 'AbortError' }), true)
    assert.equal(abortWork.isAbortError({ details: { name: 'AbortError' } }), true)
    assert.equal(abortWork.isAbortError(new Error('offline')), false)
    assert.equal(abortWork.isAbortError(null), false)
    const work = new abortWork.WorkCanceller()
    const first = work.signal
    work.cancel()
    assert.equal(first.aborted, true)
    assert.equal(work.signal.aborted, false)
})

test('clearing or closing cancels a selection query in flight, and the cancelled query shows no error', async () => {
    let finish, requestOptions
    const f = fixture((query, options) => { requestOptions = options; return new Promise((resolve, reject) => { finish = { resolve, reject } }) })
    const shown = []
    f.instance.showMessage = (type, text) => shown.push([type, text])
    const pending = f.instance.applyParcelGeometry({ type: 'polygon' }, () => true)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(requestOptions.signal.aborted, false)
    f.instance.cancelWork()
    assert.equal(requestOptions.signal.aborted, true)
    const abort = new Error('Aborted'); abort.name = 'AbortError'
    finish.reject(abort)
    await pending
    assert.equal(f.instance.state.selectedFeatureCount, 0)
    assert.deepEqual(shown, [])
    // Work started after the cancel gets a live signal
    assert.equal(f.instance.workOptions().signal.aborted, false)
})

test('every layer query and goTo in the widget and the parcel panel can be cancelled', () => {
    const calls = widgetSource.match(/\.(queryFeatures|queryFeatureCount)\([^)]*\)/g)
    assert.ok(calls.length >= 8)
    for (const call of calls) assert.match(call, /workOptions\(\)/, call)
    assert.match(widgetSource, /goTo\([^;]*signal \}\)/)
    for (const call of panelSource.match(/\.queryFeatures\([^)]*\)/g)) assert.match(call, /signal/, call)
    assert.match(panelSource, /goTo\([^;]*signal \}\)/)
    assert.match(fs.readFileSync(path.join(root, 'src/runtime/parcel-selection.ts'), 'utf8'), /queryFeatures\(query, signal \? \{ signal \} : undefined\)/)
})

function geocoderXhr() {
    const sent = []
    globalThis.TestXHR = class {
        open(method, url) { this.method = method; this.url = url; this.headers = {} }
        setRequestHeader(name, value) { this.headers[name] = value }
        send(body) { this.body = body; sent.push(this); this.status = 200; this.response = { candidates: [] }; this.onload() }
    }
    return sent
}

test('a secured address service gets the token in a POST body, never in the address', async () => {
    const sent = geocoderXhr()
    const f = fixture(async () => ({ features: [] }))
    f.instance.geocodeToken = async () => 'SECRET'
    await f.instance.geocodeGet('https://gis.example.com/arcgis/rest/services/Loc/GeocodeServer/suggest', { f: 'json', text: '250 N 5th' })
    assert.equal(sent[0].method, 'POST')
    assert.equal(sent[0].url, 'https://gis.example.com/arcgis/rest/services/Loc/GeocodeServer/suggest')
    assert.ok(!sent[0].url.includes('SECRET'))
    assert.equal(sent[0].headers['Content-Type'], 'application/x-www-form-urlencoded')
    assert.match(sent[0].body, /(^|&)token=SECRET(&|$)/)
    assert.match(sent[0].body, /text=250%20N%205th/)
})

test('a public address service is asked with a plain GET and no token', async () => {
    const sent = geocoderXhr()
    const f = fixture(async () => ({ features: [] }))
    // The test jimu-core has no SessionManager, so there is no session and no token
    assert.equal(await f.instance.geocodeToken('https://geocode.example.com/GeocodeServer'), '')
    await f.instance.geocodeGet('https://geocode.example.com/GeocodeServer/suggest', { f: 'json', text: 'Main' })
    assert.equal(sent[0].method, 'GET')
    assert.equal(sent[0].url, 'https://geocode.example.com/GeocodeServer/suggest?f=json&text=Main')
    assert.equal(sent[0].body, null)
})

test('the address lookup stops quietly when the selection is cleared', async () => {
    geocoderXhr()
    const f = fixture(async () => ({ features: [] }))
    f.instance.getGeocodeBaseUrl = () => 'https://geocode.example.com/GeocodeServer'
    f.instance.geocodeToken = async () => ''
    let goToOptions
    f.instance.state.mapView = { view: { zoom: 12, goTo: async (_target, options) => { goToOptions = options; f.instance.cancelWork() } } }
    globalThis.TestXHR = class {
        open() {} setRequestHeader() {}
        send() { this.status = 200; this.response = { spatialReference: { wkid: 4326 }, candidates: [{ address: 'A', location: { x: 1, y: 2 } }] }; this.onload() }
    }
    f.instance.sketchLayer = { add() {}, remove() {} }
    await f.instance.pickAddressSuggestion({ text: 'A', magicKey: 'k' })
    assert.equal(goToOptions.signal.aborted, true)
    assert.equal(f.instance.state.addressSearchLoading, false)
    assert.equal(f.instance.state.searchedAddress ?? null, null)
})

test('the hidden drawing and selection layers have translated titles', () => {
    assert.equal(typeof messages.sketchLayerTitle, 'string')
    assert.equal(typeof messages.selectionLayerTitle, 'string')
    assert.ok(!/title: 'Sketch Layer'|title: 'Mailing Label Selection Graphics'/.test(widgetSource))
    assert.match(widgetSource, /title: __t\('sketchLayerTitle'\)/)
    assert.match(widgetSource, /title: __t\('selectionLayerTitle'\)/)
})

function highlightFixture() {
    const f = fixture(async () => ({ features: [] }))
    const graphics = []
    f.instance.state.graphicsLayer = {
        get graphics() { return { filter: test => graphics.filter(test) } },
        add: graphic => graphics.push(graphic),
        remove: graphic => graphics.splice(graphics.indexOf(graphic), 1)
    }
    // The real method, not the fixture's stand-in
    f.instance.clearAllHighlights = f.instance.realClearAllHighlights
    const parcels = { id: 'parcels', objectIdField: 'OID', createQuery: () => ({}) }
    f.instance.state.selectedLayer = parcels
    f.instance.getCurrentActiveLayer = () => parcels
    f.instance.addSelectionGraphic = () => {}
    const highlighted = () => graphics.filter(g => g.attributes?.isHighlight).map(g => g.attributes.originalObjectId).sort()
    return { f, graphics, parcels, highlighted }
}

test('adding to a selection keeps the earlier records highlighted, and removing redraws the rest', async () => {
    const { f, highlighted } = highlightFixture()
    const record = oid => ({ attributes: { OID: oid }, geometry: { type: 'polygon' } })
    f.instance.addClickedRecord(record(1), { type: 'polygon' })
    f.instance.addClickedRecord(record(2), { type: 'polygon' })
    f.instance.addClickedRecords([record(3), record(2)], { type: 'polygon' })
    assert.equal(f.instance.state.selections.length, 3)
    assert.deepEqual(highlighted(), [1, 2, 3])
    // Removing one selection area redraws the records of the others
    await f.instance.removeSelectionById(f.instance.state.selections[0].selectionId)
    assert.deepEqual(highlighted(), [2, 3])
    await f.instance.removeSelectionById(f.instance.state.selections[0].selectionId)
    await f.instance.removeSelectionById(f.instance.state.selections[0].selectionId)
    assert.deepEqual(highlighted(), [])
})

test('Add mode by shape highlights the new records together with the earlier ones', async () => {
    const { f, highlighted } = highlightFixture()
    const record = oid => ({ attributes: { OID: oid }, geometry: { type: 'polygon' } })
    f.instance.addClickedRecord(record(1), { type: 'polygon' })
    f.instance.runLayerQuery = async () => ({ features: [record(4), record(5)] })
    await f.instance.addSelectedGeometry({ type: 'polygon' })
    assert.deepEqual(highlighted(), [1, 4, 5])
    assert.ok(!/await this\.highlightSelectedFeatures\(updatedFeatures\)|for \(const selection of updatedSelections\) \{\s*await this\.highlightSelectedFeatures/.test(widgetSource))
})
