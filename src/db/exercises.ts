import { db } from './db'
import { exerciseSnapshotSchema, type Exercise } from './schema'

/** 記録かテンプレートで使われているか */
export const isInUse = async (exerciseId: string) =>
  (await db.workoutExercises.where({ exerciseId }).count()) > 0 ||
  (await db.templates.filter((t) => t.items.some((i) => i.exerciseId === exerciseId)).count()) > 0

/** 種目を保存する。記録中のトレーニングにだけ反映し、過去の記録は変えない */
export async function saveExercise(exercise: Exercise) {
  await db.transaction('rw', db.exercises, db.workouts, db.workoutExercises, db.sets, async () => {
    await db.exercises.put(exercise)
    const active = await db.workouts.where({ status: 'active' }).first()
    if (!active) return
    const wes = await db.workoutExercises.where({ exerciseId: exercise.id }).toArray()
    for (const we of wes.filter((w) => w.workoutId === active.id)) {
      const done = await db.sets
        .where({ workoutExerciseId: we.id })
        .filter((s) => s.completedAt !== null)
        .count()
      const { name, increment, restSec } = exercise
      // 完了済みのセットがあれば、重さの意味が変わる項目は変えない
      const snapshot = done
        ? { ...we.snapshot, name, increment, restSec }
        : exerciseSnapshotSchema.parse(exercise)
      await db.workoutExercises.update(we.id, { snapshot })
    }
  })
}

export async function setExerciseHidden(id: string, hidden: boolean) {
  await db.exercises.update(id, { hidden })
}

/** 使われていない種目だけ削除できる。削除したら true */
export async function deleteExercise(id: string) {
  return db.transaction('rw', db.exercises, db.workoutExercises, db.templates, async () => {
    if (await isInUse(id)) return false
    await db.exercises.delete(id)
    return true
  })
}
