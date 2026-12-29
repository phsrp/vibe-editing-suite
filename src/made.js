// Clips whose picture is made in the editor instead of read from a file: text, shapes and adjustment layers.
import { drawText, loadFont } from './textRender.js'
import { drawShape, SHAPE_KINDS } from './shapeRender.js'

export const isMade = (c) => !!(c && (c.text || c.shape || c.adjust))
export const madeKind = (c) => (c.text ? 'text' : c.shape ? 'shape' : c.adjust ? 'adjust' : null)
export const madeName = (c) => (c.text ? c.text.content : c.shape ? (SHAPE_KINDS.find((k) => k.id === c.shape.kind) || {}).label || 'Shape' : 'Adjustment layer')

// draw a text or shape clip on a canvas the size of the frame; rel = seconds since it started, dur = its length
export function drawMade(cv, c, rel, dur) {
  if (c.text) drawText(cv, c.text, rel, dur)
  else drawShape(cv, c.shape, rel, dur)
}
export const loadMade = (c) => loadFont(c.text || { font: 'Montserrat', bold: true })

// Overlay transitions (upper video tracks): c.transition = how the clip comes in, c.trOut = how it goes out.
// A clip that touches the one before it on its track changes over from that clip (which plays on underneath for as long as
// its file allows, then stands still); a clip on its own comes in from / goes out to nothing (see-through).
// c and list have start and dur. Returns {in: {name, d, prev}, out: {name, d}} (either may be null).
export function overlayTrans(c, list) {
  if (!c.transition && !c.trOut) return { in: null, out: null }
  const touch = (a, b) => Math.abs(a.start + a.dur - b.start) < 0.05
  let din = c.transition && c.transition.name ? Math.min(c.transition.duration, c.dur) : 0
  const next = list.find((x) => x.id !== c.id && x.trackId === c.trackId && touch(c, x))
  let dout = c.trOut && c.trOut.name && !(next && next.transition && next.transition.name) ? Math.min(c.trOut.duration, c.dur) : 0
  if (din + dout > c.dur) {
    const k = c.dur / (din + dout)
    din *= k
    dout *= k
  }
  return {
    in: din > 0.04 ? { name: c.transition.name, d: din, prev: list.find((x) => x.id !== c.id && x.trackId === c.trackId && !x.adjust && touch(x, c)) || null } : null,
    out: dout > 0.04 ? { name: c.trOut.name, d: dout } : null,
  }
}
// how many seconds of the project a clip could play on past its end (its file has more to show)
export function roomAfter(c, media, speed) {
  if (isMade(c) || !media || media.type !== 'video' || c.reverse || c.stab || (c.ramp && c.ramp.length)) return 0
  return Math.max(0, (media.duration || 0) - c.out - 0.05) / speed
}

// a picture with nothing on it
let blank = null
export function blankPicture() {
  if (!blank) {
    blank = document.createElement('canvas')
    blank.width = 16
    blank.height = 16
  }
  return { el: blank, w: 16, h: 16, ver: 1 }
}
