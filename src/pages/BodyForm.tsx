import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import {
  bigJumps,
  deleteMeasurement,
  findWorkoutToLink,
  hasSameMinute,
  previousMeasurement,
  saveMeasurement,
} from '../db/body'
import { db, getSettings, newId, nowIso } from '../db/db'
import {
  DETAIL_BODY_FIELDS,
  MAIN_BODY_FIELDS,
  TIMINGS,
  type BodyField,
  type BodyMeasurement,
} from '../db/schema'
import { bodyComposition, type BodyValue } from '../lib/calc'
import { fmtDateTime, fromLocalInput, toLocalInput } from '../lib/date'
import { ImportError, parseHealthText } from '../lib/healthImport'
import { fmt, parseNumber } from '../lib/number'
import { replace } from '../lib/router'
import { Button, Labeled, Page, Segmented } from '../ui/controls'
import { Help } from '../ui/Help'
import { confirmDialog, toast } from '../ui/overlay'

const ALL_FIELDS = [...MAIN_BODY_FIELDS, ...DETAIL_BODY_FIELDS]

/** 体組成の入力と確認。手入力も取り込みも、最後は必ずこの画面で確かめて保存する */
export function BodyFormPage({ id, workoutId }: { id: string; workoutId: string | null }) {
  const isNew = id === 'new'
  const existing = useLiveQuery(async () => (isNew ? null : ((await db.bodyMeasurements.get(id)) ?? 'missing')), [id])
  if (existing === undefined) return null
  if (existing === 'missing') return <Page title="体組成">この記録は見つかりませんでした。</Page>
  return <BodyForm initial={existing} workoutId={workoutId} />
}

function BodyForm({ initial, workoutId }: { initial: BodyMeasurement | null; workoutId: string | null }) {
  const [id] = useState(() => initial?.id ?? newId())
  const [openedAt, setOpenedAt] = useState(() => initial?.measuredAt ?? nowIso())
  const [when, setWhen] = useState(() => toLocalInput(openedAt))
  const [timing, setTiming] = useState(initial?.timing ?? 'postWorkout')
  const [bodyType, setBodyType] = useState(initial?.bodyType ?? '')
  const [text, setText] = useState<Record<string, string>>(() =>
    Object.fromEntries(ALL_FIELDS.map(({ key }) => [key, initial?.[key]?.toString() ?? ''])),
  )
  const [source, setSource] = useState(initial?.source ?? 'manual')
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [invalid, setInvalid] = useState<string | null>(null)
  // 触っていなければ、秒まで含む元の日時を保つ
  const measuredAt = when === toLocalInput(openedAt) ? openedAt : fromLocalInput(when)
  const previous = useLiveQuery(
    async () => (measuredAt ? await previousMeasurement(measuredAt, id) : undefined),
    [measuredAt, id],
  )

  /** 読み取れた項目だけを欄に入れる。保存は、値を確かめてから */
  const applyImport = (pasted: string) => {
    const result = parseHealthText(pasted)
    if (result.measuredAt) setOpenedAt(result.measuredAt)
    setWhen(result.measuredAt ? toLocalInput(result.measuredAt) : '')
    const { weightKg, bodyFatPct, leanBodyMassKg } = result
    setText({
      ...text,
      ...Object.fromEntries(
        Object.entries({ weightKg, bodyFatPct, leanBodyMassKg }).map(([k, v]) => [k, v === null ? '' : String(v)]),
      ),
    })
    setSource('health')
    setWarnings(result.warnings)
  }

  const save = async () => {
    if (!measuredAt) return toast('測定日時を入力してください')
    const values: Partial<Record<BodyField['key'], number | null>> = {}
    for (const { key, label, unit } of ALL_FIELDS) {
      const n = parseNumber(text[key] ?? '')
      const max = unit === '%' ? 100 : 10000
      if (n === undefined || (n !== null && n > max) || (key === 'weightKg' && !n)) {
        setInvalid(key)
        document.getElementById(`body-${key}`)?.focus()
        return toast(`${label}を正しい数字で入力してください`)
      }
      values[key] = n
    }
    setInvalid(null)
    const linked =
      timing === 'postWorkout'
        ? (initial?.workoutId ?? workoutId ?? (await findWorkoutToLink(measuredAt))?.id ?? null)
        : null
    const m = {
      ...values,
      id,
      measuredAt,
      timing,
      workoutId: linked,
      bodyType: bodyType.trim() || null,
      source,
    } as BodyMeasurement

    const jumps = bigJumps(m, previous)
    if (jumps.length) {
      const lines = jumps.map(
        ({ key, label, unit }) => `${label}:前回 ${fmt(previous![key]!)}${unit} → 今回 ${fmt(m[key]!)}${unit}`,
      )
      const ok = await confirmDialog({
        title: '前回から大きく変わっています',
        body: lines.join('\n'),
        ok: 'このまま保存',
        cancel: '直す',
      })
      if (!ok) return
    }
    if (await hasSameMinute(measuredAt, id)) {
      const ok = await confirmDialog({
        title: '同じ日時の記録があります',
        body: `${fmtDateTime(measuredAt)}の記録がすでにあります。別の記録として保存しますか?`,
        ok: '保存する',
        cancel: '戻る',
      })
      if (!ok) return
    }
    await saveMeasurement(m)
    toast('体組成を保存しました')
    replace(initial ? '/history/body' : '/')
  }

  const remove = async () => {
    const undo = await deleteMeasurement(id)
    replace('/history/body')
    toast('体組成の記録を削除しました', undo)
  }

  const field = ({ key, label, unit }: BodyField) => {
    const prev = previous?.[key]
    return (
      <label key={key} className="flex items-center gap-3">
        <span className="w-28 shrink-0">
          {label}
          {key === 'weightKg' && <span className="ml-1 text-xs text-sub">必須</span>}
        </span>
        <input
          id={`body-${key}`}
          className="field text-right text-xl! tabular-nums aria-invalid:border-2 aria-invalid:border-danger"
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={invalid === key}
          placeholder={prev == null ? '' : `前回 ${fmt(prev)}`}
          value={text[key]}
          onChange={(e) => setText({ ...text, [key]: e.target.value })}
        />
        <span className="w-12 shrink-0 text-sm text-sub">{unit}</span>
      </label>
    )
  }

  return (
    <Page title={initial ? '体組成を修正' : '体組成を入力'}>
      {!initial && <PasteImport onText={applyImport} />}
      {warnings && (
        <div role="status" className="card space-y-1">
          <p className="font-bold">取り込みました。値を確かめて保存してください。</p>
          {warnings.map((w) => (
            <p key={w}>注意:{w}</p>
          ))}
          <p className="text-sm text-sub">筋肉量と骨格筋量はヘルスケアにないため、必要なら手で入れてください。</p>
        </div>
      )}
      <Labeled label="測定日時">
        <input type="datetime-local" className="field" value={when} onChange={(e) => setWhen(e.target.value)} />
      </Labeled>
      <Segmented label="測定タイミング" options={TIMINGS} value={timing} onChange={setTiming} />
      <section className="card space-y-3">
        {MAIN_BODY_FIELDS.map(field)}
        <p className="text-sm text-sub">空欄の項目は「記録なし」になります。前回の値は入りません。</p>
      </section>
      <details className="card" open={warnings !== null || undefined}>
        <summary className="min-h-12 content-center">詳しい項目(任意)</summary>
        <div className="mt-2 space-y-3">
          {DETAIL_BODY_FIELDS.map(field)}
          <label className="flex items-center gap-3">
            <span className="w-28 shrink-0">体型</span>
            <input className="field" value={bodyType} onChange={(e) => setBodyType(e.target.value)} />
          </label>
        </div>
      </details>
      <Composition text={text} />
      {initial && (
        <Button variant="danger" className="w-full" onClick={remove}>
          削除
        </Button>
      )}
      <Button variant="primary" className="min-h-14 w-full" onClick={save}>
        保存
      </Button>
    </Page>
  )
}

/** 入力中の値から出す計算値。保存はしない */
function Composition({ text }: { text: Record<string, string> }) {
  const heightCm = useLiveQuery(async () => (await getSettings()).heightCm)
  const num = (key: BodyField['key']) => parseNumber(text[key] ?? '') ?? null
  const weightKg = num('weightKg')
  if (!weightKg || heightCm === undefined) return null
  const { fatMass, leanMass, ffmi } = bodyComposition(
    {
      weightKg,
      bodyFatPct: num('bodyFatPct'),
      bodyFatMassKg: num('bodyFatMassKg'),
      leanBodyMassKg: num('leanBodyMassKg'),
    },
    heightCm,
  )
  if (!leanMass) return null
  const row = (label: string, topic: 'fatMass' | 'leanMass', v: BodyValue) => (
    <div className="flex items-center">
      <dt>{label}</dt>
      <Help topic={topic} />
      <dd className="ml-auto text-right font-bold tabular-nums">
        {fmt(v.value, 1)}kg
        <span className="ml-2 text-sm font-normal text-sub">{v.measured ? '測定値' : '計算値'}</span>
      </dd>
    </div>
  )
  return (
    <dl className="card space-y-3" aria-label="計算した値">
      {fatMass && row('体脂肪量', 'fatMass', fatMass)}
      {row('除脂肪体重', 'leanMass', leanMass)}
      <div className="flex items-center">
        <dt>FFMI</dt>
        <Help topic="ffmi" />
        <dd className="ml-auto text-right font-bold tabular-nums">
          {ffmi !== null ? (
            <>
              {fmt(ffmi, 1)}
              <span className="ml-2 text-sm font-normal text-sub">計算値</span>
            </>
          ) : (
            <span className="text-sm font-normal text-sub">設定で身長を入れると表示します</span>
          )}
        </dd>
      </div>
    </dl>
  )
}

/** ショートカットがコピーした文字を取り込む。クリップボードはボタンを押したときだけ読む */
function PasteImport({ onText }: { onText: (text: string) => void }) {
  const [manual, setManual] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const apply = (value: string) => {
    try {
      onText(value)
      setError(null)
      setManual(false)
      setText('')
    } catch (e) {
      if (!(e instanceof ImportError)) throw e
      setError(e.message)
    }
  }

  const paste = async () => {
    setError(null)
    let value: string
    try {
      value = await navigator.clipboard.readText()
    } catch {
      setManual(true)
      return
    }
    apply(value)
  }

  return (
    <div className="space-y-3">
      <Button className="w-full" onClick={paste}>
        貼り付けて取り込む
      </Button>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {(manual || error) && (
        <div className="card space-y-3">
          <Labeled label="自動で読めないときは、下の欄を長押しして「ペースト」してください">
            <textarea className="field" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </Labeled>
          <Button className="w-full" disabled={!text.trim()} onClick={() => apply(text)}>
            この内容を取り込む
          </Button>
        </div>
      )}
    </div>
  )
}
