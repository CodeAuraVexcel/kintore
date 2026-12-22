import type { ExerciseSnapshot, LoadType, SetRecord } from '../db/schema'
import type { OneRm } from '../lib/calc'
import { fmt } from '../lib/number'

export const WEIGHT_LABEL: Record<LoadType, string> = {
  total: '重さ',
  dumbbell: '片手の重さ',
  bodyweight: '加重',
  assisted: '補助の重さ',
  time: '',
}

export function formatSet(
  s: Pick<SetRecord, 'weight' | 'reps' | 'seconds'>,
  { loadType, unilateral }: Pick<ExerciseSnapshot, 'loadType' | 'unilateral'>,
) {
  if (loadType === 'time') return s.seconds === null ? '—' : `${fmt(s.seconds)}秒`
  if (s.weight === null && s.reps === null) return '—'
  const kg = s.weight === null ? '—' : `${fmt(s.weight)}kg`
  const weight = {
    total: kg,
    dumbbell: `片手${kg}`,
    bodyweight: s.weight === 0 ? '自重' : `+${kg}`,
    assisted: `補助${kg}`,
  }[loadType]
  return `${weight} × ${unilateral ? '左右各' : ''}${s.reps ?? '—'}回`
}

/** 本番は1からの番号、ウォームアップは「W」 */
export function setLabels(sets: SetRecord[]) {
  let n = 0
  return sets.map((s) => (s.kind === 'warmup' ? 'W' : String(++n)))
}

export const formatOneRm = (rm: OneRm, { loadType }: Pick<ExerciseSnapshot, 'loadType'>) =>
  `${loadType === 'dumbbell' ? '片手' : ''}${fmt(rm.kg, 1)}kg${rm.isReference ? '(参考値)' : ''}`
