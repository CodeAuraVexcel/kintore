import { z } from 'zod'
import { db, getSettings } from './db'
import {
  ADDED_IN_V2,
  bodyMeasurementSchema,
  exerciseSchema,
  setSchema,
  settingsSchema,
  templateSchema,
  workoutExerciseSchema,
  workoutSchema,
} from './schema'

/** バックアップの形式番号。形を変えたら1つ上げ、migrate に変換を足す */
export const BACKUP_VERSION = 2
const APP_ID = 'kintore'

const dataSchema = z.object({
  exercises: z.array(exerciseSchema),
  templates: z.array(templateSchema),
  workouts: z.array(workoutSchema),
  workoutExercises: z.array(workoutExerciseSchema),
  sets: z.array(setSchema),
  bodyMeasurements: z.array(bodyMeasurementSchema),
  settings: settingsSchema,
})
const backupSchema = z.object({
  app: z.literal(APP_ID),
  formatVersion: z.literal(BACKUP_VERSION),
  exportedAt: z.iso.datetime(),
  data: dataSchema,
})

export type BackupData = z.infer<typeof dataSchema>
export type Backup = z.infer<typeof backupSchema>

export class BackupError extends Error {}

const tables = [
  db.exercises,
  db.templates,
  db.workouts,
  db.workoutExercises,
  db.sets,
  db.bodyMeasurements,
  db.settings,
]

export async function createBackup(): Promise<Backup> {
  return db.transaction('r', tables, async () => {
    const exportedAt = new Date().toISOString()
    return {
      app: APP_ID,
      formatVersion: BACKUP_VERSION,
      exportedAt,
      data: {
        exercises: await db.exercises.toArray(),
        templates: await db.templates.toArray(),
        workouts: await db.workouts.toArray(),
        workoutExercises: await db.workoutExercises.toArray(),
        sets: await db.sets.toArray(),
        bodyMeasurements: await db.bodyMeasurements.toArray(),
        // このファイル自体が最新のバックアップなので、復元後に催促されないようにする
        settings: { ...(await getSettings()), lastBackupAt: exportedAt },
      },
    }
  })
}

/** 古い形式を1段ずつ今の形式に直す。中身の検証はこの後で行う */
function migrate(raw: { formatVersion: number; data?: unknown }): unknown {
  if (raw.formatVersion >= 2 || typeof raw.data !== 'object' || raw.data === null) return raw
  const data: Record<string, unknown> = { ...raw.data }
  for (const [table, added] of Object.entries(ADDED_IN_V2)) {
    const rows = data[table]
    data[table] = Array.isArray(rows)
      ? rows.map((row) => ({ ...added, ...row }))
      : { ...added, ...(rows as object) }
  }
  return { ...raw, formatVersion: 2, data }
}

export function parseBackup(text: string): Backup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BackupError('ファイルを読み取れませんでした。バックアップのファイルか確認してください。')
  }
  const head = z.object({ app: z.literal(APP_ID), formatVersion: z.number().int().positive() }).loose().safeParse(raw)
  if (!head.success) throw new BackupError('このアプリのバックアップファイルではありません。')
  if (head.data.formatVersion > BACKUP_VERSION)
    throw new BackupError('新しい版のアプリで作られたファイルです。アプリを更新してから復元してください。')
  const result = backupSchema.safeParse(migrate(head.data))
  if (!result.success) {
    const where = result.error.issues[0]?.path.join('.') ?? ''
    throw new BackupError(`ファイルの中身が壊れているため復元できません。(${where})`)
  }
  checkReferences(result.data.data)
  return result.data
}

function checkReferences(d: BackupData) {
  const idSet = (rows: { id: string }[]) => {
    const ids = new Set(rows.map((r) => r.id))
    if (ids.size !== rows.length) throw new BackupError('同じIDの記録が重なっているため復元できません。')
    return ids
  }
  const exercises = idSet(d.exercises)
  const workouts = idSet(d.workouts)
  const workoutExercises = idSet(d.workoutExercises)
  idSet(d.templates)
  idSet(d.sets)
  idSet(d.bodyMeasurements)
  const linked =
    d.workoutExercises.every((we) => workouts.has(we.workoutId) && exercises.has(we.exerciseId)) &&
    d.templates.every((t) => t.items.every((i) => exercises.has(i.exerciseId))) &&
    d.sets.every((s) => workoutExercises.has(s.workoutExerciseId)) &&
    d.bodyMeasurements.every((m) => m.workoutId === null || workouts.has(m.workoutId)) &&
    d.workouts.filter((w) => w.status === 'active').length <= 1
  if (!linked) throw new BackupError('記録どうしのつながりが壊れているため復元できません。')
}

export interface Counts {
  workouts: number
  sets: number
  bodyMeasurements: number
  exercises: number
}

export const countBackup = ({ data }: Backup): Counts => ({
  workouts: data.workouts.length,
  sets: data.sets.length,
  bodyMeasurements: data.bodyMeasurements.length,
  exercises: data.exercises.length,
})

/** すべて置き換える。途中で失敗したら、まとめて元の状態に戻る */
export async function restoreReplace({ data }: Backup) {
  await db.transaction('rw', tables, async () => {
    for (const t of tables) await t.clear()
    await db.exercises.bulkAdd(data.exercises)
    await db.templates.bulkAdd(data.templates)
    await db.workouts.bulkAdd(data.workouts)
    await db.workoutExercises.bulkAdd(data.workoutExercises)
    await db.sets.bulkAdd(data.sets)
    await db.bodyMeasurements.bulkAdd(data.bodyMeasurements)
    await db.settings.put(data.settings)
  })
}

/** 端末にない記録だけを足す。同じIDは端末側を残し、設定も端末側を残す */
export async function restoreMerge({ data }: Backup): Promise<Counts> {
  return db.transaction('rw', tables, async () => {
    const missing = async <T extends { id: string }>(
      table: { toCollection(): { primaryKeys(): PromiseLike<string[]> } },
      rows: T[],
    ) => {
      const existing = new Set(await table.toCollection().primaryKeys())
      return rows.filter((r) => !existing.has(r.id))
    }
    const exercises = await missing(db.exercises, data.exercises)
    const templates = await missing(db.templates, data.templates)
    const workouts = await missing(db.workouts, data.workouts)
    const bodyMeasurements = await missing(db.bodyMeasurements, data.bodyMeasurements)
    // 中身は新しく足すトレーニングの分だけ。端末で消したセットを復活させないため
    const workoutIds = new Set(workouts.map((w) => w.id))
    const workoutExercises = data.workoutExercises.filter((we) => workoutIds.has(we.workoutId))
    const weIds = new Set(workoutExercises.map((we) => we.id))
    const sets = data.sets.filter((s) => weIds.has(s.workoutExerciseId))

    // 記録中は1つまで。端末に記録中があれば、足す側は最後のセットの時刻で終了扱いにする
    const hasActive = (await db.workouts.where({ status: 'active' }).count()) > 0
    await db.workouts.bulkAdd(
      workouts.map((w) =>
        w.status === 'active' && hasActive
          ? { ...w, status: 'done' as const, endedAt: activeEnd(w.id) ?? w.startedAt }
          : w,
      ),
    )
    function activeEnd(workoutId: string) {
      const own = new Set(workoutExercises.filter((we) => we.workoutId === workoutId).map((we) => we.id))
      return sets
        .filter((s) => own.has(s.workoutExerciseId) && s.completedAt)
        .map((s) => s.completedAt)
        .sort()
        .at(-1)
    }
    await db.exercises.bulkAdd(exercises)
    await db.templates.bulkAdd(templates)
    await db.workoutExercises.bulkAdd(workoutExercises)
    await db.sets.bulkAdd(sets)
    await db.bodyMeasurements.bulkAdd(bodyMeasurements)
    return {
      workouts: workouts.length,
      sets: sets.length,
      bodyMeasurements: bodyMeasurements.length,
      exercises: exercises.length,
    }
  })
}
