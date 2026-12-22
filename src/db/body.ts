import { db } from './db'
import {
  DETAIL_BODY_FIELDS,
  MAIN_BODY_FIELDS,
  type BodyField,
  type BodyMeasurement,
  type Workout,
} from './schema'

/** 終了からこの時間以内の「トレーニング後」の測定は、そのトレーニングに紐づける */
const LINK_WINDOW_MS = 3 * 60 * 60 * 1000

export const listMeasurements = () => db.bodyMeasurements.orderBy('measuredAt').reverse().toArray()

export async function previousMeasurement(before: string, excludeId?: string) {
  return db.bodyMeasurements
    .where('measuredAt')
    .below(before)
    .reverse()
    .filter((m) => m.id !== excludeId)
    .first()
}

export async function findWorkoutToLink(measuredAt: string): Promise<Workout | null> {
  const at = Date.parse(measuredAt)
  const workouts = await db.workouts.where('startedAt').belowOrEqual(measuredAt).reverse().sortBy('startedAt')
  return (
    workouts.find(
      (w) => w.status === 'done' && w.endedAt !== null && at <= Date.parse(w.endedAt) + LINK_WINDOW_MS,
    ) ?? null
  )
}

export function bigJumps(current: BodyMeasurement, previous: BodyMeasurement | undefined): BodyField[] {
  if (!previous) return []
  return [...MAIN_BODY_FIELDS, ...DETAIL_BODY_FIELDS].filter(({ key, jump }) => {
    const a = current[key]
    const b = previous[key]
    return jump !== undefined && a !== null && b !== null && Math.abs(a - b) >= jump
  })
}

/** 同じ分に測った別の記録があるか */
export async function hasSameMinute(measuredAt: string, excludeId: string) {
  const minute = measuredAt.slice(0, 16)
  const hits = await db.bodyMeasurements.where('measuredAt').startsWith(minute).toArray()
  return hits.some((m) => m.id !== excludeId)
}

/**
 * 保存する。体重が未登録のまま始めたトレーニングには、記録中か、紐づく測定のときだけ体重を入れる。
 * すでに体重が入っている過去の記録は変えない。
 */
export async function saveMeasurement(m: BodyMeasurement) {
  await db.transaction('rw', db.bodyMeasurements, db.workouts, async () => {
    await db.bodyMeasurements.put(m)
    await db.workouts
      .filter((w) => w.bodyWeightKg === null && (w.id === m.workoutId || w.status === 'active'))
      .modify({ bodyWeightKg: m.weightKg })
  })
}

export async function deleteMeasurement(id: string) {
  const m = await db.bodyMeasurements.get(id)
  await db.bodyMeasurements.delete(id)
  return async () => {
    if (m) await db.bodyMeasurements.put(m)
  }
}
