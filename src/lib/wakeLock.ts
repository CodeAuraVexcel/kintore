import { useEffect } from 'react'

/** active の間、画面が自動で消えないようにする。失敗しても何もしない */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let stopped = false
    let pending = false
    const acquire = async () => {
      if (pending || stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      pending = true
      try {
        lock = await navigator.wakeLock.request('screen')
        if (stopped) await lock.release()
      } catch {
        // 低電力モードなどで断られることがある。次のタップか復帰時にもう一度試す
      } finally {
        pending = false
      }
    }
    void acquire()
    // 裏に回ると解除されるため、戻ったときに取り直す
    document.addEventListener('visibilitychange', acquire)
    document.addEventListener('click', acquire)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', acquire)
      document.removeEventListener('click', acquire)
      void lock?.release().catch(() => {})
    }
  }, [active])
}
