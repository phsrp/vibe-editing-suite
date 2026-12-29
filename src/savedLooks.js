// Your own presets: "looks" (effects, colours, LUT, blend mode) and "titles" (the style of a text, without its words).
// They are kept in the editor's settings, so every project can use them.
import { useEffect, useState } from 'react'

let data = null // {looks: [{name, fx, blend}], titles: [{name, text, y}]}
const listeners = new Set()
const tell = () => listeners.forEach((f) => f())

export async function loadPresets() {
  if (!data) {
    const s = await window.api.getSettings()
    data = { looks: (s.savedPresets && s.savedPresets.looks) || [], titles: (s.savedPresets && s.savedPresets.titles) || [] }
    tell()
  }
  return data
}
async function store(next) {
  data = next
  tell()
  await window.api.setSettings({ savedPresets: next })
}
// kind: 'looks' | 'titles'. The same name replaces the earlier one.
export async function savePreset(kind, item) {
  const d = await loadPresets()
  const rest = d[kind].filter((x) => x.name !== item.name)
  await store({ ...d, [kind]: [...rest, item].sort((a, b) => a.name.localeCompare(b.name)) })
}
export async function removePreset(kind, name) {
  const d = await loadPresets()
  await store({ ...d, [kind]: d[kind].filter((x) => x.name !== name) })
}
export function usePresets() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    listeners.add(f)
    loadPresets()
    return () => listeners.delete(f)
  }, [])
  return data || { looks: [], titles: [] }
}

export const lookOf = (clip) => ({ fx: JSON.parse(JSON.stringify(clip.fx || {})), blend: clip.blend || 'normal' })
export function titleOf(clip) {
  const { content, words, ...text } = clip.text
  return { text: JSON.parse(JSON.stringify(text)), y: (clip.tf && clip.tf.y) || 0 }
}
