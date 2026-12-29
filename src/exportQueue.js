// Exports that wait for their turn. Every entry keeps the project as it was when it was added, so you can go on editing.
import { useEffect, useState } from 'react'
import { runExport, cancelExport, isExporting } from './exporter.js'

let items = [] // {id, name, outPath, state, settings, status: 'waiting' | 'running' | 'done' | 'failed' | 'cancelled', pct, label, result, error, check}
let busy = false
let stop = false
const listeners = new Set()
const tell = () => {
  items = [...items]
  listeners.forEach((f) => f())
}
const patch = (id, p) => {
  items = items.map((x) => (x.id === id ? { ...x, ...p } : x))
  listeners.forEach((f) => f())
}
export const queueItems = () => items
export const queueRunning = () => busy

export function addToQueue({ state, settings, outPath, name }) {
  const id = 'q' + Math.random().toString(36).slice(2, 9)
  items = [...items, { id, name, outPath, state, settings, status: 'waiting', pct: 0, label: '' }]
  tell()
  return id
}
// takes one off the list; the one that is running is cancelled
export function removeFromQueue(id) {
  const x = items.find((q) => q.id === id)
  if (!x) return
  if (x.status === 'running') return cancelExport()
  items = items.filter((q) => q.id !== id)
  tell()
}
export function clearFinished() {
  items = items.filter((q) => q.status === 'waiting' || q.status === 'running')
  tell()
}
// works through everything that waits, one after the other. A failed one does not stop the rest.
export async function runQueue() {
  if (busy) return
  if (isExporting()) throw new Error('Another export is running. Start the queue when it is done.')
  busy = true
  stop = false
  tell()
  try {
    const transitions = await window.api.listTransitions()
    for (;;) {
      const x = items.find((q) => q.status === 'waiting')
      if (!x || stop) break
      patch(x.id, { status: 'running', pct: 0, label: 'Preparing…' })
      try {
        let check = null
        const result = await runExport({ state: x.state, settings: x.settings, transitions, outPath: x.outPath, onCheck: (c) => (check = c), onProgress: (p) => patch(x.id, { pct: p.pct, label: p.label }) })
        patch(x.id, { status: 'done', pct: 100, label: '', result, check, state: null })
      } catch (e) {
        const msg = String((e && e.message) || e)
        patch(x.id, /cancel/i.test(msg) ? { status: 'cancelled', label: '', state: null } : { status: 'failed', error: msg, label: '', state: null })
      }
    }
  } finally {
    busy = false
    tell()
  }
}
// finish nothing more: the running one is cancelled, the rest keeps waiting
export function stopQueue() {
  stop = true
  cancelExport()
}
export function useQueue() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    listeners.add(f)
    return () => listeners.delete(f)
  }, [])
  return { items, busy }
}
if (typeof window !== 'undefined') window.__queue = { queueItems, addToQueue, runQueue, stopQueue, clearFinished } // developer self-test
