/**
 * Host-entry regression tests for @local/dsh-curl.
 *
 * These run without a Harness process: a small fake Cordis context captures
 * what `apply` registers, then calls the registered handlers directly. They
 * guard the two DSH-facing seams that change across releases:
 *   - Connection's authenticated `/api` fetch routes (the primary transport)
 *   - WebServer's loopback-only fallback route (now explicitly anonymous)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { apply, API_PREFIX, version } from '../index.js'

const here = dirname(fileURLToPath(import.meta.url))

function createFakeContext(services) {
  const routes = []
  const fallbackRoutes = []
  const logs = []
  const disposers = []

  const connection = services.connection === true
    ? {
      fetch: {
        register(route) {
          routes.push(route)
          return async () => {
            const index = routes.indexOf(route)
            if (index >= 0) routes.splice(index, 1)
          }
        },
      },
    }
    : undefined

  const webServer = services.webServer === true
    ? {
      register(route) {
        fallbackRoutes.push(route)
        return () => {
          const index = fallbackRoutes.indexOf(route)
          if (index >= 0) fallbackRoutes.splice(index, 1)
        }
      },
    }
    : undefined

  const available = { connection, webServer }
  const ctx = {
    logger: { info: message => logs.push(message), warn: message => logs.push(message) },
    get(name) {
      return available[name]
    },
    inject(names, callback) {
      if (!names.every(name => available[name] !== undefined)) return () => {}
      const cleanups = new Set()
      const child = {
        get: name => available[name],
        effect(fn) {
          const dispose = fn()
          if (typeof dispose === 'function') cleanups.add(dispose)
          return dispose
        },
      }
      callback(child)
      return () => {
        for (const dispose of [...cleanups].reverse()) {
          cleanups.delete(dispose)
          try {
            dispose()
          } catch {
            // Teardown continues.
          }
        }
      }
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
  }
  return { ctx, routes, fallbackRoutes, logs, disposers }
}

function jsonRequest(path, method = 'GET', body) {
  const init = { method, headers: {} }
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  return new Request(`http://127.0.0.1${path}`, init)
}

async function readJson(response) {
  return JSON.parse(await response.text())
}

async function startEchoServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/data') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, items: [1, 2, 3], method: req.method }))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { server, port }
}

/** Minimal IncomingMessage / ServerResponse stand-ins for the WebServer fallback. */
function fakeExchange({ method = 'GET', url = '/', remoteAddress = '127.0.0.1', host = '127.0.0.1:52594', body = '' }) {
  const chunks = body === '' ? [] : [Buffer.from(body, 'utf8')]
  const req = {
    method,
    url,
    headers: { host },
    socket: { remoteAddress },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
  const result = { status: 0, headers: {}, body: '' }
  const res = {
    writeHead(status, headers) {
      result.status = status
      Object.assign(result.headers, headers)
    },
    end(payload) {
      result.body = typeof payload === 'string' ? payload : String(payload ?? '')
    },
  }
  return { req, res, result }
}

test('local plugin opts out of the DSH version gate and versions agree', async () => {
  const pkg = JSON.parse(await readFile(join(here, '..', 'package.json'), 'utf8'))
  assert.equal(pkg.name, '@local/dsh-curl')
  assert.equal(pkg.version, version)
  assert.equal(pkg.engines?.dsh, undefined)
  const dshPeers = Object.keys(pkg.peerDependencies ?? {}).filter(name => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'))
  assert.deepEqual(dshPeers, [])
  assert.equal(pkg.exports['.'], './index.js')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
})

test('Connection transport: state, parse, and a real send against a local server', async t => {
  const fake = createFakeContext({ connection: true, webServer: true })
  const dispose = apply(fake.ctx, { timeoutMs: 30000, maxResponseBytes: 16777216 })
  t.after(() => dispose())

  assert.equal(fake.fallbackRoutes.length, 0, 'fallback stays inactive while Connection.fetch exists')
  assert.equal(fake.routes.length, 3)
  assert.deepEqual(fake.routes.map(route => route.path).sort(), [
    `${API_PREFIX}/parse`,
    `${API_PREFIX}/send`,
    `${API_PREFIX}/state`,
  ])
  for (const route of fake.routes) {
    assert.equal(route.requestBody, 'buffered')
    assert.deepEqual([...route.methods].sort(), ['GET', 'HEAD', 'POST'])
    assert.equal(typeof route.fetch, 'function')
  }
  const byPath = Object.fromEntries(fake.routes.map(route => [route.path, route]))

  const state = await readJson(await byPath[`${API_PREFIX}/state`].fetch(jsonRequest(`${API_PREFIX}/state`)))
  assert.deepEqual(state, {
    ok: true,
    name: 'dsh-curl',
    version,
    timeoutMs: 30000,
    maxResponseBytes: 16777216,
    requestPrefix: API_PREFIX,
  })

  const parsed = await readJson(await byPath[`${API_PREFIX}/parse`].fetch(jsonRequest(`${API_PREFIX}/parse`, 'POST', {
    curl: "curl -X POST 'http://example.test/items' -H 'Content-Type: application/json' -d '{\"a\":1}'",
  })))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.request.method, 'POST')
  assert.equal(parsed.request.url, 'http://example.test/items')
  assert.equal(parsed.request.body, '{"a":1}')

  const { server, port } = await startEchoServer()
  t.after(() => new Promise(resolve => server.close(resolve)))

  const sent = await readJson(await byPath[`${API_PREFIX}/send`].fetch(jsonRequest(`${API_PREFIX}/send`, 'POST', {
    curl: `curl -s http://127.0.0.1:${port}/data`,
  })))
  assert.equal(sent.ok, true)
  assert.equal(sent.response.status, 200)
  assert.equal(sent.response.hasJson, true)
  assert.deepEqual(sent.response.json, { ok: true, items: [1, 2, 3], method: 'GET' })

  const failed = await byPath[`${API_PREFIX}/send`].fetch(jsonRequest(`${API_PREFIX}/send`, 'POST', {
    curl: 'curl -s -m 1 http://127.0.0.1:1/unreachable',
  }))
  assert.equal(failed.status, 502)
  const failedBody = await readJson(failed)
  assert.equal(failedBody.ok, false)
  assert.equal(failedBody.stage, 'network')
})

test('WebServer fallback is explicitly anonymous, loopback-only, and still serves the API', async t => {
  const fake = createFakeContext({ connection: false, webServer: true })
  const dispose = apply(fake.ctx, { timeoutMs: 30000, maxResponseBytes: 16777216 })
  t.after(() => dispose())

  assert.equal(fake.routes.length, 0)
  assert.equal(fake.fallbackRoutes.length, 1)
  const route = fake.fallbackRoutes[0]
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, API_PREFIX)
  assert.equal(route.auth, 'anonymous')
  assert.equal(typeof route.handler, 'function')

  const state = fakeExchange({ url: `${API_PREFIX}/state` })
  await route.handler(state.req, state.res)
  assert.equal(state.result.status, 200)
  assert.equal(JSON.parse(state.result.body).version, version)

  const parsed = fakeExchange({
    method: 'POST',
    url: `${API_PREFIX}/parse`,
    body: JSON.stringify({ curl: "curl 'http://example.test/ping'" }),
  })
  await route.handler(parsed.req, parsed.res)
  assert.equal(parsed.result.status, 200)
  assert.equal(JSON.parse(parsed.result.body).request.url, 'http://example.test/ping')

  const remote = fakeExchange({ url: `${API_PREFIX}/state`, remoteAddress: '203.0.113.50' })
  await route.handler(remote.req, remote.res)
  assert.equal(remote.result.status, 403)

  const badHost = fakeExchange({ url: `${API_PREFIX}/state`, host: 'evil.example:52594' })
  await route.handler(badHost.req, badHost.res)
  assert.equal(badHost.result.status, 403)
})

test('teardown removes every registered route', async () => {
  const fake = createFakeContext({ connection: true, webServer: true })
  const dispose = apply(fake.ctx, {})
  assert.equal(fake.routes.length, 3)
  dispose()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(fake.routes.length, 0)
})
