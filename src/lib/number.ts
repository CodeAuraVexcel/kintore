export const roundTo = (n: number, digits: number) => {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** 表示用。小数の余分な0は付けない */
export const fmt = (n: number, digits = 2) =>
  n.toLocaleString('ja-JP', { maximumFractionDigits: digits })

export const fmtDiff = (n: number, digits = 1) => {
  const r = roundTo(n, digits)
  return r === 0 ? '±0' : `${r > 0 ? '+' : '−'}${fmt(Math.abs(r), digits)}`
}

/**
 * 入力欄の文字を数値にする。全角やカンマ小数点も受け付ける。
 * 空なら null、数値でなければ undefined。
 */
export function parseNumber(text: string): number | null | undefined {
  const t = text.normalize('NFKC').trim().replace(',', '.')
  if (t === '') return null
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return undefined
  return Number(t)
}
