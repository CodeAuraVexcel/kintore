import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, newId } from '../db/db'
import type { Exercise, Template, TemplateItem } from '../db/schema'
import { deleteTemplate, duplicateTemplate, listTemplates, moveTemplate, saveTemplate } from '../db/templates'
import { getFullWorkout, isDone, toTemplateItems } from '../db/workouts'
import { back, go, replace } from '../lib/router'
import { parseNumber } from '../lib/number'
import { Button, Labeled, Page } from '../ui/controls'
import { ExercisePicker } from '../ui/ExercisePicker'
import { toast } from '../ui/overlay'

export function TemplatesPage() {
  const data = useLiveQuery(async () => ({
    templates: await listTemplates(),
    names: new Map((await db.exercises.toArray()).map((e) => [e.id, e.name])),
  }))
  if (!data) return null
  const { templates, names } = data
  return (
    <Page title="テンプレート">
      {templates.length === 0 && (
        <p className="card text-sub">「胸の日」「脚の日」のように、よく行う種目の組み合わせを登録できます。</p>
      )}
      {templates.map((t, i) => (
        <section key={t.id} className="card space-y-3" aria-label={t.name}>
          <div>
            <h2 className="text-lg font-bold">{t.name}</h2>
            <p className="text-sm text-sub">
              {t.items.map((item) => `${names.get(item.exerciseId) ?? '?'} ${item.setCount}セット`).join('、')}
            </p>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <Button className="px-1!" aria-label={`${t.name}を上へ`} disabled={i === 0} onClick={() => moveTemplate(t.id, -1)}>
              ↑
            </Button>
            <Button
              className="px-1!"
              aria-label={`${t.name}を下へ`}
              disabled={i === templates.length - 1}
              onClick={() => moveTemplate(t.id, 1)}
            >
              ↓
            </Button>
            <Button className="px-1!" onClick={() => duplicateTemplate(t.id)}>
              複製
            </Button>
            <Button className="px-1!" onClick={() => go(`/templates/${t.id}`)}>
              編集
            </Button>
          </div>
        </section>
      ))}
      <Button variant="primary" className="min-h-14 w-full" onClick={() => go('/templates/new')}>
        +テンプレートを作る
      </Button>
    </Page>
  )
}

/** id が new のときは新規。from があれば、そのトレーニングの内容を入れておく */
export function TemplateFormPage({ id, from }: { id: string; from: string | null }) {
  const data = useLiveQuery(async () => {
    const names = new Map((await db.exercises.toArray()).map((e) => [e.id, e.name]))
    if (id !== 'new') return { names, template: await db.templates.get(id) }
    const full = from ? await getFullWorkout(from) : null
    const items = toTemplateItems(
      (full?.exercises ?? []).map((e) => ({ ...e, sets: e.sets.filter(isDone) })),
      (full?.exercises ?? []).map((e) => ({
        exerciseId: e.exerciseId,
        setCount: 1,
        targetReps: e.targetReps,
        restSec: null,
      })),
    )
    return { names, template: { id: newId(), name: '', order: 0, items } }
  }, [id, from])
  if (!data) return null
  if (!data.template) return <Page title="テンプレート">このテンプレートは見つかりませんでした。</Page>
  return <TemplateForm initial={data.template} names={data.names} isNew={id === 'new'} />
}

interface Row {
  key: string
  exerciseId: string
  name: string
  setCount: string
  targetReps: string
  restSec: string
}

const toRow = (item: TemplateItem, name: string): Row => ({
  key: newId(),
  exerciseId: item.exerciseId,
  name,
  setCount: String(item.setCount),
  targetReps: item.targetReps?.toString() ?? '',
  restSec: item.restSec?.toString() ?? '',
})

function toItem(row: Row): TemplateItem | string {
  const setCount = parseNumber(row.setCount)
  const targetReps = parseNumber(row.targetReps)
  const restSec = parseNumber(row.restSec)
  if (!setCount || !Number.isInteger(setCount) || setCount > 20) return `${row.name}のセット数は1〜20にしてください`
  if (targetReps === undefined || targetReps === 0 || (targetReps && !Number.isInteger(targetReps)))
    return `${row.name}の目標回数を正しく入力してください`
  if (restSec === undefined) return `${row.name}の休憩を正しく入力してください`
  return { exerciseId: row.exerciseId, setCount, targetReps, restSec }
}

function TemplateForm({ initial, names, isNew }: { initial: Template; names: Map<string, string>; isNew: boolean }) {
  const [template] = useState(initial)
  const [name, setName] = useState(initial.name)
  const [rows, setRows] = useState(() => initial.items.map((i) => toRow(i, names.get(i.exerciseId) ?? '?')))
  const [picking, setPicking] = useState(false)

  const patch = (key: string, p: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...p } : r)))
  const move = (index: number, direction: -1 | 1) => {
    const next = [...rows]
    const [row] = next.splice(index, 1)
    if (row) next.splice(index + direction, 0, row)
    setRows(next)
  }
  const add = (e: Exercise) => {
    setPicking(false)
    setRows([...rows, toRow({ exerciseId: e.id, setCount: 3, targetReps: null, restSec: null }, e.name)])
  }

  const save = async () => {
    if (!name.trim()) return toast('テンプレート名を入力してください')
    if (rows.length === 0) return toast('種目を1つ以上追加してください')
    const items: TemplateItem[] = []
    for (const row of rows) {
      const item = toItem(row)
      if (typeof item === 'string') return toast(item)
      items.push(item)
    }
    await saveTemplate({ id: template.id, name: name.trim(), items })
    toast('テンプレートを保存しました')
    back()
  }

  const remove = async () => {
    const undo = await deleteTemplate(template.id)
    replace('/templates')
    toast('テンプレートを削除しました', undo)
  }

  if (picking) return <ExercisePicker onPick={add} onClose={() => setPicking(false)} />

  return (
    <Page title={isNew ? 'テンプレートを作る' : 'テンプレートを編集'}>
      <Labeled label="テンプレート名">
        <input className="field" placeholder="例:胸の日" value={name} onChange={(e) => setName(e.target.value)} />
      </Labeled>
      {rows.map((row, i) => (
        <section key={row.key} className="card space-y-3" aria-label={row.name}>
          <h2 className="font-bold">{row.name}</h2>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['setCount', 'セット数', ''],
                ['targetReps', '目標回数', 'なし'],
                ['restSec', '休憩(秒)', '標準'],
              ] as const
            ).map(([field, label, placeholder]) => (
              <Labeled key={field} label={label}>
                <input
                  className="field"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={placeholder}
                  value={row[field]}
                  onChange={(e) => patch(row.key, { [field]: e.target.value })}
                />
              </Labeled>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Button disabled={i === 0} onClick={() => move(i, -1)}>
              ↑ 上へ
            </Button>
            <Button disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
              ↓ 下へ
            </Button>
            <Button variant="danger" onClick={() => setRows(rows.filter((r) => r.key !== row.key))}>
              外す
            </Button>
          </div>
        </section>
      ))}
      <Button className="w-full" onClick={() => setPicking(true)}>
        +種目を追加
      </Button>
      {!isNew && (
        <Button variant="danger" className="w-full" onClick={remove}>
          このテンプレートを削除
        </Button>
      )}
      <Button variant="primary" className="min-h-14 w-full" onClick={save}>
        保存
      </Button>
    </Page>
  )
}
