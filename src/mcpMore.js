// The AI connection, video projects: speed ramps, animated effects, shapes, adjustment layers, music tools, cameras,
// several timelines, saved looks and the export queue. (The list and descriptions are in electron/mcpTools.js.)
import { layout, overlayLayout, srcAt, tlOf, rampFromPreset, RAMP_PRESETS, crossfadePair, projectDuration, isLocked, fmtDur } from './state.js'
import { FX_KEYABLE, FX_SLIDERS, CC_SLIDERS } from './effects.js'
import { SHAPE_KINDS, SHAPE_ANIMS, SHAPE_PRESETS } from './shapeRender.js'
import { HL_MODES } from './textRender.js'
import { soundSources, speechOnTimeline, duckEnvs, sceneTimes, beatTimesOf } from './timeSavers.js'
import { buildCam } from './HelperDialogs.jsx'
import { camOf, angleRange } from './multicam.js'
import { seqList, seqOpen } from './sequences.js'
import { loadPresets, savePreset, removePreset, lookOf, titleOf } from './savedLooks.js'
import { readPicture, pictureStats } from './scopes.js'
import { BLEND_IDS } from './glRenderer.js'
import { queueItems, runQueue, stopQueue, clearFinished } from './exportQueue.js'
import { startJob, jobRunning } from './mcpJobs.js'
import { isExporting } from './exporter.js'

const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)
const wait = (ms = 90) => new Promise((r) => setTimeout(r, ms))
const json = (o) => ({ text: JSON.stringify(o) })
const need = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
const colourOk = (v, what) => need(/^#[0-9a-f]{6}$/i.test(String(v)), `${what} must be a colour like #1a2b3c.`)
const between = (v, lo, hi, what) => {
  need(Number.isFinite(+v) && +v >= lo && +v <= hi, `${what} must be between ${lo} and ${hi}.`)
  return +v
}

export const MORE_TOOLS = ['animate_effect', 'set_blend', 'add_shape', 'set_shape', 'add_adjustment_layer', 'highlight_words', 'duck_music', 'crossfade_sound', 'find_cuts', 'find_beats', 'combine_cameras', 'switch_camera', 'new_timeline', 'switch_timeline', 'rename_timeline', 'remove_timeline', 'list_looks', 'save_look', 'apply_look', 'delete_look', 'get_colour_levels', 'list_export_queue', 'run_export_queue']

// what editor_info says about these
export const moreReference = () => ({
  speedRamps: Object.entries(RAMP_PRESETS).map(([id, r]) => ({ id, label: r.label })),
  animatedEffects: FX_KEYABLE,
  shapeKinds: SHAPE_KINDS.map((k) => k.id),
  shapeAnimations: SHAPE_ANIMS.map((k) => k.id),
  stickers: SHAPE_PRESETS.map((p) => p.name),
  wordHighlights: HL_MODES.map((m) => m.id),
})

// a speed ramp from the arguments of set_speed: points [time on the timeline, speed], or a ready-made one; null = none
export function rampFromArgs(clip, args) {
  if (args.rampPreset) {
    need(RAMP_PRESETS[args.rampPreset], `There is no speed ramp ${args.rampPreset}. See editor_info.`)
    return rampFromPreset(clip, args.rampPreset)
  }
  if (!args.ramp.length) return null
  const end = clip.start + clip.dur
  return args.ramp.map(([t, v]) => {
    need(+t >= clip.start - 0.001 && +t <= end + 0.001, `The ramp's times must be on the clip: ${round(clip.start)} to ${round(end)} s.`)
    return { t: +srcAt(clip, +t).toFixed(4), v: between(v, 0.1, 8, 'A speed') }
  })
}

const shapePatch = (args) => {
  const p = { ...(args.style || {}) }
  if (args.kind != null) {
    need(SHAPE_KINDS.some((k) => k.id === args.kind), `There is no shape ${args.kind}. See editor_info.`)
    p.kind = args.kind
  }
  if (args.width != null) p.w = between(args.width, 0.5, 400, 'width')
  if (args.height != null) p.h = between(args.height, 0.5, 200, 'height')
  if (args.label != null) p.label = String(args.label)
  for (const k of ['fill', 'stroke', 'shadow']) if (p[k] && p[k].color != null) colourOk(p[k].color, k + ' color')
  for (const k of ['labelColor', 'back']) if (p[k] != null) colourOk(p[k], k)
  for (const k of ['animIn', 'animOut']) if (p[k] != null) need(SHAPE_ANIMS.some((x) => x.id === p[k]), `${k} is one of ${SHAPE_ANIMS.map((x) => x.id).join(', ')}.`)
  return p
}

export async function moreTool(name, args, { s, state, D, picture, locate, audioIds, focus }) {
  const sel = async () => {
    await wait()
    return state().selection[0]
  }
  switch (name) {
    case 'animate_effect': {
      const { clip } = picture(s, args.clipId)
      const prop = String(args.effect)
      need(FX_KEYABLE.includes(prop), `Unknown effect ${prop}. One of: ${FX_KEYABLE.join(', ')}.`)
      const tl = args.time == null ? s.playhead : +args.time
      if (args.clear) {
        need(clip.fxk && clip.fxk[prop], 'That effect is not animated on this clip.')
        D({ type: 'clearFxKeys', id: clip.id, prop, t: srcAt(clip, Math.max(clip.start, Math.min(clip.start + clip.dur, tl))) })
        return { text: 'Its keyframes are gone.' }
      }
      need(tl >= clip.start - 0.001 && tl <= clip.start + clip.dur + 0.001, `The time must be on that clip: ${round(clip.start)} to ${round(clip.start + clip.dur)} s.`)
      const t = srcAt(clip, tl)
      if (args.remove) {
        const k = ((clip.fxk || {})[prop] || []).find((x) => Math.abs(tlOf(clip, x.t) - tl) < 0.02)
        need(k, 'There is no keyframe of that effect at that time.')
        D({ type: 'toggleFxKey', id: clip.id, prop, t: k.t })
        return { text: 'Removed.' }
      }
      const cc = prop.startsWith('cc.') && CC_SLIDERS.find((c) => 'cc.' + c.id === prop)
      const f = FX_SLIDERS.find((x) => x.id === prop) || {}
      D({ type: 'setFxKey', id: clip.id, prop, t, v: between(args.value, cc ? cc.min : f.min ?? 0, cc ? cc.max : f.max ?? 100, 'value') })
      return { text: 'Done.' }
    }
    case 'set_blend': {
      const { clip, where } = picture(s, args.clipId)
      need(where === 'video', 'Blend modes work on the upper video tracks: the main track has nothing under it.')
      need(args.blend === 'normal' || Object.keys(BLEND_IDS).includes(args.blend), `There is no blend mode ${args.blend}. See editor_info.`)
      D({ type: 'setBlend', id: clip.id, blend: args.blend })
      return { text: 'Done.' }
    }
    case 'add_shape': {
      let shape = {}
      if (args.sticker) {
        const p = SHAPE_PRESETS.find((x) => x.name.toLowerCase() === String(args.sticker).toLowerCase())
        need(p, `There is no sticker ${args.sticker}. See editor_info.`)
        shape = p.shape
      }
      const patch = shapePatch(args)
      const full = { ...shape }
      for (const [k, v] of Object.entries(patch)) full[k] = v && typeof v === 'object' ? { ...(shape[k] || {}), ...v } : v
      D({ type: 'addText', shape: full, t: args.time == null ? s.playhead : Math.max(0, +args.time), dur: args.duration > 0 ? +args.duration : 3, y: +args.y || 0 })
      return { text: `Added. Its id is ${await sel()}.` }
    }
    case 'set_shape': {
      const { clip } = picture(s, args.clipId)
      need(clip.shape, 'That is not a shape.')
      const patch = shapePatch(args)
      need(Object.keys(patch).length, 'Give at least one thing to change.')
      D({ type: 'setShape', id: clip.id, patch })
      return { text: 'Done.' }
    }
    case 'add_adjustment_layer': {
      need(projectDuration(s) > 0, 'The timeline is empty.')
      D({ type: 'addAdjust', t: args.time == null ? s.playhead : Math.max(0, +args.time), whole: !!args.whole, dur: args.duration > 0 ? +args.duration : 5 })
      return { text: `Added. Its id is ${await sel()}. Now give it effects or colours (set_effect, set_colour, set_lut): they change everything under it.` }
    }
    case 'highlight_words': {
      const list = args.clipId ? [picture(s, args.clipId).clip] : s.overlayClips.filter((c) => c.caption && c.text && !isLocked(s, c.id))
      need(list.length, 'There are no captions. Make them with make_captions, or give the id of a text clip.')
      for (const c of list) need(c.text, 'That is not a text clip.')
      const hl = { on: args.on !== false }
      if (args.mode != null) {
        need(HL_MODES.some((m) => m.id === args.mode), `mode is one of ${HL_MODES.map((m) => m.id).join(', ')}.`)
        hl.mode = args.mode
      }
      if (args.color != null) {
        colourOk(args.color, 'color')
        hl.color = args.color
      }
      D({ type: 'checkpoint' })
      for (const c of list) D({ type: 'setText', id: c.id, patch: { hl: { ...(c.text.hl || {}), ...hl } }, live: true })
      return { text: `Done for ${list.length} text clip${list.length === 1 ? '' : 's'}.` }
    }
    case 'duck_music': {
      const ids = (args.clipIds || []).flatMap((id) => {
        const f = locate(s, id)
        need(!isLocked(s, id), 'That clip is on a locked track.')
        return audioIds(s, f.clip, f.where)
      })
      need(ids.length, 'Those clips have no sound.')
      const { speech, voices } = await speechOnTimeline(s, ids)
      need(voices, 'There is no other sound on the timeline to listen to.')
      need(speech.length, 'No speech was found in the other sounds.')
      const envs = duckEnvs(s, ids, speech, { amountDb: args.amount == null ? 14 : between(args.amount, 1, 40, 'amount') })
      D({ type: 'setEnvMany', envs })
      return { text: `Done: the volume goes down at ${speech.length} place${speech.length === 1 ? '' : 's'} where someone speaks.` }
    }
    case 'crossfade_sound': {
      const f = locate(s, args.clipId)
      need(f.where === 'audio', 'This works on sound clips on an audio track. (For video clips, use set_transition.)')
      need(!isLocked(s, args.clipId), 'That clip is on a locked track.')
      need(crossfadePair(s, args.clipId), 'There is no sound right before or after it on the same track.')
      D({ type: 'crossfadeAudio', id: args.clipId, dur: args.duration == null ? 1 : between(args.duration, 0.1, 10, 'duration') })
      return { text: 'Done.' }
    }
    case 'find_cuts': {
      const { clip } = picture(s, args.clipId)
      const times = await sceneTimes(s, clip.id, args.sensitivity == null ? 50 : between(args.sensitivity, 0, 100, 'sensitivity'))
      if (args.split && times.length) D({ type: 'splitClipAt', id: clip.id, times })
      return json({ times: times.map(round), split: !!(args.split && times.length) })
    }
    case 'find_beats': {
      const f = locate(s, args.clipId)
      const id = audioIds(s, f.clip, f.where).find((x) => soundSources(s).some((q) => q.id === x))
      need(id, 'That clip has no sound that can be listened to (or it is still being prepared).')
      const r = await beatTimesOf(s, id)
      const every = args.every == null ? 1 : Math.round(between(args.every, 1, 32, 'every'))
      const times = r.times.filter((_, i) => i % every === 0)
      if (args.markers && times.length) D({ type: 'addMarkers', times, label: 'Beat', replace: true })
      return json({ beatsPerMinute: round(r.bpm), times: times.map(round), markersAdded: args.markers ? times.length : 0 })
    }
    case 'combine_cameras': {
      const ids = args.fileIds || []
      need(ids.length >= 2 && ids.length <= 9, 'Give 2 to 9 video files.')
      for (const id of ids) need((s.media.find((m) => m.id === id) || {}).type === 'video', `${id} is not a video file of this project. See files in get_project.`)
      if (args.soundFileId) need(s.media.some((m) => m.id === args.soundFileId && m.type !== 'image'), 'soundFileId is not a file with sound of this project.')
      const how = args.lineUp || 'sound'
      need(['sound', 'marks', 'start'].includes(how), 'lineUp is sound, marks or start.')
      const { unsure, ...cam } = await buildCam(s, ids, how, args.soundFileId || ids[0])
      const n = s.clips.length
      D({ type: 'camCreate', cam })
      const id = await sel()
      need(state().clips.length > n, 'These videos do not cover the same moment.')
      return json({ clipId: id, cameras: cam.angles.map((a, i) => ({ camera: i + 1, name: a.name, startsAt: round(-a.offset) })), ...(unsure.length ? { notSureAbout: unsure } : {}) })
    }
    case 'switch_camera': {
      const lay = layout(s.clips)
      const t = args.time == null ? null : +args.time
      const clip = args.clipId ? picture(s, args.clipId).clip : lay.find((c) => c.cam && t != null && t >= c.start && t < c.start + c.dur)
      const cam = clip && camOf(s, clip)
      need(cam, 'That is not a clip of combined cameras. See combine_cameras.')
      need(!isLocked(s, clip.id), 'That clip is on a locked track.')
      const n = Math.round(between(args.camera, 1, cam.angles.length, 'camera')) - 1
      if (clip.cam.angle === n) return { text: 'It already shows that camera.' }
      need(angleRange(cam, clip, n, s.media), 'That camera was not recording there.')
      const before = state()
      D({ type: 'camSwitch', id: clip.id, angle: n, t })
      await wait()
      need(state() !== before, 'That camera was not recording for all of that part.')
      return { text: `Done. The clip is ${state().selection[0]}.` }
    }
    case 'new_timeline':
      D({ type: 'seqAdd', copy: !!args.copy, name: args.name ? String(args.name) : undefined })
      await wait()
      return { text: `Open now: ${seqOpen(state())}.` }
    case 'switch_timeline':
    case 'rename_timeline':
    case 'remove_timeline': {
      const q = seqList(s).find((x) => x.id === args.id)
      need(q, `There is no timeline ${args.id}. See timelines in get_project.`)
      if (name === 'switch_timeline') D({ type: 'seqSwitch', id: q.id })
      else if (name === 'rename_timeline') D({ type: 'seqRename', id: q.id, name: String(args.name) })
      else {
        need(seqList(s).length > 1, 'A project needs at least one timeline.')
        D({ type: 'seqRemove', id: q.id })
      }
      return { text: 'Done.' }
    }
    case 'list_looks': {
      const p = await loadPresets()
      return json({ looks: p.looks.map((x) => x.name), titles: p.titles.map((x) => x.name) })
    }
    case 'save_look': {
      const { clip } = locate(s, args.clipId)
      const title = args.kind === 'title'
      need(String(args.name || '').trim(), 'Give it a name.')
      need(title ? clip.text : clip.fx || clip.blend, title ? 'That is not a text clip.' : 'That clip has no effects or colours to save.')
      await savePreset(title ? 'titles' : 'looks', { name: String(args.name).trim(), ...(title ? titleOf(clip) : lookOf(clip)) })
      return { text: 'Saved.' }
    }
    case 'apply_look': {
      const { clip } = picture(s, args.clipId)
      const p = await loadPresets()
      const title = args.kind === 'title'
      const x = p[title ? 'titles' : 'looks'].find((q) => q.name === args.name)
      need(x, `There is no saved ${title ? 'title style' : 'look'} called ${args.name}. See list_looks.`)
      if (title) {
        need(clip.text, 'That is not a text clip.')
        D({ type: 'applyTextPreset', id: clip.id, text: x.text, y: x.y })
      } else D({ type: 'applyLook', id: clip.id, fx: x.fx, blend: x.blend })
      return { text: 'Done.' }
    }
    case 'delete_look': {
      const kind = args.kind === 'title' ? 'titles' : 'looks'
      need((await loadPresets())[kind].some((q) => q.name === args.name), `There is nothing called ${args.name}. See list_looks.`)
      await removePreset(kind, args.name)
      return { text: 'Deleted.' }
    }
    case 'get_colour_levels': {
      focus()
      if (args.time != null) D({ type: 'setPlayhead', t: Math.max(0, +args.time), user: true })
      let cv
      for (let i = 0; i < 120; i++) {
        await wait(50)
        cv = [...document.querySelectorAll('.preview-canvas')].find((c) => c.offsetParent)
        if (cv && cv.__drawn && cv.__drawn.settled && cv.__drawn.s === state()) break
      }
      need(cv, 'The preview is not on screen.')
      return json({ time: round(state().playhead), ...pictureStats(readPicture(cv)) })
    }
    case 'list_export_queue':
      return json({ queue: queueItems().map((q) => ({ id: q.id, file: q.outPath, status: q.status, percent: Math.round(q.pct), ...(q.error ? { error: q.error } : {}), ...(q.check ? { check: q.check } : {}) })) })
    case 'run_export_queue': {
      need(!isExporting() && !jobRunning(), 'Something else is running. Use check_job, or wait for it to finish.')
      const n = queueItems().filter((q) => q.status === 'waiting').length
      need(n, 'Nothing is waiting in the queue. Add exports with export_video and queue.')
      clearFinished()
      startJob({ title: 'Exporting the queue', text: `${n} to do` }, async ({ progress, onCancel }) => {
        onCancel(stopQueue)
        const t = setInterval(() => {
          const all = queueItems()
          const now = all.find((q) => q.status === 'running')
          const done = all.filter((q) => !['waiting', 'running'].includes(q.status)).length
          if (now) progress(Math.round(((done + now.pct / 100) / all.length) * 100), 100, `${now.name}: ${now.label}`)
        }, 400)
        try {
          await runQueue()
        } finally {
          clearInterval(t)
        }
        return { files: queueItems().map((q) => ({ file: q.result || q.outPath, status: q.status, error: q.error, check: q.check })) }
      })
      return json({ state: 'started', next: 'Call check_job every 15 seconds or so until it says done.' })
    }
    default:
      return null
  }
}
