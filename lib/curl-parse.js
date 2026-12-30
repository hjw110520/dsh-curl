/**
 * dsh-curl/lib/curl-parse — 把粘贴进来的 curl 命令解析成结构化请求。
 *
 * 为什么是纯函数：插件在“粘贴即预览”的交互里要立刻给出结果，所以这里
 * 不读文件、不发网络请求、也不执行任何命令。curl 里必须访问文件系统的
 * 参数（@file、-T、-o）只能降级成 warning，绝不能有副作用。
 *
 * 解析分三步：先规整续行与提示符，再切成 token（引号、转义在这一步展开），
 * 最后按 curl 的选项语义组装请求对象。
 *
 * @module dsh-curl/lib/curl-parse
 */

/** 输入上限：防止把整份日志粘进来拖垮渲染。 */
const MAX_INPUT_LENGTH = 200_000

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** 孤立代理项无法按 UTF-8 编码，替换成 U+FFFD，让 URL 编码不抛错。 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/**
 * 双引号内的转义表。契约要求支持 \" \\ \$ \n 等，所以这里把常见转义展开；
 * 未知转义保留反斜杠（例如 Windows 路径 C:\temp 里的 \t 才不会被吃掉）。
 */
const DOUBLE_QUOTE_ESCAPES = {
  '"': '"',
  '\\': '\\',
  '$': '$',
  '`': '`',
  "'": "'",
  n: '\n',
  r: '\r',
  t: '\t',
}

/** $'...' 的 ANSI-C 转义表。 */
const ANSI_C_ESCAPES = {
  a: '\u0007',
  b: '\b',
  e: '\u001b',
  E: '\u001b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
  '\\': '\\',
  "'": "'",
  '"': '"',
  '?': '?',
}

/** 需要取值的长选项，--name value 与 --name=value 两种写法都走这里。 */
const VALUE_OPTIONS = new Set([
  '--request',
  '--header',
  '--data',
  '--data-raw',
  '--data-binary',
  '--data-ascii',
  '--data-urlencode',
  '--json',
  '--form',
  '--form-string',
  '--user',
  '--user-agent',
  '--referer',
  '--cookie',
  '--max-time',
  '--url',
  '--output',
  '--upload-file',
])

/** 只置位、不取值的长选项；其中 --silent/--show-error/--verbose/--include 按契约静默忽略。 */
const FLAG_OPTIONS = new Set([
  '--compressed',
  '--insecure',
  '--location',
  '--get',
  '--head',
  '--silent',
  '--show-error',
  '--verbose',
  '--include',
])

/**
 * 短选项表。takesValue 决定是吃下一个 token（-X POST）还是把同一 token
 * 里剩下的字符当值（-XPOST），纯开关则继续解析后续字母（-sSk）。
 */
const SHORT_OPTIONS = {
  X: { takesValue: true, long: '--request' },
  H: { takesValue: true, long: '--header' },
  d: { takesValue: true, long: '--data' },
  F: { takesValue: true, long: '--form' },
  u: { takesValue: true, long: '--user' },
  A: { takesValue: true, long: '--user-agent' },
  e: { takesValue: true, long: '--referer' },
  b: { takesValue: true, long: '--cookie' },
  m: { takesValue: true, long: '--max-time' },
  o: { takesValue: true, long: '--output' },
  T: { takesValue: true, long: '--upload-file' },
  k: { takesValue: false, long: '--insecure' },
  L: { takesValue: false, long: '--location' },
  G: { takesValue: false, long: '--get' },
  I: { takesValue: false, long: '--head' },
  s: { takesValue: false, long: '--silent' },
  S: { takesValue: false, long: '--show-error' },
  v: { takesValue: false, long: '--verbose' },
  i: { takesValue: false, long: '--include' },
}

/**
 * @typedef {[string, string]} HeaderPair
 * @typedef {{ name: string, value: string, isFile: boolean }} FormField
 * @typedef {'json' | 'form' | 'multipart' | 'text' | 'none'} BodyType
 * @typedef {object} ParsedRequest
 * @property {string} method - 大写方法名。
 * @property {string} url - 绝对 http/https URL。
 * @property {HeaderPair[]} headers - 保持命令行顺序与大小写。
 * @property {string | null} body - 原始 body 文本；multipart 时为 null。
 * @property {BodyType} bodyType - body 的语义类型。
 * @property {FormField[] | null} form - 仅 -F/--form-string 时非 null。
 * @property {boolean} insecure - -k / --insecure。
 * @property {boolean} followRedirects - -L / --location。
 * @property {boolean} compressed - --compressed。
 * @property {number | null} timeoutMs - -m 的秒数换算成毫秒。
 * @property {boolean} headOnly - -I / --head。
 * @typedef {{ ok: true, request: ParsedRequest, warnings: string[] } | { ok: false, error: string }} ParseResult
 */

/**
 * 解析一条 curl 命令。纯函数：相同输入永远得到相同结果，且没有副作用。
 * @param {string} text - 粘贴进来的命令文本，可以带提示符、续行、引号。
 * @returns {ParseResult} 成功时带 request 与 warnings，失败时只带 error。
 */
export function parseCurl(text) {
  if (typeof text !== 'string') return { ok: false, error: 'input must be a string' }
  if (text.length > MAX_INPUT_LENGTH) {
    return { ok: false, error: `input too long: ${text.length} characters (limit ${MAX_INPUT_LENGTH})` }
  }

  const source = normalizeInput(text)
  if (source.trim() === '') return { ok: false, error: 'empty input: a curl command is required' }

  const tokenized = tokenize(source)
  const tokens = tokenized.tokens
  // curl 前缀可省；也兼容 curl.exe、/usr/bin/curl、C:\...\curl.exe 这类写法
  if (tokens.length > 0 && isCurlCommand(tokens[0])) tokens.shift()
  if (tokens.length === 0) return { ok: false, error: 'empty input: a curl command is required' }

  const state = createState(tokenized.warnings)
  parseArguments(tokens, state)
  return buildRequest(state)
}

/**
 * 规整输入：统一换行、吞掉续行、剥掉提示符。
 * 这些噪音都来自终端/聊天窗口的复制，留着会变成多余的 token（常被误当成 URL）。
 * @param {string} text - 原始输入。
 * @returns {string} 规整后的文本。
 */
function normalizeInput(text) {
  let source = text.replace(/\r\n?/g, '\n')

  // 反斜杠续行（bash/PowerShell 文档写法）与 cmd 的 ^ 续行。允许续行符前有尾随空白，
  // 因为从网页/聊天窗口复制时经常带行尾空格；续行符后 shell 自动补的 > >> PS> 提示符一并吃掉。
  source = source.replace(/\\(?:[ \t]*)\n[ \t]*(?:>>?|PS[^>\n]*>)?[ \t]*/g, '')
  source = source.replace(/\^(?:[ \t]*)\n[ \t]*(?:>>?|PS[^>\n]*>)?[ \t]*/g, '')

  // 输入最前面的提示符：$、>、>>、PS>、PS C:\Users\me>，可能连着出现好几层
  source = source.replace(/^[ \t]*(?:(?:PS[ \t][^>\n]*>|PS>|>>|>|\$)[ \t]+)+/, '')
  // PowerShell 的调用运算符：& curl ...
  source = source.replace(/^[ \t]*&(?=[ \t])[ \t]*/, '')
  return source
}

/**
 * 判断首个 token 是否就是 curl 命令本身。
 * @param {string} token - 第一个 token。
 * @returns {boolean} 是 curl 命令则为 true。
 */
function isCurlCommand(token) {
  // URL 也可能以 /curl 结尾（http://host/curl），不能把它当可执行文件吃掉
  if (token.includes('://')) return false
  return /^(?:.*[\\/])?curl(?:\.exe)?$/i.test(token)
}

/**
 * 把命令文本切成 token。引号与转义在这里展开，相邻的引号片段会合并进同一个 token
 * （shell 的 'a'\''b' 拼接依赖这一点）。
 * @param {string} text - 规整后的命令文本。
 * @returns {{ tokens: string[], warnings: string[] }} token 列表与引号问题。
 */
function tokenize(text) {
  const tokens = []
  const warnings = []
  let current = ''
  let started = false
  let i = 0

  while (i < text.length) {
    const ch = text[i]

    if (isWhitespace(ch)) {
      if (started) {
        tokens.push(current)
        current = ''
        started = false
      }
      i += 1
      continue
    }

    if (ch === "'") {
      const end = text.indexOf("'", i + 1)
      if (end < 0) {
        warnings.push('unterminated single quote: the rest of the input is taken literally')
        current += text.slice(i + 1)
        started = true
        i = text.length
      } else {
        current += text.slice(i + 1, end)
        started = true
        i = end + 1
      }
      continue
    }

    if (ch === '"') {
      const quoted = readDoubleQuoted(text, i + 1, warnings)
      current += quoted.value
      started = true
      i = quoted.next
      continue
    }

    if (ch === '$' && text[i + 1] === "'") {
      const quoted = readAnsiCQuoted(text, i + 2, warnings)
      current += quoted.value
      started = true
      i = quoted.next
      continue
    }

    if (ch === '$' && text[i + 1] === '"') {
      // $"..." 是本地化字符串，内容规则与双引号一致，跳过 $ 即可
      i += 1
      continue
    }

    if (ch === '\\') {
      const escaped = text[i + 1]
      if (escaped === undefined) {
        current += '\\'
        started = true
        i += 1
        continue
      }
      // 只把“保护空白/引号/反斜杠/$”当转义；其它情况原样保留，
      // 否则 C:\temp、C:\Users 这类 Windows 路径会被吃掉分隔符。
      if (isWhitespace(escaped) || escaped === "'" || escaped === '"' || escaped === '\\' || escaped === '$' || escaped === '`') {
        current += escaped
        i += 2
      } else {
        current += '\\'
        i += 1
      }
      started = true
      continue
    }

    current += ch
    started = true
    i += 1
  }

  if (started) tokens.push(current)
  return { tokens, warnings }
}

/**
 * @param {string} ch - 单个字符。
 * @returns {boolean} 是否是空白。
 */
function isWhitespace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v'
}

/**
 * 读取双引号字符串的内容（起始位置在开引号之后）。
 * @param {string} text - 命令文本。
 * @param {number} start - 内容起点。
 * @param {string[]} warnings - warning 收集器。
 * @returns {{ value: string, next: number }} 展开后的内容与下一个扫描位置。
 */
function readDoubleQuoted(text, start, warnings) {
  let value = ''
  let i = start

  while (i < text.length) {
    const ch = text[i]
    if (ch === '"') return { value, next: i + 1 }
    if (ch !== '\\') {
      value += ch
      i += 1
      continue
    }

    const escaped = text[i + 1]
    if (escaped === undefined) {
      value += '\\'
      i += 1
      continue
    }
    const decoded = DOUBLE_QUOTE_ESCAPES[escaped]
    if (decoded !== undefined) {
      value += decoded
      i += 2
      continue
    }
    // 未知转义原样保留：宁可多一个反斜杠，也不要把 Windows 路径改坏
    value += `\\${escaped}`
    i += 2
  }

  warnings.push('unterminated double quote: the rest of the input is taken literally')
  return { value, next: i }
}

/**
 * 读取 $'...' 的 ANSI-C 字符串内容（起始位置在 $' 之后）。
 * @param {string} text - 命令文本。
 * @param {number} start - 内容起点。
 * @param {string[]} warnings - warning 收集器。
 * @returns {{ value: string, next: number }} 展开后的内容与下一个扫描位置。
 */
function readAnsiCQuoted(text, start, warnings) {
  let value = ''
  let i = start

  while (i < text.length) {
    const ch = text[i]
    if (ch === "'") return { value, next: i + 1 }
    if (ch !== '\\') {
      value += ch
      i += 1
      continue
    }

    const escaped = text[i + 1]
    if (escaped === undefined) {
      value += '\\'
      i += 1
      continue
    }

    const simple = ANSI_C_ESCAPES[escaped]
    if (simple !== undefined) {
      value += simple
      i += 2
      continue
    }

    if (escaped === 'x' || escaped === 'u' || escaped === 'U') {
      const width = escaped === 'x' ? 2 : escaped === 'u' ? 4 : 8
      const tail = text.slice(i + 2, i + 2 + width)
      const match = tail.match(new RegExp(`^[0-9a-fA-F]{1,${width}}`))
      if (match) {
        const code = Number.parseInt(match[0], 16)
        if (code <= 0x10ffff) {
          value += String.fromCodePoint(code)
          i += 2 + match[0].length
          continue
        }
      }
      value += `\\${escaped}`
      i += 2
      continue
    }

    if (escaped >= '0' && escaped <= '7') {
      const digits = text.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? ''
      value += String.fromCharCode(Number.parseInt(digits, 8) & 0xff)
      i += 1 + digits.length
      continue
    }

    value += `\\${escaped}`
    i += 2
  }

  warnings.push("unterminated $'...' quoting: the rest of the input is taken literally")
  return { value, next: i }
}

/**
 * 初始化解析状态。
 * @param {string[]} tokenWarnings - tokenizer 产生的 warning。
 * @returns {object} 可变状态。
 */
function createState(tokenWarnings) {
  return {
    method: null,
    headers: [],
    dataParts: [],
    hasData: false,
    hasJson: false,
    forms: null,
    user: null,
    userAgent: null,
    referer: null,
    cookie: null,
    url: null,
    insecure: false,
    followRedirects: false,
    compressed: false,
    get: false,
    headOnly: false,
    timeoutMs: null,
    warnings: [...tokenWarnings],
    positionals: [],
  }
}

/**
 * 逐 token 消费参数。
 * @param {string[]} tokens - token 列表（已去掉 curl 前缀）。
 * @param {object} state - 解析状态。
 * @returns {void}
 */
function parseArguments(tokens, state) {
  let i = 0
  let endOfOptions = false

  while (i < tokens.length) {
    const token = tokens[i]

    if (endOfOptions) {
      state.positionals.push(token)
      i += 1
      continue
    }

    if (token === '--') {
      endOfOptions = true
      i += 1
      continue
    }

    if (token.startsWith('--')) {
      const eq = token.indexOf('=')
      const name = eq < 0 ? token : token.slice(0, eq)

      if (VALUE_OPTIONS.has(name)) {
        if (eq >= 0) {
          applyValueOption(state, name, token.slice(eq + 1))
          i += 1
          continue
        }
        if (i + 1 >= tokens.length) {
          state.warnings.push(`option ${name} expects a value, ignored`)
          i += 1
          continue
        }
        applyValueOption(state, name, tokens[i + 1])
        i += 2
        continue
      }

      if (FLAG_OPTIONS.has(name)) {
        if (eq >= 0) state.warnings.push(`option ${name} does not take a value; "${token.slice(eq + 1)}" ignored`)
        applyFlagOption(state, name)
        i += 1
        continue
      }

      state.warnings.push(`unknown option ${name} ignored`)
      i += 1
      continue
    }

    if (token.length > 1 && token.startsWith('-')) {
      i = parseShortToken(tokens, i, state)
      continue
    }

    state.positionals.push(token)
    i += 1
  }
}

/**
 * 解析一个短选项 token：支持 -X POST、-XPOST、-sSk 三种写法。
 * @param {string[]} tokens - token 列表。
 * @param {number} index - 当前 token 下标。
 * @param {object} state - 解析状态。
 * @returns {number} 下一个待处理的下标。
 */
function parseShortToken(tokens, index, state) {
  let rest = tokens[index].slice(1)

  while (rest.length > 0) {
    const letter = rest[0]
    const spec = SHORT_OPTIONS[letter]

    if (!spec) {
      state.warnings.push(`unknown option -${letter} ignored`)
      return index + 1
    }

    if (!spec.takesValue) {
      applyFlagOption(state, spec.long)
      rest = rest.slice(1)
      continue
    }

    if (rest.length > 1) {
      applyValueOption(state, spec.long, rest.slice(1))
      return index + 1
    }

    if (index + 1 >= tokens.length) {
      state.warnings.push(`option -${letter} expects a value, ignored`)
      return index + 1
    }

    applyValueOption(state, spec.long, tokens[index + 1])
    return index + 2
  }

  return index + 1
}

/**
 * 应用一个“需要取值”的选项。
 * @param {object} state - 解析状态。
 * @param {string} option - 长选项名，如 --header。
 * @param {string} value - 原始值。
 * @returns {void}
 */
function applyValueOption(state, option, value) {
  switch (option) {
    case '--request':
      state.method = value.trim().toUpperCase() || null
      break

    case '--header': {
      if (value.trim() === '') {
        state.warnings.push('empty --header value ignored')
        break
      }
      // @file 形式需要读文件，纯函数里只能跳过
      if (value.trim().startsWith('@')) {
        state.warnings.push(`header from file "${value.trim()}" is not read; the value was skipped`)
        break
      }
      state.headers.push(parseHeader(value))
      break
    }

    case '--data':
    case '--data-ascii':
    case '--data-binary':
      state.hasData = true
      addDataPart(state, value, option, true)
      break

    case '--data-raw':
      // --data-raw 是 curl 里唯一不解释 @ 的 data 选项
      state.hasData = true
      addDataPart(state, value, option, false)
      break

    case '--data-urlencode': {
      state.hasData = true
      const encoded = encodeDataUrlencode(value)
      if (encoded === null) {
        state.warnings.push(`--data-urlencode "${value}" needs a local file, which is not read; the value was skipped`)
      } else {
        state.dataParts.push(encoded)
      }
      break
    }

    case '--json':
      state.hasData = true
      state.hasJson = true
      addDataPart(state, value, option, true)
      break

    case '--form':
      addForm(state, value, false)
      break

    case '--form-string':
      addForm(state, value, true)
      break

    case '--user':
      state.user = value
      break

    case '--user-agent':
      state.userAgent = value
      break

    case '--referer':
      state.referer = value
      break

    case '--cookie':
      state.cookie = value
      break

    case '--max-time':
      state.timeoutMs = parseMaxTime(value, state.warnings)
      break

    case '--url':
      state.url = value
      break

    case '--output':
      state.warnings.push(`option --output "${value}" is ignored: this plugin never writes response files`)
      break

    case '--upload-file':
      state.warnings.push(`option --upload-file "${value}" is ignored: uploads are not supported`)
      break

    default:
      break
  }
}

/**
 * 应用一个只置位的选项。--silent 等只影响 curl 自己的输出，静默忽略。
 * @param {object} state - 解析状态。
 * @param {string} option - 长选项名。
 * @returns {void}
 */
function applyFlagOption(state, option) {
  switch (option) {
    case '--compressed':
      state.compressed = true
      break
    case '--insecure':
      state.insecure = true
      break
    case '--location':
      state.followRedirects = true
      break
    case '--get':
      state.get = true
      break
    case '--head':
      state.headOnly = true
      break
    default:
      break
  }
}

/**
 * 收集一个 data 片段（多个片段最后用 & 连接）。
 * @param {object} state - 解析状态。
 * @param {string} value - 原始值。
 * @param {string} option - 选项名，仅用于 warning。
 * @param {boolean} allowFile - 该选项是否会把 @ 解释成文件。
 * @returns {void}
 */
function addDataPart(state, value, option, allowFile) {
  if (allowFile && value.startsWith('@')) {
    state.warnings.push(`data from file "${value}" for ${option} is not read; the value was skipped`)
    return
  }
  state.dataParts.push(value)
}

/**
 * 按 curl 的 --data-urlencode 语法编码一个片段。
 * name=content → name + '=' + 编码(content)；=content → 编码(content)；裸 content → 整体编码。
 * @param {string} raw - 原始参数值。
 * @returns {string | null} 编码后的片段；需要读文件时返回 null。
 */
function encodeDataUrlencode(raw) {
  if (raw.startsWith('@')) return null

  if (raw.startsWith('=')) return encodeComponent(raw.slice(1))

  const eq = raw.indexOf('=')
  if (eq > 0) return `${raw.slice(0, eq)}=${encodeComponent(raw.slice(eq + 1))}`

  const at = raw.indexOf('@')
  if (at > 0) return null

  return encodeComponent(raw)
}

/**
 * 记录一个 -F / --form-string 字段。
 * @param {object} state - 解析状态。
 * @param {string} raw - 原始 name=value。
 * @param {boolean} literal - --form-string 时为 true，值不再解释 @/<。
 * @returns {void}
 */
function addForm(state, raw, literal) {
  if (state.forms === null) state.forms = []

  const eq = raw.indexOf('=')
  const rawName = eq < 0 ? raw : raw.slice(0, eq)
  const rawValue = eq < 0 ? '' : raw.slice(eq + 1)
  const name = normalizeFormName(rawName)

  if (!literal && (rawValue.startsWith('@') || rawValue.startsWith('<'))) {
    // @/< 表示上传本地文件；纯函数读不了，只标记 isFile 并给 warning
    const file = rawValue.slice(1)
    state.forms.push({ name, value: file, isFile: true })
    state.warnings.push(`form field "${name}" uploads local file "${file}", which is not read`)
    return
  }

  state.forms.push({ name, value: rawValue, isFile: false })
}

/**
 * 清理 multipart 字段名：去掉 curl 允许的引号和 ;type=... 修饰符。
 * @param {string} rawName - 原始字段名部分。
 * @returns {string} 清理后的字段名。
 */
function normalizeFormName(rawName) {
  let name = rawName.trim()
  if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1)
  const semi = name.indexOf(';')
  if (semi >= 0) name = name.slice(0, semi).trim()
  return name
}

/**
 * 解析一条 -H 头：Name: value、Name;（空值）以及无冒号的容错写法。
 * @param {string} raw - 原始头字符串。
 * @returns {HeaderPair} [名字, 值]，值已去掉两端空白。
 */
function parseHeader(raw) {
  const text = raw.trim()
  const colon = text.indexOf(':')
  if (colon >= 0) return [text.slice(0, colon).trim(), text.slice(colon + 1).trim()]
  // curl 用尾随分号表示“发送一个空值头”
  if (text.endsWith(';')) return [text.slice(0, -1).trim(), '']
  return [text, '']
}

/**
 * 把 --max-time 的秒数换算成毫秒。
 * @param {string} value - 原始值。
 * @param {string[]} warnings - warning 收集器。
 * @returns {number | null} 毫秒数，非法时返回 null。
 */
function parseMaxTime(value, warnings) {
  const seconds = Number.parseFloat(value.trim())
  if (!Number.isFinite(seconds) || seconds < 0) {
    warnings.push(`invalid --max-time value "${value}" ignored`)
    return null
  }
  return Math.round(seconds * 1000)
}

/**
 * 组装最终请求对象。
 * @param {object} state - 解析状态。
 * @returns {ParseResult} 解析结果。
 */
function buildRequest(state) {
  const headers = state.headers.map(([name, value]) => [name, value])
  const hasForm = state.forms !== null
  const warnings = state.warnings

  if (hasForm && state.hasData) {
    warnings.push('-d/--json data is ignored because -F/--form is used')
  }

  // 先把 body 算出来：-G 会把它搬到 URL 上，之后 body 就不存在了
  let body = null
  if (!hasForm && state.hasData) body = state.dataParts.join('&')

  let urlText = (state.url ?? state.positionals[0] ?? '').trim()
  if (urlText === '') return { ok: false, error: 'no URL found in the curl command' }

  // 多余的位置参数（例如 --url 后面又跟了一个 URL）只记 warning，不影响主请求
  const extras = state.url === null ? state.positionals.slice(1) : state.positionals
  for (const extra of extras) warnings.push(`extra argument "${extra}" ignored`)

  if (state.get && !hasForm) {
    if (body !== null && body !== '') urlText = appendQuery(urlText, body)
    body = null
  }

  // Content-Type 默认值只加在“真的要发 body”的场景：
  // -d 默认 form 类型（curl 行为），--json 补 json 的 Content-Type/Accept；
  // 用户自己写了同名头就完全不碰，保持“用户优先”。
  if (!hasForm && body !== null) {
    if (state.hasJson) {
      if (!hasHeader(headers, 'Content-Type')) headers.push(['Content-Type', 'application/json'])
      if (!hasHeader(headers, 'Accept')) headers.push(['Accept', 'application/json'])
    } else if (!hasHeader(headers, 'Content-Type')) {
      headers.push(['Content-Type', 'application/x-www-form-urlencoded'])
    }
  }

  let bodyType = 'none'
  if (hasForm) bodyType = 'multipart'
  else if (body !== null) bodyType = classifyBodyType(headers, state.hasJson)

  if (state.userAgent !== null && !hasHeader(headers, 'User-Agent')) {
    headers.push(['User-Agent', state.userAgent.trim()])
  }
  if (state.referer !== null && !hasHeader(headers, 'Referer')) {
    headers.push(['Referer', state.referer.trim()])
  }
  if (state.cookie !== null && !hasHeader(headers, 'Cookie')) {
    headers.push(['Cookie', state.cookie.trim()])
  }
  if (state.user !== null && !hasHeader(headers, 'Authorization')) {
    const hasSeparator = state.user.includes(':')
    if (!hasSeparator) warnings.push('--user value has no ":" separator; using an empty password')
    const credentials = hasSeparator ? state.user : `${state.user}:`
    headers.push(['Authorization', `Basic ${base64Utf8(credentials)}`])
  }

  // 方法优先级：-X 最优先，其次 -I，其次 -G 默认 GET，最后才按 body 推断 POST
  let method = 'GET'
  if (state.method !== null) method = state.method
  else if (state.headOnly) method = 'HEAD'
  else if (state.get) method = 'GET'
  else if (bodyType !== 'none') method = 'POST'

  const resolved = resolveUrl(urlText)
  if (!resolved.ok) return resolved

  return {
    ok: true,
    request: {
      method,
      url: resolved.url,
      headers,
      body,
      bodyType,
      form: state.forms,
      insecure: state.insecure,
      followRedirects: state.followRedirects,
      compressed: state.compressed,
      timeoutMs: state.timeoutMs,
      headOnly: state.headOnly,
    },
    warnings,
  }
}

/**
 * 按 Content-Type 推断 body 的语义类型；默认值已经补进 headers，所以这里能看到 form。
 * @param {HeaderPair[]} headers - 当前头列表。
 * @param {boolean} hasJson - 是否用过 --json。
 * @returns {BodyType} body 类型。
 */
function classifyBodyType(headers, hasJson) {
  if (hasJson) return 'json'
  const contentType = (findHeaderValue(headers, 'content-type') ?? '').toLowerCase()
  if (contentType.includes('json')) return 'json'
  if (contentType.includes('x-www-form-urlencoded')) return 'form'
  return 'text'
}

/**
 * 把 body 文本拼到 URL 的 query 上（-G）。
 * @param {string} urlText - 原始 URL。
 * @param {string} query - 已拼好的 query 文本。
 * @returns {string} 拼接后的 URL。
 */
function appendQuery(urlText, query) {
  if (query === '') return urlText

  const hashIndex = urlText.indexOf('#')
  const hash = hashIndex >= 0 ? urlText.slice(hashIndex) : ''
  const base = hashIndex >= 0 ? urlText.slice(0, hashIndex) : urlText

  if (!base.includes('?')) return `${base}?${query}${hash}`
  if (base.endsWith('?') || base.endsWith('&')) return `${base}${query}${hash}`
  return `${base}&${query}${hash}`
}

/**
 * 校验/补全 URL：缺 scheme 补 http://，只接受 http/https。
 * 返回值保留用户书写形态（只补 scheme），便于界面回显原命令。
 * @param {string} rawUrl - URL 文本。
 * @returns {{ ok: true, url: string } | { ok: false, error: string }} 校验结果。
 */
function resolveUrl(rawUrl) {
  const text = rawUrl.trim()
  let withScheme = text

  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text)) {
    withScheme = text.startsWith('//') ? `http:${text}` : `http://${text}`
  }

  let parsed
  try {
    parsed = new URL(withScheme)
  } catch {
    return { ok: false, error: `invalid URL: "${text}"` }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `unsupported URL protocol "${parsed.protocol}": only http and https are supported` }
  }

  return { ok: true, url: withScheme }
}

/**
 * @param {HeaderPair[]} headers - 头列表。
 * @param {string} name - 头名（大小写不敏感）。
 * @returns {boolean} 是否存在同名头。
 */
function hasHeader(headers, name) {
  const lower = name.toLowerCase()
  return headers.some(([existing]) => existing.toLowerCase() === lower)
}

/**
 * @param {HeaderPair[]} headers - 头列表。
 * @param {string} name - 头名（大小写不敏感）。
 * @returns {string | null} 第一个同名头的值。
 */
function findHeaderValue(headers, name) {
  const lower = name.toLowerCase()
  const found = headers.find(([existing]) => existing.toLowerCase() === lower)
  return found === undefined ? null : found[1]
}

/**
 * 对一段文本做 URL 编码，孤立代理项不会让函数抛错。
 * @param {string} text - 待编码文本。
 * @returns {string} 编码结果。
 */
function encodeComponent(text) {
  try {
    return encodeURIComponent(text)
  } catch {
    return encodeURIComponent(text.replace(LONE_SURROGATE, '\uFFFD'))
  }
}

/**
 * 计算 Basic 认证头所需的 base64（UTF-8）。自己实现是为了不依赖 Buffer，
 * 这样同一份纯函数在 Node 与浏览器侧都能跑。
 * @param {string} text - 待编码文本。
 * @returns {string} base64 文本。
 */
function base64Utf8(text) {
  const bytes = new TextEncoder().encode(text)
  let out = ''

  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = bytes[i + 1] ?? 0
    const b2 = bytes[i + 2] ?? 0

    out += BASE64_ALPHABET[b0 >> 2]
    out += BASE64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)]
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '='
    out += i + 2 < bytes.length ? BASE64_ALPHABET[b2 & 0x3f] : '='
  }

  return out
}
