import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

let ready = false
const listeners = new Set<() => void>()

const updateSW = registerSW({
  onNeedRefresh() {
    ready = true
    listeners.forEach((l) => l())
  },
  onRegisteredSW(_url, registration) {
    // アプリに戻ったときに新しい版を確認する。適用は「更新する」を押したときだけ
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine)
        registration?.update().catch(() => {})
    })
  },
})

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export const useUpdateReady = () => useSyncExternalStore(subscribe, () => ready)
export const applyUpdate = () => updateSW(true)
