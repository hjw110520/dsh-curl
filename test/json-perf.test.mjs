import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * Performance guard for the JSON tab.
 *
 * The client bundle has no exports, so this drives it exactly like the loader
 * does: a `window.__ModuleLoader__.load` capture, a React-shaped shim, and a
 * fake plugin context. Element objects are created for real, so the numbers
 * cover the same tree building, search walk and virtualized row slicing the
 * browser runs — DOM layout and paint are the only parts missing.
 */

const CLIENT = new URL('../client.js', import.meta.url)
const ROW_HEIGHT = 20

class FakeComponent {
  constructor(props) {
    this.props = props ?? {}
  }
}

let scenario = { mode: 'json', json: { text: '', value: null, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query: '', cursor: 0 } }

const fakeReact = {
  createElement(type, props, ...children) {
    const merged = { ...(props ?? {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged, children }
  },
  Component: FakeComponent,
  useSyncExternalStore(subscribe, get) {
    const live = get()
    if (live !== null && typeof live === 'object' && 'json' in live) {
      Object.assign(live, scenario)
    }
    return live
  },
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useEffect() {},
  useRef(initial) {
    return { current: initial }
  },
  useCallback(fn) {
    return fn
  },
  useMemo(fn) {
    return fn()
  },
  memo(component) {
    return component
  },
}

async function loadPage() {
  const storage = new Map()
  globalThis.window = {
    localStorage: { getItem: key => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, value) },
    confirm: () => true,
    addEventListener() {},
    removeEventListener() {},
    innerHeight: 900,
    innerWidth: 1440,
  }
  globalThis.document = {
    createElement: () => ({ style: {}, setAttribute() {}, select() {}, value: '' }),
    body: { appendChild() {}, removeChild() {} },
    execCommand: () => true,
  }
  let factory = null
  globalThis.window.__ModuleLoader__ = { load(definition) { factory = definition.factory } }
  const source = readFileSync(CLIENT, 'utf8')
  await import(`data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`)
  assert.ok(factory !== null, 'client.js did not register a module factory')
  const plugin = factory(name => {
    if (name === 'react') return fakeReact
    throw new Error(`unexpected require(${name})`)
  })
  const registrations = []
  plugin.apply({
    effect(fn) {
      fn()
      return () => {}
    },
    locale: { register: () => () => {}, subscribe: () => () => {}, getLocale: () => ({ active: 'zh' }), bind: () => key => key },
    slots: {
      inject: (key, callback) => { callback(); return () => {} },
      register: (options, component) => { registrations.push({ options, component }); return () => {} },
    },
  })
  const main = registrations.find(entry => entry.options.name === 'main')
  assert.ok(main !== undefined, 'nothing registered into the main slot')
  return main.component().children[0].type
}

/** Build a document around 2 MB: nested records with arrays and numbers. */
function makeDocument(targetBytes) {
  const record = index => ({
    id: `id-${index}`,
    name: `设备指标记录 ${index}`,
    code: `CD-${String(index).padStart(6, '0')}`,
    tags: ['alpha', 'beta', 'gamma'],
    metrics: { cpu: index % 100, mem: (index * 7) % 4096, ok: index % 3 !== 0, ratio: (index % 1000) / 1000 },
    note: 'x'.repeat(30),
  })
  let count = 2000
  let text = ''
  let value = null
  while (count < 200000) {
    value = { meta: { generated: '2026-12-08', version: 3, source: 'perf-test' }, data: Array.from({ length: count }, (_, index) => record(index)) }
    text = JSON.stringify(value)
    if (text.length >= targetBytes) break
    count += 2000
  }
  return { text, value, count }
}

function containerPaths(value) {
  const paths = new Set(['$'])
  const walk = (node, path, depth) => {
    if (node === null || typeof node !== 'object' || depth > 400) return
    const entries = Array.isArray(node) ? node.map((item, index) => [String(index), item]) : Object.entries(node)
    for (const [key, child] of entries) {
      const childPath = `${path}/${key}`
      if (child !== null && typeof child === 'object') {
        paths.add(childPath)
        walk(child, childPath, depth + 1)
      }
    }
  }
  walk(value, '$', 0)
  return paths
}

/** Render the page and collect virtualization + search facts. */
function renderPage(pageType) {
  const started = performance.now()
  const stats = { rows: 0, rowElements: 0, matches: 0, error: null }
  const walk = (node, depth) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, depth)
      return
    }
    if (typeof node.type === 'function' && depth < 40) {
      if (node.type.name === 'SearchBar') stats.matches = node.props.count
      walk(node.type(node.props), depth + 1)
      return
    }
    if (typeof node.type === 'string' && node.props.className === 'dshcurl-tree-inner') {
      stats.rows = Math.round(Number.parseFloat(node.props.style?.height ?? '0') / ROW_HEIGHT)
    }
    if (typeof node.type === 'string' && String(node.props.className ?? '').includes('dshcurl-jrow')) {
      stats.rowElements += 1
    }
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  try {
    walk(pageType(), 0)
  } catch (error) {
    stats.error = error.message
  }
  stats.ms = Math.round((performance.now() - started) * 10) / 10
  return stats
}

test('a 2 MB document stays interactive: build, expand and search', async () => {
  const pageType = await loadPage()
  const document = makeDocument(2 * 1024 * 1024)

  assert.ok(document.text.length >= 2 * 1024 * 1024, `document is only ${document.text.length} bytes`)
  assert.ok(document.text.length < 2.6 * 1024 * 1024, 'document overshot the 2 MB target')

  const parseStarted = performance.now()
  const value = JSON.parse(document.text)
  const parseMs = performance.now() - parseStarted
  assert.ok(parseMs < 2000, `JSON.parse took ${parseMs.toFixed(0)} ms`)

  // First paint: root open, its two children listed.
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query: '', cursor: 0 } }
  const collapsed = renderPage(pageType)
  assert.equal(collapsed.error, null)
  assert.ok(collapsed.rows > 2 && collapsed.rows < 100, `collapsed tree has ${collapsed.rows} rows`)
  assert.ok(collapsed.ms < 1000, `collapsed render took ${collapsed.ms} ms`)

  // Default expansion: the 12,000-item data array stays folded (over 200
  // children), the small containers around it open; computing the default set
  // over the whole document is part of this render.
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: null, jsonFind: { query: '', cursor: 0 } }
  const byDefault = renderPage(pageType)
  assert.equal(byDefault.error, null)
  assert.ok(byDefault.rows < 100, `default expansion should fold the data array, got ${byDefault.rows} rows`)
  assert.ok(byDefault.ms < 1000, `default expansion took ${byDefault.ms} ms`)

  // Everything expanded: the worst case for row building, still virtualized.
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: containerPaths(value), jsonFind: { query: '', cursor: 0 } }
  const expanded = renderPage(pageType)
  assert.equal(expanded.error, null)
  assert.ok(expanded.rows > 100000, `expanded tree only has ${expanded.rows} rows`)
  assert.ok(expanded.rowElements < 500, `virtualization rendered ${expanded.rowElements} row elements`)
  assert.ok(expanded.ms < 3000, `expanded build took ${expanded.ms} ms`)

  // Search: a common token that matches over a thousand fields.
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query: 'id-4', cursor: 0 } }
  const common = renderPage(pageType)
  assert.equal(common.error, null)
  assert.ok(common.matches > 1000, `common search matched ${common.matches} fields`)
  assert.ok(common.rowElements < 500, `search rendered ${common.rowElements} row elements`)
  assert.ok(common.ms < 3000, `common search took ${common.ms} ms`)

  // Search: a unique token, the shape of "jump to the one field I care about".
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query: 'id-4200', cursor: 0 } }
  const exact = renderPage(pageType)
  assert.equal(exact.matches, 1, `exact search matched ${exact.matches} fields`)
  assert.ok(exact.ms < 3000, `exact search took ${exact.ms} ms`)

  // Search: a pasted key/value pair over 12,000 records.
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query: '"id": "id-4200"', cursor: 0 } }
  const pair = renderPage(pageType)
  assert.equal(pair.error, null)
  assert.equal(pair.matches, 1, `pair search matched ${pair.matches} fields`)
  assert.ok(pair.ms < 3000, `pair search took ${pair.ms} ms`)

  // A query with no hits must not expand anything.
  scenario = { mode: 'json', json: { text: document.text, value, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query: 'no-such-token', cursor: 0 } }
  const missing = renderPage(pageType)
  assert.equal(missing.matches, 0)
  assert.ok(missing.rows < 100, `miss opened ${missing.rows} rows`)

  console.log(`2.1 MB: parse ${parseMs.toFixed(1)} ms · default ${byDefault.ms} ms (${byDefault.rows} rows) · collapsed ${collapsed.ms} ms (${collapsed.rows} rows) · expanded ${expanded.ms} ms (${expanded.rows} rows, ${expanded.rowElements} elements) · search ${common.ms} ms (${common.matches} hits, ${common.rowElements} elements) · exact ${exact.ms} ms · pair ${pair.ms} ms`)
})
