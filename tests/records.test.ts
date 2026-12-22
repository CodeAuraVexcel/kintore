import { beforeEach, expect, test } from 'vitest'
import { db } from '../src/db/db'
import type { ExerciseSnapshot } from '../src/db/schema'
import { SEED_EXERCISES } from '../src/db/seed'
import { completeSet, deleteWorkout, getBrokenRecords, getRecordsBySet, listFullWorkouts, startWorkout, getFullWorkout } from '../src/db/workouts'
import { brokenRecords, comparable, personalBests, sessionsOf, topWeight, type Session } from '../src/lib/records'
import { addExercise, BENCH, doneWorkout, makeSet, resetDb } from './helpers'

beforeEach(resetDb)
const bench = SEED_EXERCISES[0]!
const session = (day: number, values: [number, number][], patch: Partial<ExerciseSnapshot> = {}, bodyWeightKg: number | null = 70): Session => ({
  workoutId: `w${day}`,
  startedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  snapshot: { ...bench, ...patch },
  bodyWeightKg,
  sets: values.map(([weight, reps]) => makeSet({ weight, reps, completedAt: '2026-12-01T10:00:00.000Z' })),
})

test('自己ベスト一覧。10回超は推定1RMだけ対象外で、同じ値なら先の日を残す', () => {
  const b = personalBests([session(1, [[80, 8], [60, 20]]), session(3, [[80, 8]]), session(5, [[85, 3]])], 'epley')
  expect(b.weight).toMatchObject({ value: 85, startedAt: '2026-12-05T10:00:00.000Z' })
  expect(b.oneRm!.value).toBeCloseTo(101.33)
  expect(b.oneRm!.startedAt).toBe('2026-12-01T10:00:00.000Z')
  expect(b.volume!.value).toBe(1840)
  expect(b.reps.map((r) => [r.weight, r.reps])).toEqual([[85, 3], [80, 8], [60, 20]])
})

test('更新の判定。初めての種目、同じ値、初めての重さの回数は更新にしない', () => {
  const first = session(1, [[80, 8]])
  expect(brokenRecords(first, [first], 'epley')).toEqual([])
  expect(brokenRecords(session(2, [[80, 8]]), [first], 'epley')).toEqual([])
  expect(brokenRecords(session(2, [[80, 9]]), [first], 'epley')).toEqual(['oneRm', 'reps', 'volume'])
  expect(brokenRecords(session(2, [[82.5, 1]]), [first], 'epley')).toEqual(['weight'])
  expect(brokenRecords(session(2, [[70, 11]]), [first], 'epley')).toEqual(['volume'])
  // 後の日付の記録とは比べない
  expect(brokenRecords(session(2, [[82.5, 1]]), [first, session(3, [[100, 1]])], 'epley')).toEqual(['weight'])
})

test('補助つきは補助が少ないほど上。体重がなければ挙上量は比べない', () => {
  const a = session(1, [[30, 8], [20, 8]], { loadType: 'assisted' }, null)
  const b = session(2, [[15, 8]], { loadType: 'assisted' }, null)
  expect(topWeight(a)).toBe(20)
  expect(brokenRecords(b, [a], 'epley')).toEqual(['weight'])
  expect(comparable([a, session(3, [[80, 8]])], b)).toEqual([a])
})

test('セットごとの通知は新しい更新だけ。過去の記録を消すと再計算される', async () => {
  const old = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8]])
  await doneWorkout('2026-12-03T10:00:00.000Z', BENCH, [[70, 8]])
  const id = await startWorkout()
  const we = await addExercise(id, BENCH)
  const sets = (await getFullWorkout(id))!.exercises[0]!.sets
  await completeSet(sets[0]!.id, 'total', { weight: 75, reps: 3, seconds: null })
  expect(await getRecordsBySet(id, we.exerciseId, sets[0]!.id, 'epley')).toEqual([])
  await deleteWorkout(old)
  expect((await getBrokenRecords(id, 'epley')).map((r) => r.kinds)).toEqual([['weight']])
  expect(await getRecordsBySet(id, we.exerciseId, sets[0]!.id, 'epley')).toEqual(['weight'])
})

test('まとめ読みは1件ずつの読み込みと同じ内容で、新しい順', async () => {
  const a = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8], [80, 7]])
  const b = await doneWorkout('2026-12-03T10:00:00.000Z', BENCH, [[70, 8]])
  const all = await listFullWorkouts()
  expect(all).toEqual([await getFullWorkout(b), await getFullWorkout(a)])
  expect(sessionsOf(all, BENCH).map((s) => s.workoutId)).toEqual([a, b])
  expect(await db.workouts.count()).toBe(2)
})
