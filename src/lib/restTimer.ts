import { useEffect, useSyncExternalStore } from 'react'
import { playChime } from './sound'

// 残り秒数は数えず、終了時刻だけを保存して今の時刻との差で出す。
// アプリが裏に回ったり閉じられたりしても、戻ったときに正しい残り時間になる。

const KEY = 'rest-timer'
/** 終わってからこの時間が過ぎたら、表示を片づける */
const KEEP_AFTER_END_MS = 5 * 60 * 1000
/** 裏から戻ったときに遅れて鳴らさないための許容時間 */
const CHIME_GRACE_MS = 1500

export const remainingSeconds = (endsAt: number, now: number) => Math.max(0, Math.ceil((endsAt - now) / 1000))

/** ±の調整。終わった後に足したら、今から数え直す */
export const adjustEnd = (endsAt: number, deltaSec: number, now: number) =>
  Math.max(now, (deltaSec > 0 ? Math.max(endsAt, now) : endsAt) + deltaSec * 1000)

export const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

function load(): number | null {
  const n = Number(localStorage.getItem(KEY))
  return n > 0 ? n : null
}

let endsAt = load()
let chimed = endsAt !== null && endsAt <= Date.now()
/** 表示が変わるときだけ画面を更新するための値。null は非表示 */
let shown: number | null = null
let interval: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function tick() {
  const now = Date.now()
  if (endsAt !== null && now - endsAt > KEEP_AFTER_END_MS) return setEnd(null)
  if (endsAt !== null && now >= endsAt && !chimed) {
    chimed = true
    if (now - endsAt < CHIME_GRACE_MS && document.visibilityState === 'visible') playChime()
  }
  const next = endsAt === null ? null : remainingSeconds(endsAt, now)
  if (next !== shown) {
    shown = next
    listeners.forEach((l) => l())
  }
}

function setEnd(value: number | null) {
  endsAt = value
  if (value === null) localStorage.removeItem(KEY)
  else {
    localStorage.setItem(KEY, String(value))
    if (value > Date.now()) chimed = false
  }
  tick()
}

export const startTimer = (sec: number) => setEnd(sec > 0 ? Date.now() + sec * 1000 : null)
export const stopTimer = () => setEnd(null)
export const adjustTimer = (deltaSec: number) =>
  endsAt !== null && setEnd(adjustEnd(endsAt, deltaSec, Date.now()))

function subscribe(cb: () => void) {
  listeners.add(cb)
  if (listeners.size === 1) {
    interval = setInterval(tick, 200)
    document.addEventListener('visibilitychange', tick)
    tick()
  }
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0) {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }
}

/** 残り秒数。0は終了、null はタイマーなし */
export const useRestTimer = () => useSyncExternalStore(subscribe, () => shown)

/** タイマーの帯の高さだけ、画面の下に余白を空ける */
export function useTimerSpace(active: boolean) {
  useEffect(() => {
    document.documentElement.style.setProperty('--timer-space', active ? '72px' : '0px')
  }, [active])
}
