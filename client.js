/**
 * dsh-curl — Client half.
 *
 * One global panel: a `sidebar.panellist` entry (the braces icon) and the
 * matching `main` keyed page. The page never talks to the target API itself —
 * it posts the pasted command to `/api/dsh-curl/*` and renders the answer, so
 * a LAN API without CORS headers behaves exactly as it does in a terminal.
 *
 * Plain browser JavaScript: no JSX, no imports beyond the module table.
 * Registered through `window.__ModuleLoader__.load` with the package name as id.
 */

// Everything below runs inside a function scope: the module loader may evaluate
// this same file twice in one page, and two top-level `const` declarations in a
// single script scope are a fatal SyntaxError.
;(function () {
const EN = {
  nav: 'curl console',
  title: 'curl console',
  subtitle: 'Paste a curl command, send it, read the JSON.',
  send: 'Send',
  sending: 'Sending…',
  shortcut: 'Ctrl+Enter',
  request: 'Request',
  response: 'Response',
  example: 'Example',
  format: 'Format',
  clear: 'Clear',
  method: 'Method',
  url: 'URL',
  headers: 'Headers',
  body: 'Body',
  noHeaders: 'No request headers',
  noBody: 'No request body',
  notes: 'Notes',
  idleTitle: 'Nothing sent yet',
  idleHint: 'Paste a curl command on the left, then press Send. The request runs in the Host process, so a LAN or non-CORS API answers as it does from a terminal.',
  parsing: 'Reading the command…',
  parseError: 'Could not read this command',
  emptyCommand: 'Paste a curl command first.',
  status: 'Status',
  json: 'JSON',
  raw: 'Raw',
  responseHeaders: 'Headers',
  noResponseHeaders: 'No response headers',
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Copy failed',
  copyRequest: 'Copy curl',
  copyResponse: 'Copy response',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  expand: 'Expand',
  collapse: 'Collapse',
  tooManyNodes: 'Only the first {count} rows are drawn — switch to Raw for the whole document.',
  rowsShown: '{count} rows',
  notJson: 'The response is not JSON — showing the raw text.',
  jsonBroken: 'This looks like JSON but does not parse: {message}. Showing the raw text.',
  truncatedJson: 'The response is larger than {limit} and was truncated, so it cannot be expanded as JSON.',
  rawClipped: 'Showing the first 200 KB.',
  showAll: 'Show all',
  history: 'History',
  historyEmpty: 'Sent commands appear here.',
  clearHistory: 'Clear history',
  confirmReplace: 'This replaces the command you are editing. Continue?',
  lastResult: 'Previous result',
  formFile: 'local file — skipped',
  modeRequest: 'Request',
  modeJson: 'JSON',
  jsonText: 'JSON text',
  jsonPlaceholder: 'Paste any JSON — a response copied from another tool, a log payload, a config file…',
  loadResponse: 'Load response',
  noJsonResponse: 'The last response has nothing to load',
  jsonEmpty: 'Paste JSON on the left to browse it as a tree.',
  jsonInvalid: 'Not valid JSON: {message}',
  searchPlaceholder: 'Search keys, values, or "key":"value"',
  searchNoMatch: 'no match',
  searchCount: '{current}/{total}',
  prevMatch: 'Previous match',
  nextMatch: 'Next match',
  clearSearch: 'Clear search',
  formatJson: 'Format',
  copyJson: 'Copy all JSON',
  jsonFields: '{count} fields',
  networkError: 'The request did not arrive',
  retry: 'Retry',
  truncated: 'Truncated — only the first part is shown.',
  keys: '{count} keys',
  items: '{count} items',
  emptyBody: '(empty body)',
  placeholder: "curl -X POST 'http://host/api/list' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Token: ...' \\\n  -d '{\"key\":\"value\"}'",
  justNow: 'just now',
  minutesAgo: '{count}m ago',
  hoursAgo: '{count}h ago',
  ms: '{count} ms',
  b: '{count} B',
  kb: '{count} KB',
  mb: '{count} MB',
}

const ZH = {
  nav: 'curl 调试台',
  title: 'curl 调试台',
  subtitle: '粘贴 curl 命令，发送，直接看返回的 JSON。',
  send: '发送',
  sending: '发送中…',
  shortcut: 'Ctrl+Enter',
  request: '请求',
  response: '响应',
  example: '示例',
  format: '整理格式',
  clear: '清空',
  method: '方法',
  url: '地址',
  headers: '请求头',
  body: '请求体',
  noHeaders: '没有请求头',
  noBody: '没有请求体',
  notes: '提示',
  idleTitle: '还没有发送',
  idleHint: '在左侧粘贴 curl 命令后点“发送”。请求由 Host 进程发出，所以局域网接口、没有 CORS 头的接口都能照终端的结果返回。',
  parsing: '正在解析命令…',
  parseError: '这条命令无法解析',
  emptyCommand: '请先粘贴 curl 命令。',
  status: '状态',
  json: 'JSON',
  raw: '原始',
  responseHeaders: '响应头',
  noResponseHeaders: '没有响应头',
  copy: '复制',
  copied: '已复制',
  copyFailed: '复制失败',
  copyRequest: '复制命令',
  copyResponse: '复制响应',
  expandAll: '展开全部',
  collapseAll: '全部折叠',
  expand: '展开',
  collapse: '折叠',
  tooManyNodes: '只绘制前 {count} 行，完整内容请切到“原始”。',
  rowsShown: '{count} 行',
  notJson: '响应不是 JSON，已改为原始文本显示。',
  jsonBroken: '看起来是 JSON 但解析失败：{message}，已显示原始文本。',
  truncatedJson: '响应超过 {limit} 已被截断，无法展开成 JSON。',
  rawClipped: '只显示前 200 KB。',
  showAll: '显示全部',
  history: '历史',
  historyEmpty: '发送过的命令会出现在这里。',
  clearHistory: '清空历史',
  confirmReplace: '当前正在编辑的命令会被替换，继续？',
  lastResult: '上次结果',
  formFile: '本地文件，已跳过',
  modeRequest: '请求',
  modeJson: 'JSON',
  jsonText: 'JSON 文本',
  jsonPlaceholder: '把任意 JSON 粘进来 —— 别的工具返回的、日志里的、配置文件里的都行…',
  loadResponse: '载入响应',
  noJsonResponse: '上一次响应里没有可载入的 JSON',
  jsonEmpty: '在左侧粘贴 JSON，右边按树展示。',
  jsonInvalid: 'JSON 解析失败：{message}',
  searchPlaceholder: '搜索字段名、值，或 "key":"value"',
  searchNoMatch: '无匹配',
  searchCount: '{current}/{total}',
  prevMatch: '上一处',
  nextMatch: '下一处',
  clearSearch: '清空搜索',
  formatJson: '格式化',
  copyJson: '复制全部 JSON',
  jsonFields: '{count} 个字段',
  networkError: '请求没有到达',
  retry: '重试',
  truncated: '内容过长，只显示了一部分。',
  keys: '{count} 个字段',
  items: '{count} 项',
  emptyBody: '（空内容）',
  placeholder: "curl -X POST 'http://host/api/list' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Token: ...' \\\n  -d '{\"key\":\"value\"}'",
  justNow: '刚刚',
  minutesAgo: '{count} 分钟前',
  hoursAgo: '{count} 小时前',
  ms: '{count} 毫秒',
  b: '{count} B',
  kb: '{count} KB',
  mb: '{count} MB',
}

const CSS = `
.dshcurl-root{position:relative;height:100%;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;--dshcurl-mono:ui-monospace,SFMono-Regular,"JetBrains Mono",Menlo,Consolas,"Courier New",monospace}
.dshcurl-root *{box-sizing:border-box}
.dshcurl-head{flex:0 0 auto;display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;padding:12px 20px 11px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dshcurl-glyph{display:flex;align-items:center;justify-content:center;width:22px;height:22px;flex:0 0 auto;color:var(--dsw-alias-brand-primary)}
.dshcurl-headings{min-width:0}
.dshcurl-title{font-size:15px;font-weight:600;letter-spacing:.01em;white-space:nowrap}
.dshcurl-sub{margin-top:1px;font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:52vw;font-family:var(--dshcurl-mono)}
.dshcurl-spacer{flex:1 1 auto;min-width:8px}
.dshcurl-kbd{align-self:center;font-size:10.5px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:4px;padding:1px 5px;white-space:nowrap}
.dshcurl-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.dshcurl-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dshcurl-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dshcurl-btn:disabled{opacity:.5;cursor:default}
.dshcurl-btn.is-primary{height:28px;padding:0 14px;background:var(--dsw-alias-brand-primary);border-color:transparent;color:var(--dsw-alias-bg-base);font-weight:600}
.dshcurl-btn.is-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);padding:0 7px}
.dshcurl-btn.is-ghost:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dshcurl-body{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:minmax(300px,40%) minmax(0,1fr)}
.dshcurl-pane{min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base)}
.dshcurl-pane.is-right{border-left:1px solid var(--dsw-alias-border-l1)}
.dshcurl-panehead{flex:0 0 auto;display:flex;align-items:center;flex-wrap:wrap;gap:5px 7px;min-height:36px;padding:5px 12px 5px 14px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dshcurl-panetitle{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.dshcurl-editorwrap{flex:1 1 auto;min-height:110px;display:flex;padding:11px 14px 9px}
.dshcurl-editor{flex:1 1 auto;width:100%;min-height:0;resize:none;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--dshcurl-mono);font-size:12px;line-height:1.65;outline:none;tab-size:2}
.dshcurl-editor::placeholder{color:var(--dsw-alias-label-secondary)}
.dshcurl-editor:focus{border-color:var(--dsw-alias-brand-primary)}
.dshcurl-preview{flex:0 1 auto;max-height:46%;overflow:auto;padding:9px 14px 12px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base)}
.dshcurl-kv{display:grid;grid-template-columns:74px minmax(0,1fr);gap:5px 10px;margin:0 0 8px;font-size:12px}
.dshcurl-kv dt{color:var(--dsw-alias-label-secondary)}
.dshcurl-kv dd{margin:0;min-width:0;word-break:break-all;font-family:var(--dshcurl-mono)}
.dshcurl-sect{margin-top:8px}
.dshcurl-secthd{display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dshcurl-count{font-weight:400;color:var(--dsw-alias-label-secondary);opacity:.8}
.dshcurl-headerrow{display:grid;grid-template-columns:minmax(90px,34%) minmax(0,1fr);gap:8px;padding:2px 0;font-family:var(--dshcurl-mono);font-size:11.5px;border-bottom:1px dashed color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent)}
.dshcurl-headerrow:last-child{border-bottom:0}
.dshcurl-headername{color:var(--dsw-alias-brand-primary);word-break:break-all}
.dshcurl-headervalue{color:var(--dsw-alias-label-primary);word-break:break-all;opacity:.92}
.dshcurl-code{margin:0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);font-family:var(--dshcurl-mono);font-size:11.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word}
.dshcurl-muted{color:var(--dsw-alias-label-secondary);font-size:12px}
.dshcurl-banner{display:flex;align-items:flex-start;gap:8px;padding:6px 10px;margin:0 0 8px;border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-state-warn-primary);border-radius:6px;background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary)}
.dshcurl-banner.is-error{border-left-color:var(--dsw-alias-state-error-primary)}
.dshcurl-banner-title{font-weight:600}
.dshcurl-banner.is-error .dshcurl-banner-title{color:var(--dsw-alias-state-error-primary)}
.dshcurl-banner-detail{margin-top:2px;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dshcurl-list{margin:0;padding:0;list-style:none}
.dshcurl-list li{padding:1px 0;font-size:12px;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dshcurl-list li::before{content:"·";margin-right:6px;opacity:.7}
.dshcurl-region{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;position:relative}
.dshcurl-status{display:inline-flex;align-items:center;height:21px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;font-family:var(--dshcurl-mono);font-size:11.5px;font-weight:700;letter-spacing:.01em}
.dshcurl-status.is-2xx{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 11%,transparent)}
.dshcurl-status.is-3xx{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent)}
.dshcurl-status.is-4xx{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent)}
.dshcurl-status.is-5xx{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.dshcurl-status.is-none{color:var(--dsw-alias-state-idle-primary)}
.dshcurl-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dshcurl-tabs{display:inline-flex;gap:1px;padding:2px;border-radius:7px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}
.dshcurl-tab{height:21px;padding:0 9px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap}
.dshcurl-tab:hover{color:var(--dsw-alias-label-primary)}
.dshcurl-tab.is-active{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-weight:600;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.dshcurl-scroll{flex:1 1 auto;min-height:0;overflow:auto;padding:10px 14px 18px}
.dshcurl-tree{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 4px 0;font-family:var(--dshcurl-mono);font-size:12px;line-height:1.55}
.dshcurl-tree-inner{position:relative;min-width:100%}
.dshcurl-jrow{position:absolute;left:0;right:0;height:20px;display:flex;align-items:center;gap:2px;padding:0 8px;border-radius:5px;overflow:hidden;line-height:20px}
.dshcurl-jrow.is-container{cursor:pointer}
.dshcurl-jrow:hover{background:var(--dsw-alias-bg-layer-1)}
.dshcurl-caret{flex:0 0 auto;width:13px;height:18px;display:flex;align-items:center;justify-content:center;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:9px;line-height:1;cursor:pointer}
.dshcurl-caret.is-hidden{cursor:default}
.dshcurl-jbody{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshcurl-jkey,.dshcurl-jindex,.dshcurl-jcolon,.dshcurl-jstr,.dshcurl-jnum,.dshcurl-jbool,.dshcurl-jnull,.dshcurl-jbrace,.dshcurl-jmeta,.dshcurl-hl{display:inline}
.dshcurl-jkey{color:var(--dsw-alias-brand-primary);font-weight:600;white-space:nowrap}
.dshcurl-jindex{color:var(--dsw-alias-label-secondary);font-size:11px;margin-right:1px;white-space:nowrap}
.dshcurl-jcolon{color:var(--dsw-alias-label-secondary);margin-right:4px}
.dshcurl-jstr{color:var(--dsw-alias-state-success-primary)}
.dshcurl-jnum{color:var(--dsw-alias-state-warn-primary)}
.dshcurl-jbool{color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-state-success-primary))}
.dshcurl-jnull{color:var(--dsw-alias-label-secondary);font-style:italic}
.dshcurl-jbrace{color:var(--dsw-alias-label-secondary);opacity:.85}
.dshcurl-jmeta{margin-left:6px;font-size:11px;color:var(--dsw-alias-label-secondary);opacity:.85}
.dshcurl-jcopy{flex:0 0 auto;height:18px;margin-left:4px;padding:0 5px;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:10.5px;cursor:pointer;opacity:0}
.dshcurl-jrow:hover .dshcurl-jcopy,.dshcurl-jrow:focus-within .dshcurl-jcopy{opacity:1}
.dshcurl-jcopy:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dshcurl-seg{display:inline-flex;gap:1px;padding:2px;border-radius:7px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}
.dshcurl-seg button{height:22px;padding:0 10px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.dshcurl-seg button:hover{color:var(--dsw-alias-label-primary)}
.dshcurl-seg button.is-active{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-weight:600;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.dshcurl-jsonview{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.dshcurl-findbar{flex:0 0 auto;display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dshcurl-find{display:inline-flex;align-items:center;gap:3px;height:25px;padding:0 4px 0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);min-width:170px;max-width:300px}
.dshcurl-find:focus-within{border-color:var(--dsw-alias-brand-primary)}
.dshcurl-find input{flex:1 1 auto;min-width:56px;height:20px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;outline:none}
.dshcurl-find input::placeholder{color:var(--dsw-alias-label-secondary)}
.dshcurl-find input::-webkit-search-cancel-button{display:none}
.dshcurl-find-count{font-size:10.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:0 0 auto}
.dshcurl-find-count.is-empty{color:var(--dsw-alias-state-warn-primary)}
.dshcurl-iconbtn{width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1;cursor:pointer}
.dshcurl-iconbtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dshcurl-iconbtn:disabled{opacity:.4;cursor:default}
.dshcurl-hl{display:inline;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 44%,transparent);color:inherit;border-radius:2px;padding:0 1px;white-space:inherit;word-break:normal;overflow-wrap:inherit;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.dshcurl-jrow.is-hit .dshcurl-jbody{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,transparent);border-radius:4px}
.dshcurl-jrow.is-current .dshcurl-jbody{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 17%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 50%,transparent);border-radius:4px}
.dshcurl-raw{margin:0;font-family:var(--dshcurl-mono);font-size:11.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary)}
.dshcurl-empty{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:24px;margin:16px;border:1px dashed var(--dsw-alias-border-l1);border-radius:10px;text-align:center;color:var(--dsw-alias-label-secondary)}
.dshcurl-empty-title{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:600}
.dshcurl-empty-hint{max-width:360px;font-size:12px;line-height:1.65}
.dshcurl-history{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 14px;border-top:1px solid var(--dsw-alias-border-l1);overflow-x:auto}
.dshcurl-historytitle{flex:0 0 auto;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.dshcurl-chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;height:23px;padding:0 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--dshcurl-mono);font-size:11px;cursor:pointer;max-width:340px;overflow:hidden;white-space:nowrap}
.dshcurl-chip:hover{background:var(--dsw-alias-bg-layer-2)}
.dshcurl-chip.is-error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent)}
.dshcurl-chip-method{font-weight:700;color:var(--dsw-alias-brand-primary);flex:0 0 auto}
.dshcurl-chip-path{overflow:hidden;text-overflow:ellipsis;opacity:.9}
.dshcurl-chip-code{flex:0 0 auto;font-variant-numeric:tabular-nums}
.dshcurl-chip-code.is-2xx{color:var(--dsw-alias-state-success-primary)}
.dshcurl-chip-code.is-4xx{color:var(--dsw-alias-state-warn-primary)}
.dshcurl-chip-code.is-5xx{color:var(--dsw-alias-state-error-primary)}
.dshcurl-dot{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-success-primary);flex:0 0 auto}
.dshcurl-dot.is-off{background:var(--dsw-alias-state-error-primary)}
.dshcurl-progress{position:absolute;left:0;top:0;height:2px;width:100%;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,transparent)}
.dshcurl-progress::after{content:"";position:absolute;left:-40%;top:0;height:100%;width:40%;background:var(--dsw-alias-brand-primary);animation:dshcurl-slide 1.1s ease-in-out infinite}
@keyframes dshcurl-slide{0%{left:-40%}100%{left:100%}}
.dshcurl-spin{width:11px;height:11px;border-radius:50%;border:2px solid color-mix(in srgb,var(--dsw-alias-label-secondary) 40%,transparent);border-top-color:var(--dsw-alias-label-primary);animation:dshcurl-spin .8s linear infinite}
@keyframes dshcurl-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.dshcurl-spin{animation-duration:2.4s}.dshcurl-progress::after{animation-duration:3s}}
.dshcurl-toast{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);padding:6px 12px;border-radius:8px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 8px 24px color-mix(in srgb,var(--dsw-alias-label-primary) 16%,transparent);font-size:12px;pointer-events:none;z-index:5}
@media (max-width:980px){
  .dshcurl-body{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(210px,44%) minmax(0,1fr)}
  .dshcurl-pane.is-right{border-left:0;border-top:1px solid var(--dsw-alias-border-l1)}
  .dshcurl-sub{max-width:34vw}
}
`

window.__ModuleLoader__.load({
  id: '@local/dsh-curl',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState, useCallback } = React
    const useSync = React.useSyncExternalStore

    const NS = 'dsh-curl'
    const PANEL_ID = 'curl'
    const API = '/api/dsh-curl'
    const DRAFT_KEY = 'dsh-curl.draft'
    const JSON_DRAFT_KEY = 'dsh-curl.json'
    const HISTORY_KEY = 'dsh-curl.history'
    const HISTORY_LIMIT = 20
/** Fixed row height: the tree is virtualized, so every row must match it. */
    const ROW_HEIGHT = 20
    /** Rows rendered above and below the viewport to keep scrolling smooth. */
    const ROW_OVERSCAN = 10
    /** Hard stop for a pathological expansion; 2 MB of JSON stays far below it. */
    const TREE_ROW_LIMIT = 200000
    /** Search commits after this pause, so typing never waits for a big walk. */
    const SEARCH_DELAY_MS = 160
    /**
     * Default expansion: every container with at most this many children opens
     * on load. Larger ones — big data arrays, wide maps — stay collapsed until
     * the user clicks them.
     */
    const AUTO_EXPAND_CHILD_LIMIT = 200
    /** A draft this large is not worth a localStorage quota failure. */
    const DRAFT_BYTES_LIMIT = 256 * 1024
    /** Raw text painted at once; a bigger body needs the explicit "show all". */
    const RAW_PREVIEW_BYTES = 200 * 1024
    /** Fallback label for an older Host that does not report its byte limit. */
    const DEFAULT_RESPONSE_LIMIT_BYTES = 16 * 1024 * 1024
    const PARSE_DELAY_MS = 300

    const EXAMPLE = "curl -X POST 'https://api.example.com/v1/items' \\\n"
      + "  -H 'Content-Type: application/json' \\\n"
      + "  -H 'X-Client: demo' \\\n"
      + "  -d '{\"name\":\"demo\"}'"

    // ── small utilities ─────────────────────────────────────────────────────

    function fill(text, params) {
      if (typeof text !== 'string') return ''
      if (params === undefined) return text
      return text.replace(/\{(\w+)\}/g, (match, key) => (params[key] === undefined ? match : String(params[key])))
    }

    function errorMessage(error) {
      return error instanceof Error ? error.message : String(error)
    }

    function readStorage(key, fallback) {
      try {
        const value = window.localStorage.getItem(key)
        return value === null ? fallback : value
      } catch {
        return fallback
      }
    }

    function writeStorage(key, value) {
      try {
        window.localStorage.setItem(key, value)
      } catch {
        // A full or disabled storage only costs the draft.
      }
    }

    /** Large documents are not persisted: the quota failure would be silent. */
    function persistText(key, text) {
      if (typeof text !== 'string' || text.length > DRAFT_BYTES_LIMIT) return
      writeStorage(key, text)
    }

    function formatBytes(bytes) {
      const value = typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : 0
      if (value < 1024) return fill(translate('b'), { count: value })
      if (value < 1024 * 1024) return fill(translate('kb'), { count: (value / 1024).toFixed(1) })
      return fill(translate('mb'), { count: (value / (1024 * 1024)).toFixed(2) })
    }

    function formatDuration(ms) {
      const value = typeof ms === 'number' && Number.isFinite(ms) ? ms : 0
      if (value < 1000) return fill(translate('ms'), { count: Math.round(value) })
      return `${(value / 1000).toFixed(2)} s`
    }

    /** "just now" / "12m ago" for a history chip's tooltip. */
    function formatAgo(timestamp) {
      const at = typeof timestamp === 'number' ? timestamp : Date.now()
      const delta = Math.max(0, Date.now() - at)
      if (delta < 60000) return translate('justNow')
      if (delta < 3600000) return fill(translate('minutesAgo'), { count: Math.floor(delta / 60000) })
      return fill(translate('hoursAgo'), { count: Math.floor(delta / 3600000) })
    }

    /** Quote a value for a single-quoted shell argument. */
    function shellQuote(value) {
      return `'${String(value).replace(/'/g, "'\\''")}'`
    }

    /** Rebuild the command as one flag per line, the shape people read. */
    function formatCurl(request) {
      if (request === null || typeof request !== 'object') return ''
      const lines = [`curl -X ${request.method} ${shellQuote(request.url)}`]
      for (const entry of Array.isArray(request.headers) ? request.headers : []) {
        if (!Array.isArray(entry)) continue
        lines.push(`  -H ${shellQuote(`${entry[0]}: ${entry[1]}`)}`)
      }
      // File parts lost their source path in the parser (it refuses to read the
      // local file), so only text fields can be written back faithfully.
      for (const part of Array.isArray(request.form) ? request.form : []) {
        if (part === null || typeof part !== 'object' || part.isFile === true) continue
        lines.push(`  -F ${shellQuote(`${part.name}=${part.value}`)}`)
      }
      if (typeof request.body === 'string' && request.body !== '') lines.push(`  -d ${shellQuote(request.body)}`)
      return lines.join(' \\\n')
    }

    function truncateJsonString(value) {
      const quoted = JSON.stringify(value)
      if (typeof quoted !== 'string') return ''
      return quoted.length <= 320 ? quoted : `${quoted.slice(0, 316)}…"`
    }

    function prettyBody(value) {
      if (typeof value !== 'string' || value === '') return ''
      try {
        return JSON.stringify(JSON.parse(value), null, 2)
      } catch {
        return value
      }
    }

    // ── JSON search ─────────────────────────────────────────────────────────

    /** The text a search compares against: strings bare, everything else as written. */
    function scalarText(value) {
      if (typeof value === 'string') return value
      if (value === null) return 'null'
      if (typeof value === 'object') return ''
      return String(value)
    }

    /**
     * Match a query against every field name, scalar value, and key/value pair.
     *
     * Besides plain key and value searches, a query that contains a colon is
     * also tested against the fragment the row would print — `"envAtmosUnit":"hPa"`,
     * `"envAtmosUnit": "hPa"`, `envAtmosUnit:hPa` or `envAtmosUnit: hPa` — with
     * whitespace after the colon ignored. `pairs` holds the paths that matched
     * only as a pair; those rows highlight their whole key and value.
     *
     * Returns the matched paths in tree order (the order the rows appear in),
     * plus the ancestors that must be open for each match to be visible, so a
     * collapsed tree still shows its hits.
     */
    function searchJson(value, rawQuery) {
      const query = typeof rawQuery === 'string' ? rawQuery.trim().replace(/：/g, ':').toLowerCase() : ''
      const matches = new Set()
      const pairs = new Set()
      const ancestors = new Set()
      const order = []
      const result = { matches, pairs, ancestors, order, count: 0 }
      if (query === '') return result

      const hit = text => text.toLowerCase().includes(query)
      const pairQuery = query.includes(':')
      const pairNeedle = pairQuery ? query.replace(/:\s+/g, ':') : ''
      const walk = (node, key, path, trail, arrayItem) => {
        if (trail.length > 400) return
        const named = arrayItem !== true && key !== ''
        const isObject = node !== null && typeof node === 'object'
        const matched = named && (hit(key) || hit(JSON.stringify(key)))
        if (!isObject) {
          const raw = scalarText(node)
          let valueHit = hit(raw) || (typeof node === 'string' && hit(JSON.stringify(node)))
          let pairHit = false
          // Only a query carrying a colon can describe a key/value pair; plain
          // words keep matching just the key or the value.
          if (pairQuery && named && !matched && !valueHit) {
            const keyLower = key.toLowerCase()
            const quotedKey = JSON.stringify(key).toLowerCase()
            const rawLower = raw.toLowerCase()
            const jsonLower = JSON.stringify(node).toLowerCase()
            pairHit = quotedKey.length > 0 && (
              `${quotedKey}:${jsonLower}`.includes(pairNeedle) ||
              `${quotedKey}:${rawLower}`.includes(pairNeedle) ||
              `${keyLower}:${jsonLower}`.includes(pairNeedle) ||
              `${keyLower}:${rawLower}`.includes(pairNeedle)
            )
          }
          if (!matched && !valueHit && !pairHit) return
          matches.add(path)
          order.push(path)
          if (pairHit) pairs.add(path)
          for (const ancestor of trail) ancestors.add(ancestor)
          return
        }
        if (matched) {
          matches.add(path)
          order.push(path)
          for (const ancestor of trail) ancestors.add(ancestor)
        }
        const entries = Array.isArray(node)
          ? node.map((item, index) => [String(index), item])
          : Object.entries(node)
        const nextTrail = [...trail, path]
        for (const [childKey, childValue] of entries) {
          walk(childValue, childKey, `${path}/${childKey}`, nextTrail, Array.isArray(node))
        }
      }
      walk(value, '', '$', [], false)
      result.count = order.length
      return result
    }

    /**
     * Wrap every occurrence of `query` in a highlight span, case-insensitively.
     * `whole` is set for a key/value pair hit: when the needle spans key and
     * value it sits in neither text on its own, so the whole text is marked.
     */
    function highlightPieces(text, query, keyPrefix, whole) {
      const value = typeof text === 'string' ? text : String(text ?? '')
      const needle = typeof query === 'string' ? query.trim() : ''
      if (value === '') return value
      if (whole === true && (needle === '' || !value.toLowerCase().includes(needle.toLowerCase()))) {
        return h('span', { key: `${keyPrefix}-whole`, className: 'dshcurl-hl' }, value)
      }
      if (needle === '') return value
      const lower = value.toLowerCase()
      const needleLower = needle.toLowerCase()
      const pieces = []
      let index = 0
      let key = 0
      while (index <= value.length) {
        const found = lower.indexOf(needleLower, index)
        if (found === -1 || key > 200) {
          pieces.push(value.slice(index))
          break
        }
        if (found > index) pieces.push(value.slice(index, found))
        // A plain inline span of our own: a bare <mark> picks up whatever the
        // host stylesheet says about mark, which turned inline text into blocks.
        pieces.push(h('span', { key: `${keyPrefix}-${key}`, className: 'dshcurl-hl' }, value.slice(found, found + needle.length)))
        key += 1
        index = found + needle.length
      }
      return pieces
    }

    // ── store ───────────────────────────────────────────────────────────────

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        get() {
          return state
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        set(patch) {
          state = { ...state, ...patch }
          for (const listener of [...listeners]) listener()
        },
      }
    }

    /**
     * Start empty, like a fresh Postman tab: the first thing the user does is
     * paste the command they actually care about. The Example button fills in a
     * real request for anyone who wants to try the flow first.
     */
    function readDraft() {
      const saved = readStorage(DRAFT_KEY, null)
      return saved === null ? '' : saved
    }

    /** The standalone JSON tab keeps its own draft; it is unrelated to curl. */
    function readJsonDraft() {
      return readStorage(JSON_DRAFT_KEY, '')
    }

    function readHistory() {
      const raw = readStorage(HISTORY_KEY, '')
      if (raw === '') return []
      try {
        const parsed = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        return parsed
          .filter(item => item !== null && typeof item === 'object' && typeof item.text === 'string' && item.text !== '')
          .slice(0, HISTORY_LIMIT)
          .map(item => ({
            text: item.text,
            at: typeof item.at === 'number' ? item.at : Date.now(),
            method: typeof item.method === 'string' ? item.method : '',
            url: typeof item.url === 'string' ? item.url : '',
            status: typeof item.status === 'number' ? item.status : null,
            ok: item.ok === true,
          }))
      } catch {
        return []
      }
    }

    const store = createStore({
      text: readDraft(),
      parse: { phase: 'idle', request: null, warnings: [], error: '' },
      send: { phase: 'idle', response: null, request: null, warnings: [], error: '', stage: '' },
      view: 'json',
      // null = expand by defaultExpanded(value): everything except containers
      // with more than AUTO_EXPAND_CHILD_LIMIT children. A Set holds the user's
      // own expansion once they start toggling.
      expanded: null,
      rawFull: false,
      mode: 'request',
      json: { text: readJsonDraft(), value: null, error: '' },
      jsonExpanded: null,
      jsonFind: { query: '', cursor: 0 },
      responseFind: { query: '', cursor: 0 },
      history: readHistory(),
      toast: null,
    })

    let toastTimer
    function showToast(text) {
      store.set({ toast: text })
      if (toastTimer !== undefined) clearTimeout(toastTimer)
      toastTimer = setTimeout(() => store.set({ toast: null }), 1600)
    }

    /** Bound in `apply`, so helpers outside the component can localize. */
    let translate = key => key

    function saveText(text) {
      store.set({ text })
      persistText(DRAFT_KEY, text)
    }

    function pushHistory(entry) {
      const next = [entry, ...store.get().history.filter(item => item.text !== entry.text)].slice(0, HISTORY_LIMIT)
      store.set({ history: next })
      writeStorage(HISTORY_KEY, JSON.stringify(next))
    }

    // ── host calls ──────────────────────────────────────────────────────────

    async function postJson(operation, payload) {
      const response = await fetch(`${API}/${operation}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const text = await response.text()
      if (text === '') throw new Error(`HTTP ${response.status}`)
      try {
        return JSON.parse(text)
      } catch {
        throw new Error(text.slice(0, 240))
      }
    }

    function setParse(patch) {
      store.set({ parse: { ...store.get().parse, ...patch } })
    }

    let parseToken = 0
    async function parseNow(text) {
      if (text.trim() === '') {
        store.set({ parse: { phase: 'idle', request: null, warnings: [], error: '' } })
        return
      }
      const token = ++parseToken
      setParse({ phase: 'pending' })
      try {
        const body = await postJson('parse', { curl: text })
        if (token !== parseToken) return
        if (body !== null && body.ok === true && body.request) {
          setParse({ phase: 'ok', request: body.request, warnings: body.warnings ?? [], error: '' })
        } else {
          setParse({
            phase: 'error',
            request: null,
            warnings: [],
            error: typeof body?.error === 'string' ? body.error : 'unexpected answer',
          })
        }
      } catch (error) {
        if (token !== parseToken) return
        setParse({ phase: 'error', request: null, warnings: [], error: errorMessage(error) })
      }
    }

    /**
     * Default expansion for a freshly loaded document: walk the whole value and
     * mark every object/array with at most AUTO_EXPAND_CHILD_LIMIT children as
     * open. Larger containers stay closed until clicked.
     *
     * The walk also descends into large containers, so a small container inside
     * a big one is already open the moment that big one is expanded — clicking
     * the big node reveals its data instead of a wall of collapsed rows. The
     * path budget keeps a pathological document from ballooning memory.
     */
    function defaultExpanded(value) {
      const expanded = new Set()
      if (value === null || typeof value !== 'object') return expanded
      const walk = (node, path) => {
        if (node === null || typeof node !== 'object' || expanded.size >= TREE_ROW_LIMIT) return
        const isArray = Array.isArray(node)
        const keys = isArray ? null : Object.keys(node)
        const count = isArray ? node.length : keys.length
        if (count <= AUTO_EXPAND_CHILD_LIMIT) expanded.add(path)
        if (isArray) {
          for (let index = 0; index < node.length; index += 1) {
            const child = node[index]
            if (child !== null && typeof child === 'object') walk(child, `${path}/${index}`)
          }
        } else {
          for (const key of keys) {
            const child = node[key]
            if (child !== null && typeof child === 'object') walk(child, `${path}/${key}`)
          }
        }
      }
      walk(value, '$')
      return expanded
    }

    async function sendNow(text) {
      if (text.trim() === '') {
        showToast(translate('emptyCommand'))
        return
      }
      const startedAt = Date.now()
      const previous = store.get().send
      store.set({
        send: {
          phase: 'pending',
          response: previous.response,
          request: previous.request,
          warnings: previous.warnings,
          error: '',
          stage: '',
        },
      })
      try {
        const body = await postJson('send', { curl: text })
        if (body !== null && body.ok === true && body.response !== null && typeof body.response === 'object') {
          const response = body.response
          store.set({
            send: {
              phase: 'ok',
              response,
              request: body.request ?? null,
              warnings: Array.isArray(body.warnings) ? body.warnings : [],
              error: '',
              stage: '',
            },
            parse: body.request ? { phase: 'ok', request: body.request, warnings: Array.isArray(body.warnings) ? body.warnings : [], error: '' } : store.get().parse,
            view: response.hasJson === true ? 'json' : 'raw',
            // null = "use the default expansion for this document"
            expanded: null,
            rawFull: false,
          })
          pushHistory({
            text,
            at: startedAt,
            method: typeof body.request?.method === 'string' ? body.request.method : '',
            url: typeof body.request?.url === 'string' ? body.request.url : '',
            status: typeof response.status === 'number' ? response.status : null,
            ok: response.ok === true,
          })
          return
        }
        store.set({
          send: {
            phase: 'error',
            // Keep the previous answer on screen: "change one value and send
            // again" is the main loop of a debugging tool.
            response: previous.response,
            request: body?.request ?? null,
            warnings: Array.isArray(body?.warnings) ? body.warnings : [],
            error: typeof body?.error === 'string' ? body.error : 'unexpected answer',
            stage: typeof body?.stage === 'string' ? body.stage : 'network',
          },
        })
        pushHistory({
          text,
          at: startedAt,
          method: typeof body?.request?.method === 'string' ? body.request.method : '',
          url: typeof body?.request?.url === 'string' ? body.request.url : '',
          status: null,
          ok: false,
        })
      } catch (error) {
        store.set({
          send: {
            phase: 'error',
            response: previous.response,
            request: null,
            warnings: [],
            error: errorMessage(error),
            stage: 'transport',
          },
        })
      }
    }

    function copyText(value, okLabel, failLabel) {
      const text = typeof value === 'string' ? value : String(value ?? '')
      const fallback = () => {
        try {
          const area = document.createElement('textarea')
          area.value = text
          area.setAttribute('readonly', '')
          area.style.position = 'fixed'
          area.style.left = '-9999px'
          document.body.appendChild(area)
          area.select()
          const done = document.execCommand('copy')
          document.body.removeChild(area)
          showToast(done ? okLabel : failLabel)
        } catch {
          showToast(failLabel)
        }
      }
      if (navigator.clipboard === undefined || typeof navigator.clipboard.writeText !== 'function') {
        fallback()
        return
      }
      navigator.clipboard.writeText(text).then(
        () => showToast(okLabel),
        () => fallback(),
      )
    }

    // ── JSON tree ───────────────────────────────────────────────────────────

    function treeRows(value, expanded, limit) {
      const cap = typeof limit === 'number' && limit > 0 ? limit : TREE_ROW_LIMIT
      const rows = []
      let overflow = false
      // `arrayItem` keeps a list element's position out of the key style: an
      // index is not a field name, and quoting it reads like a string key.
      const walk = (node, key, path, depth, arrayItem) => {
        if (depth > 400) {
          overflow = true
          return
        }
        if (rows.length >= cap) {
          overflow = true
          return
        }
        const isObject = node !== null && typeof node === 'object'
        if (!isObject) {
          rows.push({ kind: 'leaf', key, path, depth, arrayItem, value: node })
          return
        }
        const isArray = Array.isArray(node)
        const entries = isArray ? node.map((item, index) => [String(index), item]) : Object.entries(node)
        const open = expanded.has(path)
        rows.push({ kind: 'open', key, path, depth, arrayItem, isArray, size: entries.length, open })
        if (!open) return
        for (const [childKey, childValue] of entries) walk(childValue, childKey, `${path}/${childKey}`, depth + 1, isArray)
        if (rows.length < cap) rows.push({ kind: 'close', path, depth, isArray })
        else overflow = true
      }
      walk(value, '', '$', 0, false)
      if (overflow) rows.push({ kind: 'more', key: '', path: '$…', depth: 0, arrayItem: false })
      return { rows, overflow }
    }

    function allContainerPaths(value, limit) {
      const paths = new Set(['$'])
      const walk = (node, path) => {
        if (paths.size >= limit) return
        if (node === null || typeof node !== 'object') return
        const entries = Array.isArray(node) ? node.map((item, index) => [String(index), item]) : Object.entries(node)
        for (const [key, child] of entries) {
          const childPath = `${path}/${key}`
          if (child !== null && typeof child === 'object') {
            paths.add(childPath)
            walk(child, childPath)
          }
        }
      }
      walk(value, '$')
      return paths
    }

    function scalarNode(value, query, whole) {
      if (typeof value === 'string') {
        return h('span', { className: 'dshcurl-jstr', title: value.length > 200 ? value : undefined },
          highlightPieces(truncateJsonString(value), query, 'v', whole))
      }
      if (typeof value === 'number') return h('span', { className: 'dshcurl-jnum' }, highlightPieces(String(value), query, 'v', whole))
      if (typeof value === 'boolean') return h('span', { className: 'dshcurl-jbool' }, highlightPieces(String(value), query, 'v', whole))
      if (value === null) return h('span', { className: 'dshcurl-jnull' }, highlightPieces('null', query, 'v', whole))
      return h('span', { className: 'dshcurl-jstr' }, String(value))
    }

    /** A field name is quoted; a list position is not. */
    function keyNode(row, query, whole) {
      if (row.key === '') return null
      if (row.arrayItem === true) return h('span', { className: 'dshcurl-jindex' }, row.key)
      return h('span', { className: 'dshcurl-jkey' }, highlightPieces(JSON.stringify(row.key), query, 'k', whole))
    }

    function JsonRow(props) {
      const { row, t, onToggle, onCopy, query, hit, current, top, pair } = props
      const indent = { paddingLeft: `${8 + row.depth * 14}px`, top: `${top}px` }
      const classes = ['dshcurl-jrow']
      if (row.kind === 'open') classes.push('is-container')
      if (hit === true) classes.push('is-hit')
      if (current === true) classes.push('is-current')
      const className = classes.join(' ')
      if (row.kind === 'leaf') {
        return h('div', { className, style: indent },
          h('span', { className: 'dshcurl-caret is-hidden', 'aria-hidden': true }),
          h('span', { className: 'dshcurl-jbody' },
            keyNode(row, query, pair === true),
            row.key === '' ? null : h('span', { className: 'dshcurl-jcolon' }, ':'),
            scalarNode(row.value, query, pair === true)),
          h('button', {
            type: 'button',
            className: 'dshcurl-jcopy',
            title: t('copy'),
            onClick: event => {
              event.stopPropagation()
              // A string copies bare, so it can be pasted into a header or a URL.
              onCopy(typeof row.value === 'string' ? row.value : JSON.stringify(row.value))
            },
          }, t('copy')))
      }
      if (row.kind === 'close' || row.kind === 'more') {
        return h('div', { className, style: indent },
          h('span', { className: 'dshcurl-caret is-hidden', 'aria-hidden': true }),
          h('span', { className: 'dshcurl-jbrace' }, row.kind === 'more' ? '…' : row.isArray ? ']' : '}'))
      }
      const label = row.isArray
        ? fill(t('items'), { count: row.size })
        : fill(t('keys'), { count: row.size })
      const open = row.open
      return h('div', {
        className,
        style: indent,
        role: 'treeitem',
        tabIndex: 0,
        'aria-expanded': open,
        title: open ? t('collapse') : t('expand'),
        onClick: () => onToggle(row.path),
        onKeyDown: event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onToggle(row.path)
          }
        },
      },
        h('button', {
          type: 'button',
          className: 'dshcurl-caret',
          tabIndex: -1,
          'aria-hidden': true,
          onClick: event => {
            event.stopPropagation()
            onToggle(row.path)
          },
        }, open ? '▾' : '▸'),
        h('span', { className: 'dshcurl-jbody' },
          keyNode(row, query, pair === true),
          row.key === '' ? null : h('span', { className: 'dshcurl-jcolon' }, ':'),
          h('span', { className: 'dshcurl-jbrace' }, row.isArray
            ? (open ? '[' : row.size === 0 ? '[ ]' : '[ … ]')
            : (open ? '{' : row.size === 0 ? '{ }' : '{ … }')),
          open || row.size === 0 ? null : h('span', { className: 'dshcurl-jmeta' }, label)))
    }

    // ── subviews ────────────────────────────────────────────────────────────

    function PanelIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      return h('svg', {
        viewBox: '0 0 36 36',
        width: size,
        height: size,
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block' },
      },
      h('path', { d: 'M13 8C10.6 8 10.6 12.4 9.6 14C9.1 14.8 8.5 15 7.6 15C8.5 15 9.1 15.2 9.6 16C10.6 17.6 10.6 22 13 22', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M23 8C25.4 8 25.4 12.4 26.4 14C26.9 14.8 27.5 15 28.4 15C27.5 15 26.9 15.2 26.4 16C25.4 17.6 25.4 22 23 22', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M15.4 15H20.6', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }),
      h('path', { d: 'M18.8 12.8L21 15L18.8 17.2', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function BraceMark() {
      return h('svg', { viewBox: '0 0 36 36', width: 22, height: 22, fill: 'none', 'aria-hidden': true, style: { display: 'block' } },
        h('path', { d: 'M13 8C10.6 8 10.6 12.4 9.6 14C9.1 14.8 8.5 15 7.6 15C8.5 15 9.1 15.2 9.6 16C10.6 17.6 10.6 22 13 22', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M23 8C25.4 8 25.4 12.4 26.4 14C26.9 14.8 27.5 15 28.4 15C27.5 15 26.9 15.2 26.4 16C25.4 17.6 25.4 22 23 22', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M15 15H21', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }),
        h('path', { d: 'M18.6 12.6L21 15L18.6 17.4', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function statusClass(status) {
      if (typeof status !== 'number') return 'is-none'
      if (status >= 500) return 'is-5xx'
      if (status >= 400) return 'is-4xx'
      if (status >= 300) return 'is-3xx'
      if (status >= 200) return 'is-2xx'
      return 'is-none'
    }

    function StatusPill(props) {
      const { status, statusText } = props
      const suffix = typeof statusText === 'string' && statusText !== '' ? statusText : status >= 400 ? 'Error' : 'OK'
      return h('span', { className: `dshcurl-status ${statusClass(status)}` }, `${status} ${suffix}`)
    }

    function HeaderRows(props) {
      const { headers, emptyLabel } = props
      const rows = Array.isArray(headers) ? headers : []
      if (rows.length === 0) return h('div', { className: 'dshcurl-muted' }, emptyLabel)
      return h('div', null, rows.map((entry, index) => h('div', {
        className: 'dshcurl-headerrow',
        key: `${String(entry?.[0])}-${index}`,
      },
      h('span', { className: 'dshcurl-headername' }, String(entry?.[0] ?? '')),
      h('span', { className: 'dshcurl-headervalue' }, String(entry?.[1] ?? '')))))
    }

    function parsedSummary(parse) {
      if (parse.phase !== 'ok' || parse.request === null) return null
      return `${parse.request.method} ${parse.request.url}`
    }

    /** One short line describing a JSON document's shape. */
    function jsonSummary(value) {
      if (value === null || value === undefined) return ''
      if (Array.isArray(value)) return fill(translate('items'), { count: value.length })
      if (typeof value === 'object') return fill(translate('jsonFields'), { count: Object.keys(value).length })
      return typeof value
    }

    function ParsedPreview(props) {
      const { t, parse } = props
      if (parse.phase === 'idle') {
        return h('div', { className: 'dshcurl-muted' }, t('emptyCommand'))
      }
      if (parse.phase === 'pending' && parse.request === null) {
        return h('div', { className: 'dshcurl-muted' }, h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, h('span', { className: 'dshcurl-spin' }), t('parsing')))
      }
      if (parse.phase === 'error') {
        return h('div', { className: 'dshcurl-banner is-error' },
          h('div', null,
            h('div', { className: 'dshcurl-banner-title' }, t('parseError')),
            h('div', { className: 'dshcurl-banner-detail' }, parse.error)))
      }
      const request = parse.request
      if (request === null) return h('div', { className: 'dshcurl-muted' }, t('emptyCommand'))
      const headers = Array.isArray(request.headers) ? request.headers : []
      const form = Array.isArray(request.form) ? request.form : []
      const isMultipart = request.bodyType === 'multipart' && form.length > 0
      const body = prettyBody(request.body)
      return h('div', null,
        h('dl', { className: 'dshcurl-kv' },
          h('dt', null, t('method')),
          h('dd', null, request.method),
          h('dt', null, t('url')),
          h('dd', null, request.url)),
        h('div', { className: 'dshcurl-sect' },
          h('div', { className: 'dshcurl-secthd' }, `${t('headers')} `, h('span', { className: 'dshcurl-count' }, headers.length)),
          h('div', null, headers.length === 0
            ? h('div', { className: 'dshcurl-muted' }, t('noHeaders'))
            : headers.map((entry, index) => h('div', { className: 'dshcurl-headerrow', key: `h-${index}` },
              h('span', { className: 'dshcurl-headername' }, String(entry?.[0] ?? '')),
              h('span', { className: 'dshcurl-headervalue' }, String(entry?.[1] ?? '')))))),
        isMultipart
          ? h('div', { className: 'dshcurl-sect' },
            h('div', { className: 'dshcurl-secthd' }, `${t('body')} `, h('span', { className: 'dshcurl-count' }, form.length)),
            form.map((part, index) => h('div', { className: 'dshcurl-headerrow', key: `f-${index}` },
              h('span', { className: 'dshcurl-headername' }, String(part?.name ?? '')),
              h('span', { className: 'dshcurl-headervalue' }, part?.isFile === true ? t('formFile') : String(part?.value ?? '')))))
          : h('div', { className: 'dshcurl-sect' },
            h('div', { className: 'dshcurl-secthd' }, `${t('body')} `, h('span', { className: 'dshcurl-count' }, body === '' ? 0 : request.body.length)),
            body === '' ? h('div', { className: 'dshcurl-muted' }, t('noBody')) : h('pre', { className: 'dshcurl-code' }, body)),
        Array.isArray(parse.warnings) && parse.warnings.length > 0
          ? h('div', { className: 'dshcurl-sect' },
            h('div', { className: 'dshcurl-secthd' }, t('notes')),
            h('ul', { className: 'dshcurl-list' }, parse.warnings.map((warning, index) => h('li', { key: `w-${index}` }, String(warning)))))
          : null)
    }

    function SearchBar(props) {
      const { t, query, count, current, onChange, onPrev, onNext } = props
      // The visible input is local: a 2 MB walk must never run between keystrokes.
      const [draft, setDraft] = useState(query)
      const timer = useRef(undefined)

      useEffect(() => {
        setDraft(query)
      }, [query])

      useEffect(() => () => {
        if (timer.current !== undefined) clearTimeout(timer.current)
      }, [])

      const schedule = next => {
        if (timer.current !== undefined) clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          timer.current = undefined
          onChange(next)
        }, SEARCH_DELAY_MS)
      }

      const flush = () => {
        if (timer.current === undefined) return false
        clearTimeout(timer.current)
        timer.current = undefined
        onChange(draft)
        return true
      }

      return h('div', { className: 'dshcurl-find' },
        h('input', {
          type: 'search',
          value: draft,
          placeholder: t('searchPlaceholder'),
          'aria-label': t('search'),
          onChange: event => {
            const next = event.target.value
            setDraft(next)
            schedule(next)
          },
          onKeyDown: event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              // The first Enter commits what is typed; later presses step hits.
              if (flush()) return
              if (event.shiftKey) onPrev()
              else onNext()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              if (timer.current !== undefined) clearTimeout(timer.current)
              timer.current = undefined
              setDraft('')
              onChange('')
            }
          },
        }),
        query.trim() === ''
          ? null
          : h('span', { className: `dshcurl-find-count${count === 0 ? ' is-empty' : ''}` },
            count === 0 ? t('searchNoMatch') : fill(t('searchCount'), { current: current + 1, total: count })),
        h('button', {
          type: 'button',
          className: 'dshcurl-iconbtn',
          title: t('prevMatch'),
          disabled: count === 0,
          onClick: onPrev,
        }, '↑'),
        h('button', {
          type: 'button',
          className: 'dshcurl-iconbtn',
          title: t('nextMatch'),
          disabled: count === 0,
          onClick: onNext,
        }, '↓'),
        query === ''
          ? null
          : h('button', {
            type: 'button',
            className: 'dshcurl-iconbtn',
            title: t('clearSearch'),
            onClick: () => onChange(''),
          }, '×'))
    }

    /**
     * One JSON tree: search box, expand controls and the rows themselves.
     * Search matches are highlighted, and every ancestor of a match is opened so
     * a hit inside a collapsed object is still visible.
     */
    function JsonViewer(props) {
      const { t, value, find, onFind, onCursor, expanded, onToggle, onExpandAll, onCollapseAll, onCopyAll, emptyTitle, emptyHint } = props
      const search = useMemo(() => searchJson(value, find.query), [value, find.query])
      const total = search.order.length
      const cursor = total === 0 ? 0 : Math.min(find.cursor, total - 1)
      // No explicit toggle yet → the document's default expansion.
      const baseExpanded = useMemo(() => expanded ?? defaultExpanded(value), [expanded, value])
      // The user's own expansion plus whatever the hits need to be visible.
      const effective = useMemo(() => {
        if (search.ancestors.size === 0) return baseExpanded
        const next = new Set(baseExpanded)
        for (const path of search.ancestors) next.add(path)
        return next
      }, [baseExpanded, search])
      const built = useMemo(() => treeRows(value, effective, TREE_ROW_LIMIT), [value, effective])
      const copy = useCallback(text => copyText(text, t('copied'), t('copyFailed')), [t])

      // ── virtualization ────────────────────────────────────────────────────
      // The row list can hold a six-figure number of entries for a 2 MB file;
      // only the window around the scroll position is turned into elements.
      const viewportRef = useRef(null)
      const [scrollTop, setScrollTop] = useState(0)
      const [viewportHeight, setViewportHeight] = useState(600)

      useEffect(() => {
        const node = viewportRef.current
        if (node === null || node === undefined) return undefined
        const measure = () => setViewportHeight(node.clientHeight > 0 ? node.clientHeight : 600)
        measure()
        if (typeof ResizeObserver !== 'function') {
          return undefined
        }
        const observer = new ResizeObserver(measure)
        observer.observe(node)
        return () => observer.disconnect()
      }, [])

      const rowCount = built.rows.length
      const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - ROW_OVERSCAN)
      const last = Math.min(rowCount, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + ROW_OVERSCAN)
      const visible = built.rows.slice(first, last)

      // Bring the current hit into view by index: the row may not be mounted.
      useEffect(() => {
        if (total === 0) return
        const index = built.rows.findIndex(row => row.path === search.order[cursor] && row.kind !== 'close' && row.kind !== 'more')
        const node = viewportRef.current
        if (index < 0 || node === null || node === undefined) return
        const top = index * ROW_HEIGHT
        const height = node.clientHeight > 0 ? node.clientHeight : viewportHeight
        if (top < node.scrollTop || top + ROW_HEIGHT > node.scrollTop + height) {
          node.scrollTop = Math.max(0, top - ROW_HEIGHT * 4)
          setScrollTop(node.scrollTop)
        }
      }, [cursor, total, search, built, viewportHeight])

      if (value === null || value === undefined) {
        return h('div', { className: 'dshcurl-empty' },
          h('div', { className: 'dshcurl-empty-title' }, emptyTitle),
          h('div', { className: 'dshcurl-empty-hint' }, emptyHint))
      }

      return h('div', { className: 'dshcurl-jsonview' },
        h('div', { className: 'dshcurl-findbar' },
          h(SearchBar, {
            t,
            query: find.query,
            count: total,
            current: cursor,
            onChange: onFind,
            onPrev: () => {
              if (total === 0) return
              onCursor((cursor - 1 + total) % total)
            },
            onNext: () => {
              if (total === 0) return
              onCursor((cursor + 1) % total)
            },
          }),
          h('span', { className: 'dshcurl-spacer' }),
          h('span', { className: 'dshcurl-meta' }, fill(t('rowsShown'), { count: rowCount })),
          onCopyAll === undefined
            ? null
            : h('button', {
              type: 'button',
              className: 'dshcurl-btn is-ghost',
              title: t('copyJson'),
              onClick: onCopyAll,
            }, t('copyJson')),
          h('button', { type: 'button', className: 'dshcurl-btn is-ghost', onClick: onExpandAll }, t('expandAll')),
          h('button', { type: 'button', className: 'dshcurl-btn is-ghost', onClick: onCollapseAll }, t('collapseAll'))),
        h('div', {
          className: 'dshcurl-tree',
          role: 'tree',
          'aria-label': t('json'),
          ref: viewportRef,
          onScroll: event => setScrollTop(event.currentTarget.scrollTop),
        },
        built.overflow ? h('div', { className: 'dshcurl-banner' }, fill(t('tooManyNodes'), { count: TREE_ROW_LIMIT })) : null,
        h('div', { className: 'dshcurl-tree-inner', style: { height: `${rowCount * ROW_HEIGHT}px` } },
          visible.map((row, offset) => {
            const index = first + offset
            // A closing bracket carries the container's path; only the row that
            // actually shows the key may be marked or scrolled to.
            const navigable = row.kind !== 'close' && row.kind !== 'more'
            return h(JsonRow, {
              key: `${index}-${row.path}`,
              row,
              t,
              top: index * ROW_HEIGHT,
              onToggle,
              onCopy: copy,
              query: find.query,
              hit: navigable && search.matches.has(row.path),
              current: navigable && total > 0 && row.path === search.order[cursor],
              pair: navigable && search.pairs.has(row.path),
            })
          }))))
    }

    function ResponseView(props) {
      const { t, send, view, onView, expanded, onToggle, onExpandAll, onCollapseAll, find, onFind, onCursor } = props
      const response = send.response
      const pending = send.phase === 'pending'
      const failed = send.phase === 'error'

      const tabs = response === null ? null : h('div', { className: 'dshcurl-tabs', role: 'tablist' },
        ['json', 'raw', 'headers'].map(id => h('button', {
          key: id,
          type: 'button',
          role: 'tab',
          'aria-selected': view === id,
          className: `dshcurl-tab${view === id ? ' is-active' : ''}`,
          onClick: () => onView(id),
          disabled: id === 'json' && response.hasJson !== true,
        }, id === 'json' ? t('json') : id === 'raw' ? t('raw') : t('responseHeaders'))))

      let content = null
      if (view === 'headers' && response !== null) {
        content = h('div', { className: 'dshcurl-scroll' }, h(HeaderRows, { headers: response.headers, emptyLabel: t('noResponseHeaders') }))
      } else if (view === 'raw' && response !== null) {
        const text = typeof response.body === 'string' ? response.body : ''
        const clipped = text.length > RAW_PREVIEW_BYTES && store.get().rawFull !== true
        content = h('div', { className: 'dshcurl-scroll' },
          clipped ? h('div', { className: 'dshcurl-banner' }, t('rawClipped')) : null,
          h('pre', { className: 'dshcurl-raw' }, text === '' ? t('emptyBody') : clipped ? text.slice(0, RAW_PREVIEW_BYTES) : text),
          clipped
            ? h('button', { type: 'button', className: 'dshcurl-btn', onClick: () => store.set({ rawFull: true }) }, t('showAll'))
            : null)
      } else if (response !== null && response.hasJson === true) {
        const fullJsonText = typeof response.body === 'string' && response.body !== ''
          ? response.body
          : JSON.stringify(response.json, null, 2)
        content = h(JsonViewer, {
          t,
          value: response.json,
          find,
          onFind,
          onCursor,
          expanded,
          onToggle,
          onExpandAll,
          onCollapseAll,
          onCopyAll: () => copyText(fullJsonText, t('copied'), t('copyFailed')),
          emptyTitle: t('idleTitle'),
          emptyHint: t('idleHint'),
        })
      } else if (response !== null) {
        // Say WHY there is no tree: a broken body, a truncated one, or simply
        // not JSON are three different stories.
        const reason = response.truncated === true
          ? fill(t('truncatedJson'), {
            limit: formatBytes(typeof response.limitBytes === 'number' ? response.limitBytes : DEFAULT_RESPONSE_LIMIT_BYTES),
          })
          : typeof response.jsonError === 'string' && response.jsonError !== ''
            ? fill(t('jsonBroken'), { message: response.jsonError })
            : t('notJson')
        content = h('div', { className: 'dshcurl-scroll' },
          h('div', { className: 'dshcurl-banner' }, reason),
          h('pre', { className: 'dshcurl-raw' }, response.body === '' ? t('emptyBody') : response.body))
      }

      return h('section', { className: 'dshcurl-pane is-right' },
        h('div', { className: 'dshcurl-panehead' },
          h('span', { className: 'dshcurl-panetitle' }, t('response')),
          failed && response !== null ? h('span', { className: 'dshcurl-meta' }, t('lastResult')) : null,
          response === null ? null : h(StatusPill, { status: response.status, statusText: response.statusText }),
          response === null ? null : h('span', { className: 'dshcurl-meta' }, `${formatDuration(response.durationMs)} · ${formatBytes(response.sizeBytes)}`),
          h('span', { className: 'dshcurl-spacer' }),
          response !== null
            ? h('button', {
              type: 'button',
              className: 'dshcurl-btn is-ghost',
              title: t('copyResponse'),
              onClick: () => copyText(response.body, t('copied'), t('copyFailed')),
            }, t('copyResponse'))
            : null,
          tabs),
        h('div', { className: 'dshcurl-region' },
          pending ? h('div', { className: 'dshcurl-progress', 'aria-hidden': true }) : null,
          failed
            ? h('div', { style: { padding: '10px 14px 0' } },
              h('div', { className: 'dshcurl-banner is-error' },
                h('div', null,
                  h('div', { className: 'dshcurl-banner-title' }, send.stage === 'parse' ? t('parseError') : t('networkError')),
                  h('div', { className: 'dshcurl-banner-detail' }, send.error),
                  h('div', { style: { marginTop: '6px' } },
                    h('button', { type: 'button', className: 'dshcurl-btn', onClick: () => { void sendNow(store.get().text) } }, t('retry'))))))
            : null,
          response === null && !failed
            ? h('div', { className: 'dshcurl-empty' },
              pending ? h('span', { className: 'dshcurl-spin' }) : null,
              h('div', { className: 'dshcurl-empty-title' }, pending ? t('sending') : t('idleTitle')),
              pending ? null : h('div', { className: 'dshcurl-empty-hint' }, t('idleHint')))
            : null,
          response === null
            ? null
            : h('div', { className: 'dshcurl-region', style: failed ? { opacity: 0.55 } : undefined }, content),
          response !== null && !failed && response.truncated === true && response.hasJson === true
            ? h('div', { className: 'dshcurl-banner', style: { margin: '8px 14px 0' } }, t('truncated'))
            : null,
          response !== null && !failed && Array.isArray(send.warnings) && send.warnings.length > 0
            ? h('div', { style: { padding: '6px 14px 10px' } },
              h('ul', { className: 'dshcurl-list' }, send.warnings.map((warning, index) => h('li', { key: `sw-${index}` }, String(warning)))))
            : null))
    }

    function HistoryStrip(props) {
      const { t, history, onPick, onClear } = props
      if (history.length === 0) {
        return h('div', { className: 'dshcurl-history' },
          h('span', { className: 'dshcurl-historytitle' }, t('history')),
          h('span', { className: 'dshcurl-muted' }, t('historyEmpty')))
      }
      return h('div', { className: 'dshcurl-history' },
        h('span', { className: 'dshcurl-historytitle' }, t('history')),
        history.map((item, index) => {
          const path = (() => {
            try {
              const parsed = new URL(item.url)
              return `${parsed.pathname}${parsed.search}`
            } catch {
              return item.url === '' ? item.text.slice(0, 42).replace(/\s+/g, ' ') : item.url
            }
          })()
          return h('button', {
            key: `hi-${index}`,
            type: 'button',
            className: `dshcurl-chip${item.ok ? '' : ' is-error'}`,
            title: `${formatAgo(item.at)} · ${item.method} ${item.url}`,
            onClick: () => onPick(item.text),
          },
          h('span', { className: 'dshcurl-chip-method' }, item.method === '' ? '—' : item.method),
          h('span', { className: 'dshcurl-chip-path' }, path),
          item.status === null
            ? h('span', { className: 'dshcurl-dot is-off' })
            : h('span', { className: `dshcurl-chip-code ${statusClass(item.status)}` }, String(item.status)))
        }),
        h('span', { className: 'dshcurl-spacer' }),
        h('button', { type: 'button', className: 'dshcurl-btn is-ghost', onClick: onClear }, t('clearHistory')))
    }

    // ── page ────────────────────────────────────────────────────────────────

    const Page = function Page() {
      const state = useStore()
      // `translate` is the dictionary binding `apply` installs; the page runs
      // outside `apply`'s scope, where `ctx` does not exist.
      const t = translate
      useActiveLocale()

      const text = state.text
      const sending = state.send.phase === 'pending'
      const parsed = state.parse.phase === 'ok' ? state.parse.request : null

      useEffect(() => {
        if (text.trim() === '') {
          store.set({ parse: { phase: 'idle', request: null, warnings: [], error: '' } })
          return undefined
        }
        const timer = setTimeout(() => {
          void parseNow(text)
        }, PARSE_DELAY_MS)
        return () => clearTimeout(timer)
      }, [text])

      const sendAction = useCallback(() => {
        void sendNow(store.get().text)
      }, [])

      const onKeyDown = useCallback(event => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          void sendNow(store.get().text)
        }
      }, [])

      const onToggle = useCallback(path => {
        // Materialize the default expansion first, then flip this one path.
        const current = store.get().expanded
        const base = current ?? defaultExpanded(store.get().send.response?.json ?? null)
        const next = new Set(base)
        if (next.has(path)) next.delete(path)
        else next.add(path)
        store.set({ expanded: next })
      }, [])

      const onExpandAll = useCallback(() => {
        const response = store.get().send.response
        if (response === null || response.hasJson !== true) return
        store.set({ expanded: allContainerPaths(response.json, TREE_ROW_LIMIT) })
      }, [])

      const onCollapseAll = useCallback(() => {
        store.set({ expanded: new Set() })
      }, [])

      const summary = state.mode === 'json'
        ? (state.json.value === null ? t('subtitle') : jsonSummary(state.json.value))
        : parsedSummary(state.parse) ?? t('subtitle')

      /** Replacing a command someone typed must not happen behind their back. */
      const confirmReplace = useCallback(next => {
        const current = store.get().text
        if (current.trim() === '' || current === next) return true
        return window.confirm(translate('confirmReplace'))
      }, [])

      // ── standalone JSON tab ───────────────────────────────────────────────

      const onToggleJson = useCallback(path => {
        const current = store.get().jsonExpanded
        const base = current ?? defaultExpanded(store.get().json.value)
        const next = new Set(base)
        if (next.has(path)) next.delete(path)
        else next.add(path)
        store.set({ jsonExpanded: next })
      }, [])

      const onJsonExpandAll = useCallback(() => {
        const value = store.get().json.value
        if (value === null || value === undefined) return
        store.set({ jsonExpanded: allContainerPaths(value, TREE_ROW_LIMIT) })
      }, [])

      const onJsonCollapseAll = useCallback(() => {
        store.set({ jsonExpanded: new Set() })
      }, [])

      const saveJsonText = useCallback(next => {
        store.set({ json: { ...store.get().json, text: next } })
        persistText(JSON_DRAFT_KEY, next)
      }, [])

      const loadResponseJson = useCallback(() => {
        const response = store.get().send.response
        if (response === null || response.hasJson !== true) {
          showToast(translate('noJsonResponse'))
          return
        }
        const pretty = JSON.stringify(response.json, null, 2)
        store.set({
          mode: 'json',
          json: { text: pretty, value: response.json, error: '' },
          jsonExpanded: null,
          jsonFind: { query: '', cursor: 0 },
        })
        persistText(JSON_DRAFT_KEY, pretty)
      }, [])

      const formatJsonText = useCallback(() => {
        const value = store.get().json.value
        if (value === null) return
        const pretty = JSON.stringify(value, null, 2)
        store.set({ json: { ...store.get().json, text: pretty, error: '' } })
        persistText(JSON_DRAFT_KEY, pretty)
      }, [])

      const clearJsonText = useCallback(() => {
        if (store.get().json.text.trim() !== '' && !window.confirm(translate('confirmReplace'))) return
        store.set({ json: { text: '', value: null, error: '' }, jsonFind: { query: '', cursor: 0 } })
        persistText(JSON_DRAFT_KEY, '')
      }, [])

      const jsonText = state.json.text
      useEffect(() => {
        if (jsonText.trim() === '') {
          const current = store.get().json
          if (current.value !== null || current.error !== '') {
            store.set({ json: { ...current, value: null, error: '' } })
          }
          return undefined
        }
        const timer = setTimeout(() => {
          try {
            const value = JSON.parse(jsonText)
            store.set({
              json: { text: jsonText, value, error: '' },
              // A new document gets the default expansion again.
              jsonExpanded: null,
            })
          } catch (error) {
            store.set({ json: { ...store.get().json, error: errorMessage(error) } })
          }
        }, PARSE_DELAY_MS)
        return () => clearTimeout(timer)
      }, [jsonText])

      const hasResponseJson = state.send.response !== null && state.send.response.hasJson === true
      const modeActions = state.mode === 'request'
        ? [
          h('button', {
            key: 'copy-curl',
            type: 'button',
            className: 'dshcurl-btn',
            onClick: () => copyText(state.text, t('copied'), t('copyFailed')),
            disabled: text.trim() === '',
          }, t('copyRequest')),
          h('button', {
            key: 'send',
            type: 'button',
            className: 'dshcurl-btn is-primary',
            onClick: sendAction,
            disabled: sending || text.trim() === '',
          }, sending ? h('span', { className: 'dshcurl-spin' }) : null, sending ? t('sending') : t('send')),
          h('span', { key: 'kbd', className: 'dshcurl-kbd' }, t('shortcut')),
        ]
        : [
          h('button', {
            key: 'load-response',
            type: 'button',
            className: 'dshcurl-btn',
            onClick: loadResponseJson,
            disabled: hasResponseJson !== true,
            title: hasResponseJson === true ? t('loadResponse') : t('noJsonResponse'),
          }, t('loadResponse')),
        ]

      return h('div', { className: 'dshcurl-root' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('header', { className: 'dshcurl-head' },
          h('span', { className: 'dshcurl-glyph' }, h(BraceMark)),
          h('div', { className: 'dshcurl-headings' },
            h('div', { className: 'dshcurl-title' }, t('title')),
            h('div', { className: 'dshcurl-sub', title: summary }, summary)),
          h('span', { className: 'dshcurl-spacer' }),
          h('div', { className: 'dshcurl-seg', role: 'tablist', 'aria-label': t('title') },
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': state.mode === 'request',
              className: state.mode === 'request' ? 'is-active' : '',
              onClick: () => store.set({ mode: 'request' }),
            }, t('modeRequest')),
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': state.mode === 'json',
              className: state.mode === 'json' ? 'is-active' : '',
              onClick: () => store.set({ mode: 'json' }),
            }, t('modeJson'))),
          modeActions),

        state.mode === 'request'
          ? h('div', { className: 'dshcurl-body' },
            h('section', { className: 'dshcurl-pane' },
              h('div', { className: 'dshcurl-panehead' },
                h('span', { className: 'dshcurl-panetitle' }, t('request')),
                state.parse.phase === 'error' ? h('span', { className: 'dshcurl-dot is-off', title: t('parseError') }) : null,
                state.parse.phase === 'pending' ? h('span', { className: 'dshcurl-spin' }) : null,
                h('span', { className: 'dshcurl-spacer' }),
                h('button', {
                  type: 'button',
                  className: 'dshcurl-btn is-ghost',
                  onClick: () => {
                    if (!confirmReplace(EXAMPLE)) return
                    saveText(EXAMPLE)
                    void parseNow(EXAMPLE)
                  },
                }, t('example')),
                h('button', {
                  type: 'button',
                  className: 'dshcurl-btn is-ghost',
                  onClick: () => {
                    const next = formatCurl(parsed ?? state.parse.request)
                    if (next !== '') saveText(next)
                  },
                  disabled: parsed === null,
                }, t('format')),
                h('button', {
                  type: 'button',
                  className: 'dshcurl-btn is-ghost',
                  onClick: () => {
                    if (!confirmReplace('')) return
                    saveText('')
                  },
                  disabled: text === '',
                }, t('clear'))),
              h('div', { className: 'dshcurl-editorwrap' },
                h('textarea', {
                  className: 'dshcurl-editor',
                  value: text,
                  spellCheck: false,
                  placeholder: t('placeholder'),
                  'aria-label': t('request'),
                  onChange: event => saveText(event.target.value),
                  onKeyDown,
                })),
              h('div', { className: 'dshcurl-preview' },
                h(ParsedPreview, { t, parse: state.parse }))),
            h(ResponseView, {
              t,
              send: state.send,
              view: state.view,
              onView: next => store.set({ view: next }),
              expanded: state.expanded,
              onToggle,
              onExpandAll,
              onCollapseAll,
              find: state.responseFind,
              onFind: query => store.set({ responseFind: { query, cursor: 0 } }),
              onCursor: cursor => store.set({ responseFind: { ...store.get().responseFind, cursor } }),
            }))
          : h('div', { className: 'dshcurl-body' },
            h('section', { className: 'dshcurl-pane' },
              h('div', { className: 'dshcurl-panehead' },
                h('span', { className: 'dshcurl-panetitle' }, t('jsonText')),
                state.json.error !== '' ? h('span', { className: 'dshcurl-dot is-off', title: t('jsonInvalid') }) : null,
                h('span', { className: 'dshcurl-spacer' }),
                h('button', {
                  type: 'button',
                  className: 'dshcurl-btn is-ghost',
                  onClick: formatJsonText,
                  disabled: state.json.value === null,
                }, t('formatJson')),
                h('button', {
                  type: 'button',
                  className: 'dshcurl-btn is-ghost',
                  onClick: clearJsonText,
                  disabled: jsonText === '',
                }, t('clear'))),
              h('div', { className: 'dshcurl-editorwrap' },
                h('textarea', {
                  className: 'dshcurl-editor',
                  value: jsonText,
                  spellCheck: false,
                  placeholder: t('jsonPlaceholder'),
                  'aria-label': t('jsonText'),
                  onChange: event => saveJsonText(event.target.value),
                })),
              h('div', { className: 'dshcurl-preview' },
                state.json.error !== ''
                  ? h('div', { className: 'dshcurl-banner is-error' }, fill(t('jsonInvalid'), { message: state.json.error }))
                  : h('div', { className: 'dshcurl-muted' },
                    state.json.value === null ? t('jsonEmpty') : jsonSummary(state.json.value)))),
            h('section', { className: 'dshcurl-pane is-right' },
              h('div', { className: 'dshcurl-panehead' },
                h('span', { className: 'dshcurl-panetitle' }, t('modeJson')),
                state.json.value === null ? null : h('span', { className: 'dshcurl-meta' }, jsonSummary(state.json.value)),
                h('span', { className: 'dshcurl-spacer' })),
              h('div', { className: 'dshcurl-region' },
                h(JsonViewer, {
                  t,
                  value: state.json.value,
                  find: state.jsonFind,
                  onFind: query => store.set({ jsonFind: { query, cursor: 0 } }),
                  onCursor: cursor => store.set({ jsonFind: { ...store.get().jsonFind, cursor } }),
                  expanded: state.jsonExpanded,
                  onToggle: onToggleJson,
                  onExpandAll: onJsonExpandAll,
                  onCollapseAll: onJsonCollapseAll,
                  onCopyAll: () => copyText(store.get().json.text, t('copied'), t('copyFailed')),
                  emptyTitle: t('jsonEmpty'),
                  emptyHint: '',
                })))),

        state.mode === 'request'
          ? h(HistoryStrip, {
            t,
            history: state.history,
            onPick: itemText => saveText(itemText),
            onClear: () => {
              store.set({ history: [] })
              writeStorage(HISTORY_KEY, '[]')
            },
          })
          : null,

        state.toast === null ? null : h('div', { className: 'dshcurl-toast', role: 'status' }, state.toast))
    }

    function useStore() {
      const subscribe = useCallback(listener => store.subscribe(listener), [])
      if (useSync === undefined) return store.get()
      return useSync(subscribe, store.get, store.get)
    }

    const ctxRef = { current: null }
    function useActiveLocale() {
      const ctx = ctxRef.current
      const subscribe = useCallback(listener => ctx.locale.subscribe(listener), [ctx])
      const read = useCallback(() => ctx.locale.getLocale().active, [ctx])
      if (useSync === undefined) return ctx.locale.getLocale().active
      return useSync(subscribe, read, read)
    }

    /**
     * A crash inside the page would leave an empty main panel with the reason
     * only in the browser console. This keeps the failure on screen instead.
     */
    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        console.error('[dsh-curl] page failed to render', error, info)
      }

      render() {
        if (this.state.error === null) return this.props.children
        const message = this.state.error instanceof Error ? this.state.error.message : String(this.state.error)
        return h('div', { className: 'dshcurl-root' },
          h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
          h('div', { className: 'dshcurl-empty' },
            h('div', { className: 'dshcurl-empty-title' }, 'curl console failed to render'),
            h('div', { className: 'dshcurl-empty-hint' }, message)))
      }
    }

    const PageRoot = function PageRoot() {
      return h(Boundary, null, h(Page))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctxRef.current = ctx
        const t = ctx.locale.bind(NS)
        translate = t

        ctx.effect(() => {
          const disposeEn = ctx.locale.register(NS, 'en', EN)
          const disposeZh = ctx.locale.register(NS, 'zh', ZH)
          return () => {
            disposeZh()
            disposeEn()
          }
        }, 'dsh-curl: locale dictionaries')

        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 8,
          label: () => t('nav'),
          locale: NS,
        }, PanelIcon)), 'dsh-curl: panel list entry')

        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, PageRoot)), 'dsh-curl: main page')
      },
    }
  },
})

})()
