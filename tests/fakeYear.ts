import { SEED_EXERCISES } from '../src/db/seed'

// 1年分(週4回)の仮データ。テストの中だけで使う。
const id = (kind: number, n: number) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`

export function fakeYearBackup(now: Date) {
  const plans = [[1, 4, 7, 21, 23, 30], [12, 15, 14, 17, 28, 29], [33, 34, 36, 37, 40, 43], [2, 20, 25, 16, 27, 41]]
  const workouts = [], workoutExercises = [], sets = [], bodyMeasurements = []
  let we = 0
  let st = 0
  for (let day = 365; day >= 1; day--) {
    const start = new Date(now.getTime() - day * 86_400_000)
    const slot = [1, 2, 4, 6].indexOf(start.getDay())
    if (slot < 0) continue
    const w = id(1, day)
    const at = (min: number) => new Date(start.getTime() + min * 60_000).toISOString()
    const progress = (365 - day) / 365
    workouts.push({ id: w, startedAt: at(0), endedAt: at(70), status: 'done', templateId: null, templateName: null, bodyWeightKg: 70, note: '' })
    for (const [order, no] of plans[slot]!.entries()) {
      const { id: exerciseId, hidden: _hidden, ...snapshot } = SEED_EXERCISES[no - 1]!
      const weId = id(2, ++we)
      workoutExercises.push({ id: weId, workoutId: w, exerciseId, order, note: '', targetReps: null, snapshot })
      const time = snapshot.loadType === 'time'
      for (let i = 0; i < 4; i++)
        sets.push({
          id: id(3, ++st), workoutExerciseId: weId, order: i, kind: i === 0 ? 'warmup' : 'work',
          weight: time ? null : snapshot.loadType === 'bodyweight' ? 0 : Math.round((40 + progress * 30 + (day % 3)) / 2.5) * 2.5,
          reps: time ? null : 8 + ((day + i) % 5), seconds: time ? 60 : null, rpe: null, completedAt: at(order * 10 + i * 2),
        })
    }
    bodyMeasurements.push({
      id: id(4, day), measuredAt: at(75), timing: 'postWorkout', workoutId: w, weightKg: 72 - progress * 3 + (day % 4) * 0.3,
      bodyFatPct: 20 - progress * 3, muscleMassKg: 54 + progress, skeletalMuscleKg: 31 + progress, bmi: null, leanBodyMassKg: null,
      bodyFatMassKg: null, waterPct: null, boneMassKg: null, proteinPct: null, bmrKcal: null, visceralFat: null,
      subcutaneousFatPct: null, bodyAge: null, heartRate: null, bodyType: null, source: 'manual',
    })
  }
  return {
    app: 'kintore', formatVersion: 2, exportedAt: now.toISOString(),
    data: {
      exercises: SEED_EXERCISES, templates: [], workouts, workoutExercises, sets, bodyMeasurements,
      settings: { id: 'app', theme: 'dark', showRpe: false, heightCm: 172, oneRmFormula: 'epley', autoTimer: true, lastBackupAt: null },
    },
  }
}
