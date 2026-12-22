import { beforeEach, expect, test } from 'vitest'
import { listFullWorkouts } from '../src/db/workouts'
import { db } from '../src/db/db'
import { bodyCsv, inDateRange, toCsv, workoutCsv } from '../src/lib/csv'
import { ImportError, parseHealthText } from '../src/lib/healthImport'
import { BENCH, doneWorkout, measurement, resetDb } from './helpers'

beforeEach(resetDb)

test('筋トレCSV: 1行=1セット、日本語の見出し、BOM、端末時刻', async () => {
  const id = await doneWorkout('2026-12-01T16:00:00.000Z', BENCH, [[80, 8], [80, 12]])
  await db.workouts.update(id, { note: '=1+1,"改行\nあり"' })
  const rows = workoutCsv(await listFullWorkouts(), 'epley')
  expect(rows).toHaveLength(3)
  const row = Object.fromEntries(rows[0]!.map((h, i) => [h, rows[2]![i]]))
  expect(row).toMatchObject({
    日付: '2026-12-02', 開始: '01:00', 種目: 'ベンチプレス', 主な部位: '胸', 補助の部位: '腕・肩', セット: 2,
    '重さ(kg)': 80, 回数: 12, '挙上量(kg)': 960, '推定1RM(kg)': 112, 推定1RMは参考値: 'はい', 状態: '完了',
  })
  expect(rows.every((r) => r.length === rows[0]!.length)).toBe(true)
  const text = toCsv(rows)
  expect(text.startsWith('\uFEFF日付,')).toBe(true)
  expect(text).toContain(`"'=1+1,""改行\nあり"""`)
})

test('体組成CSV: 単位つきの見出しで、空欄は空のまま', () => {
  const rows = bodyCsv([measurement('2026-12-01T10:00:00.000Z', 70.5, { source: 'health' })])
  const row = Object.fromEntries(rows[0]!.map((h, i) => [h, rows[1]![i]]))
  expect(row).toMatchObject({ '体重(kg)': 70.5, '筋肉量(kg)': null, '骨格筋量(kg)': null, 入力方法: 'ヘルスケア' })
})

test('期間は端末時刻の日付で、両端を含む', () => {
  const iso = '2026-12-01T16:00:00.000Z' // 日本では12/2
  expect(inDateRange(iso, '2026-12-02', '2026-12-02')).toBe(true)
  expect(inDateRange(iso, '', '2026-12-01')).toBe(false)
  expect(inDateRange(iso, '', '')).toBe(true)
})

const SPEC = '{"v":1,"measuredAt":"2026-12-22T19:30:00+09:00","weightKg":70.0,"bodyFatPct":18.0,"leanBodyMassKg":57.4}'

test('SPECの形を読む', () =>
  expect(parseHealthText(SPEC)).toEqual({
    measuredAt: '2026-12-22T10:30:00.000Z', weightKg: 70, bodyFatPct: 18, leanBodyMassKg: 57.4, warnings: [],
  }))

test('体脂肪率は0.18でも18でも18%。文字の数字、単位、曲がった引用符も読む', () => {
  const t = '{“v”:1,“measuredAt”:“2026-12-22T19:30:00+09:00”,“weightKg”:“70.35 kg”,“bodyFatPct”:“0.182”,“leanBodyMassKg”:“57.4”}'
  expect(parseHealthText(t)).toMatchObject({ weightKg: 70.35, bodyFatPct: 18.2, leanBodyMassKg: 57.4, warnings: [] })
  expect(parseHealthText(SPEC.replace('18.0', '"18 %"')).bodyFatPct).toBe(18)
})

test('ない項目と読めない項目は空欄にし、読めないときは知らせる', () => {
  const r = parseHealthText('{"v":1,"measuredAt":"昨日","weightKg":"70","bodyFatPct":"","leanBodyMassKg":"126 lb"}')
  expect(r).toMatchObject({ measuredAt: null, weightKg: 70, bodyFatPct: null, leanBodyMassKg: null })
  expect(r.warnings.join()).toMatch(/日時を読み取れません.*|除脂肪体重は読み取れなかった/)
  expect(r.warnings).toHaveLength(3)
})

test('日時が大きく離れた値を知らせる', () => {
  const t = (at: string) => SPEC.replace('}', `,"bodyFatAt":"${at}"}`)
  expect(parseHealthText(t('2026-12-20T19:30:00+09:00')).warnings).toEqual([
    '体脂肪率は、体重と違う日時の測定です。値を確かめてください。',
  ])
  expect(parseHealthText(t('2026-12-22T19:31:00+09:00')).warnings).toEqual([])
})

test('関係のない文字は受け付けない', () => {
  for (const bad of ['', 'こんにちは', '{"v":2}', '[]', '{"v":1}', 'x'.repeat(6000)])
    expect(() => parseHealthText(bad)).toThrow(ImportError)
})
