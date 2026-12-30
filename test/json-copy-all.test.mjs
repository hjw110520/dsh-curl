import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * "Copy all JSON" lives in the JSON tree toolbar. It copies the complete
 * document, not only the expanded rows that happen to be rendered, in both
 * places the tree appears: the standalone JSON tab and a response's JSON tab.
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
  })()
  return pagePromise
}

/** Collect every rendered element, expanding function components in place. */
function renderElements(pageType) {
  const elements = []
  const walk = (node, depth) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, depth)
      return
    }
    elements.push(node)
    if (typeof node.type === 'function') {
      if (depth >= 60) return
      walk(node.type(node.props), depth + 1)
      return
    }
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  walk(pageType(), 0)
  return elements
}

/** Find the copy-all button inside the JSON tree toolbar (not a row copy). */
function findCopyAllButton(elements) {
  const toolbar = elements.find(node => node.type === 'div' && node.props.className === 'dshcurl-findbar')
  assert.ok(toolbar !== undefined, 'JSON tree toolbar is rendered')
  const button = (toolbar.children ?? []).find(child => child !== null && typeof child === 'object'
    && child.type === 'button' && child.props.title === 'copyJson')
  assert.ok(button !== undefined, 'copy-all JSON button is rendered in the JSON tree toolbar')
  assert.equal(button.props.children, 'copyJson')
  return button
}

/** A document with a folded large array and a unique final field. */
function makeDocument() {
  const value = {
    meta: { title: '复制全部 JSON 测试', count: 250 },
    data: Array.from({ length: 250 }, (_, index) => ({
      id: index,
      name: `记录-${index}`,
      nested: { ok: index % 2 === 0 },
    })),
    tail: 'copy-everything-末尾',
  }
  return { value, text: JSON.stringify(value, null, 2) }
}

function installClipboard(writeText) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText } },
    configurable: true,
  })
}

test('the JSON tab copies the complete text, including the folded large array', async () => {
  const pageType = await getPage()
  const document = makeDocument()
  const copied = []
  installClipboard(async text => {
    copied.push(text)
  })
  scenario = {
    mode: 'json',
    json: { text: document.text, value: document.value, error: '' },
    jsonFind: { query: '', cursor: 0 },
    jsonExpanded: null,
  }

  const elements = renderElements(pageType)
  // The 250-item array is over the 200-child default limit: only its collapsed
  // row is rendered, but copy-all must still take the whole document.
  const arrayRow = elements.find(node => typeof node.type === 'function' && node.type.name === 'JsonRow'
    && node.props.row.key === 'data')
  assert.ok(arrayRow !== undefined)
  assert.equal(arrayRow.props.row.open, false)

  const button = findCopyAllButton(elements)
  button.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(copied.length, 1)
  assert.equal(copied[0], document.text)
  const parsed = JSON.parse(copied[0])
  assert.equal(parsed.data.length, 250)
  assert.equal(parsed.data[249].name, '记录-249')
  assert.equal(parsed.tail, 'copy-everything-末尾')
  assert.match(copied[0], /\n  "data": \[/, 'the original formatting is preserved')
})

test('a response JSON tree copies the complete response JSON', async () => {
  const pageType = await getPage()
  const document = makeDocument()
  const copied = []
  installClipboard(async text => {
    copied.push(text)
  })
  const bytes = Buffer.byteLength(document.text)
  scenario = {
    mode: 'request',
    json: { text: '', value: null, error: '' },
    send: {
      phase: 'ok',
      response: {
        status: 200,
        statusText: 'OK',
        ok: true,
        url: 'http://127.0.0.1/api/sheet',
        redirected: false,
        durationMs: 18.4,
        contentType: 'application/json;charset=utf-8',
        sizeBytes: bytes,
        declaredBytes: bytes,
        limitBytes: 16 * 1024 * 1024,
        truncated: false,
        truncatedReason: null,
        headers: [['content-type', 'application/json;charset=utf-8']],
        body: document.text,
        hasJson: true,
        json: document.value,
      },
      request: null,
      warnings: [],
      error: '',
      stage: '',
    },
    view: 'json',
    expanded: null,
    responseFind: { query: '', cursor: 0 },
    history: [],
    toast: null,
  }

  const elements = renderElements(pageType)
  const button = findCopyAllButton(elements)
  button.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(copied.length, 1)
  assert.equal(copied[0], document.text)
  assert.equal(JSON.parse(copied[0]).tail, 'copy-everything-末尾')
  assert.equal(copied[0].length, document.text.length)
})
