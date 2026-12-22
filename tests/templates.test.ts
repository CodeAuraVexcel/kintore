import { beforeEach, expect, test } from 'vitest'
import { saveMeasurement } from '../src/db/body'
import { db } from '../src/db/db'
import { deleteExercise } from '../src/db/exercises'
import { deleteTemplate, duplicateTemplate, listTemplates, moveTemplate, saveTemplate } from '../src/db/templates'
import { addSet, changedTemplate, completeSet, finishWorkout, getFullWorkout, startWorkout, suggestValues } from '../src/db/workouts'
import { addExercise, BENCH, doneWorkout, measurement, PLANK, PULLUP, resetDb } from './helpers'

const ID = '11111111-1111-4111-8111-111111111111'
beforeEach(async () => {
  await resetDb()
  await saveTemplate({
    id: ID,
    name: '胸の日',
    items: [
      { exerciseId: BENCH, setCount: 4, targetReps: 8, restSec: 150 },
      { exerciseId: PLANK, setCount: 2, targetReps: null, restSec: null },
    ],
  })
})

test('テンプレートから始めると、種目、順番、セット数、目標、休憩が入る', async () => {
  const { workout, exercises } = (await getFullWorkout(await startWorkout({ templateId: ID })))!
  expect(workout).toMatchObject({ templateId: ID, templateName: '胸の日' })
  expect(exercises.map((e) => [e.exerciseId, e.sets.length, e.targetReps, e.snapshot.restSec])).toEqual([
    [BENCH, 4, 8, 150],
    [PLANK, 2, null, 60],
  ])
  expect(suggestValues(exercises[0]!.sets, [], 0, 'total', 8)).toMatchObject({ weight: null, reps: 8 })
})

test('テンプレートが違っても前回を引き継ぎ、目標より前回の回数を優先する', async () => {
  await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 6]])
  const { workout, exercises } = (await getFullWorkout(await startWorkout({ templateId: ID })))!
  const { getPreviousSets } = await import('../src/db/workouts')
  const prev = await getPreviousSets(BENCH, 'total', workout)
  expect(suggestValues(exercises[0]!.sets, prev, 0, 'total', 8)).toMatchObject({ weight: 80, reps: 6 })
})

test('変えなければ反映を聞かず、変えたら目標と休憩を残した内容を返す。自動では反映しない', async () => {
  const id = await startWorkout({ templateId: ID })
  expect(await changedTemplate(id)).toBeNull()
  const bench = (await getFullWorkout(id))!.exercises[0]!
  await completeSet(await addSet(bench.id), 'total', { weight: 80, reps: 8, seconds: null })
  await addExercise(id, PULLUP)
  const changed = await changedTemplate(id)
  expect(changed!.items).toEqual([
    { exerciseId: BENCH, setCount: 5, targetReps: 8, restSec: 150 },
    { exerciseId: PLANK, setCount: 2, targetReps: null, restSec: null },
    { exerciseId: PULLUP, setCount: 3, targetReps: null, restSec: null },
  ])
  await finishWorkout(id)
  expect((await db.templates.get(ID))!.items).toHaveLength(2)
})

test('複製、並べ替え、削除と取り消し', async () => {
  await duplicateTemplate(ID)
  const names = async () => (await listTemplates()).map((t) => t.name)
  expect(await names()).toEqual(['胸の日', '胸の日のコピー'])
  await moveTemplate(ID, 1)
  expect(await names()).toEqual(['胸の日のコピー', '胸の日'])
  await moveTemplate(ID, 1)
  expect(await names()).toEqual(['胸の日のコピー', '胸の日'])
  const undo = await deleteTemplate(ID)
  expect(await names()).toEqual(['胸の日のコピー'])
  await undo()
  expect(await names()).toEqual(['胸の日のコピー', '胸の日'])
})

test('テンプレートで使っている種目は削除できない', async () => {
  expect(await deleteExercise(BENCH)).toBe(false)
  expect(await deleteExercise(PULLUP)).toBe(true)
})

test('体重の補完は、未登録のまま始めた記録中か紐づく回だけ', async () => {
  const old = await doneWorkout('2026-12-01T10:00:00.000Z', PULLUP, [[0, 8]])
  const linked = await doneWorkout('2026-12-02T10:00:00.000Z', PULLUP, [[0, 8]])
  await saveMeasurement(measurement('2026-12-02T11:10:00.000Z', 70, { workoutId: linked }))
  expect((await db.workouts.get(old))!.bodyWeightKg).toBeNull()
  expect((await db.workouts.get(linked))!.bodyWeightKg).toBe(70)
  await saveMeasurement(measurement('2026-12-02T11:20:00.000Z', 75, { workoutId: linked }))
  expect((await db.workouts.get(linked))!.bodyWeightKg).toBe(70)
})
