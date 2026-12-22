import type { FullWorkout } from '../db/workouts'
import type { ExerciseSnapshot, OneRmFormula, SetRecord } from '../db/schema'
import { bestOneRm, isCounted, setOneRm, volumeOf, type OneRm, type Volume } from './calc'

// 種目ごとの推移と自己ベスト。保存はせず、いつも記録から計算する。

/** 1回のトレーニングでの、1種目分の完了済み本番セット */
export interface Session {
  workoutId: string
  startedAt: string
  snapshot: ExerciseSnapshot
  bodyWeightKg: number | null
  sets: SetRecord[]
}

/** その種目を行った回を古い順に返す。同じ回に2度行っていたら1つにまとめる */
export function sessionsOf(workouts: FullWorkout[], exerciseId: string): Session[] {
  return workouts
    .flatMap(({ workout, exercises }) => {
      const own = exercises.filter((e) => e.exerciseId === exerciseId)
      const sets = own.flatMap((e) => e.sets).filter(isCounted)
      const snapshot = own[0]?.snapshot
      return snapshot && sets.length
        ? [{ workoutId: workout.id, startedAt: workout.startedAt, snapshot, bodyWeightKg: workout.bodyWeightKg, sets }]
        : []
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
}

/** 重さの種類が違う回どうしは比べられないので、基準の回と同じ種類だけにする */
export const comparable = (sessions: Session[], base: Session) =>
  sessions.filter(
    (s) => s.snapshot.loadType === base.snapshot.loadType && s.snapshot.unilateral === base.snapshot.unilateral,
  )

/** その回の最大重量。補助つきは補助が軽いほど上なので、最も少ない補助 */
export function topWeight(s: Session): number | null {
  const weights = s.sets.map((x) => x.weight).filter((w) => w !== null)
  if (!weights.length) return null
  return s.snapshot.loadType === 'assisted' ? Math.min(...weights) : Math.max(...weights)
}

export const sessionOneRm = (s: Session, formula: OneRmFormula): OneRm | null =>
  bestOneRm(s.sets, s.snapshot, s.bodyWeightKg, formula)

export const sessionVolume = (s: Session): Volume => volumeOf(s.sets, s.snapshot, s.bodyWeightKg)

export const RECORD_LABELS = {
  weight: '最大重量',
  oneRm: '推定1RM',
  reps: '同じ重さでの回数',
  volume: '1回の総挙上量',
} as const
export type RecordKind = keyof typeof RECORD_LABELS

export interface Best {
  value: number
  startedAt: string
}
export interface PersonalBests {
  weight: Best | null
  oneRm: Best | null
  volume: Best | null
  /** 重さごとの最高回数。扱った重さの順 */
  reps: { weight: number; reps: number; startedAt: string }[]
}

/** 自己ベスト。同じ値なら先に出した日を残す */
export function personalBests(sessions: Session[], formula: OneRmFormula): PersonalBests {
  const result: PersonalBests = { weight: null, oneRm: null, volume: null, reps: [] }
  const reps = new Map<number, { weight: number; reps: number; startedAt: string }>()
  const assisted = sessions.at(-1)?.snapshot.loadType === 'assisted'
  const better = (a: number, b: Best | null, lower = false) => !b || (lower ? a < b.value : a > b.value)
  for (const s of sessions) {
    if (s.snapshot.loadType === 'time') continue
    const { startedAt } = s
    const weight = topWeight(s)
    if (weight !== null && better(weight, result.weight, assisted)) result.weight = { value: weight, startedAt }
    for (const set of s.sets) {
      const rm = setOneRm(set, s.snapshot, s.bodyWeightKg, formula)
      // 10回を超えるセットの推定1RMは参考値なので、自己ベストにしない
      if (rm && !rm.isReference && better(rm.kg, result.oneRm)) result.oneRm = { value: rm.kg, startedAt }
      if (set.weight === null || set.reps === null) continue
      const best = reps.get(set.weight)
      if (!best || set.reps > best.reps) reps.set(set.weight, { weight: set.weight, reps: set.reps, startedAt })
    }
    const volume = sessionVolume(s)
    if (!volume.missingBodyWeight && volume.kg > 0 && better(volume.kg, result.volume))
      result.volume = { value: volume.kg, startedAt }
  }
  result.reps = [...reps.values()].sort((a, b) => (assisted ? a.weight - b.weight : b.weight - a.weight))
  return result
}

/** この回で更新した自己ベスト。初めての種目と、初めて扱う重さの回数は更新扱いにしない */
export function brokenRecords(current: Session, all: Session[], formula: OneRmFormula): RecordKind[] {
  const earlier = comparable(all, current).filter(
    (s) => s.workoutId !== current.workoutId && s.startedAt < current.startedAt,
  )
  if (!earlier.length) return []
  const before = personalBests(earlier, formula)
  const now = personalBests([current], formula)
  const assisted = current.snapshot.loadType === 'assisted'
  const beats = (a: Best | null, b: Best | null, lower = false) =>
    !!a && !!b && (lower ? a.value < b.value : a.value > b.value)
  const result: RecordKind[] = []
  if (beats(now.weight, before.weight, assisted)) result.push('weight')
  if (beats(now.oneRm, before.oneRm)) result.push('oneRm')
  if (now.reps.some((r) => before.reps.some((b) => b.weight === r.weight && r.reps > b.reps))) result.push('reps')
  if (beats(now.volume, before.volume)) result.push('volume')
  return result
}
