'use client'

import { useState } from 'react'
import { displayName, mergedStates, stateKey, type StateMerges, type TransitionLog } from '@/lib/transitions'

interface StateMergeControlProps {
  log: TransitionLog
  value: StateMerges
  onChange: (merges: StateMerges) => void
  /** State keys (see stateKey) of merged states left out of Aging WIP and Time Spent in State. */
  hidden: readonly string[]
  onHiddenChange: (hidden: string[]) => void
}

/**
 * Workflow states for a transition-log file, shown once above whichever
 * analysis is open. Each state can be shown under another name; states given
 * the same name become one, so Review and In Review merge by naming both
 * "Review". Unticking a state leaves it out of the state charts. Start and end
 * dates never move: they read the file's own names.
 */
export default function StateMergeControl({ log, value, onChange, hidden, onHiddenChange }: StateMergeControlProps) {
  const merged = mergedStates(log, value)
  const isMerged = Object.keys(value).length > 0
  const hiddenCount = merged.filter(name => hidden.includes(stateKey(name))).length
  const listId = 'state-merge-names'
  const [open, setOpen] = useState(false)

  const rename = (key: string, name: string) => {
    const next = { ...value }
    if (name.trim() && name.trim() !== log.names[key]) next[key] = name
    else delete next[key]
    onChange(next)
  }

  const toggle = (shownAs: string) => {
    const key = stateKey(shownAs)
    onHiddenChange(hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key])
  }

  return (
    <details
      data-tour="workflow-states"
      open={open}
      onToggle={e => setOpen(e.currentTarget.open)}
      className="mb-4 text-sm text-gray-700"
    >
      <summary data-tour="workflow-states-toggle" data-tour-state={open ? 'open' : 'closed'} className="cursor-pointer select-none">
        Workflow states: {merged.length}
        {isMerged && <span className="text-gray-500"> (merged from {log.states.length})</span>}
        {hiddenCount > 0 && <span className="text-gray-500"> · {hiddenCount} hidden</span>}
      </summary>
      <div className="mt-2 border-y border-gray-300 bg-gray-100/60 px-3 py-3">
        <p className="mb-3 text-gray-600">
          Untick a state to leave it out of Aging Work In Progress and Time Spent in State. Give two states the same name to merge them; time in each is added together.
        </p>
        <datalist id={listId}>
          {merged.map(name => <option key={name} value={name} />)}
        </datalist>
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {log.states.map(key => {
            const shownAs = displayName(log, value, key)
            return (
              <div key={key} className="flex items-center justify-between gap-2">
                <label className="flex min-w-0 items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!hidden.includes(stateKey(shownAs))}
                    onChange={() => toggle(shownAs)}
                    className="h-4 w-4 shrink-0"
                    aria-label={`Show ${shownAs} on the state charts`}
                  />
                  <span className="truncate">{log.names[key]}</span>
                </label>
                <input
                  type="text"
                  list={listId}
                  value={value[key] ?? ''}
                  placeholder={log.names[key]}
                  onChange={e => rename(key, e.target.value)}
                  className="w-44 px-2 py-1 border border-gray-300 rounded bg-white placeholder:text-gray-400"
                  aria-label={`Show ${log.names[key]} as`}
                />
              </div>
            )
          })}
        </div>
        {(isMerged || hiddenCount > 0) && (
          <div className="mt-3 flex gap-4">
            {isMerged && (
              <button type="button" onClick={() => onChange({})} className="text-blue-600 underline hover:text-blue-800">
                Undo merges
              </button>
            )}
            {hiddenCount > 0 && (
              <button type="button" onClick={() => onHiddenChange([])} className="text-blue-600 underline hover:text-blue-800">
                Show all states
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  )
}
