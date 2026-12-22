import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { getSettings } from '../db/db'
import type { Exercise, SetRecord, Settings } from '../db/schema'
import { saveTemplate } from '../db/templates'
import {
  addExerciseToWorkout,
  addSet,
  changedTemplate,
  completeSet,
  copyPrevious,
  deleteWorkout,
  finishEditing,
  finishWorkout,
  getRecordsBySet,
  getFullWorkout,
  getPreviousSets,
  hasValues,
  isDone,
  matchPrevious,
  moveWorkoutExercise,
  removeSet,
  removeWorkoutExercise,
  stepSet,
  suggestValues,
  uncompleteSet,
  updateSet,
  updateWorkout,
  updateWorkoutExerciseNote,
  type ExerciseWithSets,
} from '../db/workouts'
import { fmtTime, fromLocalInput, toLocalInput } from '../lib/date'
import { bestOneRm, sumVolumes, volumeOf } from '../lib/calc'
import { fmt } from '../lib/number'
import { RECORD_LABELS } from '../lib/records'
import { startTimer, stopTimer } from '../lib/restTimer'
import { go, replace } from '../lib/router'
import { Button, Labeled, Stepper } from '../ui/controls'
import { ExercisePicker } from '../ui/ExercisePicker'
import { Help } from '../ui/Help'
import { NoteField } from '../ui/NoteField'
import { confirmDialog, toast } from '../ui/overlay'
import { formatOneRm, formatSet, setLabels, WEIGHT_LABEL } from '../ui/sets'
import { FloatingTimer, TimerBar } from '../ui/TimerBar'

interface Item extends ExerciseWithSets {
  previous: SetRecord[]
}

/** キーボードが出ても操作欄が隠れないよう、見えている範囲に画面を合わせる */
function useVisibleArea() {
  const read = () => ({ top: visualViewport?.offsetTop ?? 0, height: visualViewport?.height ?? innerHeight })
  const [area, setArea] = useState(read)
  useEffect(() => {
    const update = () => setArea(read())
    visualViewport?.addEventListener('resize', update)
    visualViewport?.addEventListener('scroll', update)
    return () => {
      visualViewport?.removeEventListener('resize', update)
      visualViewport?.removeEventListener('scroll', update)
    }
  }, [])
  return area
}

export function RecordPage({ id }: { id: string }) {
  const area = useVisibleArea()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const data = useLiveQuery(async () => {
    const full = await getFullWorkout(id)
    const settings = await getSettings()
    if (!full) return { full: null, items: [], settings }
    const items: Item[] = await Promise.all(
      full.exercises.map(async (we) => ({
        ...we,
        previous: await getPreviousSets(we.exerciseId, we.snapshot.loadType, full.workout),
      })),
    )
    return { full, items, settings }
  }, [id])

  if (!data) return null
  if (!data.full)
    return (
      <div className="space-y-4 p-6 pt-[calc(env(safe-area-inset-top)+24px)]">
        <p>この記録は見つかりませんでした。</p>
        <Button onClick={() => replace('/')}>ホームへ</Button>
      </div>
    )

  const { workout } = data.full
  const { items, settings } = data
  const volume = sumVolumes(items.map((i) => volumeOf(i.sets, i.snapshot, workout.bodyWeightKg)))
  const editing = workout.status === 'done'
  const all = items.flatMap((item) => item.sets.map((set, index) => ({ item, set, index })))
  const current = all.find((x) => x.set.id === selectedId) ?? all.find((x) => !isDone(x.set))

  const complete = async () => {
    if (!current) return
    const { item, set, index } = current
    const missing = await completeSet(
      set.id,
      item.snapshot.loadType,
      suggestValues(item.sets, item.previous, index, item.snapshot.loadType, item.targetReps),
      editing ? (workout.endedAt ?? undefined) : undefined,
    )
    if (missing) {
      const label = { weight: WEIGHT_LABEL[item.snapshot.loadType], reps: '回数', seconds: '秒数' }[missing]
      return toast(`${label}を入力してください`)
    }
    if (!editing && settings.autoTimer) startTimer(item.snapshot.restSec)
    const position = all.indexOf(current)
    const next = [...all.slice(position + 1), ...all.slice(0, position)].find((x) => !isDone(x.set))
    setSelectedId(next?.set.id ?? null)
    if (editing) return
    const updated = await getRecordsBySet(id, item.exerciseId, set.id, settings.oneRmFormula)
    if (updated.length) toast(`自己ベスト更新:${updated.map((k) => RECORD_LABELS[k]).join('、')}`)
  }

  const finish = async () => {
    if (editing) {
      await finishEditing(id)
      return replace(`/history/${id}`)
    }
    if (!all.some((x) => isDone(x.set))) {
      const discard = await confirmDialog({
        title: '完了したセットがありません',
        body: 'この記録を破棄しますか?',
        ok: '破棄する',
        cancel: '記録を続ける',
        danger: true,
      })
      if (discard) await discardWorkout()
      return
    }
    const open = all.filter((x) => !isDone(x.set) && hasValues(x.set)).length
    const ok = await confirmDialog({
      title: 'トレーニングを終了しますか?',
      body: open ? `値を入れたまま未完了のセットが${open}つあります。未完了として残り、集計には入りません。` : undefined,
      ok: '終了する',
      cancel: '続ける',
    })
    if (!ok) return
    const template = await changedTemplate(id)
    const apply =
      template &&
      (await confirmDialog({
        title: `「${template.name}」を更新しますか?`,
        body: 'トレーニング中に種目、順番、セット数を変えました。次回からこの内容にできます。',
        ok: '更新する',
        cancel: '更新しない',
      }))
    await finishWorkout(id)
    if (apply) await saveTemplate(template)
    stopTimer()
    replace(`/workout/${id}/result`)
  }

  const discardWorkout = async () => {
    stopTimer()
    replace('/')
    await deleteWorkout(id)
  }

  const add = async (exercise: Exercise) => {
    setPicking(false)
    await addExerciseToWorkout(id, exercise)
  }

  if (picking)
    return (
      <>
        <ExercisePicker onPick={add} onClose={() => setPicking(false)} />
        <FloatingTimer />
      </>
    )

  return (
    <div className="fixed inset-x-0 mx-auto flex max-w-xl flex-col bg-bg" style={area}>
      <header className="flex items-center gap-2 border-b border-line px-2 pt-[env(safe-area-inset-top)]">
        <button
          aria-label={editing ? '記録の詳細へ戻る' : 'ホームへ戻る(記録は続きます)'}
          onClick={() => (editing ? finish() : go('/'))}
          className="min-h-14 min-w-12 text-2xl text-accent"
        >
          ‹
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-bold">
            {editing ? '記録を修正' : (workout.templateName ?? '記録中')}
            {!editing && <span className="ml-2 text-sm font-normal text-sub">{fmtTime(workout.startedAt)}開始</span>}
          </h1>
          <p className="flex items-center text-sm text-sub tabular-nums">
            総挙上量 {fmt(volume.kg, 0)}kg
            <Help topic="volume" />
          </p>
        </div>
        <Button variant="ghost" onClick={finish}>
          {editing ? '修正を終える' : '終了'}
        </Button>
      </header>

      <main className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
        {editing && <TimeEditor workout={workout} />}
        {items.length === 0 && <p className="py-8 text-center text-sub">最初の種目を選んでください。</p>}
        {items.map((item, i) => (
          <ExerciseCard
            key={item.id}
            item={item}
            bodyWeightKg={workout.bodyWeightKg}
            formula={settings.oneRmFormula}
            active={!editing}
            isFirst={i === 0}
            isLast={i === items.length - 1}
            selectedSetId={current?.set.id}
            onSelect={setSelectedId}
          />
        ))}
        <Button
          variant={items.length ? 'plain' : 'primary'}
          className="w-full"
          onClick={() => setPicking(true)}
        >
          +種目を追加
        </Button>
        {items.length > 0 && (
          <Labeled label="トレーニングのメモ">
            <NoteField value={workout.note} onSave={(note) => updateWorkout(id, { note })} />
          </Labeled>
        )}
        {!editing && (
          <Button
            variant="ghost"
            className="w-full text-danger!"
            onClick={async () => {
              const ok = await confirmDialog({
                title: 'この記録を破棄しますか?',
                body: '記録中の内容はすべて消え、元に戻せません。',
                ok: '破棄する',
                danger: true,
              })
              if (ok) await discardWorkout()
            }}
          >
            この記録を破棄
          </Button>
        )}
      </main>

      {!editing && <TimerBar />}
      {current ? (
        <SetDock
          key={current.set.id}
          item={current.item}
          set={current.set}
          index={current.index}
          showRpe={settings.showRpe}
          onComplete={complete}
          onNext={() => setSelectedId(null)}
        />
      ) : (
        all.length > 0 && (
          <footer className="border-t border-line bg-surface p-4 pb-[calc(env(safe-area-inset-bottom)+12px)]">
            <p className="mb-3 text-center text-sub">すべてのセットが完了しています</p>
            <Button variant="primary" className="min-h-14 w-full" onClick={finish}>
              {editing ? '修正を終える' : 'トレーニングを終了'}
            </Button>
          </footer>
        )
      )}
    </div>
  )
}

function TimeEditor({ workout }: { workout: { id: string; startedAt: string; endedAt: string | null } }) {
  const save = async (key: 'startedAt' | 'endedAt', value: string) => {
    const iso = fromLocalInput(value)
    if (!iso) return
    const next = { startedAt: workout.startedAt, endedAt: workout.endedAt ?? workout.startedAt, [key]: iso }
    if (next.endedAt < next.startedAt) return toast('終了は開始より後の日時にしてください')
    await updateWorkout(workout.id, { [key]: iso })
  }
  return (
    <div className="card space-y-3">
      <Labeled label="開始">
        <input
          type="datetime-local"
          className="field"
          key={workout.startedAt}
          defaultValue={toLocalInput(workout.startedAt)}
          onBlur={(e) => e.target.value !== toLocalInput(workout.startedAt) && save('startedAt', e.target.value)}
        />
      </Labeled>
      <Labeled label="終了">
        <input
          type="datetime-local"
          className="field"
          key={workout.endedAt}
          defaultValue={toLocalInput(workout.endedAt ?? workout.startedAt)}
          onBlur={(e) =>
            e.target.value !== toLocalInput(workout.endedAt ?? workout.startedAt) && save('endedAt', e.target.value)
          }
        />
      </Labeled>
    </div>
  )
}

function ExerciseCard({
  item,
  bodyWeightKg,
  formula,
  active,
  isFirst,
  isLast,
  selectedSetId,
  onSelect,
}: {
  item: Item
  bodyWeightKg: number | null
  formula: Settings['oneRmFormula']
  active: boolean
  isFirst: boolean
  isLast: boolean
  selectedSetId: string | undefined
  onSelect: (id: string) => void
}) {
  const [menu, setMenu] = useState(false)
  const { snapshot, sets, previous } = item
  const labels = setLabels(sets)
  const matched = matchPrevious(sets, previous)
  const oneRm = bestOneRm(sets, snapshot, bodyWeightKg, formula)
  const needsBodyWeight = active && volumeOf(sets, snapshot, bodyWeightKg).missingBodyWeight
  return (
    <section className="card p-3!" aria-label={snapshot.name}>
      <div className="flex items-center">
        <h2 className="flex-1 pl-1 text-lg font-bold">{snapshot.name}</h2>
        <Button
          variant="ghost"
          aria-expanded={menu}
          aria-label={`${snapshot.name}のメニュー`}
          onClick={() => setMenu(!menu)}
        >
          {menu ? '閉じる' : '…'}
        </Button>
      </div>
      {menu && (
        <div className="mb-3 space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <Button disabled={isFirst} onClick={() => moveWorkoutExercise(item.id, -1)}>
              ↑ 上へ
            </Button>
            <Button disabled={isLast} onClick={() => moveWorkoutExercise(item.id, 1)}>
              ↓ 下へ
            </Button>
            <Button
              variant="danger"
              onClick={async () => toast(`${snapshot.name}を外しました`, await removeWorkoutExercise(item.id))}
            >
              外す
            </Button>
          </div>
          <Labeled label="この種目のメモ">
            <NoteField value={item.note} onSave={(note) => updateWorkoutExerciseNote(item.id, note)} />
          </Labeled>
        </div>
      )}
      {!menu && item.note && <p className="mb-2 px-1 text-sm whitespace-pre-line text-sub">{item.note}</p>}
      {(oneRm || item.targetReps) && (
        <p className="flex min-h-6 items-center px-1 text-sm text-sub tabular-nums">
          {item.targetReps && <span className="mr-3">目標 {item.targetReps}回</span>}
          {oneRm && (
            <>
              推定1RM {formatOneRm(oneRm, snapshot)}
              <Help topic="oneRm" />
            </>
          )}
        </p>
      )}
      {needsBodyWeight && (
        <a href="#/body/new" className="flex min-h-12 items-center px-1 text-sm text-accent underline">
          体重を登録すると、この種目の挙上量を計算できます
        </a>
      )}
      <ul className="space-y-1">
        {sets.map((s, i) => {
          const prev = matched[i]
          const selected = s.id === selectedSetId
          return (
            <li key={s.id}>
              <button
                aria-pressed={selected}
                onClick={() => onSelect(s.id)}
                className={`flex min-h-13 w-full items-center gap-2 rounded-xl border-2 px-2 text-left ${selected ? 'border-accent bg-raised' : 'border-transparent'}`}
              >
                <span className="w-6 shrink-0 text-center font-bold text-sub">{labels[i]}</span>
                <span className="flex-1">
                  <span
                    className={`block tabular-nums ${isDone(s) ? 'text-lg font-bold' : 'text-sub'}`}
                  >
                    {hasValues(s) ? formatSet(s, snapshot) : '未入力'}
                  </span>
                  <span className="block text-sm text-sub tabular-nums">
                    前回 {prev ? formatSet(prev, item.snapshot) : 'なし'}
                    {s.rpe !== null && ` / RPE ${s.rpe}`}
                  </span>
                </span>
                <span className={`shrink-0 text-sm ${isDone(s) ? 'font-bold text-accent' : 'text-sub'}`}>
                  {isDone(s) ? '✓ 完了' : '未完了'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button
          disabled={previous.length === 0}
          onClick={async () => toast('前回の内容を入れました', await copyPrevious(item.id, previous))}
        >
          前回をコピー
        </Button>
        <Button onClick={async () => onSelect(await addSet(item.id))}>+セット</Button>
      </div>
    </section>
  )
}

const RPES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]

function SetDock({
  item,
  set,
  index,
  showRpe,
  onComplete,
  onNext,
}: {
  item: Item
  set: SetRecord
  index: number
  showRpe: boolean
  onComplete: () => void
  onNext: () => void
}) {
  const { loadType, increment, name, unilateral } = item.snapshot
  const suggested = suggestValues(item.sets, item.previous, index, loadType, item.targetReps)
  const prev = matchPrevious(item.sets, item.previous)[index]
  const done = isDone(set)
  const label = setLabels(item.sets)[index]
  return (
    <footer
      aria-label="セットの入力"
      className="border-t border-line bg-surface px-3 pt-3 pb-[calc(env(safe-area-inset-bottom)+8px)]"
    >
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="truncate font-bold">
          {name} {set.kind === 'warmup' ? 'ウォームアップ' : `${label}セット目`}
        </span>
        <span className="shrink-0 text-sm text-sub tabular-nums">
          前回 {prev ? formatSet(prev, item.snapshot) : 'なし'}
        </span>
      </div>
      {loadType === 'time' ? (
        <Stepper
          label="時間"
          unit="秒"
          value={set.seconds}
          suggested={suggested.seconds}
          step={5}
          min={1}
          max={86400}
          integer
          clearable={!done}
          onCommit={(seconds) => updateSet(set.id, { seconds })}
          onStep={(d) => stepSet(set.id, 'seconds', d, suggested.seconds, 1)}
        />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Stepper
            label={WEIGHT_LABEL[loadType]}
            unit="kg"
            value={set.weight}
            suggested={suggested.weight}
            step={increment}
            max={1000}
            clearable={!done}
            onCommit={(weight) => updateSet(set.id, { weight })}
            onStep={(d) => stepSet(set.id, 'weight', d, suggested.weight, 0)}
          />
          <Stepper
            label={unilateral ? '左右それぞれ' : '回数'}
            unit="回"
            value={set.reps}
            suggested={suggested.reps}
            step={1}
            min={1}
            max={999}
            integer
            clearable={!done}
            onCommit={(reps) => updateSet(set.id, { reps })}
            onStep={(d) => stepSet(set.id, 'reps', d, suggested.reps, 1)}
          />
        </div>
      )}
      {showRpe && (
        <label className="mt-2 flex items-center gap-3">
          <span className="shrink-0 text-sm text-sub">RPE(きつさ)</span>
          <select
            className="field"
            value={set.rpe ?? ''}
            onChange={(e) => updateSet(set.id, { rpe: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">なし</option>
            {RPES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      )}
      <div className="mt-3 flex gap-2">
        <Button
          className="px-2! text-sm"
          onClick={async () => toast('セットを削除しました', await removeSet(set.id))}
        >
          削除
        </Button>
        <Button
          className="px-2! text-sm"
          onClick={() => updateSet(set.id, { kind: set.kind === 'work' ? 'warmup' : 'work' })}
        >
          {set.kind === 'work' ? (
            <span>
              ウォーム
              <br />
              アップに
            </span>
          ) : (
            '本番に'
          )}
        </Button>
        {done ? (
          <>
            <Button className="flex-1 px-2! text-sm" onClick={() => uncompleteSet(set.id)}>
              完了を取消
            </Button>
            <Button variant="primary" className="flex-1" onClick={onNext}>
              次へ
            </Button>
          </>
        ) : (
          <Button variant="primary" className="min-h-14 flex-1 text-xl" onClick={onComplete}>
            ✓ 完了
          </Button>
        )}
      </div>
    </footer>
  )
}
