import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

import { parseCurl } from '../lib/curl-parse.js'
import { sendRequest } from '../lib/curl-send.js'

/**
 * A real sheet-detail response is ~8.5 MB. It must cross the Host and arrive
 * in the page as JSON, with the search box available and working.
 *
 * The Host side runs against a throwaway local HTTP server; the browser side
 * uses the React-shaped shim and a mocked authenticated `/send` reply carrying
 * the exact record `sendRequest` produced.
 */

const CLIENT = new URL('../client.js', import.meta.url)
const ROW_HEIGHT = 20
const OLD_LIMIT = 8 * 1024 * 1024
const NEW_LIMIT = 16 * 1024 * 1024

class FakeComponent {
  constructor(props) {
    this.props = props ?? {}
  }
}

const fakeReact = {
  createElement(type, props, ...children) {
    const merged = { ...(props ?? {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged, children }
  },
  Component: FakeComponent,
  useSyncExternalStore(subscribe, getSnapshot) {
    return getSnapshot()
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
    localStorage: {
      getItem: key => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, value),
    },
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
    locale: {
      register: () => () => {},
      subscribe: () => () => {},
      getLocale: () => ({ active: 'zh' }),
      bind: () => key => key,
    },
    slots: {
      inject: (key, callback) => { callback(); return () => {} },
      register: (options, component) => { registrations.push({ options, component }); return () => {} },
    },
  })
  return registrations.find(entry => entry.options.name === 'main').component().children[0].type
}

/** Build a sheet-shaped document above 8 MB (about 9 MB) with one unique deep field. */
function makeLargeDocument() {
  const curves = Array.from({ length: 76 }, (_, curve) => ({
    label: `曲线 ${curve}`,
    points: Array.from({ length: 6000 }, (_, index) => ({
      x: index,
      y: ((index * 17 + curve * 13) % 5000) - 2500,
    })),
  }))
  const value = {
    errcode: 0,
    errmsg: '',
    data: {
      uuid: 'sheet-large-fixture',
      inspectItems: [{
        name: '检查项',
        testRecords: [{
          patientName: '大响应测试',
          marker: 'needle-sheet-8mb',
          testCurves: curves,
        }],
      }],
    },
  }
  return { text: JSON.stringify(value), value }
}

async function withServer(handler, body) {
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await body(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

/** Render the page and collect every element (functional components expanded). */
function renderElements(pageType) {
  const elements = []
  let error = null
  const walk = (node, depth) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, depth)
      return
    }
    if (typeof node.type === 'function') {
      elements.push(node)
      if (depth >= 60) return
      try {
        walk(node.type(node.props), depth + 1)
      } catch (caught) {
        error = caught
      }
      return
    }
    elements.push(node)
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  try {
    walk(pageType(), 0)
  } catch (caught) {
    error = caught
  }
  if (error !== null) throw error
  return elements
}

test('an 8+ MB JSON response stays whole, shows search, and finds nested data', async () => {
  const document = makeLargeDocument()
  const byteLength = Buffer.byteLength(document.text)
  assert.ok(byteLength > OLD_LIMIT, `fixture is only ${byteLength} bytes`)
  assert.ok(byteLength < NEW_LIMIT, `fixture overshot 16 MiB: ${byteLength} bytes`)

  const curl = `curl -X POST 'http://127.0.0.1/sheet' \\
    -H 'Content-Type: application/json' \\
    -H 'Client-Type: 13' \\
    -d '{"checkPredChange":true,"sheetUuid":"35fa93a0-9041-4d47-825d-1f02d8a7d84c","useCache":false}'`
  const parsed = parseCurl(curl)
  assert.equal(parsed.ok, true)

  let originalFetch
  let seenMethod
  try {
    const response = await withServer((req, res) => {
      seenMethod = req.method
      res.writeHead(200, { 'content-type': 'application/json;charset=utf-8' })
      res.end(document.text)
    }, async (url) => {
      const result = await sendRequest({ ...parsed.request, url: `${url}/sheet` })
      return result.response
    })
    assert.equal(seenMethod, 'POST')

    assert.equal(response.status, 200)
    assert.equal(response.sizeBytes, byteLength)
    assert.equal(response.limitBytes, NEW_LIMIT)
    assert.equal(response.truncated, false)
    assert.equal(response.truncatedReason, null)
    assert.equal(response.hasJson, true)
    assert.equal(response.jsonError, undefined)
    assert.equal(response.body.length, document.text.length)
    const curve = response.json.data.inspectItems[0].testRecords[0].testCurves[0]
    assert.equal(curve.points.length, 6000)
    assert.equal(curve.points[5999].y, document.value.data.inspectItems[0].testRecords[0].testCurves[0].points[5999].y)

    const pageType = await loadPage()
    const hostReply = JSON.stringify({
      ok: true,
      request: parsed.request,
      response,
      warnings: [],
    })
    originalFetch = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/api/dsh-curl/send') && init?.method === 'POST') {
        return { status: 200, ok: true, text: async () => hostReply }
      }
      throw new Error(`unexpected fetch ${String(url)}`)
    }

    // Type the command into the real editor, then use the real Send button.
    const editor = renderElements(pageType).find(node => node.type === 'textarea')
    assert.ok(editor !== undefined, 'request editor is rendered')
    editor.props.onChange({ target: { value: curl } })
    const sendButton = renderElements(pageType).find(node => node.type === 'button'
      && String(node.props.className ?? '').includes('is-primary'))
    assert.ok(sendButton !== undefined, 'Send button is rendered')
    assert.equal(sendButton.props.disabled, false)
    sendButton.props.onClick()

    let elements = []
    let searchBar
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
      elements = renderElements(pageType)
      searchBar = elements.find(node => typeof node.type === 'function' && node.type.name === 'SearchBar')
      if (searchBar !== undefined) break
    }
    assert.ok(searchBar !== undefined, 'the JSON tree and its search box are shown for the 8+ MB response')
    assert.equal(searchBar.props.count, 0)
    assert.ok(elements.some(node => node.type === 'div' && node.props.className === 'dshcurl-tree-inner'),
      'the response is rendered as a virtualized JSON tree, not the raw fallback')

    // The point arrays are wider than 200 items, so they start folded: the
    // virtualized tree builds only the small metadata containers up front.
    const beforeRows = elements.find(node => node.type === 'div' && node.props.className === 'dshcurl-tree-inner')
    const renderedRows = Math.round(Number.parseFloat(beforeRows.props.style.height) / ROW_HEIGHT)
    assert.ok(renderedRows > 0 && renderedRows < 200, `large curves should start folded; got ${renderedRows} rows`)

    searchBar.props.onChange('needle-sheet-8mb')
    const searched = renderElements(pageType)
    const searchedBar = searched.find(node => typeof node.type === 'function' && node.type.name === 'SearchBar')
    assert.ok(searchedBar !== undefined)
    assert.equal(searchedBar.props.query, 'needle-sheet-8mb')
    assert.equal(searchedBar.props.count, 1, 'search finds the unique deep field in the 8+ MB response')
    assert.equal(searchedBar.props.current, 0)
    const hitRow = searched.find(node => typeof node.type === 'function' && node.type.name === 'JsonRow'
      && node.props.hit === true)
    assert.ok(hitRow !== undefined, 'the matched row is marked (ancestors auto-expanded)')
    assert.equal(hitRow.props.row.value, 'needle-sheet-8mb')
  } finally {
    if (originalFetch !== undefined) globalThis.fetch = originalFetch
  }
})
