import type { BodyField, BodyMeasurement, Muscle, Timing } from '../db/schema'
import type { FullWorkout } from '../db/workouts'
import { setsByMuscle, sumVolumes, volumeOf } from './calc'
import { startOfWeek } from './date'

// グラフ用の集計。日付はすべて端末の時刻で区切る。

export const PERIODS = { m1: '1か月', m3: '3か月', m6: '6か月', y1: '1年', all: '全期間' } as const
export type Period = keyof typeof PERIODS

const MONTHS: Record<Exclude<Period, 'all'>, number> = { m1: 1, m3: 3, m6: 6, y1: 12 }

export const addDays = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
const startOfDay = (d: Date) => addDays(d, 0)

/** グラフの横軸の範囲。棒と折れ線をそろえるため、週の区切りに合わせる */
export function periodRange(period: Period, firstRecordAt: string | undefined, now: Date): [number, number] {
  let from: Date
  if (period === 'all') from = firstRecordAt ? new Date(firstRecordAt) : now
  else {
    from = new Date(now.getFullYear(), now.getMonth() - MONTHS[period], now.getDate())
    // 31日から短い月へ戻ったときに日付があふれるのを防ぐ
    if (from.getDate() !== now.getDate()) from.setDate(0)
  }
  return [startOfWeek(from).getTime(), addDays(startOfWeek(now), 7).getTime()]
}

export interface BodyPoint {
  /** その日の0時 */
  t: number
  value: number
  average: number
}

/** 1日1点(同じ日に複数あれば平均)と、その日までの7日間の平均。測定がない日は点を作らない */
export function bodySeries(
  measurements: BodyMeasurement[],
  key: BodyField['key'],
  timing: Timing | 'all',
): BodyPoint[] {
  const days = new Map<number, number[]>()
  for (const m of measurements) {
    const value = m[key]
    if (value === null || (timing !== 'all' && m.timing !== timing)) continue
    const t = startOfDay(new Date(m.measuredAt)).getTime()
    days.set(t, [...(days.get(t) ?? []), value])
  }
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
  const daily = [...days].map(([t, values]) => ({ t, value: mean(values) })).sort((a, b) => a.t - b.t)
  return daily.map((p, i) => {
    const from = addDays(new Date(p.t), -6).getTime()
    return { ...p, average: mean(daily.slice(0, i + 1).filter((q) => q.t >= from).map((q) => q.value)) }
  })
}

export interface WeekVolume {
  /** 週の真ん中。棒をここに置く */
  t: number
  weekStart: number
  kg: number
}

/** 週ごとの総挙上量。muscle を選ぶと、それが主に使う部位の種目だけにする */
export function weeklyVolume(workouts: FullWorkout[], muscle: Muscle | 'all'): WeekVolume[] {
  const weeks = new Map<number, number>()
  for (const { workout, exercises } of workouts) {
    const chosen = exercises.filter((e) => muscle === 'all' || e.snapshot.primaryMuscle === muscle)
    const { kg } = sumVolumes(chosen.map((e) => volumeOf(e.sets, e.snapshot, workout.bodyWeightKg)))
    if (kg === 0) continue
    const week = startOfWeek(new Date(workout.startedAt)).getTime()
    weeks.set(week, (weeks.get(week) ?? 0) + kg)
  }
  return [...weeks]
    .map(([weekStart, kg]) => ({ weekStart, kg, t: (weekStart + addDays(new Date(weekStart), 7).getTime()) / 2 }))
    .sort((a, b) => a.t - b.t)
}

/** 指定した週の部位別セット数。weeksAgo は0が今週 */
export function weeklyMuscleSets(workouts: FullWorkout[], now: Date, weeksAgo: number) {
  const from = addDays(startOfWeek(now), -7 * weeksAgo)
  const to = addDays(from, 7)
  return setsByMuscle(
    workouts
      .filter(({ workout }) => {
        const at = new Date(workout.startedAt)
        return at >= from && at < to
      })
      .flatMap((w) => w.exercises),
  )
}

/** 縦軸の目盛り。1、2、5の倍数の切りのよい数字にする。棒グラフは必ず0から始める */
export function niceTicks(values: number[], fromZero: boolean): number[] {
  const max = Math.max(...values)
  const min = fromZero ? 0 : Math.min(...values)
  const rough = (max - min || Math.abs(max) * 0.02 || 1) / 4
  const base = 10 ** Math.floor(Math.log10(rough))
  const step = base * ([1, 2, 5, 10].find((m) => m * base >= rough) ?? 10)
  const first = Math.floor(min / step + 1e-9)
  const last = Math.max(first + 1, Math.ceil(max / step - 1e-9))
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(6)))
}

/** 横軸の目盛り。短い期間は週、長い期間は月の初めに置き、多くても6つほどにする */
export function timeTicks([from, to]: [number, number]): number[] {
  const start = new Date(from)
  const days = (to - from) / 86_400_000
  const ticks: number[] = []
  if (days <= 50) {
    const step = days > 28 ? 14 : 7
    for (let d = start; d.getTime() < to; d = addDays(d, step)) ticks.push(d.getTime())
    return ticks
  }
  const step = Math.ceil(days / 30.4 / 5)
  for (let i = 1; ; i += step) {
    const t = new Date(start.getFullYear(), start.getMonth() + i, 1).getTime()
    if (t >= to) return ticks
    ticks.push(t)
  }
}
