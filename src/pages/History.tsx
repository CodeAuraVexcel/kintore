import { useLiveQuery } from 'dexie-react-hooks'
import { listMeasurements } from '../db/body'
import { TIMINGS } from '../db/schema'
import { getFullWorkout, isDone, listDoneWorkouts } from '../db/workouts'
import { fmtDate, fmtDateTime, fmtDuration, fmtTime } from '../lib/date'
import { fmt } from '../lib/number'
import { go, replace } from '../lib/router'
import { Button, Segmented } from '../ui/controls'

export function HistoryPage({ tab }: { tab: 'workout' | 'body' }) {
  return (
    <>
      <h1 className="text-2xl font-bold">履歴</h1>
      <Segmented
        label="表示する記録"
        options={{ workout: 'トレーニング', body: '体組成' }}
        value={tab}
        onChange={(t) => replace(t === 'body' ? '/history/body' : '/history')}
      />
      {tab === 'workout' ? <WorkoutList /> : <BodyList />}
    </>
  )
}

const Empty = ({ text, action, to }: { text: string; action: string; to: string }) => (
  <div className="card space-y-4 text-center">
    <p className="text-sub">{text}</p>
    <Button variant="primary" className="w-full" onClick={() => go(to)}>
      {action}
    </Button>
  </div>
)

const rowClass = 'card block min-h-12 active:opacity-70'

function WorkoutList() {
  const list = useLiveQuery(async () => {
    const workouts = await listDoneWorkouts()
    return Promise.all(workouts.map(async (w) => (await getFullWorkout(w.id))!))
  })
  if (!list) return null
  if (!list.length)
    return <Empty text="まだトレーニングの記録がありません。" action="ホームから始める" to="/" />
  return (
    <ul className="space-y-3">
      {list.map(({ workout, exercises }) => (
        <li key={workout.id}>
          <a href={`#/history/${workout.id}`} className={rowClass}>
            <span className="block font-bold">{fmtDate(workout.startedAt)}</span>
            <span className="block text-sm text-sub">
              {fmtTime(workout.startedAt)}から{fmtDuration(workout.startedAt, workout.endedAt ?? workout.startedAt)} /{' '}
              {exercises.flatMap((e) => e.sets).filter(isDone).length}セット
            </span>
            <span className="mt-1 block">{exercises.map((e) => e.snapshot.name).join('、')}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}

function BodyList() {
  const list = useLiveQuery(listMeasurements)
  if (!list) return null
  if (!list.length)
    return <Empty text="まだ体組成の記録がありません。" action="体組成を入力" to="/body/new" />
  return (
    <ul className="space-y-3">
      {list.map((m) => (
        <li key={m.id}>
          <a href={`#/body/${m.id}`} className={rowClass}>
            <span className="block text-sm text-sub">
              {fmtDateTime(m.measuredAt)} / {TIMINGS[m.timing]}
            </span>
            <span className="mt-1 block tabular-nums">
              <span className="text-2xl font-bold">{fmt(m.weightKg)}</span> kg
              {m.bodyFatPct !== null && ` / 体脂肪率 ${fmt(m.bodyFatPct)}%`}
              {m.muscleMassKg !== null && ` / 筋肉量 ${fmt(m.muscleMassKg)}kg`}
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}
