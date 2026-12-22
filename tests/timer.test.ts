import { expect, test, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} })
const { adjustEnd, fmtClock, remainingSeconds } = await import('../src/lib/restTimer')

test('残りは終了時刻との差。裏にいた時間もそのまま進む', () => {
  const start = 1_000_000
  const end = start + 90_000
  expect(remainingSeconds(end, start)).toBe(90)
  expect(remainingSeconds(end, start + 60_000)).toBe(30)
  expect(remainingSeconds(end, start + 300_000)).toBe(0)
})

test('±15秒。終わった後に足すと、今から15秒になる', () => {
  expect(adjustEnd(100_000, 15, 50_000)).toBe(115_000)
  expect(adjustEnd(100_000, -15, 50_000)).toBe(85_000)
  expect(adjustEnd(100_000, -15, 95_000)).toBe(95_000)
  expect(adjustEnd(100_000, 15, 200_000)).toBe(215_000)
})

test('時計の表示', () => expect([fmtClock(90), fmtClock(5), fmtClock(0)]).toEqual(['1:30', '0:05', '0:00']))
