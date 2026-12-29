// Video export, renderer side. See electron/exporter.js for the overall approach.
import { isMade, drawMade, loadMade, overlayTrans, roomAfter, blankPicture } from './made.js'
import { fxAt } from './effects.js'
import { aspectRatio } from './state.js'
import { speedOf, srcAt, tlOf, rampOf, rampSpeed, layout, overlayLayout, totalDuration, projectDuration, videoRowsBottomUp, hasAttached, streamCount, toUrl, streamAudioOf, audioClipVol, cleanActive } from './state.js'
import { createRenderer, BLEND_IDS } from './glRenderer.js'
import { ensureLuts } from './luts.js'
import { stabForExport, stabStrength } from './stabilize.js'
import { evalTransform, evalWarp, hasTransform, keyTimes, PROPS } from './motion.js'
import { maskAt } from './masks.js'
import DecodeWorker from './exportDecode.worker.js?worker&inline'

// asks a worker for a picture; resolves with an ImageBitmap, or null if the file is not there (yet)
let workers = null
let nextJob = 0
const waiting = new Map()
function decodeFrame(url) {
  if (!workers) {
    workers = [new DecodeWorker(), new DecodeWorker(), new DecodeWorker()]
    for (const w of workers)
      w.onmessage = (e) => {
        const done = waiting.get(e.data.id)
        waiting.delete(e.data.id)
        if (done) done(e.data.bmp || null)
      }
  }
  return new Promise((resolve) => {
    const id = ++nextJob
    waiting.set(id, resolve)
    workers[id % workers.length].postMessage({ id, url })
  })
}

export const RESOLUTIONS = { '720p': [1280, 720], '1080p': [1920, 1080], '2K': [2560, 1440], '4K': [3840, 2160] }
// the size of the exported picture: the short side is 1080 / 1440 / 2160 and the long side follows the project's shape
export function frameSize(res, state) {
  const short = RESOLUTIONS[res][1]
  const r = aspectRatio(state)
  const even = (v) => Math.round(v / 2) * 2
  return r >= 1 ? [even(short * r), short] : [short, even(short / r)]
}
export const DEFAULT_BITRATE = { '720p': 6, '1080p': 12, '2K': 24, '4K': 50 }
export const PRESETS = { fast: 'veryfast', balanced: 'medium', best: 'slow' }

export const defaultSettings = { res: '1080p', fps: 30, codec: 'h264', bitrate: 12, speed: 'balanced', audioMode: 'mix', container: 'mp4', audioKbps: 192, encoder: 'cpu', outputKind: 'video', audioFormat: 'mp3', loudness: 'off', preset: 'custom', gifFps: 15, gifWidth: 640, frameType: 'png', alphaType: 'prores' }

// What kinds of file can be made (settings.outputKind), and the ending of the file for some settings.
// video | audio | gif | frame (one picture) | alpha (a video with a see-through background)
export const VIDEO_CODECS = [
  { id: 'h264', label: 'H.264 (works everywhere)' },
  { id: 'h265', label: 'H.265 / HEVC (smaller files, slower)' },
  { id: 'prores', label: 'ProRes 422 HQ (for other editing programs, very big)' },
  { id: 'vp9', label: 'VP9 / WebM (for web pages, slow)' },
]
export function extOf(s) {
  if (s.outputKind === 'audio') return s.audioFormat || 'mp3'
  if (s.outputKind === 'gif') return 'gif'
  if (s.outputKind === 'frame') return s.frameType || 'png'
  if (s.outputKind === 'alpha') return s.alphaType === 'vp9' ? 'webm' : 'mov'
  if (s.codec === 'prores') return 'mov'
  if (s.codec === 'vp9') return 'webm'
  return s.container || 'mp4'
}

// A clip with keyframes is often only moving for part of its length. Where the keyframes leave the picture exactly as it is,
// nothing has to be drawn and the piece can go straight from the file to the encoder, like a clip without effects.
// Returns the parts of t0..t1 as [{t0, t1, still}], or null when the whole clip needs drawing (text, effects, a mask, a fixed move...).
function moveParts(c, t0, t1) {
  if (isMade(c) || rampOf(c)) return null
  const tf = Object.fromEntries(Object.entries(c.tf || {}).filter(([k]) => !(c.anim && c.anim[k] && c.anim[k].length)))
  if (hasTransform({ ...c, anim: undefined, tf })) return null
  const atRest = (t) => {
    const v = evalTransform(c, srcAt(c, t))
    return PROPS.every((p) => Math.abs(v[p.id] - p.def) < 1e-4)
  }
  const pts = [...new Set([t0, ...keyTimes(c).map((s) => tlOf(c, s)).filter((x) => x > t0 + 1e-6 && x < t1 - 1e-6), t1])].sort((p, q) => p - q)
  const parts = []
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const still = atRest(a) && atRest((a + b) / 2) && atRest(b)
    const last = parts[parts.length - 1]
    if (last && last.still === still) last.t1 = b
    else parts.push({ t0: a, t1: b, still })
  }
  return parts
}

// A speed ramp as tempo changes for the sound: [seconds from the clip's in point, speed], only where it changes (FFmpeg
// gets them as commands for atempo, see electron/exporter.js)
function tempoOf(c) {
  const ramp = rampOf(c)
  if (!ramp) return undefined
  const out = []
  const len = c.out - c.in
  const step = Math.max(0.02, len / 3000)
  for (let s = 0; s <= len + 1e-9; s += step) {
    const v = rampSpeed(ramp, c.in + s)
    const last = out[out.length - 1]
    if (!last || Math.abs(v / last[1] - 1) > 0.004) out.push([+s.toFixed(3), +v.toFixed(4)])
  }
  return out
}

// Cut the timeline into pieces: plain clip pieces (read by FFmpeg) and transition pieces (rendered here),
// and work out the audio tracks. Frame counts come from rounding the piece boundaries, so the
// pieces always add up to the exact length of the timeline.
export function buildPlan(state, s) {
  let [w, h] = frameSize(s.res, state)
  let fps = s.fps
  const alpha = s.outputKind === 'alpha' || (s.outputKind === 'frame' && !!s.frameAlpha) // nothing = see-through instead of black
  const one = s.outputKind === 'frame' ? Math.max(0, Math.min(projectDuration(state) - 0.001, s.frameAt || 0)) : null // only the frame at this time
  const drawAll = alpha || one != null // every piece goes through the effects renderer
  if (s.outputKind === 'gif') {
    fps = s.gifFps || 15
    const even = (v) => Math.max(2, Math.round(v / 2) * 2)
    const gw = even(Math.min(s.gifWidth || 640, 1920))
    ;[w, h] = [gw, even(gw / aspectRatio(state))]
  }
  const audioOnly = s.outputKind === 'audio' // render just the sound (MP3 / M4A / WAV)
  const lay = layout(state.clips)
  const hid = new Set(state.hiddenRows || []) // hidden rows are not exported
  const mainHidden = hid.has('main')
  const ovl = overlayLayout(state.overlayClips).filter((c) => !hid.has('v:' + c.trackId))
  if (!lay.length && !ovl.length) throw new Error('The timeline is empty.')
  const mediaOf = (id) => state.media.find((m) => m.id === id)
  const mainTotal = totalDuration(state.clips)
  const total = projectDuration(state)

  for (const c of [...lay, ...ovl]) {
    if (isMade(c)) continue
    const m = mediaOf(c.mediaId)
    if (!m || m.missing) throw new Error(`A source file is missing: ${m ? m.name : 'unknown'}. Reconnect it by re-importing, then try again.`)
  }

  // Where a clip's picture comes from for the project time span u0..u1: the file (a reversed clip uses a reversed
  // copy of its range, made before the export starts), where in that file to start, and the speed.
  const BLANK = { isText: true, blank: true, file: 'blank' } // nothing: what an overlay clip comes in from or goes out to
  // the clip before an overlay clip, playing on under it during a transition: until its file ends, then it stands still
  const sideAfter = (p, u0, u1) => {
    const sp = speedOf(p)
    const last = p.start + p.dur + roomAfter(p, mediaOf(p.mediaId), sp) - 1 / fps
    const longer = last > p.start + p.dur ? { ...p, out: p.out + (last - p.start - p.dur) * sp, dur: last - p.start } : p
    const side = sideFor(longer, Math.min(u0, last), Math.max(Math.min(u1, last), Math.min(u0, last) + 1 / fps))
    return { ...side, tl0: u0, tmax: last, still: Math.min(u0, last) !== u0 }
  }
  const sideFor = (c, u0, u1) => {
    if (isMade(c)) return { isText: true, file: 'text', start: 0, speed: 1, tl0: u0, clip: c } // drawn, not read from a file
    const m = mediaOf(c.mediaId)
    const sp = speedOf(c)
    const rel = (u0 - c.start) * sp
    const isImage = m.type === 'image'
    if (c.reverse && !isImage) return { file: null, proxy: { file: m.path, from: c.in, to: c.out }, isImage, start: rel, speed: sp, tl0: u0, clip: c }
    // a speed ramp: the frames are taken at normal speed and each output frame picks the one srcAt() says (see picture())
    const ramp = !isImage && rampOf(c)
    const start = ramp ? srcAt(c, u0) : c.in + rel
    const rp = ramp ? { ramp: true, speed: 1, srcDur: Math.max(1 / fps, srcAt(c, u1) - start) } : { speed: sp }
    // a stabilised clip: its steadied copy (made before the export starts); start is moved to that copy's own time below
    if (c.stab && !isImage) return { file: null, stab: { file: m.path, from: c.in, to: c.out, strength: stabStrength(c) }, isImage, start, ...rp, tl0: u0, clip: c }
    return { file: m.path, isImage, start, ...rp, tl0: u0, clip: c }
  }

  // main video, cut into pieces (a transition, a clip, or a clip with motion / warp)
  const raw = []
  if (!mainHidden) lay.forEach((c, i) => {
    const next = lay[i + 1]
    const nextOv = next ? next.ov : 0
    // empty time before this clip (a gap the user left): black, with overlays on top
    if (c.gap > 0) {
      const g0 = i === 0 ? 0 : lay[i - 1].start + lay[i - 1].dur
      if (c.start - g0 > 1e-6) raw.push({ kind: 'none', t0: g0, t1: c.start })
    }
    if (c.ov > 0) raw.push({ kind: 'trans', t0: c.start, t1: c.start + c.ov, a: lay[i - 1], b: c, name: c.transition.name })
    const t0 = c.start + c.ov
    const t1 = c.start + c.dur - nextOv
    if (t1 - t0 > 1e-6) {
      // a clip with motion (position / scale / rotation / opacity), warp or effects must go through the effects renderer, and so must text (it is drawn)
      if (drawAll) raw.push({ kind: 'solo', t0, t1, clip: c })
      else if (hasTransform(c) || isMade(c) || rampOf(c)) {
        for (const p of moveParts(c, t0, t1) || [{ t0, t1, still: false }]) raw.push({ kind: p.still ? 'clip' : 'solo', t0: p.t0, t1: p.t1, clip: c })
      } else raw.push({ kind: 'clip', t0, t1, clip: c })
    }
  })
  // nothing on the main track (before the first / after the last clip): black, with overlays on top
  const mainEnd = mainHidden ? 0 : mainTotal
  if (total - mainEnd > 1e-6) raw.push({ kind: 'none', t0: mainEnd, t1: total })

  // Overlay clips start and end anywhere: cut the pieces there too. Wherever an overlay is showing, the
  // piece is rendered with the effects renderer, with all the layers stacked.
  const cuts = new Set()
  for (const c of ovl) {
    cuts.add(c.start)
    cuts.add(c.start + c.dur)
    const tr = c.adjust ? {} : overlayTrans(c, ovl)
    if (tr.in) cuts.add(c.start + tr.in.d)
    if (tr.out) cuts.add(c.start + c.dur - tr.out.d)
  }
  const subs = []
  for (const r of raw) {
    const pts = [r.t0, ...[...cuts].filter((x) => x > r.t0 + 1e-6 && x < r.t1 - 1e-6).sort((p, q) => p - q), r.t1]
    for (let i = 0; i < pts.length - 1; i++) {
      const mid = (pts[i] + pts[i + 1]) / 2
      subs.push({ r, u0: pts[i], u1: pts[i + 1], over: ovl.filter((c) => c.start <= mid && mid < c.start + c.dur) })
    }
  }

  const segments = []
  let k = 0
  for (const sub of subs) {
    const { r, over } = sub
    let { u0, u1 } = sub
    let frames = Math.round(u1 * fps) - Math.round(u0 * fps)
    if (one != null) {
      if (one < u0 - 1e-9 || one >= u1) continue
      u0 = one
      u1 = one + 1e-4
      frames = 1
    }
    if (frames <= 0) continue
    const shift = u0 - r.t0
    const dur = u1 - u0
    // the main video's layer for this piece
    let main = null
    if (r.kind === 'trans') {
      const span = r.t1 - r.t0
      main = { a: sideFor(r.a, u0, u1), b: sideFor(r.b, u0, u1), name: r.name, p0: shift / span, p1: (shift + dur) / span }
    } else if (r.kind === 'solo' || (r.kind === 'clip' && over.length)) {
      main = { a: sideFor(r.clip, u0, u1), b: null, name: null, p0: 0, p1: 1 }
    }
    if (r.kind === 'clip' && !over.length) {
      const sd = sideFor(r.clip, u0, u1)
      segments.push({ kind: 'clip', file: sd.file, proxy: sd.proxy, stab: sd.stab, isImage: sd.isImage, srcStart: sd.start, srcDur: dur * sd.speed, speed: sd.speed, frames })
      continue
    }
    // layers, bottom first (the order of the rows on the timeline)
    const layers = []
    for (const key of videoRowsBottomUp(state)) {
      if (key === 'main') {
        if (main) layers.push(main)
      } else {
        const c = over.filter((x) => x.trackId === key.slice(2)).pop()
        if (!c) continue
        const blend = BLEND_IDS[c.blend] || 0
        const tr = c.adjust ? {} : overlayTrans(c, ovl)
        const mid = (u0 + u1) / 2
        const end = c.start + c.dur
        if (tr.in && mid < c.start + tr.in.d) layers.push({ a: tr.in.prev ? sideAfter(tr.in.prev, u0, u1) : BLANK, b: sideFor(c, u0, u1), name: tr.in.name, p0: (u0 - c.start) / tr.in.d, p1: (u1 - c.start) / tr.in.d, blend })
        else if (tr.out && mid > end - tr.out.d) layers.push({ a: sideFor(c, u0, u1), b: BLANK, name: tr.out.name, p0: 1 - (end - u0) / tr.out.d, p1: 1 - (end - u1) / tr.out.d, blend })
        else layers.push({ a: sideFor(c, u0, u1), b: null, name: null, p0: 0, p1: 1, blend })
      }
    }
    segments.push({ kind: 'gl', k: k++, frames, dur: one != null ? 2 / fps : dur, layers })
  }
  if (audioOnly) segments.length = 0
  const totalFrames = audioOnly ? Math.round(total * fps) : segments.reduce((a, x) => a + x.frames, 0)
  // ---- audio tracks (muted tracks are left out)
  const audio = []
  const silent = s.outputKind === 'gif' || s.outputKind === 'frame'
  for (let n = 0; n < streamCount(state); n++) {
    const st = { volume: 1, mute: false, ...state.streamSettings[n] }
    if (st.mute || st.volume <= 0 || hid.has('s:' + n)) continue
    const clips = []
    lay.forEach((c, i) => {
      const m = mediaOf(c.mediaId)
      if (!hasAttached(c, m, n)) return
      const own = streamAudioOf(c, n) // this clip's own volume
      if (own.mute || own.volume <= 0) return
      const next = lay[i + 1]
      // the volume curve in seconds from the start of the clip on the timeline (it is kept in seconds of the file)
      const sp = speedOf(c)
      const env = (own.env || []).map((k) => ({ t: tlOf(c, k.t) - c.start, v: k.v })).sort((p, q) => p.t - q.t)
      clips.push({ file: m.path, stream: n, srcStart: c.in, srcDur: c.out - c.in, speed: sp, tempo: tempoOf(c), mono: !!st.mono, reverse: !!c.reverse, dur: c.dur, at: c.start, vol: st.volume * own.volume, clean: cleanActive(own.clean) ? own.clean : undefined, env, ufIn: own.fadeIn, ufOut: own.fadeOut, fadeIn: c.ov, fadeOut: next ? next.ov : 0 })
    })
    if (clips.length) audio.push({ name: `Video audio ${n + 1}`, clips })
  }
  for (const t of state.audioTracks) {
    if (t.mute || t.volume <= 0 || hid.has('a:' + t.id)) continue
    const clips = []
    for (const a of state.audioClips) {
      if (a.trackId !== t.id || a.start >= total) continue
      const m = mediaOf(a.mediaId)
      if (!m || m.missing) continue
      const own = audioClipVol(a)
      if (own.mute || own.volume <= 0) continue
      const env = (own.env || []).map((k) => ({ t: k.t - a.in, v: k.v })).sort((p, q) => p.t - q.t)
      clips.push({ file: m.path, stream: a.stream != null ? a.stream : 0, srcStart: a.in, dur: a.out - a.in, at: a.start, mono: !!t.mono, vol: t.volume * own.volume, clean: cleanActive(own.clean) ? own.clean : undefined, env, ufIn: own.fadeIn, ufOut: own.fadeOut, fadeIn: 0, fadeOut: 0 })
    }
    if (clips.length) audio.push({ name: t.name, clips })
  }

  return {
    w,
    h,
    fps,
    codec: s.codec,
    bitrateMbps: s.bitrate,
    preset: PRESETS[s.speed] || 'medium',
    audioMode: s.audioMode,
    audioKbps: s.audioKbps || 192,
    encoder: s.encoder || 'cpu',
    speed: s.speed,
    audioOnly,
    alpha,
    kind: s.outputKind || 'video',
    alphaType: s.alphaType || 'prores',
    audioFormat: s.audioFormat || 'mp3',
    loudness: s.loudness || 'off',
    segments,
    audio: silent ? [] : audio,
    totalFrames,
    totalSec: totalFrames / fps,
  }
}

let cancelled = false
let exporting = false
export const isExporting = () => exporting
export function cancelExport() {
  cancelled = true
  window.api.exportCancel()
}

const pad5 = (n) => String(n).padStart(5, '0')

// Runs the export. onProgress({pct, label}). Resolves with the output path.
// onPreview(canvas): called now and then with the picture being rendered (effects part);
// onPreviewUrl(url): a small image of the video being encoded (final part).
export async function runExport({ state, settings, transitions, outPath, onProgress, onPreview, onPreviewUrl, onCheck }) {
  cancelled = false
  exporting = true
  await ensureLuts(state)
  const plan = buildPlan(state, settings)
  plan.out = outPath
  const { w, h, fps } = plan
  const dir = await window.api.exportBegin()
  let unsub = null
  let previewTimer = null
  try {
    const trans = plan.segments.filter((s) => s.kind === 'gl')
    const transFrames = trans.reduce((a, s) => a + s.frames, 0)
    // a rendered transition frame costs a few times more than a plain frame
    const W_T = 3
    const units = transFrames * W_T + plan.totalFrames
    let doneT = 0
    const report = (label, extra = 0) => onProgress({ pct: Math.min(99.5, ((doneT * W_T + extra) / units) * 100), label })
    report('Preparing…')

    // reversed clips are played from a reversed copy of their range (full quality), made first
    const todo = []
    for (const s of plan.segments) {
      if (s.kind === 'clip') todo.push(s)
      else if (s.kind === 'gl') for (const l of s.layers) todo.push(l.a, ...(l.b ? [l.b] : []))
    }
    // stabilised clips: their full-quality steadied copies
    const needStab = todo.filter((x) => x.stab && !x.file)
    for (let pi = 0; pi < needStab.length; pi++) {
      if (cancelled) throw new Error('Export cancelled')
      report(`Steadying shaky clips ${pi + 1} of ${needStab.length} (this can take a while)`)
      const r = await stabForExport(needStab[pi].stab.file, needStab[pi].stab.from, needStab[pi].stab.to, needStab[pi].stab.strength)
      needStab[pi].file = r.path
      if ('srcStart' in needStab[pi]) needStab[pi].srcStart -= r.from
      else needStab[pi].start -= r.from
    }
    const needProxy = todo.filter((x) => x.proxy && !x.file)
    for (let pi = 0; pi < needProxy.length; pi++) {
      if (cancelled) throw new Error('Export cancelled')
      report(`Preparing reversed clips ${pi + 1} of ${needProxy.length}`)
      needProxy[pi].file = await window.api.reverseProxy({ ...needProxy[pi].proxy, quality: 'export' })
    }

    if (trans.length) {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const renderer = createRenderer(canvas)
      for (const t of transitions) renderer.addTransition(t.name, t.source)
      // Frames come out of the graphics card as planar YUV 4:2:0 when the size allows it (1.5 bytes a pixel instead of 4, and the
      // encoder does not have to convert), and go to the encoder without waiting for each one to be taken: up to 3 are on their
      // way, each in its own buffer, in order.
      const yuv = !plan.alpha && renderer.canYuv()
      const ring = [0, 1, 2].map(() => new Uint8Array(yuv ? (w * h * 3) / 2 : w * h * 4))
      const flying = []
      const LOOK = 20 // frames decoded ahead, on other threads

      for (let ti = 0; ti < trans.length; ti++) {
        const s = trans[ti]
        const label = `Rendering effects ${ti + 1} of ${trans.length}`
        report(label)
        // every picture of every layer, as numbered images (not padded: the renderer fits them itself, like the preview)
        const srcs = []
        s.layers.forEach((l, li) => {
          if (!l.a.isText) srcs.push({ li, which: 'a', side: l.a })
          if (l.b && !l.b.isText) srcs.push({ li, which: 'b', side: l.b })
        })
        // The frames are taken from the file while the rendering goes on: it starts as soon as the first ones are there.
        for (const x of srcs) {
          x.dir = await window.api.exportExtractDir(`t${s.k}l${x.li}${x.which}`)
          x.done = window.api.exportExtract({ name: `t${s.k}l${x.li}${x.which}`, file: x.side.file, isImage: x.side.isImage, start: x.side.start, dur: x.side.srcDur || s.dur * (x.side.speed || 1), speed: x.side.speed || 1, fps, w, h, maxFrames: x.side.ramp ? Math.ceil(x.side.srcDur * fps) + 2 : s.frames + 2, noPad: true }).then((info) => (x.info = info))
          x.done.catch(() => {})
        }
        if (cancelled) throw new Error('Export cancelled')
        const still = plan.kind === 'frame'
        if (!still) await window.api.exportSegBegin({ k: s.k, w, h, fps, yuv, alpha: plan.alpha })
        const cache = new Map()
        const textCvs = new Map()
        for (const l of s.layers) for (const sd of [l.a, l.b]) if (sd && sd.isText && !sd.blank) await loadMade(sd.clip)
        // the picture of frame number i; a clip that ends early keeps showing its last frame
        const picture = async (x, i) => {
          for (;;) {
            const idx = x.info ? Math.min(i, x.info.count - 1) : i
            const bmp = await decodeFrame(toUrl(`${x.dir}\\${pad5(idx + 1)}.png`))
            if (bmp) return bmp
            if (cancelled) throw new Error('Export cancelled')
            if (x.info) throw new Error('A picture of the video could not be read.')
            await Promise.race([x.done, new Promise((res) => setTimeout(res, 15))])
          }
        }
        // which taken frame output frame i shows (a speed ramp repeats or skips frames)
        const frameOf = (x, i) => (x.side.ramp ? Math.max(0, Math.floor((srcAt(x.side.clip, x.side.tl0 + i / fps) - x.side.start) * fps + 0.5)) : i)
        const load = (x, i0) => {
          const i = frameOf(x, i0)
          const ck = `${x.li}${x.which}${x.side.isImage ? 0 : i}`
          if (cache.has(ck)) return cache.get(ck)
          const p = picture(x, i)
          p.catch(() => {})
          cache.set(ck, p)
          if (cache.size > LOOK * srcs.length + 8) cache.delete(cache.keys().next().value)
          return p
        }
        const pending = new Map() // frame number -> its pictures
        const want = (j) => {
          if (j < s.frames && !pending.has(j)) pending.set(j, srcs.map((x) => load(x, j)))
        }
        for (let j = 0; j < LOOK; j++) want(j)
        for (let i = 0; i < s.frames; i++) {
          if (cancelled) throw new Error('Export cancelled')
          const imgs = await Promise.all(pending.get(i))
          pending.delete(i)
          for (let j = 1; j <= LOOK; j++) want(i + j) // decode the next frames while this one renders
          const imgOf = new Map(srcs.map((x, j) => [`${x.li}${x.which}`, imgs[j]]))
          // each clip's motion and warp at the source time of this frame
          const sideOf = (li, which, sd) => {
            if (sd.blank) return blankPicture()
            const tl = Math.min(sd.tl0 + i / fps, sd.tmax ?? Infinity)
            const ts = srcAt(sd.clip, tl)
            if (sd.clip.adjust) return { el: 'under', w, h, tf: evalTransform(sd.clip, ts), warp: evalWarp(sd.clip, ts), fx: fxAt(sd.clip, ts), mask: maskAt(sd.clip, ts) }
            if (sd.isText) {
              const key = li + which
              let cv = textCvs.get(key)
              if (!cv) {
                cv = document.createElement('canvas')
                cv.width = w
                cv.height = h
                textCvs.set(key, cv)
              }
              drawMade(cv, sd.clip, tl - sd.clip.start, sd.clip.dur)
              return { el: cv, w, h, tf: evalTransform(sd.clip, ts), warp: evalWarp(sd.clip, ts), fx: fxAt(sd.clip, ts), mask: maskAt(sd.clip, ts) }
            }
            const img = imgOf.get(`${li}${which}`)
            return { el: img, w: img.width, h: img.height, tf: evalTransform(sd.clip, ts), warp: evalWarp(sd.clip, ts), fx: fxAt(sd.clip, ts), mask: maskAt(sd.clip, ts) }
          }
          renderer.renderLayers(
            s.layers.map((l, li) => ({
              A: sideOf(li, 'a', l.a),
              B: l.b ? sideOf(li, 'b', l.b) : null,
              name: l.name,
              progress: l.p0 + (l.p1 - l.p0) * ((i + 0.5) / s.frames),
              blend: l.blend,
            })),
            plan.alpha ? [0, 0, 0, 0] : undefined
          )
          if (still) {
            // one frame as a picture: straight from the canvas to the file
            const jpg = settings.frameType === 'jpg'
            const blob = await new Promise((r) => canvas.toBlob(r, jpg ? 'image/jpeg' : 'image/png', 0.95))
            if (onPreview) onPreview(canvas)
            const saved = await window.api.saveImage({ data: await blob.arrayBuffer(), name: 'Frame', ext: jpg ? 'jpg' : 'png', file: outPath })
            await Promise.all(srcs.map((x) => x.done))
            onProgress({ pct: 100, label: 'Done' })
            return saved || outPath
          }
          if (onPreview && i % 3 === 0) onPreview(canvas)
          const slot = ring[i % ring.length]
          if (yuv) renderer.readYuv(slot)
          else renderer.read(slot)
          flying.push(window.api.exportFrame(slot))
          if (flying.length >= ring.length) await flying.shift()
          // (their memory goes back at once instead of when the browser gets round to it)
          srcs.forEach((x, j) => !x.side.isImage && (!x.side.ramp || frameOf(x, i + 1) !== frameOf(x, i)) && imgs[j].close())
          doneT++
          report(label)
        }
        await Promise.all(flying.splice(0))
        await window.api.exportSegEnd()
        await Promise.all(srcs.map((x) => x.done))
      }
    }
    if (cancelled) throw new Error('Export cancelled')
    unsub = window.api.onExportProgress((p) => onProgress({ pct: p.label ? 99.5 : Math.min(99.5, ((doneT * W_T + p.frame) / units) * 100), label: p.label || 'Encoding video…' }))
    onProgress({ pct: Math.min(99.5, ((doneT * W_T) / units) * 100), label: 'Encoding video…' })
    if (onPreviewUrl) previewTimer = setInterval(() => onPreviewUrl(toUrl(`${dir}\\preview.jpg`) + '?t=' + Date.now()), 700)
    const forMain = { ...plan, segments: plan.segments.map((s) => (s.kind === 'gl' ? { kind: 'trans', k: s.k, frames: s.frames } : s)) }
    const res = await window.api.exportFinal(forMain)
    onProgress({ pct: 100, label: 'Done' })
    if (onCheck && res && res.check) onCheck(res.check)
    return (res && res.path) || outPath
  } finally {
    exporting = false
    if (previewTimer) clearInterval(previewTimer)
    if (unsub) unsub()
    await window.api.exportCleanup()
  }
}

if (typeof window !== 'undefined') window.__vibeExport = { buildPlan, runExport, cancelExport } // used by the developer self-test
