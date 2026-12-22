import { roundTo } from '../lib/number'
import { db, newId, nowIso } from './db'
import {
  exerciseSnapshotSchema,
  type Exercise,
  type LoadType,
  type SetRecord,
  type Workout,
  type WorkoutExercise,
} from './schema'

export interface ExerciseWithSets extends WorkoutExercise {
  sets: SetRecord[]
}
export interface FullWorkout {
  workout: Workout
  exercises: ExerciseWithSets[]
}
export type SetValues = Pick<SetRecord, 'weight' | 'reps' | 'seconds'>
export type SetField = keyof SetValues

const DEFAULT_SET_COUNT = 3
const workoutTables = [db.workouts, db.workoutExercises, db.sets, db.exercises, db.bodyMeasurements]
const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order

export const isDone = (s: SetRecord) => s.completedAt !== null

/** その種目で入力する欄 */
export const fieldsOf = (loadType: LoadType): SetField[] =>
  loadType === 'time' ? ['seconds'] : ['weight', 'reps']

export const hasValues = (s: SetValues) => s.weight !== null || s.reps !== null || s.seconds !== null

// ---- 読み出し ----

async function setsOf(workoutExerciseId: string) {
  return (await db.sets.where({ workoutExerciseId }).toArray()).sort(byOrder)
}

export async function getFullWorkout(workoutId: string): Promise<FullWorkout | null> {
  const workout = await db.workouts.get(workoutId)
  if (!workout) return null
  const wes = (await db.workoutExercises.where({ workoutId }).toArray()).sort(byOrder)
  const exercises = await Promise.all(wes.map(async (we) => ({ ...we, sets: await setsOf(we.id) })))
  return { workout, exercises }
}

export const getActiveWorkout = () => db.workouts.where({ status: 'active' }).first()

export async function listDoneWorkouts() {
  const all = await db.workouts.orderBy('startedAt').reverse().toArray()
  return all.filter((w) => w.status === 'done')
}

/**
 * 前回の完了済みセット。before より前に始めた完了済みトレーニングのうち、
 * その種目で1セット以上完了している直近のもの。テンプレートの違いは問わない。
 */
export async function getPreviousSets(
  exerciseId: string,
  loadType: LoadType,
  before: { id: string; startedAt: string },
): Promise<SetRecord[]> {
  const wes = (await db.workoutExercises.where({ exerciseId }).toArray()).filter(
    (we) => we.workoutId !== before.id && we.snapshot.loadType === loadType,
  )
  const workouts = await db.workouts.bulkGet([...new Set(wes.map((we) => we.workoutId))])
  const candidates = workouts
    .filter((w): w is Workout => !!w && w.status === 'done' && w.startedAt < before.startedAt)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  for (const w of candidates) {
    const own = wes.filter((we) => we.workoutId === w.id).sort(byOrder)
    const sets = (await Promise.all(own.map((we) => setsOf(we.id)))).flat().filter(isDone)
    if (sets.length) return sets
  }
  return []
}

/** 同じ種類(本番/ウォームアップ)の中で何番目かをそろえて、前回のセットを対応させる */
export function matchPrevious(sets: SetRecord[], previous: SetRecord[]): (SetRecord | null)[] {
  const count = { work: 0, warmup: 0 }
  return sets.map((s) => previous.filter((p) => p.kind === s.kind)[count[s.kind]++] ?? null)
}

/**
 * 薄く表示し、未入力のまま完了したときに記録する値。
 * 前回の同じセット → なければ今回の1つ前の同じ種類のセット。
 */
export function suggestValues(
  sets: SetRecord[],
  previous: SetRecord[],
  index: number,
  loadType: LoadType,
): SetValues {
  const set = sets[index]
  const prev = matchPrevious(sets, previous)[index]
  const above = sets.slice(0, index).findLast((s) => s.kind === set?.kind && hasValues(s))
  const source = prev ?? above
  const suggested = {
    weight: source?.weight ?? null,
    reps: source?.reps ?? null,
    seconds: source?.seconds ?? null,
  }
  // 自重種目は加重なし(0kg)が普通なので、手がかりがなければ0とする
  if (loadType === 'bodyweight') suggested.weight ??= 0
  return suggested
}

// ---- トレーニング ----

export class ActiveWorkoutExistsError extends Error {}

export async function latestWeightAt(at: string) {
  const m = await db.bodyMeasurements.where('measuredAt').belowOrEqual(at).last()
  return m?.weightKg ?? null
}

/** 新しく始める。copyFrom があれば、その回の種目と値を入力済みの状態で用意する */
export async function startWorkout(copyFrom?: string): Promise<string> {
  return db.transaction('rw', workoutTables, async () => {
    if (await getActiveWorkout()) throw new ActiveWorkoutExistsError()
    const startedAt = nowIso()
    const source = copyFrom ? await getFullWorkout(copyFrom) : null
    const workout: Workout = {
      id: newId(),
      startedAt,
      endedAt: null,
      status: 'active',
      templateName: source?.workout.templateName ?? null,
      bodyWeightKg: await latestWeightAt(startedAt),
      note: '',
    }
    await db.workouts.add(workout)
    for (const [order, we] of (source?.exercises ?? []).entries()) {
      const exercise = await db.exercises.get(we.exerciseId)
      const id = newId()
      await db.workoutExercises.add({
        id,
        workoutId: workout.id,
        exerciseId: we.exerciseId,
        order,
        note: '',
        snapshot: exercise ? exerciseSnapshotSchema.parse(exercise) : we.snapshot,
      })
      const sameType = !exercise || exercise.loadType === we.snapshot.loadType
      await db.sets.bulkAdd(
        we.sets.filter(isDone).map((s, i) => ({
          ...blankSet(id, i, s.kind),
          ...(sameType && { weight: s.weight, reps: s.reps, seconds: s.seconds }),
        })),
      )
    }
    return workout.id
  })
}

/** 空のままの未完了セットと、セットもメモもない種目を片づける */
async function tidyWorkout(workoutId: string) {
  const full = await getFullWorkout(workoutId)
  for (const we of full?.exercises ?? []) {
    const blank = we.sets.filter((s) => !isDone(s) && !hasValues(s))
    await db.sets.bulkDelete(blank.map((s) => s.id))
    if (blank.length === we.sets.length && !we.note.trim()) await db.workoutExercises.delete(we.id)
  }
}

export async function finishWorkout(workoutId: string) {
  await db.transaction('rw', workoutTables, async () => {
    const w = await db.workouts.get(workoutId)
    if (w?.status !== 'active') return
    await tidyWorkout(workoutId)
    await db.workouts.update(workoutId, { status: 'done', endedAt: nowIso() })
  })
}

/** 完了済みの記録の修正を終える */
export const finishEditing = (workoutId: string) =>
  db.transaction('rw', workoutTables, () => tidyWorkout(workoutId))

export async function updateWorkout(
  id: string,
  patch: Partial<Pick<Workout, 'note' | 'startedAt' | 'endedAt'>>,
) {
  await db.workouts.update(id, patch)
}

export async function deleteWorkout(workoutId: string) {
  await db.transaction('rw', workoutTables, async () => {
    const weIds = await db.workoutExercises.where({ workoutId }).primaryKeys()
    await db.sets.where('workoutExerciseId').anyOf(weIds).delete()
    await db.workoutExercises.bulkDelete(weIds)
    await db.bodyMeasurements.where({ workoutId }).modify({ workoutId: null })
    await db.workouts.delete(workoutId)
  })
}

// ---- 種目 ----

const blankSet = (workoutExerciseId: string, order: number, kind: SetRecord['kind']): SetRecord => ({
  id: newId(),
  workoutExerciseId,
  order,
  kind,
  weight: null,
  reps: null,
  seconds: null,
  rpe: null,
  completedAt: null,
})

const nextOrder = (items: { order: number }[]) => Math.max(-1, ...items.map((i) => i.order)) + 1

/** 種目を足す。セット数は前回に合わせる(初めてなら3) */
export async function addExerciseToWorkout(workoutId: string, exercise: Exercise) {
  await db.transaction('rw', workoutTables, async () => {
    const workout = await db.workouts.get(workoutId)
    if (!workout) return
    const previous = await getPreviousSets(exercise.id, exercise.loadType, workout)
    const siblings = await db.workoutExercises.where({ workoutId }).toArray()
    const id = newId()
    await db.workoutExercises.add({
      id,
      workoutId,
      exerciseId: exercise.id,
      order: nextOrder(siblings),
      note: '',
      snapshot: exerciseSnapshotSchema.parse(exercise),
    })
    const kinds = previous.length
      ? previous.map((p) => p.kind)
      : Array.from({ length: DEFAULT_SET_COUNT }, () => 'work' as const)
    await db.sets.bulkAdd(kinds.map((kind, i) => blankSet(id, i, kind)))
  })
}

export async function updateWorkoutExerciseNote(id: string, note: string) {
  await db.workoutExercises.update(id, { note })
}

export async function moveWorkoutExercise(id: string, direction: -1 | 1) {
  await db.transaction('rw', db.workoutExercises, async () => {
    const target = await db.workoutExercises.get(id)
    if (!target) return
    const list = (await db.workoutExercises.where({ workoutId: target.workoutId }).toArray()).sort(byOrder)
    const from = list.findIndex((we) => we.id === id)
    const other = list[from + direction]
    if (!other) return
    await db.workoutExercises.update(id, { order: other.order })
    await db.workoutExercises.update(other.id, { order: target.order })
  })
}

/** 戻り値を呼ぶと元に戻る */
export async function removeWorkoutExercise(id: string) {
  return db.transaction('rw', db.workoutExercises, db.sets, async () => {
    const we = await db.workoutExercises.get(id)
    const sets = await setsOf(id)
    await db.sets.bulkDelete(sets.map((s) => s.id))
    await db.workoutExercises.delete(id)
    return async () => {
      await db.transaction('rw', db.workoutExercises, db.sets, async () => {
        if (!we) return
        await db.workoutExercises.put(we)
        await db.sets.bulkPut(sets)
      })
    }
  })
}

// ---- セット ----

export async function addSet(workoutExerciseId: string) {
  return db.transaction('rw', db.sets, async () => {
    const sets = await setsOf(workoutExerciseId)
    const set = blankSet(workoutExerciseId, nextOrder(sets), 'work')
    await db.sets.add(set)
    return set.id
  })
}

export async function updateSet(id: string, patch: Partial<Pick<SetRecord, SetField | 'kind' | 'rpe'>>) {
  await db.sets.update(id, patch)
}

/** ±ボタン。続けて押しても取りこぼさないよう、保存済みの値から計算する */
export async function stepSet(
  id: string,
  field: SetField,
  delta: number,
  fallback: number | null,
  min: number,
) {
  await db.transaction('rw', db.sets, async () => {
    const set = await db.sets.get(id)
    if (!set) return
    const base = set[field] ?? fallback ?? 0
    await db.sets.update(id, { [field]: Math.max(min, roundTo(base + delta, 3)) })
  })
}

/** 未入力の欄を suggested で埋めて完了にする。足りない欄があれば完了せず、その欄を返す */
export async function completeSet(
  id: string,
  loadType: LoadType,
  suggested: SetValues,
  completedAt = nowIso(),
): Promise<SetField | null> {
  return db.transaction('rw', db.sets, async () => {
    const set = await db.sets.get(id)
    if (!set) return null
    const values: SetValues = { weight: null, reps: null, seconds: null }
    for (const field of fieldsOf(loadType)) {
      const value = set[field] ?? suggested[field]
      if (value === null || (field !== 'weight' && value <= 0)) return field
      values[field] = value
    }
    await db.sets.update(id, { ...values, completedAt })
    return null
  })
}

export async function uncompleteSet(id: string) {
  await db.sets.update(id, { completedAt: null })
}

export async function removeSet(id: string) {
  const set = await db.sets.get(id)
  await db.sets.delete(id)
  return async () => {
    if (set) await db.sets.put(set)
  }
}

/** 前回の全セットを、未完了のセットへまとめて入れる(足りない分は増やす)。戻り値を呼ぶと元に戻る */
export async function copyPrevious(workoutExerciseId: string, previous: SetRecord[]) {
  return db.transaction('rw', db.sets, async () => {
    const before = await setsOf(workoutExerciseId)
    const added: string[] = []
    for (const kind of ['warmup', 'work'] as const) {
      const targets = before.filter((s) => s.kind === kind)
      for (const [i, p] of previous.filter((s) => s.kind === kind).entries()) {
        const values = { weight: p.weight, reps: p.reps, seconds: p.seconds }
        const target = targets[i]
        if (target) {
          if (!isDone(target)) await db.sets.update(target.id, values)
        } else {
          const set = { ...blankSet(workoutExerciseId, nextOrder(await setsOf(workoutExerciseId)), kind), ...values }
          await db.sets.add(set)
          added.push(set.id)
        }
      }
    }
    return async () => {
      await db.transaction('rw', db.sets, async () => {
        // コピー後に完了したセットは、元に戻しても残す
        const current = new Map((await setsOf(workoutExerciseId)).map((s) => [s.id, s]))
        const open = (sid: string) => {
          const s = current.get(sid)
          return !!s && !isDone(s)
        }
        await db.sets.bulkDelete(added.filter(open))
        await db.sets.bulkPut(before.filter((s) => open(s.id)))
      })
    }
  })
}

