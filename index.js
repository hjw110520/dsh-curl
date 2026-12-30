/**
 * dsh-curl — Host half.
 *
 * The page owns the editing experience; this half owns the two things a
 * browser cannot do on its own: parsing a shell curl command reliably, and
 * reaching an API that is not same-origin (no CORS preflight, no mixed
 * content, no browser cookie rules).
 *
 * Routes (exact paths on Connection's `/api` channel, authenticated owner
 * only):
 *   GET  /api/dsh-curl/state   plugin version and limits
 *   POST /api/dsh-curl/parse   { curl } → parsed request, nothing is sent
 *   POST /api/dsh-curl/send    { curl } → parsed request + response
 *
 * A profile without a browser connection still loads: the routes are simply
 * not mounted.
 * @module @local/dsh-curl
 */

import { parseCurl } from './lib/curl-parse.js'
import {
  DEFAULT_MAX_BYTES,
  MAX_BYTES_CEILING,
  MAX_TIMEOUT_MS,
  DEFAULT_TIMEOUT_MS,
  sendRequest,
} from './lib/curl-send.js'

export const name = 'dsh-curl'
export const version = '1.5.2'

/** HTTP prefix owned by this plugin. */
export const API_PREFIX = '/api/dsh-curl'

/** A pasted command longer than this is a mistake, not a request. */
const MAX_CURL_LENGTH = 200000

function errorMessage(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

function toInt(value, fallback, min, max) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

/** One place that turns a curl string into an answer; routes only frame it. */
async function dispatch(host, operation, params) {
  if (operation === 'state') {
    return {
      status: 200,
      body: {
        ok: true,
        name,
        version,
        timeoutMs: host.timeoutMs,
        maxResponseBytes: host.maxBytes,
        requestPrefix: API_PREFIX,
      },
    }
  }
  if (operation !== 'parse' && operation !== 'send') {
    return { status: 404, body: { ok: false, stage: 'route', error: `unknown operation ${operation}` } }
  }

  const curl = typeof params.curl === 'string' ? params.curl : ''
  if (curl.trim() === '') {
    return { status: 400, body: { ok: false, stage: 'parse', error: 'paste a curl command first' } }
  }
  if (curl.length > MAX_CURL_LENGTH) {
    return {
      status: 413,
      body: { ok: false, stage: 'parse', error: `the command is longer than ${MAX_CURL_LENGTH} characters` },
    }
  }

  const parsed = parseCurl(curl)
  if (parsed.ok !== true) {
    return { status: 400, body: { ok: false, stage: 'parse', error: parsed.error ?? 'the curl command could not be parsed' } }
  }
  if (operation === 'parse') {
    return { status: 200, body: { ok: true, request: parsed.request, warnings: parsed.warnings ?? [] } }
  }

  try {
    // A command's own `-m` beats the profile default; the profile still bounds
    // every request through sendRequest's clamp.
    const requestTimeout = typeof parsed.request.timeoutMs === 'number' && parsed.request.timeoutMs > 0
      ? parsed.request.timeoutMs
      : null
    const result = await sendRequest(parsed.request, {
      timeoutMs: requestTimeout ?? host.timeoutMs,
      maxBytes: host.maxBytes,
      warnings: [...(parsed.warnings ?? [])],
    })
    return {
      status: 200,
      body: {
        ok: true,
        request: parsed.request,
        response: result.response,
        warnings: result.warnings ?? [],
      },
    }
  } catch (error) {
    // A transport failure is a real answer for this tool: the page shows the
    // command it tried and why it did not arrive.
    return {
      status: 502,
      body: {
        ok: false,
        stage: 'network',
        error: errorMessage(error),
        request: parsed.request,
        warnings: parsed.warnings ?? [],
      },
    }
  }
}

async function paramsOfRequest(request) {
  const url = new URL(request.url)
  const params = {}
  for (const [key, value] of url.searchParams) params[key] = value
  if (request.method === 'POST') {
    const text = await request.text().catch(() => '')
    if (text !== '') {
      try {
        const body = JSON.parse(text)
        if (body !== null && typeof body === 'object' && !Array.isArray(body)) Object.assign(params, body)
      } catch {
        // A malformed body is reported by dispatch: it sees no curl text.
      }
    }
  }
  return params
}

const ROUTES = ['state', 'parse', 'send']

// ── plugin entry ─────────────────────────────────────────────────────────────

export function apply(ctx, config) {
  const host = {
    timeoutMs: toInt(config?.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS),
    maxBytes: toInt(config?.maxResponseBytes, DEFAULT_MAX_BYTES, 65536, MAX_BYTES_CEILING),
  }
  const disposers = []

  const handle = async request => {
    try {
      const url = new URL(request.url)
      const operation = url.pathname.startsWith(`${API_PREFIX}/`) ? url.pathname.slice(API_PREFIX.length + 1) : ''
      if (!ROUTES.includes(operation)) return jsonResponse({ ok: false, stage: 'route', error: 'route not found' }, 404)
      const params = await paramsOfRequest(request)
      const result = await dispatch(host, operation, params)
      return jsonResponse(result.body, result.status)
    } catch (error) {
      ctx.logger?.warn?.(`dsh-curl: request failed: ${errorMessage(error)}`)
      return jsonResponse({ ok: false, stage: 'route', error: errorMessage(error) }, 500)
    }
  }

  // Preferred transport: Connection's authenticated `/api` channel. The
  // framework admits the request (Host, Origin, credential) before the handler
  // runs, so the page never carries its own token.
  disposers.push(ctx.inject(['connection'], connectionCtx => connectionCtx.effect(() => {
    const connection = connectionCtx.get('connection')
    const fetchRoutes = connection?.fetch
    if (fetchRoutes === undefined || typeof fetchRoutes.register !== 'function') return () => {}
    const registered = []
    for (const operation of ROUTES) {
      registered.push(fetchRoutes.register({
        path: `${API_PREFIX}/${operation}`,
        methods: ['GET', 'POST', 'HEAD'],
        requestBody: 'buffered',
        fetch: handle,
      }))
    }
    return () => {
      for (const dispose of registered.reverse()) {
        try {
          Promise.resolve(dispose()).catch(() => {})
        } catch {
          // Disposal is best effort.
        }
      }
    }
  }, 'dsh-curl: authenticated fetch routes')))

  // Fallback transport for a profile whose Connection has no fetch channel:
  // plain loopback-only routes with the same behavior.
  disposers.push(ctx.inject(['webServer'], webCtx => webCtx.effect(() => {
    const connection = ctx.get('connection')
    if (connection?.fetch !== undefined && typeof connection.fetch.register === 'function') return () => {}
    const webServer = webCtx.get('webServer')
    if (webServer === undefined || typeof webServer.register !== 'function') return () => {}
    // DSH 0.2.2-rc.2 made WebServer routes authenticated by default. This
    // fallback is public on purpose: the handler below admits loopback
    // requests with a loopback Host only.
    return webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      auth: 'anonymous',
      handler: async (req, res) => {
        const send = (status, body) => {
          const payload = JSON.stringify(body)
          res.writeHead(status, {
            'content-type': 'application/json; charset=utf-8',
            'content-length': String(Buffer.byteLength(payload)),
            'cache-control': 'no-store',
          })
          res.end(payload)
        }
        try {
          const remote = req.socket?.remoteAddress
          const loopback = remote === '::1' || remote?.startsWith('127.') === true || remote?.startsWith('::ffff:127.') === true
          if (loopback !== true) {
            send(403, { ok: false, stage: 'route', error: 'the curl routes accept loopback requests only' })
            return
          }
          const hostHeader = String(req.headers.host ?? '')
          const authority = hostHeader.startsWith('localhost:') || hostHeader === 'localhost'
            || hostHeader.startsWith('127.0.0.1:') || hostHeader === '127.0.0.1'
            || hostHeader.startsWith('[::1]:') || hostHeader === '[::1]'
          if (authority !== true) {
            send(403, { ok: false, stage: 'route', error: 'the curl routes require a loopback Host' })
            return
          }
          const url = new URL(req.url ?? '/', 'http://localhost')
          const operation = url.pathname.startsWith(`${API_PREFIX}/`) ? url.pathname.slice(API_PREFIX.length + 1) : ''
          if (!ROUTES.includes(operation)) {
            send(404, { ok: false, stage: 'route', error: 'route not found' })
            return
          }
          const params = {}
          for (const [key, value] of url.searchParams) params[key] = value
          if (req.method === 'POST') {
            const chunks = []
            let total = 0
            for await (const chunk of req) {
              total += chunk.length
              if (total > MAX_CURL_LENGTH * 4) break
              chunks.push(chunk)
            }
            if (chunks.length > 0) {
              try {
                Object.assign(params, JSON.parse(Buffer.concat(chunks).toString('utf8')))
              } catch {
                // Query parameters are enough.
              }
            }
          }
          const result = await dispatch(host, operation, params)
          send(result.status, result.body)
        } catch (error) {
          send(500, { ok: false, stage: 'route', error: errorMessage(error) })
        }
      },
    })
  }, 'dsh-curl: loopback fallback routes')))

  ctx.logger?.info?.(`dsh-curl mounted (${API_PREFIX}; timeout ${host.timeoutMs} ms; max response ${host.maxBytes} bytes)`)

  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose()
      } catch {
        // Teardown continues.
      }
    }
  }
}
