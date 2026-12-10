'use client'

import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { AnalysisAction } from '@/app/page'
import { ANALYSES, type Analysis } from '@/lib/analyses'
import { detectColumns, type CsvRow } from '@/lib/csv'

interface ActionSelectorProps {
  onActionSelect: (action: AnalysisAction) => void
  data: CsvRow[]
  /** The upload is a transition log, which Animate needs. */
  hasTransitionLog: boolean
}

// Wheel geometry, in px: the box, the ring the nodes sit on, and the hub.
const SIZE = 640
const RADIUS = 240
const HUB = 300

const number = (index: number) => String(index + 1).padStart(2, '0')

/**
 * The index of analyses as a wheel: one node per analysis round a ring, spokes
 * to a hub that reads out whichever node is pointed at or focused. Clicking a
 * node opens it; the hub's button opens the one it describes. Narrow screens
 * get the plain numbered list instead. Styling is per theme in globals.css.
 */
export default function ActionSelector({ onActionSelect, data, hasTransitionLog }: ActionSelectorProps) {
  const columns = useMemo(() => detectColumns(data), [data])
  const reasons = useMemo(
    () => ANALYSES.map(a => a.unavailableReason(data, columns, hasTransitionLog)),
    [data, columns, hasTransitionLog],
  )
  const firstAvailable = Math.max(0, reasons.findIndex(r => r === null))
  const [active, setActive] = useState(firstAvailable)

  const open = (index: number) => {
    if (reasons[index] === null) onActionSelect(ANALYSES[index].id)
  }

  const angleOf = (index: number) => -Math.PI / 2 + (index * 2 * Math.PI) / ANALYSES.length
  const pointOf = (index: number, r: number) => ({
    x: SIZE / 2 + r * Math.cos(angleOf(index)),
    y: SIZE / 2 + r * Math.sin(angleOf(index)),
  })

  const current = ANALYSES[active]
  const currentReason = reasons[active]

  return (
    <section data-tour="analysis-list">
      <h2 className="sheet-heading mb-4 text-sm font-bold tracking-[0.16em] text-gray-700">
        Available analyses
      </h2>

      <div className="hidden justify-center md:flex">
        <div className="analysis-wheel relative" style={{ width: SIZE, height: SIZE }}>
          <svg className="absolute inset-0" width={SIZE} height={SIZE} aria-hidden="true">
            <circle className="wheel-ring" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} />
            {ANALYSES.map((a, i) => {
              const from = pointOf(i, HUB / 2)
              const to = pointOf(i, RADIUS)
              return (
                <line
                  key={a.id}
                  className={`wheel-spoke ${i === active ? 'wheel-spoke--active' : ''}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                />
              )
            })}
          </svg>

          <div
            className="wheel-hub absolute flex flex-col items-center justify-center gap-2 px-10 text-center"
            style={{ width: HUB, height: HUB, left: (SIZE - HUB) / 2, top: (SIZE - HUB) / 2 }}
            aria-live="polite"
          >
            <span className="sheet-figure text-xs text-gray-400">{number(active)}</span>
            <current.Icon className="h-7 w-7 text-blue-600" aria-hidden="true" />
            <span className="text-lg font-bold leading-tight tracking-[0.04em] text-gray-900">{current.title}</span>
            <span className="text-sm leading-snug text-gray-600">{current.description}</span>
            {currentReason ? (
              <span className="sheet-figure text-xs uppercase tracking-[0.08em] text-red-700">
                Unavailable — {currentReason}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => open(active)}
                className="group mt-1 inline-flex items-center gap-1 rounded-md bg-blue-600 px-4 py-1.5 text-sm font-bold text-white hover:bg-blue-700"
              >
                Open
                <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>
            )}
          </div>

          {ANALYSES.map((a, i) => {
            const { x, y } = pointOf(i, RADIUS)
            const available = reasons[i] === null
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => open(i)}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                aria-disabled={!available}
                aria-label={available ? a.title : `${a.title} (unavailable: ${reasons[i]})`}
                className={`group absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 ${
                  available ? 'cursor-pointer' : 'cursor-not-allowed opacity-55'
                }`}
                style={{ left: x, top: y }}
              >
                <span className={`wheel-node flex h-14 w-14 items-center justify-center ${i === active ? 'wheel-node--active' : ''}`}>
                  <a.Icon className={`h-6 w-6 text-blue-600 ${available ? a.hoverClass : ''}`} aria-hidden="true" />
                </span>
                <span className="wheel-label pointer-events-none absolute top-full mt-1 w-28 text-center text-xs font-bold leading-tight text-gray-700">
                  {a.title}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <AnalysisList reasons={reasons} onOpen={open} />
    </section>
  )
}

/** The narrow-screen fallback: the numbered list the wheel stands in for. */
function AnalysisList({ reasons, onOpen }: { reasons: (string | null)[]; onOpen: (index: number) => void }) {
  return (
    <ul className="border-t border-gray-900 md:hidden">
      {ANALYSES.map((action: Analysis, index) => {
        const reason = reasons[index]
        return (
          <li key={action.id} className="border-b border-gray-300">
            <button
              type="button"
              onClick={() => onOpen(index)}
              disabled={reason !== null}
              className={`flex w-full items-baseline gap-3 px-2 py-3 text-left ${
                reason === null ? 'hover:bg-gray-100' : 'cursor-not-allowed opacity-55'
              }`}
            >
              <span className="sheet-figure w-6 shrink-0 text-xs text-gray-400">{number(index)}</span>
              <action.Icon className="h-4 w-4 shrink-0 translate-y-0.5 text-blue-600" aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-bold text-gray-900">{action.title}</span>
                <span className="block text-sm text-gray-600">{action.description}</span>
                {reason && (
                  <span className="sheet-figure block text-xs uppercase tracking-[0.08em] text-red-700">
                    Unavailable — {reason}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
