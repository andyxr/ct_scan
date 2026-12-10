'use client'

import { useMemo, useState } from 'react'
import { Orbit } from 'lucide-react'
import { ANALYSES, type AnalysisId } from '@/lib/analyses'
import { detectColumns, type CsvRow } from '@/lib/csv'

interface AnalysisNavProps {
  current: AnalysisId
  onSelect: (id: AnalysisId) => void
  /** Back to the full analyses wheel. */
  onShowWheel: () => void
  onReset: () => void
  data: CsvRow[]
  /** The upload is a transition log, which Animate needs. */
  hasTransitionLog: boolean
}

interface Readout {
  title: string
  text: string
  unavailable?: boolean
}

/**
 * The analyses as a row of icon discs, the wheel's nodes laid flat, with a last
 * disc back to the full wheel. The line under the row describes whichever disc
 * is pointed at or focused, and otherwise names the analysis on screen.
 */
export default function AnalysisNav({ current, onSelect, onShowWheel, onReset, data, hasTransitionLog }: AnalysisNavProps) {
  const columns = useMemo(() => detectColumns(data), [data])
  const reasons = useMemo(
    () => ANALYSES.map(a => a.unavailableReason(data, columns, hasTransitionLog)),
    [data, columns, hasTransitionLog],
  )
  const [hovered, setHovered] = useState<Readout | null>(null)

  const currentAnalysis = ANALYSES.find(a => a.id === current)
  const readout: Readout | null =
    hovered ?? (currentAnalysis ? { title: currentAnalysis.title, text: currentAnalysis.description } : null)

  return (
    <nav data-tour="analysis-nav" className="mb-4" aria-label="Analyses" onMouseLeave={() => setHovered(null)}>
      <div className="flex flex-wrap items-center gap-2">
        {ANALYSES.map((analysis, i) => {
          const reason = reasons[i]
          const available = reason === null
          const active = analysis.id === current
          const describe = () =>
            setHovered(
              reason
                ? { title: analysis.title, text: `Unavailable — ${reason}`, unavailable: true }
                : { title: analysis.title, text: analysis.description },
            )
          return (
            <button
              key={analysis.id}
              type="button"
              onClick={() => available && onSelect(analysis.id)}
              onMouseEnter={describe}
              onFocus={describe}
              onBlur={() => setHovered(null)}
              aria-disabled={!available}
              aria-current={active ? 'page' : undefined}
              aria-label={available ? analysis.title : `${analysis.title} (unavailable: ${reason})`}
              className={`group ${available ? 'cursor-pointer' : 'cursor-not-allowed opacity-45'}`}
            >
              <span className={`wheel-node flex h-10 w-10 items-center justify-center ${active ? 'wheel-node--active' : ''}`}>
                <analysis.Icon className={`h-5 w-5 text-blue-600 ${available ? analysis.hoverClass : ''}`} aria-hidden="true" />
              </span>
            </button>
          )
        })}

        <span className="mx-1 h-6 border-l border-gray-300" aria-hidden="true" />

        <button
          type="button"
          onClick={onShowWheel}
          onMouseEnter={() => setHovered({ title: 'See the full wheel', text: 'Every analysis on one page, with what each shows' })}
          onFocus={() => setHovered({ title: 'See the full wheel', text: 'Every analysis on one page, with what each shows' })}
          onBlur={() => setHovered(null)}
          aria-label="See the full wheel"
          className="group cursor-pointer"
        >
          <span className="wheel-node flex h-10 w-10 items-center justify-center">
            <Orbit className="h-5 w-5 text-gray-700 transition-transform duration-500 group-hover:rotate-90" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={onReset}
          className="ml-auto text-sm text-gray-600 hover:text-gray-900 underline"
        >
          Upload different file
        </button>
      </div>

      <p className="mt-2 min-h-[1.25rem] text-sm" aria-live="polite">
        {readout && (
          <>
            <span className="font-bold text-gray-900">{readout.title}</span>
            <span className={readout.unavailable ? 'text-red-700' : 'text-gray-600'}> — {readout.text}</span>
          </>
        )}
      </p>
    </nav>
  )
}
