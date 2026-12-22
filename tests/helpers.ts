import { db, newId } from '../src/db/db'
import type { BodyMeasurement, SetRecord } from '../src/db/schema'
import { seedId } from '../src/db/seed'
import { addExerciseToWorkout, completeSet, finishWorkout, getFullWorkout, startWorkout } from '../src/db/workouts'

export const BENCH = seedId(1)
export const PULLUP = seedId(12)
export const PLANK = seedId(41)

export async function resetDb() {
  await db.delete()
  await db.open()
}

export async function addExercise(workoutId: string, exerciseId: string) {
  await addExerciseToWorkout(workoutId, (await db.exercises.get(exerciseId))!)
  return (await getFullWorkout(workoutId))!.exercises.at(-1)!
}

/** 完了済みのトレーニングを1回分作る */
export async function doneWorkout(startedAt: string, exerciseId: string, values: [number, number][]) {
  const id = await startWorkout()
  const we = await addExercise(id, exerciseId)
  for (const [i, [weight, reps]] of values.entries())
    await completeSet(we.sets[i]!.id, we.snapshot.loadType, { weight, reps, seconds: null })
  await finishWorkout(id)
  const endedAt = new Date(Date.parse(startedAt) + 3_600_000).toISOString()
  await db.workouts.update(id, { startedAt, endedAt })
  return id
}

export const makeSet = (patch: Partial<SetRecord>): SetRecord => ({
  id: newId(),
  workoutExerciseId: newId(),
  order: 0,
  kind: 'work',
  weight: null,
  reps: null,
  seconds: null,
  rpe: null,
  completedAt: null,
  ...patch,
})

export const measurement = (measuredAt: string, weightKg: number, patch: Partial<BodyMeasurement> = {}): BodyMeasurement => ({
  id: newId(),
  measuredAt,
  timing: 'postWorkout',
  workoutId: null,
  weightKg,
  bodyFatPct: null,
  muscleMassKg: null,
  skeletalMuscleKg: null,
  bmi: null,
  leanBodyMassKg: null,
  bodyFatMassKg: null,
  waterPct: null,
  boneMassKg: null,
  proteinPct: null,
  bmrKcal: null,
  visceralFat: null,
  subcutaneousFatPct: null,
  bodyAge: null,
  heartRate: null,
  bodyType: null,
  source: 'manual',
  ...patch,
})
