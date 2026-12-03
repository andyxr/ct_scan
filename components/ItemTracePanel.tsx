'use client'

import { X } from 'lucide-react'
import { SHEET_INK } from '@/lib/colours'
import type { ItemTrace, TraceRow } from '@/lib/itemTrace'

/** Bar ink per percentile band, matching the heat strips: green to the 75th, amber to the 95th, red past it. */
const BAND_INK = [SHEET_INK.green, SHEET_INK.green, SHEET_INK.amber, SHEET_INK.amber, SHEET_INK.red] as const

const BAND_WORDS = ['below its median', 'between its 50th and 75th', 'between its 75th and 85th', 'between its 85th and 95th', 'past its 95th'] as const

function dayCount(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

function rowNote(row: TraceRow): string {
  if (row.status === 'skipped') return 'No time here'
  if (row.status === 'notYet') return 'Not reached yet'
  if (row.days === null) return 'Just arrived'
  const value = row.status === 'current' ? `${dayCount(row.days)} so far` : dayCount(row.days)
  return row.band === null ? value : `${value}, ${BAND_WORDS[row.band]}`
}

function TraceBar({ row, scale }: { row: TraceRow; scale: number }) {
  const pct = (days: number) => `${Math.min(100, (days / scale) * 100)}%`
  const ink = row.band === null ? SHEET_INK.inkSoft : BAND_INK[row.band]
  return (
    <div className="relative h-3 w-full">
      {row.status === 'skipped' && (
        // A dotted track: the state is on the route, the item went round it.
        <div className="absolute inset-x-0 top-1/2 border-t-2 border-dotted" style={{ borderColor: SHEET_INK.ruleStrong }} />
      )}
      {row.days !== null && (
        <div
          className="absolute inset-y-0 left-0 rounded-sm"
          style={{
            width: pct(row.days),
            // Still running: hatched, so it reads as a lower bound rather than a total.
            background: row.status === 'current'
              ? `repeating-linear-gradient(135deg, ${ink} 0 4px, transparent 4px 7px)`
              : ink,
            border: row.status === 'current' ? `1px solid ${ink}` : undefined,
          }}
        />
      )}
      {row.p85 !== null && row.status !== 'notYet' && (
        <div
          className="absolute -inset-y-0.5 w-0.5"
          style={{ left: pct(row.p85), background: SHEET_INK.blue }}
          title={`85th percentile: ${row.p85.toFixed(1)} days`}
        />
      )}
    </div>
  )
}

interface ItemTracePanelProps {
  itemId: string
  /** One line under the id: type, age or cycle time, where it is now. */
  detail: string
  trace: ItemTrace
  /** Other items drawn at the same dot, offered as quick picks. */
  others: string[]
  onSelect: (id: string) => void
  onClose: () => void
}

/**
 * One item's days per workflow state, a row per shown state, each bar read
 * against that state's finished items: the bar's ink is the percentile band it
 * reaches and the blue tick is the 85th.
 */
export default function ItemTracePanel({ itemId, detail, trace, others, onSelect, onClose }: ItemTracePanelProps) {
  const scale = Math.max(1, ...trace.rows.flatMap(row => [row.days ?? 0, row.status === 'notYet' ? 0 : row.p85 ?? 0]))
  return (
    <aside className="flex h-full w-72 shrink-0 flex-col overflow-y-auto border-2 border-gray-300 bg-white p-3 text-sm" aria-label={`Time in state for ${itemId}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-bold text-blue-600">{itemId}</p>
          <p className="text-xs text-gray-500">{detail}</p>
        </div>
        <button type="button" onClick={onClose} className="text-gray-500 hover:text-gray-900" aria-label="Stop tracing this item">
          <X className="h-4 w-4" />
        </button>
      </div>

      {trace.rows.length === 0 ? (
        <p className="mt-3 text-gray-500">No time recorded in any shown state.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {trace.rows.map(row => (
            <li key={row.label} className={row.status === 'notYet' ? 'opacity-50' : undefined}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={row.status === 'current' ? 'font-semibold text-gray-900' : 'text-gray-800'}>
                  {row.label}{row.status === 'current' && <span className="ml-1 text-xs font-normal text-gray-500">(now)</span>}
                </span>
                {row.days !== null && <span className="sheet-figure text-gray-900">{row.days} d</span>}
              </div>
              <TraceBar row={row} scale={scale} />
              <p className={`text-xs ${row.status === 'skipped' || row.status === 'notYet' ? 'italic text-gray-400' : 'text-gray-500'}`}>{rowNote(row)}</p>
            </li>
          ))}
        </ul>
      )}

      {trace.hiddenDays > 0 && (
        <p className="mt-3 text-xs text-gray-500">Plus {dayCount(trace.hiddenDays)} in states hidden in the Workflow states panel.</p>
      )}
      <p className="mt-3 border-t border-gray-200 pt-2 text-xs text-gray-500">
        Bars are read against finished items: ink is the state&apos;s percentile band, the blue tick its 85th. Hatched is still running. Dotted: the item went round this state.
      </p>
      {others.length > 0 && (
        <div className="mt-3 border-t border-gray-200 pt-2 text-xs text-gray-600">
          <p>Same dot:</p>
          <div className="mt-1 flex flex-wrap gap-x-2">
            {others.map(id => (
              <button key={id} type="button" onClick={() => onSelect(id)} className="text-blue-600 underline hover:text-blue-800">{id}</button>
            ))}
          </div>
        </div>
      )}
    </aside>
  )
}

/** The item picker in a chart's controls. Empty value: no item traced. */
export function TraceItemSelect({ ids, value, onChange, className = 'mb-4' }: { ids: string[]; value: string | null; onChange: (id: string | null) => void; className?: string }) {
  return (
    <label data-tour="trace-item" className={`flex items-center gap-2 text-sm text-gray-700 ${className}`}>
      <span title="Or click a dot">Trace item</span>
      <select
        value={value ?? ''}
        onChange={e => onChange(e.target.value || null)}
        className="max-w-[12rem] px-2 py-1 border border-gray-300 rounded bg-white"
      >
        <option value="">None</option>
        {ids.map(id => <option key={id} value={id}>{id}</option>)}
      </select>
    </label>
  )
}
