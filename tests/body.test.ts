import { beforeEach, expect, test } from 'vitest'
import { bigJumps, findWorkoutToLink, hasSameMinute, previousMeasurement, saveMeasurement } from '../src/db/body'
import { BENCH, doneWorkout, measurement, resetDb } from './helpers'

beforeEach(resetDb)

test('終了から3時間以内の測定だけトレーニングに紐づける', async () => {
  const id = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8]]) // 11:00終了
  expect((await findWorkoutToLink('2026-12-01T11:20:00.000Z'))?.id).toBe(id)
  expect(await findWorkoutToLink('2026-12-01T14:01:00.000Z')).toBeNull()
  expect(await findWorkoutToLink('2026-12-01T09:00:00.000Z')).toBeNull()
})

test('大きな変化は5以上離れた項目だけ。空欄は比べない', () => {
  const prev = measurement('2026-12-01T00:00:00.000Z', 70, { bodyFatPct: 18, muscleMassKg: 54 })
  const now = measurement('2026-12-02T00:00:00.000Z', 75, { bodyFatPct: 22.9 })
  expect(bigJumps(now, prev).map((f) => f.key)).toEqual(['weightKg'])
  expect(bigJumps(now, undefined)).toEqual([])
})

test('同じ分の重複を見つけ、自分自身は数えない。前回は直前の測定', async () => {
  const a = measurement('2026-12-01T10:00:05.000Z', 70)
  const b = measurement('2026-12-03T10:00:00.000Z', 71)
  await saveMeasurement(a)
  await saveMeasurement(b)
  expect(await hasSameMinute('2026-12-01T10:00:40.000Z', 'other')).toBe(true)
  expect(await hasSameMinute(a.measuredAt, a.id)).toBe(false)
  expect((await previousMeasurement('2026-12-04T00:00:00.000Z'))?.id).toBe(b.id)
  expect((await previousMeasurement(b.measuredAt, b.id))?.id).toBe(a.id)
})
