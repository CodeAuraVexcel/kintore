import Dexie, { type EntityTable } from 'dexie'
import {
  ADDED_IN_V2,
  DEFAULT_SETTINGS,
  type BodyMeasurement,
  type Exercise,
  type SetRecord,
  type Settings,
  type Template,
  type Workout,
  type WorkoutExercise,
} from './schema'
import { SEED_EXERCISES } from './seed'

class AppDB extends Dexie {
  exercises!: EntityTable<Exercise, 'id'>
  templates!: EntityTable<Template, 'id'>
  workouts!: EntityTable<Workout, 'id'>
  workoutExercises!: EntityTable<WorkoutExercise, 'id'>
  sets!: EntityTable<SetRecord, 'id'>
  bodyMeasurements!: EntityTable<BodyMeasurement, 'id'>
  settings!: EntityTable<Settings, 'id'>

  constructor() {
    super('kintore')
    // 公開後は書き換えない。変更時は次の version を足して移行処理を書く。
    this.version(1).stores({
      exercises: 'id',
      templates: 'id',
      workouts: 'id, startedAt, status',
      workoutExercises: 'id, workoutId, exerciseId',
      sets: 'id, workoutExerciseId',
      bodyMeasurements: 'id, measuredAt, workoutId',
      settings: 'id',
    })
    this.version(2).upgrade(async (tx) => {
      for (const [table, added] of Object.entries(ADDED_IN_V2))
        await tx.table(table).toCollection().modify((row) => Object.assign(row, { ...added, ...row }))
    })
    this.on('populate', (tx) => {
      tx.table('exercises').bulkAdd(SEED_EXERCISES)
      tx.table('settings').add(DEFAULT_SETTINGS)
    })
  }
}

export const db = new AppDB()

export const newId = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await db.settings.get('app')) }
}

export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>) {
  await db.transaction('rw', db.settings, async () => {
    await db.settings.put({ ...(await getSettings()), ...patch })
  })
}
