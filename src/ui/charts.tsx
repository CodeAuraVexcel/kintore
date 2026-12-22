import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts'
import { niceTicks, timeTicks } from '../lib/analysis'
import { fmtDate } from '../lib/date'
import { fmt } from '../lib/number'

export interface Point {
  t: number
  /** 点で描く値 */
  value: number
  /** 線で結ぶ値。省くと value を結ぶ */
  line?: number
  /** 参考値は中を抜いた点にする */
  hollow?: boolean
  /** 吹き出しと表に出す日付。省くと t の日付 */
  label?: string
}

const Y_WIDTH = 48
const RIGHT = 12

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/**
 * 横軸が日時のグラフ。1つのグラフに単位は1つだけ。
 * domain と左右の余白をそろえれば、上下に並べたグラフの横軸が一致する。
 */
export function TimeChart({
  title,
  unit,
  digits,
  points,
  domain,
  kind = 'line',
  height = 200,
  lineLabel,
}: {
  title: string
  unit: string
  digits: number
  points: Point[]
  domain: [number, number]
  kind?: 'line' | 'bar'
  height?: number
  /** 線の値に別の名前があるとき(7日平均など) */
  lineLabel?: string
}) {
  const [ref, width] = useWidth()
  const yTicks = niceTicks(
    points.flatMap((p) => [p.value, p.line ?? p.value]),
    kind === 'bar',
  )
  const data = points.map((p) => ({ ...p, line: p.line ?? p.value }))
  const long = domain[1] - domain[0] > 330 * 86_400_000
  const tick = (t: number) => {
    const d = new Date(t)
    return long ? `${String(d.getFullYear()).slice(2)}/${d.getMonth() + 1}` : `${d.getMonth() + 1}/${d.getDate()}`
  }
  const weeks = (domain[1] - domain[0]) / (7 * 86_400_000)
  const barSize = Math.min(24, Math.max(2, ((width - Y_WIDTH - RIGHT) / weeks) * 0.75))
  const name = (p: Point) => p.label ?? fmtDate(new Date(p.t).toISOString())
  const text = (n: number) => `${fmt(n, digits)}${unit}`
  return (
    <figure>
      <div ref={ref} role="img" aria-label={`${title}のグラフ。${points.length}件`} style={{ height }}>
        {width > 0 && (
          <ComposedChart
            width={width}
            height={height}
            data={data}
            margin={{ top: 8, right: RIGHT, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--color-line)" strokeOpacity={0.6} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={domain}
              allowDataOverflow
              ticks={timeTicks(domain)}
              tickFormatter={tick}
              tick={{ fill: 'var(--color-sub)', fontSize: 12 }}
              stroke="var(--color-line)"
              tickLine={false}
              interval="preserveStart"
            />
            <YAxis
              width={Y_WIDTH}
              domain={[yTicks[0]!, yTicks.at(-1)!]}
              ticks={yTicks}
              interval={0}
              tickFormatter={(n: number) => (n >= 10000 ? `${fmt(n / 1000, 1)}k` : fmt(n, 2))}
              tick={{ fill: 'var(--color-sub)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={kind === 'bar' ? false : { stroke: 'var(--color-sub)' }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as Point | undefined
                if (!active || !p) return null
                return (
                  <div className="rounded-xl border border-line bg-raised px-3 py-2 text-sm">
                    <p className="text-sub">{name(p)}</p>
                    <p className="font-bold tabular-nums">
                      {text(p.value)}
                      {p.hollow && '(参考値)'}
                    </p>
                    {lineLabel && p.line !== undefined && (
                      <p className="tabular-nums">
                        {lineLabel} {text(p.line)}
                      </p>
                    )}
                  </div>
                )
              }}
            />
            {kind === 'bar' ? (
              <Bar
                dataKey="value"
                fill="var(--color-accent)"
                barSize={barSize}
                radius={[Math.min(4, barSize / 2), Math.min(4, barSize / 2), 0, 0]}
                isAnimationActive={false}
              />
            ) : (
              <Line
                dataKey="line"
                stroke="var(--color-accent)"
                strokeWidth={2}
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
            )}
            {kind === 'line' && (
              <Line
                dataKey="value"
                stroke="none"
                isAnimationActive={false}
                activeDot={{ r: 6, fill: 'var(--color-accent)', stroke: 'var(--color-surface)', strokeWidth: 2 }}
                dot={({ cx, cy, index }: { cx?: number; cy?: number; index?: number }) => {
                  const hollow = data[index ?? 0]?.hollow
                  return (
                    <circle
                      key={index}
                      cx={cx}
                      cy={cy}
                      r={data.length > 60 ? 2 : 4}
                      fill={hollow ? 'var(--color-surface)' : 'var(--color-accent)'}
                      fillOpacity={lineLabel ? 0.55 : 1}
                      stroke={hollow ? 'var(--color-accent)' : 'none'}
                      strokeWidth={2}
                    />
                  )
                }}
              />
            )}
          </ComposedChart>
        )}
      </div>
      <Table points={points} name={name} text={text} lineLabel={lineLabel} title={title} />
    </figure>
  )
}

/** グラフと同じ値を文字で読むための表。開いたときだけ中身を作る */
function Table({
  title,
  points,
  name,
  text,
  lineLabel,
}: {
  title: string
  points: Point[]
  name: (p: Point) => string
  text: (n: number) => string
  lineLabel?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="min-h-12 content-center text-sm text-sub">{title}を表で見る</summary>
      {open && (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="sticky top-0 bg-surface text-left text-sub">
              <tr>
                <th className="py-2 font-normal">日付</th>
                <th className="text-right font-normal">値</th>
                {lineLabel && <th className="text-right font-normal">{lineLabel}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {points.toReversed().map((p) => (
                <tr key={p.t}>
                  <td className="py-2">{name(p)}</td>
                  <td className="text-right">
                    {text(p.value)}
                    {p.hollow && '(参考値)'}
                  </td>
                  {lineLabel && <td className="text-right">{p.line === undefined ? '' : text(p.line)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  )
}

export const ChartCard = ({ title, note, children }: { title: ReactNode; note?: string; children: ReactNode }) => (
  <section className="card">
    <h2 className="flex items-center font-bold">{title}</h2>
    {note && <p className="mb-2 text-sm text-sub">{note}</p>}
    {children}
  </section>
)
