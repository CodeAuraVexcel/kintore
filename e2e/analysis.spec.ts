import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fakeYearBackup } from '../tests/fakeYear'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

async function openWithYear(page: Page) {
  await page.goto('/')
  await button(page, 'このままSafariで試す').click()
  await page.goto('/#/backup')
  const buffer = Buffer.from(JSON.stringify(fakeYearBackup(new Date())))
  await page.getByLabel('復元するファイル').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer })
  await button(page, 'すべて置き換え').click()
  await button(page, '置き換える').click()
  await expect(page.getByText('復元しました')).toBeVisible()
}

test('1年分(週4回)でも、分析画面がおおむね1秒以内に出る', async ({ page }) => {
  await openWithYear(page)
  await page.goto('/#/')
  await expect(page.getByText('最新の体組成')).toBeVisible()
  const elapsed = (action: string, done: string) =>
    page.evaluate(
      async ([a, d]) => {
        const start = performance.now()
        ;(0, eval)(a!)
        while (!(0, eval)(d!)) await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        return performance.now() - start
      },
      [action, done],
    )
  const curves = "document.querySelectorAll('.recharts-line-curve').length"
  const times: Record<string, number> = {}
  times['分析を開く'] = await elapsed("location.hash = '/analysis'", `${curves} > 0`)
  await page.getByLabel('期間').selectOption('y1')
  await expect(page.getByRole('img', { name: /体重のグラフ。20\d件/ })).toBeVisible()
  const press = (name: string) => `[...document.querySelectorAll('button')].find(b => b.textContent === '${name}').click()`
  times['筋トレ量'] = await elapsed(press('筋トレ量'), "document.querySelectorAll('.recharts-bar-rectangle').length > 40")
  times['種目別'] = await elapsed(press('種目別'), "document.body.innerText.includes('重さごとの最高回数')")
  times['履歴'] = await elapsed("location.hash = '/history'", "document.querySelectorAll('li a').length > 200")
  console.log(Object.entries(times).map(([k, v]) => `${k} ${Math.round(v)}ms`).join(' / '))
  for (const t of Object.values(times)) expect(t).toBeLessThan(1000)
})

test('種目別に推移、自己ベスト、次の重さの目安が出る', async ({ page }) => {
  await openWithYear(page)
  await page.goto('/#/analysis')
  await button(page, '種目別').click()
  await page.getByLabel('種目', { exact: true }).selectOption({ label: 'ベンチプレス' })
  await expect(page.getByRole('heading', { name: '自己ベスト' })).toBeVisible()
  await expect(page.getByText('体重比')).toBeVisible()
  await page.getByLabel('目標回数').fill('5')
  await expect(page.getByText('次に扱う重さの目安')).toBeVisible()
  await page.getByText('推定1RMを表で見る').click()
  await expect(page.getByRole('table')).toBeVisible()
  await page.getByLabel('種目', { exact: true }).selectOption({ label: 'プランク' })
  await expect(page.getByText(/時間で記録する種目は/)).toBeVisible()
})

test('自己ベストの更新を、記録中と結果で知らせる', async ({ page }) => {
  await page.goto('/')
  await button(page, 'このままSafariで試す').click()
  for (const weight of ['80', '85']) {
    await button(page, 'トレーニングを始める').click()
    await button(page, '+種目を追加').click()
    await page.getByRole('button', { name: /^ベンチプレス/ }).click()
    await page.getByLabel('重さ', { exact: true }).fill(weight)
    await page.getByLabel('回数', { exact: true }).fill('8')
    await button(page, '✓ 完了').click()
    if (weight === '80') await expect(page.getByText('80kg × 8回').first()).toBeVisible()
    else await expect(page.getByText('自己ベスト更新:最大重量、推定1RM、1回の総挙上量')).toBeVisible()
    await button(page, '終了').click()
    await button(page, '終了する').click()
    await expect(page.getByText('おつかれさまでした')).toBeVisible()
    await expect(page.getByRole('heading', { name: '自己ベスト更新' })).toHaveCount(weight === '80' ? 0 : 1)
    await button(page, '体組成はあとで入力').click()
  }
})

const PASTE =
  '{"v":1,"measuredAt":"2026-12-22T19:30:00+09:00","weightKg":"70","bodyFatPct":"0.18","leanBodyMassKg":"57.4","bodyFatAt":"2026-12-20T19:30:00+09:00"}'

for (const denied of [false, true])
  test(`ヘルスケアの貼り付けを、確かめてから保存できる(${denied ? '読み取りを拒否' : '自動'})`, async ({ page }) => {
    await page.addInitScript(
      ([text, deny]) =>
        Object.defineProperty(navigator, 'clipboard', {
          value: { readText: async () => (deny ? Promise.reject(new DOMException('', 'NotAllowedError')) : text) },
        }),
      [PASTE, denied] as const,
    )
    await page.goto('/')
    await button(page, 'このままSafariで試す').click()
    await button(page, '体組成を入力').click()
    await button(page, '貼り付けて取り込む').click()
    if (denied) {
      await page.getByLabel(/長押しして/).fill(PASTE)
      await button(page, 'この内容を取り込む').click()
    }
    await expect(page.getByText(/体脂肪率は、体重と違う日時の測定です/)).toBeVisible()
    await expect(page.getByLabel('測定日時')).toHaveValue('2026-12-22T19:30')
    await expect(page.getByLabel('体脂肪率')).toHaveValue('18')
    await expect(page.locator('#body-leanBodyMassKg')).toHaveValue('57.4')
    await expect(page.locator('#body-muscleMassKg')).toHaveValue('')
    await page.locator('#body-muscleMassKg').fill('54')
    await button(page, '保存').click()
    await expect(page.getByText('体組成を保存しました')).toBeVisible()
    await expect(page.getByText('54', { exact: true })).toBeVisible()
  })

test('CSVを書き出せる', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined }))
  await openWithYear(page)
  const download = page.waitForEvent('download')
  await button(page, /筋トレを書き出す/).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('kintore-workouts.csv')
  const text = await readFile(await file.path(), 'utf8')
  expect(text.startsWith('\uFEFF日付,開始')).toBe(true)
  expect(text.trim().split('\r\n').length).toBeGreaterThan(4900)
})
