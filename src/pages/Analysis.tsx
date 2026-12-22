import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { listMeasurements } from '../db/body'
import { getSettings } from '../db/db'
import {
  DETAIL_BODY_FIELDS,
  MAIN_BODY_FIELDS,
  MUSCLES,
  TIMINGS,
  type BodyField,
  type BodyMeasurement,
  type LoadType,
  type Muscle,
  type OneRmFormula,
  type Timing,
} from '../db/schema'
import { listFullWorkouts, type FullWorkout } from '../db/workouts'
import { bodySeries, PERIODS, periodRange, weeklyMuscleSets, weeklyVolume, type Period } from '../lib/analysis'
import { averageWeight, bodyWeightRatio, oneRmWeight, recommendedWeight } from '../lib/calc'
import { fmtDate } from '../lib/date'
import { fmt, parseNumber } from '../lib/number'
import {
  comparable,
  personalBests,
  RECORD_LABELS,
  sessionOneRm,
  sessionsOf,
  sessionVolume,
  topWeight,
  type Session,
} from '../lib/records'
import { go } from '../lib/router'
import { Button, Labeled, Segmented } from '../ui/controls'
import { ChartCard, TimeChart, type Point } from '../ui/charts'
import { Help } from '../ui/Help'
import { formatOneRm } from '../ui/sets'

const VIEWS = { body: '体組成', volume: '筋トレ量', exercise: '種目別' } as const
type View = keyof typeof VIEWS

export function AnalysisPage() {
  const [view, setView] = useState<View>('body')
  const [period, setPeriod] = useState<Period>('m3')
  const data = useLiveQuery(async () => ({
    workouts: await listFullWorkouts(),
    body: await listMeasurements(),
    formula: (await getSettings()).oneRmFormula,
  }))
  if (!data) return null
  const { workouts, body, formula } = data
  const first = [workouts.at(-1)?.workout.startedAt, body.at(-1)?.measuredAt].filter((d) => d !== undefined).sort()[0]

  return (
    <>
      <h1 className="text-2xl font-bold">分析</h1>
      {!first ? (
        <div className="card space-y-4 text-center">
          <p className="text-sub">記録をつけると、ここに変化が表示されます。</p>
          <Button variant="primary" className="w-full" onClick={() => go('/')}>
            ホームから始める
          </Button>
        </div>
      ) : (
        <>
          <Segmented label="分析の種類" options={VIEWS} value={view} onChange={setView} />
          <Select label="期間" options={PERIODS} value={period} onChange={setPeriod} />
          {view === 'body' && <BodyView body={body} range={periodRange(period, first, new Date())} />}
          {view === 'volume' && (
            <VolumeView body={body} workouts={workouts} range={periodRange(period, first, new Date())} />
          )}
          {view === 'exercise' && (
            <ExerciseView workouts={workouts} formula={formula} range={periodRange(period, first, new Date())} />
          )}
        </>
      )}
    </>
  )
}

function Select<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<T, string>
  value: T
  onChange: (v: T) => void
}) {
  return (
    <Labeled label={label}>
      <select
        aria-label={label}
        className="field"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {(Object.keys(options) as T[]).map((k) => (
          <option key={k} value={k}>
            {options[k]}
          </option>
        ))}
      </select>
    </Labeled>
  )
}

const within = <T extends { t: number }>(points: T[], [from, to]: [number, number]) =>
  points.filter((p) => p.t >= from && p.t < to)

const Empty = ({ text = 'この期間の記録がありません。' }) => <p className="py-6 text-center text-sub">{text}</p>

// ---- 体組成 ----

const BODY_FIELDS = [...MAIN_BODY_FIELDS, ...DETAIL_BODY_FIELDS]
const TIMING_OPTIONS = { ...TIMINGS, all: 'すべてのタイミング' }

/** 項目とタイミングの選択と、その系列。標準は「トレーニング後」で、なければ最新の測定に合わせる */
function useBodySelection(body: BodyMeasurement[]) {
  const [key, setKey] = useState<BodyField['key']>('weightKg')
  const [chosen, setChosen] = useState<Timing | 'all' | null>(null)
  const timing =
    chosen ?? (body.some((m) => m.timing === 'postWorkout') ? 'postWorkout' : (body[0]?.timing ?? 'postWorkout'))
  const field = BODY_FIELDS.find((f) => f.key === key)!
  // 記録が1件もない項目は選択肢に出さない
  const options = Object.fromEntries(
    BODY_FIELDS.filter((f) => f.key === key || body.some((m) => m[f.key] !== null)).map((f) => [f.key, f.label]),
  ) as Record<BodyField['key'], string>
  const points = useMemo(
    () => bodySeries(body, key, timing).map((p): Point => ({ t: p.t, value: p.value, line: p.average })),
    [body, key, timing],
  )
  const controls = (
    <div className="grid grid-cols-2 gap-3">
      <Select label="項目" options={options} value={key} onChange={setKey} />
      <Select label="測定タイミング" options={TIMING_OPTIONS} value={timing} onChange={setChosen} />
    </div>
  )
  const note = `点はその日の値、線は7日間の平均です。${timing === 'all' ? 'タイミングの違う測定も一緒に結んでいます。' : ''}`
  return { field, points, controls, note }
}

type BodySelection = ReturnType<typeof useBodySelection>

function BodyChart({ selection, range }: { selection: BodySelection; range: [number, number] }) {
  const { field, points, note } = selection
  const visible = within(points, range)
  return (
    <ChartCard title={`${field.label}${field.unit && `(${field.unit})`}`} note={note}>
      {visible.length ? (
        <TimeChart title={field.label} unit={field.unit} digits={1} points={visible} domain={range} lineLabel="7日平均" />
      ) : (
        <Empty />
      )}
    </ChartCard>
  )
}

function BodyView({ body, range }: { body: BodyMeasurement[]; range: [number, number] }) {
  const selection = useBodySelection(body)
  return (
    <>
      {selection.controls}
      <BodyChart selection={selection} range={range} />
      <p className="text-sm text-sub">
        家庭用の体重計の体組成は、水分や運動の影響で日ごとに動きます。同じタイミングの測定どうしで比べてください。
      </p>
    </>
  )
}

// ---- 筋トレ量 ----

const MUSCLE_OPTIONS = { all: 'すべての部位', ...MUSCLES }

function VolumeView({
  body,
  workouts,
  range,
}: {
  body: BodyMeasurement[]
  workouts: FullWorkout[]
  range: [number, number]
}) {
  const selection = useBodySelection(body)
  const [muscle, setMuscle] = useState<Muscle | 'all'>('all')
  const weeks = useMemo(
    () =>
      weeklyVolume(workouts, muscle).map(
        (w): Point => ({
          t: w.t,
          value: w.kg,
          label: `${fmtDate(new Date(w.weekStart).toISOString())}からの週`,
        }),
      ),
    [workouts, muscle],
  )
  const visible = within(weeks, range)
  return (
    <>
      {selection.controls}
      <Select label="筋トレの部位" options={MUSCLE_OPTIONS} value={muscle} onChange={setMuscle} />
      <BodyChart selection={selection} range={range} />
      <ChartCard
        title={
          <>
            週の総挙上量(kg)
            <Help topic="volume" />
          </>
        }
        note={muscle === 'all' ? undefined : `${MUSCLES[muscle]}を主に使う種目だけの合計です。`}
      >
        {visible.length ? (
          <TimeChart title="週の総挙上量" unit="kg" digits={0} points={visible} domain={range} kind="bar" />
        ) : (
          <Empty />
        )}
      </ChartCard>
      <MuscleSets workouts={workouts} />
    </>
  )
}

function MuscleSets({ workouts }: { workouts: FullWorkout[] }) {
  const [ago, setAgo] = useState<'0' | '1'>('0')
  const counts = weeklyMuscleSets(workouts, new Date(), Number(ago))
  const max = Math.max(1, ...Object.values(counts))
  return (
    <ChartCard
      title={
        <>
          部位別のセット数
          <Help topic="muscleSets" />
        </>
      }
    >
      <Segmented label="週" options={{ '0': '今週', '1': '先週' }} value={ago} onChange={setAgo} />
      <dl className="mt-3 space-y-2">
        {(Object.keys(MUSCLES) as Muscle[]).map((m) => (
          <div key={m} className="flex items-center gap-3">
            <dt className="w-10 shrink-0">{MUSCLES[m]}</dt>
            <dd className="flex flex-1 items-center gap-2">
              <span className="h-4 flex-1">
                <span
                  aria-hidden
                  className="block h-full rounded-r bg-accent"
                  style={{ width: `${(counts[m] / max) * 100}%` }}
                />
              </span>
              <span className="w-10 text-right font-bold tabular-nums">{fmt(counts[m], 1)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </ChartCard>
  )
}

// ---- 種目別 ----

const METRICS = { oneRm: '推定1RM', weight: '最大重量', volume: '総挙上量' } as const
type Metric = keyof typeof METRICS

function ExerciseView({
  workouts,
  formula,
  range,
}: {
  workouts: FullWorkout[]
  formula: OneRmFormula
  range: [number, number]
}) {
  // 最近行った種目から順に並べる。名前は最後に記録したときのもの
  const names = useMemo(() => {
    const map = new Map<string, string>()
    for (const w of workouts)
      for (const e of w.exercises) if (!map.has(e.exerciseId)) map.set(e.exerciseId, e.snapshot.name)
    return map
  }, [workouts])
  const [chosen, setChosen] = useState<string | null>(null)
  const id = chosen ?? names.keys().next().value
  const sessions = useMemo(() => {
    const all = id ? sessionsOf(workouts, id) : []
    const last = all.at(-1)
    return last ? comparable(all, last) : []
  }, [workouts, id])
  const last = sessions.at(-1)
  if (!id) return <Empty text="トレーニングの記録がありません。" />
  return (
    <>
      <Select label="種目" options={Object.fromEntries(names)} value={id} onChange={setChosen} />
      {!last ? (
        <Empty text="完了した本番セットがありません。" />
      ) : last.snapshot.loadType === 'time' ? (
        <Empty text="時間で記録する種目は、重さの計算とグラフの対象外です。" />
      ) : (
        <ExerciseDetail key={id} sessions={sessions} last={last} formula={formula} range={range} />
      )}
    </>
  )
}

function ExerciseDetail({
  sessions,
  last,
  formula,
  range,
}: {
  sessions: Session[]
  last: Session
  formula: OneRmFormula
  range: [number, number]
}) {
  const { loadType } = last.snapshot
  const metrics: Partial<Record<Metric, string>> = loadType === 'assisted' ? { weight: '補助の重さ', volume: METRICS.volume } : METRICS
  const [metric, setMetric] = useState<Metric>(loadType === 'assisted' ? 'weight' : 'oneRm')
  const points = useMemo(
    () =>
      sessions.flatMap((s): Point[] => {
        const t = Date.parse(s.startedAt)
        if (metric === 'oneRm') {
          const rm = sessionOneRm(s, formula)
          return rm ? [{ t, value: rm.kg, hollow: rm.isReference }] : []
        }
        if (metric === 'weight') {
          const weight = topWeight(s)
          return weight === null ? [] : [{ t, value: weight }]
        }
        const v = sessionVolume(s)
        return v.missingBodyWeight ? [] : [{ t, value: v.kg }]
      }),
    [sessions, metric, formula],
  )
  const visible = within(points, range)
  const label = metrics[metric] ?? METRICS[metric]
  const hand = loadType === 'dumbbell' && metric !== 'volume' ? '・片手' : ''
  return (
    <>
      <Segmented label="グラフの値" options={metrics as Record<Metric, string>} value={metric} onChange={setMetric} />
      <ChartCard
        title={
          <>
            {label}(kg{hand})
            {metric !== 'weight' && <Help topic={metric} />}
          </>
        }
        note={
          visible.some((p) => p.hollow)
            ? '中が抜けた点は、10回を超えるセットから出した参考値です。'
            : loadType === 'assisted' && metric === 'weight'
              ? 'その回で最も少ない補助の重さです。'
              : undefined
        }
      >
        {visible.length ? (
          <TimeChart title={label} unit="kg" digits={metric === 'volume' ? 0 : 1} points={visible} domain={range} />
        ) : (
          <Empty />
        )}
      </ChartCard>
      <Latest last={last} formula={formula} />
      <Bests sessions={sessions} loadType={loadType} formula={formula} />
    </>
  )
}

/** 入力する欄に合わせた重さの書き方 */
function inputWeight(kg: number, loadType: LoadType) {
  if (loadType === 'bodyweight') return kg === 0 ? '加重なし' : `加重${fmt(kg)}kg`
  return `${loadType === 'dumbbell' ? '片手' : loadType === 'assisted' ? '補助' : ''}${fmt(kg)}kg`
}

/** 最後に行った回から出す数値 */
function Latest({ last, formula }: { last: Session; formula: OneRmFormula }) {
  const [reps, setReps] = useState('10')
  const rm = sessionOneRm(last, formula)
  const average = averageWeight(sessionVolume(last))
  const target = parseNumber(reps)
  const recommended =
    rm && target && Number.isInteger(target)
      ? recommendedWeight(rm.kg, target, last.snapshot, last.bodyWeightKg, formula)
      : null
  const needsWeight = last.snapshot.loadType === 'bodyweight' && oneRmWeight(0, last.snapshot, last.bodyWeightKg) === null
  const row = (label: string, topic: Parameters<typeof Help>[0]['topic'], value: string) => (
    <div className="flex items-center">
      <dt>{label}</dt>
      <Help topic={topic} />
      <dd className="ml-auto text-lg font-bold tabular-nums">{value}</dd>
    </div>
  )
  return (
    <section className="card">
      <h2 className="font-bold">最後に行った回から({fmtDate(last.startedAt)})</h2>
      {needsWeight && <p className="mt-1 text-sm text-sub">この回は体重が未登録のため、計算できない項目があります。</p>}
      <dl className="mt-3 space-y-3">
        {rm && row('推定1RM', 'oneRm', formatOneRm(rm, last.snapshot))}
        {rm && last.bodyWeightKg !== null && row('体重比', 'ratio', `${fmt(bodyWeightRatio(rm.kg, last.bodyWeightKg), 2)}倍`)}
        {average !== null && row('平均重量', 'average', `${fmt(average, 1)}kg`)}
      </dl>
      {rm && (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="flex items-center">
            次に扱う重さの目安
            <Help topic="recommended" />
          </h3>
          <div className="mt-2 flex items-center gap-3">
            <input
              className="field w-20! text-center"
              inputMode="numeric"
              aria-label="目標回数"
              value={reps}
              onChange={(e) => setReps(e.target.value)}
            />
            <span>回なら</span>
            <span className="ml-auto text-2xl font-bold tabular-nums">
              {recommended === null
                ? '—'
                : inputWeight(recommended, last.snapshot.loadType)}
            </span>
          </div>
        </div>
      )}
    </section>
  )
}

function Bests({
  sessions,
  loadType,
  formula,
}: {
  sessions: Session[]
  loadType: LoadType
  formula: OneRmFormula
}) {
  const [all, setAll] = useState(false)
  const bests = useMemo(() => personalBests(sessions, formula), [sessions, formula])
  const rows = [
    [loadType === 'assisted' ? '最も少ない補助' : RECORD_LABELS.weight, bests.weight, (n: number) => inputWeight(n, loadType)],
    [RECORD_LABELS.oneRm, bests.oneRm, (n: number) => `${loadType === 'dumbbell' ? '片手' : ''}${fmt(n, 1)}kg`],
    [RECORD_LABELS.volume, bests.volume, (n: number) => `${fmt(n, 0)}kg`],
  ] as const
  const shown = all ? bests.reps : bests.reps.slice(0, 5)
  return (
    <section className="card">
      <h2 className="font-bold">自己ベスト</h2>
      <dl className="mt-3 space-y-3">
        {rows.map(
          ([label, best, format]) =>
            best && (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt>
                  {label}
                  <span className="block text-sm text-sub">{fmtDate(best.startedAt)}</span>
                </dt>
                <dd className="text-lg font-bold tabular-nums">{format(best.value)}</dd>
              </div>
            ),
        )}
      </dl>
      <h3 className="mt-4 border-t border-line pt-3">重さごとの最高回数</h3>
      <ul className="mt-2 space-y-2">
        {shown.map((r) => (
          <li key={r.weight} className="flex items-baseline justify-between gap-3 tabular-nums">
            <span>
              {inputWeight(r.weight, loadType)}
              <span className="ml-2 text-sm text-sub">{fmtDate(r.startedAt)}</span>
            </span>
            <span className="font-bold">{r.reps}回</span>
          </li>
        ))}
      </ul>
      {bests.reps.length > 5 && (
        <Button variant="ghost" className="mt-2 w-full" onClick={() => setAll(!all)}>
          {all ? '少なく表示' : `すべて表示(${bests.reps.length}件)`}
        </Button>
      )}
    </section>
  )
}
