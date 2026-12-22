import { useSyncExternalStore } from 'react'

// 画面の切り替えは #/... で行う。どのURLで再読み込みしても404にならない。
const subscribe = (cb: () => void) => {
  addEventListener('hashchange', cb)
  return () => removeEventListener('hashchange', cb)
}
const current = () => location.hash.slice(1) || '/'

export const usePath = () => useSyncExternalStore(subscribe, current)

export const go = (path: string) => {
  location.hash = path
}

/** 今の画面を履歴に残さずに移る */
export const replace = (path: string) => location.replace(`#${path}`)

export const back = () => (history.length > 1 ? history.back() : replace('/'))
