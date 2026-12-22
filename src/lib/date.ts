const pad = (n: number) => String(n).padStart(2, '0')

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })

export const fmtDateTime = (iso: string) => `${fmtDate(iso)} ${fmtTime(iso)}`

export function fmtDuration(fromIso: string, toIso: string) {
  const min = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60000))
  return min < 60 ? `${min}分` : `${Math.floor(min / 60)}時間${min % 60}分`
}

/** datetime-local の欄に入れる、端末時刻の文字列 */
export function toLocalInput(iso: string) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fromLocalInput(value: string): string | null {
  const d = new Date(value)
  return value && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}

/** 端末時刻で、その週の月曜0時 */
export function startOfWeek(now: Date) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

/** 最後のバックアップ(なければ最初の記録)から14日を過ぎ、その後に新しい記録があるか */
export function backupIsDue(lastBackupAt: string | null, recordDates: string[], now: Date) {
  const sorted = [...recordDates].sort()
  const newest = sorted.at(-1)
  const base = lastBackupAt ?? sorted[0]
  if (!newest || !base) return false
  const overdue = now.getTime() - Date.parse(base) > 14 * 24 * 60 * 60 * 1000
  return overdue && (lastBackupAt === null || newest > lastBackupAt)
}
