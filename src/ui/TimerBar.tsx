import { adjustTimer, fmtClock, stopTimer, useRestTimer } from '../lib/restTimer'
import { Button } from './controls'

export function TimerBar() {
  const remaining = useRestTimer()
  if (remaining === null) return null
  const over = remaining === 0
  return (
    <section
      aria-label="休憩タイマー"
      className={`flex items-center gap-2 border-t border-line px-3 py-2 ${over ? 'bg-accent text-on-accent' : 'bg-raised'}`}
    >
      <div role="timer" className="flex-1 leading-tight">
        <span className="block text-xs">{over ? '休憩終了' : '休憩'}</span>
        <span className="text-2xl font-bold tabular-nums">{over ? '次のセットへ' : fmtClock(remaining)}</span>
      </div>
      {!over && (
        <Button className="bg-surface! px-2!" aria-label="休憩を15秒減らす" onClick={() => adjustTimer(-15)}>
          −15秒
        </Button>
      )}
      <Button
        className="bg-surface! px-2! text-ink"
        aria-label="休憩を15秒増やす"
        onClick={() => adjustTimer(15)}
      >
        +15秒
      </Button>
      <Button className="bg-surface! px-2! text-ink" onClick={stopTimer}>
        {over ? '閉じる' : 'スキップ'}
      </Button>
    </section>
  )
}

/** タブのない画面で、下端にタイマーを出す(記録画面は入力欄のすぐ上に自分で出す) */
export const FloatingTimer = () => (
  <div className="fixed inset-x-0 bottom-0 z-20 bg-surface pb-[env(safe-area-inset-bottom)]">
    <TimerBar />
  </div>
)
