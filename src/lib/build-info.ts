/**
 * 构建/运行环境指纹
 * 目的：用户导出日志后，只看日志就能确认「跑的是哪一版、什么环境、数据规模多大」，
 * 不用再猜版本（历史上同一时期存在多条并行代码历史，光看日志文案分不清）。
 */

/** 与 package.json 的 version 保持一致 */
export const APP_VERSION = '1.0.0'

/**
 * 构建标识：每次发版改动一次（例如日期+改动摘要），
 * 日志里的 [App] 启动行会带上它，用来确认用户是否已升级到位。
 */
export const BUILD_ID = '2026-12-13+diagnostics'

/** 采集浏览器/环境信息（不含任何聊天内容） */
export function getBuildInfo(): Record<string, unknown> {
  const info: Record<string, unknown> = {
    app: APP_VERSION,
    build: BUILD_ID,
  }

  if (typeof window === 'undefined') return info

  try {
    info.htmlTime = document.lastModified
    info.screen = `${window.screen.width}x${window.screen.height}`
    info.dpr = window.devicePixelRatio
    info.lang = navigator.language
    info.tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    info.tzOffsetMin = new Date().getTimezoneOffset()
    info.ua = navigator.userAgent
    info.phoneMode = window.innerWidth < 640
    info.mem = (navigator as { deviceMemory?: number }).deviceMemory ?? null
  } catch {
    /* 取不到就留空，不能因为采集信息把流程搞挂 */
  }

  return info
}

/**
 * 读取持久化数据的元信息（版本号、规模）。
 * 日志里带上这些，就能判断「是不是老数据 / 数据有多大」，同时不泄露聊天内容。
 */
export function getStoredDataInfo(): Record<string, unknown> {
  if (typeof window === 'undefined') return {}

  try {
    const raw = localStorage.getItem('wechatbot-data')
    if (!raw) return { dataVersion: 'none', dataKB: 0 }

    const info: Record<string, unknown> = { dataKB: Math.round(raw.length / 1024) }

    const parsed = JSON.parse(raw) as {
      version?: string
      lastUpdated?: string
      personas?: { messages?: unknown[] }[]
    }
    info.dataVersion = parsed.version ?? 'unknown'
    info.lastUpdated = parsed.lastUpdated ?? 'unknown'
    info.personas = Array.isArray(parsed.personas) ? parsed.personas.length : 0
    info.messages = Array.isArray(parsed.personas)
      ? parsed.personas.reduce((sum, p) => sum + (Array.isArray(p?.messages) ? p.messages.length : 0), 0)
      : 0

    return info
  } catch {
    return { dataVersion: 'unreadable' }
  }
}
