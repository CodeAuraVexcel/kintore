import { useLiveQuery } from 'dexie-react-hooks'
import { db, getSettings } from '../db/db'
import { deleteWorkout, getBrokenRecords, getFullWorkout, getPreviousRecord, isDone, workoutVolume } from '../db/workouts'
import { fmtDateTime, fmtDuration } from '../lib/date'
import { bestOneRm, intensity, isCounted, oneRmWeight, volumeOf, volumePerMinute, type Volume } from '../lib/calc'
import { fmt, fmtDiff } from '../lib/number'
import { RECORD_LABELS } from '../lib/records'
import { go, replace } from '../lib/router'
import { Button, Page } from '../ui/controls'
import { confirmDialog, toast } from '../ui/overlay'
import { Help } from '../ui/Help'
import { formatOneRm, formatSet, setLabels } from '../ui/sets'
import { startAndOpen } from './actions'

export function WorkoutDetailPage({ id }: { id: string }) {
  const data = useLiveQuery(
    async () => ({
      full: await getFullWorkout(id),
      body: await db.bodyMeasurements.where({ workoutId: id }).toArray(),
      settings: await getSettings(),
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
          {workout.bodyWeightKg !== null && ` / 計算に使う体重 ${fmt(workout.bodyWeightKg)}kg`}
        </p>
        <VolumeLine volume={workoutVolume(data.full)} />
        {workout.note && <p className="mt-2 whitespace-pre-line">{workout.note}</p>}
        {data.body.map((m) => (
          <a key={m.id} href={`#/body/${m.id}`} className="mt-2 flex min-h-12 items-center text-accent underline">
            このときの体組成:{fmt(m.weightKg)}kg
          </a>
        ))}
      </section>
      {exercises.map((e) => {
        const labels = setLabels(e.sets)
        const oneRm = bestOneRm(e.sets, e.snapshot, workout.bodyWeightKg, data.settings.oneRmFormula)
        return (
          <section key={e.id} className="card">
            <h2 className="font-bold">{e.snapshot.name}</h2>
            {e.note && <p className="text-sm whitespace-pre-line text-sub">{e.note}</p>}
            {oneRm && (
              <p className="flex items-center text-sm text-sub tabular-nums">
                推定1RM {formatOneRm(oneRm, e.snapshot)}
                <Help topic="oneRm" />
                <span className="ml-auto">強度</span>
                <Help topic="intensity" />
              </p>
            )}
            <ul className="mt-2 space-y-1">
              {e.sets.map((s, i) => (
                <li key={s.id} className="flex gap-3 tabular-nums">
                  <span className="w-5 text-center text-sub">{labels[i]}</span>
                  <span className="flex-1">{formatSet(s, e.snapshot)}</span>
                  {s.rpe !== null && <span className="text-sub">RPE {s.rpe}</span>}
                  {!isDone(s) && <span className="text-sub">未完了</span>}
                  {oneRm && isCounted(s) && s.weight !== null && (
                    <span className="w-12 text-right text-sub">
                      {fmt(intensity(oneRmWeight(s.weight, e.snapshot, workout.bodyWeightKg) ?? 0, oneRm.kg), 0)}%
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <Button variant="danger" className="w-full" onClick={remove}>
        削除
      </Button>
      <Button className="w-full" onClick={() => go(`/templates/new?from=${id}`)}>
        テンプレートにする
      </Button>
      <Button className="w-full" onClick={() => go(`/workout/${id}`)}>
        修正
      </Button>
      <Button variant="primary" className="min-h-14 w-full" onClick={() => startAndOpen({ workoutId: id })}>
        同じ内容で開始
      </Button>
    </Page>
  )
}

export function WorkoutResultPage({ id }: { id: string }) {
  const data = useLiveQuery(async () => {
    const full = await getFullWorkout(id)
    if (!full) return null
    const rows = await Promise.all(
      full.exercises.map(async (e) => {
        const prev = await getPreviousRecord(e.exerciseId, e.snapshot.loadType, full.workout)
        const volume = volumeOf(e.sets, e.snapshot, full.workout.bodyWeightKg)
        const before = prev && volumeOf(prev.sets, prev.snapshot, prev.bodyWeightKg)
        return { id: e.id, name: e.snapshot.name, isTime: e.snapshot.loadType === 'time', volume, before }
      }),
    )
    return { full, rows, broken: await getBrokenRecords(id, (await getSettings()).oneRmFormula) }
  }, [id])
  if (!data) return null
  const { workout, exercises } = data.full
  const volume = workoutVolume(data.full)
  const density = workout.endedAt && volumePerMinute(volume.kg, workout.startedAt, workout.endedAt)
  const stats = [
    ['時間', fmtDuration(workout.startedAt, workout.endedAt ?? workout.startedAt)],
    ['種目', `${exercises.length}種目`],
    ['セット', `${exercises.flatMap((e) => e.sets).filter(isDone).length}セット`],
  ]
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+32px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <h1 className="text-2xl font-bold">おつかれさまでした</h1>
      <div className="card mt-6">
        <VolumeLine volume={volume} large />
      </div>
      <dl className="card mt-4 space-y-3">
        {stats.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between">
            <dt className="text-sub">{label}</dt>
            <dd className="text-xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
        {density && (
          <div className="flex items-baseline justify-between">
            <dt className="flex items-center text-sub">
              時間あたり挙上量
              <Help topic="density" />
            </dt>
            <dd className="text-xl font-bold tabular-nums">{fmt(density, 0)}kg/分</dd>
          </div>
        )}
      </dl>
      {data.broken.length > 0 && (
        <section className="card mt-4">
          <h2 className="text-sm text-sub">自己ベスト更新</h2>
          <ul className="mt-2 space-y-2">
            {data.broken.map((r) => (
              <li key={r.exerciseId}>
                <span className="font-bold">{r.name}</span>
                <span className="block text-sm text-sub">{r.kinds.map((k) => RECORD_LABELS[k]).join('、')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card mt-4">
        <h2 className="text-sm text-sub">種目ごとの挙上量と前回との差</h2>
        <ul className="mt-2 space-y-2">
          {data.rows.map((r) => (
            <li key={r.id} className="flex items-baseline justify-between gap-3">
              <span>{r.name}</span>
              <span className="shrink-0 text-right tabular-nums">
                {r.isTime ? '対象外' : r.volume.missingBodyWeight ? '体重が未登録' : `${fmt(r.volume.kg, 0)}kg`}
                {!r.isTime && !r.volume.missingBodyWeight && (
                  <span className="block text-sm text-sub">
                    {!r.before
                      ? '前回なし'
                      : r.before.missingBodyWeight
                        ? '前回は計算なし'
                        : `前回差 ${fmtDiff(r.volume.kg - r.before.kg, 0)}kg`}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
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

function VolumeLine({ volume, large }: { volume: Volume; large?: boolean }) {
  return (
    <div>
      <p className="flex items-center text-sub">
        総挙上量
        <Help topic="volume" />
        <span className={`ml-auto font-bold text-ink tabular-nums ${large ? 'text-4xl' : 'text-xl'}`}>
          {fmt(volume.kg, 0)}kg
        </span>
      </p>
      {volume.missingBodyWeight && (
        <p className="text-sm text-sub">体重が未登録のため、自重と補助つきの種目は入っていません。</p>
      )}
    </div>
  )
}
