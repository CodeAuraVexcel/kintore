import { beforeEach, expect, test } from 'vitest'
import { createBackup, parseBackup, restoreMerge, restoreReplace } from '../src/db/backup'
import { db, updateSettings } from '../src/db/db'
import { addSet, completeSet, getActiveWorkout, startWorkout, updateSet } from '../src/db/workouts'
import { saveTemplate } from '../src/db/templates'
import { addExercise, BENCH, doneWorkout, measurement, PULLUP, resetDb } from './helpers'

beforeEach(resetDb)

async function fill() {
  const id = await doneWorkout('2026-12-01T10:00:00.000Z', BENCH, [[80, 8], [82.5, 6]])
  await db.bodyMeasurements.add(
    measurement('2026-12-01T11:10:00.000Z', 70.35, { workoutId: id, bodyFatPct: 18.2, bodyType: '標準' }),
  )
  await updateSettings({ theme: 'light', showRpe: true })
  await saveTemplate({
    id: crypto.randomUUID(),
    name: '背中の日',
    items: [{ exerciseId: PULLUP, setCount: 4, targetReps: 8, restSec: null }],
  })
  const active = await startWorkout()
  const we = await addExercise(active, PULLUP)
  await updateSet(we.sets[0]!.id, { reps: 5 })
  return id
}

test('書き出して復元すると、記録中の内容も含めて同じデータになる', async () => {
  await fill()
  const before = await createBackup()
  await resetDb()
  await restoreReplace(parseBackup(JSON.stringify(before)))
  const after = await createBackup()
  expect({ ...after.data, settings: { ...after.data.settings, lastBackupAt: null } }).toEqual({
    ...before.data,
    settings: { ...before.data.settings, lastBackupAt: null },
  })
  expect((await db.settings.get('app'))!.lastBackupAt).toBe(before.exportedAt)
})

test('追加の復元を繰り返しても重複しない', async () => {
  await fill()
  const file = await createBackup()
  expect(await restoreMerge(file)).toEqual({ workouts: 0, sets: 0, bodyMeasurements: 0, exercises: 0 })
  expect((await createBackup()).data.sets).toEqual(file.data.sets)
})

test('追加の復元は、端末の記録と消したセットを変えない', async () => {
  const id = await fill()
  const file = await createBackup()
  const [set] = await db.sets.toArray()
  await db.sets.delete(set!.id)
  await db.workouts.update(id, { note: '端末側' })
  await restoreMerge(file)
  expect(await db.sets.get(set!.id)).toBeUndefined()
  expect((await db.workouts.get(id))!.note).toBe('端末側')
})

test('両方に記録中があれば、追加した側を終了扱いにする', async () => {
  await fill()
  const imported = (await getActiveWorkout())!.id
  const file = await createBackup()
  await resetDb()
  const own = await startWorkout()
  const we = await addExercise(own, BENCH)
  await completeSet(await addSet(we.id), 'total', { weight: 60, reps: 5, seconds: null })
  await restoreMerge(file)
  expect((await getActiveWorkout())!.id).toBe(own)
  expect(await db.workouts.where({ status: 'active' }).count()).toBe(1)
  expect(await db.workouts.get(imported)).toMatchObject({ status: 'done' })
})

test('壊れたファイル、別のファイル、新しい形式は受け付けない', async () => {
  await fill()
  const good = await createBackup()
  const broken = (edit: (b: typeof good) => void) => {
    const copy = structuredClone(good)
    edit(copy)
    return () => parseBackup(JSON.stringify(copy))
  }
  expect(() => parseBackup('{')).toThrow('読み取れません')
  expect(() => parseBackup('{"a":1}')).toThrow('このアプリの')
  expect(broken((b) => ((b as { formatVersion: number }).formatVersion = 99))).toThrow('更新')
  expect(broken((b) => ((b.data.sets[0] as { weight: unknown }).weight = 'x'))).toThrow('壊れて')
  expect(broken((b) => b.data.sets.push(b.data.sets[0]!))).toThrow('同じID')
  expect(broken((b) => (b.data.workouts = []))).toThrow('つながり')
})

test('置き換えの途中で失敗したら元の状態に戻る', async () => {
  await fill()
  const before = await createBackup()
  const bad = structuredClone(before)
  bad.data.exercises = []
  bad.data.bodyMeasurements.push(bad.data.bodyMeasurements[0]!)
  await expect(restoreReplace(bad)).rejects.toThrow()
  const after = await createBackup()
  expect(after.data.exercises).toEqual(before.data.exercises)
  expect(after.data.sets).toEqual(before.data.sets)
  expect(after.data.bodyMeasurements).toEqual(before.data.bodyMeasurements)
})
