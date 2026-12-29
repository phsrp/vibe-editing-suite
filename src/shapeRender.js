// Shapes and stickers for the video editor: arrows, boxes, rings, progress bars, ticks, hearts... A shape clip
// ({mediaId: null, shape: {...}}) lives on a video track like a text clip: its picture is drawn here onto a transparent canvas
// the size of the frame, so it moves, scales, fades, can be masked and animated like any other clip.

export const SHAPE_KINDS = [
  { id: 'rect', label: 'Box' },
  { id: 'ellipse', label: 'Circle' },
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'arrow2', label: 'Double arrow' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'star', label: 'Star' },
  { id: 'heart', label: 'Heart' },
  { id: 'bubble', label: 'Speech bubble' },
  { id: 'burst', label: 'Burst' },
  { id: 'tick', label: 'Tick' },
  { id: 'cross', label: 'Cross' },
  { id: 'bar', label: 'Progress bar' },
  { id: 'ring', label: 'Countdown ring' },
]
// lines have no inside to fill
export const isLineKind = (k) => k === 'line' || k === 'arrow' || k === 'arrow2' || k === 'tick' || k === 'cross'
export const isProgressKind = (k) => k === 'bar' || k === 'ring'

export const SHAPE_ANIMS = [
  { id: 'none', label: 'None' },
  { id: 'fade', label: 'Fade' },
  { id: 'pop', label: 'Pop' },
  { id: 'draw', label: 'Draw / grow' },
]

// w, h, stroke width and corner radius are in % of the frame height, so a shape looks the same at every resolution
export const SHAPE_DEFAULTS = {
  kind: 'rect',
  w: 50,
  h: 30,
  fill: { on: true, color: '#c4a7e7', opacity: 100 },
  stroke: { on: false, color: '#ffffff', width: 1 },
  radius: 0,
  shadow: { on: false, color: '#000000', blur: 10 },
  label: '', // words inside the shape
  labelColor: '#191724',
  labelSize: 5,
  from: 0, // progress bar / ring: how full it is at the start and the end of the clip (%)
  to: 100,
  back: '#26233a', // progress bar / ring: the part that is not filled
  showTime: false, // countdown ring: the seconds that are left, in the middle
  animIn: 'none',
  animOut: 'none',
  animDur: 0.4,
}

const line = (color, width) => ({ fill: { on: false }, stroke: { on: true, color, width } })
// ready-made shapes and stickers: y = where it sits (% of the frame, like the Position Y slider)
export const SHAPE_PRESETS = [
  { id: 'arrow', label: 'Arrow', shape: { kind: 'arrow', w: 40, h: 14, ...line('#eb6f92', 3), animIn: 'draw' } },
  { id: 'outline', label: 'Outline box', shape: { kind: 'rect', w: 50, h: 30, radius: 2, ...line('#eb6f92', 1), animIn: 'draw' } },
  { id: 'circle', label: 'Circle around', shape: { kind: 'ellipse', w: 36, h: 36, ...line('#f6c177', 1.2), animIn: 'draw' } },
  { id: 'highlight', label: 'Highlighter', shape: { kind: 'rect', w: 60, h: 9, fill: { on: true, color: '#f6e05e', opacity: 45 }, animIn: 'draw' } },
  { id: 'underline', label: 'Underline', shape: { kind: 'line', w: 60, h: 2, ...line('#9ccfd8', 1.4), animIn: 'draw' } },
  { id: 'box', label: 'Box', shape: { kind: 'rect', w: 50, h: 30, radius: 2 } },
  { id: 'dot', label: 'Circle', shape: { kind: 'ellipse', w: 30, h: 30 } },
  { id: 'bubble', label: 'Speech bubble', shape: { kind: 'bubble', w: 52, h: 26, radius: 5, fill: { on: true, color: '#ffffff' }, label: 'Hello!', animIn: 'pop' } },
  { id: 'subscribe', label: 'Subscribe button', shape: { kind: 'rect', w: 44, h: 12, radius: 6, fill: { on: true, color: '#e0245e' }, label: 'SUBSCRIBE', labelColor: '#ffffff', labelSize: 5, animIn: 'pop', animOut: 'pop' }, y: 32 },
  { id: 'tick', label: 'Tick', shape: { kind: 'tick', w: 24, h: 20, ...line('#5fd38d', 4), animIn: 'draw' } },
  { id: 'cross', label: 'Cross', shape: { kind: 'cross', w: 20, h: 20, ...line('#eb6f92', 4), animIn: 'draw' } },
  { id: 'star', label: 'Star', shape: { kind: 'star', w: 26, h: 26, fill: { on: true, color: '#f6c177' }, animIn: 'pop' } },
  { id: 'heart', label: 'Heart', shape: { kind: 'heart', w: 26, h: 24, fill: { on: true, color: '#eb6f92' }, animIn: 'pop' } },
  { id: 'burst', label: 'Burst (WOW)', shape: { kind: 'burst', w: 40, h: 34, fill: { on: true, color: '#f6c177' }, label: 'WOW!', labelSize: 8, animIn: 'pop' } },
  { id: 'bar', label: 'Progress bar', shape: { kind: 'bar', w: 150, h: 2.4, radius: 1.2, fill: { on: true, color: '#eb6f92' } }, y: 46 },
  { id: 'countdown', label: 'Countdown', shape: { kind: 'ring', w: 34, h: 34, fill: { on: true, color: '#9ccfd8' }, stroke: { on: true, color: '#9ccfd8', width: 3 }, from: 100, to: 0, showTime: true, labelColor: '#ffffff', labelSize: 14 } },
]

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const easeOutBack = (u) => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2)
const easeOut = (u) => 1 - Math.pow(1 - u, 3)

// the full settings of a shape clip's shape
export function fullShape(shape) {
  const out = { ...SHAPE_DEFAULTS, ...shape }
  for (const k of ['fill', 'stroke', 'shadow']) out[k] = { ...SHAPE_DEFAULTS[k], ...((shape && shape[k]) || {}) }
  return out
}

// closed outlines, centred on 0,0
function outline(ctx, kind, w, h, r) {
  const x = -w / 2
  const y = -h / 2
  ctx.beginPath()
  if (kind === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, -Math.PI / 2, Math.PI * 1.5)
  else if (kind === 'triangle') {
    ctx.moveTo(0, y)
    ctx.lineTo(x + w, y + h)
    ctx.lineTo(x, y + h)
    ctx.closePath()
  } else if (kind === 'star' || kind === 'burst') {
    const n = kind === 'star' ? 5 : 14
    const inner = kind === 'star' ? 0.42 : 0.74
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n - Math.PI / 2
      const k = i % 2 ? inner : 1
      ctx[i ? 'lineTo' : 'moveTo']((Math.cos(a) * w * k) / 2, (Math.sin(a) * h * k) / 2)
    }
    ctx.closePath()
  } else if (kind === 'heart') {
    ctx.moveTo(0, y + h)
    ctx.bezierCurveTo(x - w * 0.12, y + h * 0.42, x + w * 0.08, y - h * 0.12, 0, y + h * 0.24)
    ctx.bezierCurveTo(x + w * 0.92, y - h * 0.12, x + w * 1.12, y + h * 0.42, 0, y + h)
    ctx.closePath()
  } else if (kind === 'bubble') {
    // a rounded box with a tail at the bottom left
    const bh = h * 0.8
    const rr = Math.min(r, w / 2, bh / 2)
    ctx.moveTo(x + rr, y)
    ctx.arcTo(x + w, y, x + w, y + bh, rr)
    ctx.arcTo(x + w, y + bh, x, y + bh, rr)
    ctx.lineTo(x + w * 0.38, y + bh)
    ctx.lineTo(x + w * 0.2, y + h)
    ctx.lineTo(x + w * 0.22, y + bh)
    ctx.arcTo(x, y + bh, x, y, rr)
    ctx.arcTo(x, y, x + w, y, rr)
    ctx.closePath()
  } else ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)))
}

// open lines, drawn up to the part u (0..1) of their length
function strokes(kind, w, h) {
  const x = w / 2
  const y = h / 2
  if (kind === 'line') return [[[-x, 0], [x, 0]]]
  if (kind === 'tick') return [[[-x, 0], [-x * 0.3, y], [x, -y]]]
  if (kind === 'cross') return [[[-x, -y], [x, y]], [[x, -y], [-x, y]]]
  return []
}
function polyline(ctx, pts, u) {
  let total = 0
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  let left = total * u
  ctx.beginPath()
  ctx.moveTo(...pts[0])
  for (let i = 1; i < pts.length && left > 0; i++) {
    const [ax, ay] = pts[i - 1]
    const [bx, by] = pts[i]
    const l = Math.hypot(bx - ax, by - ay)
    const k = Math.min(1, left / Math.max(1e-6, l))
    ctx.lineTo(ax + (bx - ax) * k, ay + (by - ay) * k)
    left -= l
  }
  ctx.stroke()
}

// Draw a shape clip onto cv (which is cleared first). t = seconds since the clip started, dur = its length.
export function drawShape(cv, shape, t, dur) {
  const W = cv.width
  const H = cv.height
  const ctx = cv.getContext('2d')
  ctx.clearRect(0, 0, W, H)
  const s = fullShape(shape)
  const px = H / 100
  const w = Math.max(0.1, s.w) * px
  const h = Math.max(0.1, s.h) * px
  const ad = Math.max(0.05, s.animDur)
  const ai = clamp01(t / ad)
  const ao = clamp01((dur - t) / ad)
  let alpha = 1
  let scale = 1
  let u = 1 // how much of it is drawn
  if (s.animIn === 'fade') alpha *= ai
  else if (s.animIn === 'pop') {
    alpha *= clamp01(ai * 2)
    scale *= ai >= 1 ? 1 : Math.max(0.01, easeOutBack(ai))
  } else if (s.animIn === 'draw') u = easeOut(ai)
  if (s.animOut === 'fade') alpha *= ao
  else if (s.animOut === 'pop') {
    alpha *= clamp01(ao * 2)
    scale *= Math.max(0.01, ao)
  } else if (s.animOut === 'draw') u = Math.min(u, easeOut(ao))
  if (alpha <= 0.001 || u <= 0.001) return

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(W / 2, H / 2)
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (s.shadow.on) {
    ctx.shadowColor = s.shadow.color
    ctx.shadowBlur = s.shadow.blur * px * 0.3
    ctx.shadowOffsetY = px * 0.4
  }
  const lw = Math.max(0.1, s.stroke.width) * px
  const r = s.radius * px
  const full = clamp01((s.from + (s.to - s.from) * clamp01(t / Math.max(1e-6, dur))) / 100)

  if (s.kind === 'bar') {
    ctx.fillStyle = s.back
    outline(ctx, 'rect', w, h, r)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    if (full > 0) {
      ctx.save()
      outline(ctx, 'rect', w, h, r)
      ctx.clip()
      ctx.fillStyle = s.fill.color
      ctx.fillRect(-w / 2, -h / 2, w * full, h)
      ctx.restore()
    }
    if (s.stroke.on) {
      ctx.strokeStyle = s.stroke.color
      ctx.lineWidth = lw
      outline(ctx, 'rect', w, h, r)
      ctx.stroke()
    }
  } else if (s.kind === 'ring') {
    ctx.lineWidth = lw
    ctx.lineCap = 'butt'
    ctx.strokeStyle = s.back
    ctx.beginPath()
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.shadowColor = 'transparent'
    if (full > 0) {
      ctx.strokeStyle = s.fill.color
      ctx.beginPath()
      ctx.ellipse(0, 0, w / 2, h / 2, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * full)
      ctx.stroke()
    }
  } else if (s.kind === 'arrow' || s.kind === 'arrow2') {
    const head = Math.min(w * 0.5, Math.max(h * 0.8, lw * 2.6))
    const end = -w / 2 + w * u
    ctx.strokeStyle = s.stroke.color
    ctx.fillStyle = s.stroke.color
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.moveTo(-w / 2 + (s.kind === 'arrow2' ? head * 0.6 : 0), 0)
    ctx.lineTo(Math.max(-w / 2, end - head * 0.6), 0)
    ctx.stroke()
    const tip = (x, dir) => {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x - dir * head, -h / 2)
      ctx.lineTo(x - dir * head * 0.75, 0)
      ctx.lineTo(x - dir * head, h / 2)
      ctx.closePath()
      ctx.fill()
    }
    tip(end, 1)
    if (s.kind === 'arrow2') tip(-w / 2, -1)
  } else if (isLineKind(s.kind)) {
    ctx.strokeStyle = s.stroke.color
    ctx.lineWidth = lw
    const parts = strokes(s.kind, w, h)
    parts.forEach((p, i) => {
      const v = clamp01(u * parts.length - i)
      if (v > 0) polyline(ctx, p, v)
    })
  } else {
    if (s.fill.on) {
      ctx.save()
      ctx.globalAlpha = alpha * (s.fill.opacity / 100)
      ctx.fillStyle = s.fill.color
      if (u < 1) {
        // it grows from left to right
        ctx.beginPath()
        ctx.rect(-w, -h * 2, w * 0.5 + w * u, h * 4)
        ctx.clip()
      }
      outline(ctx, s.kind, w, h, r)
      ctx.fill()
      ctx.restore()
      ctx.shadowColor = 'transparent'
    }
    if (s.stroke.on) {
      ctx.strokeStyle = s.stroke.color
      ctx.lineWidth = lw
      if (u < 1) {
        const len = 2.2 * (w + h)
        ctx.setLineDash([len * u, len * 2])
        ctx.lineCap = 'butt'
      }
      outline(ctx, s.kind, w, h, r)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
  const words = s.kind === 'ring' && s.showTime ? String(Math.max(0, Math.ceil(dur - t - 1e-6))) : s.label
  if (words) {
    ctx.shadowColor = 'transparent'
    ctx.globalAlpha = alpha * clamp01(u * 2 - 1 + (u >= 1 ? 1 : 0))
    ctx.fillStyle = s.labelColor
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 ${s.labelSize * px}px "Montserrat Variable", "Montserrat", sans-serif`
    const lines = String(words).split('\n')
    const lh = s.labelSize * px * 1.2
    const cy = s.kind === 'bubble' ? -h * 0.1 : 0
    lines.forEach((l, i) => ctx.fillText(l, 0, cy + (i - (lines.length - 1) / 2) * lh + s.labelSize * px * 0.04))
  }
  ctx.restore()
}
