// Audio cleanup of one clip: noise reduction, cutting low rumble, and a voice preset.
// clean = { nr: 0..100 (0 = off), rumble: bool, voice: '' | 'clear' | 'podcast' | 'warm' | 'phone',
//           gate: dB (-80..-10; null = off): the noise gate silences everything quieter than this,
//           eq: { low, mid, high } in dB (-12..12): bass, middle and treble,
//           comp: 0..100 (0 = off): the compressor evens out loud and quiet parts }
// cleanChain() returns an ffmpeg audio filter chain ('' when nothing is switched on). The export puts it in front of the
// clip's speed and volume; the preview plays a copy that was rendered with the very same chain, so both sound alike.
//
// The noise reduction (afftdn) only works well when it is told how loud the noise is ("noise floor", in dB). That differs
// from clip to clip, so estimateFloor() listens to the clip first: the quietest tenth of it is taken as the noise.

const { execFile } = require('child_process')

const VOICES = {
  // a little clearer: less boxiness, more presence, even out loud and quiet words
  clear: 'equalizer=f=220:t=q:w=1:g=-2,equalizer=f=3000:t=q:w=1:g=3,acompressor=threshold=0.1:ratio=3:attack=10:release=150:makeup=2',
  // a full, even radio voice
  podcast: 'highpass=f=80,equalizer=f=120:t=q:w=1:g=2,equalizer=f=4000:t=q:w=1:g=2.5,acompressor=threshold=0.06:ratio=4:attack=5:release=120:makeup=4,alimiter=limit=0.9',
  // rounder and softer
  warm: 'equalizer=f=150:t=q:w=1:g=3,equalizer=f=6000:t=q:w=1.5:g=-3',
  // sounds like a phone call
  phone: 'highpass=f=300,lowpass=f=3400,acompressor=threshold=0.1:ratio=3:makeup=2',
}
const VOICE_NAMES = Object.keys(VOICES)

// nf = the measured noise floor in dB (see estimateFloor); without one a middle value is used
const lim = (v, a, b) => Math.max(a, Math.min(b, +v || 0))
const lin = (db) => Math.pow(10, db / 20)
// the settings that change the sound, in one fixed form (also the key of a rendered preview copy)
function cleanKey(clean) {
  const c = clean || {}
  const eq = c.eq || {}
  return [Math.round(lim(c.nr, 0, 100)), !!c.rumble, c.voice || '', c.gate == null ? null : Math.round(lim(c.gate, -80, -10)), +lim(eq.low, -12, 12).toFixed(1), +lim(eq.mid, -12, 12).toFixed(1), +lim(eq.high, -12, 12).toFixed(1), Math.round(lim(c.comp, 0, 100))]
}
function cleanChain(clean, nf) {
  if (!clean) return ''
  const [nr, rumble, voice, gate, low, mid, high, comp] = cleanKey(clean)
  const parts = []
  if (rumble) parts.push('highpass=f=90')
  // noise gate: below the threshold the sound is turned right down (opens fast, closes gently so words are not clipped)
  if (gate != null) parts.push(`agate=threshold=${lin(gate).toFixed(6)}:ratio=9000:range=0.001:attack=2:release=180`)
  if (nr > 0) parts.push(`afftdn=nr=${Math.round(4 + nr * 0.28)}:nf=${Math.round(typeof nf === 'number' ? nf : -35)}`)
  if (low) parts.push(`bass=g=${low}:f=110:t=q:w=0.7`)
  if (mid) parts.push(`equalizer=f=1200:t=q:w=0.9:g=${mid}`)
  if (high) parts.push(`treble=g=${high}:f=7000:t=q:w=0.7`)
  if (voice && VOICES[voice]) parts.push(VOICES[voice])
  // compressor: more amount = it starts lower, squeezes harder and makes up the lost loudness; a limiter keeps the peaks safe
  if (comp > 0) {
    const T = -8 - comp * 0.27 // dB where it starts to squeeze
    const ratio = 1.5 + comp * 0.065
    // make-up: speech at about -12 dB comes out as loud as it went in (quiet parts come up, loud parts are held back)
    const makeup = Math.min(64, lin(Math.max(0, (-12 - T) * (1 - 1 / ratio))))
    parts.push(`acompressor=threshold=${lin(T).toFixed(5)}:ratio=${ratio.toFixed(2)}:attack=8:release=160:makeup=${makeup.toFixed(3)}`, 'alimiter=limit=0.97:level=false')
  }
  return parts.join(',')
}

// How loud is the noise in this stretch of sound? Looks at the level of every quarter second and takes the quiet end.
// Returns a noise floor in dB for afftdn (kept between -65 and -28 so that it never gets too aggressive).
function estimateFloor(ffmpegPath, file, stream, start, dur) {
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-nostats', '-v', 'info']
    if (start > 0) args.push('-ss', String(start))
    if (dur > 0) args.push('-t', String(dur))
    args.push('-i', file, '-map', `0:a:${stream || 0}`, '-af', 'aformat=channel_layouts=mono,asetnsamples=n=12000:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level', '-f', 'null', '-')
    execFile(ffmpegPath, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (_err, _out, text) => {
      const levels = []
      for (const m of String(text || '').matchAll(/lavfi\.astats\.Overall\.RMS_level=(-?[\d.]+|-?inf)/g)) {
        const v = parseFloat(m[1])
        if (isFinite(v) && v > -90) levels.push(v)
      }
      if (levels.length < 4) return resolve(-35)
      levels.sort((a, b) => a - b)
      const quiet = levels[Math.floor(levels.length * 0.1)]
      resolve(Math.max(-65, Math.min(-28, Math.round(quiet + 1))))
    })
  })
}

module.exports = { cleanChain, cleanKey, estimateFloor, VOICE_NAMES }
