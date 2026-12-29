// Listening to and looking at media files, for the time-savers:
//  - speechTimes: when there is sound (talking) in a stretch of audio (for auto-ducking the music under it)
//  - sceneCuts:   where a recording cuts from one shot to the next (to split it there)
//  - beatTimes:   where the beats of a song are (markers, so cuts can land on the music)
// Everything runs FFmpeg; the beat finder does its own maths on the decoded sound.

const { execFile, spawn } = require('child_process')

let ffmpegPath = null
function init(opts) {
  ffmpegPath = opts.ffmpegPath
}

// stretches with sound louder than thresholdDb (merged when the pause between them is short), in seconds from `from`
function speechTimes({ file, stream, from, to, thresholdDb = -32, minPause = 0.35 }) {
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-nostats', '-ss', String(Math.max(0, from || 0))]
    if (to > from) args.push('-t', String(to - from))
    args.push('-i', file, '-map', `0:a:${stream || 0}`, '-af', `aformat=channel_layouts=mono,silencedetect=n=${thresholdDb}dB:d=${minPause}`, '-f', 'null', '-')
    execFile(ffmpegPath, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (_err, _out, text) => {
      const len = to > from ? to - from : Infinity
      const silences = []
      let open = null
      for (const line of String(text || '').split(/\r?\n/)) {
        let m = /silence_start: (-?[\d.]+)/.exec(line)
        if (m) open = Math.max(0, +m[1])
        m = /silence_end: (-?[\d.]+)/.exec(line)
        if (m) {
          silences.push([open == null ? 0 : open, +m[1]])
          open = null
        }
      }
      if (open != null) silences.push([open, len])
      // sound = what is between the silences
      const out = []
      let t = 0
      for (const [a, b] of silences) {
        if (a - t > 0.08) out.push([t, a])
        t = Math.max(t, b)
      }
      if (Number.isFinite(len) && len - t > 0.08) out.push([t, len])
      else if (!Number.isFinite(len) && !silences.length) out.push([0, 1e9]) // never silent
      resolve(out.map(([a, b]) => [+a.toFixed(3), +Math.min(b, len).toFixed(3)]))
    })
  })
}

// shot changes: times (seconds from `from`) where the picture changes a lot from one frame to the next
function sceneCuts({ file, from, to, sensitivity = 50 }) {
  // sensitivity 0..100: higher finds more (smaller) changes. FFmpeg's scene score 0..1: 0.5 at 0, 0.15 at 100
  const th = (0.5 - (Math.max(0, Math.min(100, sensitivity)) / 100) * 0.35).toFixed(3)
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-nostats', '-ss', String(Math.max(0, from || 0))]
    if (to > from) args.push('-t', String(to - from))
    args.push('-i', file, '-an', '-sn', '-vf', `scale=240:-2,select='gt(scene\\,${th})',showinfo`, '-f', 'null', '-')
    execFile(ffmpegPath, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (_err, _out, text) => {
      const times = []
      for (const m of String(text || '').matchAll(/pts_time:\s*(-?[\d.]+)/g)) {
        const t = +m[1]
        // two cuts closer than half a second are one cut (flashes, fades)
        if (t > 0.2 && (!times.length || t - times[times.length - 1] > 0.5)) times.push(+t.toFixed(3))
      }
      resolve(times)
    })
  })
}

// Beats: the sound is decoded to 11 kHz mono, an "onset" curve is made (how much louder each 11.6 ms step is than the
// one before, per frequency band), the tempo is the repeat that curve likes best (autocorrelation, 70..180 BPM),
// and the beats are the strongest grid of that tempo (dynamic programming, like Ellis' beat tracker, simplified).
function beatTimes({ file, stream, from, to }) {
  return new Promise((resolve, reject) => {
    const SR = 11025
    const args = ['-hide_banner', '-v', 'error', '-ss', String(Math.max(0, from || 0))]
    if (to > from) args.push('-t', String(Math.min(to - from, 1800)))
    args.push('-i', file, '-map', `0:a:${stream || 0}`, '-ac', '1', '-ar', String(SR), '-f', 'f32le', 'pipe:1')
    const p = spawn(ffmpegPath, args, { windowsHide: true })
    const parts = []
    p.stdout.on('data', (d) => parts.push(d))
    p.on('error', reject)
    p.on('close', () => {
      const buf = Buffer.concat(parts)
      const x = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4))
      resolve(findBeats(x, SR))
    })
  })
}

function findBeats(x, SR) {
  const HOP = 128
  const WIN = 512
  const n = Math.floor((x.length - WIN) / HOP)
  if (n < 100) return { bpm: null, beats: [] }
  // a cheap 3-band split (low / mid / high) with one-pole filters, energy per hop
  const bands = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  let lp = 0
  let lp2 = 0
  const aL = Math.exp((-2 * Math.PI * 200) / SR)
  const aM = Math.exp((-2 * Math.PI * 2000) / SR)
  let i0 = 0
  for (let f = 0; f < n; f++) {
    let e0 = 0
    let e1 = 0
    let e2 = 0
    for (let k = 0; k < HOP; k++, i0++) {
      const v = x[i0] || 0
      lp = aL * lp + (1 - aL) * v
      lp2 = aM * lp2 + (1 - aM) * v
      e0 += lp * lp
      e1 += (lp2 - lp) * (lp2 - lp)
      e2 += (v - lp2) * (v - lp2)
    }
    bands[0][f] = Math.log1p(1000 * e0)
    bands[1][f] = Math.log1p(1000 * e1)
    bands[2][f] = Math.log1p(1000 * e2)
  }
  const on = new Float32Array(n)
  for (let f = 1; f < n; f++) for (const b of bands) on[f] += Math.max(0, b[f] - b[f - 1])
  // take away the slow trend and normalise
  const smooth = new Float32Array(n)
  const R = 16
  let acc = 0
  for (let f = 0; f < n; f++) {
    acc += on[f] - (f > 2 * R ? on[f - 2 * R - 1] : 0)
    smooth[Math.max(0, f - R)] = acc / Math.min(f + 1, 2 * R + 1)
  }
  let sd = 0
  for (let f = 0; f < n; f++) {
    on[f] = Math.max(0, on[f] - smooth[f])
    sd += on[f] * on[f]
  }
  sd = Math.sqrt(sd / n) || 1
  for (let f = 0; f < n; f++) on[f] /= sd
  // tempo: autocorrelation over lags of 70..180 BPM, weighted towards 120
  const fps = SR / HOP
  let best = 0
  let bestLag = 0
  for (let lag = Math.floor((fps * 60) / 180); lag <= Math.ceil((fps * 60) / 70); lag++) {
    let s = 0
    for (let f = lag; f < n; f++) s += on[f] * on[f - lag]
    const bpm = (60 * fps) / lag
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2))
    s = (s / (n - lag)) * w
    if (s > best) {
      best = s
      bestLag = lag
    }
  }
  if (!bestLag) return { bpm: null, beats: [] }
  // beats: dynamic programming, each beat about one period after the last
  const score = new Float32Array(n)
  const back = new Int32Array(n).fill(-1)
  const T = bestLag
  for (let f = 0; f < n; f++) {
    let bv = 0
    let bi = -1
    for (let p = f - Math.round(2 * T); p <= f - Math.round(T / 2); p++) {
      if (p < 0) continue
      const pen = -100 * Math.pow(Math.log((f - p) / T), 2)
      const v = score[p] + pen
      if (v > bv || bi < 0) {
        bv = v
        bi = p
      }
    }
    score[f] = on[f] + Math.max(0, bv)
    back[f] = bv > 0 ? bi : -1
  }
  let f = 0
  for (let k = n - Math.round(T); k < n; k++) if (k >= 0 && score[k] > score[f]) f = k
  const beats = []
  while (f >= 0) {
    beats.push(+((f * HOP + WIN / 2) / SR).toFixed(3))
    f = back[f]
  }
  beats.reverse()
  return { bpm: +((60 * fps) / T).toFixed(1), beats }
}

// Two recordings of the same moment (cameras): how much later does b start than a? Returns {offset (second x of b = second
// x + offset of a), sure 0..1}. First roughly on the loudness changes (20 per second), then exactly on the sound itself.
const SYNC_SR = 8000
function decodeMono(file, seconds) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-t', String(seconds), '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(SYNC_SR), '-f', 'f32le', 'pipe:1'], { windowsHide: true })
    const parts = []
    p.stdout.on('data', (d) => parts.push(d))
    p.on('error', reject)
    p.on('close', () => {
      const buf = Buffer.concat(parts)
      resolve(new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.length & ~3))))
    })
  })
}
function onsets(x, hop) {
  const n = Math.floor(x.length / hop)
  const e = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let k = i * hop; k < (i + 1) * hop; k++) s += x[k] * x[k]
    e[i] = Math.log10(1e-7 + s / hop)
  }
  const d = new Float32Array(n)
  for (let i = 1; i < n; i++) d[i] = e[i] - e[i - 1]
  return d
}
// how alike a and b are when b starts `lag` steps later: -1..1
function alike(a, b, lag, step = 1, from = 0, to = Infinity) {
  let ab = 0
  let aa = 0
  let bb = 0
  const i1 = Math.min(b.length, a.length - lag, to)
  for (let i = Math.max(0, -lag, from); i < i1; i += step) {
    const p = a[i + lag]
    const q = b[i]
    ab += p * q
    aa += p * p
    bb += q * q
  }
  return ab / (Math.sqrt(aa * bb) || 1)
}
async function syncOffset({ a, b }) {
  const [x, y] = await Promise.all([decodeMono(a, 900), decodeMono(b, 900)])
  if (x.length < SYNC_SR || y.length < SYNC_SR) return { offset: 0, sure: 0 }
  const HOP = SYNC_SR / 20
  const ex = onsets(x, HOP)
  const ey = onsets(y, HOP)
  // the overlap must be at least 2 seconds or a fifth of the shorter file
  const least = Math.max(40, Math.floor(Math.min(ex.length, ey.length) / 5))
  let best = -2
  let lag = 0
  for (let l = least - ey.length; l <= ex.length - least; l++) {
    const v = alike(ex, ey, l)
    if (v > best) {
      best = v
      lag = l
    }
  }
  // finer: 5 ms steps around it, then single samples, on the loudest part of the overlap
  const fx = onsets(x, 40)
  const fy = onsets(y, 40)
  let fine = lag * (HOP / 40)
  let fb = -2
  for (let l = lag * (HOP / 40) - 14; l <= lag * (HOP / 40) + 14; l++) {
    const v = alike(fx, fy, l)
    if (v > fb) {
      fb = v
      fine = l
    }
  }
  const s0 = Math.max(0, -fine * 40)
  const len = Math.min(y.length - s0, x.length - Math.max(0, fine * 40), SYNC_SR * 30)
  let off = fine * 40
  let sb = -2
  for (let l = fine * 40 - 60; l <= fine * 40 + 60; l++) {
    const v = alike(x, y, l, 1, s0, s0 + len)
    if (v > sb) {
      sb = v
      off = l
    }
  }
  return { offset: +((sb > 0.3 ? off : fine * 40) / SYNC_SR).toFixed(4), sure: +Math.max(0, best, sb).toFixed(3) }
}

module.exports = { syncOffset, init, speechTimes, sceneCuts, beatTimes, findBeats }
