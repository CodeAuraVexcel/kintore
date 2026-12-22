import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

async function open(page: Page) {
  await page.goto('/')
  await button(page, 'このままSafariで試す').click()
}

async function startBench(page: Page) {
  await button(page, 'トレーニングを始める').click()
  await button(page, '+種目を追加').click()
  await page.getByRole('button', { name: /^ベンチプレス/ }).click()
}

async function recordBench(page: Page) {
  await startBench(page)
  await page.getByLabel('重さ', { exact: true }).fill('80')
  await page.getByLabel('回数', { exact: true }).fill('8')
  await button(page, '✓ 完了').click()
  await expect(page.getByText('✓ 完了', { exact: true })).toHaveCount(2)
  await button(page, '終了').click()
  await button(page, '終了する').click()
  await expect(page.getByText('おつかれさまでした')).toBeVisible()
}

test('Safariのタブでは、先にホーム画面への追加を案内する', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('先にホーム画面へ追加してください')).toBeVisible()
  await expect(button(page, 'トレーニングを始める')).toHaveCount(0)
})

test('1回分を記録し、体組成を入れ、履歴で見て修正と削除ができる', async ({ page }) => {
  await open(page)
  await recordBench(page)
  await button(page, '体組成を入力').click()
  await page.getByLabel(/^体重/).fill('70.5')
  await page.getByLabel('体脂肪率').fill('18.2')
  await button(page, '保存').click()
  await expect(page.getByText('70.5')).toBeVisible()

  await page.getByRole('link', { name: '履歴' }).click()
  await page.getByRole('link', { name: /ベンチプレス/ }).click()
  await expect(page.getByText('80kg × 8回')).toBeVisible()
  await expect(page.getByText('このときの体組成:70.5kg')).toBeVisible()

  await button(page, '修正').click()
  await page.getByRole('button', { name: /80kg × 8回/ }).click()
  await button(page, '重さを2.5増やす').click()
  await button(page, '修正を終える').first().click()
  await expect(page.getByText('82.5kg × 8回')).toBeVisible()

  await button(page, '削除').click()
  await button(page, '削除する').click()
  await expect(page.getByText('まだトレーニングの記録がありません。')).toBeVisible()
})

test('前回が表示され、未入力のまま完了すると前回値が入る', async ({ page }) => {
  await open(page)
  await recordBench(page)
  await button(page, '体組成はあとで入力').click()
  await startBench(page)
  await expect(page.getByText('前回 80kg × 8回').first()).toBeVisible()
  await expect(page.getByLabel('重さ', { exact: true })).toHaveAttribute('placeholder', '80')
  await button(page, '✓ 完了').click()
  await expect(page.getByText('すべてのセットが完了しています')).toBeVisible()
  await button(page, '+セット').click()
  await button(page, '重さを2.5増やす').click()
  await button(page, '重さを2.5増やす').click()
  await expect(page.getByLabel('重さ', { exact: true })).toHaveValue('85')
  await button(page, '前回をコピー').click()
  await expect(page.getByText('前回の内容を入れました')).toBeVisible()
})

test('見える範囲が狭くなっても(キーボード表示など)、完了ボタンが画面内に残る', async ({ page }) => {
  await open(page)
  await startBench(page)
  await page.setViewportSize({ width: 375, height: 420 })
  await expect(button(page, '✓ 完了')).toBeInViewport({ ratio: 1 })
})

test('入力途中で閉じても、続きから再開できる', async ({ page, context }) => {
  await open(page)
  await startBench(page)
  await page.getByLabel('重さ', { exact: true }).fill('62.5')
  await expect(page.getByRole('button', { name: /62\.5kg × —回/ })).toBeVisible()
  await page.close()
  const again = await context.newPage()
  await open(again)
  await button(again, /記録を再開/).click()
  await expect(again.getByLabel('重さ', { exact: true })).toHaveValue('62.5')
})

test('書き出して全部置き換えると、同じ記録に戻る', async ({ page }) => {
  // 共有シートは自動テストで操作できないので、ダウンロードの経路で確かめる
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined }))
  await open(page)
  await recordBench(page)
  await page.goto('/#/backup')
  const download = page.waitForEvent('download')
  await button(page, 'バックアップを書き出す').click()
  const path = await (await download).path()
  const buffer = await readFile(path)
  await expect(page.getByText('バックアップを書き出しました')).toBeVisible()

  await page.goto('/#/history')
  await page.getByRole('link', { name: /ベンチプレス/ }).click()
  await button(page, '削除').click()
  await button(page, '削除する').click()
  await expect(page.getByText('まだトレーニングの記録がありません。')).toBeVisible()

  await page.goto('/#/backup')
  await page.getByLabel('復元するファイル').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer })
  await button(page, 'すべて置き換え').click()
  await button(page, '置き換える').click()
  await expect(page.getByText('復元しました')).toBeVisible()
  await page.goto('/#/history')
  await expect(page.getByRole('link', { name: /ベンチプレス/ })).toBeVisible()
})

test('種目を作って記録に使える', async ({ page }) => {
  await open(page)
  await page.goto('/#/exercises/new')
  await page.getByLabel('種目名').fill('<b>自作</b>')
  await button(page, '保存').click()
  await page.goto('/#/')
  await button(page, 'トレーニングを始める').click()
  await button(page, '+種目を追加').click()
  await page.getByRole('button', { name: /<b>自作<\/b>/ }).click()
  await expect(page.getByRole('heading', { name: '<b>自作</b>' })).toBeVisible()
})

test('前回から大きく外れた体重は確認を出し、保存は止めない', async ({ page }) => {
  await open(page)
  for (const weight of ['70', '80']) {
    await page.goto(`/#/body/new?n=${weight}`)
    await page.getByLabel(/^体重/).fill(weight)
    await button(page, '保存').click()
    if (weight === '80') {
      await expect(page.getByText('前回から大きく変わっています')).toBeVisible()
      await button(page, 'このまま保存').click()
      await button(page, '保存する').click() // 同じ日時の重複
    }
    await expect(page.getByText(weight, { exact: true })).toBeVisible()
  }
  await expect(page.getByText('前回差 +10')).toBeVisible()
})
