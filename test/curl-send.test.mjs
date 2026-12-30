import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

import { parseCurl } from '../lib/curl-parse.js'
import { sendRequest } from '../lib/curl-send.js'

/** Start one throwaway server on an ephemeral port and run `body` against it. */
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

/** Parse `curl ...` and send it, failing the test on a parse error. */
async function send(text, options = {}) {
  const parsed = parseCurl(text)
  assert.equal(parsed.ok, true, `parse failed: ${parsed.error ?? ''}`)
  return sendRequest(parsed.request, { warnings: [...(parsed.warnings ?? [])], ...options })
}

test('posts JSON, echoes headers and reports the round trip', async () => {
  const seen = []
  await withServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      seen.push({
        method: req.method,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, got: JSON.parse(Buffer.concat(chunks).toString('utf8')) }))
    })
  }, async base => {
    const { response } = await send(`curl -X POST '${base}/echo' \\
      -H 'Content-Type: application/json' \\
      -H 'Client-Type: 13' \\
      -d '{"itemTypeList":[207]}'`)

    assert.equal(seen.length, 1)
    assert.equal(seen[0].method, 'POST')
    assert.equal(seen[0].headers['content-type'], 'application/json')
    assert.equal(seen[0].headers['client-type'], '13')
    assert.equal(seen[0].body, '{"itemTypeList":[207]}')

    assert.equal(response.status, 200)
    assert.equal(response.ok, true)
    assert.equal(response.hasJson, true)
    assert.deepEqual(response.json, { ok: true, got: { itemTypeList: [207] } })
    assert.ok(response.durationMs >= 0)
    assert.ok(response.sizeBytes > 0)
    assert.deepEqual(response.headers.find(([name]) => name === 'content-type'), ['content-type', 'application/json; charset=utf-8'])
  })
})

test('-I sends HEAD and reads no body', async () => {
  let method
  await withServer((req, res) => {
    method = req.method
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end()
  }, async base => {
    const { response } = await send(`curl -I '${base}/head'`)
    assert.equal(method, 'HEAD')
    assert.equal(response.status, 200)
    assert.equal(response.body, '')
    assert.equal(response.hasJson, false)
  })
})

test('a non-JSON body is kept as text', async () => {
  await withServer((req, res) => {
    res.writeHead(503, { 'content-type': 'text/plain' })
    res.end('upstream is down')
  }, async base => {
    const { response } = await send(`curl '${base}/broken'`)
    assert.equal(response.status, 503)
    assert.equal(response.ok, false)
    assert.equal(response.hasJson, false)
    assert.equal(response.jsonError, undefined)
    assert.equal(response.body, 'upstream is down')
  })
})

test('a size limit truncates the body but keeps the real size', async () => {
  const payload = 'x'.repeat(100 * 1024)
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(payload)
  }, async base => {
    const { response } = await send(`curl '${base}/big'`, { maxBytes: 1024 })
    assert.equal(response.truncated, true)
    assert.equal(response.sizeBytes, payload.length)
    assert.equal(response.body.length, 1024)
    assert.equal(response.truncatedReason, 'byte-limit')
  })
})

test('-m turns into a per-request timeout', async () => {
  await withServer((req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"late":true}')
    }, 2500)
  }, async base => {
    await assert.rejects(
      () => send(`curl -m 1 '${base}/slow'`),
      /timeout after 1000 ms/,
    )
  })
})

test('a refused connection reports the reason', async () => {
  // Grab a port nobody listens on by opening and closing one.
  const server = createServer(() => {})
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))

  await assert.rejects(
    () => send(`curl 'http://127.0.0.1:${port}/gone'`),
    error => /fetch failed|ECONNREFUSED/i.test(error.message),
  )
})

test('-F builds a multipart body with its own boundary', async () => {
  let contentType = ''
  let body = ''
  await withServer((req, res) => {
    contentType = String(req.headers['content-type'] ?? '')
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      body = Buffer.concat(chunks).toString('utf8')
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
  }, async base => {
    const { response, warnings } = await send(`curl '${base}/form' -F 'name=value' -F 'file=@./x.txt'`)
    assert.equal(response.status, 200)
    assert.match(contentType, /^multipart\/form-data; boundary=/)
    assert.match(body, /name="name"/)
    assert.match(body, /value/)
    assert.ok(warnings.some(line => line.includes('file')))
  })
})

test('-k is reported instead of silently accepted', async () => {
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
  }, async base => {
    const { warnings } = await send(`curl -k '${base}/tls'`)
    assert.ok(warnings.some(line => line.includes('--insecure')))
  })
})
