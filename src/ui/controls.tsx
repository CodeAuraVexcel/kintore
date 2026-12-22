import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { fmt, parseNumber } from '../lib/number'
import { back } from '../lib/router'

const VARIANTS = {
  primary: 'bg-accent text-on-accent font-bold',
  plain: 'bg-raised text-ink',
  danger: 'border border-danger text-danger font-bold',
  ghost: 'text-accent',
}

export function Button({
  variant = 'plain',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type="button"
      className={`flex min-h-12 min-w-12 items-center justify-center rounded-xl px-4 active:opacity-70 disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  )
}

export function Page({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-xl px-4 pb-[calc(env(safe-area-inset-bottom)+24px+var(--timer-space,0px))]">
      <header className="sticky top-0 z-10 -mx-4 flex items-center gap-1 bg-bg px-2 pt-[env(safe-area-inset-top)]">
        <button aria-label="戻る" onClick={back} className="min-h-14 min-w-12 text-2xl text-accent">
          ‹
        </button>
        <h1 className="flex-1 truncate text-lg font-bold">{title}</h1>
        {right}
      </header>
      <main className="space-y-4 pt-2">{children}</main>
    </div>
  )
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<T, string>
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-xl bg-surface p-1">
      {(Object.keys(options) as T[]).map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={k === value}
          onClick={() => onChange(k)}
          className={`min-h-12 flex-1 rounded-lg px-2 ${k === value ? 'bg-raised font-bold underline decoration-accent decoration-2 underline-offset-4' : 'text-sub'}`}
        >
          {options[k]}
        </button>
      ))}
    </div>
  )
}

export function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-sub">{label}</span>
      {children}
    </label>
  )
}

/**
 * 数値の欄。読み取れる値になるたびに onCommit で保存する。
 * clearable でない欄を空にしたときは、離れると元の値に戻る。
 */
export function NumberField({
  value,
  placeholder,
  label,
  integer = false,
  min = 0,
  max,
  clearable,
  onCommit,
  className = '',
}: {
  value: number | null
  placeholder?: string
  label: string
  integer?: boolean
  min?: number
  max: number
  clearable: boolean
  onCommit: (v: number | null) => void
  className?: string
}) {
  // 入力中だけ手元の文字を表示し、それ以外は保存済みの値を表示する
  const [draft, setDraft] = useState<string | null>(null)
  const check = (text: string) => {
    const n = parseNumber(text)
    if (n === undefined) return undefined
    if (n === null) return clearable ? null : undefined
    return n < min || n > max || (integer && !Number.isInteger(n)) ? undefined : n
  }
  const text = draft ?? (value === null ? '' : String(value))
  return (
    <input
      aria-label={label}
      aria-invalid={draft !== null && draft !== '' && check(draft) === undefined}
      className={`field aria-invalid:border-2 aria-invalid:border-danger ${className}`}
      inputMode={integer ? 'numeric' : 'decimal'}
      autoComplete="off"
      placeholder={placeholder}
      value={text}
      onFocus={(e) => {
        setDraft(text)
        e.target.select()
      }}
      onChange={(e) => {
        setDraft(e.target.value)
        const v = check(e.target.value)
        if (v !== undefined) onCommit(v)
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

export function Stepper({
  label,
  unit,
  value,
  suggested,
  step,
  onStep,
  ...field
}: {
  label: string
  unit: string
  value: number | null
  suggested: number | null
  step: number
  integer?: boolean
  min?: number
  max: number
  clearable: boolean
  onCommit: (v: number | null) => void
  onStep: (delta: number) => void
}) {
  return (
    <div>
      <div className="mb-1 text-center text-sm text-sub">
        {label}({unit})
      </div>
      <div className="flex gap-1">
        <Button className="px-0 text-2xl" aria-label={`${label}を${fmt(step)}減らす`} onClick={() => onStep(-step)}>
          −
        </Button>
        {/* 欄の文字は16px以上を保つ */}
        <NumberField
          {...field}
          label={label}
          value={value}
          placeholder={suggested === null ? '—' : String(suggested)}
          className="px-0! text-center text-2xl! font-bold tabular-nums"
        />
        <Button className="px-0 text-2xl" aria-label={`${label}を${fmt(step)}増やす`} onClick={() => onStep(step)}>
          +
        </Button>
      </div>
    </div>
  )
}
