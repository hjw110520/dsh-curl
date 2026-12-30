import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCurl } from '../lib/curl-parse.js'

/** 真实场景的示例：多行、反斜杠续行、单引号、超长缩进（地址与请求头均为占位内容）。 */
const REAL_EXAMPLE = `curl -X POST 'https://api.example.com/v1/items' \\
                                                                      -H 'Content-Type: application/json' \\
                                                                      -H 'X-Client: demo' \\
                                                                      -H 'X-Api-Key: demo-token' \\
                                                                      -d '{"name":"demo"}'`

test('parses a realistic multi-line example', () => {
  const result = parseCurl(REAL_EXAMPLE)

  assert.equal(result.ok, true)
  assert.equal(result.request.method, 'POST')
  assert.equal(result.request.url, 'https://api.example.com/v1/items')
  assert.deepEqual(result.request.headers, [
    ['Content-Type', 'application/json'],
    ['X-Client', 'demo'],
    ['X-Api-Key', 'demo-token'],
  ])
  assert.equal(result.request.body, '{"name":"demo"}')
  assert.equal(result.request.bodyType, 'json')
  assert.deepEqual(result.warnings, [])
})

test('infers POST from -d and GET without a body', () => {
  const posted = parseCurl("curl -d 'a=1' http://example.com/api")
  assert.equal(posted.request.method, 'POST')
  assert.equal(posted.request.bodyType, 'form')
  assert.deepEqual(posted.request.headers, [['Content-Type', 'application/x-www-form-urlencoded']])

  const plain = parseCurl('curl http://example.com/api')
  assert.deepEqual(plain.request, {
    method: 'GET',
    url: 'http://example.com/api',
    headers: [],
    body: null,
    bodyType: 'none',
    form: null,
    insecure: false,
    followRedirects: false,
    compressed: false,
    timeoutMs: null,
    headOnly: false,
  })
})

test('-X wins over the inferred method and is upper-cased', () => {
  const result = parseCurl("curl -X delete -d 'a=1' http://example.com")
  assert.equal(result.request.method, 'DELETE')
  assert.equal(result.request.body, 'a=1')
})

test('joins multiple -d values with & and url-encodes --data-urlencode', () => {
  const result = parseCurl("curl http://example.com -d 'a=1' -d 'b=2' --data-urlencode 'q=中 文'")
  assert.equal(result.request.body, 'a=1&b=2&q=%E4%B8%AD%20%E6%96%87')
  assert.equal(result.request.bodyType, 'form')
})

test('supports the =content and bare forms of --data-urlencode', () => {
  assert.equal(parseCurl("curl http://example.com --data-urlencode '=a b'").request.body, 'a%20b')
  assert.equal(parseCurl("curl http://example.com --data-urlencode 'a b'").request.body, 'a%20b')
  assert.equal(parseCurl("curl http://example.com --data-urlencode 'user=a b'").request.body, 'user=a%20b')
})

test('parses empty header values and quote/escape forms', () => {
  const empty = parseCurl("curl -H 'X-Empty;' http://example.com")
  assert.deepEqual(empty.request.headers, [['X-Empty', '']])

  const quoted = parseCurl(String.raw`curl -H "X-Quote: \"hi\"" http://example.com`)
  assert.deepEqual(quoted.request.headers, [['X-Quote', '"hi"']])

  const ansi = parseCurl(String.raw`curl http://example.com -d $'line1\nline2'`)
  assert.equal(ansi.request.body, 'line1\nline2')

  // shell 的 'a'\''b' 拼接：相邻引号片段必须合并到同一个 token
  const spliced = parseCurl(String.raw`curl -H 'X-Weird: it'\''s' http://example.com`)
  assert.deepEqual(spliced.request.headers, [['X-Weird', "it's"]])
})

test('decodes escaped JSON in double quotes', () => {
  const result = parseCurl(String.raw`curl http://example.com -H 'Content-Type: application/json' -d "{\"a\":1}"`)
  assert.equal(result.request.body, '{"a":1}')
  assert.equal(result.request.bodyType, 'json')
  assert.equal(result.request.headers.length, 1)
})

test('appends -G data to an existing query string', () => {
  const result = parseCurl("curl -G 'http://example.com/search?page=2' -d 'a=1&b=2'")
  assert.equal(result.request.url, 'http://example.com/search?page=2&a=1&b=2')
  assert.equal(result.request.method, 'GET')
  assert.equal(result.request.body, null)
  assert.equal(result.request.bodyType, 'none')
  assert.deepEqual(result.request.headers, [])

  const emptyQuery = parseCurl("curl -G 'http://example.com/search?' -d 'a=1'")
  assert.equal(emptyQuery.request.url, 'http://example.com/search?a=1')
})

test('builds basic auth and keeps an explicit Authorization header', () => {
  const basic = parseCurl('curl -u user:pass http://example.com')
  assert.deepEqual(basic.request.headers, [['Authorization', 'Basic dXNlcjpwYXNz']])

  const explicit = parseCurl("curl -u user:pass -H 'Authorization: Bearer t' http://example.com")
  assert.deepEqual(explicit.request.headers, [['Authorization', 'Bearer t']])
})

test('marks multipart form fields and file uploads', () => {
  const result = parseCurl("curl -F 'name=value' -F 'file=@./x.txt' http://example.com/upload")
  const request = result.request

  assert.equal(request.method, 'POST')
  assert.equal(request.bodyType, 'multipart')
  assert.equal(request.body, null)
  assert.deepEqual(request.form, [
    { name: 'name', value: 'value', isFile: false },
    { name: 'file', value: './x.txt', isFile: true },
  ])
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /not read/)
})

test('maps -m, -k, -L and --compressed', () => {
  const result = parseCurl('curl -k -L --compressed -m 5 https://example.com')
  assert.equal(result.request.insecure, true)
  assert.equal(result.request.followRedirects, true)
  assert.equal(result.request.compressed, true)
  assert.equal(result.request.timeoutMs, 5000)
  assert.equal(result.request.headOnly, false)
})

test('rejects empty input, missing URLs and invalid URLs', () => {
  for (const input of ['', '   ', '\n\n']) {
    const result = parseCurl(input)
    assert.equal(result.ok, false)
    assert.match(result.error, /empty input/)
  }

  const missing = parseCurl('curl -X POST -H "a: b"')
  assert.equal(missing.ok, false)
  assert.match(missing.error, /URL/)

  const invalid = parseCurl("curl 'http://'")
  assert.equal(invalid.ok, false)
  assert.match(invalid.error, /invalid URL/)

  const unsupported = parseCurl("curl 'ftp://example.com/file'")
  assert.equal(unsupported.ok, false)
  assert.match(unsupported.error, /only http and https/)

  const notString = parseCurl(null)
  assert.equal(notString.ok, false)
})

test('warns about unknown options but keeps parsing', () => {
  const result = parseCurl('curl -Z --foo http://example.com/api')
  assert.equal(result.ok, true)
  assert.equal(result.request.url, 'http://example.com/api')
  assert.deepEqual(result.warnings, ['unknown option -Z ignored', 'unknown option --foo ignored'])
})

test('accepts --name=value and attached short values', () => {
  const longForm = parseCurl(String.raw`curl --request=post --header="X-Test: 1" http://example.com`)
  assert.equal(longForm.request.method, 'POST')
  assert.deepEqual(longForm.request.headers, [['X-Test', '1']])

  const attached = parseCurl('curl -XPOST -H"X-A: b" http://example.com')
  assert.equal(attached.request.method, 'POST')
  assert.deepEqual(attached.request.headers, [['X-A', 'b']])
})

test('handles bundled short flags', () => {
  const result = parseCurl('curl -sSkL https://example.com')
  assert.equal(result.request.insecure, true)
  assert.equal(result.request.followRedirects, true)
  assert.deepEqual(result.warnings, [])
})

test('keeps repeated headers in command-line order with original case', () => {
  const result = parseCurl("curl -H 'X-Tag: a' -H 'x-tag: b' -H 'X-Tag: c' http://example.com")
  assert.deepEqual(result.request.headers, [
    ['X-Tag', 'a'],
    ['x-tag', 'b'],
    ['X-Tag', 'c'],
  ])
})

test('--json adds JSON headers only when the user did not set them', () => {
  const plain = parseCurl(String.raw`curl --json '{"a":1}' http://example.com`)
  assert.equal(plain.request.body, '{"a":1}')
  assert.equal(plain.request.bodyType, 'json')
  assert.equal(plain.request.method, 'POST')
  assert.deepEqual(plain.request.headers, [
    ['Content-Type', 'application/json'],
    ['Accept', 'application/json'],
  ])

  const joined = parseCurl(String.raw`curl --json '{"a":1}' --json '{"b":2}' http://example.com`)
  assert.equal(joined.request.body, '{"a":1}&{"b":2}')

  const custom = parseCurl(String.raw`curl --json '{"a":1}' -H 'Content-Type: application/vnd.api+json' http://example.com`)
  assert.deepEqual(custom.request.headers, [
    ['Content-Type', 'application/vnd.api+json'],
    ['Accept', 'application/json'],
  ])
})

test('maps -A, -e and -b to headers', () => {
  const result = parseCurl("curl -A 'UA/1.0' -e 'http://ref' -b 'sid=1' http://example.com")
  assert.deepEqual(result.request.headers, [
    ['User-Agent', 'UA/1.0'],
    ['Referer', 'http://ref'],
    ['Cookie', 'sid=1'],
  ])
})

test('tolerates CRLF, ^ continuations and shell prompts', () => {
  const crlf = "curl -X POST 'http://example.com/api' \\\r\n  -H 'X-A: 1' \\\r\n  -d 'a=1'\r\n"
  const parsed = parseCurl(crlf)
  assert.equal(parsed.request.method, 'POST')
  assert.equal(parsed.request.body, 'a=1')
  assert.deepEqual(parsed.request.headers, [
    ['X-A', '1'],
    ['Content-Type', 'application/x-www-form-urlencoded'],
  ])

  const cmd = "curl ^\r\n  -H 'X-A: 1' ^\r\n  http://example.com"
  const cmdParsed = parseCurl(cmd)
  assert.equal(cmdParsed.ok, true)
  assert.equal(cmdParsed.request.url, 'http://example.com')
  assert.deepEqual(cmdParsed.request.headers, [['X-A', '1']])

  const continuedPrompt = "curl http://example.com \\\r\n> -H 'X-A: 1'"
  assert.deepEqual(parseCurl(continuedPrompt).request.headers, [['X-A', '1']])

  assert.equal(parseCurl('$ curl http://example.com').request.url, 'http://example.com')
  assert.equal(parseCurl('PS C:\\Users\\me> curl.exe http://example.com').request.url, 'http://example.com')
})

test('accepts a command without the curl prefix', () => {
  const result = parseCurl('http://example.com/api')
  assert.equal(result.request.url, 'http://example.com/api')
  assert.equal(result.request.method, 'GET')
})

test('reads the URL from --url and warns about extra arguments', () => {
  const result = parseCurl("curl --url 'http://example.com/api' http://ignored.example")
  assert.equal(result.request.url, 'http://example.com/api')
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /extra argument/)
})

test('-I sets HEAD but -X still wins', () => {
  const head = parseCurl('curl -I http://example.com')
  assert.equal(head.request.method, 'HEAD')
  assert.equal(head.request.headOnly, true)

  const overridden = parseCurl('curl -I -X POST http://example.com')
  assert.equal(overridden.request.method, 'POST')
  assert.equal(overridden.request.headOnly, true)
})

test('warns instead of reading @files', () => {
  const data = parseCurl('curl -d @payload.json http://example.com')
  assert.equal(data.request.body, '')
  assert.equal(data.warnings.length, 1)
  assert.match(data.warnings[0], /not read/)

  const form = parseCurl("curl -F 'upload=@./a.bin' http://example.com")
  assert.equal(form.request.form[0].isFile, true)
  assert.match(form.warnings[0], /not read/)

  const literal = parseCurl("curl --data-raw '@literal' http://example.com")
  assert.equal(literal.request.body, '@literal')
  assert.deepEqual(literal.warnings, [])
})

test('warns about -o and -T without failing', () => {
  const result = parseCurl('curl -o out.json -T upload.txt http://example.com')
  assert.equal(result.ok, true)
  assert.equal(result.request.url, 'http://example.com')
  assert.equal(result.warnings.length, 2)
})

test('honours an explicit non-form Content-Type', () => {
  const result = parseCurl("curl -d 'raw text' -H 'Content-Type: text/plain' http://example.com")
  assert.equal(result.request.bodyType, 'text')
  assert.deepEqual(result.request.headers, [['Content-Type', 'text/plain']])
})

test('rejects input over the length limit', () => {
  const result = parseCurl('curl http://example.com/' + 'a'.repeat(200_000))
  assert.equal(result.ok, false)
  assert.match(result.error, /too long/)
})

test('adds http:// when the scheme is missing', () => {
  const result = parseCurl('curl localhost:8080/api')
  assert.equal(result.request.url, 'http://localhost:8080/api')

  const get = parseCurl("curl -G localhost:8080/search -d 'a=1'")
  assert.equal(get.request.url, 'http://localhost:8080/search?a=1')
})

test('supports an empty value written as Name:', () => {
  const result = parseCurl("curl -H 'X-Bare:' -H 'X-Space: ' http://example.com")
  assert.deepEqual(result.request.headers, [
    ['X-Bare', ''],
    ['X-Space', ''],
  ])
})

test('--form-string keeps @ literal and -m 0 means zero timeout', () => {
  const form = parseCurl("curl --form-string 'note=@notafile' http://example.com")
  assert.deepEqual(form.request.form, [{ name: 'note', value: '@notafile', isFile: false }])
  assert.deepEqual(form.warnings, [])

  assert.equal(parseCurl('curl -m 0 http://example.com').request.timeoutMs, 0)
})
