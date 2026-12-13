'use client'

/**
 * 全局异常收集器
 *
 * 1. 开启 console 镜像，让原本只打控制台的信息（[GIF] / [DataService] / [StoreInit] 等）也进日志；
 * 2. 兜住「跑出业务 try/catch」的异常：React 渲染期抛错、未处理的 Promise 拒绝，
 *    这类错误原来导出日志时完全看不到。
 *
 * 只收集事实（name/message/stack/位置），不做任何错误码翻译。
 */

import { useEffect } from 'react'
import { installConsoleMirror, logger } from '@/lib/logger'

/** 同一条错误在窗口期内只记一次（第 1 次 + 每第 10 次），避免错误风暴刷满日志 */
const DEDUPE_WINDOW_MS = 5000
const DEDUPE_LOG_EVERY = 10

export function ErrorReporter() {
  useEffect(() => {
    installConsoleMirror()

    const seen = new Map<string, { first: number; count: number }>()

    const report = (
      source: 'window.onerror' | 'unhandledrejection',
      error: unknown,
      extra: Record<string, unknown> = {}
    ) => {
      const err = error instanceof Error ? error : new Error(String(error))
      const firstFrame = (err.stack || '').split('\n')[1]?.trim() || ''
      const signature = `${err.name}|${err.message}|${firstFrame}`
      const now = Date.now()
      const prev = seen.get(signature)

      if (prev && now - prev.first < DEDUPE_WINDOW_MS) {
        prev.count += 1
        if (prev.count % DEDUPE_LOG_EVERY !== 0) return
        logger.err('Global', `未捕获异常（同一错误重复第 ${prev.count} 次）: ${err.message}`, err, {
          source,
          repeat: prev.count,
          ...extra,
        })
        return
      }

      seen.set(signature, { first: now, count: 1 })
      logger.err('Global', `未捕获异常: ${err.message}`, err, { source, ...extra })
    }

    const onError = (event: ErrorEvent) => {
      report('window.onerror', event.error ?? event.message, {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      })
    }

    const onRejection = (event: PromiseRejectionEvent) => {
      report('unhandledrejection', event.reason)
    }

    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)

    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  return null
}
