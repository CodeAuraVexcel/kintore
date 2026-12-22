import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { MUSCLES, type Exercise, type Muscle } from '../db/schema'
import { go } from '../lib/router'
import { Button } from './controls'

export function ExerciseList({
  exercises,
  onPick,
}: {
  exercises: Exercise[]
  onPick: (e: Exercise) => void
}) {
  const [search, setSearch] = useState('')
  const [muscle, setMuscle] = useState<Muscle | ''>('')
  const word = search.trim()
  const hits = exercises.filter((e) => (!muscle || e.primaryMuscle === muscle) && e.name.includes(word))
  return (
    <>
      <input
        className="field"
        type="search"
        aria-label="種目を検索"
        placeholder="種目名で探す"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div role="group" aria-label="部位で絞り込む" className="grid grid-cols-4 gap-2">
        {[['', 'すべて'] as const, ...(Object.entries(MUSCLES) as [Muscle, string][])].map(([k, label]) => (
          <button
            key={k}
            aria-pressed={muscle === k}
            onClick={() => setMuscle(k)}
            className={`min-h-12 rounded-xl border-2 ${muscle === k ? 'border-accent bg-raised font-bold' : 'border-line text-sub'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <ul className="divide-y divide-line rounded-2xl bg-surface">
        {hits.map((e) => (
          <li key={e.id}>
            <button
              className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left"
              onClick={() => onPick(e)}
            >
              <span>{e.name}</span>
              <span className="shrink-0 text-sm text-sub">
                {e.hidden && '非表示 / '}
                {MUSCLES[e.primaryMuscle]}
              </span>
            </button>
          </li>
        ))}
        {hits.length === 0 && <li className="p-4 text-sub">当てはまる種目がありません。</li>}
      </ul>
    </>
  )
}

export function ExercisePicker({ onPick, onClose }: { onPick: (e: Exercise) => void; onClose: () => void }) {
  const exercises = useLiveQuery(() => db.exercises.filter((e) => !e.hidden).toArray())
  return (
    <div className="mx-auto max-w-xl px-4 pb-[calc(env(safe-area-inset-bottom)+24px+var(--timer-space,0px))]">
      <header className="sticky top-0 z-10 flex items-center justify-between bg-bg pt-[env(safe-area-inset-top)]">
        <h1 className="text-lg font-bold">種目を選ぶ</h1>
        <Button variant="ghost" onClick={onClose}>
          閉じる
        </Button>
      </header>
      <main className="space-y-3">
        {exercises && <ExerciseList exercises={exercises} onPick={onPick} />}
        <Button className="w-full" onClick={() => go('/exercises/new')}>
          新しい種目を作る
        </Button>
      </main>
    </div>
  )
}
