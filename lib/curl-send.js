/**
 * dsh-curl — perform one parsed curl request and shape the answer for the page.
 *
 * Everything here is plain Node: no plugin context, no routes, so the same
 * function can be exercised from a script without a Harness running.
 *
 * The result is a JSON-safe record: the page never sees a Response object, a
 * stream, or a Buffer.
 * @module @local/dsh-curl/curl-send
 */

export const DEFAULT_TIMEOUT_MS = 30000
export const MAX_TIMEOUT_MS = 300000
// Real sheet-detail payloads run around 8.5 MB; leave room above that before
// truncation turns a valid JSON answer into an unparseable prefix.
export const DEFAULT_MAX_BYTES = 16 * 1024 * 1024
export const MAX_BYTES_CEILING = 32 * 1024 * 1024
/** Text handed to the page. Beyond this the payload is not worth a round trip. */
export const MAX_TEXT_BYTES = MAX_BYTES_CEILING

const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE'])

function clampInteger(value, fallback, min, max) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

function errorMessage(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

/** undici wraps the interesting part (ECONNREFUSED, ENOTFOUND, timed out) in `cause`. */
function describeFetchFailure(error) {
  const cause = error !== null && typeof error === 'object' ? error.cause : undefined
  const details = []
  const causeMessage = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  const code = cause !== null && typeof cause === 'object' && typeof cause.code === 'string' ? cause.code : ''
  if (causeMessage !== '') details.push(causeMessage)
  if (code !== '' && !causeMessage.includes(code)) details.push(code)
  const base = errorMessage(error)
  if (details.length === 0) return base
  return `${base}: ${details.join(' / ')}`
}

/** Build the outgoing headers, dropping ones fetch must own (multipart boundary). */
function headersOf(request) {
  const headers = new Headers()
  const list = Array.isArray(request.headers) ? request.headers : []
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length < 2) continue
    const name = String(entry[0] ?? '').trim()
    const value = String(entry[1] ?? '')
    if (name === '') continue
    headers.append(name, value)
  }
  return headers
}

/**
 * Turn the parsed request into a fetch body.
 * `-F` parts that name a local file are reported, never read: the page has no
 * business streaming this machine's files to a remote API.
 */
function bodyOf(request, headers, warnings) {
  if (request.bodyType === 'multipart' && Array.isArray(request.form)) {
    // fetch adds its own boundary: any Content-Type copied from the command line
    // would contradict the actual body.
    headers.delete('content-type')
    const form = new FormData()
    let appended = 0
    for (const part of request.form) {
      if (part === null || typeof part !== 'object') continue
      const name = typeof part.name === 'string' ? part.name : ''
      if (name === '') continue
      if (part.isFile === true) {
        warnings.push(`-F ${name}: reading a local file is not supported, that part was skipped`)
        continue
      }
      form.append(name, typeof part.value === 'string' ? part.value : String(part.value ?? ''))
      appended += 1
    }
    return appended === 0 ? null : form
  }
  if (typeof request.body === 'string' && request.body !== '') return request.body
  return null
}

/** Read at most `maxBytes` of the body, reporting how much the server sent. */
async function readCapped(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'))
  if (response.body === null) {
    return { bytes: new Uint8Array(0), received: 0, declared: Number.isFinite(declared) ? declared : 0, truncated: false }
  }
  const chunks = []
  let received = 0
  let kept = 0
  let truncated = false
  for await (const chunk of response.body) {
    const buffer = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk)
    received += buffer.length
    if (kept < maxBytes) {
      const room = maxBytes - kept
      const slice = buffer.length <= room ? buffer : buffer.subarray(0, room)
      chunks.push(slice)
      kept += slice.length
    }
    if (received > maxBytes) truncated = true
  }
  if (!truncated && kept < received) truncated = true
  const bytes = new Uint8Array(kept)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return { bytes, received, declared: Number.isFinite(declared) ? declared : received, truncated }
}

function decodeText(bytes, contentType) {
  const charset = /charset=([^;]+)/i.exec(contentType ?? '')?.[1]?.trim().replace(/^"|"$/g, '') ?? ''
  if (charset !== '' && charset.toLowerCase() !== 'utf-8' && charset.toLowerCase() !== 'utf8') {
    try {
      return new TextDecoder(charset, { fatal: false }).decode(bytes)
    } catch {
      // Unknown label: fall through to UTF-8, which never throws.
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

/**
 * Send one request described by `parseCurl`.
 *
 * Returns `{ response, warnings }`; a transport failure throws an Error whose
 * message already names the reason (DNS, refusal, timeout).
 */
export async function sendRequest(request, options = {}) {
  const warnings = Array.isArray(options.warnings) ? options.warnings : []
  const timeoutMs = clampInteger(
    options.timeoutMs ?? request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
    1000,
    MAX_TIMEOUT_MS,
  )
  const maxBytes = clampInteger(options.maxBytes, DEFAULT_MAX_BYTES, 1024, MAX_BYTES_CEILING)

  if (request.insecure === true) {
    // Node's fetch has no per-request switch for certificate verification, and
    // silently accepting a bad certificate would be worse than saying so.
    warnings.push('-k / --insecure is accepted but TLS certificates are still verified')
  }

  // `-X` wins over `-I` in curl, and parseCurl already resolved that conflict:
  // trust the method it produced instead of re-deriving it from the HEAD flag.
  const method = String(request.method ?? 'GET').toUpperCase()
  const headers = headersOf(request)
  if (request.compressed === true && !headers.has('accept-encoding')) headers.set('accept-encoding', 'gzip, deflate, br')
  const body = METHODS_WITHOUT_BODY.has(method) ? null : bodyOf(request, headers, warnings)

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  timer.unref?.()

  const started = performance.now()
  let response
  try {
    response = await fetch(request.url, {
      method,
      headers,
      body,
      signal: controller.signal,
      // Postman-style default: a debugging tool should land on the final resource.
      redirect: 'follow',
    })
  } catch (error) {
    if (timedOut) {
      const failure = new Error(`timeout after ${timeoutMs} ms`)
      failure.code = 'ETIMEDOUT'
      throw failure
    }
    throw new Error(describeFetchFailure(error))
  } finally {
    clearTimeout(timer)
  }

  const read = await readCapped(response, maxBytes).catch(error => ({
    bytes: new Uint8Array(0),
    received: 0,
    declared: 0,
    truncated: false,
    readError: errorMessage(error),
  }))
  const durationMs = Math.round((performance.now() - started) * 10) / 10

  const contentType = response.headers.get('content-type') ?? ''
  const fullText = decodeText(read.bytes, contentType)
  const text = fullText.length > MAX_TEXT_BYTES ? fullText.slice(0, MAX_TEXT_BYTES) : fullText
  const textTruncated = text.length < fullText.length

  let json
  let jsonError
  const trimmed = fullText.trim()
  const looksJson = /json/i.test(contentType) || trimmed.startsWith('{') || trimmed.startsWith('[')
  if (looksJson && trimmed !== '') {
    try {
      json = JSON.parse(trimmed)
    } catch (error) {
      jsonError = errorMessage(error)
    }
  }

  const headerRows = []
  for (const [name, value] of response.headers) headerRows.push([name, value])

  return {
    response: {
      status: response.status,
      statusText: response.statusText,
      ok: response.ok,
      url: response.url,
      redirected: response.redirected,
      durationMs,
      contentType,
      sizeBytes: read.received,
      declaredBytes: read.declared,
      limitBytes: maxBytes,
      truncated: read.truncated === true || textTruncated,
      truncatedReason: read.truncated === true ? 'byte-limit' : textTruncated ? 'text-limit' : null,
      headers: headerRows,
      body: text,
      hasJson: json !== undefined,
      ...(json === undefined ? {} : { json }),
      ...(jsonError === undefined ? {} : { jsonError }),
      ...(read.readError === undefined ? {} : { readError: read.readError }),
    },
    warnings,
  }
}
