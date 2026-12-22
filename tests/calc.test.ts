import { describe, expect, test } from 'vitest'
import {
  averageWeight,
  bestOneRm,
  bodyComposition,
  bodyWeightRatio,
  estimateOneRm,
  intensity,
  loadPerRep,
  oneRmWeight,
  recommendedWeight,
  setsByMuscle,
  volumeOf,
  volumePerMinute,
  weightForReps,
} from '../src/lib/calc'

const ex = (patch: object = {}) => ({
  loadType: 'total' as const,
  unilateral: false,
  bodyweightFactor: 1,
  increment: 2.5,
  ...patch,
})
const set = (weight: number, reps: number, patch: object = {}) => ({
  kind: 'work' as const,
  weight,
  reps,
  completedAt: '2026-12-01T00:00:00.000Z',
  ...patch,
})

describe('SPEC 7章「必ず通すテスト」', () => {
  test('80kg×8回、Epley → 101.3kg', () => expect(estimateOneRm(80, 8, 'epley')!.toFixed(1)).toBe('101.3'))
  test('80kg×8回、Brzycki → 99.3kg', () => expect(estimateOneRm(80, 8, 'brzycki')!.toFixed(1)).toBe('99.3'))
  test('100kg×1回、両方の式 → 100.0kg', () => {
    expect(estimateOneRm(100, 1, 'epley')).toBe(100)
    expect(estimateOneRm(100, 1, 'brzycki')).toBe(100)
  })
  test('80kg×8回×3セット(バーベル) → 1,920kg', () =>
    expect(volumeOf([set(80, 8), set(80, 8), set(80, 8)], ex(), null).kg).toBe(1920))
  test('ダンベル片手20kg×10回、両手同時 → 400kg', () =>
    expect(volumeOf([set(20, 10)], ex({ loadType: 'dumbbell' }), null).kg).toBe(400))
  test('Epleyの1RMから10回の推奨重量 → 76.0kgを丸めて75kg', () => {
    const rm = estimateOneRm(80, 8, 'epley')!
    expect(weightForReps(rm, 10, 'epley')!.toFixed(1)).toBe('76.0')
    expect(recommendedWeight(rm, 10, ex(), null, 'epley')).toBe(75)
  })
  test('体重70kg、体脂肪率18%、身長172cm → 12.6kg、57.4kg、19.4', () => {
    const c = bodyComposition({ weightKg: 70, bodyFatPct: 18, bodyFatMassKg: null, leanBodyMassKg: null }, 172)
    expect(c.fatMass!.value.toFixed(1)).toBe('12.6')
    expect(c.leanMass!.value.toFixed(1)).toBe('57.4')
    expect(c.ffmi!.toFixed(1)).toBe('19.4')
    expect(c.leanMass!.measured).toBe(false)
  })
})

test('重さの種類ごとの負荷', () => {
  expect(loadPerRep(20, ex({ loadType: 'dumbbell', unilateral: true }), null)).toBe(20)
  expect(loadPerRep(10, ex({ loadType: 'bodyweight' }), 70)).toBe(80)
  expect(loadPerRep(0, ex({ loadType: 'bodyweight', bodyweightFactor: 0.65 }), 70)).toBeCloseTo(45.5)
  expect(loadPerRep(20, ex({ loadType: 'assisted' }), 70)).toBe(50)
  expect(loadPerRep(0, ex({ loadType: 'bodyweight' }), null)).toBeNull()
  expect(loadPerRep(0, ex({ loadType: 'time' }), 70)).toBeNull()
})

test('片手種目の総挙上量は左右の合計', () => {
  const v = volumeOf([set(20, 10)], ex({ loadType: 'dumbbell', unilateral: true }), null)
  expect(v).toMatchObject({ kg: 400, reps: 20 })
  expect(averageWeight(v)).toBe(20)
})

test('ウォームアップと未完了は集計に入れず、体重が未登録なら計算しない', () => {
  const sets = [set(40, 10, { kind: 'warmup' }), set(80, 5), set(80, 5, { completedAt: null })]
  expect(volumeOf(sets, ex(), null)).toEqual({ kg: 400, reps: 5, missingBodyWeight: false })
  expect(volumeOf([set(0, 10)], ex({ loadType: 'bodyweight' }), null)).toEqual({ kg: 0, reps: 0, missingBodyWeight: true })
  expect(averageWeight({ kg: 0, reps: 0, missingBodyWeight: false })).toBeNull()
})

test('推定1RM: 10回超は参考値で、10回以下があればそちらを使う', () => {
  expect(bestOneRm([set(60, 20)], ex(), null, 'epley')).toEqual({ kg: expect.closeTo(100), isReference: true })
  expect(bestOneRm([set(60, 20), set(60, 3)], ex(), null, 'epley')).toEqual({ kg: expect.closeTo(66), isReference: false })
  expect(bestOneRm([set(80, 5, { kind: 'warmup' })], ex(), null, 'epley')).toBeNull()
  expect(bestOneRm([set(20, 5)], ex({ loadType: 'assisted' }), 70, 'epley')).toBeNull()
  expect(bestOneRm([set(0, 3)], ex({ loadType: 'bodyweight' }), 70, 'epley')!.kg).toBeCloseTo(77)
  expect(estimateOneRm(20, 37, 'brzycki')).toBeNull()
})

test('推奨重量: 自重は加重分に直し、マイナスにしない。1回なら1RMそのもの', () => {
  const pullup = ex({ loadType: 'bodyweight' })
  expect(oneRmWeight(20, pullup, 70)).toBe(90)
  expect(recommendedWeight(120, 10, pullup, 70, 'epley')).toBe(20)
  expect(recommendedWeight(80, 10, pullup, 70, 'epley')).toBe(0)
  expect(recommendedWeight(100, 1, ex(), null, 'brzycki')).toBe(100)
  expect(weightForReps(estimateOneRm(80, 8, 'brzycki')!, 8, 'brzycki')).toBeCloseTo(80)
})

test('強度、体重比、密度、部位別セット数', () => {
  expect(intensity(80, 100)).toBe(80)
  expect(bodyWeightRatio(105, 70)).toBe(1.5)
  expect(volumePerMinute(6000, '2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z')).toBe(100)
  expect(volumePerMinute(6000, '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:30.000Z')).toBeNull()
  const snapshot = { primaryMuscle: 'chest' as const, secondaryMuscles: ['arms' as const, 'shoulders' as const] }
  const counts = setsByMuscle([{ snapshot, sets: [set(80, 8), set(80, 8), set(80, 8), set(40, 8, { kind: 'warmup' })] }])
  expect(counts).toMatchObject({ chest: 3, arms: 1.5, shoulders: 1.5, legs: 0 })
})

test('体組成: 測定値を優先し、体脂肪率がなければ計算しない', () => {
  const m = { weightKg: 70, bodyFatPct: 18, bodyFatMassKg: null, leanBodyMassKg: 58 }
  expect(bodyComposition(m, null)).toMatchObject({ leanMass: { value: 58, measured: true }, ffmi: null })
  const none = { weightKg: 70, bodyFatPct: null, bodyFatMassKg: null, leanBodyMassKg: null }
  expect(bodyComposition(none, 172)).toEqual({ fatMass: null, leanMass: null, ffmi: null })
})
