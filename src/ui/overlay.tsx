import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Button } from './controls'

interface ConfirmOptions {
  title: string
  body?: string
  ok: string
  /** null なら閉じるボタンだけにする */
  cancel?: string | null
  danger?: boolean
}
interface ToastState {
  id: number
  text: string
  undo?: () => Promise<void>
}
interface State {
  confirm: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null
  toast: ToastState | null
}

let state: State = { confirm: null, toast: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const useOverlay = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )

export const confirmDialog = (options: ConfirmOptions) =>
  new Promise<boolean>((resolve) => {
    state.confirm?.resolve(false)
    set({ confirm: { ...options, resolve } })
  })

export const infoDialog = (title: string, body: string) =>
  confirmDialog({ title, body, ok: '閉じる', cancel: null })

let toastId = 0
export function toast(text: string, undo?: () => Promise<void>) {
  const id = ++toastId
  set({ toast: { id, text, undo } })
  setTimeout(() => state.toast?.id === id && set({ toast: null }), undo ? 8000 : 3500)
}

export function Overlays() {
  const { confirm, toast: t } = useOverlay()
  return (
    <>
      {confirm && <ConfirmView key={confirm.title} {...confirm} />}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center px-4 pt-[calc(env(safe-area-inset-top)+8px)]"
      >
        {t && (
          <div
            // 押すものがないお知らせは、下にあるボタンの邪魔をしない
            className={`${t.undo ? 'pointer-events-auto' : ''} flex min-h-12 max-w-md items-center gap-3 rounded-2xl border border-line bg-raised px-4 shadow-lg`}
          >
            <span className="py-3">{t.text}</span>
            {t.undo && (
              <button
                className="min-h-12 shrink-0 px-2 font-bold text-accent"
                onClick={async () => {
                  set({ toast: null })
                  await t.undo?.()
                }}
              >
                元に戻す
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}

function ConfirmView({ title, body, ok, cancel = 'やめる', danger, resolve }: NonNullable<State['confirm']>) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  const close = (result: boolean) => {
    resolve(result)
    set({ confirm: null })
  }
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close(false)
      }}
      className="mx-auto mt-auto mb-[calc(env(safe-area-inset-bottom)+16px)] w-[calc(100%-32px)] max-w-md rounded-3xl border border-line bg-surface p-5 text-ink backdrop:bg-black/60"
    >
      <h2 className="text-lg font-bold">{title}</h2>
      {body && <p className="mt-2 whitespace-pre-line text-sub">{body}</p>}
      <div className={`mt-5 grid gap-3 ${cancel === null ? '' : 'grid-cols-2'}`}>
        {cancel !== null && <Button onClick={() => close(false)}>{cancel}</Button>}
        <Button variant={danger ? 'danger' : 'primary'} onClick={() => close(true)}>
          {ok}
        </Button>
      </div>
    </dialog>
  )
}
