import { expect, test } from 'vitest'
import { bodySeries, niceTicks, periodRange, timeTicks, weeklyMuscleSets, weeklyVolume } from '../src/lib/analysis'
import { SEED_EXERCISES } from '../src/db/seed'
import type { FullWorkout } from '../src/db/workouts'
import { makeSet, measurement } from './helpers'

const day = (d: number) => new Date(2026, 11, d).getTime()
const at = (d: number, h = 19) => new Date(2026, 11, d, h).toISOString()

test('7日平均は直近7日だけ。測定がない日は点を作らず、同じ日は平均する', () => {
  const list = [measurement(at(1), 70), measurement(at(7), 72), measurement(at(8), 74), measurement(at(8, 21), 76)]
  expect(bodySeries(list, 'weightKg', 'postWorkout')).toEqual([
    { t: day(1), value: 70, average: 70 },
    { t: day(7), value: 72, average: 71 },
    { t: day(8), value: 75, average: 73.5 },
  ])
})

test('タイミングで絞り、空欄は0にしない', () => {
  const list = [measurement(at(1), 70, { bodyFatPct: 18 }), measurement(at(2), 69, { timing: 'morning' })]
  expect(bodySeries(list, 'weightKg', 'postWorkout')).toHaveLength(1)
  expect(bodySeries(list, 'weightKg', 'all')).toHaveLength(2)
  expect(bodySeries(list, 'bodyFatPct', 'all')).toHaveLength(1)
})

const workout = (startedAt: string, no: number, count: number): FullWorkout => ({
  workout: { id: 'w', startedAt, endedAt: startedAt, status: 'done', templateId: null, templateName: null, bodyWeightKg: null, note: '' },
  exercises: [
    {
      id: 'e', workoutId: 'w', exerciseId: 'x', order: 0, note: '', targetReps: null, snapshot: SEED_EXERCISES[no - 1]!,
      sets: Array.from({ length: count }, () => makeSet({ weight: 100, reps: 10, completedAt: startedAt })),
    },
  ],
})

test('週は月曜始まりで、開始日の週に入れる。部位で絞れる', () => {
  // 12/20は日曜、12/21は月曜
  const list = [workout(at(20, 23), 1, 2), workout(at(21, 0), 1, 1), workout(at(22), 33, 1)]
  expect(weeklyVolume(list, 'all').map((w) => [w.weekStart, w.kg])).toEqual([[day(14), 2000], [day(21), 2000]])
  expect(weeklyVolume(list, 'chest').map((w) => w.kg)).toEqual([2000, 1000])
  const now = new Date(2026, 11, 23)
  expect(weeklyMuscleSets(list, now, 0)).toMatchObject({ chest: 1, arms: 0.5, legs: 1, core: 0.5 })
  expect(weeklyMuscleSets(list, now, 1)).toMatchObject({ chest: 2, legs: 0 })
})

test('期間は週の区切りにそろえ、月末でもあふれない', () => {
  const now = new Date(2026, 11, 23, 12)
  expect(periodRange('m1', undefined, now)).toEqual([day(-7), day(28)]) // 11/23(月)から
  const [from] = periodRange('m1', undefined, new Date(2026, 2, 31)) // 2/28を含む週
  expect(new Date(from)).toEqual(new Date(2026, 1, 23))
  for (const p of ['m1', 'm3', 'm6', 'y1'] as const) {
    const ticks = timeTicks(periodRange(p, undefined, now))
    expect(ticks.length).toBeGreaterThanOrEqual(3)
    expect(ticks.length).toBeLessThanOrEqual(7)
  }
})

test('縦軸は切りのよい数字で、すべての値を含む。棒は0から', () => {
  expect(niceTicks([68.95, 70.6], false)).toEqual([68.5, 69, 69.5, 70, 70.5, 71])
  expect(niceTicks([25000, 62000], true)).toEqual([0, 20000, 40000, 60000, 80000])
  for (const v of [[70], [0], [0, 0.3], [18, 18]]) {
    const t = niceTicks(v, false)
    expect(t.length).toBeGreaterThanOrEqual(2)
    expect(t[0]).toBeLessThanOrEqual(Math.min(...v))
    expect(t.at(-1)).toBeGreaterThanOrEqual(Math.max(...v))
  }
})
