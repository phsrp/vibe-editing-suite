// Several cameras filming the same thing. state.cams = [{id, name, angles: [{mediaId, name, offset}], sound: {mediaId, stream, offset}}]:
// offset = where the file's first second lies on the shared clock (shared second = file second + offset). A clip made from it has
// clip.cam = {id, angle}; switching to another camera swaps the file and moves in / out so the moment stays the same.

export const camOf = (state, clip) => (clip && clip.cam ? (state.cams || []).find((c) => c.id === clip.cam.id) || null : null)

// the stretch of the shared clock that every file covers: [from, to]
export function sharedRange(cam, media) {
  let a = -Infinity
  let b = Infinity
  for (const x of [...cam.angles, ...(cam.sound ? [cam.sound] : [])]) {
    const m = media.find((y) => y.id === x.mediaId)
    if (!m) continue
    a = Math.max(a, x.offset)
    b = Math.min(b, x.offset + (m.duration || 0))
  }
  return [a, b]
}

// the changes to a clip to show camera n of its group at the same moments, or null if that camera was not filming then
export function angleRange(cam, clip, n, media) {
  const from = cam.angles[clip.cam.angle]
  const to = cam.angles[n]
  const m = to && media.find((x) => x.id === to.mediaId)
  if (!from || !m || m.missing) return null
  const d = from.offset - to.offset
  const nin = clip.in + d
  const nout = clip.out + d
  if (nin < -0.05 || nout > (m.duration || 0) + 0.05) return null
  return { mediaId: m.id, in: Math.max(0, nin), out: Math.min(m.duration, nout), noAudio: (m.audioStreams || []).map((_, i) => i), cam: { id: cam.id, angle: n }, shift: d }
}

// Line the files up by their sound. files = [media]; returns [{offset, sure}] on the clock of the first one
export async function syncBySound(files) {
  const out = [{ offset: 0, sure: 1 }]
  const pathOf = (m) => (m.type === 'audio' ? m.path : (m.audioFiles || [])[0] || m.path)
  for (const m of files.slice(1)) {
    const r = await window.api.syncOffset({ a: pathOf(files[0]), b: pathOf(m) })
    out.push({ offset: r.offset, sure: r.sure })
  }
  return out
}
