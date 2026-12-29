// Inspector parts for: saved looks and titles, blend mode, colours that change over time, shapes, cameras, and transitions of
// clips on the upper tracks.
import { useState } from 'react'
import Icon from './Icon.jsx'
import { Section, FxSlider } from './Inspector.jsx'
import { CC_SLIDERS, fxValue } from './effects.js'
import { BLEND_LIST } from './glRenderer.js'
import { drawShape, SHAPE_KINDS, SHAPE_ANIMS, SHAPE_PRESETS, fullShape, isLineKind, isProgressKind } from './shapeRender.js'
import { usePresets, savePreset, removePreset, lookOf, titleOf } from './savedLooks.js'
import { camOf, angleRange } from './multicam.js'
import { overlayTrans } from './made.js'
import { toUrl, overlayLayout } from './state.js'

// a list of saved presets with a box to save the current one. kind = 'looks' | 'titles'
function PresetList({ kind, make, apply, what }) {
  const all = usePresets()[kind]
  const [name, setName] = useState('')
  const save = async () => {
    const n = name.trim()
    if (!n) return
    await savePreset(kind, { name: n, ...make() })
    setName('')
  }
  return (
    <>
      {all.length > 0 && (
        <div className="saved-list">
          {all.map((p) => (
            <span key={p.name} className="saved-one">
              <button className="mini wide" onClick={() => apply(p)} title={'Use "' + p.name + '" on this clip'}>{p.name}</button>
              <button className="mini" onClick={() => removePreset(kind, p.name)} title={'Delete the saved ' + what + ' "' + p.name + '"'}><Icon name="x" size={11} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="saved-new">
        <input type="text" value={name} placeholder={'Name for this ' + what} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <button className="mini wide" disabled={!name.trim()} onClick={save}>Save</button>
      </div>
      {!all.length && <div className="hint left">Save the {what} of this clip under a name, and use it on other clips and in other projects.</div>}
    </>
  )
}

export function SavedLooks({ clip, dispatch }) {
  return (
    <Section id="savedlooks" title="Saved looks" defaultOpen={false}>
      <PresetList kind="looks" what="look" make={() => lookOf(clip)} apply={(p) => dispatch({ type: 'applyLook', id: clip.id, fx: p.fx, blend: p.blend })} />
    </Section>
  )
}
export function SavedTitles({ clip, dispatch }) {
  return (
    <Section id="savedtitles" title="Saved text styles" defaultOpen={false}>
      <PresetList kind="titles" what="text style" make={() => titleOf(clip)} apply={(p) => dispatch({ type: 'applyTextPreset', id: clip.id, text: p.text, y: p.y })} />
    </Section>
  )
}

export function BlendRow({ clip, dispatch }) {
  return (
    <div className="mtop blend-row">
      <span className="mlabel">Blend mode</span>
      <select value={clip.blend || 'normal'} onChange={(e) => dispatch({ type: 'setBlend', id: clip.id, blend: e.target.value })} title="How this clip mixes with the picture under it">
        {BLEND_LIST.map(([id, label]) => (
          <option key={id} value={id}>{label}</option>
        ))}
      </select>
    </div>
  )
}

// the colour sliders with keyframes (the Colour tab has the same sliders, with scopes and a big picture)
export function ColourKeys({ clip, dispatch, ts }) {
  const keys = clip.fxk || {}
  return (
    <Section id="cckeys" title="Colours over time" defaultOpen={false} dot={CC_SLIDERS.some((s) => keys['cc.' + s.id] && keys['cc.' + s.id].length)}>
      {CC_SLIDERS.map((s) => {
        const prop = 'cc.' + s.id
        const list = keys[prop]
        const any = !!(list && list.length)
        return (
          <FxSlider
            key={s.id}
            label={s.label}
            value={fxValue(clip, prop, ts)}
            min={s.min}
            max={s.max}
            onStart={() => dispatch({ type: 'checkpoint' })}
            onChange={(v) => dispatch(any ? { type: 'setFxKey', id: clip.id, prop, t: ts, v, live: true } : { type: 'setFx', id: clip.id, patch: { cc: { [s.id]: v } }, live: true })}
            kf={{
              here: any && list.some((k) => Math.abs(k.t - ts) < 1e-3),
              any,
              toggle: () => dispatch({ type: 'toggleFxKey', id: clip.id, prop, t: ts }),
              clear: () => dispatch({ type: 'clearFxKeys', id: clip.id, prop, t: ts }),
            }}
          />
        )
      })}
      <div className="hint left">Press a diamond to set a value here, move the playhead, and set another one: the colour changes smoothly in between.</div>
    </Section>
  )
}

export function ShapePanel({ clip, dispatch }) {
  const s = fullShape(clip.shape)
  const set = (patch) => dispatch({ type: 'setShape', id: clip.id, patch })
  const live = (patch) => dispatch({ type: 'setShape', id: clip.id, patch, live: true })
  const start = () => dispatch({ type: 'checkpoint' })
  const lineLike = isLineKind(s.kind)
  const prog = isProgressKind(s.kind)
  const col = (value, on, title) => <input type="color" value={value} onPointerDown={start} onChange={(e) => on(e.target.value)} title={title} />
  return (
    <>
      <Section id="shape" title="Shape">
        <div className="mtop">
          <span className="mlabel">Kind</span>
          <select value={s.kind} onChange={(e) => {
            const kind = e.target.value
            // a line needs its line switched on, a filled shape its fill
            set({ kind, ...(isLineKind(kind) || kind === 'ring' ? { stroke: { on: true, width: Math.max(1, s.stroke.width) } } : !s.fill.on && !s.stroke.on ? { fill: { on: true } } : {}) })
          }}>
            {SHAPE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </div>
        <FxSlider label="Width" value={s.w} min={1} max={200} onStart={start} onChange={(v) => live({ w: v })} />
        {s.kind !== 'line' && <FxSlider label={s.kind === 'arrow' || s.kind === 'arrow2' ? 'Arrowhead size' : 'Height'} value={s.h} min={1} max={100} onStart={start} onChange={(v) => live({ h: v })} />}
        {(s.kind === 'rect' || s.kind === 'bubble' || s.kind === 'bar') && <FxSlider label="Round corners" value={s.radius} min={0} max={30} onStart={start} onChange={(v) => live({ radius: v })} />}
        {!lineLike && (
          <div className="mtop">
            {prog ? <span className="mlabel">Filled part</span> : <label className="chk"><input type="checkbox" checked={!!s.fill.on} onChange={(e) => set({ fill: { on: e.target.checked } })} />Fill</label>}
            {(prog || s.fill.on) && col(s.fill.color, (v) => live({ fill: { color: v } }), 'Fill colour')}
          </div>
        )}
        {!lineLike && !prog && s.fill.on && <FxSlider label="Fill opacity" value={s.fill.opacity} min={0} max={100} onStart={start} onChange={(v) => live({ fill: { opacity: v } })} />}
        {prog && <div className="mtop"><span className="mlabel">Empty part</span>{col(s.back, (v) => live({ back: v }), 'Colour of the part that is not filled')}</div>}
        <div className="mtop">
          {lineLike || s.kind === 'ring' ? <span className="mlabel">Line</span> : <label className="chk"><input type="checkbox" checked={!!s.stroke.on} onChange={(e) => set({ stroke: { on: e.target.checked } })} />Outline</label>}
          {s.kind !== 'ring' && (lineLike || s.stroke.on) && col(s.stroke.color, (v) => live({ stroke: { color: v } }), 'Line colour')}
        </div>
        {(lineLike || s.kind === 'ring' || s.stroke.on) && <FxSlider label="Line thickness" value={s.stroke.width} min={0.2} max={12} step={0.2} onStart={start} onChange={(v) => live({ stroke: { width: v } })} />}
        {prog && (
          <>
            <FxSlider label="Full at the start (%)" value={s.from} min={0} max={100} onStart={start} onChange={(v) => live({ from: v })} />
            <FxSlider label="Full at the end (%)" value={s.to} min={0} max={100} onStart={start} onChange={(v) => live({ to: v })} />
          </>
        )}
        {s.kind === 'ring' && <label className="chk"><input type="checkbox" checked={!!s.showTime} onChange={(e) => set({ showTime: e.target.checked })} />Count the seconds down in the middle</label>}
        <div className="hint left">Drag it on the preview to move it. Its ends on the timeline set how long it shows.</div>
      </Section>
      <Section id="shapewords" title="Words in the shape" defaultOpen={false} dot={!!s.label}>
        <textarea className="text-edit" rows="2" value={s.label} onFocus={start} onChange={(e) => live({ label: e.target.value })} placeholder="Nothing" />
        <FxSlider label="Size" value={s.labelSize} min={1} max={30} step={0.5} onStart={start} onChange={(v) => live({ labelSize: v })} />
        <div className="mtop"><span className="mlabel">Colour</span>{col(s.labelColor, (v) => live({ labelColor: v }), 'Colour of the words')}</div>
      </Section>
      <Section id="shapeanim" title="Appears and disappears" defaultOpen={false} dot={s.animIn !== 'none' || s.animOut !== 'none'}>
        {[['animIn', 'Appears'], ['animOut', 'Disappears']].map(([k, label]) => (
          <div className="mtop" key={k}>
            <span className="mlabel">{label}</span>
            <select value={s[k]} onChange={(e) => set({ [k]: e.target.value })}>
              {SHAPE_ANIMS.map((an) => <option key={an.id} value={an.id}>{an.label}</option>)}
            </select>
          </div>
        ))}
        <FxSlider label="Length (seconds)" value={s.animDur} min={0.1} max={3} step={0.05} onStart={start} onChange={(v) => live({ animDur: v })} />
        <label className="chk"><input type="checkbox" checked={!!s.shadow.on} onChange={(e) => set({ shadow: { on: e.target.checked } })} />Shadow</label>
      </Section>
    </>
  )
}

// the window that offers the ready-made shapes and stickers
export function ShapePicker({ onPick, onClose }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal shape-modal" onClick={(e) => e.stopPropagation()}>
        <h3>Shapes and stickers</h3>
        <div className="shape-grid">
          {SHAPE_PRESETS.map((p) => (
            <button key={p.id} data-shape={p.id} onClick={() => onPick(p)} title={'Add: ' + p.label}>
              <ShapeThumb shape={p.shape} />
              <span>{p.label}</span>
            </button>
          ))}
        </div>
        <div className="hint left">It is added at the playhead. Colours, size, words and animation are in the Shape tab. Your own picture stickers (PNG) can simply be dropped into the Media panel.</div>
        <div className="modal-foot"><span /><button onClick={onClose}>Close</button></div>
      </div>
    </div>
  )
}
function ShapeThumb({ shape }) {
  const draw = (cv) => {
    if (!cv) return
    // drawn as if the frame were just big enough for it
    const s = fullShape(shape)
    const k = Math.min(86 / s.w, 46 / Math.max(s.h, 6), 3)
    drawShape(cv, { ...s, w: s.w * k, h: Math.max(s.h * k, 1.5), radius: s.radius * k, labelSize: s.labelSize * k, stroke: { ...s.stroke, width: s.stroke.width * k }, from: 65, to: 65 }, 3, 6)
  }
  return <canvas width="144" height="96" ref={draw} />
}

// the cameras of a multicam clip
export function CameraPanel({ clip, state, dispatch }) {
  const cam = camOf(state, clip)
  if (!cam) return null
  const media = (id) => state.media.find((m) => m.id === id)
  const inside = state.playhead > clip.start + 0.1 && state.playhead < clip.start + clip.dur - 0.1
  return (
    <Section id="cameras" title={cam.name || 'Cameras'}>
      <div className="cam-grid">
        {cam.angles.map((x, n) => {
          const m = media(x.mediaId)
          const on = clip.cam.angle === n
          const can = on || !!angleRange(cam, clip, n, state.media)
          return (
            <button key={n} data-angle={n} className={'cam-one' + (on ? ' on' : '')} disabled={!can} title={!can ? 'This camera was not filming during this clip' : on ? 'This camera is shown' : inside ? 'Show this camera from the playhead on (key ' + (n + 1) + ')' : 'Show this camera for the whole clip (key ' + (n + 1) + ')'} onClick={() => dispatch({ type: 'camSwitch', id: clip.id, angle: n, t: inside ? state.playhead : null })}>
              <span className="cam-pic" style={{ backgroundImage: m && m.thumb ? `url("${toUrl(m.thumb)}")` : undefined }}><i>{n + 1}</i></span>
              <span className="cam-name">{x.name || (m && m.name)}</span>
            </button>
          )
        })}
      </div>
      <div className="hint left">Play the video and press 1 to {Math.min(9, cam.angles.length)} to switch cameras as you watch: the clip is cut there. The sound stays the same all the way through.</div>
    </Section>
  )
}

const label = (n) => n.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
// transitions of a clip on an upper track: how it comes in and how it goes out
export function OverlayTransition({ clip, state, dispatch, transitions, errors }) {
  const [side, setSide] = useState('in')
  const list = overlayLayout(state.overlayClips)
  const tr = overlayTrans(clip, list)
  const cur = side === 'in' ? clip.transition : clip.trOut
  const next = list.find((x) => x.id !== clip.id && x.trackId === clip.trackId && Math.abs(clip.start + clip.dur - x.start) < 0.05)
  const prev = list.find((x) => x.id !== clip.id && x.trackId === clip.trackId && Math.abs(x.start + x.dur - clip.start) < 0.05)
  const taken = side === 'out' && next && next.transition
  const show = () => {
    dispatch({ type: 'setPlayhead', t: Math.max(0, side === 'in' ? clip.start - 0.4 : clip.start + clip.dur - (cur ? cur.duration : 1) - 0.4), user: true })
    dispatch({ type: 'setPlaying', value: true })
  }
  return (
    <Section id="transition" title="Transition">
      <div className="seg-btns">
        <button className={side === 'in' ? 'on' : ''} onClick={() => setSide('in')}>Comes in{clip.transition ? ' •' : ''}</button>
        <button className={side === 'out' ? 'on' : ''} onClick={() => setSide('out')}>Goes out{clip.trOut ? ' •' : ''}</button>
      </div>
      <div className="hint left">{side === 'in' ? (prev ? 'From the clip before it on this track.' : 'From nothing: the video under it shows through.') : taken ? 'The next clip on this track already has a transition from this one.' : 'To nothing: the video under it shows through.'}</div>
      {!taken && (
        <div className="tr-grid">
          <button className={!cur ? 'on' : ''} onClick={() => dispatch({ type: 'setTransition', id: clip.id, side, transition: null })}>None (cut)</button>
          {transitions.map((t) => (
            <button key={t.name} className={cur && cur.name === t.name ? 'on' : errors[t.name] ? 'bad' : ''} title={errors[t.name] ? 'This file has a shader error:\n' + errors[t.name] : label(t.name)} onClick={() => dispatch({ type: 'setTransition', id: clip.id, side, transition: { name: t.name, duration: (cur && cur.duration) || 0.6 } })}>
              {errors[t.name] && <Icon name="alert" size={12} />}
              {label(t.name)}
            </button>
          ))}
        </div>
      )}
      {cur && !taken && (
        <>
          <FxSlider label="Length (seconds)" value={cur.duration} min={0.1} max={4} step={0.05} onStart={() => dispatch({ type: 'checkpoint' })} onChange={(v) => dispatch({ type: 'setTransitionDuration', id: clip.id, side, duration: v })} />
          {tr[side] && tr[side].d < cur.duration - 0.01 && <div className="hint warn">Limited to {tr[side].d.toFixed(2)}s by the length of the clip.</div>}
          <button className="primary" onClick={show}><Icon name="play" size={12} fill /> Preview transition</button>
        </>
      )}
    </Section>
  )
}
