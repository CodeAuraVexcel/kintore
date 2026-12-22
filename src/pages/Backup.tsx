import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import {
  BackupError,
  countBackup,
  createBackup,
  parseBackup,
  restoreMerge,
  restoreReplace,
  type Backup,
  type Counts,
} from '../db/backup'
import { listMeasurements } from '../db/body'
import { getSettings, updateSettings } from '../db/db'
import { listFullWorkouts } from '../db/workouts'
import { bodyCsv, inDateRange, toCsv, workoutCsv } from '../lib/csv'
import { fmtDateTime, toLocalInput } from '../lib/date'
import { saveFile } from '../lib/device'
import { Button, Labeled, Page } from '../ui/controls'
import { confirmDialog, toast } from '../ui/overlay'

const countText = (c: Counts) =>
  `トレーニング ${c.workouts}回 / セット ${c.sets}件 / 体組成 ${c.bodyMeasurements}件 / 種目 ${c.exercises}件`

const errorText = (e: unknown) =>
  e instanceof BackupError ? e.message : '復元に失敗しました。データは元のままです。'

export function BackupPage() {
  // 共有シートはボタンを押した直後しか開けないため、書き出す内容を先に用意しておく
  const backup = useLiveQuery(createBackup)
  const [loaded, setLoaded] = useState<Backup | null>(null)
  const [error, setError] = useState<string | null>(null)

  const exportNow = async () => {
    if (!backup) return
    const stamp = toLocalInput(backup.exportedAt).replace(/[-:]/g, '').replace('T', '-')
    const file = new File([JSON.stringify(backup)], `kintore-${stamp}.json`, { type: 'application/json' })
    if (!(await saveFile(file))) return
    await updateSettings({ lastBackupAt: backup.exportedAt })
    toast('バックアップを書き出しました')
  }

  const choose = async (file: File | undefined) => {
    setLoaded(null)
    setError(null)
    if (!file) return
    try {
      setLoaded(parseBackup(await file.text()))
    } catch (e) {
      setError(errorText(e))
    }
  }

  const restore = async (mode: 'replace' | 'merge') => {
    if (!loaded) return
    if (mode === 'replace') {
      const ok = await confirmDialog({
        title: '今のデータをすべて置き換えますか?',
        body: '今この端末にある記録は消え、元に戻せません。',
        ok: '置き換える',
        danger: true,
      })
      if (!ok) return
    }
    try {
      if (mode === 'replace') {
        await restoreReplace(loaded)
        toast('復元しました')
      } else {
        const added = await restoreMerge(loaded)
        toast(`トレーニング${added.workouts}回、体組成${added.bodyMeasurements}件を追加しました`)
      }
      setLoaded(null)
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <Page title="バックアップと出力">
      <section className="card space-y-3">
        <h2 className="font-bold">書き出す</h2>
        <p className="text-sub">
          全部の記録を1つのファイルにします。「“ファイル”に保存」でiCloud Driveなどに置いてください。
        </p>
        {backup && <p className="text-sm">{countText(countBackup(backup))}</p>}
        <Button variant="primary" className="w-full" disabled={!backup} onClick={exportNow}>
          バックアップを書き出す
        </Button>
      </section>
      <CsvExport />
      <section className="card space-y-3">
        <h2 className="font-bold">復元する</h2>
        <label className="block">
          <span className="mb-2 block text-sub">書き出したファイル(kintore-….json)を選びます。</span>
          <input
            type="file"
            aria-label="復元するファイル"
            accept=".json,application/json"
            className="field"
            onChange={(e) => choose(e.target.files?.[0])}
          />
        </label>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {loaded && (
          <div className="space-y-3">
            <p>
              {fmtDateTime(loaded.exportedAt)}のバックアップ
              <span className="block text-sm text-sub">{countText(countBackup(loaded))}</span>
            </p>
            <Button className="w-full" onClick={() => restore('merge')}>
              追加で取り込む
            </Button>
            <p className="text-sm text-sub">この端末にない記録だけを足します。設定は今のままです。</p>
            <Button variant="danger" className="w-full" onClick={() => restore('replace')}>
              すべて置き換え
            </Button>
            <p className="text-sm text-sub">
              今の記録を消して、ファイルの内容にします。先に上の「バックアップを書き出す」で今の記録を残せます。
            </p>
          </div>
        )}
      </section>
    </Page>
  )
}

function CsvExport() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  // 共有シートのため、これも先に読んでおく
  const data = useLiveQuery(async () => ({
    workouts: (await listFullWorkouts()).reverse(),
    body: (await listMeasurements()).reverse(),
    formula: (await getSettings()).oneRmFormula,
  }))
  const workouts = data?.workouts.filter((w) => inDateRange(w.workout.startedAt, from, to)) ?? []
  const body = data?.body.filter((m) => inDateRange(m.measuredAt, from, to)) ?? []
  const setCount = workouts.flatMap((w) => w.exercises).flatMap((e) => e.sets).length

  const save = async (name: string, rows: Parameters<typeof toCsv>[0]) => {
    const range = from || to ? `-${from}_${to}` : ''
    if (await saveFile(new File([toCsv(rows)], `kintore-${name}${range}.csv`, { type: 'text/csv' })))
      toast('CSVを書き出しました')
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-bold">表にして書き出す(CSV)</h2>
      <p className="text-sub">Excelで開いたり、AIに渡したりするための形式です。復元には使えません。</p>
      <div className="grid grid-cols-2 gap-3">
        <Labeled label="いつから(空なら最初)">
          <input type="date" className="field" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </Labeled>
        <Labeled label="いつまで(空なら最後)">
          <input type="date" className="field" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Labeled>
      </div>
      <Button
        className="w-full"
        disabled={!data || setCount === 0}
        onClick={() => data && save('workouts', workoutCsv(workouts, data.formula))}
      >
        筋トレを書き出す({setCount}セット)
      </Button>
      <Button className="w-full" disabled={body.length === 0} onClick={() => save('body', bodyCsv(body))}>
        体組成を書き出す({body.length}件)
      </Button>
    </section>
  )
}
