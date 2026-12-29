import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { projectDuration, piecesOf, clipPieces, markRange } from './state.js'
import { RESOLUTIONS, DEFAULT_BITRATE, defaultSettings, runExport, cancelExport, isExporting, frameSize, extOf, VIDEO_CODECS } from './exporter.js'
import { addToQueue, removeFromQueue, clearFinished, runQueue, stopQueue, useQueue } from './exportQueue.js'

const ENCODERS = [
  { id: 'nvenc', label: 'NVIDIA graphics card (NVENC)' },
  { id: 'amf', label: 'AMD graphics card (AMF)' },
  { id: 'qsv', label: 'Intel graphics (Quick Sync)' },
]

// ready-made export settings for the places videos usually go
export const PRESET_LIST = [
  { id: 'custom', label: 'Custom (your own settings)' },
  { id: 'yt1080', label: 'YouTube 1080p', aspect: '16:9', s: { res: '1080p', fps: 30, codec: 'h264', bitrate: 12, container: 'mp4', speed: 'balanced', audioKbps: 192, loudness: '-14' } },
  { id: 'yt4k', label: 'YouTube 4K', aspect: '16:9', s: { res: '4K', fps: 30, codec: 'h264', bitrate: 45, container: 'mp4', speed: 'balanced', audioKbps: 256, loudness: '-14' } },
  { id: 'vertical', label: 'TikTok, Instagram Reels, YouTube Shorts', aspect: '9:16', s: { res: '1080p', fps: 30, codec: 'h264', bitrate: 10, container: 'mp4', speed: 'balanced', audioKbps: 192, loudness: '-14' } },
  { id: 'square', label: 'Instagram post (square)', aspect: '1:1', s: { res: '1080p', fps: 30, codec: 'h264', bitrate: 8, container: 'mp4', speed: 'balanced', audioKbps: 192, loudness: '-14' } },
  { id: 'portrait', label: 'Instagram post (portrait 4:5)', aspect: '4:5', s: { res: '1080p', fps: 30, codec: 'h264', bitrate: 8, container: 'mp4', speed: 'balanced', audioKbps: 192, loudness: '-14' } },
  { id: 'small10', label: 'Small file: under 10 MB (email, Discord)', limitMB: 10, s: { fps: 30, codec: 'h264', container: 'mp4', speed: 'balanced', audioKbps: 96 } },
  { id: 'small25', label: 'Small file: under 25 MB (Discord)', limitMB: 25, s: { fps: 30, codec: 'h264', container: 'mp4', speed: 'balanced', audioKbps: 128 } },
  { id: 'master', label: 'High quality master (4K, H.265)', s: { res: '4K', fps: 30, codec: 'h265', bitrate: 60, container: 'mkv', speed: 'best', audioKbps: 320, loudness: 'off' } },
  { id: 'draft', label: 'Quick draft (720p, fast)', s: { res: '720p', fps: 30, codec: 'h264', bitrate: 4, container: 'mp4', speed: 'fast', audioKbps: 128, loudness: 'off' } },
]

const KEY = 'vibe.exportSettings'
export const load = () => {
  try {
    return { ...defaultSettings, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return defaultSettings
  }
}
// what a preset sets, for a video of this many seconds
export function presetPatch(id, seconds) {
  const p = PRESET_LIST.find((x) => x.id === id)
  if (!p || id === 'custom') return null
  const dur = Math.max(1, seconds)
  const patch = { ...p.s, outputKind: 'video', preset: id }
  if (!p.limitMB) return patch
  // pick the video bitrate so the whole file stays under the limit
  const total = (p.limitMB * 8 * 0.9) / dur // Mbit/s for video + sound
  const video = Math.max(0.3, Math.min(60, total - p.s.audioKbps / 1000))
  return { ...patch, bitrate: +video.toFixed(2), res: video >= 3 ? '1080p' : '720p' }
}

// times for the "Part to export" boxes: 1:23.4 or 1:02:03.4, and back
const clock = (t) => {
  const v = Math.max(0, t)
  const h = Math.floor(v / 3600)
  const m = Math.floor((v % 3600) / 60)
  const sec = (Math.floor((v % 60) * 10) / 10).toFixed(1).padStart(4, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
const parseClock = (text) => {
  const parts = String(text).trim().split(':').map((p) => Number(p.trim()))
  if (!parts.length || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null
  return parts.reduce((a, n) => a * 60 + n, 0)
}
// the times the selected clips cover ([[from, to], ...], joined one after the other in the export), or null
function selectedPieces(st) {
  const p = clipPieces(st, st.selection)
  return p.length ? p : null
}
// the parts of the timeline to export ([[from, to], ...] in seconds), or null for all of it
function partRange(part, st) {
  if (part.kind === 'selected') return selectedPieces(st)
  if (part.kind === 'marks') return markRange(st) ? [markRange(st)] : null
  if (part.kind === 'custom') return [[Math.max(0, part.from), Math.min(part.to, projectDuration(st))]]
  return null
}
const lengthOf = (pieces) => pieces.reduce((n, [a, b]) => n + Math.max(0, b - a), 0)
// "0:02.0 to 0:05.0", or "3 pieces: 0:02.0 to 0:05.0, 0:09.0 to 0:12.0, ..."
const piecesText = (pieces) => (pieces.length === 1 ? '' : pieces.length + ' pieces: ') + pieces.slice(0, 3).map(([a, b]) => `${clock(a)} to ${clock(b)}`).join(', ') + (pieces.length > 3 ? ', …' : '')
function TimeBox({ value, onChange }) {
  return (
    <input
      type="text"
      key={value}
      defaultValue={clock(value)}
      title="Minutes:seconds, or hours:minutes:seconds"
      onBlur={(e) => {
        const v = parseClock(e.target.value)
        if (v == null) e.target.value = clock(value)
        else onChange(v)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
    />
  )
}

const fmtDur = (s) => {
  s = Math.max(0, Math.round(s))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return `${h}h ${String(m).padStart(2, '0')}m ${String(s % 60).padStart(2, '0')}s`
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

// The Export tab of a project: settings on the left, and on the right the video as it is being made.
export default function ExportTab({ active, ask, getProject, onStatus }) {
  const [s, setS] = useState(load)
  const [part, setPart] = useState(() => ({ kind: (ask && ask.kind) || (markRange(getProject().state) ? 'marks' : 'all'), from: 0, to: 0 })) // which part of the timeline to export
  // opened again with "Export selected clips": switch to that part (not while an export is running)
  useEffect(() => {
    if (ask && ask.kind) setPart((p) => ({ ...p, kind: ask.kind }))
  }, [ask && ask.n])
  const [phase, setPhase] = useState('settings') // settings | running | done | error
  const [prog, setProg] = useState({ pct: 0, label: '' })
  const [eta, setEta] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [out, setOut] = useState('')
  const [check, setCheck] = useState(null) // the result of checking the finished file
  const [err, setErr] = useState('')
  const [shown, setShown] = useState(null) // 'canvas' | 'image' | null: what the preview area shows
  const [imgUrl, setImgUrl] = useState('')
  const [project, setProject] = useState(() => getProject())
  const [gpu, setGpu] = useState(null) // {gpus: [names], available: ['nvenc'|'amf'|'qsv']} once checked
  const canvasRef = useRef(null)
  const t0 = useRef(0)
  useEffect(() => {
    window.api.exportEncoders().then(setGpu).catch(() => setGpu({ gpus: [], available: [] }))
  }, [])

  const set = (patch) => setS((x) => ({ ...x, ...patch, preset: 'custom' })) // changing anything by hand leaves the preset
  const applyPreset = (id) => {
    const patch = presetPatch(id, projectDuration(project.state))
    if (!patch) return setS((x) => ({ ...x, preset: 'custom' }))
    setS((x) => ({ ...x, ...patch }))
  }
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s))
    } catch {}
  }, [s])
  // when this tab is opened or shown again, look at the project as it is now
  useEffect(() => {
    if (active && phase !== 'running') setProject(getProject())
  }, [active])
  // a clock while exporting
  useEffect(() => {
    if (phase !== 'running') return
    const id = setInterval(() => setElapsed((performance.now() - t0.current) / 1000), 500)
    return () => clearInterval(id)
  }, [phase])

  const state = project.state
  const total = projectDuration(state)
  const selSpan = selectedPieces(state)
  const markSpan = markRange(state)
  const range = partRange(part, state)
  const rangeOk = part.kind === 'marks' ? !!range && lengthOf(range) >= 0.5 : !range || (part.kind === 'custom' ? range[0][1] - range[0][0] >= 0.5 : lengthOf(range) >= 0.5)
  const duration = range ? lengthOf(range) : total
  const [rw, rh] = frameSize(s.res, state)
  const kind = s.outputKind || 'video'
  const audioOnly = kind === 'audio'
  const isVideo = kind === 'video'
  const oneFrame = kind === 'frame'
  const plainCodec = s.codec === 'h264' || s.codec === 'h265'
  const withSound = kind === 'video' || kind === 'audio' || kind === 'alpha'
  const sized = audioOnly || (isVideo && s.codec !== 'prores') // the size of the file can be worked out
  const queue = useQueue()
  const presetInfo = PRESET_LIST.find((p) => p.id === s.preset)
  const mb = audioOnly ? (s.audioKbps * duration) / 8 / 1000 : ((s.bitrate * 1000 + s.audioKbps) * duration) / 8 / 1000
  const sizeText = mb >= 1000 ? (mb / 1000).toFixed(1) + ' GB' : Math.round(mb) + ' MB' // from 1 GB up, show GB
  const empty = !state.clips.length && !state.overlayClips.length

  // what will be exported, and where to: asks for the file. Returns null when there is nothing to do.
  const prepare = async () => {
    const snap = getProject()
    setProject(snap)
    const r = oneFrame ? null : partRange(part, snap.state)
    if (r && lengthOf(r) < 0.5) return null
    const settings = { ...s, encoder, frameAt: snap.state.playhead }
    const ext = extOf(settings)
    const file = await window.api.exportChooseOutput(`${snap.name || 'My video'}${oneFrame ? ' (frame)' : r ? ' (part)' : ''}.${ext}`, ext)
    return file ? { state: r ? piecesOf(snap.state, r) : snap.state, settings, outPath: file } : null
  }
  const queueIt = async () => {
    const p = await prepare()
    if (p) addToQueue({ ...p, name: p.outPath.split(/[\\/]/).pop() })
  }
  const startQueue = () => runQueue().catch((e) => { setErr(e.message); setPhase('error') })

  const start = async () => {
    if (isExporting()) {
      setErr('Another export is already running. Wait for it to finish, or cancel it first. (You can still add this one to the queue.)')
      setPhase('error')
      return
    }
    const job = await prepare()
    if (!job) return
    setPhase('running')
    setErr('')
    setShown(null)
    setCheck(null)
    setProg({ pct: 0, label: 'Preparing…' })
    setElapsed(0)
    t0.current = performance.now()
    onStatus({ running: true, pct: 0 })
    try {
      const transitions = await window.api.listTransitions()
      const result = await runExport({
        ...job,
        transitions,
        onCheck: setCheck,
        onProgress: (p) => {
          setProg(p)
          const el = (performance.now() - t0.current) / 1000
          setEta(p.pct > 3 ? (el / p.pct) * (100 - p.pct) : null)
          onStatus({ running: true, pct: p.pct })
        },
        onPreview: (canvas) => {
          const cv = canvasRef.current
          if (!cv) return
          setShown((v) => v || 'canvas')
          if (cv.width !== 640) {
            cv.width = 640
            cv.height = 360
          }
          cv.getContext('2d').clearRect(0, 0, cv.width, cv.height)
          cv.getContext('2d').drawImage(canvas, 0, 0, cv.width, cv.height)
        },
        onPreviewUrl: (url) => {
          setShown('image')
          setImgUrl(url)
        },
      })
      setOut(result)
      setPhase('done')
      onStatus({ running: false, pct: 100, done: true })
    } catch (e) {
      if (String(e.message).includes('cancelled')) setPhase('settings')
      else {
        setErr(String(e.message || e))
        setPhase('error')
      }
      onStatus({ running: false, pct: 0 })
    }
  }

  const running = phase === 'running'
  const has = (id) => !!gpu && gpu.available.includes(id)
  const encoder = s.encoder === 'cpu' || has(s.encoder) ? s.encoder : 'cpu' // a saved choice that does not work here falls back to the processor

  return (
    <div className="export-page" style={{ display: active ? undefined : 'none' }}>
      <div className="export-side">
        <h2>Export</h2>
        <div className="exp-grid">
          <label>Preset</label>
          <select disabled={running} value={s.preset || 'custom'} onChange={(e) => applyPreset(e.target.value)}>
            {PRESET_LIST.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>

          <label>Make</label>
          <select disabled={running} value={kind} onChange={(e) => set({ outputKind: e.target.value })}>
            <option value="video">Video (picture and sound)</option>
            <option value="audio">Sound only (audio file)</option>
            <option value="gif">GIF (short, no sound)</option>
            <option value="frame">One frame as a picture</option>
            <option value="alpha">A see-through video</option>
          </select>
          {oneFrame && <div className="hint" style={{ gridColumn: '1 / -1' }}>The frame under the playhead in the editor: {clock(state.playhead)}.</div>}
          {kind === 'alpha' && <div className="hint" style={{ gridColumn: '1 / -1' }}>Where nothing covers the frame, the video is see-through: for titles, stickers and green-screen clips to put over something in another program.</div>}

          {!oneFrame && (
            <>
          <label>Part to export</label>
          <select
            disabled={running}
            value={part.kind}
            onChange={(e) => {
              const kind = e.target.value
              setPart((p) => (kind === 'custom' && !(p.to > p.from) ? { kind, from: 0, to: total } : { ...p, kind }))
            }}
          >
            <option value="all">The whole video</option>
            <option value="selected" disabled={!selSpan}>{selSpan ? `The selected clips (${piecesText(selSpan)})` : 'The selected clips (nothing is selected)'}</option>
            <option value="marks" disabled={!markSpan}>{markSpan ? `Between the In and Out marks (${piecesText([markSpan])})` : 'Between the In and Out marks (none set)'}</option>
            <option value="custom">From one time to another</option>
          </select>
          {part.kind === 'custom' && (
            <>
              <label>From</label>
              <span className="exp-time">
                <TimeBox value={part.from} onChange={(v) => setPart((p) => ({ ...p, from: v }))} />
                <button className="mini wide" disabled={running} onClick={() => setPart((p) => ({ ...p, from: state.playhead }))} title="The time where the playhead is in the editor">Playhead</button>
              </span>
              <label>To</label>
              <span className="exp-time">
                <TimeBox value={part.to} onChange={(v) => setPart((p) => ({ ...p, to: v }))} />
                <button className="mini wide" disabled={running} onClick={() => setPart((p) => ({ ...p, to: state.playhead }))} title="The time where the playhead is in the editor">Playhead</button>
              </span>
            </>
          )}
          {range && !rangeOk && <div className="hint warn" style={{ gridColumn: '1 / -1' }}>{part.kind === 'custom' ? 'The part must be at least half a second long, and "To" must come after "From".' : part.kind === 'marks' ? 'The marked part must be at least half a second long.' : 'The selected clips must be at least half a second long together.'}</div>}
          {part.kind === 'selected' && selSpan && selSpan.length > 1 && <div className="hint" style={{ gridColumn: '1 / -1' }}>The selected clips are joined one after the other; what lies between them is left out.</div>}
            </>
          )}

          {kind === 'gif' && (
            <>
              <label>Width</label>
              <select disabled={running} value={s.gifWidth} onChange={(e) => set({ gifWidth: +e.target.value })}>
                {[320, 480, 640, 800, 1080].map((w) => <option key={w} value={w}>{w} pixels{w === 640 ? ' (good)' : ''}</option>)}
              </select>
              <label>Frame rate</label>
              <select disabled={running} value={s.gifFps} onChange={(e) => set({ gifFps: +e.target.value })}>
                {[10, 15, 20, 25].map((f) => <option key={f} value={f}>{f} fps{f === 15 ? ' (good)' : ''}</option>)}
              </select>
              {duration > 20 && <div className="hint warn" style={{ gridColumn: '1 / -1' }}>GIFs get very big: {fmtDur(duration)} can be hundreds of megabytes. Pick a short part, or make a video instead.</div>}
            </>
          )}
          {(isVideo || oneFrame || kind === 'alpha') && (
            <>
              <label>Resolution</label>
              <select disabled={running} value={s.res} onChange={(e) => set({ res: e.target.value, bitrate: DEFAULT_BITRATE[e.target.value] })}>
                {Object.keys(RESOLUTIONS).map((k) => {
                  const [w, h] = frameSize(k, state)
                  return <option key={k} value={k}>{k} ({w}×{h})</option>
                })}
              </select>

              {oneFrame && (
                <>
                  <label>File type</label>
                  <select disabled={running} value={s.frameType} onChange={(e) => set({ frameType: e.target.value })}>
                    <option value="png">PNG (sharpest)</option>
                    <option value="jpg">JPG (small)</option>
                  </select>
                  {s.frameType !== 'jpg' && <label className="chk" style={{ gridColumn: '1 / -1' }}><input type="checkbox" disabled={running} checked={!!s.frameAlpha} onChange={(e) => set({ frameAlpha: e.target.checked })} />See-through where nothing covers the frame</label>}
                </>
              )}
              {!oneFrame && (
                <>
                  <label>Frame rate</label>
                  <select disabled={running} value={s.fps} onChange={(e) => set({ fps: +e.target.value })}>
                    {[24, 30, 60].map((f) => (
                      <option key={f} value={f}>{f} fps</option>
                    ))}
                  </select>
                </>
              )}
              {kind === 'alpha' && (
                <>
                  <label>Video format</label>
                  <select disabled={running} value={s.alphaType} onChange={(e) => set({ alphaType: e.target.value })}>
                    <option value="prores">ProRes 4444, MOV (editing programs, very big)</option>
                    <option value="vp9">VP9, WebM (web pages, OBS; small, slow)</option>
                  </select>
                </>
              )}
            </>
          )}
          {isVideo && (
            <>
              <label>Video format</label>
              <select disabled={running} value={s.codec} onChange={(e) => set({ codec: e.target.value })}>
                {VIDEO_CODECS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>

              {plainCodec && (
                <>
                  <label>File type</label>
                  <select disabled={running} value={s.container} onChange={(e) => set({ container: e.target.value })}>
                    <option value="mp4">MP4 (works everywhere)</option>
                    <option value="mkv">MKV (handles many audio tracks well)</option>
                    <option value="mov">MOV (Apple, editing programs)</option>
                  </select>
                </>
              )}
            </>
          )}
          {isVideo && s.codec !== 'prores' && (
            <>
              <label>Video bitrate: {s.bitrate} Mbps</label>
              <input disabled={running} type="range" min="1" max="100" step="1" value={Math.max(1, Math.min(100, s.bitrate))} onChange={(e) => set({ bitrate: +e.target.value })} />

              <label>Speed / quality</label>
              <select disabled={running} value={s.speed} onChange={(e) => set({ speed: e.target.value })}>
                <option value="fast">Fast (bigger file)</option>
                <option value="balanced">Balanced</option>
                <option value="best">Best quality (slow)</option>
              </select>
            </>
          )}
          {isVideo && plainCodec && (
            <>

              <label>Encoder</label>
              <select disabled={running} value={encoder} onChange={(e) => set({ encoder: e.target.value })}>
                <option value="cpu">Processor (works on every PC)</option>
                {ENCODERS.map((x) => (
                  <option key={x.id} value={x.id} disabled={!has(x.id)}>
                    {x.label}{has(x.id) ? '' : ' (not found)'}
                  </option>
                ))}
              </select>

              {gpu && s.encoder !== 'cpu' && encoder === 'cpu' && (
                <div className="hint warn" style={{ gridColumn: '1 / -1' }}>
                  The graphics card encoder you chose was not found on this PC, so the <b>processor</b> will be used. That is much slower.
                </div>
              )}
              {encoder === 'cpu' && s.codec === 'h265' && s.speed === 'best' && (
                <div className="hint warn" style={{ gridColumn: '1 / -1' }}>
                  <b>H.265 with “Best quality” on the processor is very slow</b>: on a fast PC it took about 4 to 5 times the length of the video at 1080p 60 fps
                  (a 2 minute video: about 9 minutes). Use a graphics card encoder (about 1 minute), or pick Balanced / H.264.
                </div>
              )}
            </>
          )}
          {isVideo && (
            <>
              <label>Audio tracks</label>
              <select disabled={running} value={s.audioMode} onChange={(e) => set({ audioMode: e.target.value })}>
                <option value="mix">Mix everything into one track</option>
                <option value="separate">Keep tracks separate</option>
              </select>
            </>
          )}

          {audioOnly && (
            <>
              <label>Audio file type</label>
              <select disabled={running} value={s.audioFormat || 'mp3'} onChange={(e) => set({ audioFormat: e.target.value })}>
                <option value="mp3">MP3 (works everywhere)</option>
                <option value="m4a">M4A (AAC, better quality per size)</option>
                <option value="wav">WAV (no compression, big files)</option>
              </select>
            </>
          )}

          {withSound && !(audioOnly && s.audioFormat === 'wav') && !(isVideo && s.codec === 'prores') && !(kind === 'alpha' && s.alphaType !== 'vp9') && (
            <>
              <label>Audio quality</label>
              <select disabled={running} value={s.audioKbps} onChange={(e) => set({ audioKbps: +e.target.value })}>
                {[96, 128, 192, 256, 320].map((k) => (
                  <option key={k} value={k}>{k} kbps{k === 192 ? ' (good)' : k === 320 ? ' (best)' : ''}</option>
                ))}
              </select>
            </>
          )}

          {withSound && (
            <>
          <label>Loudness</label>
          <select disabled={running || (!audioOnly && s.audioMode === 'separate')} value={s.loudness || 'off'} onChange={(e) => set({ loudness: e.target.value })} title="Make the whole sound as loud as streaming sites expect">
            <option value="off">Leave as it is</option>
            <option value="-14">Normalise to -14 LUFS (YouTube, Spotify)</option>
            <option value="-16">Normalise to -16 LUFS (podcasts, phones)</option>
            <option value="-23">Normalise to -23 LUFS (TV, broadcast)</option>
          </select>
            </>
          )}
        </div>
        {presetInfo && presetInfo.aspect && state.aspect !== presetInfo.aspect && (
          <div className="hint warn">This preset is made for {presetInfo.aspect} videos. Your project is {state.aspect}: change the shape next to the project name in the editor.</div>
        )}
        {presetInfo && presetInfo.limitMB && <div className="hint left">The video bitrate was chosen so the file stays under {presetInfo.limitMB} MB for a {fmtDur(duration)} video.</div>}
        {isVideo && plainCodec && (
          <>
        <div className="hint left exp-info">
          <b>Graphics card encoding</b> is much faster for H.265 and somewhat faster for H.264, but needs a graphics card with a video encoder: an <b>NVIDIA</b> GeForce (GTX 600 or newer, or any RTX), an <b>AMD</b> Radeon (RX 400 or newer) or <b>Intel</b> built-in graphics (2nd generation Core or newer), with up-to-date drivers.
        </div>
        <div className="hint left exp-info">
          <b>
            {gpu == null
              ? 'Checking this PC…'
              : gpu.gpus.length
                ? `Found on this PC: ${gpu.gpus.join(', ')}. ${gpu.available.length ? 'It can be used for exporting.' : 'None of them can be used for exporting here.'}`
                : 'No graphics card was found on this PC.'}
          </b>
        </div>
          </>
        )}
        <div className="hint left exp-info">
          {state.clips.length + state.overlayClips.length} clip{state.clips.length + state.overlayClips.length === 1 ? '' : 's'} · {range ? `${range.length > 1 ? 'the parts' : 'the part'} ${range.length > 1 ? piecesText(range) : 'from ' + piecesText(range)}, ` : ''}length {fmtDur(duration)} · {oneFrame ? `${rw}×${rh}` : kind === 'gif' ? `${s.gifWidth} pixels wide` : audioOnly ? `about ${sizeText}` : `${sized ? 'about ' + sizeText + ' ' : ''}at ${rw}×${rh}`}. Muted tracks are not included.
          {s.audioMode === 'separate' && ' Each audio track becomes its own audio stream in the file (switch between them in a player like VLC).'}
        </div>
        {phase === 'error' && <div className="exp-error">Export failed:<pre>{err}</pre></div>}
        <div className="export-actions">
          {!running && (
            <button className="primary big" onClick={start} disabled={empty || !rangeOk}>
              <Icon name="upload" size={16} /> {phase === 'done' ? 'Export again…' : 'Start export…'}
            </button>
          )}
          <button className="big" onClick={queueIt} disabled={empty || !rangeOk} title="Put this export in a list, to run several one after the other. It uses the project as it is now.">
            <Icon name="plus" size={16} /> Add to the queue…
          </button>
          {running && (
            <button className="big" onClick={cancelExport}>Cancel export</button>
          )}
          {phase === 'done' && (
            <button className="big" onClick={() => window.api.exportReveal(out)}>
              <Icon name="folder" size={16} /> Show in folder
            </button>
          )}
        </div>
        {empty && <div className="hint warn">This project has nothing on its timeline yet.</div>}
      </div>

      <div className="export-main">
        {queue.items.length > 0 && (
          <div className="export-queue">
            <div className="queue-head">
              <b>Queue</b>
              <span className="btn-row">
                {queue.items.some((q) => !['waiting', 'running'].includes(q.status)) && <button className="mini wide" onClick={clearFinished}>Clear the finished ones</button>}
                {queue.busy ? <button className="mini wide" onClick={stopQueue}>Stop</button> : <button className="primary" disabled={!queue.items.some((q) => q.status === 'waiting')} onClick={startQueue}><Icon name="play" size={12} fill /> Start the queue</button>}
              </span>
            </div>
            {queue.items.map((q) => (
              <div key={q.id} className={'queue-item ' + q.status}>
                <span className="queue-name" title={q.outPath}>{q.name}</span>
                <span className="queue-state">{q.status === 'waiting' ? 'Waiting' : q.status === 'running' ? `${q.pct.toFixed(0)}% ${q.label}` : q.status === 'done' ? (q.check && !q.check.ok ? 'Done, but it did not pass the check' : 'Done') : q.status === 'cancelled' ? 'Cancelled' : 'Failed: ' + q.error}</span>
                {q.status === 'done' ? <button className="mini" onClick={() => window.api.exportReveal(q.result)} title="Show in folder"><Icon name="folder" size={12} /></button> : <button className="mini" onClick={() => removeFromQueue(q.id)} title={q.status === 'running' ? 'Cancel this one' : 'Take it off the list'}><Icon name="x" size={12} /></button>}
                {q.status === 'running' && <div className="bar"><div className="bar-fill" style={{ width: q.pct + '%' }} /></div>}
              </div>
            ))}
          </div>
        )}
        <div className="export-view">
          <canvas ref={canvasRef} width="640" height="360" style={{ display: shown === 'canvas' ? 'block' : 'none' }} />
          {shown === 'image' && <img src={imgUrl} alt="" />}
          {!shown && (
            <div className="export-placeholder">
              {running ? 'Getting ready…' : phase === 'done' ? 'Done. Your video is saved.' : 'The video appears here while it is being made.'}
            </div>
          )}
        </div>
        {(running || phase === 'done') && (
          <div className="export-status">
            <div className="exp-label">{phase === 'done' ? 'Your video is ready.' : prog.label}</div>
            <div className="bar"><div className="bar-fill" style={{ width: `${phase === 'done' ? 100 : prog.pct}%` }} /></div>
            <div className="exp-pct">
              {phase === 'done' ? `Finished in ${fmtDur(elapsed)}` : `${prog.pct.toFixed(0)}% · ${fmtDur(elapsed)} so far${eta != null ? ` · about ${fmtDur(eta)} left` : ''}`}
            </div>
            {phase === 'done' && <div className="hint left" style={{ wordBreak: 'break-all' }}>{out}</div>}
            {phase === 'done' && check && (
              <div className={'exp-check' + (check.ok ? ' ok' : ' bad')}>
                {check.ok ? (
                  <div>Checked: the file is {check.duration.toFixed(1)} s long (expected {check.expected.toFixed(1)} s){check.hasVideo ? ', has its picture' : ''}{check.hasAudio ? ' and its sound' : ''}, and every frame decodes.</div>
                ) : (
                  <>
                    <div><b>The finished file did not pass the check, so it was saved under its own name and did not replace anything.</b></div>
                    {check.problems.map((p, i) => <div key={i}>• {p}</div>)}
                  </>
                )}
                {check.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
