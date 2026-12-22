import type {
  BodyMeasurement,
  ExerciseSnapshot,
  Muscle,
  OneRmFormula,
  SetRecord,
} from '../db/schema'

// SPEC 7章の計算。画面やデータベースに依存しない。途中で丸めず、表示するときだけ丸める。
// 計算できないとき(体重が未登録など)は null を返す。

type LoadInfo = Pick<ExerciseSnapshot, 'loadType' | 'unilateral' | 'bodyweightFactor'>
type SetInfo = Pick<SetRecord, 'kind' | 'weight' | 'reps' | 'completedAt'>

/** 集計に使うのは、完了した本番セットだけ */
export const isCounted = (s: Pick<SetRecord, 'kind' | 'completedAt'>) =>
  s.kind === 'work' && s.completedAt !== null

/** 1回あたりの負荷(kg) */
export function loadPerRep(weight: number, ex: LoadInfo, bodyWeightKg: number | null): number | null {
  switch (ex.loadType) {
    case 'total':
      return weight
    case 'dumbbell':
      return ex.unilateral ? weight : weight * 2
    case 'bodyweight':
      return bodyWeightKg === null ? null : bodyWeightKg * ex.bodyweightFactor + weight
    case 'assisted':
      return bodyWeightKg === null ? null : Math.max(0, bodyWeightKg - weight)
    case 'time':
      return null
  }
}

export interface Volume {
  kg: number
  reps: number
  /** 体重が未登録で計算に入れられなかったセットがある */
  missingBodyWeight: boolean
}

/** 総挙上量。片手種目は左右の合計にする */
export function volumeOf(sets: SetInfo[], ex: LoadInfo, bodyWeightKg: number | null): Volume {
  const result: Volume = { kg: 0, reps: 0, missingBodyWeight: false }
  if (ex.loadType === 'time') return result
  for (const s of sets) {
    if (!isCounted(s) || s.weight === null || s.reps === null) continue
    const load = loadPerRep(s.weight, ex, bodyWeightKg)
    if (load === null) {
      result.missingBodyWeight = true
      continue
    }
    const reps = ex.unilateral ? s.reps * 2 : s.reps
    result.kg += load * reps
    result.reps += reps
  }
  return result
}

export const sumVolumes = (volumes: Volume[]): Volume =>
  volumes.reduce(
    (a, b) => ({
      kg: a.kg + b.kg,
      reps: a.reps + b.reps,
      missingBodyWeight: a.missingBodyWeight || b.missingBodyWeight,
    }),
    { kg: 0, reps: 0, missingBodyWeight: false },
  )

/** 平均重量 = 総挙上量 ÷ 総回数 */
export const averageWeight = (v: Volume) => (v.reps > 0 ? v.kg / v.reps : null)

/** 時間あたり挙上量(kg/分)。1分未満は意味のある値にならないので出さない */
export function volumePerMinute(kg: number, startedAt: string, endedAt: string) {
  const minutes = (Date.parse(endedAt) - Date.parse(startedAt)) / 60000
  return minutes >= 1 ? kg / minutes : null
}

/** 1RMの計算に使う重さ。ダンベルは片手、自重は体重×係数+加重。対象外の種目は null */
export function oneRmWeight(weight: number, ex: LoadInfo, bodyWeightKg: number | null): number | null {
  switch (ex.loadType) {
    case 'total':
    case 'dumbbell':
      return weight
    case 'bodyweight':
      return bodyWeightKg === null ? null : bodyWeightKg * ex.bodyweightFactor + weight
    case 'assisted':
    case 'time':
      return null
  }
}

/** 推定1RM。1回ならその重さ自体。Brzyckiは37回以上では式が成り立たない */
export function estimateOneRm(weight: number, reps: number, formula: OneRmFormula): number | null {
  if (reps < 1) return null
  if (reps === 1) return weight
  if (formula === 'epley') return weight * (1 + reps / 30)
  return reps < 37 ? (weight * 36) / (37 - reps) : null
}

/** これを超える回数の推定1RMは誤差が大きいので「参考値」とする */
export const RELIABLE_REPS = 10

export interface OneRm {
  kg: number
  /** 10回を超えるセットから出した参考値 */
  isReference: boolean
}

export function setOneRm(
  s: SetInfo,
  ex: LoadInfo,
  bodyWeightKg: number | null,
  formula: OneRmFormula,
): OneRm | null {
  if (!isCounted(s) || s.weight === null || s.reps === null) return null
  const weight = oneRmWeight(s.weight, ex, bodyWeightKg)
  const kg = weight === null ? null : estimateOneRm(weight, s.reps, formula)
  return kg === null || kg <= 0 ? null : { kg, isReference: s.reps > RELIABLE_REPS }
}

/** 複数セットの中で最も高い推定1RM。10回以下のセットがあればそちらを優先する */
export function bestOneRm(
  sets: SetInfo[],
  ex: LoadInfo,
  bodyWeightKg: number | null,
  formula: OneRmFormula,
): OneRm | null {
  const all = sets.map((s) => setOneRm(s, ex, bodyWeightKg, formula)).filter((r) => r !== null)
  const reliable = all.filter((r) => !r.isReference)
  return (reliable.length ? reliable : all).reduce<OneRm | null>((a, b) => (a && a.kg >= b.kg ? a : b), null)
}

/** 強度(%1RM) */
export const intensity = (weight: number, oneRmKg: number) => (weight / oneRmKg) * 100

/** 目標回数に対する重さ(丸める前)。推定1RMの式を逆に解く */
export function weightForReps(oneRmKg: number, reps: number, formula: OneRmFormula): number | null {
  if (reps < 1) return null
  if (reps === 1) return oneRmKg
  if (formula === 'epley') return oneRmKg / (1 + reps / 30)
  return reps < 37 ? (oneRmKg * (37 - reps)) / 36 : null
}

export const roundToIncrement = (kg: number, increment: number) => Math.round(kg / increment) * increment

/** 推奨重量。自重種目は加重分に直し、種目の刻み幅に丸める */
export function recommendedWeight(
  oneRmKg: number,
  targetReps: number,
  ex: LoadInfo & Pick<ExerciseSnapshot, 'increment'>,
  bodyWeightKg: number | null,
  formula: OneRmFormula,
): number | null {
  const weight = weightForReps(oneRmKg, targetReps, formula)
  const own = oneRmWeight(0, ex, bodyWeightKg)
  if (weight === null || own === null) return null
  return Math.max(0, roundToIncrement(weight - own, ex.increment))
}

/** 体重比 = 推定1RM ÷ 体重 */
export const bodyWeightRatio = (oneRmKg: number, bodyWeightKg: number) => oneRmKg / bodyWeightKg

/** 部位別のセット数。主部位を1、補助部位を0.5で数える */
export function setsByMuscle(
  exercises: { sets: Pick<SetRecord, 'kind' | 'completedAt'>[]; snapshot: Pick<ExerciseSnapshot, 'primaryMuscle' | 'secondaryMuscles'> }[],
): Record<Muscle, number> {
  const result: Record<Muscle, number> = { chest: 0, back: 0, shoulders: 0, arms: 0, legs: 0, core: 0 }
  for (const { sets, snapshot } of exercises) {
    const count = sets.filter(isCounted).length
    result[snapshot.primaryMuscle] += count
    for (const m of snapshot.secondaryMuscles) result[m] += count * 0.5
  }
  return result
}

export interface BodyValue {
  value: number
  measured: boolean
}

/** 体脂肪量、除脂肪体重、FFMI。測定値があればそちらを優先する */
export function bodyComposition(
  m: Pick<BodyMeasurement, 'weightKg' | 'bodyFatPct' | 'bodyFatMassKg' | 'leanBodyMassKg'>,
  heightCm: number | null,
): { fatMass: BodyValue | null; leanMass: BodyValue | null; ffmi: number | null } {
  const pick = (measured: number | null, calculated: number | null): BodyValue | null =>
    measured !== null
      ? { value: measured, measured: true }
      : calculated !== null
        ? { value: calculated, measured: false }
        : null
  const fatMass = pick(m.bodyFatMassKg, m.bodyFatPct === null ? null : (m.weightKg * m.bodyFatPct) / 100)
  const leanMass = pick(m.leanBodyMassKg, fatMass && m.weightKg - fatMass.value)
  const ffmi = leanMass && heightCm ? leanMass.value / (heightCm / 100) ** 2 : null
  return { fatMass, leanMass, ffmi }
}
