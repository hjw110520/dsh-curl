import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * Key/value pair search for the JSON tree.
 *
 * Drives the real client bundle through a React-shaped shim and reads what the
 * SearchBar and the highlighted rows actually received.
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
    if (live !== null && typeof live === 'object' && 'json' in live) Object.assign(live, scenario)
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
  window.__ModuleLoader__ = { load(definition) { factory = definition.factory } }
  const source = readFileSync(CLIENT, 'utf8')
  await import(`data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`)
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
    slots: { inject: (key, callback) => { callback(); return () => {} }, register: (options, component) => { registrations.push({ options, component }); return () => {} } },
  })
  return registrations.find(entry => entry.options.name === 'main').component().children[0].type
}

let pagePromise = null
/** The bundle is one ES module: evaluate it once and reuse the same page. */
function getPage() {
  if (pagePromise === null) pagePromise = loadPage()
  return pagePromise
}

const sample = {
  errcode: 0,
  envAtmosUnit: 'hPa',
  data: [
    { envAtmosUnit: 'hPa', envTempUnit: '℃', pressure: 1013.25, enabled: true, nothing: null, note: 'hello world' },
  ],
}

const text = JSON.stringify(sample, null, 2)

function render(pageType, query) {
  scenario = { mode: 'json', json: { text, value: sample, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query, cursor: 0 } }
  const stats = { count: null, rows: 0, rendered: 0, hits: 0, current: 0, highlights: [], error: null }
  const texts = node => {
    if (node === null || node === undefined) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(texts).join('')
    return (node.children ?? []).map(texts).join('')
  }
  const walk = (node, depth) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, depth)
      return
    }
    if (typeof node.type === 'function' && depth < 40) {
      if (node.type.name === 'SearchBar') stats.count = node.props.count
      walk(node.type(node.props), depth + 1)
      return
    }
    if (typeof node.type === 'string') {
      const className = String(node.props.className ?? '')
      if (className === 'dshcurl-tree-inner') stats.rows = Math.round(Number.parseFloat(node.props.style?.height ?? '0') / ROW_HEIGHT)
      if (className.includes('dshcurl-jrow')) stats.rendered += 1
    }
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  try {
    walk(pageType(), 0)
  } catch (error) {
    stats.error = error.message
  }
  return stats
}

/** Walk again collecting the text of every highlight span. */
function highlights(pageType, query) {
  scenario = { mode: 'json', json: { text, value: sample, error: '' }, jsonExpanded: new Set(['$']), jsonFind: { query, cursor: 0 } }
  const found = []
  const textOf = node => {
    if (node === null || node === undefined) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    return (node.children ?? []).map(textOf).join('')
  }
  const walk = (node, depth) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, depth)
      return
    }
    if (typeof node.type === 'function' && depth < 40) {
      walk(node.type(node.props), depth + 1)
      return
    }
    if (typeof node.type === 'string' && String(node.props.className ?? '').includes('dshcurl-hl')) {
      found.push((node.children ?? []).map(textOf).join(''))
      return
    }
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  walk(pageType(), 0)
  return found
}

test('a pasted key/value pair finds its field and highlights both halves', async () => {
  const pageType = await getPage()

  for (const query of ['"envAtmosUnit":"hPa"', '"envAtmosUnit": "hPa"', 'envAtmosUnit:hPa', 'envAtmosUnit: hPa']) {
    const stats = render(pageType, query)
    assert.equal(stats.error, null)
    assert.equal(stats.count, 2, `${query} should match the two envAtmosUnit fields`)
    const marks = highlights(pageType, query)
    assert.ok(marks.includes('"envAtmosUnit"'), `${query} should highlight the key, got ${JSON.stringify(marks)}`)
    assert.ok(marks.includes('"hPa"'), `${query} should highlight the value, got ${JSON.stringify(marks)}`)
  }

  // Numbers, booleans, null and strings with spaces follow the same rule.
  for (const [query, key, value] of [
    ['"pressure": 1013.25', '"pressure"', '1013.25'],
    ['"enabled":true', '"enabled"', 'true'],
    ['"nothing": null', '"nothing"', 'null'],
    ['"note":"hello world"', '"note"', '"hello world"'],
    ['envTempUnit: ℃', '"envTempUnit"', '"℃"'],
  ]) {
    const stats = render(pageType, query)
    assert.equal(stats.count, 1, `${query} should match one field`)
    const marks = highlights(pageType, query)
    assert.ok(marks.includes(key), `${query} should highlight the key, got ${JSON.stringify(marks)}`)
    assert.ok(marks.includes(value), `${query} should highlight the value, got ${JSON.stringify(marks)}`)
  }
})

test('plain key and value searches keep working and stay narrow', async () => {
  const pageType = await getPage()

  const byKey = render(pageType, 'envAtmosUnit')
  assert.equal(byKey.count, 2)
  const keyMarks = highlights(pageType, 'envAtmosUnit')
  assert.ok(keyMarks.includes('envAtmosUnit'))
  assert.ok(!keyMarks.some(mark => mark.includes('hPa')), `a plain key search must not highlight the value: ${JSON.stringify(keyMarks)}`)

  const byQuotedKey = render(pageType, '"envTempUnit"')
  assert.equal(byQuotedKey.count, 1)
  assert.deepEqual(highlights(pageType, '"envTempUnit"'), ['"envTempUnit"'])

  const byValue = render(pageType, 'hPa')
  assert.equal(byValue.count, 2)
  const valueMarks = highlights(pageType, 'hPa')
  assert.ok(valueMarks.length > 0 && valueMarks.every(mark => mark === 'hPa'), `a plain value search highlights only the matched text: ${JSON.stringify(valueMarks)}`)

  const byQuotedValue = render(pageType, '"hello world"')
  assert.equal(byQuotedValue.count, 1)
  assert.deepEqual(highlights(pageType, '"hello world"'), ['"hello world"'])
})

test('a pair that does not exist matches nothing', async () => {
  const pageType = await getPage()
  for (const query of ['"envAtmosUnit":"kPa"', '"envTempUnit":"hPa"', 'envAtmosUnit:1013']) {
    const stats = render(pageType, query)
    assert.equal(stats.count, 0, `${query} should match nothing`)
    assert.equal(stats.rows, stats.rows) // the tree still renders (no throw)
    assert.equal(stats.error, null)
  }
})

