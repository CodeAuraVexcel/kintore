import { useState } from 'react'

/** 1文字ごとに保存するメモ欄 */
export function NoteField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value)
  return (
    <textarea
      className="field"
      rows={2}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        onSave(e.target.value)
      }}
    />
  )
}
