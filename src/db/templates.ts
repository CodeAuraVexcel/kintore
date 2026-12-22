import { db, newId } from './db'
import type { Template } from './schema'

const nextOrder = (list: Template[]) => Math.max(-1, ...list.map((t) => t.order)) + 1

export const listTemplates = async () =>
  (await db.templates.toArray()).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ja'))

/** 保存する。新しいものは一覧の最後に置く */
export async function saveTemplate(template: Omit<Template, 'order'>) {
  await db.transaction('rw', db.templates, async () => {
    const old = await db.templates.get(template.id)
    await db.templates.put({ ...template, order: old?.order ?? nextOrder(await listTemplates()) })
  })
}

export async function duplicateTemplate(id: string) {
  await db.transaction('rw', db.templates, async () => {
    const source = await db.templates.get(id)
    if (source) await saveTemplate({ ...source, id: newId(), name: `${source.name}のコピー` })
  })
}

export async function moveTemplate(id: string, direction: -1 | 1) {
  await db.transaction('rw', db.templates, async () => {
    const list = await listTemplates()
    const from = list.findIndex((t) => t.id === id)
    const other = list[from + direction]
    if (from < 0 || !other) return
    list[from + direction] = list[from]!
    list[from] = other
    // 復元で同じ番号が並ぶことがあるので、毎回振り直す
    await db.templates.bulkPut(list.map((t, order) => ({ ...t, order })))
  })
}

/** 戻り値を呼ぶと元に戻る */
export async function deleteTemplate(id: string) {
  const template = await db.templates.get(id)
  await db.templates.delete(id)
  return async () => {
    if (template) await db.templates.put(template)
  }
}
