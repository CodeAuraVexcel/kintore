import { z } from 'zod'

// データの形の唯一の定義。画面の型も、復元時の検証もここから作る。

export const MUSCLES = {
  chest: '胸',
  back: '背中',
  shoulders: '肩',
  arms: '腕',
  legs: '脚',
  core: '体幹',
} as const

export const EQUIPMENT = {
  barbell: 'バーベル',
  dumbbell: 'ダンベル',
  machine: 'マシン',
  cable: 'ケーブル',
  bodyweight: '自重',
  other: 'その他',
} as const

export const LOAD_TYPES = {
  total: '合計の重さ(バーベル・マシン)',
  dumbbell: '片手の重さ(ダンベル)',
  bodyweight: '自重+加重',
  assisted: '補助つき(補助の重さ)',
  time: '時間(秒)',
} as const

export const TIMINGS = {
  postWorkout: 'トレーニング後',
  morning: '起床時',
  other: 'その他',
} as const

export const FORMULAS = {
  epley: 'Epley(標準)',
  brzycki: 'Brzycki',
} as const

export type OneRmFormula = keyof typeof FORMULAS
export type Muscle = keyof typeof MUSCLES
export type Equipment = keyof typeof EQUIPMENT
export type LoadType = keyof typeof LOAD_TYPES
export type Timing = keyof typeof TIMINGS

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]
const id = z.uuid()
const iso = z.iso.datetime()
const amount = z.number().nonnegative()
const optionalAmount = amount.nullable()

/** 記録したときの種目設定。後から種目を編集しても過去の記録が変わらないように写しを持つ */
export const exerciseSnapshotSchema = z.object({
  name: z.string().min(1),
  primaryMuscle: z.enum(keys(MUSCLES)),
  secondaryMuscles: z.array(z.enum(keys(MUSCLES))),
  equipment: z.enum(keys(EQUIPMENT)),
  loadType: z.enum(keys(LOAD_TYPES)),
  unilateral: z.boolean(),
  bodyweightFactor: amount,
  increment: z.number().positive(),
  restSec: amount,
})

export const exerciseSchema = exerciseSnapshotSchema.extend({
  id,
  hidden: z.boolean(),
})

export const templateSchema = z.object({
  id,
  name: z.string().min(1),
  order: z.number(),
  items: z.array(
    z.object({
      exerciseId: id,
      /** 本番セットの数 */
      setCount: z.number().int().positive(),
      targetReps: z.number().int().positive().nullable(),
      /** null なら種目の標準の休憩時間を使う */
      restSec: optionalAmount,
    }),
  ),
})

export const workoutSchema = z.object({
  id,
  startedAt: iso,
  endedAt: iso.nullable(),
  status: z.enum(['active', 'done']),
  /** 元にしたテンプレート。後でテンプレートが消えることもある */
  templateId: id.nullable(),
  templateName: z.string().nullable(),
  /** 開始時点の直近の体重。未登録なら null */
  bodyWeightKg: optionalAmount,
  note: z.string(),
})

export const workoutExerciseSchema = z.object({
  id,
  workoutId: id,
  exerciseId: id,
  order: z.number(),
  note: z.string(),
  /** テンプレートで決めた目標回数 */
  targetReps: z.number().int().positive().nullable(),
  snapshot: exerciseSnapshotSchema,
})

export const setSchema = z.object({
  id,
  workoutExerciseId: id,
  order: z.number(),
  kind: z.enum(['work', 'warmup']),
  weight: optionalAmount,
  reps: z.number().int().nonnegative().nullable(),
  seconds: optionalAmount,
  rpe: optionalAmount,
  /** null は未完了(入力途中) */
  completedAt: iso.nullable(),
})

const bodyNumbers = {
  bodyFatPct: optionalAmount,
  muscleMassKg: optionalAmount,
  skeletalMuscleKg: optionalAmount,
  bmi: optionalAmount,
  leanBodyMassKg: optionalAmount,
  bodyFatMassKg: optionalAmount,
  waterPct: optionalAmount,
  boneMassKg: optionalAmount,
  proteinPct: optionalAmount,
  bmrKcal: optionalAmount,
  visceralFat: optionalAmount,
  subcutaneousFatPct: optionalAmount,
  bodyAge: optionalAmount,
  heartRate: optionalAmount,
}

export const bodyMeasurementSchema = z.object({
  id,
  measuredAt: iso,
  timing: z.enum(keys(TIMINGS)),
  workoutId: id.nullable(),
  weightKg: z.number().positive(),
  ...bodyNumbers,
  bodyType: z.string().nullable(),
  source: z.enum(['manual', 'health', 'screenshot']),
})

export const settingsSchema = z.object({
  id: z.literal('app'),
  theme: z.enum(['dark', 'light']),
  showRpe: z.boolean(),
  heightCm: z.number().positive().nullable(),
  oneRmFormula: z.enum(keys(FORMULAS)),
  autoTimer: z.boolean(),
  lastBackupAt: iso.nullable(),
})

export type ExerciseSnapshot = z.infer<typeof exerciseSnapshotSchema>
export type Exercise = z.infer<typeof exerciseSchema>
export type Template = z.infer<typeof templateSchema>
export type TemplateItem = Template['items'][number]
export type Workout = z.infer<typeof workoutSchema>
export type WorkoutExercise = z.infer<typeof workoutExerciseSchema>
export type SetRecord = z.infer<typeof setSchema>
export type BodyMeasurement = z.infer<typeof bodyMeasurementSchema>
export type Settings = z.infer<typeof settingsSchema>
export type BodyNumberKey = keyof typeof bodyNumbers

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  theme: 'dark',
  showRpe: false,
  heightCm: null,
  oneRmFormula: 'epley',
  autoTimer: true,
  lastBackupAt: null,
}

export interface BodyField {
  key: 'weightKg' | BodyNumberKey
  label: string
  unit: string
  /** 前回からこれ以上離れたら確認を出す */
  jump?: number
}

export const MAIN_BODY_FIELDS: BodyField[] = [
  { key: 'weightKg', label: '体重', unit: 'kg', jump: 5 },
  { key: 'bodyFatPct', label: '体脂肪率', unit: '%', jump: 5 },
  { key: 'muscleMassKg', label: '筋肉量', unit: 'kg', jump: 5 },
  { key: 'skeletalMuscleKg', label: '骨格筋量', unit: 'kg', jump: 5 },
]

export const DETAIL_BODY_FIELDS: BodyField[] = [
  { key: 'bmi', label: 'BMI', unit: '' },
  { key: 'leanBodyMassKg', label: '除脂肪体重', unit: 'kg', jump: 5 },
  { key: 'bodyFatMassKg', label: '体脂肪量', unit: 'kg', jump: 5 },
  { key: 'waterPct', label: '体水分', unit: '%' },
  { key: 'boneMassKg', label: '骨量', unit: 'kg' },
  { key: 'proteinPct', label: 'タンパク質', unit: '%' },
  { key: 'bmrKcal', label: '基礎代謝', unit: 'kcal' },
  { key: 'visceralFat', label: '内臓脂肪', unit: '' },
  { key: 'subcutaneousFatPct', label: '皮下脂肪', unit: '%' },
  { key: 'bodyAge', label: '体内年齢', unit: '歳' },
  { key: 'heartRate', label: '心拍数', unit: '拍/分' },
]

/** 形式2で増えた項目と初期値。端末内のデータと旧バックアップの両方の移行に使う。書き換えない */
export const ADDED_IN_V2 = {
  workouts: { templateId: null },
  workoutExercises: { targetReps: null },
  settings: { heightCm: null, oneRmFormula: 'epley', autoTimer: true },
} as const
