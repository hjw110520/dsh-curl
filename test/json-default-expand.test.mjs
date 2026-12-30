import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * Default expansion of the JSON tree: containers with at most 200 children
 * open on load, larger ones (big data arrays, wide maps) stay collapsed until
 * clicked.
 *
 * The bundle is driven through a React-shaped shim. The scenario deliberately
 * leaves `jsonExpanded` to the plugin's own store (null = default), so calling
 * a row's onToggle exercises the real toggle path.
 */

const CLIENT = new URL('../client.js', import.meta.url)

class FakeComponent {
  constructor(props) {
    this.props = props ?? {}
  }
}

let scenario = { mode: 'json', json: { text: '', value: null, error: '' }, jsonFind: { query: '', cursor: 0 } }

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

let pagePromise = null
function getPage() {
  if (pagePromise !== null) return pagePromise
  pagePromise = (async () => {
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
  })()
  return pagePromise
}

/** Render one document and return every JsonRow that reached the element tree. */
function renderRows(pageType, value, text) {
  scenario = { mode: 'json', json: { text: text ?? JSON.stringify(value), value, error: '' }, jsonFind: { query: '', cursor: 0 } }
  const rows = []
  let error = null
  const walk = (node, depth) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, depth)
      return
    }
    if (typeof node.type === 'function' && node.type.name === 'JsonRow') {
      rows.push(node.props)
      return
    }
    if (typeof node.type === 'function' && depth < 40) {
      try {
        walk(node.type(node.props), depth + 1)
      } catch (caught) {
        error = caught.message
      }
      return
    }
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  try {
    walk(pageType(), 0)
  } catch (caught) {
    error = caught.message
  }
  return { rows, error }
}

const objectOf = count => Object.fromEntries(Array.from({ length: count }, (_, index) => [`k${index}`, index]))
const arrayOf = count => Array.from({ length: count }, (_, index) => index)

test('containers with 200 children open by default, 201 stay collapsed', async () => {
  const pageType = await getPage()

  const exact = renderRows(pageType, { exact200: objectOf(200) })
  assert.equal(exact.error, null)
  const exactRow = exact.rows.find(props => props.row.key === 'exact200')
  assert.ok(exactRow !== undefined, 'the 200-key object row is rendered')
  assert.equal(exactRow.row.open, true, 'a 200-key object opens by default')
  assert.ok(exact.rows.some(props => props.row.key === 'k0'), 'its children are visible')

  const over = renderRows(pageType, { over200: objectOf(201) })
  assert.equal(over.error, null)
  const overRow = over.rows.find(props => props.row.key === 'over200')
  assert.ok(overRow !== undefined)
  assert.equal(overRow.row.open, false, 'a 201-key object stays collapsed')
  assert.ok(!over.rows.some(props => props.row.key === 'k0'), 'a collapsed container renders no children')

  const arrayAtLimit = renderRows(pageType, { array200: arrayOf(200) })
  const arrayAtLimitRow = arrayAtLimit.rows.find(props => props.row.key === 'array200')
  assert.equal(arrayAtLimitRow.row.open, true, 'a 200-item array opens by default')

  const arrayOver = renderRows(pageType, { bigArray: arrayOf(201) })
  const arrayOverRow = arrayOver.rows.find(props => props.row.key === 'bigArray')
  assert.equal(arrayOverRow.row.open, false, 'a 201-item array stays collapsed')
  assert.equal(arrayOver.rows.filter(props => props.row.kind === 'leaf').length, 0, 'no items of a collapsed array are rendered')
})

test('the root itself follows the same 200-child rule', async () => {
  const pageType = await getPage()

  const wide = renderRows(pageType, objectOf(201))
  const wideRoot = wide.rows.find(props => props.row.depth === 0)
  assert.equal(wideRoot.row.open, false, 'a 201-key root stays collapsed')
  assert.equal(wide.rows.length, 1, 'only the collapsed root row is visible')

  const wideArray = renderRows(pageType, arrayOf(201))
  const wideArrayRoot = wideArray.rows.find(props => props.row.depth === 0)
  assert.equal(wideArrayRoot.row.open, false, 'a 201-item root array stays collapsed')

  const small = renderRows(pageType, { a: { b: { c: 1 } } })
  const deepLeaf = small.rows.find(props => props.row.kind === 'leaf' && props.row.key === 'c')
  assert.ok(deepLeaf !== undefined, 'nested small containers are all open by default')
  for (const props of small.rows.filter(entry => entry.row.kind === 'open')) {
    assert.equal(props.row.open, true, `small container ${props.row.path} opens by default`)
  }
})

test('clicking a collapsed container expands it and reveals its open children; clicking again folds it', async () => {
  const pageType = await getPage()
  const value = { big: { nested: { x: { y: 1 } }, ...objectOf(200) } }
  // big has 201 keys (nested + k0..k199) → collapsed by default.
  assert.equal(Object.keys(value.big).length, 201)

  const first = renderRows(pageType, value)
  const big = first.rows.find(props => props.row.key === 'big')
  assert.ok(big !== undefined)
  assert.equal(big.row.open, false, 'big starts collapsed')
  assert.ok(!first.rows.some(props => props.row.key === 'nested'), 'children of big are not rendered yet')

  // The row's own click handler is the real toggle of the JSON tab.
  big.onToggle(big.row.path)
  const afterExpand = renderRows(pageType, value)
  const bigOpen = afterExpand.rows.find(props => props.row.key === 'big')
  assert.equal(bigOpen.row.open, true, 'big opens after a click')
  const nested = afterExpand.rows.find(props => props.row.key === 'nested')
  assert.ok(nested !== undefined, 'a small container inside big is visible after the click')
  assert.equal(nested.row.open, true, 'it was already open by default, so the data shows immediately')
  const x = afterExpand.rows.find(props => props.row.key === 'x')
  assert.ok(x !== undefined && x.row.open === true, 'deeper small containers are open too')
  assert.ok(afterExpand.rows.some(props => props.row.kind === 'leaf' && props.row.key === 'y'), 'the leaf inside is visible')

  // Clicking the same container again folds it.
  bigOpen.onToggle(bigOpen.row.path)
  const afterFold = renderRows(pageType, value)
  const bigFolded = afterFold.rows.find(props => props.row.key === 'big')
  assert.equal(bigFolded.row.open, false, 'a second click folds it again')
  assert.ok(!afterFold.rows.some(props => props.row.key === 'nested'))
})
