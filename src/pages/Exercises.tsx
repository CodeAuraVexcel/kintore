import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, newId } from '../db/db'
import { deleteExercise, isInUse, saveExercise, setExerciseHidden } from '../db/exercises'
import { EQUIPMENT, LOAD_TYPES, MUSCLES, type Exercise, type Muscle } from '../db/schema'
import { parseNumber } from '../lib/number'
import { back, go } from '../lib/router'
import { Button, Labeled, Page } from '../ui/controls'
import { ExerciseList } from '../ui/ExercisePicker'
import { confirmDialog, toast } from '../ui/overlay'

export function ExercisesPage() {
  const exercises = useLiveQuery(() => db.exercises.toArray())
  return (
    <Page
      title="種目"
      right={
        <Button variant="ghost" onClick={() => go('/exercises/new')}>
          +追加
        </Button>
      }
    >
      {exercises && <ExerciseList exercises={exercises} onPick={(e) => go(`/exercises/${e.id}`)} />}
    </Page>
  )
}

const newExercise = (): Exercise => ({
  id: newId(),
  name: '',
  primaryMuscle: 'chest',
  secondaryMuscles: [],
  equipment: 'barbell',
  loadType: 'total',
  unilateral: false,
  bodyweightFactor: 1,
  increment: 2.5,
  restSec: 90,
  hidden: false,
})

export function ExerciseFormPage({ id }: { id: string }) {
  const data = useLiveQuery(async () => {
    if (id === 'new') return { exercise: newExercise(), used: false }
    return { exercise: await db.exercises.get(id), used: await isInUse(id) }
  }, [id])
  if (!data) return null
  if (!data.exercise) return <Page title="種目">この種目は見つかりませんでした。</Page>
  return <ExerciseForm initial={data.exercise} used={data.used} isNew={id === 'new'} />
}

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ))

function ExerciseForm({ initial, used, isNew }: { initial: Exercise; used: boolean; isNew: boolean }) {
  const [form, setForm] = useState(initial)
  const [increment, setIncrement] = useState(String(initial.increment))
  const [rest, setRest] = useState(String(initial.restSec))
  const [factor, setFactor] = useState(String(initial.bodyweightFactor))
  const patch = (p: Partial<Exercise>) => setForm({ ...form, ...p })

  const save = async () => {
    const name = form.name.trim()
    if (!name) return toast('種目名を入力してください')
    const inc = parseNumber(increment)
    const restSec = parseNumber(rest)
    const bodyweightFactor = parseNumber(factor)
    if (!inc) return toast('刻み幅は0より大きい数にしてください')
    if (restSec == null) return toast('休憩時間を数字で入力してください')
    if (bodyweightFactor == null) return toast('自重の係数を数字で入力してください')
    await saveExercise({
      ...form,
      name,
      increment: inc,
      restSec,
      bodyweightFactor,
      secondaryMuscles: form.secondaryMuscles.filter((m) => m !== form.primaryMuscle),
    })
    toast('種目を保存しました')
    back()
  }

  const toggleHidden = async () => {
    await setExerciseHidden(form.id, !form.hidden)
    toast(form.hidden ? 'また選べるようにしました' : '非表示にしました。過去の記録は残ります')
    back()
  }

  const remove = async () => {
    if (!(await confirmDialog({ title: `「${initial.name}」を削除しますか?`, ok: '削除する', danger: true }))) return
    if (await deleteExercise(form.id)) back()
    else toast('記録かテンプレートで使っているため削除できません')
  }

  return (
    <Page title={isNew ? '種目を作る' : '種目を編集'}>
      <Labeled label="種目名">
        <input className="field" value={form.name} onChange={(e) => patch({ name: e.target.value })} />
      </Labeled>
      <Labeled label="主に使う部位">
        <select
          className="field"
          value={form.primaryMuscle}
          onChange={(e) => patch({ primaryMuscle: e.target.value as Muscle })}
        >
          {options(MUSCLES)}
        </select>
      </Labeled>
      <fieldset>
        <legend className="mb-1 text-sm text-sub">補助で使う部位(複数可)</legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(MUSCLES) as Muscle[])
            .filter((m) => m !== form.primaryMuscle)
            .map((m) => (
              <label key={m} className="flex min-h-12 items-center gap-2 rounded-xl bg-surface px-3">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={form.secondaryMuscles.includes(m)}
                  onChange={(e) =>
                    patch({
                      secondaryMuscles: e.target.checked
                        ? [...form.secondaryMuscles, m]
                        : form.secondaryMuscles.filter((x) => x !== m),
                    })
                  }
                />
                {MUSCLES[m]}
              </label>
            ))}
        </div>
      </fieldset>
      <Labeled label="器具">
        <select
          className="field"
          value={form.equipment}
          onChange={(e) => patch({ equipment: e.target.value as Exercise['equipment'] })}
        >
          {options(EQUIPMENT)}
        </select>
      </Labeled>
      <Labeled label="入力する重さの種類">
        <select
          className="field"
          value={form.loadType}
          onChange={(e) => patch({ loadType: e.target.value as Exercise['loadType'] })}
        >
          {options(LOAD_TYPES)}
        </select>
      </Labeled>
      {form.loadType === 'bodyweight' && (
        <Labeled label="体重のうち負荷になる割合(1で全体重)">
          <input className="field" inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} />
        </Labeled>
      )}
      <label className="flex min-h-12 items-center gap-3 rounded-xl bg-surface px-4">
        <input
          type="checkbox"
          className="size-5 accent-accent"
          checked={form.unilateral}
          onChange={(e) => patch({ unilateral: e.target.checked })}
        />
        片手・片足ずつ行う(回数は左右それぞれ)
      </label>
      <div className="grid grid-cols-2 gap-3">
        <Labeled label="±ボタンの刻み(kg)">
          <input className="field" inputMode="decimal" value={increment} onChange={(e) => setIncrement(e.target.value)} />
        </Labeled>
        <Labeled label="標準の休憩(秒)">
          <input className="field" inputMode="numeric" value={rest} onChange={(e) => setRest(e.target.value)} />
        </Labeled>
      </div>
      {!isNew && (
        <Button className="w-full" onClick={toggleHidden}>
          {form.hidden ? '選択画面に表示する' : '選択画面で非表示にする'}
        </Button>
      )}
      {!isNew && !used && (
        <Button variant="danger" className="w-full" onClick={remove}>
          削除
        </Button>
      )}
      <Button variant="primary" className="min-h-14 w-full" onClick={save}>
        保存
      </Button>
    </Page>
  )
}
