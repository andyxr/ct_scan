'use client'

import { mergedStates, type StateMerges, type TransitionLog } from '@/lib/transitions'

interface StateMergeControlProps {
  log: TransitionLog
  value: StateMerges
  onChange: (merges: StateMerges) => void
}

/**
 * Workflow state names for a transition-log file, shown once above whichever
 * analysis is open. Each state can be shown under another name; states given
 * the same name become one, so Review and In Review merge by naming both
 * "Review". Start and end dates never move: they read the file's own names.
 */
export default function StateMergeControl({ log, value, onChange }: StateMergeControlProps) {
  const merged = mergedStates(log, value)
  const isMerged = Object.keys(value).length > 0
  const listId = 'state-merge-names'

  const rename = (key: string, name: string) => {
    const next = { ...value }
    if (name.trim() && name.trim() !== log.names[key]) next[key] = name
    else delete next[key]
    onChange(next)
  }

  return (
    <details className="mb-4 text-sm text-gray-700">
      <summary className="cursor-pointer select-none">
        Workflow states: {merged.length}
        {isMerged && <span className="text-gray-500"> (merged from {log.states.length})</span>}
      </summary>
      <div className="mt-2 border-y border-gray-300 bg-gray-100/60 px-3 py-3">
        <p className="mb-3 text-gray-600">
          Give two states the same name to merge them. Time in each merged state is added together.
        </p>
        <datalist id={listId}>
          {merged.map(name => <option key={name} value={name} />)}
        </datalist>
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {log.states.map(key => (
            <label key={key} className="flex items-center justify-between gap-2">
              <span className="truncate">{log.names[key]}</span>
              <input
                type="text"
                list={listId}
                value={value[key] ?? ''}
                placeholder={log.names[key]}
                onChange={e => rename(key, e.target.value)}
                className="w-44 px-2 py-1 border border-gray-300 rounded bg-white placeholder:text-gray-400"
                aria-label={`Show ${log.names[key]} as`}
              />
            </label>
          ))}
        </div>
        {isMerged && (
          <button
            type="button"
            onClick={() => onChange({})}
            className="mt-3 text-blue-600 underline hover:text-blue-800"
          >
            Undo merges
          </button>
        )}
      </div>
    </details>
  )
}
