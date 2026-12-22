import Dexie from 'dexie'
import { expect, test } from 'vitest'
import { createBackup, parseBackup, restoreReplace } from '../src/db/backup'
import { db } from '../src/db/db'
import { SEED_EXERCISES } from '../src/db/seed'

// フェーズ1で公開した形式1のデータ。書き換えない
const W = '11111111-1111-4111-8111-111111111111'
const WE = '22222222-2222-4222-8222-222222222222'
const { id: exerciseId, hidden: _hidden, ...snapshot } = SEED_EXERCISES[0]!
const V1 = {
  exercises: SEED_EXERCISES,
  templates: [],
  workouts: [
    { id: W, startedAt: '2026-12-22T10:00:00.000Z', endedAt: '2026-12-22T11:00:00.000Z', status: 'done', templateName: null, bodyWeightKg: null, note: 'メモ' },
  ],
  workoutExercises: [{ id: WE, workoutId: W, exerciseId, order: 0, note: '', snapshot }],
  sets: [
    { id: '33333333-3333-4333-8333-333333333333', workoutExerciseId: WE, order: 0, kind: 'work', weight: 80, reps: 8, seconds: null, rpe: null, completedAt: '2026-12-22T10:10:00.000Z' },
  ],
  bodyMeasurements: [],
  settings: { id: 'app', theme: 'light', showRpe: true, lastBackupAt: null },
}
const expectMigrated = (data: Awaited<ReturnType<typeof createBackup>>['data']) => {
  expect(data.workouts).toEqual([{ ...V1.workouts[0], templateId: null }])
  expect(data.workoutExercises).toEqual([{ ...V1.workoutExercises[0], targetReps: null }])
  expect(data.sets).toEqual(V1.sets)
  expect(data.settings).toMatchObject({ theme: 'light', showRpe: true, heightCm: null, oneRmFormula: 'epley', autoTimer: true })
}

test('フェーズ1の端末内データが、更新後もそのまま残る', async () => {
  await db.delete()
  const old = new Dexie('kintore')
  old.version(1).stores({
    exercises: 'id',
    templates: 'id',
    workouts: 'id, startedAt, status',
    workoutExercises: 'id, workoutId, exerciseId',
    sets: 'id, workoutExerciseId',
    bodyMeasurements: 'id, measuredAt, workoutId',
    settings: 'id',
  })
  for (const [name, rows] of Object.entries(V1)) await old.table(name).bulkAdd(Array.isArray(rows) ? rows : [rows])
  old.close()
  await db.open()
  const backup = await createBackup()
  expectMigrated(backup.data)
  parseBackup(JSON.stringify(backup))
})

test('フェーズ1のバックアップを復元できる', async () => {
  await db.delete()
  await db.open()
  const file = JSON.stringify({ app: 'kintore', formatVersion: 1, exportedAt: '2026-12-22T12:00:00.000Z', data: V1 })
  await restoreReplace(parseBackup(file))
  expectMigrated((await createBackup()).data)
  expect(() => parseBackup('{"app":"kintore","formatVersion":1}')).toThrow('壊れて')
})
