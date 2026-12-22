import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { getSettings, updateSettings } from '../db/db'
import { FORMULAS } from '../db/schema'
import { fmtDateTime } from '../lib/date'
import { requestPersist, type PersistState } from '../lib/device'
import { Labeled, NumberField, Segmented } from '../ui/controls'

const PERSIST_TEXT: Record<PersistState, string> = {
  granted: '保護されています(自動では消されにくい状態です)',
  denied: '保護されていません。こまめにバックアップしてください',
  unsupported: 'この端末では確認できません。こまめにバックアップしてください',
}

const linkClass = 'flex min-h-14 items-center justify-between px-4'

export function SettingsPage() {
  const settings = useLiveQuery(getSettings)
  const [persist, setPersist] = useState<PersistState | null>(null)
  useEffect(() => {
    void requestPersist().then(setPersist)
  }, [])
  if (!settings) return null
  return (
    <>
      <h1 className="text-2xl font-bold">設定</h1>
      <nav className="divide-y divide-line rounded-2xl bg-surface">
        <a href="#/templates" className={linkClass}>
          テンプレート <span aria-hidden>›</span>
        </a>
        <a href="#/exercises" className={linkClass}>
          種目の追加と編集 <span aria-hidden>›</span>
        </a>
        <a href="#/backup" className={linkClass}>
          <span>
            バックアップと出力
            <span className="block text-sm text-sub">
              最後:{settings.lastBackupAt ? fmtDateTime(settings.lastBackupAt) : 'まだありません'}
            </span>
          </span>
          <span aria-hidden>›</span>
        </a>
      </nav>
      <Labeled label="身長(cm)">
        <NumberField
          label="身長"
          value={settings.heightCm}
          min={50}
          max={250}
          clearable
          onCommit={(heightCm) => updateSettings({ heightCm })}
        />
      </Labeled>
      <section>
        <h2 className="mb-1 text-sm text-sub">推定1RMの計算式(過去の記録も同じ式で計算し直します)</h2>
        <Segmented
          label="推定1RMの計算式"
          options={FORMULAS}
          value={settings.oneRmFormula}
          onChange={(oneRmFormula) => updateSettings({ oneRmFormula })}
        />
      </section>
      <label className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-2">
        <span>
          セット完了で休憩タイマーを始める
          <span className="block text-sm text-sub">
            長さは種目ごとに変えられます。別のアプリの使用中や画面ロック中は、音も通知も出ません。
          </span>
        </span>
        <input
          type="checkbox"
          className="size-6 shrink-0 accent-accent"
          checked={settings.autoTimer}
          onChange={(e) => updateSettings({ autoTimer: e.target.checked })}
        />
      </label>
      <section>
        <h2 className="mb-1 text-sm text-sub">画面の色</h2>
        <Segmented
          label="画面の色"
          options={{ dark: 'ダーク', light: 'ライト' }}
          value={settings.theme}
          onChange={(theme) => updateSettings({ theme })}
        />
      </section>
      <label className="flex min-h-14 items-center justify-between rounded-2xl bg-surface px-4">
        RPE(きつさ)を記録する
        <input
          type="checkbox"
          className="size-6 accent-accent"
          checked={settings.showRpe}
          onChange={(e) => updateSettings({ showRpe: e.target.checked })}
        />
      </label>
      <section className="card space-y-2">
        <h2 className="font-bold">データの保存</h2>
        <p>{persist ? PERSIST_TEXT[persist] : '確認中…'}</p>
        <p className="text-sm text-sub">
          記録はこのiPhoneの中だけにあり、外部へは送りません。次のときは記録が消えるか、引き継げません。先にバックアップしてください。
        </p>
        <ul className="list-disc pl-5 text-sm text-sub">
          <li>ホーム画面のアプリを削除したとき</li>
          <li>アプリのURL(ドメイン)が変わったとき</li>
          <li>iPhoneを買い替えたとき</li>
        </ul>
      </section>
    </>
  )
}
