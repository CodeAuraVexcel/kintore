import { sumVolumes, volumeOf } from '../lib/calc'
import { roundTo } from '../lib/number'
import { brokenRecords, sessionsOf, type RecordKind, type Session } from '../lib/records'
import { db, newId, nowIso } from './db'
import {
  exerciseSnapshotSchema,
  type Exercise,
  type ExerciseSnapshot,
  type LoadType,
  type OneRmFormula,
  type SetRecord,
  type Template,
  type TemplateItem,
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
const workoutTables = [db.templates, db.workouts, db.workoutExercises, db.sets, db.exercises, db.bodyMeasurements]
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

export interface PreviousRecord {
  sets: SetRecord[]
  snapshot: ExerciseSnapshot
  bodyWeightKg: number | null
}

/**
 * 前回の完了済みセット。before より前に始めた完了済みトレーニングのうち、
 * その種目で1セット以上完了している直近のもの。テンプレートの違いは問わない。
 */
export async function getPreviousRecord(
  exerciseId: string,
  loadType: LoadType,
  before: { id: string; startedAt: string },
): Promise<PreviousRecord | null> {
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
    if (sets.length) return { sets, snapshot: own[0]!.snapshot, bodyWeightKg: w.bodyWeightKg }
  }
  return null
}

export const getPreviousSets = async (...args: Parameters<typeof getPreviousRecord>) =>
  (await getPreviousRecord(...args))?.sets ?? []

/** 同じ種類(本番/ウォームアップ)の中で何番目かをそろえて、前回のセットを対応させる */
export function matchPrevious(sets: SetRecord[], previous: SetRecord[]): (SetRecord | null)[] {
  const count = { work: 0, warmup: 0 }
  return sets.map((s) => previous.filter((p) => p.kind === s.kind)[count[s.kind]++] ?? null)
}

/** 完了済みのトレーニングを新しい順に、中身ごとまとめて読む。1件ずつ読むより大幅に速い */
export async function listFullWorkouts(): Promise<FullWorkout[]> {
  return db.transaction('r', db.workouts, db.workoutExercises, db.sets, async () => {
    const [workouts, wes, sets] = await Promise.all([
      listDoneWorkouts(),
      db.workoutExercises.toArray(),
      db.sets.toArray(),
    ])
    const setsBy = Map.groupBy(sets, (s) => s.workoutExerciseId)
    const wesBy = Map.groupBy(wes, (we) => we.workoutId)
    return workouts.map((workout) => ({
      workout,
      exercises: (wesBy.get(workout.id) ?? [])
        .sort(byOrder)
        .map((we) => ({ ...we, sets: (setsBy.get(we.id) ?? []).sort(byOrder) })),
    }))
  })
}

/** その種目を行った完了済みの回を、その種目の分だけ読む */
async function historyOf(exerciseId: string, exceptWorkoutId: string): Promise<Session[]> {
  const wes = await db.workoutExercises.where({ exerciseId }).toArray()
  const workouts = await db.workouts.bulkGet([...new Set(wes.map((we) => we.workoutId))])
  const sets = await db.sets.where('workoutExerciseId').anyOf(wes.map((we) => we.id)).toArray()
  const setsBy = Map.groupBy(sets, (s) => s.workoutExerciseId)
  const full = workouts
    .filter((w): w is Workout => w?.status === 'done' && w.id !== exceptWorkoutId)
    .map((workout) => ({
      workout,
      exercises: wes
        .filter((we) => we.workoutId === workout.id)
        .map((we) => ({ ...we, sets: (setsBy.get(we.id) ?? []).sort(byOrder) })),
    }))
  return sessionsOf(full, exerciseId)
}

/** この回で更新した自己ベストを、種目ごとに返す */
export async function getBrokenRecords(workoutId: string, formula: OneRmFormula) {
  const full = await getFullWorkout(workoutId)
  if (!full) return []
  const ids = [...new Set(full.exercises.map((e) => e.exerciseId))]
  const results = await Promise.all(
    ids.map(async (exerciseId) => {
      const [current] = sessionsOf([full], exerciseId)
      const kinds = current ? brokenRecords(current, await historyOf(exerciseId, workoutId), formula) : []
      return { exerciseId, name: current?.snapshot.name ?? '', kinds }
    }),
  )
  return results.filter((r) => r.kinds.length > 0)
}

/** 今完了したセットで、新しく更新になった自己ベスト。同じ回ですでに知らせたものは含めない */
export async function getRecordsBySet(
  workoutId: string,
  exerciseId: string,
  setId: string,
  formula: OneRmFormula,
): Promise<RecordKind[]> {
  const full = await getFullWorkout(workoutId)
  const [current] = full ? sessionsOf([full], exerciseId) : []
  if (!current) return []
  const history = await historyOf(exerciseId, workoutId)
  const without = { ...current, sets: current.sets.filter((s) => s.id !== setId) }
  const before = brokenRecords(without, history, formula)
  return brokenRecords(current, history, formula).filter((k) => !before.includes(k))
}

/**
 * 薄く表示し、未入力のまま完了したときに記録する値。
 * 前回の同じセット → なければ今回の1つ前の同じ種類のセット → 回数だけはテンプレートの目標。
 */
export function suggestValues(
  sets: SetRecord[],
  previous: SetRecord[],
  index: number,
  loadType: LoadType,
  targetReps: number | null = null,
): SetValues {
  const set = sets[index]
  const prev = matchPrevious(sets, previous)[index]
  const above = sets.slice(0, index).findLast((s) => s.kind === set?.kind && hasValues(s))
  const source = prev ?? above
  const suggested = {
    weight: source?.weight ?? null,
    reps: source?.reps ?? (loadType === 'time' ? null : targetReps),
    seconds: source?.seconds ?? null,
  }
  // 自重種目は加重なし(0kg)が普通なので、手がかりがなければ0とする
  if (loadType === 'bodyweight') suggested.weight ??= 0
  return suggested
}

export const workoutVolume = ({ workout, exercises }: FullWorkout) =>
  sumVolumes(exercises.map((e) => volumeOf(e.sets, e.snapshot, workout.bodyWeightKg)))

// ---- トレーニング ----

export class ActiveWorkoutExistsError extends Error {}

export async function latestWeightAt(at: string) {
  const m = await db.bodyMeasurements.where('measuredAt').belowOrEqual(at).last()
  return m?.weightKg ?? null
}

export type StartFrom = { workoutId: string } | { templateId: string }

/** 新しく始める。過去のトレーニングからなら値も入力済みにし、テンプレートからなら空のセットを用意する */
export async function startWorkout(from?: StartFrom): Promise<string> {
  return db.transaction('rw', workoutTables, async () => {
    if (await getActiveWorkout()) throw new ActiveWorkoutExistsError()
    const startedAt = nowIso()
    const source = from && 'workoutId' in from ? await getFullWorkout(from.workoutId) : null
    const template = from && 'templateId' in from ? await db.templates.get(from.templateId) : undefined
    const workout: Workout = {
      id: newId(),
      startedAt,
      endedAt: null,
      status: 'active',
      templateId: template?.id ?? null,
      templateName: template?.name ?? source?.workout.templateName ?? null,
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
        targetReps: we.targetReps,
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
    for (const item of template?.items ?? []) {
      const exercise = await db.exercises.get(item.exerciseId)
      if (exercise) await addExerciseToWorkout(workout.id, exercise, item)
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

// ---- テンプレートへの反映 ----

/** トレーニングの構成をテンプレートの項目にする。目標回数と休憩は base の同じ種目から引き継ぐ */
export function toTemplateItems(exercises: ExerciseWithSets[], base: TemplateItem[] = []): TemplateItem[] {
  const rest = [...base]
  return exercises.flatMap((we) => {
    const setCount = we.sets.filter((s) => s.kind === 'work').length
    if (setCount === 0) return []
    const at = rest.findIndex((i) => i.exerciseId === we.exerciseId)
    const found = at < 0 ? undefined : rest.splice(at, 1)[0]
    return {
      exerciseId: we.exerciseId,
      setCount,
      targetReps: found?.targetReps ?? null,
      restSec: found?.restSec ?? null,
    }
  })
}

/**
 * 記録中に種目、順番、セット数を変えていたら、反映後のテンプレートを返す。変えていなければ null。
 * 空のセットが片づく前、つまり finishWorkout の前に呼ぶ。
 */
export async function changedTemplate(workoutId: string): Promise<Template | null> {
  const full = await getFullWorkout(workoutId)
  const template = full?.workout.templateId ? await db.templates.get(full.workout.templateId) : undefined
  if (!full || !template) return null
  const items = toTemplateItems(full.exercises, template.items)
  const shape = (list: TemplateItem[]) => list.map((i) => `${i.exerciseId}:${i.setCount}`).join()
  return items.length === 0 || shape(items) === shape(template.items) ? null : { ...template, items }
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

/** 種目を足す。セット数は前回に合わせる(初めてなら3)。テンプレートからなら本番のセット数はその指定に従う */
export async function addExerciseToWorkout(workoutId: string, exercise: Exercise, item?: TemplateItem) {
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
      targetReps: item?.targetReps ?? null,
      snapshot: { ...exerciseSnapshotSchema.parse(exercise), restSec: item?.restSec ?? exercise.restSec },
    })
    const workSets = (n: number) => Array.from({ length: n }, () => 'work' as const)
    const previousKinds = previous.map((p) => p.kind)
    const kinds = item
      ? [...previousKinds.filter((k) => k === 'warmup'), ...workSets(item.setCount)]
      : previousKinds.length
        ? previousKinds
        : workSets(DEFAULT_SET_COUNT)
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

