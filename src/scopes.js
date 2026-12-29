// Colour scopes: graphs of a picture's brightness and colour, to match shots by numbers instead of by eye.
//  - waveform: for every column of the picture, how bright its pixels are (bottom = black, top = white)
//  - vectorscope: the colours as dots around a circle (further out = more saturated; skin tones sit on one line)
//  - histogram: how many pixels have each brightness, per red / green / blue
// readPicture() takes a small copy of any canvas / video / image; drawScope() paints one graph into a canvas.

const SW = 320 // the size the picture is shrunk to before measuring (plenty for a graph, and fast)
let work = null

export function readPicture(src) {
  const w = src.videoWidth || src.naturalWidth || src.width
  const h = src.videoHeight || src.naturalHeight || src.height
  if (!w || !h) return null
  const sh = Math.max(1, Math.round((SW * h) / w))
  if (!work) work = document.createElement('canvas')
  if (work.width !== SW || work.height !== sh) {
    work.width = SW
    work.height = sh
  }
  const g = work.getContext('2d', { willReadFrequently: true })
  g.clearRect(0, 0, SW, sh)
  g.drawImage(src, 0, 0, SW, sh)
  return g.getImageData(0, 0, SW, sh)
}

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b

// numbers about the picture (also what the AI connection reports): 0..100 scales
export function pictureStats(img) {
  if (!img) return null
  const d = img.data
  let n = 0
  let sl = 0
  let sr = 0
  let sg = 0
  let sb = 0
  let dark = 0
  let bright = 0
  let sat = 0
  let lo = 255
  let hi = 0
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    const y = luma(r, g, b)
    n++
    sl += y
    sr += r
    sg += g
    sb += b
    if (y <= 2) dark++
    if (y >= 253) bright++
    sat += Math.max(r, g, b) - Math.min(r, g, b)
    if (y < lo) lo = y
    if (y > hi) hi = y
  }
  if (!n) return null
  const p = (v) => +((100 * v) / 255).toFixed(1)
  return {
    brightness: p(sl / n),
    darkest: p(lo),
    brightest: p(hi),
    crushedBlacks: +((100 * dark) / n).toFixed(1), // % of pixels that are pure black
    clippedWhites: +((100 * bright) / n).toFixed(1), // % that are pure white
    saturation: p(sat / n),
    red: p(sr / n),
    green: p(sg / n),
    blue: p(sb / n),
  }
}

// one graph into canvas cv; kind = 'waveform' | 'vectorscope' | 'histogram'
export function drawScope(cv, kind, img) {
  const W = cv.width
  const H = cv.height
  const g = cv.getContext('2d')
  g.fillStyle = '#0d0c14'
  g.fillRect(0, 0, W, H)
  if (!img) return
  const d = img.data
  const iw = img.width
  const ih = img.height
  if (kind === 'waveform') {
    const out = g.createImageData(W, H)
    const o = out.data
    for (let k = 0; k < o.length; k += 4) {
      o[k] = 13
      o[k + 1] = 12
      o[k + 2] = 20
      o[k + 3] = 255
    }
    const add = (x, y, r, gg, b) => {
      const k = (y * W + x) * 4
      o[k] = Math.min(255, o[k] + r)
      o[k + 1] = Math.min(255, o[k + 1] + gg)
      o[k + 2] = Math.min(255, o[k + 2] + b)
    }
    for (let y = 0; y < ih; y++) {
      for (let x = 0; x < iw; x++) {
        const i = (y * iw + x) * 4
        if (d[i + 3] < 8) continue
        const px = Math.floor((x * W) / iw)
        const py = H - 1 - Math.round((luma(d[i], d[i + 1], d[i + 2]) / 255) * (H - 1))
        add(px, py, 18, 34, 26)
      }
    }
    g.putImageData(out, 0, 0)
    guides(g, W, H, [0, 25, 50, 75, 100])
  } else if (kind === 'histogram') {
    const bins = [new Float32Array(256), new Float32Array(256), new Float32Array(256)]
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue
      bins[0][d[i]]++
      bins[1][d[i + 1]]++
      bins[2][d[i + 2]]++
    }
    let max = 1
    for (const b of bins) for (let v = 1; v < 255; v++) max = Math.max(max, b[v])
    g.globalCompositeOperation = 'lighter'
    const cols = ['rgba(235,111,146,.75)', 'rgba(156,207,216,.75)', 'rgba(110,140,240,.75)']
    bins.forEach((b, c) => {
      g.fillStyle = cols[c]
      g.beginPath()
      g.moveTo(0, H)
      for (let v = 0; v < 256; v++) g.lineTo((v / 255) * W, H - Math.min(1, b[v] / max) * (H - 4))
      g.lineTo(W, H)
      g.closePath()
      g.fill()
    })
    g.globalCompositeOperation = 'source-over'
  } else {
    // vectorscope: Cb across, Cr up, a circle for the edge of what TV colours allow
    const cx = W / 2
    const cy = H / 2
    const R = Math.min(W, H) / 2 - 6
    const out = g.getImageData(0, 0, W, H)
    const o = out.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue
      const r = d[i] / 255
      const gg = d[i + 1] / 255
      const b = d[i + 2] / 255
      const y = 0.2126 * r + 0.7152 * gg + 0.0722 * b
      const cb = (b - y) / 1.8556
      const cr = (r - y) / 1.5748
      const px = Math.round(cx + cb * 2 * R)
      const py = Math.round(cy - cr * 2 * R)
      if (px < 0 || py < 0 || px >= W || py >= H) continue
      const k = (py * W + px) * 4
      o[k] = Math.min(255, o[k] + 20 + d[i] * 0.15)
      o[k + 1] = Math.min(255, o[k + 1] + 20 + d[i + 1] * 0.15)
      o[k + 2] = Math.min(255, o[k + 2] + 20 + d[i + 2] * 0.15)
    }
    g.putImageData(out, 0, 0)
    g.strokeStyle = 'rgba(224,222,244,.22)'
    g.beginPath()
    g.arc(cx, cy, R, 0, Math.PI * 2)
    g.moveTo(cx - R, cy)
    g.lineTo(cx + R, cy)
    g.moveTo(cx, cy - R)
    g.lineTo(cx, cy + R)
    g.stroke()
    // the skin tone line (about 123 degrees in this layout)
    const a = (-123 * Math.PI) / 180
    g.strokeStyle = 'rgba(246,193,119,.5)'
    g.beginPath()
    g.moveTo(cx, cy)
    g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R)
    g.stroke()
  }
}

function guides(g, W, H, marks) {
  g.strokeStyle = 'rgba(224,222,244,.14)'
  g.fillStyle = 'rgba(224,222,244,.45)'
  g.font = '9px sans-serif'
  for (const m of marks) {
    const y = Math.round(H - 1 - (m / 100) * (H - 1)) + 0.5
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(W, y)
    g.stroke()
    g.fillText(String(m), 2, Math.max(9, y - 2))
  }
}
