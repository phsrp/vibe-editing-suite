import { useEffect, useState } from 'react'
import LutPicker from './LutPicker.jsx'
import { onStab, stabState, STAB_DEFAULT } from './stabilize.js'
import { layout, overlayLayout, soleVideoClip, srcAt, tlOf, speedOf, speedAt, rampOf, rampSpeed, rampFromPreset, RAMP_PRESETS, RAMP_MIN, RAMP_MAX, fmtDur, aspectRatio, streamAudioOf, audioClipVol, cleanActive, hasAttached, envAt } from './state.js'
import Icon from './Icon.jsx'
import { PROPS, evalProp, keyAt, KEY_EPS } from './motion.js'
import EaseEditor from './EaseEditor.jsx'
import { FX_SLIDERS, KEY_DEFAULTS, fxValue } from './effects.js'
import { soundSources, speechOnTimeline, duckEnvs } from './timeSavers.js'
import { TEXT_DEFAULTS, TEXT_FONTS, TEXT_ANIMS, TEXT_PRESETS } from './textRender.js'
import { LABELS } from './labels.js'
import { HL_DEFAULTS, HL_MODES } from './textRender.js'
import { isMade, madeKind, madeName } from './made.js'
import { crossfadePair } from './state.js'
import { SavedLooks, SavedTitles, BlendRow, ColourKeys, ShapePanel, CameraPanel, OverlayTransition } from './LookPanels.jsx'

const label = (n) => n.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

// Speed (slow motion / fast forward) and playing a clip backwards.
function SpeedPanel({ clip, dispatch }) {
  const sp = speedOf(clip)
  const pos = Math.round((100 * Math.log(sp / 0.1)) / Math.log(80))
  const set = (v, live) => dispatch({ type: 'setSpeed', id: clip.id, speed: v, live })
  return (
    <Section id="speed" title="Speed and direction" dot={speedOf(clip) !== 1 || !!clip.reverse}>
      <div className="mtop">
        <span className="mlabel">Speed</span>
        <span className="minput speed-in">
          <input type="number" min="0.1" max="8" step="0.05" value={+sp.toFixed(2)} onChange={(e) => e.target.value !== '' && set(+e.target.value)} />
          <span className="unit">×</span>
        </span>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        value={pos}
        onPointerDown={() => dispatch({ type: 'checkpoint' })}
        onChange={(e) => set(0.1 * Math.pow(80, +e.target.value / 100), true)}
      />
      <div className="mtop btnrow">
        {[0.25, 0.5, 1, 2, 4].map((v) => (
          <button key={v} className={'mini wide' + (Math.abs(sp - v) < 0.005 ? ' on' : '')} onClick={() => set(v)}>{v}×</button>
        ))}
      </div>
      <div className="mtop btnrow">
        <button className={'mini wide' + (clip.reverse ? ' on' : '')} onClick={() => dispatch({ type: 'setReverse', id: clip.id, value: !clip.reverse })} title="Play this clip backwards">
          <Icon name="rewind" size={13} /> Reverse
        </button>
      </div>
      <div className="hint left">
        Lasts {fmtDur(clip.dur)} on the timeline. {clip.reverse ? 'A reversed clip takes a moment to prepare for the preview and is silent there; the export has its reversed sound. ' : ''}Speed changes the sound's speed too, and keeps its pitch.
      </div>
    </Section>
  )
}

// Speed ramp: the speed changes during the clip (smooth slow motion that kicks in and out). Points are kept in seconds of
// the file, so trimming or splitting the clip keeps them where they are in the picture.
function RampPanel({ clip, playhead, dispatch }) {
  const ramp = rampOf(clip)
  const set = (r, live) => dispatch({ type: 'setRamp', id: clip.id, ramp: r, live })
  const preset = ramp ? Object.keys(RAMP_PRESETS).find((id) => JSON.stringify(rampFromPreset(clip, id)) === JSON.stringify(ramp)) || 'custom' : ''
  const here = Math.max(clip.in, Math.min(clip.out, srcAt(clip, playhead)))
  // the curve: speed (log scale, 1/8 at the bottom, 8 at the top) along the clip
  const W = 240
  const H = 70
  const y = (v) => H / 2 - (Math.log2(v) / 3) * (H / 2 - 4)
  let path = ''
  if (ramp) for (let i = 0; i <= 60; i++) {
    const s = clip.in + ((clip.out - clip.in) * i) / 60
    path += (i ? 'L' : 'M') + ((W * i) / 60).toFixed(1) + ',' + y(rampSpeed(ramp, s)).toFixed(1)
  }
  const xOf = (s) => (W * (s - clip.in)) / Math.max(1e-6, clip.out - clip.in)
  return (
    <Section id="ramp" title="Speed ramp" defaultOpen={false} dot={!!ramp}>
      {clip.reverse ? (
        <div className="hint left">A reversed clip plays at one speed. Turn Reverse off to use a speed ramp.</div>
      ) : (
        <>
          <div className="mtop">
            <span className="mlabel">Ramp</span>
            <select value={preset} onChange={(e) => set(e.target.value === '' ? null : e.target.value === 'custom' ? ramp : rampFromPreset(clip, e.target.value))}>
              <option value="">None (one speed)</option>
              {Object.entries(RAMP_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
              {preset === 'custom' && <option value="custom">Your own</option>}
            </select>
          </div>
          {ramp && (
            <>
              <svg className="ramp-graph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
                <line x1="0" x2={W} y1={y(1)} y2={y(1)} className="ramp-one" />
                <path d={path} className="ramp-line" />
                {ramp.map((k, i) => <circle key={i} cx={xOf(k.t)} cy={y(k.v)} r="3" className="ramp-pt" />)}
                <line x1={xOf(here)} x2={xOf(here)} y1="0" y2={H} className="ramp-head" />
              </svg>
              <div className="ramp-list">
                {ramp.map((k, i) => (
                  <div key={i} className="ramp-row">
                    <button className="mini" onClick={() => dispatch({ type: 'setPlayhead', t: tlOf(clip, k.t), user: true })} title="Jump to this point">{fmtDur(Math.max(0, tlOf(clip, k.t) - clip.start))}</button>
                    <span className="minput speed-in">
                      <input type="number" min={RAMP_MIN} max={RAMP_MAX} step="0.05" value={+k.v.toFixed(3)} onFocus={() => dispatch({ type: 'checkpoint' })} onChange={(e) => e.target.value !== '' && set(ramp.map((q, j) => (j === i ? { ...q, v: +e.target.value } : q)), true)} />
                      <span className="unit">×</span>
                    </span>
                    <button className="mini" onClick={() => set(ramp.length > 1 ? ramp.filter((_, j) => j !== i) : null)} title="Remove this point"><Icon name="x" size={12} /></button>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="mtop btnrow">
            <button className="mini wide" onClick={() => set([...(ramp || [{ t: clip.in, v: speedOf(clip) }]).filter((k) => Math.abs(k.t - here) > 0.01), { t: here, v: ramp ? rampSpeed(ramp, here) : speedOf(clip) }])} title="Adds a speed point where the playhead is">
              <Icon name="plus" size={12} /> Point at the playhead
            </button>
          </div>
          <div className="hint left">
            {ramp ? `Speed now: ${speedAt(clip, playhead).toFixed(2)}×. The speed changes smoothly from point to point. Slow parts repeat frames, so they look smoothest on footage filmed at a high frame rate.` : 'Pick a ready-made ramp, or add points and give each one a speed.'}
          </div>
        </>
      )}
    </Section>
  )
}

// Stabilise: remove camera shake. A steadied copy is made in the background (it takes a while for long clips).
function StabilizePanel({ clip, media, dispatch }) {
  const [, tick] = useState(0)
  useEffect(() => onStab(() => tick((n) => n + 1)), [])
  const on = !!clip.stab
  const st = stabState(clip, media)
  const strength = clip.stab ? clip.stab.strength ?? STAB_DEFAULT : STAB_DEFAULT
  return (
    <Section id="stab" title="Stabilise" dot={on} defaultOpen={false}>
      <label className="chk" title={clip.reverse ? 'A reversed clip cannot be stabilised' : 'Smooth out camera shake'}>
        <input type="checkbox" disabled={!!clip.reverse} checked={on} onChange={(e) => dispatch({ type: 'setStab', id: clip.id, stab: e.target.checked ? { strength } : null })} />
        Steady the picture (remove camera shake)
      </label>
      {on && (
        <>
          <div className="mtop">
            <span className="mlabel">Smoothness</span>
            <span className="unit">{strength}</span>
          </div>
          <input type="range" min="0" max="100" defaultValue={strength} key={clip.id + ':' + strength} onPointerUp={(e) => dispatch({ type: 'setStab', id: clip.id, stab: { strength: +e.target.value } })} onKeyUp={(e) => dispatch({ type: 'setStab', id: clip.id, stab: { strength: +e.target.value } })} title="Low keeps some natural movement; high makes it look like the camera was on a tripod (and zooms in a bit more)" />
          <div className="hint left">
            {st && st.error ? <span className="warn">It did not work: {st.error}</span> : st && st.ready ? 'Ready. The picture is zoomed in a little so no empty edges show.' : `Steadying… ${Math.round((st && st.pct) || 0)}%. The preview shows the original until it is ready. Changing the smoothness or trimming the clip longer starts it again.`}
          </div>
        </>
      )}
      {clip.reverse && <div className="hint left">Turn off Reverse to stabilise this clip.</div>}
    </Section>
  )
}

// The text of a text clip: what it says, its look and how it appears and disappears.
function TextPanel({ clip, dispatch, noAnim }) {
  const tx = { ...TEXT_DEFAULTS, ...clip.text }
  const set = (patch) => dispatch({ type: 'setText', id: clip.id, patch })
  const live = (patch) => dispatch({ type: 'setText', id: clip.id, patch, live: true })
  const start = () => dispatch({ type: 'checkpoint' })
  return (
    <Section id="text" title="Text">
      <textarea
        className="text-edit"
        rows="3"
        value={tx.content}
        onFocus={start}
        onChange={(e) => live({ content: e.target.value })}
        placeholder="Type your text here"
      />
      <div className="mtop btnrow">
        {TEXT_PRESETS.map((p) => (
          <button key={p.name} className="mini wide" onClick={() => dispatch({ type: 'applyTextPreset', id: clip.id, text: p.text, y: p.y })}>{p.name}</button>
        ))}
      </div>
      <div className="mtop">
        <span className="mlabel">Font</span>
        <select value={tx.font} onChange={(e) => set({ font: e.target.value })}>
          {TEXT_FONTS.map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
          ))}
        </select>
      </div>
      <FxSlider label="Size" value={tx.size} min={2} max={30} step={0.5} onStart={start} onChange={(v) => live({ size: v })} />
      <div className="mtop btnrow">
        <button className={'mini wide' + (tx.bold ? ' on' : '')} onClick={() => set({ bold: !tx.bold })}><b>B</b></button>
        <button className={'mini wide' + (tx.italic ? ' on' : '')} onClick={() => set({ italic: !tx.italic })}><i>I</i></button>
        {['left', 'center', 'right'].map((al) => (
          <button key={al} className={'mini wide' + (tx.align === al ? ' on' : '')} onClick={() => set({ align: al })}>{al}</button>
        ))}
        <input type="color" value={tx.color} onPointerDown={start} onChange={(e) => live({ color: e.target.value })} title="Text colour" />
      </div>
      <label className="chk"><input type="checkbox" checked={!!tx.outline.on} onChange={(e) => set({ outline: { on: e.target.checked } })} />Outline</label>
      {tx.outline.on && (
        <div className="mtop">
          <input type="color" value={tx.outline.color} onPointerDown={start} onChange={(e) => live({ outline: { color: e.target.value } })} />
          <input type="range" min="1" max="20" value={tx.outline.width} onPointerDown={start} onChange={(e) => live({ outline: { width: +e.target.value } })} />
        </div>
      )}
      <label className="chk"><input type="checkbox" checked={!!tx.shadow.on} onChange={(e) => set({ shadow: { on: e.target.checked } })} />Shadow / glow</label>
      {tx.shadow.on && (
        <div className="mtop">
          <input type="color" value={tx.shadow.color} onPointerDown={start} onChange={(e) => live({ shadow: { color: e.target.value } })} />
          <input type="range" min="0" max="40" value={tx.shadow.blur} onPointerDown={start} onChange={(e) => live({ shadow: { blur: +e.target.value } })} />
        </div>
      )}
      <label className="chk"><input type="checkbox" checked={!!tx.bg.on} onChange={(e) => set({ bg: { on: e.target.checked } })} />Background box</label>
      {tx.bg.on && (
        <div className="mtop">
          <input type="color" value={tx.bg.color} onPointerDown={start} onChange={(e) => live({ bg: { color: e.target.value } })} />
          <input type="range" min="0" max="100" value={tx.bg.opacity} onPointerDown={start} onChange={(e) => live({ bg: { opacity: +e.target.value } })} />
        </div>
      )}
      {!noAnim && (
        <>
      <div className="mtop">
        <span className="mlabel">Appears</span>
        <select value={tx.animIn} onChange={(e) => set({ animIn: e.target.value })}>
          {TEXT_ANIMS.map((an) => (
            <option key={an.id} value={an.id}>{an.label}</option>
          ))}
        </select>
      </div>
      <div className="mtop">
        <span className="mlabel">Disappears</span>
        <select value={tx.animOut} onChange={(e) => set({ animOut: e.target.value })}>
          {TEXT_ANIMS.filter((an) => an.id !== 'type').map((an) => (
            <option key={an.id} value={an.id}>{an.label}</option>
          ))}
        </select>
      </div>
      <div className="mtop">
        <span className="mlabel">Word by word</span>
        <select value={tx.hl && tx.hl.on ? tx.hl.mode || 'word' : ''} onChange={(e) => set({ hl: e.target.value ? { ...HL_DEFAULTS, ...(tx.hl || {}), on: true, mode: e.target.value } : { on: false } })} title="Shows which word is being said. Captions know when each word is said; other text spreads its words over the clip.">
          <option value="">Off</option>
          {HL_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        {tx.hl && tx.hl.on && <input type="color" value={tx.hl.color || HL_DEFAULTS.color} onPointerDown={start} onChange={(e) => live({ hl: { color: e.target.value } })} title="The colour of the word being said" />}
      </div>
      {tx.hl && tx.hl.on && clip.caption && (
        <button className="mini wide" onClick={() => dispatch({ type: 'captionStyle', from: clip.id })}>Use this style for all captions</button>
      )}
      <FxSlider label="Animation length (seconds)" value={tx.animDur} min={0.1} max={2} step={0.05} onStart={start} onChange={(v) => live({ animDur: v })} />
        </>
      )}
      <div className="hint left">{noAnim ? "Drag the text on the preview to move it, or use the Transform sliders." : "Drag the text on the preview to move it, or use the Transform sliders. Change how long it lasts by dragging its ends on the timeline."}</div>
    </Section>
  )
}

// A mask shows only part of the clip: a rectangle, an ellipse or a shape you draw around a subject.
function MaskPanel({ clip, dispatch, mode, setMode, still }) {
  const mk = clip.mask
  // the AI model for the smart mask is downloaded once, on request
  const [models, setModels] = useState(null) // {ready, totalBytes}
  const [gpu, setGpu] = useState(null) // the graphics card: {ok, weak, name}; the AI needs one
  const [dl, setDl] = useState(null) // {received, total} while downloading
  const [dlErr, setDlErr] = useState('')
  useEffect(() => {
    window.api.modelsStatus().then(setModels)
    import('./smartMask.js').then((m) => m.gpuInfo()).then(setGpu)
    return window.api.onModelsProgress(setDl)
  }, [])
  const download = async () => {
    setDlErr('')
    setDl({ received: 0, total: models ? models.totalBytes : 1 })
    const r = await window.api.modelsDownload()
    setDl(null)
    setModels(r)
    if (r.error) setDlErr(r.error)
  }
  const info = models // the AI model (downloaded on request)
  const noGpu = gpu !== null && !gpu.ok // no usable graphics card: the AI cannot run
  const ready = !!(info && info.ready) && !noGpu
  const start = () => dispatch({ type: 'checkpoint' })
  const set = (patch, live) => dispatch({ type: 'setMask', id: clip.id, patch, live })
  const shapeBtn = (shape, label) => (
    <button
      className={'mini wide' + (mk && mk.shape === shape ? ' on' : '')}
      onClick={() => {
        set({ shape })
        setMode('mask')
      }}
    >
      {label}
    </button>
  )
  return (
    <Section id="mask" title="Mask" defaultOpen={false} dot={!!clip.mask}>
      <div className="mtop btnrow">
        {shapeBtn('rect', 'Rectangle')}
        {shapeBtn('ellipse', 'Ellipse')}
        <button className={'mini wide' + (mode === 'maskdraw' ? ' on' : '')} onClick={() => setMode(mode === 'maskdraw' ? 'mask' : 'maskdraw')} title="Draw freehand around the subject you want to keep">
          <Icon name="wand" size={13} /> Draw around subject
        </button>
      </div>
      <div className="mtop btnrow">
        <button className={'mini wide' + (mode === 'maskpoly' ? ' on' : '')} onClick={() => setMode(mode === 'maskpoly' ? 'mask' : 'maskpoly')} title="Click to place the points of a shape, then drag the points to adjust it">
          <Icon name="wand" size={13} /> Click points
        </button>
      </div>
      {!isMade(clip) && (
        <div className="mtop btnrow">
          <button
            className={'mini wide' + (mode === 'maskdrawsmart' ? ' on' : '')}
            disabled={!ready}
            onClick={() => setMode(mode === 'maskdrawsmart' ? 'mask' : 'maskdrawsmart')}
            title={ready ? 'Draw a loop around the subject and the AI finds its exact edges on this frame' : noGpu ? 'Needs a graphics card' : 'Download the AI model first (below)'}
          >
            <Icon name="star" size={13} /> Smart select (AI)
          </button>
        </div>
      )}
      {!isMade(clip) && noGpu && (
        <div className="hint warn">{still ? "Smart select needs a graphics card" : "Smart select and tracking need a graphics card"}, and this computer does not seem to have a usable one, so {still ? "it cannot" : "they cannot"} run here. The rectangle, ellipse, draw and click-points masks still work.</div>
      )}
      {!isMade(clip) && !noGpu && gpu && gpu.weak && (
        <div className="hint warn">This computer's graphics ({gpu.name || 'basic integrated graphics'}) look basic. {still ? 'Smart select will run, but slowly.' : 'Smart select and tracking will run, but slowly: tracking can take minutes rather than seconds.'}</div>
      )}
      {!isMade(clip) && !noGpu && !(info && info.ready) && (
        <>
          <div className="hint left">
            {still ? "Smart select uses" : "Smart select and tracking use"} an AI model (about {info ? Math.round(info.totalBytes / 1e6) : 112} MB). It is downloaded once from the internet and then works without it.
          </div>
          {dl ? (
            <>
              <div className="bar"><div className="bar-fill" style={{ width: Math.min(100, (dl.received / Math.max(1, dl.total)) * 100) + '%' }} /></div>
              <div className="hint left">Downloading… {Math.round((dl.received / Math.max(1, dl.total)) * 100)}%</div>
            </>
          ) : (
            <button className="mini wide" disabled={!info} onClick={download}><Icon name="download" size={13} /> Download the AI model</button>
          )}
          {dlErr && <div className="hint warn">{dlErr}</div>}
        </>
      )}
      {mode === 'maskdraw' && <div className="hint left">Draw a loop around the subject on the preview, then let go.</div>}
      {mode === 'maskpoly' && <div className="hint left">Click around the subject to place points. Click the first point, double-click or press Enter to finish. Afterwards drag any point to adjust it, double-click the outline to add a point, right-click a point to remove it.</div>}
      {mode === 'maskdrawsmart' && <div className="hint left">Draw a loose loop around the subject you want. The AI works out its exact edges.{still ? '' : ' When you let go, you can choose to track it through the video.'}</div>}
      {mk && (
        <>
          <FxSlider label="Soft edge" value={mk.feather || 0} min={0} max={100} onStart={start} onChange={(v) => set({ feather: v }, true)} />
          <FxSlider label="Grow / shrink" value={mk.expand || 0} min={-100} max={100} onStart={start} onChange={(v) => set({ expand: v }, true)} />
          <label className="chk"><input type="checkbox" checked={!!mk.invert} onChange={(e) => set({ invert: e.target.checked })} />Invert (keep everything outside)</label>
          <div className="mtop btnrow">
            <button className={'mini wide' + (mode === 'mask' ? ' on' : '')} onClick={() => setMode(mode === 'mask' ? 'transform' : 'mask')}>{mode === 'mask' ? 'Hide mask on preview' : 'Show mask on preview'}</button>
            <button className="mini wide" onClick={() => dispatch({ type: 'clearMask', id: clip.id })}>Remove mask</button>
          </div>
          <div className="hint left">{mk.frames && mk.frames.length ? "This mask is tracked: it has its own outline for every moment. To fix a bad moment, show the mask on the preview, go to that moment, drag its points (double-click the outline to add one, right-click to remove one), then press Re-track from here." : (still ? "Drag inside the mask to move it, drag its points to reshape it." : "Drag inside the mask to move it. To make it follow the subject, draw the mask around it and choose Track.")}</div>
          {!isMade(clip) && (
            <button className="mini wide" onClick={() => dispatch({ type: 'maskCopyAbove', id: clip.id })} title="Makes a copy of this clip on a new track at the top, with the same mask, so the subject shows in front of text on the tracks below">
              <Icon name="layers" size={13} /> Subject in front of text
            </button>
          )}
        </>
      )}
    </Section>
  )
}

// A slider with a name, for the effects
// kf (optional): keyframes of this value: { here: a point is at the playhead, any: it has points, toggle(), clear() }
function FxSlider({ label, value, min, max, step = 1, onChange, onStart, kf }) {
  return (
    <div className="mrow">
      <div className="mtop">
        <span className="mlabel">{label}</span>
        {kf && (
          <span className="kfctl">
            {kf.any && <button className="mini" onClick={kf.clear} title={'Stop animating ' + label + ' (keeps the value it has at the playhead)'}><Icon name="trash" size={11} /></button>}
            <button className={'mini kf-btn' + (kf.here ? ' on' : '')} onClick={kf.toggle} title={kf.here ? 'Remove this keyframe' : 'Add a keyframe here: the value can then change over time'}>
              <Icon name="diamond" size={11} fill={!!kf.here} />
            </button>
          </span>
        )}
      </div>
      <div className="minput">
        <input type="range" min={min} max={max} step={step} value={value} onPointerDown={onStart} onChange={(e) => onChange(+e.target.value)} />
        <input type="number" min={min} max={max} step={step} value={Math.round(value)} onFocus={onStart} onChange={(e) => e.target.value !== '' && onChange(+e.target.value)} />
      </div>
    </div>
  )
}

// Blur, sharpen, vignette, glow and chroma key (green screen). Colour correction has its own tab.
// ts = the second of the clip's file at the playhead (video editor): with it, the effects can have keyframes
function EffectsPanel({ clip, dispatch, onOpenColour, ts = null }) {
  const setLut = (v, live) => dispatch({ type: 'setFx', id: clip.id, patch: { lut: v }, live })
  const fx = clip.fx || {}
  const key = { ...KEY_DEFAULTS, ...(fx.key || {}) }
  const start = () => dispatch({ type: 'checkpoint' })
  const set0 = (patch) => dispatch({ type: 'setFx', id: clip.id, patch, live: true })
  // an animated value: moving the slider changes (or adds) the point at the playhead
  const set = (patch) => {
    const [prop, v] = Object.entries(patch)[0]
    if (ts != null && typeof v === 'number' && clip.fxk && clip.fxk[prop] && clip.fxk[prop].length) dispatch({ type: 'setFxKey', id: clip.id, prop, t: ts, v, live: true })
    else set0(patch)
  }
  const kfOf = (prop) =>
    ts == null
      ? undefined
      : {
          here: !!(clip.fxk && clip.fxk[prop] && clip.fxk[prop].some((k) => Math.abs(k.t - ts) < 1e-3)),
          any: !!(clip.fxk && clip.fxk[prop] && clip.fxk[prop].length),
          toggle: () => dispatch({ type: 'toggleFxKey', id: clip.id, prop, t: ts }),
          clear: () => dispatch({ type: 'clearFxKeys', id: clip.id, prop, t: ts }),
        }
  const valOf = (s) => (ts != null ? fxValue(clip, s.id, ts) : fx[s.id] || 0)
  const any = FX_SLIDERS.some((s) => (fx[s.id] || 0) !== 0) || key.on
  return (
    <Section id="effects" title="Effects" dot={!!(clip.fx && Object.keys(clip.fx).length)}>
      {FX_SLIDERS.map((s) => (
        <FxSlider key={s.id} label={s.label} value={valOf(s)} min={s.min} max={s.max} onStart={start} onChange={(v) => set({ [s.id]: v })} kf={kfOf(s.id)} />
      ))}
      <label className="chk">
        <input type="checkbox" checked={key.on} onChange={(e) => dispatch({ type: 'setFx', id: clip.id, patch: { key: { on: e.target.checked } } })} />
        Chroma key (green screen)
      </label>
      {key.on && (
        <>
          <div className="mtop">
            <span className="mlabel">Colour to remove</span>
            <input type="color" value={key.color} onChange={(e) => set({ key: { color: e.target.value } })} onPointerDown={start} />
          </div>
          <FxSlider label="Strength (how close a colour must be)" value={key.sim} min={0} max={100} onStart={start} onChange={(v) => set({ key: { sim: v } })} />
          <FxSlider label="Soft edge" value={key.smooth} min={0} max={100} onStart={start} onChange={(v) => set({ key: { smooth: v } })} />
          <FxSlider label="Remove colour spill" value={key.spill} min={0} max={100} onStart={start} onChange={(v) => set({ key: { spill: v } })} />
          <div className="hint left">Put another clip on a track below this one to see it through the removed colour.</div>
        </>
      )}
      <div className="mtop"><span className="mlabel">Look (LUT)</span></div>
      <LutPicker value={fx.lut} onChange={(v) => setLut(v)} onStart={start} onLive={(v) => setLut(v, true)} />
      {any && <button className="mini wide" onClick={() => dispatch({ type: 'resetFx', id: clip.id, only: 'effects' })}>Reset effects</button>}
      {onOpenColour && (
        <button className="mini wide" onClick={() => onOpenColour(clip.id)} title="Open the Colour tab for this clip">
          <Icon name="palette" size={13} /> Colour correction…{fx.cc && Object.keys(fx.cc).length ? ' (on)' : ''}
        </button>
      )}
    </Section>
  )
}

// Colour label for the selected clips: a coloured stripe along the top of the clip, to find things at a glance.
function LabelRow({ state, dispatch }) {
  const ids = state.selection.filter((id) => !id.startsWith('sa:'))
  if (!ids.length) return null
  const items = [...state.clips, ...state.overlayClips, ...state.audioClips].filter((c) => ids.includes(c.id))
  const current = items.length && items.every((c) => c.label === items[0].label) ? items[0].label : null
  return (
    <div className="label-row">
      <span className="mlabel">Colour label</span>
      <span className="label-swatches">
        <button className={'swatch none' + (!current ? ' on' : '')} title="No label" onClick={() => dispatch({ type: 'setLabel', ids, color: null })} />
        {Object.entries(LABELS).map(([name, col]) => (
          <button key={name} className={'swatch' + (current === name ? ' on' : '')} style={{ background: col }} title={name} onClick={() => dispatch({ type: 'setLabel', ids, color: name })} />
        ))}
      </span>
    </div>
  )
}

// A section that folds open and closed (a dropdown). Whether it is open is remembered.
// defaultOpen = how it starts before you ever opened or closed it; dot = a small mark: something in here is changed
function Section({ id, title, children, defaultOpen = true, dot = false }) {
  const key = 'vibe.sec.' + id
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(key)
      return v == null ? defaultOpen : v !== '0'
    } catch {
      return defaultOpen
    }
  })
  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(key, open ? '0' : '1')
    } catch {}
  }
  return (
    <div className={'insp-sect' + (open ? ' open' : '')} data-sec={id}>
      <button className="sect-head" onClick={toggle} title={open ? 'Fold this section away' : 'Open this section'}>
        <Icon name="right" size={12} />
        <span>{title}</span>
        {dot && <i className="sect-dot" title="Something is changed in here" />}
      </button>
      {open && <div className="sect-body">{children}</div>}
    </div>
  )
}

// Position / scale / stretch / rotation / opacity with keyframes for one clip, at the current playhead.
// The same things can be dragged on the preview (see TransformOverlay).
function MotionPanel({ clip, playhead, dispatch, mode, setMode, freeMode, setFreeMode, fill }) {
  const ts = srcAt(clip, playhead)
  const inside = playhead >= clip.start - 0.001 && playhead <= clip.start + clip.dur + 0.001
  const seek = (t) => dispatch({ type: 'setPlayhead', t: tlOf(clip, t), user: true })
  // all the motion keyframe times together
  const times = []
  for (const list of Object.values(clip.anim || {})) for (const k of list || []) if (!times.some((x) => Math.abs(x - k.t) < KEY_EPS)) times.push(k.t)
  times.sort((x, y) => x - y)
  const here = times.find((x) => Math.abs(x - ts) < KEY_EPS)
  const prevT = [...times].reverse().find((x) => x < ts - KEY_EPS)
  const nextT = times.find((x) => x > ts + KEY_EPS)
  const firstKey = here != null ? PROPS.map((p) => keyAt(clip.anim && clip.anim[p.id], ts)).find(Boolean) : null
  return (
    <Section id="transform" title="Transform and keyframes">
      {!inside && <div className="hint warn">Move the playhead over this clip to edit it.</div>}
      <div className="mtop btnrow">
        <button className={'mini wide' + (mode === 'transform' ? ' on' : '')} onClick={() => setMode(mode === 'transform' ? 'none' : 'transform')} title="Show the box on the preview: drag inside to move, drag a corner to resize, drag the round handle to rotate">
          {mode === 'transform' ? 'Hide box' : 'Show box on preview'}
        </button>
        <button className={'mini wide' + (freeMode ? ' on' : '')} onClick={() => setFreeMode(!freeMode)} title="Free transform: the corners stretch the picture wider or taller instead of keeping its shape">
          Free transform
        </button>
        <button className={'mini wide' + (mode === 'warp' ? ' on' : '')} onClick={() => setMode(mode === 'warp' ? 'transform' : 'warp')} title="Funny warp: drag the four corners of the picture anywhere to bend it">
          Funny warp
        </button>
      </div>
      {mode === 'warp' ? (
        <WarpControls clip={clip} playhead={playhead} dispatch={dispatch} />
      ) : (
        <>
      {fill && Math.abs(fill - 100) > 0.5 && (
        <div className="mtop btnrow">
          <button className="mini wide" onClick={() => dispatch({ type: 'setProp', id: clip.id, prop: 'scale', value: Math.round(fill * 10) / 10, t: ts })} title="Make the picture big enough to cover the whole frame (the edges are cropped)">Fill the frame</button>
          <button className="mini wide" onClick={() => dispatch({ type: 'setProp', id: clip.id, prop: 'scale', value: 100, t: ts })} title="Show the whole picture inside the frame">Fit in the frame</button>
        </div>
      )}
      <div className="mtop kfall">
        <span className="mlabel">Keyframe</span>
        <span className="kfctl">
          <button className="mini" disabled={prevT == null} onClick={() => seek(prevT)} title="Previous keyframe"><Icon name="left" size={12} /></button>
          <button className={'mini kf-btn' + (here != null ? ' on' : '')} onClick={() => dispatch({ type: 'toggleKeyAll', id: clip.id, t: ts })} title={here != null ? 'Remove the keyframe here' : 'Add a keyframe here (keeps everything as it is now)'}>
            <Icon name="diamond" size={11} fill={here != null} />
          </button>
          <button className="mini" disabled={nextT == null} onClick={() => seek(nextT)} title="Next keyframe"><Icon name="right" size={12} /></button>
        </span>
      </div>
      {here != null ? (
        <EaseEditor
          ease={firstKey ? firstKey.ease : 'easeInOut'}
          bez={firstKey && firstKey.bez}
          onStart={() => dispatch({ type: 'checkpoint' })}
          onChange={(ease, bez, live) => dispatch({ type: 'setEaseAll', id: clip.id, t: ts, ease, bez, live })}
        />
      ) : (
        <div className="hint left">
          {times.length
            ? `${times.length} keyframe${times.length > 1 ? 's' : ''}. Stand on one to change its easing. Changing something at a new moment adds a keyframe there.`
            : 'To animate: add a keyframe, move the playhead, then change the picture (drag it on the preview or use the sliders).'}
        </div>
      )}
      {PROPS.filter((p) => !p.mask || clip.mask).map((p) => {
        const list = (clip.anim && clip.anim[p.id]) || []
        const val = evalProp(clip, p.id, ts)
        const kf = keyAt(list, ts)
        const set = (v) => dispatch({ type: 'setProp', id: clip.id, prop: p.id, value: v, t: ts })
        const shown = Math.round(val * 100) / 100
        return (
          <div className="mrow" key={p.id}>
            <div className="mtop">
              <span className="mlabel">{p.label}</span>
              <span className="kfctl">
                {list.length > 0 && <button className="mini" disabled={!inside} onClick={() => { dispatch({ type: 'checkpoint' }); dispatch({ type: 'setProp', id: clip.id, prop: p.id, value: p.def, t: ts }) }} title={'Back to the original value (' + p.def + p.unit + ') at the playhead. Your other keyframes stay.'}>Reset</button>}
                {list.length > 0 && <button className="mini" onClick={() => dispatch({ type: 'clearProp', id: clip.id, prop: p.id })} title={'Remove all the keyframes of ' + p.label + ' on this clip'}><Icon name="trash" size={11} /></button>}
                <button
                  className={'mini kf-btn' + (kf ? ' on' : '')}
                  onClick={() => dispatch({ type: 'toggleKey', id: clip.id, prop: p.id, t: ts })}
                  title={kf ? 'Remove this keyframe' : 'Add a keyframe for just this property'}
                >
                  <Icon name="diamond" size={11} fill={!!kf} />
                </button>
              </span>
            </div>
            <div className="minput">
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={Math.min(p.max, Math.max(p.min, val))}
                onPointerDown={() => dispatch({ type: 'checkpoint' })}
                onChange={(e) => set(+e.target.value)}
              />
              <input
                type="number"
                step={p.step}
                value={shown}
                onFocus={() => dispatch({ type: 'checkpoint' })}
                onChange={(e) => e.target.value !== '' && set(+e.target.value)}
              />
              <span className="unit">{p.unit}</span>
            </div>
          </div>
        )
      })}
        </>
      )}
    </Section>
  )
}

// Funny warp controls (shown while Funny warp is on): drag the four corners on the preview. One keyframe
// holds the whole shape.
function WarpControls({ clip, playhead, dispatch }) {
  const ts = srcAt(clip, playhead)
  const inside = playhead >= clip.start - 0.001 && playhead <= clip.start + clip.dur + 0.001
  const seek = (t) => dispatch({ type: 'setPlayhead', t: tlOf(clip, t), user: true })
  const keys = (clip.warp && clip.warp.keys) || []
  const kf = keyAt(keys, ts)
  const prev = [...keys].reverse().find((k) => k.t < ts - KEY_EPS)
  const next = keys.find((k) => k.t > ts + KEY_EPS)
  const warped = !!clip.warp && (keys.length > 0 || (clip.warp.fixed || []).some((v) => v !== 0))
  return (
    <>
      {!inside && <div className="hint warn">Move the playhead over this clip to warp it.</div>}
      <div className="mtop kfall">
        <span className="mlabel">Warp keyframe</span>
        <span className="kfctl">
          <button className="mini" disabled={!prev} onClick={() => seek(prev.t)} title="Previous warp keyframe"><Icon name="left" size={12} /></button>
          <button className={'mini kf-btn' + (kf ? ' on' : '')} onClick={() => dispatch({ type: 'warpToggleKey', id: clip.id, t: ts })} title={kf ? 'Remove this warp keyframe' : 'Add a warp keyframe here (keeps the current shape)'}>
            <Icon name="diamond" size={11} fill={!!kf} />
          </button>
          <button className="mini" disabled={!next} onClick={() => seek(next.t)} title="Next warp keyframe"><Icon name="right" size={12} /></button>
        </span>
      </div>
      {kf && (
        <EaseEditor
          ease={kf.ease}
          bez={kf.bez}
          onStart={() => dispatch({ type: 'checkpoint' })}
          onChange={(ease, bez, live) => dispatch({ type: 'warpEase', id: clip.id, t: ts, ease, bez, live })}
        />
      )}
      <div className="hint left">
        {keys.length
          ? `${keys.length} keyframe${keys.length > 1 ? 's' : ''}. Move the playhead and drag a corner to add another, then pick its easing.`
          : 'Drag the four corners on the preview. To animate it: add a keyframe, move the playhead, drag the corners again.'}
      </div>
      {warped && (
        <button className="mini wide" onClick={() => dispatch({ type: 'warpReset', id: clip.id })} title="Remove the warp and its keyframes">Reset warp</button>
      )}
    </>
  )
}
// Volume (0 to 200%) and mute of the selected audio clip(s). Every clip has its own setting, so each one can be
// louder or quieter than the others on its track. (Older projects may still have a lane / track volume: it is shown
// with a button to put it back to 100%.)
// Auto-ducking: this sound (usually music) goes down by itself wherever the other sound has someone talking.
function DuckSection({ state, dispatch, id }) {
  const [amount, setAmount] = useState(14)
  const [listen, setListen] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const all = soundSources(state)
  const me = all.find((x) => x.id === id)
  if (!me) return null
  const rowName = (r) => (r.startsWith('s:') ? (state.streamSettings[+r.slice(2)] || {}).name || `Video audio ${+r.slice(2) + 1}` : (state.audioTracks.find((x) => 'a:' + x.id === r) || {}).name || 'Audio')
  const rows = [...new Set(all.filter((x) => x.row !== me.row).map((x) => x.row))]
  const run = async () => {
    setBusy(true)
    setMsg('')
    try {
      const { speech, voices } = await speechOnTimeline(state, [id], listen ? [listen] : null)
      if (!voices) return setMsg('There is no other sound on the timeline to listen to.')
      const envs = duckEnvs(state, [id], speech, { amountDb: amount })
      const n = envs.length ? envs[0][1].filter((p) => p.v < 1).length / 2 : 0
      dispatch({ type: 'setEnvMany', envs })
      setMsg(n ? `Done: it goes down in ${Math.round(n)} place${Math.round(n) === 1 ? '' : 's'}. You can drag the points on its volume line to adjust.` : 'Nobody talks while this sound plays, so nothing changed.')
    } catch (e) {
      setMsg('Could not listen to the sound: ' + (e.message || e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section id="audioduck" title="Auto-duck under speech" defaultOpen={false}>
      <div className="mtop">
        <span className="mlabel">Listen to</span>
        <select value={listen} onChange={(e) => setListen(e.target.value)}>
          <option value="">All other sound</option>
          {rows.map((r) => <option key={r} value={r}>{rowName(r)}</option>)}
        </select>
      </div>
      <FxSlider label="Go down by (dB)" value={amount} min={4} max={30} onChange={setAmount} />
      <button className="mini wide" disabled={busy} onClick={run} title="Listens for talking and lowers this sound there (replaces its volume line)">
        {busy ? 'Listening…' : 'Duck under speech'}
      </button>
      <div className="hint left">{msg || 'For music under a voice: this sound goes down a little before each sentence and comes back after it. It replaces this clip\'s volume line.'}</div>
    </Section>
  )
}

// part: 'volume' = only the volume, fades and loudness (the Audio tab); 'sound' = only the sound effects (the Sound tab)
function AudioPanel({ state, dispatch, ids: idsProp, embedded, part }) {
  const ids = idsProp || state.selection // (inside a clip's Audio tab: the clip's own sounds)
  const id = ids[0]
  const many = ids.length > 1
  const [target, setTarget] = useState(-14)
  const [busy, setBusy] = useState(false)
  const [loud, setLoud] = useState('')
  let name = ''
  let st = null
  let laneVol = 1
  let resetLane = null
  let source = null // what the loudness button measures: {file, from, to}
  let playSrc = null
  if (id.startsWith('sa:')) {
    const n = +id.split(':')[2]
    const vc = state.clips.find((x) => x.id === id.split(':')[1])
    const vm = vc && state.media.find((m) => m.id === vc.mediaId)
    if (vc && vm && (vm.audioFiles || [])[n]) source = { file: vm.audioFiles[n], from: vc.in, to: vc.out }
    if (vc) {
      st = streamAudioOf(vc, n)
      playSrc = srcAt(vc, state.playhead) // where the playhead is, in seconds of the file
    }
    const lane = state.streamSettings[n] || {}
    name = lane.name || `Video audio ${n + 1}`
    laneVol = lane.volume ?? 1
    resetLane = () => dispatch({ type: 'setStream', n, patch: { volume: 1 } })
  } else {
    const a = state.audioClips.find((x) => x.id === id)
    const tr = a && state.audioTracks.find((x) => x.id === a.trackId)
    const am = a && state.media.find((m) => m.id === a.mediaId)
    const af = a && am ? (a.stream != null ? (am.audioFiles || [])[a.stream] : am.path) : null
    if (af) source = { file: af, from: a.in, to: a.out }
    if (a) {
      st = audioClipVol(a)
      playSrc = a.in + (state.playhead - a.start)
    }
    if (tr) {
      name = tr.name
      laneVol = tr.volume ?? 1
      resetLane = () => dispatch({ type: 'setTrack', id: tr.id, patch: { volume: 1 } })
    }
  }
  if (many) name = `${ids.length} audio clips`
  const patch = (p, live) => dispatch({ type: 'setClipAudio', ids, patch: p, live })
  const note = many ? `Changes the volume of all ${ids.length} selected clips.` : 'This changes only this clip. Other clips on the same track keep their own volume.'
  if (!st) return <div className="hint">Audio selected. Drag it to move it, drag its edges to trim it, or press Delete.</div>
  const pct = Math.round(st.volume * 100)
  // measure how loud the selected clip is and set the volume so it comes out at the target loudness
  const normalise = async () => {
    setBusy(true)
    setLoud('')
    try {
      const r = await window.api.measureLoudness({ ...source, stream: 0 })
      if (r.lufs == null) setLoud('Could not measure this sound (is it silent?).')
      else {
        const factor = Math.pow(10, (target - r.lufs) / 20)
        const v = Math.max(0.05, Math.min(2, factor))
        patch({ volume: v })
        setLoud(`It measured ${r.lufs.toFixed(1)} LUFS. Volume set to ${Math.round(v * 100)}%` + (factor > 2 ? ' (the most the slider allows: it will still be quieter than the target)' : '') + '.')
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {!embedded && <div className="insp-clip">{name}</div>}
      {part !== 'sound' && (
      <Section id="audiovol" title={embedded ? name : 'Volume'} dot={st.mute || Math.abs(st.volume - 1) > 0.005}>
      <div className="mtop">
        <span className="mlabel">Volume</span>
        <button className={'mini wide' + (st.mute ? ' on' : '')} onClick={() => patch({ mute: !st.mute })} title={st.mute ? 'Unmute' : 'Mute'}>
          <Icon name={st.mute ? 'mute' : 'volume'} size={13} /> {st.mute ? 'Muted' : 'Mute'}
        </button>
      </div>
      <div className="minput">
        <input type="range" min="0" max="200" step="1" value={pct} className={pct > 100 ? 'boosted' : ''} onPointerDown={() => dispatch({ type: 'checkpoint' })} onChange={(e) => patch({ volume: +e.target.value / 100 }, true)} />
        <input type="number" min="0" max="200" step="1" value={pct} onFocus={() => dispatch({ type: 'checkpoint' })} onChange={(e) => e.target.value !== '' && patch({ volume: Math.max(0, Math.min(200, +e.target.value)) / 100 }, true)} />
        <span className="unit">%</span>
      </div>
      <div className="mtop">
        <span className="hint left">{pct > 100 ? 'Boosted above the original. Very loud sound can distort.' : '100% is the original volume.'}</span>
        {pct !== 100 && <button className="mini wide" onClick={() => patch({ volume: 1 })}>Reset</button>}
      </div>
      <div className="hint left">{note}</div>
      <div className="mtop">
        <span className="mlabel">Fade in / out</span>
        <span className="minput speed-in">
          <input type="number" min="0" max="30" step="0.1" value={+(st.fadeIn || 0).toFixed(2)} onChange={(e) => patch({ fadeIn: Math.max(0, +e.target.value || 0) })} title="Fade in (seconds)" />
          <span className="unit">s</span>
        </span>
        <span className="minput speed-in">
          <input type="number" min="0" max="30" step="0.1" value={+(st.fadeOut || 0).toFixed(2)} onChange={(e) => patch({ fadeOut: Math.max(0, +e.target.value || 0) })} title="Fade out (seconds)" />
          <span className="unit">s</span>
        </span>
      </div>
      {!many && crossfadePair(state, id) && (
        <button className="mini wide" onClick={() => dispatch({ type: 'crossfadeAudio', id, dur: 1 })} title="The two sounds that follow each other here run over into one another for a second">
          Crossfade with its neighbour
        </button>
      )}
      <div className="mtop btnrow">
        <button className="mini wide" disabled={many || playSrc == null} onClick={() => patch({ env: [...(st.env || []), { t: playSrc, v: envAt(st.env, playSrc) }].sort((p, q) => p.t - q.t) })} title="Adds a point on the volume line at the playhead">
          Add volume keyframe here
        </button>
        <button className="mini wide" disabled={!(st.env && st.env.length)} onClick={() => patch({ env: [] })}>Clear the volume line</button>
      </div>
      <div className="hint left">Select the clip on the timeline: a line shows over its waveform. Click the line to add a point, drag a point up or down, double-click it to remove it. The small squares in the top corners fade the sound in and out.</div>
      {resetLane && Math.abs(laneVol - 1) > 0.005 && (
        <div className="mtop">
          <span className="hint left">This lane also has an older volume setting of {Math.round(laneVol * 100)}%.</span>
          <button className="mini wide" onClick={resetLane}>Set it to 100%</button>
        </div>
      )}
      {source && !many && (
        <>
          <div className="mtop">
            <span className="mlabel">Match loudness to</span>
            <select value={target} onChange={(e) => setTarget(+e.target.value)}>
              <option value={-14}>-14 LUFS (YouTube, Spotify)</option>
              <option value={-16}>-16 LUFS (podcasts, phones)</option>
              <option value={-23}>-23 LUFS (TV, broadcast)</option>
            </select>
          </div>
          <button className="mini wide" disabled={busy} onClick={normalise} title="Measures this clip and sets the volume so it is as loud as the target">
            {busy ? 'Measuring…' : 'Normalise loudness'}
          </button>
          {loud && <div className="hint left">{loud}</div>}
        </>
      )}
      </Section>
      )}
      {part !== 'volume' && (
        <>
      <Section id="audioclean" title="Clean up the sound" defaultOpen={false} dot={cleanActive({ nr: st.clean && st.clean.nr, rumble: st.clean && st.clean.rumble, voice: st.clean && st.clean.voice, gate: st.clean && st.clean.gate })}>
      <FxSlider label="Noise reduction (hiss, fan, hum)" value={(st.clean && st.clean.nr) || 0} min={0} max={100} onStart={() => dispatch({ type: 'checkpoint' })} onChange={(v) => patch({ clean: { nr: v } }, true)} />
      <label className="chk">
        <input type="checkbox" checked={!!(st.clean && st.clean.gate != null)} onChange={(e) => patch({ clean: { gate: e.target.checked ? -45 : null } })} />
        Noise gate: silence everything quieter than a level
      </label>
      {st.clean && st.clean.gate != null && (
        <>
          <FxSlider label="Silence below (dB)" value={st.clean.gate} min={-80} max={-10} onStart={() => dispatch({ type: 'checkpoint' })} onChange={(v) => patch({ clean: { gate: v } }, true)} />
          <div className="hint left">Quiet background noise between words is cut out completely. Too high and the quiet ends of words are cut too: -50 to -35 suits most voices.</div>
        </>
      )}
      <label className="chk">
        <input type="checkbox" checked={!!(st.clean && st.clean.rumble)} onChange={(e) => patch({ clean: { rumble: e.target.checked } })} />
        Cut low rumble (wind, traffic, handling noise)
      </label>
      <div className="mtop">
        <span className="mlabel">Voice</span>
        <select value={(st.clean && st.clean.voice) || ''} onChange={(e) => patch({ clean: { voice: e.target.value } })}>
          <option value="">As recorded</option>
          <option value="clear">Clear voice</option>
          <option value="podcast">Podcast (full and even)</option>
          <option value="warm">Warm</option>
          <option value="phone">Phone call</option>
        </select>
      </div>
      {cleanActive(st.clean) && (
        <>
          <div className="hint left">Heard in the preview after a moment (a cleaned copy is made in the background) and used in the export.</div>
          <button className="mini wide" onClick={() => patch({ clean: { nr: 0, rumble: false, voice: '', gate: null, comp: 0, eq: { low: 0, mid: 0, high: 0 } } })}>Remove all sound effects</button>
        </>
      )}
      </Section>
      <Section id="audioeq" title="Equaliser" defaultOpen={false} dot={!!(st.clean && st.clean.eq && ['low', 'mid', 'high'].some((k) => Math.abs(st.clean.eq[k] || 0) > 0.05))}>
        {[['low', 'Bass (low)'], ['mid', 'Middle'], ['high', 'Treble (high)']].map(([k, name]) => (
          <FxSlider key={k} label={name + ' (dB)'} value={(st.clean && st.clean.eq && st.clean.eq[k]) || 0} min={-12} max={12} step={0.5} onStart={() => dispatch({ type: 'checkpoint' })} onChange={(v) => patch({ clean: { eq: { [k]: v } } }, true)} />
        ))}
        <div className="mtop btnrow">
          {[['Flat', { low: 0, mid: 0, high: 0 }], ['More bass', { low: 6, mid: 0, high: 0 }], ['Clearer', { low: -2, mid: 1, high: 4 }], ['Less boomy', { low: -6, mid: 0, high: 1 }]].map(([name, eq]) => (
            <button key={name} className="mini wide" onClick={() => patch({ clean: { eq } })}>{name}</button>
          ))}
        </div>
      </Section>
      <Section id="audiocomp" title="Compressor" defaultOpen={false} dot={!!(st.clean && st.clean.comp > 0)}>
        <FxSlider label="Amount" value={(st.clean && st.clean.comp) || 0} min={0} max={100} onStart={() => dispatch({ type: 'checkpoint' })} onChange={(v) => patch({ clean: { comp: v } }, true)} />
        <div className="hint left">Brings quiet parts up and holds loud parts back, so a voice stays at one level. 30 to 60 suits speech; more sounds like radio.</div>
      </Section>
      {!many && <DuckSection state={state} dispatch={dispatch} id={id} />}
        </>
      )}
      {!embedded && <div className="hint left">Drag the clip to move it, drag its edges to trim it, or press Delete.</div>}
    </>
  )
}
export default function Inspector({ state, dispatch, transitions, errors, onReload, onOpenFolder, mode, setMode, freeMode, setFreeMode, open = true, setOpen, onOpenColour, onOpenNest }) {
  const lay = layout(state.clips)
  const only = soleVideoClip(state)
  const idx = lay.findIndex((c) => c.id === only)
  const oclip = overlayLayout(state.overlayClips).find((c) => c.id === only)
  const clip = lay[idx] || oclip
  // only sound is selected (several attached streams and / or audio clips): their volume is edited together
  const allAudio = state.selection.length > 1 && state.selection.every((id) => id.startsWith('sa:') || state.audioClips.some((x) => x.id === id))
  const media = clip && state.media.find((m) => m.id === clip.mediaId)
  const cur = clip && clip.transition && clip.transition.name
  // how big (in %) the picture must be to cover the whole frame
  const ratio = aspectRatio(state)
  const pic = media && media.width && media.height ? media.width / media.height : null
  const fillScale = pic ? 100 * Math.max(ratio / pic, pic / ratio) : null

  const preview = () => {
    dispatch({ type: 'setPlayhead', t: Math.max(0, clip.start - 0.7), user: true })
    dispatch({ type: 'setPlaying', value: true })
  }

  // ---- tabs: only the things that belong to the job, one tab at a time (Clip, Look, Text, Audio, Transition)
  const [tabPref, setTabPref] = useState(() => {
    try {
      return localStorage.getItem('vibe.inspTab') || 'clip'
    } catch {
      return 'clip'
    }
  })
  const pickTab = (t) => {
    setTabPref(t)
    try {
      localStorage.setItem('vibe.inspTab', t)
    } catch {}
  }
  // the sound that belongs to this clip: its attached streams, and sound that was detached from it (or from an overlay)
  const audioIds = []
  if (clip && media && media.type === 'video') {
    if (!oclip) (media.audioStreams || []).forEach((_, n) => hasAttached(clip, media, n) && audioIds.push(`sa:${clip.id}:${n}`))
    state.audioClips.forEach((a) => a.origin === clip.id && audioIds.push(a.id))
  }
  const hasSound = !clip && (state.selection.length === 1 || allAudio) && state.selection.every((id) => id.startsWith('sa:') || state.audioClips.some((x) => x.id === id))
  const soundTabs = [
    { id: 'audio', label: 'Audio', icon: 'volume', tip: 'Volume, fades and loudness' },
    { id: 'sound', label: 'Sound', icon: 'sliders', tip: 'Clean up the sound, noise gate, equaliser, compressor and auto-duck' },
  ]
  const tabs = clip
    ? [
        ...(clip.text ? [{ id: 'text', label: 'Text', icon: 'type', tip: 'The words and how they look' }] : []),
        ...(clip.shape ? [{ id: 'shape', label: 'Shape', icon: 'shapes', tip: 'The shape, its colours and how it appears' }] : []),
        ...(clip.cam ? [{ id: 'cams', label: 'Cameras', icon: 'camera', tip: 'Switch between the cameras' }] : []),
        ...(clip.adjust ? [] : [{ id: 'clip', label: 'Clip', icon: 'move', tip: 'Position, size, rotation, warp and speed' }]),
        { id: 'look', label: 'Look', icon: 'wand', tip: 'Effects, colours, saved looks and steadying the picture' },
        { id: 'mask', label: 'Mask', icon: 'mask', tip: 'Show only a part of the clip' },
        ...(audioIds.length ? soundTabs : []),
        ...((!oclip && idx > 0) || (oclip && !clip.adjust) ? [{ id: 'transition', label: 'Transition', icon: 'transition', tip: oclip ? 'How this clip comes in and goes out' : 'How this clip comes in from the previous one' }] : []),
      ]
    : hasSound
      ? soundTabs
      : []
  const tab = tabs.some((t) => t.id === tabPref) ? tabPref : tabs[0] && tabs[0].id

  // with many tabs only the open one shows its name, so they always fit
  const tabBar = tabs.length > 1 && (
    <div className={'insp-tabs' + (tabs.length > 4 ? ' many' : '')} role="tablist">
      {tabs.map((t) => (
        <button key={t.id} data-tab={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} title={t.label + ': ' + t.tip} onClick={() => pickTab(t.id)}>
          <Icon name={t.icon} size={14} />
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <aside className={'inspector' + (open ? '' : ' collapsed')}>
      {!open && (
        <button className="collapse-strip" onClick={() => setOpen(true)} title="Show the inspector">
          <Icon name="left" size={14} />
          <span>Inspector</span>
        </button>
      )}
      <div className="panel-title">
        <span className="title-left">
          <button className="mini" onClick={() => setOpen(false)} title="Hide the inspector"><Icon name="right" size={12} /></button>
          Inspector
        </span>
      </div>
      <div className="insp-body">
        {!clip && <LabelRow state={state} dispatch={dispatch} />}
        {state.selection.length === 0 && (
          <div className="empty-box plain"><Icon name="sliders" size={26} /><span>Select a clip on the timeline to edit it. Drag a box around clips to select several.</span></div>
        )}
        {state.selection.length > 1 && !clip && !allAudio && <div className="hint">{state.selection.length} items selected. Right-click them (or use the Clip menu) to group, nest, copy or delete them.</div>}
        {hasSound && (
          <>
            {tabBar}
            <AudioPanel state={state} dispatch={dispatch} part={tab === 'sound' ? 'sound' : 'volume'} />
          </>
        )}
        {clip && (
          <>
            <div className="insp-clip">{clip.text ? 'Text' : isMade(clip) ? madeName(clip) : media ? media.name : 'Clip'}</div>
            {media && media.nest && onOpenNest && (
              <div className="nest-box">
                <span><Icon name="nest" size={13} /> {(() => { let n = 0; try { const j = JSON.parse(media.nest.json); n = (j.clips || []).length + (j.overlayClips || []).length } catch {} return n === 1 ? 'A nest of 1 clip.' : `A nest of ${n} clips.` })()}</span>
                <button className="mini wide" onClick={() => onOpenNest(media.id)} title="Open what is inside in a tab of its own (or double-click the clip)">Open the nest</button>
              </div>
            )}
            {tabBar}

            {tab === 'clip' && media && media.type === 'image' && (
              <label className="insp-row">
                Show for (seconds)
                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  value={+(clip.out - clip.in).toFixed(2)}
                  onFocus={() => dispatch({ type: 'checkpoint' })}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (v > 0) dispatch({ type: oclip ? 'trimOverlay' : 'trim', id: clip.id, side: 'out', value: clip.in + v })
                  }}
                />
              </label>
            )}

            {tab === 'text' && clip.text && (
              <>
                <TextPanel clip={clip} dispatch={dispatch} />
                <SavedTitles clip={clip} dispatch={dispatch} />
              </>
            )}
            {tab === 'shape' && clip.shape && <ShapePanel clip={clip} dispatch={dispatch} />}
            {tab === 'cams' && clip.cam && <CameraPanel clip={clip} state={state} dispatch={dispatch} />}
            {tab === 'clip' && (
              <>
                <MotionPanel clip={clip} playhead={state.playhead} dispatch={dispatch} mode={mode} setMode={setMode} freeMode={freeMode} setFreeMode={setFreeMode} fill={fillScale} />
                {media && media.type === 'video' && <SpeedPanel clip={clip} dispatch={dispatch} />}
                {media && media.type === 'video' && <RampPanel clip={clip} playhead={state.playhead} dispatch={dispatch} />}
                {oclip && <div className="hint left">Drag this clip along its track to choose when it appears.</div>}
                <LabelRow state={state} dispatch={dispatch} />
              </>
            )}
            {tab === 'look' && (
              <>
                {clip.adjust && <div className="hint left">Everything under this clip on the timeline gets these effects and colours, for as long as it lasts.</div>}
                {oclip && <BlendRow clip={clip} dispatch={dispatch} />}
                <EffectsPanel clip={clip} dispatch={dispatch} onOpenColour={isMade(clip) ? null : onOpenColour} ts={srcAt(clip, state.playhead)} />
                <ColourKeys clip={clip} dispatch={dispatch} ts={srcAt(clip, state.playhead)} />
                <SavedLooks clip={clip} dispatch={dispatch} />
                {media && media.type === 'video' && <StabilizePanel clip={clip} media={media} dispatch={dispatch} />}
                {clip.adjust && <LabelRow state={state} dispatch={dispatch} />}
              </>
            )}
            {tab === 'mask' && <MaskPanel clip={clip} dispatch={dispatch} mode={mode} setMode={setMode} />}
            {(tab === 'audio' || tab === 'sound') && <AudioPanel state={state} dispatch={dispatch} ids={audioIds} embedded part={tab === 'sound' ? 'sound' : 'volume'} />}
            {tab === 'transition' && oclip && <OverlayTransition clip={clip} state={state} dispatch={dispatch} transitions={transitions} errors={errors} />}
            {tab === 'transition' && !oclip && (
            <Section id="transition" title="Transition">
            {idx === 0 ? (
              <div className="hint left">This is the first clip. A transition goes <i>between</i> two clips, so select a later clip.</div>
            ) : (
              <>
                <div className="insp-sub">Into this clip, from the previous one:</div>
                <div className="tr-grid">
                  <button className={!cur ? 'on' : ''} onClick={() => dispatch({ type: 'setTransition', id: clip.id, transition: null })}>
                    None (cut)
                  </button>
                  {transitions.map((t) => (
                    <button
                      key={t.name}
                      className={cur === t.name ? 'on' : errors[t.name] ? 'bad' : ''}
                      title={errors[t.name] ? 'This file has a shader error:\n' + errors[t.name] : label(t.name)}
                      onClick={() =>
                        dispatch({
                          type: 'setTransition',
                          id: clip.id,
                          transition: { name: t.name, duration: (clip.transition && clip.transition.duration) || 1 },
                        })
                      }
                    >
                      {errors[t.name] && <Icon name="alert" size={12} />}
                      {label(t.name)}
                    </button>
                  ))}
                </div>
                {cur && (
                  <>
                    <label className="insp-row">
                      Duration: {clip.transition.duration.toFixed(2)}s
                      <input
                        type="range"
                        min="0.2"
                        max="4"
                        step="0.05"
                        value={clip.transition.duration}
                        onPointerDown={() => dispatch({ type: 'checkpoint' })}
                        onChange={(e) => dispatch({ type: 'setTransitionDuration', id: clip.id, duration: +e.target.value })}
                      />
                    </label>
                    {clip.ov < clip.transition.duration - 0.01 && (
                      <div className="hint warn">Limited to {clip.ov.toFixed(2)}s by the length of the neighbouring clips.</div>
                    )}
                    <button className="primary" onClick={preview}><Icon name="play" size={12} fill /> Preview transition</button>
                  </>
                )}
              </>
            )}
            {/* your own transitions: .glsl files dropped into the transitions folder */}
            <div className="insp-sub">Your own transitions</div>
            <div className="btn-row tr-own">
              <button className="mini" onClick={onOpenFolder} title="Drop new .glsl transition files in here"><Icon name="folder" size={13} /> Transitions folder</button>
              <button className="mini" onClick={onReload} title="Read the folder again after adding or changing a file"><Icon name="refresh" size={13} /> Reload</button>
            </div>
            </Section>
            )}
          </>
        )}
      </div>
    </aside>
  )
}

// the panels the image editor reuses
export { TextPanel, MaskPanel, EffectsPanel, FxSlider, Section }
