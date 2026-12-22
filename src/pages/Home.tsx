import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { listMeasurements } from '../db/body'
import { getSettings } from '../db/db'
import { MAIN_BODY_FIELDS } from '../db/schema'
import { getActiveWorkout, listDoneWorkouts } from '../db/workouts'
import { backupIsDue, fmtDateTime, fmtTime, startOfWeek } from '../lib/date'
import { dismissInstallGuide, needsInstallGuide } from '../lib/device'
import { fmt, fmtDiff } from '../lib/number'
import { go } from '../lib/router'
import { Button } from '../ui/controls'
import { startAndOpen } from './actions'

function InstallGuide({ onSkip }: { onSkip: () => void }) {
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-bold">先にホーム画面へ追加してください</h2>
      <p className="text-sub">
        Safariとホーム画面のアプリでは、記録の保存場所が別です。ここで付けた記録は、ホーム画面のアプリには引き継がれません。
      </p>
      <ol className="list-decimal space-y-1 pl-6">
        <li>Safariの共有ボタン(□に↑)を押す。見えないときは「…」の中にあります</li>
        <li>「ホーム画面に追加」を選ぶ</li>
        <li>追加された「筋トレ記録」から開く</li>
      </ol>
      <Button variant="ghost" className="w-full" onClick={onSkip}>
        このままSafariで試す
      </Button>
    </section>
  )
}

export function HomePage() {
  const [guide, setGuide] = useState(needsInstallGuide)
  const data = useLiveQuery(async () => ({
    active: await getActiveWorkout(),
    done: await listDoneWorkouts(),
    body: await listMeasurements(),
    settings: await getSettings(),
  }))
  if (guide)
    return (
      <InstallGuide
        onSkip={() => {
          dismissInstallGuide()
          setGuide(false)
        }}
      />
    )
  if (!data) return null
  const { active, done, body, settings } = data
  const [latest, before] = body
  const weekStart = startOfWeek(new Date()).toISOString()
  const weekCount = done.filter((w) => w.startedAt >= weekStart).length
  const dates = [...done.map((w) => w.startedAt), ...body.map((m) => m.measuredAt)]

  return (
    <>
      <h1 className="text-2xl font-bold">筋トレ記録</h1>
      {backupIsDue(settings.lastBackupAt, dates, new Date()) && (
        <a href="#/backup" className="flex min-h-12 items-center text-accent underline">
          14日以上バックアップしていません
        </a>
      )}
      <section className="card">
        <h2 className="text-sm text-sub">今週のトレーニング(月曜から)</h2>
        <p className="mt-1">
          <span className="text-4xl font-bold tabular-nums">{weekCount}</span> 回
        </p>
      </section>
      <section className="card">
        <h2 className="text-sm text-sub">最新の体組成</h2>
        {latest ? (
          <>
            <p className="mt-1 text-sm text-sub">{fmtDateTime(latest.measuredAt)}</p>
            <dl className="mt-3 grid grid-cols-2 gap-4">
              {MAIN_BODY_FIELDS.map(({ key, label, unit }) => {
                const value = latest[key]
                const prev = before?.[key]
                return (
                  <div key={key}>
                    <dt className="text-sm text-sub">{label}</dt>
                    <dd>
                      <span className="text-3xl font-bold tabular-nums">{value === null ? '—' : fmt(value)}</span>
                      {value !== null && <span className="ml-1">{unit}</span>}
                      {value !== null && prev != null && (
                        <span className="block text-sm text-sub">前回差 {fmtDiff(value - prev)}</span>
                      )}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </>
        ) : (
          <p className="mt-2 text-sub">まだ測定の記録がありません。</p>
        )}
      </section>
      <div className="mt-auto space-y-3">
        <Button className="w-full" onClick={() => go('/body/new')}>
          体組成を入力
        </Button>
        {active ? (
          <Button variant="primary" className="min-h-16 w-full text-lg" onClick={() => go(`/workout/${active.id}`)}>
            記録を再開({fmtTime(active.startedAt)} 開始)
          </Button>
        ) : (
          <Button variant="primary" className="min-h-16 w-full text-lg" onClick={() => startAndOpen()}>
            トレーニングを始める
          </Button>
        )}
      </div>
    </>
  )
}
