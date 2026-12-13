/** 构建 API URL，自动补全 /v1 路径 */
function buildApiUrl(apiBaseUrl: string): string {
  let baseUrl = apiBaseUrl || 'https://api.openai.com/v1'
  baseUrl = baseUrl.replace(/\/$/, '') // 去掉末尾斜杠
  // 如果没有 /v1 结尾，自动补全
  if (!baseUrl.endsWith('/v1')) {
    baseUrl = `${baseUrl}/v1`
  }
  return `${baseUrl}/chat/completions`
}

interface ChatMessage {
  role: string
  content: string
}

interface SendChatParams {
  messages: ChatMessage[]
  model: string
  maxTokens: number
  temperature: number
  apiKey: string
  apiBaseUrl: string
}

interface ChatResponse {
  content: string
  error?: string
}

// ============ 请求追踪（出错时把接口原文写进日志） ============

/** 请求体/响应体在日志里保留的字符数（防止日志撑爆 sessionStorage） */
const TRACE_BODY_MAX = 3000

export interface ApiTrace {
  /** 走到哪一步：build → fetch → headers → stream → done */
  phase?: string
  url?: string
  method?: string
  /** 密钥打码后的 Authorization 头，便于确认用对了 Key 又不泄露原文 */
  authorization?: string
  model?: string
  /** 请求体原文（JSON，超长截断） */
  requestBody?: string
  requestBytes?: number
  requestTruncated?: boolean
  /** 消息结构概览：请求体被截断时仍能看出上下文构成 */
  messages?: { role: string; chars: number }[]
  /** 非 2xx 时 HTTP 状态 */
  status?: number
  statusText?: string
  /** 响应体原文：非流式为完整 JSON，流式为累计的 SSE 原文（均截断） */
  responseBody?: string
  responseBytes?: number
  responseTruncated?: boolean
  /** 流式分片数与已收字符数 */
  chunks?: number
  chars?: number
  /** 首字节耗时 / 总耗时（毫秒） */
  firstByteMs?: number
  totalMs?: number
  /** 异常时附带：抛错位置（便于判断是建连、响应头还是读流阶段出的错） */
  errorStage?: string
}

/** 创建一份追踪对象，交给 api 函数填充，调用方在 catch 里写入日志 */
export function createApiTrace(): ApiTrace {
  return { phase: 'init' }
}

function maskKey(apiKey: string): string {
  if (!apiKey) return '(空)'
  if (apiKey.length <= 8) return `***${apiKey.slice(-2)}`
  return `Bearer ***${apiKey.slice(-4)} (len=${apiKey.length})`
}

function clip(text: string, max = TRACE_BODY_MAX): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false }
  return { text: `${text.slice(0, max)}…[已截断，原长 ${text.length} 字符]`, truncated: true }
}

/** 请求体过长时，额外记录 messages 的结构（角色 + 每条字符数），便于判断上下文规模 */
function summarizeMessages(messages: ChatMessage[], limit = 30) {
  return messages.slice(-limit).map((m) => ({ role: m.role, chars: (m.content || '').length }))
}

function fillRequestTrace(trace: ApiTrace | undefined, url: string, params: SendChatParams, stream: boolean) {
  if (!trace) return
  const body = JSON.stringify({
    model: params.model,
    messages: params.messages,
    max_tokens: params.maxTokens,
    temperature: params.temperature,
    stream,
  })
  const clipped = clip(body)

  trace.phase = 'fetch'
  trace.url = url
  trace.method = 'POST'
  trace.authorization = maskKey(params.apiKey)
  trace.model = params.model
  trace.requestBody = clipped.text
  trace.requestBytes = body.length
  trace.requestTruncated = clipped.truncated
  trace.messages = summarizeMessages(params.messages)
}

/** 把追踪信息挂到错误对象上，业务层就算没传 trace 也能取到 */
function attachTrace(error: unknown, trace?: ApiTrace) {
  if (trace && error && typeof error === 'object') {
    try {
      (error as { apiTrace?: ApiTrace }).apiTrace = trace
    } catch { /* ignore */ }
  }
  return error
}

export async function sendChatMessage(params: SendChatParams, trace?: ApiTrace): Promise<ChatResponse> {
  const { messages, model, maxTokens, temperature, apiKey, apiBaseUrl } = params

  if (!apiKey) {
    throw new Error('请先配置 API Key')
  }

  const url = buildApiUrl(apiBaseUrl)
  fillRequestTrace(trace, url, params, false)

  const startedAt = Date.now()
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature,
        stream: false,
      }),
    })
  } catch (e) {
    if (trace) {
      trace.errorStage = 'fetch（请求没发出去 / 网络或 CORS 失败）'
      trace.totalMs = Date.now() - startedAt
    }
    throw attachTrace(e, trace)
  }

  if (trace) {
    trace.phase = 'headers'
    trace.status = response.status
    trace.statusText = response.statusText
    trace.firstByteMs = Date.now() - startedAt
  }

  const rawText = await response.text()

  if (trace) {
    const clipped = clip(rawText)
    trace.responseBody = clipped.text
    trace.responseBytes = rawText.length
    trace.responseTruncated = clipped.truncated
    trace.totalMs = Date.now() - startedAt
  }

  if (!response.ok) {
    let message = `请求失败: ${response.status}`
    try {
      const parsed = JSON.parse(rawText)
      message = parsed?.error?.message || message
    } catch { /* 非 JSON 响应，保留状态码 */ }
    if (trace) trace.phase = 'error'
    throw attachTrace(new Error(message), trace)
  }

  let data: { choices?: { message?: { content?: string } }[] }
  try {
    data = JSON.parse(rawText)
  } catch (e) {
    if (trace) trace.errorStage = 'JSON.parse（响应不是合法 JSON）'
    throw attachTrace(new Error('响应不是合法的 JSON'), trace)
  }

  const content = data.choices?.[0]?.message?.content || ''
  if (trace) {
    trace.phase = 'done'
    trace.chars = content.length
  }

  return { content }
}

/** 空回复错误（用于触发重试） */
export class EmptyResponseError extends Error {
  constructor() {
    super('流式响应返回空内容')
    this.name = 'EmptyResponseError'
  }
}

/** 流式请求（可选） */
export async function* streamChatMessage(params: SendChatParams, trace?: ApiTrace): AsyncGenerator<string> {
  const { messages, model, maxTokens, temperature, apiKey, apiBaseUrl } = params

  if (!apiKey) {
    throw new Error('请先配置 API Key')
  }

  const url = buildApiUrl(apiBaseUrl)
  fillRequestTrace(trace, url, params, true)

  const startedAt = Date.now()
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature,
        stream: true,
      }),
    })
  } catch (e) {
    if (trace) {
      trace.errorStage = 'fetch（请求没发出去 / 网络或 CORS 失败）'
      trace.totalMs = Date.now() - startedAt
    }
    throw attachTrace(e, trace)
  }

  if (trace) {
    trace.phase = 'headers'
    trace.status = response.status
    trace.statusText = response.statusText
    trace.firstByteMs = Date.now() - startedAt
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    let message = `请求失败: ${response.status}`
    try {
      const parsed = JSON.parse(errorText)
      message = parsed?.error?.message || message
    } catch { /* 非 JSON 响应 */ }

    if (trace) {
      const clipped = clip(errorText)
      trace.phase = 'error'
      trace.errorStage = `HTTP ${response.status}（响应不是 2xx）`
      trace.responseBody = clipped.text
      trace.responseBytes = errorText.length
      trace.responseTruncated = clipped.truncated
      trace.totalMs = Date.now() - startedAt
    }
    throw attachTrace(new Error(message), trace)
  }

  const reader = response.body?.getReader()
  if (!reader) throw attachTrace(new Error('无法读取响应流'), trace)

  const decoder = new TextDecoder()
  let buffer = ''
  let hasContent = false
  // 累计原始 SSE 文本（截断），出错时能还原「服务端到底回了什么」
  let rawAccum = ''
  let rawBytes = 0

  if (trace) {
    trace.phase = 'stream'
    trace.chunks = 0
    trace.chars = 0
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      const decoded = decoder.decode(value, { stream: true })
      rawBytes += decoded.length
      if (rawAccum.length < TRACE_BODY_MAX) {
        rawAccum += decoded.slice(0, TRACE_BODY_MAX - rawAccum.length)
      }

      buffer += decoded
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || trimmed === 'data: [DONE]') continue
        if (!trimmed.startsWith('data: ')) continue

        try {
          const json = trimmed.slice(6)
          const parsed = JSON.parse(json)
          const content = parsed.choices?.[0]?.delta?.content
          if (content) {
            hasContent = true
            if (trace) {
              trace.chunks = (trace.chunks || 0) + 1
              trace.chars = (trace.chars || 0) + content.length
            }
            yield content
          }
        } catch {
          // 忽略解析错误的行
        }
      }
    }
  } catch (e) {
    if (trace) {
      trace.phase = 'stream-error'
      trace.errorStage = '读取响应流时中断'
      trace.responseBytes = rawBytes
      trace.totalMs = Date.now() - startedAt
    }
    throw attachTrace(e, trace)
  } finally {
    if (trace) {
      trace.responseBody = rawAccum
      trace.responseBytes = rawBytes
      trace.responseTruncated = rawBytes > rawAccum.length
      trace.totalMs = Date.now() - startedAt
    }
  }

  if (!hasContent) {
    if (trace) trace.phase = 'empty-response'
    throw attachTrace(new EmptyResponseError(), trace)
  }
}
