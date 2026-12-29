import { useState } from 'react'
import Icon from './Icon.jsx'
import { seqList, seqOpen } from './sequences.js'

// The timelines of this project, as small tabs over the timeline. Only there when there is more than one (Add > New timeline).
export default function SeqTabs({ state, dispatch }) {
  const [edit, setEdit] = useState(null) // the id whose name is being changed
  const [sure, setSure] = useState(null) // the id that was asked to be deleted
  const list = seqList(state)
  if (list.length < 2) return null
  const open = seqOpen(state)
  return (
    <div className="seq-tabs">
      {list.map((q) => (
        <span key={q.id} data-seq={q.id} className={'seq-tab' + (q.id === open ? ' on' : '')}>
          {edit === q.id ? (
            <input
              autoFocus
              defaultValue={q.name}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                dispatch({ type: 'seqRename', id: q.id, name: e.target.value })
                setEdit(null)
              }}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.target.blur()}
            />
          ) : (
            <button onClick={() => dispatch({ type: 'seqSwitch', id: q.id })} onDoubleClick={() => setEdit(q.id)} title="Open this timeline. Double-click to rename it.">{q.name}</button>
          )}
          {sure === q.id ? (
            <button className="seq-sure" autoFocus onBlur={() => setSure(null)} onClick={() => { setSure(null); dispatch({ type: 'seqRemove', id: q.id }) }} title="This cannot be undone">Delete?</button>
          ) : (
            <button className="seq-x" onClick={() => setSure(q.id)} title="Delete this timeline"><Icon name="x" size={11} /></button>
          )}
        </span>
      ))}
      <button className="seq-add" onClick={() => dispatch({ type: 'seqAdd' })} title="New timeline"><Icon name="plus" size={12} /></button>
    </div>
  )
}
