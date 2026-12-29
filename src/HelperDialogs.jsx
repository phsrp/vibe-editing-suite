// Two windows: "Find cuts and beats" (scene and beat detection) and "Combine cameras" (multicam).
import { useState } from 'react'
import Icon from './Icon.jsx'
import { layout, overlayLayout, fmtDur, toUrl } from './state.js'
import { sceneTimes, beatTimesOf, soundSources } from './timeSavers.js'
import { syncBySound, sharedRange } from './multicam.js'

// mode: 'scenes' | 'beats'
export function DetectDialog({ mode, state, dispatch, onClose }) {
  const lay = [...layout(state.clips), ...overlayLayout(state.overlayClips)]
  const videos = lay.filter((c) => (state.media.find((m) => m.id === c.mediaId) || {}).type === 'video')
  const sounds = soundSources(state)
  const nameOf = (id) => (state.media.find((m) => m.id === id) || {}).name || 'Clip'
  const picked = mode === 'scenes' ? videos.find((c) => state.selection.includes(c.id)) || videos[0] : sounds.find((s) => state.selection.includes(s.id) || (s.id.startsWith('sa:') && state.selection.includes(s.id.split(':')[1]))) || sounds.find((s) => s.row.startsWith('a:')) || sounds[0]
  const [id, setId] = useState(picked ? picked.id : '')
  const [sens, setSens] = useState(50)
  const [every, setEvery] = useState(1)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [found, setFound] = useState(null)
  const look = async () => {
    setBusy(true)
    setMsg('')
    setFound(null)
    try {
      if (mode === 'scenes') {
        const times = await sceneTimes(state, id, sens)
        setFound(times)
        setMsg(times.length ? `${times.length} cut${times.length === 1 ? '' : 's'} found.` : 'No cuts found. Try a higher sensitivity.')
      } else {
        const r = await beatTimesOf(state, id)
        setFound(r.times)
        setMsg(r.times.length ? `${r.times.length} beats found, about ${Math.round(r.bpm)} beats per minute.` : 'No steady beat found in this sound.')
      }
    } catch (e) {
      setMsg('That did not work: ' + (e.message || e))
    } finally {
      setBusy(false)
    }
  }
  const use = (how) => {
    if (how === 'split') dispatch({ type: 'splitClipAt', id, times: found })
    else dispatch({ type: 'addMarkers', times: mode === 'beats' ? found.filter((_, i) => i % every === 0) : found, label: mode === 'beats' ? 'Beat' : 'Scene', replace: true })
    onClose()
  }
  const list = mode === 'scenes' ? videos : sounds
  return (
    <div className="modal-bg" onClick={() => !busy && onClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{mode === 'scenes' ? 'Find the cuts in a recording' : 'Find the beats of the music'}</h3>
        <div className="hint left">{mode === 'scenes' ? 'Looks for the places where the picture changes from one shot to the next, so an already edited video can be taken apart.' : 'Listens for the beat and puts a marker on it. With snapping on, your cuts then click onto the music.'}</div>
        {!list.length ? (
          <div className="hint warn">{mode === 'scenes' ? 'There is no video on the timeline yet.' : 'There is no sound on the timeline yet.'}</div>
        ) : (
          <fieldset className="lock-fs" disabled={busy}>
            <div className="mtop">
              <span className="mlabel">{mode === 'scenes' ? 'Clip' : 'Sound'}</span>
              <select value={id} onChange={(e) => { setId(e.target.value); setFound(null); setMsg('') }}>
                {list.map((x) => <option key={x.id} value={x.id}>{nameOf(mode === 'scenes' ? x.mediaId : x.clip.mediaId)} (at {fmtDur(mode === 'scenes' ? x.start : x.toTl(x.from))})</option>)}
              </select>
            </div>
            {mode === 'scenes' && (
              <div className="mrow">
                <div className="mtop"><span className="mlabel">Sensitivity</span></div>
                <div className="minput"><input type="range" min="0" max="100" value={sens} onChange={(e) => setSens(+e.target.value)} /><input type="number" min="0" max="100" value={sens} onChange={(e) => setSens(+e.target.value)} /></div>
              </div>
            )}
            {mode === 'beats' && found && found.length > 0 && (
              <div className="mtop">
                <span className="mlabel">Put a marker on</span>
                <select value={every} onChange={(e) => setEvery(+e.target.value)}>
                  <option value={1}>every beat</option>
                  <option value={2}>every 2nd beat</option>
                  <option value={4}>every 4th beat</option>
                  <option value={8}>every 8th beat</option>
                </select>
              </div>
            )}
          </fieldset>
        )}
        {msg && <div className="hint left detect-msg">{msg}</div>}
        <div className="modal-foot">
          <button onClick={onClose} disabled={busy}>Close</button>
          <span className="btn-row">
            {found && found.length > 0 && <button className={mode === 'beats' ? 'primary' : ''} onClick={() => use('markers')}>Add markers</button>}
            {found && found.length > 0 && mode === 'scenes' && <button className="primary" onClick={() => use('split')}>Cut the clip there</button>}
            {!(found && found.length) && <button className="primary" disabled={busy || !list.length} onClick={look}>{busy ? (mode === 'scenes' ? 'Looking…' : 'Listening…') : mode === 'scenes' ? 'Find the cuts' : 'Find the beats'}</button>}
          </span>
        </div>
      </div>
    </div>
  )
}

export function CameraDialog({ state, dispatch, onClose }) {
  const videos = state.media.filter((m) => m.type === 'video' && !m.missing)
  const audios = state.media.filter((m) => m.type === 'audio' && !m.missing)
  const [picked, setPicked] = useState([])
  const [how, setHow] = useState('sound')
  const [sound, setSound] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 9 ? [...p, id] : p))
  const media = (id) => state.media.find((m) => m.id === id)
  const soundId = sound || picked.find((id) => (media(id).audioStreams || []).length) || ''
  const go = async () => {
    setBusy(true)
    setMsg(how === 'sound' ? 'Listening to line the cameras up…' : '')
    try {
      const cam = await buildCam(state, picked, how, soundId)
      const weak = cam.unsure
      delete cam.unsure
      const [a, b] = sharedRange(cam, state.media)
      if (!(b - a > 0.5)) return setMsg('These files do not overlap: there is no moment that all of them recorded.')
      dispatch({ type: 'camCreate', cam })
      if (weak.length) {
        setMsg('Made, but the sound of ' + weak.join(', ') + ' was hard to match. Check that the lips match, and use the In marks instead if they do not.')
        setPicked([])
      } else onClose()
    } catch (e) {
      setMsg('That did not work: ' + (e.message || e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="modal-bg" onClick={() => !busy && onClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Combine cameras</h3>
        <div className="hint left">For something filmed with several cameras at once. Pick the videos in the order you want to number them. They become one clip, and you switch cameras while you watch with the keys 1 to 9.</div>
        {videos.length < 2 && <div className="hint warn">Import at least two videos of the same moment first.</div>}
        <div className="cam-grid pick">
          {videos.map((m) => {
            const n = picked.indexOf(m.id)
            return (
              <button key={m.id} data-media={m.id} disabled={busy} className={'cam-one' + (n >= 0 ? ' on' : '')} onClick={() => toggle(m.id)} title={m.name}>
                <span className="cam-pic" style={{ backgroundImage: m.thumb ? `url("${toUrl(m.thumb)}")` : undefined }}>{n >= 0 && <i>{n + 1}</i>}</span>
                <span className="cam-name">{m.name}</span>
              </button>
            )
          })}
        </div>
        <div className="mtop">
          <span className="mlabel">Line them up by</span>
          <select disabled={busy} value={how} onChange={(e) => setHow(e.target.value)}>
            <option value="sound">Their sound (automatic)</option>
            <option value="marks">The In mark of each file</option>
            <option value="start">Their beginning</option>
          </select>
        </div>
        <div className="mtop">
          <span className="mlabel">Use the sound of</span>
          <select disabled={busy} value={soundId} onChange={(e) => setSound(e.target.value)}>
            {picked.filter((id) => (media(id).audioStreams || []).length).map((id) => <option key={id} value={id}>{media(id).name}</option>)}
            {audios.map((m) => <option key={m.id} value={m.id}>{m.name} (audio file)</option>)}
          </select>
        </div>
        {how === 'marks' && <div className="hint left">Set the In mark of every file at the same moment (a clap, a door) with the small trim button on it in the Media panel.</div>}
        {msg && <div className="hint left detect-msg">{msg}</div>}
        <div className="modal-foot">
          <button onClick={onClose} disabled={busy}>Close</button>
          <button className="primary" disabled={busy || picked.length < 2} onClick={go}><Icon name="film" size={14} /> {busy ? 'Working…' : 'Combine'}</button>
        </div>
      </div>
    </div>
  )
}

// ids = the videos in order, how = 'sound' | 'marks' | 'start', soundId = whose sound to use (one of them or an audio file, '' = none).
// Returns the camera group for 'camCreate', plus unsure = names of files whose sound was hard to match.
export async function buildCam(state, ids, how, soundId) {
  const files = ids.map((id) => state.media.find((m) => m.id === id))
  const extra = soundId && !ids.includes(soundId) ? state.media.find((m) => m.id === soundId) : null
  const all = extra ? [...files, extra] : files
  if (how === 'sound' && all.some((m) => m.type === 'video' && !(m.audioStreams || []).length)) throw new Error('one of these videos has no sound to compare. Use the In marks instead.')
  const lined = how === 'sound' ? await syncBySound(all) : all.map((m) => ({ offset: how === 'marks' ? -((m.mark && m.mark.in) || 0) : 0, sure: 1 }))
  const offsetOf = (id) => lined[all.findIndex((m) => m.id === id)].offset
  return {
    name: 'Cameras ' + ((state.cams || []).length + 1),
    angles: files.map((m) => ({ mediaId: m.id, name: m.name.replace(/\.[^.]+$/, ''), offset: offsetOf(m.id) })),
    sound: soundId ? { mediaId: soundId, offset: offsetOf(soundId), ...(extra ? {} : { stream: 0 }) } : null,
    unsure: all.filter((_, i) => lined[i].sure < 0.4).map((m) => m.name),
  }
}
