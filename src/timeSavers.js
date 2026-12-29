// Time-savers that listen to or look at the media (the work is done by FFmpeg, see electron/analyse.js):
//  - auto-ducking: the music goes down by itself while someone talks (writes the music's volume curve)
//  - scene detection: cut a long recording at every shot change
//  - beat detection: markers on the beats of a song
// The planners return data; the callers dispatch it (Inspector, the Clip menu and the AI connection all use these).

import { layout, srcAt, tlOf, hasAttached } from './state.js'

// Every piece of sound on the timeline: [{id (selection id), row, file, stream, from, to (seconds of the file), toTl(s)}]
export function soundSources(state) {
  const out = []
  const mediaOf = (id) => state.media.find((m) => m.id === id)
  for (const c of layout(state.clips)) {
    const m = mediaOf(c.mediaId)
    if (!m || c.reverse) continue
    ;(m.audioStreams || []).forEach((_, n) => {
      const f = (m.audioFiles || [])[n]
      if (f && hasAttached(c, m, n)) out.push({ id: `sa:${c.id}:${n}`, row: 's:' + n, file: f, stream: 0, from: c.in, to: c.out, toTl: (s) => tlOf(c, s), clip: c })
    })
  }
  for (const a of state.audioClips) {
    const m = mediaOf(a.mediaId)
    if (!m || m.missing) continue
    const f = a.stream != null ? (m.audioFiles || [])[a.stream] : m.path
    if (f) out.push({ id: a.id, row: 'a:' + a.trackId, file: f, stream: 0, from: a.in, to: a.out, toTl: (s) => a.start + (s - a.in), clip: a })
  }
  return out
}

// merge [a, b] stretches that overlap or are closer than gap
function merge(list, gap) {
  const s = [...list].sort((p, q) => p[0] - q[0])
  const out = []
  for (const [a, b] of s) {
    const last = out[out.length - 1]
    if (last && a - last[1] <= gap) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

// When is someone talking? Listens to every sound that is not one of the targets (or only to the rows in `listen`).
// Returns stretches of project time.
export async function speechOnTimeline(state, targetIds, listen = null, thresholdDb = -32) {
  const all = soundSources(state)
  const targets = all.filter((x) => targetIds.includes(x.id))
  const targetRows = new Set(targets.map((x) => x.row))
  const voices = all.filter((x) => !targetIds.includes(x.id) && (listen ? listen.includes(x.row) : !targetRows.has(x.row)))
  const found = []
  for (const v of voices) {
    const parts = await window.api.speechTimes({ file: v.file, stream: v.stream, from: v.from, to: v.to, thresholdDb })
    for (const [a, b] of parts) found.push([v.toTl(v.from + a), v.toTl(v.from + b)])
  }
  return { speech: merge(found, 0.8), voices: voices.length }
}

// The volume curves that duck the targets under the speech: amountDb = how far down (6..30), the music goes down
// over `attack` seconds just before a word and comes back over `release` seconds after.
export function duckEnvs(state, targetIds, speech, { amountDb = 14, attack = 0.25, release = 0.6 } = {}) {
  const low = +Math.pow(10, -Math.max(1, Math.min(40, amountDb)) / 20).toFixed(4)
  const envs = []
  for (const x of soundSources(state).filter((s) => targetIds.includes(s.id))) {
    const t0 = x.toTl(x.from)
    const t1 = x.toTl(x.to)
    const pts = []
    const fileAt = (tl) => (x.id.startsWith('sa:') ? srcAt(x.clip, tl) : x.clip.in + (tl - x.clip.start))
    const add = (tl, v) => {
      if (tl < t0 - 1e-6 || tl > t1 + 1e-6) return
      const t = +fileAt(Math.max(t0, Math.min(t1, tl))).toFixed(3)
      const last = pts[pts.length - 1]
      if (last && t <= last.t + 1e-4) last.v = Math.min(last.v, v)
      else pts.push({ t, v })
    }
    for (const [a, b] of merge(speech.map(([p, q]) => [p - attack, q + release]), 0.4)) {
      if (b < t0 || a > t1) continue
      add(a, 1)
      add(a + attack, low)
      add(b - release, low)
      add(b, 1)
    }
    envs.push([x.id, pts])
  }
  return envs
}

// shot changes inside one video clip, as project times (the clip is cut there)
export async function sceneTimes(state, clipId, sensitivity = 50) {
  const all = [...layout(state.clips), ...state.overlayClips.map((c) => ({ ...c, dur: 0 }))]
  const c = all.find((x) => x.id === clipId)
  const m = c && state.media.find((x) => x.id === c.mediaId)
  if (!c || !m || m.type !== 'video') return []
  const lo = Math.min(c.in, c.out)
  const cuts = await window.api.sceneCuts({ file: m.path, from: lo, to: Math.max(c.in, c.out), sensitivity })
  return cuts.map((s) => tlOf(c, lo + s)).filter((t) => Number.isFinite(t)).sort((p, q) => p - q)
}

// beats of one sound (a music clip, or a clip's own sound), as project times
export async function beatTimesOf(state, id) {
  const x = soundSources(state).find((s) => s.id === id)
  if (!x) return { bpm: null, times: [] }
  const r = await window.api.beatTimes({ file: x.file, stream: x.stream, from: x.from, to: x.to })
  return { bpm: r.bpm, times: (r.beats || []).map((b) => x.toTl(x.from + b)) }
}
