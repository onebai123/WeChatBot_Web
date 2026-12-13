/**
 * 日志系统 - 统一管理应用日志
 *
 * 导出友好性设计（用户会把日志导出给我们排查）：
 * 1. 保留足够的历史条数（MAX_LOGS）；
 * 2. 错误一律用 err()/logError() 记，带 name / message / stack；
 * 3. 原有代码里的 console.log/warn/error 通过 installConsoleMirror() 一起进日志，
 *    避免「控制台有、导出的日志里没有」；
 * 4. 导出文本带时间戳、级别、模块、数据，一行一条，便于 grep。
 */

export type LogLevel = 'info' | 'warn' | 'error' | 'debug'
export type LogCategory = 'general' | 'event' | 'schedule'

export interface LogEntry {
  id: string
  timestamp: string
  level: LogLevel
  module: string
  message: string
  data?: unknown
  category: LogCategory
}

/** 导出时保留的日志条数（原来 200，排查长会话不够用） */
const MAX_LOGS = 600
const STORAGE_KEY = 'wechatbot-logs'

// 从 sessionStorage 恢复日志
function loadLogs(): LogEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw) as LogEntry[]
  } catch { /* ignore */ }
  return []
}

// 防抖保存到 sessionStorage
let saveTimer: ReturnType<typeof setTimeout> | null = null
function persistLogs(): void {
  if (typeof window === 'undefined') return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(logs))
    } catch { /* storage full, ignore */ }
  }, 300)
}

// 日志存储
let logs: LogEntry[] = loadLogs()

// 日志监听器
const listeners: Set<(logs: LogEntry[]) => void> = new Set()

// 生成日志 ID
const generateId = () => `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

// 格式化时间
const formatTime = () => new Date().toLocaleString('zh-CN', {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3
})

// 控制台样式
const CONSOLE_STYLES: Record<LogLevel, string> = {
  info: 'color: #07C160; font-weight: bold;',
  warn: 'color: #ff9800; font-weight: bold;',
  error: 'color: #f44336; font-weight: bold;',
  debug: 'color: #9c27b0; font-weight: bold;',
}

// 模块前缀样式
const MODULE_STYLE = 'color: #2196f3; font-weight: bold;'

/** 日志系统正在写控制台时置位，防止 console 镜像把日志自己再记一遍 */
let writingConsole = false

/**
 * 把异常整理成可序列化的原始信息（不做任何「翻译」，只保留事实）
 */
export function formatError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      errorType: error.name || 'Error',
      errorMessage: error.message,
      stack: error.stack ? error.stack.split('\n').slice(0, 20).join(' ⏎ ') : undefined,
    }
  }

  if (typeof error === 'string') {
    return { errorType: 'string', errorMessage: error }
  }

  try {
    return { errorType: typeof error, errorMessage: JSON.stringify(error) }
  } catch {
    return { errorType: typeof error, errorMessage: String(error) }
  }
}

/**
 * 控制单条日志的数据体积：请求/响应原文可能有几 KB，极少数情况下会撑爆 sessionStorage。
 * 超过上限时保留开头片段，并标注原长度。
 */
function capData(data: unknown, max = 20000): unknown {
  if (data === undefined) return undefined
  try {
    const text = JSON.stringify(data)
    if (!text || text.length <= max) return data
    return { _truncated: true, _originalChars: text.length, _preview: `${text.slice(0, max)}…` }
  } catch {
    return data
  }
}

/**
 * 创建日志条目
 */
function createLog(level: LogLevel, module: string, message: string, data?: unknown, category: LogCategory = 'general'): LogEntry {
  const entry: LogEntry = {
    id: generateId(),
    timestamp: formatTime(),
    level,
    module,
    message,
    data: capData(data),
    category,
  }

  // 添加到日志列表
  logs = [...logs.slice(-(MAX_LOGS - 1)), entry]
  persistLogs()

  // 控制台输出（writingConsole 防止被 console 镜像重复记录）
  const prefix = `%c[${entry.timestamp}] %c[${module}]%c`
  const styles = [CONSOLE_STYLES[level], MODULE_STYLE, '']
  writingConsole = true
  try {
    if (data !== undefined) {
      console[level === 'debug' ? 'log' : level](prefix, ...styles, message, data)
    } else {
      console[level === 'debug' ? 'log' : level](prefix, ...styles, message)
    }
  } finally {
    writingConsole = false
  }

  // 通知监听器
  listeners.forEach(listener => listener([...logs]))

  return entry
}

/** 记录一条异常（带 stack），data 里可附加现场信息 */
export function logError(module: string, message: string, error: unknown, extra: Record<string, unknown> = {}): LogEntry {
  return createLog('error', module, message, { ...formatError(error), ...extra })
}

/**
 * 日志方法
 */
export const logger = {
  info: (module: string, message: string, data?: unknown) => createLog('info', module, message, data),
  warn: (module: string, message: string, data?: unknown) => createLog('warn', module, message, data),
  error: (module: string, message: string, data?: unknown) => createLog('error', module, message, data),
  debug: (module: string, message: string, data?: unknown) => createLog('debug', module, message, data),

  /** 记异常：自动带上 name/message/stack */
  err: (module: string, message: string, error: unknown, data?: Record<string, unknown>) => logError(module, message, error, data),

  // 获取所有日志
  getLogs: () => [...logs],

  // 按分类获取日志
  getLogsByCategory: (category: LogCategory) => logs.filter(l => l.category === category),

  // 清空日志
  clear: () => {
    logs = []
    persistLogs()
    listeners.forEach(listener => listener([]))
  },

  // 按分类清空日志
  clearByCategory: (category: LogCategory) => {
    logs = logs.filter(l => l.category !== category)
    persistLogs()
    listeners.forEach(listener => listener([...logs]))
  },

  // 订阅日志更新
  subscribe: (listener: (logs: LogEntry[]) => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },

  // 导出日志
  export: () => {
    return logs.map(log =>
      `[${log.timestamp}] [${log.level.toUpperCase()}] [${log.module}] ${log.message}${log.data ? ' ' + JSON.stringify(log.data) : ''}`
    ).join('\n')
  },
}

// 模块专用日志器
export const createModuleLogger = (module: string, category: LogCategory = 'general') => ({
  info: (message: string, data?: unknown) => createLog('info', module, message, data, category),
  warn: (message: string, data?: unknown) => createLog('warn', module, message, data, category),
  error: (message: string, data?: unknown) => createLog('error', module, message, data, category),
  debug: (message: string, data?: unknown) => createLog('debug', module, message, data, category),
  /** 记录异常：message 里的错误对象会被展开成 name/message/stack */
  err: (message: string, error: unknown, extra: Record<string, unknown> = {}) =>
    createLog('error', module, message, { ...formatError(error), ...extra }, category),
})

// 导出预定义模块日志器 - 通用日志
export const chatLog = createModuleLogger('Chat')
export const memoryLog = createModuleLogger('Memory')
export const apiLog = createModuleLogger('API')
export const visionLog = createModuleLogger('Vision')
export const searchLog = createModuleLogger('Search')
export const appLog = createModuleLogger('App')

// 事件日志
export const eventLog = createModuleLogger('Event', 'event')
export const tickleLog = createModuleLogger('Tickle', 'event')
export const emojiLog = createModuleLogger('Emoji', 'event')

// 定时任务日志
export const scheduleLog = createModuleLogger('Schedule', 'schedule')
export const autoMsgLog = createModuleLogger('AutoMsg', 'schedule')
export const autoMemoryLog = createModuleLogger('AutoMemory', 'schedule')

/** console 参数转成可写日志的字符串（对象尽量展开，长内容截断） */
function stringifyConsoleArgs(args: unknown[]): string {
  const parts = args.map((arg) => {
    if (typeof arg === 'string') return arg.replace(/%c/g, '').trim()
    if (arg instanceof Error) return `${arg.name}: ${arg.message}`
    try {
      const text = JSON.stringify(arg)
      return text === undefined ? String(arg) : text
    } catch {
      return String(arg)
    }
  }).filter(Boolean)
  const joined = parts.join(' ')
  return joined.length > 500 ? joined.slice(0, 500) + '…' : joined
}

/**
 * 把 console.log/info/warn/error 镜像进日志系统。
 * 解决「控制台里有线索，导出的日志里没有」（如 [GIF] 选表情、[DataService] 保存失败、[StoreInit] 初始化）。
 * 必须在客户端调用一次；与日志系统自身的控制台输出互不干扰。
 */
export function installConsoleMirror(): void {
  if (typeof window === 'undefined') return
  const flag = '__wechatbotConsoleMirrored'
  const holder = window as unknown as Record<string, unknown>
  if (holder[flag]) return
  holder[flag] = true

  const levels: Array<{ name: 'log' | 'info' | 'warn' | 'error'; level: LogLevel }> = [
    { name: 'log', level: 'debug' },
    { name: 'info', level: 'info' },
    { name: 'warn', level: 'warn' },
    { name: 'error', level: 'error' },
  ]

  levels.forEach(({ name, level }) => {
    const original = console[name].bind(console)
    console[name] = (...args: unknown[]) => {
      original(...args)
      if (writingConsole) return
      try {
        createLog(level, 'Console', stringifyConsoleArgs(args))
      } catch {
        /* 日志系统自身出问题不能影响业务 */
      }
    }
  })
}
