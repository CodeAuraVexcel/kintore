import { expect, test } from 'vitest'
import { backupIsDue, fromLocalInput, startOfWeek, toLocalInput } from '../src/lib/date'
import { fmtDiff, parseNumber } from '../src/lib/number'

test('数値の読み取り: 全角とカンマ小数点を受け付け、数値でないものは区別する', () => {
  expect(parseNumber('72.5')).toBe(72.5)
  expect(parseNumber('72.')).toBe(72)
  expect(parseNumber('72,5')).toBe(72.5)
  expect(parseNumber('８0．5')).toBe(80.5)
  expect(parseNumber(' ')).toBeNull()
  for (const bad of ['abc', '-5', '1e3', '1.2.3', '.']) expect(parseNumber(bad)).toBeUndefined()
})

test('差の表示', () => {
  expect(fmtDiff(0.5)).toBe('+0.5')
  expect(fmtDiff(-1.25)).toBe('−1.2')
  expect(fmtDiff(0.04)).toBe('±0')
})

test('週は月曜0時から始まる', () => {
  const monday = new Date(2026, 11, 21).getTime()
  expect(startOfWeek(new Date(2026, 11, 21, 0, 0)).getTime()).toBe(monday)
  expect(startOfWeek(new Date(2026, 11, 27, 23, 59)).getTime()).toBe(monday)
  expect(startOfWeek(new Date(2026, 11, 28)).getTime()).not.toBe(monday)
})

test('日時の欄とUTCの相互変換', () => {
  expect(toLocalInput('2026-12-22T10:30:15.000Z')).toBe('2026-12-22T19:30')
  expect(fromLocalInput('2026-12-22T19:30')).toBe('2026-12-22T10:30:00.000Z')
  expect(fromLocalInput('')).toBeNull()
})

test('バックアップの案内は14日を過ぎ、新しい記録があるときだけ', () => {
  const now = new Date('2026-12-22T00:00:00Z')
  const old = '2026-12-01T00:00:00.000Z'
  const recent = '2026-12-20T00:00:00.000Z'
  expect(backupIsDue(null, [], now)).toBe(false)
  expect(backupIsDue(null, [recent], now)).toBe(false)
  expect(backupIsDue(null, [recent, old], now)).toBe(true)
  expect(backupIsDue(old, [recent], now)).toBe(true)
  expect(backupIsDue(old, ['2026-11-01T00:00:00.000Z'], now)).toBe(false)
  expect(backupIsDue(recent, [recent], now)).toBe(false)
})
