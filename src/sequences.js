// Several timelines in one project. state.sequences = [{id, name, data}] ([] = just the one); state.seqId = the open one.
// The open timeline lives in the normal state fields; the others wait in their `data` (with their own undo history).
export const SEQ_FIELDS = ['clips', 'audioClips', 'audioTracks', 'streamSettings', 'videoTracks', 'overlayClips', 'mainName', 'rowOrder', 'aspect', 'markers', 'lockedRows', 'hiddenRows', 'rowH', 'mark']

const pick = (state) => ({ ...Object.fromEntries(SEQ_FIELDS.map((k) => [k, state[k]])), past: state.past, future: state.future, playhead: state.playhead })
export const seqList = (state) => (state.sequences && state.sequences.length ? state.sequences : [{ id: 'first', name: 'Timeline 1', data: null }])
export const seqOpen = (state) => state.seqId || 'first'

// put the open timeline away and open another one (its data)
function change(state, list, id, data) {
  const cur = seqOpen(state)
  const sequences = list.map((q) => (q.id === cur ? { ...q, data: pick(state) } : q)).map((q) => (q.id === id ? { ...q, data: null } : q))
  return { ...state, ...data, sequences, seqId: id, selection: [], playing: false, playUntil: null, seekId: state.seekId + 1 }
}
const nextName = (list) => {
  for (let n = list.length + 1; ; n++) if (!list.some((q) => q.name === 'Timeline ' + n)) return 'Timeline ' + n
}

export function seqReduce(state, a, initialState, uid) {
  const list = seqList(state)
  switch (a.type) {
    // copy: start with a copy of the open timeline (fresh ids are not needed: the two never show together)
    case 'seqAdd': {
      const id = a.id || uid()
      const blank = { ...pick(initialState), aspect: state.aspect }
      const data = a.copy ? { ...pick(state), past: [], future: [] } : blank
      return change(state, [...list, { id, name: (a.name || '').trim() || nextName(list), data: null }], id, data)
    }
    case 'seqSwitch': {
      const q = list.find((x) => x.id === a.id)
      if (!q || q.id === seqOpen(state) || !q.data) return state
      return change(state, list, q.id, q.data)
    }
    case 'seqRename':
      return { ...state, seqId: seqOpen(state), sequences: list.map((q) => (q.id === a.id ? { ...q, name: String(a.name).trim() || q.name } : q)) }
    case 'seqRemove': {
      if (list.length < 2 || !list.some((q) => q.id === a.id)) return state
      let st = state
      if (a.id === seqOpen(state)) {
        const i = list.findIndex((q) => q.id === a.id)
        const other = list[i + 1] || list[i - 1]
        st = change(state, list, other.id, other.data)
      }
      return { ...st, sequences: st.sequences.filter((q) => q.id !== a.id) }
    }
    default:
      return state
  }
}

// change the clips of the timelines that are not open (a file was removed, or a nest got a new one): f(list of clips) -> list.
// Their undo history is dropped, it may hold the old clips.
export function mapSequences(state, f) {
  if (!state.sequences || !state.sequences.length) return state.sequences
  return state.sequences.map((q) => (q.data ? { ...q, data: { ...q.data, clips: f(q.data.clips), overlayClips: f(q.data.overlayClips), audioClips: f(q.data.audioClips), past: [], future: [] } } : q))
}
