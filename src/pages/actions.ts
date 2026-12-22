import { ActiveWorkoutExistsError, getActiveWorkout, startWorkout, type StartFrom } from '../db/workouts'
import { go } from '../lib/router'
import { confirmDialog } from '../ui/overlay'

export async function startAndOpen(from?: StartFrom) {
  try {
    go(`/workout/${await startWorkout(from)}`)
  } catch (e) {
    if (!(e instanceof ActiveWorkoutExistsError)) throw e
    const resume = await confirmDialog({
      title: '記録中のトレーニングがあります',
      body: '新しく始めるには、先に今の記録を終了してください。',
      ok: '再開する',
    })
    const active = await getActiveWorkout()
    if (resume && active) go(`/workout/${active.id}`)
  }
}
