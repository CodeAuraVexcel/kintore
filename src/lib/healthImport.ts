import { z } from 'zod'
import { parseNumber, roundTo } from './number'

// ショートカットがコピーした文字を読む。外から来た文字なので、形と範囲を確かめてから使う。
// 読めない項目は空欄(null)にし、推測で埋めない。

export interface HealthImport {
  measuredAt: string | null
  weightKg: number | null
  bodyFatPct: number | null
  leanBodyMassKg: number | null
  warnings: string[]
}

export class ImportError extends Error {}

/** これ以上離れた値が混ざったら、別の測定の可能性があるので知らせる */
const FAR_APART_MS = 30 * 60 * 1000

const value = z.union([z.number(), z.string()]).nullish()
const schema = z.object({
  v: z.literal(1),
  measuredAt: z.string().nullish(),
  weightKg: value,
  bodyFatPct: value,
  leanBodyMassKg: value,
  // 項目ごとの測定日時(任意)。日時のずれを見つけるために使う
  bodyFatAt: z.string().nullish(),
  leanBodyMassAt: z.string().nullish(),
})

export function parseHealthText(text: string): HealthImport {
  if (!text.trim()) throw new ImportError('コピーされた内容が空です。先にショートカットを実行してください。')
  if (text.length > 5000) throw new ImportError('ショートカットの結果ではない文字がコピーされています。')
  let raw: unknown
  try {
    // iPhoneが " を “ ” に変えることがある
    raw = JSON.parse(text.trim().replace(/[“”„]/g, '"'))
  } catch {
    throw new ImportError('ショートカットの結果として読み取れませんでした。もう一度実行してください。')
  }
  const result = schema.safeParse(raw)
  if (!result.success) throw new ImportError('ショートカットの結果の形が違います。手順書どおりか確認してください。')
  const d = result.data
  const warnings: string[] = []

  const number = (input: z.infer<typeof value>, label: string, unit: 'kg' | '%', max: number) => {
    const body = String(input ?? '').normalize('NFKC').trim()
    if (!body) return null
    const n = parseNumber(body.endsWith(unit) ? body.slice(0, -unit.length) : body)
    // 体脂肪率は0.18でも18でも18%。1%以下の体脂肪率はありえないので区別できる
    const v = n && unit === '%' && n <= 1 ? n * 100 : n
    if (!v || v > max) {
      warnings.push(`${label}は読み取れなかったため、空欄にしました。`)
      return null
    }
    return roundTo(v, 2)
  }
  const date = (input: string | null | undefined, label: string) => {
    if (!input?.trim()) return null
    const ok = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(input.trim())
    const time = ok ? Date.parse(input.trim()) : NaN
    if (Number.isNaN(time)) {
      warnings.push(`${label}の日時を読み取れませんでした。`)
      return null
    }
    return new Date(time).toISOString()
  }

  const measuredAt = date(d.measuredAt, '測定')
  const values = {
    weightKg: number(d.weightKg, '体重', 'kg', 500),
    bodyFatPct: number(d.bodyFatPct, '体脂肪率', '%', 100),
    leanBodyMassKg: number(d.leanBodyMassKg, '除脂肪体重', 'kg', 500),
  }
  if (Object.values(values).every((v) => v === null))
    throw new ImportError('体重などの値が入っていません。ヘルスケアの許可と、測定が届いているかを確認してください。')
  if (!measuredAt) warnings.push('測定日時を入力してください。')
  const others = [
    [values.bodyFatPct, d.bodyFatAt, '体脂肪率'],
    [values.leanBodyMassKg, d.leanBodyMassAt, '除脂肪体重'],
  ] as const
  for (const [v, at, label] of others) {
    const iso = v === null ? null : date(at, label)
    if (iso && measuredAt && Math.abs(Date.parse(iso) - Date.parse(measuredAt)) > FAR_APART_MS)
      warnings.push(`${label}は、体重と違う日時の測定です。値を確かめてください。`)
  }
  return { measuredAt, ...values, warnings }
}
