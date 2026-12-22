import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { deleteWorkout, getFullWorkout, isDone } from '../db/workouts'
import { fmtDateTime, fmtDuration } from '../lib/date'
import { fmt } from '../lib/number'
import { go, replace } from '../lib/router'
import { Button, Page } from '../ui/controls'
import { confirmDialog, toast } from '../ui/overlay'
import { formatSet, setLabels } from '../ui/sets'
import { startAndOpen } from './actions'

export function WorkoutDetailPage({ id }: { id: string }) {
  const data = useLiveQuery(
    async () => ({
      full: await getFullWorkout(id),
      body: await db.bodyMeasurements.where({ workoutId: id }).toArray(),
    }),
    [id],
  )
  if (!data) return null
  if (!data.full) return <Page title="記録">この記録は見つかりませんでした。</Page>
  const { workout, exercises } = data.full

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'このトレーニングを削除しますか?',
      body: '元に戻せません。一緒に測った体組成は残ります。',
      ok: '削除する',
      danger: true,
    })
    if (!ok) return
    replace('/history')
    await deleteWorkout(id)
    toast('削除しました')
  }

  return (
    <Page title="トレーニングの記録">
      <section className="card">
        <p className="font-bold">{fmtDateTime(workout.startedAt)}</p>
        <p className="text-sub">
          {fmtDuration(workout.startedAt, workout.endedAt ?? workout.startedAt)}
          {workout.bodyWeightKg !== null && ` / 開始時の体重 ${fmt(workout.bodyWeightKg)}kg`}
        </p>
        {workout.note && <p className="mt-2 whitespace-pre-line">{workout.note}</p>}
        {data.body.map((m) => (
          <a key={m.id} href={`#/body/${m.id}`} className="mt-2 flex min-h-12 items-center text-accent underline">
            このときの体組成:{fmt(m.weightKg)}kg
          </a>
        ))}
      </section>
      {exercises.map((e) => {
        const labels = setLabels(e.sets)
        return (
          <section key={e.id} className="card">
            <h2 className="font-bold">{e.snapshot.name}</h2>
            {e.note && <p className="text-sm whitespace-pre-line text-sub">{e.note}</p>}
            <ul className="mt-2 space-y-1">
              {e.sets.map((s, i) => (
                <li key={s.id} className="flex gap-3 tabular-nums">
                  <span className="w-5 text-center text-sub">{labels[i]}</span>
                  <span className="flex-1">{formatSet(s, e.snapshot)}</span>
                  {s.rpe !== null && <span className="text-sub">RPE {s.rpe}</span>}
                  {!isDone(s) && <span className="text-sub">未完了</span>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <Button variant="danger" className="w-full" onClick={remove}>
        削除
      </Button>
      <Button className="w-full" onClick={() => go(`/workout/${id}`)}>
        修正
      </Button>
      <Button variant="primary" className="min-h-14 w-full" onClick={() => startAndOpen(id)}>
        同じ内容で開始
      </Button>
    </Page>
  )
}

export function WorkoutResultPage({ id }: { id: string }) {
  const full = useLiveQuery(() => getFullWorkout(id), [id])
  if (!full) return null
  const { workout, exercises } = full
  const stats = [
    ['時間', fmtDuration(workout.startedAt, workout.endedAt ?? workout.startedAt)],
    ['種目', `${exercises.length}種目`],
    ['セット', `${exercises.flatMap((e) => e.sets).filter(isDone).length}セット`],
  ]
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+32px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <h1 className="text-2xl font-bold">おつかれさまでした</h1>
      <dl className="card mt-6 space-y-4">
        {stats.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between">
            <dt className="text-sub">{label}</dt>
            <dd className="text-3xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto space-y-3 pt-8">
        <Button className="w-full" onClick={() => replace('/')}>
          体組成はあとで入力
        </Button>
        <Button
          variant="primary"
          className="min-h-16 w-full text-lg"
          onClick={() => replace(`/body/new?workout=${id}`)}
        >
          体組成を入力
        </Button>
      </div>
    </div>
  )
}
