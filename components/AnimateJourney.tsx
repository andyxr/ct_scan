'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Shuffle, SkipBack, SkipForward } from 'lucide-react'
import { detectColumns, formatDate, type CsvRow } from '@/lib/csv'
import { SHEET_INK } from '@/lib/colours'
import { journeyBoard, type Landing } from '@/lib/journey'
import type { StateMerges, TransitionLog } from '@/lib/transitions'
import Reading from './Reading'

const DAY_MS = 86400000

/** Height of one landing's row on the board, in px. */
const ROW_H = 68
/** The item's chip, and the trail's nodes, sit this far down a row. */
const NODE_Y = 18
const CHIP_H = 36
/** Narrowest a state column gets before the board scrolls sideways. */
const MIN_COLUMN_PX = 112

/** One move between columns at 1x, in ms. */
const FLIGHT_MS = 800

const SPEEDS = [
  { label: 'Slow', factor: 0.5 },
  { label: 'Normal', factor: 1 },
  { label: 'Fast', factor: 2.5 },
] as const

const NO_LANDINGS: Landing[] = []

const BUTTON = 'flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50'

/** Whole days between two landings, counted the way time in state is. */
function daysBetween(from: number, to: number): number {
  return Math.ceil((to - from) / DAY_MS)
}

/** The pause on a landing before the item moves on: longer for a longer stay, so waiting reads as waiting. */
function dwellMs(landings: Landing[], index: number): number {
  const here = landings[index].at
  const next = landings[index + 1]?.at
  const days = here !== null && next != null ? daysBetween(here, next) : 0
  return 350 + Math.min(900, days * 45)
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

interface AnimateJourneyProps {
  /** The filtered item rows: which items can be picked. */
  data: CsvRow[]
  log: TransitionLog
  merges: StateMerges
  hiddenStates?: readonly string[]
  typeColours: Record<string, string>
}

/**
 * Replays one item's status changes on a board: a column per workflow state,
 * a row per landing, time running down the sheet. The item's chip moves to
 * each state it landed in and the date is stamped where it lands; a move back
 * to an earlier state runs leftward in red. The finished board is the item's
 * whole record.
 */
export default function AnimateJourney({ data, log, merges, hiddenStates, typeColours }: AnimateJourneyProps) {
  const board = useMemo(() => journeyBoard(log, merges, hiddenStates), [log, merges, hiddenStates])
  const ids = useMemo(() => {
    const idColumn = detectColumns(data).id
    if (!idColumn) return []
    const seen = new Set<string>()
    for (const row of data) {
      const id = String(row[idColumn] ?? '').trim()
      if (board.journeys.has(id)) seen.add(id)
    }
    return [...seen]
  }, [data, board])

  const [pickedId, setPickedId] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)

  // A pick the filters have since removed is no pick.
  const itemId = pickedId !== null && ids.includes(pickedId) ? pickedId : null
  const journey = itemId === null ? undefined : board.journeys.get(itemId)
  const landings = journey?.landings ?? NO_LANDINGS
  const last = landings.length - 1
  // Merging or hiding a state mid-replay can shorten the journey under the step.
  const shown = Math.max(0, Math.min(step, last))
  const atEnd = shown === last

  useEffect(() => {
    if (!playing || shown >= last) return
    const wait = ((shown === 0 ? 0 : FLIGHT_MS) + dwellMs(landings, shown)) / speed
    const timer = setTimeout(() => {
      setStep(shown + 1)
      if (shown + 1 >= last) setPlaying(false)
    }, wait)
    return () => clearTimeout(timer)
  }, [playing, shown, last, landings, speed])

  const pick = (id: string | null) => {
    setPickedId(id)
    setStep(0)
    setPlaying(id !== null)
  }

  // The first surprise is an item that went backwards, when the file has one: it is the better show.
  const surprise = () => {
    const others = ids.filter(id => id !== itemId)
    const wentBack = others.filter(id => board.journeys.get(id)!.backMoves > 0)
    const pool = itemId === null && wentBack.length > 0 ? wentBack : others
    if (pool.length > 0) pick(pool[Math.floor(Math.random() * pool.length)])
  }

  const goTo = (next: number) => {
    setPlaying(false)
    setStep(Math.max(0, Math.min(next, last)))
  }

  const togglePlay = () => {
    if (atEnd) setStep(0)
    setPlaying(!playing || atEnd)
  }

  const [boardRef, width] = useWidth<HTMLDivElement>()
  const columns = board.states.length
  const columnWidth = columns > 0 ? width / columns : 0
  const nodeX = (landing: Landing) => (landing.column + 0.5) * columnWidth
  const nodeY = (index: number) => index * ROW_H + NODE_Y

  // Keeps the landing in view as the journey runs down the page.
  const currentRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (itemId === null) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    currentRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest', inline: 'nearest' })
  }, [itemId, shown])

  const current = landings[shown]
  const itemType = itemId === null ? '' : log.items.find(item => item.id === itemId)?.itemType ?? ''
  const chipColour = typeColours[itemType] ?? SHEET_INK.blue
  const dated = landings.filter(landing => landing.at !== null).map(landing => landing.at!)
  const flight = FLIGHT_MS / speed

  let readout = 'Choose an item to send it across the board.'
  if (itemId !== null && current) {
    if (current.at === null) readout = `${itemId} is first recorded in ${current.state}.`
    else if (current.back) readout = `${formatDate(current.at)}: sent back to ${current.state} from ${landings[shown - 1].state}.`
    else readout = `${formatDate(current.at)}: landed in ${current.state}.`
  }

  if (columns === 0) {
    return <p className="text-gray-600">Every workflow state is hidden. Tick one in the Workflow states panel to animate an item.</p>
  }

  return (
    <div className="sheet-panel p-6">
      <h2 className="text-2xl font-bold tracking-[0.06em] text-gray-900">Animate</h2>
      <p className="mb-4 mt-1 text-sm text-gray-600">
        Pick an item to replay its status changes. Each row is a landing, dated where it lands; a move back to an earlier state runs leftward in red.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-gray-700">
        <label className="flex items-center gap-2">
          <span>Item</span>
          <select
            value={itemId ?? ''}
            onChange={e => pick(e.target.value || null)}
            className="max-w-[16rem] px-2 py-1 border border-gray-300 rounded bg-white"
          >
            <option value="">Choose an item</option>
            {ids.map(id => {
              const back = board.journeys.get(id)!.backMoves
              return <option key={id} value={id}>{back > 0 ? `${id} · ${back} back` : id}</option>
            })}
          </select>
        </label>
        <button
          type="button"
          onClick={surprise}
          disabled={ids.length === 0 || (ids.length === 1 && itemId !== null)}
          data-tour="animate-surprise"
          data-tour-state={itemId === null ? 'empty' : 'chosen'}
          className={BUTTON}
        >
          <Shuffle className="h-4 w-4" aria-hidden="true" />
          Surprise me
        </button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => goTo(shown - 1)} disabled={itemId === null || shown === 0} className={BUTTON} aria-label="Previous landing">
            <SkipBack className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={togglePlay} disabled={itemId === null || last === 0} className={BUTTON}>
            {playing
              ? <><Pause className="h-4 w-4" aria-hidden="true" />Pause</>
              : atEnd && last > 0
                ? <><RotateCcw className="h-4 w-4" aria-hidden="true" />Replay</>
                : <><Play className="h-4 w-4" aria-hidden="true" />Play</>}
          </button>
          <button type="button" onClick={() => goTo(shown + 1)} disabled={itemId === null || atEnd} className={BUTTON} aria-label="Next landing">
            <SkipForward className="h-4 w-4" aria-hidden="true" />
          </button>
          <label className="flex items-center gap-2">
            <span>Speed</span>
            <select value={speed} onChange={e => setSpeed(Number(e.target.value))} className="px-2 py-1 border border-gray-300 rounded bg-white">
              {SPEEDS.map(option => <option key={option.label} value={option.factor}>{option.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="mb-3 flex min-h-8 flex-wrap items-center gap-3">
        <p aria-live="polite" className={`sheet-figure text-sm font-bold ${current?.back ? 'text-red-700' : 'text-gray-900'}`}>{readout}</p>
        {itemId !== null && last > 0 && (
          <span className="sheet-figure text-xs text-gray-500">Move {shown} of {last}</span>
        )}
        {journey && atEnd && (
          <span className={`sheet-stamp journey-stamp ${journey.finished ? 'text-green-700' : 'text-yellow-700'}`} style={{ animationDelay: `${last > 0 ? flight : 0}ms` }}>
            {journey.finished ? 'Finished' : 'Still open'}
          </span>
        )}
      </div>

      <div className="sheet-plot overflow-x-auto">
        <div ref={boardRef} style={{ minWidth: columns * MIN_COLUMN_PX, '--journey-flight': `${flight}ms` } as React.CSSProperties}>
          <div className="grid border-b-2 border-gray-900" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {board.states.map((state, index) => (
              <div
                key={state}
                className={`px-2 py-2 text-center text-xs font-bold uppercase tracking-[0.08em] transition-colors duration-300 ${index > 0 ? 'border-l border-gray-300' : ''} ${
                  current?.column === index ? 'bg-blue-600 text-white' : 'text-gray-700'
                }`}
              >
                {state}
              </div>
            ))}
          </div>

          <div className="relative overflow-hidden" style={{ height: Math.max(landings.length, 3) * ROW_H + 8 }}>
            {/* Column rules, with the lane the item is in tinted. */}
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} aria-hidden="true">
              {board.states.map((state, index) => (
                <div
                  key={state}
                  className={`transition-colors duration-300 ${index > 0 ? 'border-l border-gray-200' : ''} ${current?.column === index ? 'bg-blue-50' : ''}`}
                />
              ))}
            </div>

            {itemId === null && (
              <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-gray-500">
                {ids.length === 0 ? 'No items match the current filters.' : 'Choose an item above, or try Surprise me.'}
              </p>
            )}

            {itemId !== null && width > 0 && (
              // Keyed by item so a new pick starts on a clean board rather than sliding over from the last one.
              <div key={itemId}>
                <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
                  {landings.slice(0, shown + 1).map((landing, index) => {
                    if (index === 0) return null
                    const from = landings[index - 1]
                    const [x1, y1, x2, y2] = [nodeX(from), nodeY(index - 1), nodeX(landing), nodeY(index)]
                    return (
                      <line
                        key={index}
                        x1={x1} y1={y1} x2={x2} y2={y2}
                        className="journey-line"
                        style={{ '--journey-length': Math.hypot(x2 - x1, y2 - y1), stroke: landing.back ? 'var(--sheet-red)' : 'var(--sheet-ink)' } as React.CSSProperties}
                        strokeWidth={2}
                        strokeLinecap="round"
                      />
                    )
                  })}
                  {landings.slice(0, shown).map((landing, index) => (
                    <circle key={index} cx={nodeX(landing)} cy={nodeY(index)} r={4} style={{ fill: landing.back ? 'var(--sheet-red)' : 'var(--sheet-ink)' }} />
                  ))}
                </svg>

                {landings.slice(0, shown + 1).map((landing, index) => {
                  const next = landings[index + 1]
                  const stay = index < shown && landing.at !== null && next ? daysBetween(landing.at, next.at!) : null
                  return (
                    <div
                      key={index}
                      ref={index === shown ? currentRef : undefined}
                      className="journey-stamp absolute px-1 text-center"
                      style={{ left: landing.column * columnWidth, top: index * ROW_H + CHIP_H, width: columnWidth, animationDelay: `${index === 0 ? 0 : flight}ms` }}
                    >
                      <p className={`sheet-figure text-xs font-bold ${landing.back ? 'text-red-700' : 'text-gray-900'}`}>
                        {landing.at === null ? 'First record' : formatDate(landing.at)}
                      </p>
                      <p className="sheet-figure h-4 text-[0.6875rem] text-gray-500">
                        {stay !== null ? `${stay} d here` : index < shown && next ? `left ${formatDate(next.at!)}` : ''}
                      </p>
                    </div>
                  )
                })}

                <div
                  className="journey-chip absolute left-0 top-0 flex items-center justify-center"
                  style={{ width: columnWidth, height: CHIP_H, transform: `translate(${current.column * columnWidth}px, ${shown * ROW_H}px)` }}
                >
                  {/* Keyed by step so the hop replays on every move. */}
                  <span
                    key={shown}
                    className={`sheet-figure max-w-full truncate rounded-md px-2 py-1 text-xs font-bold shadow-md ${shown > 0 ? 'journey-hop' : ''}`}
                    style={{ backgroundColor: chipColour, color: '#fff' }}
                  >
                    {itemId}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {journey && (
        <dl className="mt-4 grid grid-cols-2 border-l border-t border-gray-300 md:grid-cols-4">
          <Reading label="Moves" value={String(last)} note={itemType || undefined} />
          <Reading
            label="Moves back"
            value={String(journey.backMoves)}
            ink={journey.backMoves > 0 ? 'text-red-700' : undefined}
            note={journey.backMoves > 0 ? 'to an earlier state' : undefined}
          />
          <Reading label="First dated" value={dated.length > 0 ? formatDate(dated[0]) : '—'} />
          <Reading
            label={journey.finished ? 'Finished' : 'Latest move'}
            value={dated.length > 0 ? formatDate(dated[dated.length - 1]) : '—'}
            note={dated.length > 1 ? `${daysBetween(dated[0], dated[dated.length - 1])} days after the first` : undefined}
          />
        </dl>
      )}
    </div>
  )
}
