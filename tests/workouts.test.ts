import { beforeEach, expect, test } from 'vitest'
import { db } from '../src/db/db'
import { deleteExercise, saveExercise } from '../src/db/exercises'
import { exerciseSchema } from '../src/db/schema'
import { SEED_EXERCISES } from '../src/db/seed'
import {
  ActiveWorkoutExistsError,
  addSet,
  completeSet,
  copyPrevious,
  deleteWorkout,
  finishWorkout,
  getActiveWorkout,
  getFullWorkout,
  getPreviousSets,
  matchPrevious,
  removeWorkoutExercise,
  startWorkout,
  stepSet,
  suggestValues,
  updateSet,
} from '../src/db/workouts'
import { addExercise, BENCH, doneWorkout, makeSet, measurement, PLANK, PULLUP, resetDb } from './helpers'

beforeEach(resetDb)

test('初期種目は40以上で、形とIDが正しい', async () => {
  expect(await db.exercises.count()).toBeGreaterThanOrEqual(40)
  expect(new Set(SEED_EXERCISES.map((e) => e.id)).size).toBe(SEED_EXERCISES.length)
  expect(new Set(SEED_EXERCISES.map((e) => e.name)).size).toBe(SEED_EXERCISES.length)
  for (const e of SEED_EXERCISES) exerciseSchema.parse(e)
})

test('記録中は1つだけ', async () => {
  await startWorkout()
  await expect(startWorkout()).rejects.toBeInstanceOf(ActiveWorkoutExistsError)
  expect(await db.workouts.count()).toBe(1)
})

test('未入力のまま完了すると前回値が記録される', async () => {
  await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8], [80, 7]])
  const id = await startWorkout()
  const we = await addExercise(id, BENCH)
  expect(we.sets).toHaveLength(2)
  const workout = (await getActiveWorkout())!
  const prev = await getPreviousSets(BENCH, 'total', workout)
  await updateSet(we.sets[1]!.id, { weight: 82.5 })
  const sets = (await getFullWorkout(id))!.exercises[0]!.sets
  expect(await completeSet(sets[1]!.id, 'total', suggestValues(sets, prev, 1, 'total'))).toBeNull()
  expect(await db.sets.get(sets[1]!.id)).toMatchObject({ weight: 82.5, reps: 7 })
})

test('値も前回もなければ完了にせず、足りない欄を返す', async () => {
  const we = await addExercise(await startWorkout(), BENCH)
  const nothing = suggestValues(we.sets, [], 0, 'total')
  expect(await completeSet(we.sets[0]!.id, 'total', nothing)).toBe('weight')
  await updateSet(we.sets[0]!.id, { weight: 60 })
  expect(await completeSet(we.sets[0]!.id, 'total', nothing)).toBe('reps')
  expect((await db.sets.get(we.sets[0]!.id))!.completedAt).toBeNull()
})

test('自重は加重0、時間の種目は秒だけを記録する', async () => {
  const id = await startWorkout()
  const pullup = await addExercise(id, PULLUP)
  await updateSet(pullup.sets[0]!.id, { reps: 10 })
  await completeSet(pullup.sets[0]!.id, 'bodyweight', suggestValues(pullup.sets, [], 0, 'bodyweight'))
  expect(await db.sets.get(pullup.sets[0]!.id)).toMatchObject({ weight: 0, reps: 10 })
  const plank = await addExercise(id, PLANK)
  await updateSet(plank.sets[0]!.id, { seconds: 60 })
  await completeSet(plank.sets[0]!.id, 'time', suggestValues(plank.sets, [], 0, 'time'))
  expect(await db.sets.get(plank.sets[0]!.id)).toMatchObject({ weight: null, reps: null, seconds: 60 })
})

test('前回は直近の完了済み。記録中・未完了・後の日付は対象にしない', async () => {
  await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[70, 10]])
  const latest = await doneWorkout('2026-12-05T10:00:00.000Z', BENCH, [[80, 8]])
  await doneWorkout('2026-12-08T10:00:00.000Z', PULLUP, [[0, 8]])
  const at = (startedAt: string, id = 'x') => getPreviousSets(BENCH, 'total', { id, startedAt })
  expect((await at('2026-12-10T00:00:00.000Z')).map((s) => s.weight)).toEqual([80])
  expect((await at('2026-12-03T00:00:00.000Z')).map((s) => s.weight)).toEqual([70])
  expect(await at('2026-11-01T00:00:00.000Z')).toEqual([])
  expect((await at('2026-12-05T10:00:00.000Z', latest)).map((s) => s.weight)).toEqual([70])
})

test('前回との対応は、本番とウォームアップで分ける', () => {
  const prev = [makeSet({ kind: 'warmup', weight: 40 }), makeSet({ weight: 80 }), makeSet({ weight: 75 })]
  const now = [makeSet({}), makeSet({ kind: 'warmup' }), makeSet({}), makeSet({})]
  expect(matchPrevious(now, prev).map((s) => s?.weight ?? null)).toEqual([80, 40, 75, null])
})

test('前回のコピーは完了済みを変えず、足りないセットを増やし、元に戻せる', async () => {
  await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8], [80, 7], [75, 8]])
  const id = await startWorkout()
  const we = await addExercise(id, BENCH)
  await db.sets.delete(we.sets[2]!.id)
  await completeSet(we.sets[0]!.id, 'total', { weight: 100, reps: 1, seconds: null })
  const prev = await getPreviousSets(BENCH, 'total', (await getActiveWorkout())!)
  const undo = await copyPrevious(we.id, prev)
  const read = async () => (await getFullWorkout(id))!.exercises[0]!.sets.map((s) => [s.weight, s.reps, !!s.completedAt])
  expect(await read()).toEqual([[100, 1, true], [80, 7, false], [75, 8, false]])
  await undo()
  expect(await read()).toEqual([[100, 1, true], [null, null, false]])
})

test('±を続けて押しても取りこぼさず、下限を下回らない', async () => {
  const we = await addExercise(await startWorkout(), BENCH)
  const id = we.sets[0]!.id
  await Promise.all(Array.from({ length: 5 }, () => stepSet(id, 'weight', 2.5, 80, 0)))
  expect((await db.sets.get(id))!.weight).toBe(92.5)
  await stepSet(id, 'weight', -200, null, 0)
  expect((await db.sets.get(id))!.weight).toBe(0)
})

test('終了時に空のセットと空の種目を片づけ、入力途中の値は残す', async () => {
  const id = await startWorkout()
  const we = await addExercise(id, BENCH)
  await addExercise(id, PULLUP)
  await completeSet(we.sets[0]!.id, 'total', { weight: 80, reps: 8, seconds: null })
  await updateSet(we.sets[1]!.id, { weight: 85 })
  await finishWorkout(id)
  const full = (await getFullWorkout(id))!
  expect(full.workout.status).toBe('done')
  expect(full.exercises.map((e) => e.sets.length)).toEqual([2])
})

test('開始時の体重を保存し、後から体重を足しても変えない', async () => {
  await db.bodyMeasurements.add(measurement('2026-12-01T00:00:00.000Z', 70))
  const id = await startWorkout()
  await db.bodyMeasurements.add(measurement('2026-12-02T00:00:00.000Z', 75))
  expect((await db.workouts.get(id))!.bodyWeightKg).toBe(70)
})

test('同じ内容で開始すると、完了済みセットの値が未完了で入る', async () => {
  const source = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8], [75, 10]])
  const id = await startWorkout({ workoutId: source })
  const sets = (await getFullWorkout(id))!.exercises[0]!.sets
  expect(sets.map((s) => [s.weight, s.reps, s.completedAt])).toEqual([[80, 8, null], [75, 10, null]])
})

test('種目を編集しても過去の記録は変わらず、記録がある種目は削除できない', async () => {
  const done = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8]])
  await saveExercise({ ...(await db.exercises.get(BENCH))!, name: '変更後', loadType: 'dumbbell' })
  expect((await getFullWorkout(done))!.exercises[0]!.snapshot).toMatchObject({ name: 'ベンチプレス', loadType: 'total' })
  expect(await deleteExercise(BENCH)).toBe(false)
  expect(await deleteExercise(PLANK)).toBe(true)
})

test('種目を外して元に戻せる。追加したセットは末尾に並ぶ', async () => {
  const id = await startWorkout()
  const we = await addExercise(id, BENCH)
  const added = await addSet(we.id)
  const before = await getFullWorkout(id)
  expect(before!.exercises[0]!.sets.at(-1)!.id).toBe(added)
  const undo = await removeWorkoutExercise(we.id)
  expect((await getFullWorkout(id))!.exercises).toEqual([])
  await undo()
  expect(await getFullWorkout(id)).toEqual(before)
})

test('トレーニングを削除しても体組成は残り、紐づけだけ外れる', async () => {
  const id = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8]])
  await db.bodyMeasurements.add(measurement('2026-12-01T11:10:00.000Z', 70, { workoutId: id }))
  await deleteWorkout(id)
  expect(await db.sets.count()).toBe(0)
  expect(await db.workoutExercises.count()).toBe(0)
  expect((await db.bodyMeasurements.toArray()).map((m) => m.workoutId)).toEqual([null])
})
