import {
  DETAIL_BODY_FIELDS,
  EQUIPMENT,
  LOAD_TYPES,
  MAIN_BODY_FIELDS,
  MUSCLES,
  TIMINGS,
  type BodyMeasurement,
  type OneRmFormula,
} from '../db/schema'
import type { FullWorkout } from '../db/workouts'
import { loadPerRep, setOneRm, volumeOf } from './calc'
import { toLocalInput } from './date'
import { roundTo } from './number'

type Cell = string | number | null

/** 数字以外は、Excelが数式として実行しないよう「=」などで始まる文字の前に ' を付ける */
function cell(value: Cell): string {
  if (value === null) return ''
  if (typeof value === 'number') return String(value)
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** 先頭のBOMは、Excelで文字化けさせないため */
export const toCsv = (rows: Cell[][]) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

const localDate = (iso: string) => toLocalInput(iso).slice(0, 10)
const localTime = (iso: string) => toLocalInput(iso).slice(11)
const round = (n: number | null) => (n === null ? null : roundTo(n, 2))

/** 端末時刻の日付(YYYY-MM-DD)が期間に入るか。空は制限なし */
export const inDateRange = (iso: string, from: string, to: string) => {
  const d = localDate(iso)
  return (!from || d >= from) && (!to || d <= to)
}

/** 筋トレ。1行=1セット */
export function workoutCsv(workouts: FullWorkout[], formula: OneRmFormula): Cell[][] {
  const header = [
    '日付', '開始', '終了', 'テンプレート', '種目', '主な部位', '補助の部位', '器具', '重さの種類', '片手・片足ずつ',
    'セット', '種類', '状態', '重さ(kg)', '回数', '秒数', 'RPE', '計算に使った体重(kg)', '1回の負荷(kg)',
    '挙上量(kg)', '推定1RM(kg)', '推定1RMは参考値', '種目メモ', 'トレーニングメモ',
  ]
  const rows = workouts.flatMap(({ workout, exercises }) =>
    exercises.flatMap(({ snapshot: ex, sets, note }) =>
      sets.map((s, i): Cell[] => {
        const volume = volumeOf([s], ex, workout.bodyWeightKg)
        const rm = setOneRm(s, ex, workout.bodyWeightKg, formula)
        const load = s.weight === null ? null : loadPerRep(s.weight, ex, workout.bodyWeightKg)
        return [
          localDate(workout.startedAt),
          localTime(workout.startedAt),
          workout.endedAt && localTime(workout.endedAt),
          workout.templateName,
          ex.name,
          MUSCLES[ex.primaryMuscle],
          ex.secondaryMuscles.map((m) => MUSCLES[m]).join('・'),
          EQUIPMENT[ex.equipment],
          LOAD_TYPES[ex.loadType],
          ex.unilateral ? 'はい' : 'いいえ',
          i + 1,
          s.kind === 'work' ? '本番' : 'ウォームアップ',
          s.completedAt ? '完了' : '未完了',
          s.weight,
          s.reps,
          s.seconds,
          s.rpe,
          workout.bodyWeightKg,
          round(load),
          volume.reps ? round(volume.kg) : null,
          round(rm?.kg ?? null),
          rm ? (rm.isReference ? 'はい' : 'いいえ') : null,
          note,
          workout.note,
        ]
      }),
    ),
  )
  return [header, ...rows]
}

const SOURCES = { manual: '手入力', health: 'ヘルスケア', screenshot: 'スクリーンショット' }

/** 体組成。1行=1測定 */
export function bodyCsv(measurements: BodyMeasurement[]): Cell[][] {
  const fields = [...MAIN_BODY_FIELDS, ...DETAIL_BODY_FIELDS]
  const header = [
    '日付', '時刻', '測定タイミング',
    ...fields.map((f) => (f.unit ? `${f.label}(${f.unit})` : f.label)),
    '体型', '入力方法',
  ]
  return [
    header,
    ...measurements.map((m): Cell[] => [
      localDate(m.measuredAt),
      localTime(m.measuredAt),
      TIMINGS[m.timing],
      ...fields.map((f) => m[f.key]),
      m.bodyType,
      SOURCES[m.source],
    ]),
  ]
}
