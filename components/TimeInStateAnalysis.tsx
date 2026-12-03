'use client'

import { useMemo, useRef, useState } from 'react'
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, ResponsiveContainer, ReferenceArea } from 'recharts'
import { UNTYPED_ITEM_TYPE, cycleTimeFor, detectColumns, itemTypeOf, normaliseHeader, type CsvRow } from '@/lib/csv'
import { PERCENTILE_LINES, SHEET_INK } from '@/lib/colours'
import { timeInState, type StateEntry, type TimeColumn } from '@/lib/timeInState'
import { itemTrace, rowStateDays } from '@/lib/itemTrace'
import Reading from './Reading'
import ItemTracePanel, { TraceItemSelect } from './ItemTracePanel'
import WrappedTick from './WrappedTick'
import ExportPngButton from './ExportPngButton'
import ChartViewToggle, { ChartView, useEscapeToRestore } from './ChartViewToggle'
import { useIsClient } from './useIsClient'

const PS = PERCENTILE_LINES.map(line => line.p)

const CHART_MARGIN = { top: 20, right: 30, bottom: 20, left: 60 }

/** Half the width of a percentile mark, in px, either side of its column's centre. */
const MARK_HALF_WIDTH = 48

/** Width of a column's heat strip, in px: a little wider than its percentile marks. */
const STRIP_WIDTH = MARK_HALF_WIDTH * 2 + 24

/**
 * ReferenceArea spans the whole category band, so the strip is drawn narrower
 * and centred in it. Must always return an element.
 */
function HeatStrip({ onHover, ...props }: { onHover: (event: React.MouseEvent | null) => void; [key: string]: unknown }) {
  const { x, y, width, height, fill, fillOpacity } = props as { x?: number; y?: number; width?: number; height?: number; fill?: string; fillOpacity?: number }
  if ([x, y, width, height].some(v => typeof v !== 'number' || Number.isNaN(v))) return <g />
  const w = Math.min(STRIP_WIDTH, width!)
  return (
    <rect
      x={x! + (width! - w) / 2}
      y={y}
      width={w}
      height={height}
      fill={fill}
      fillOpacity={fillOpacity}
      stroke={SHEET_INK.stockRaised}
      strokeWidth={2}
      onMouseEnter={onHover}
      onMouseMove={onHover}
      onMouseLeave={() => onHover(null)}
    />
  )
}

/** "50th" from 0.5. */
function ordinal(p: number): string {
  return `${Math.round(p * 100)}th`
}

/** What a heat cell means: which percentiles bound it, the days it covers and the share of items that nominally fall in it. */
function bandReading(band: (typeof HEAT_BANDS)[number], column: TimeColumn, top: number) {
  const low = band.from === null ? 0 : column.percentiles[band.from]
  const high = band.to === null ? top : column.percentiles[band.to]
  const title = band.from === null
    ? `Below the ${ordinal(band.to!)} percentile`
    : band.to === null
      ? `Above the ${ordinal(band.from)} percentile`
      : `Between the ${ordinal(band.from)} and ${ordinal(band.to)} percentiles`
  const share = Math.round(((band.to ?? 1) - (band.from ?? 0)) * 100)
  return { column: column.label, title, range: `${low.toFixed(1)} to ${high.toFixed(1)} days`, share: `About ${share}% of items` }
}

/** Where a hover overlay sits in the plot, opening toward the centre. */
interface HoverPlace {
  x: number
  y: number
  flipX: boolean
  flipY: boolean
}

/**
 * The overlay sits beside the pointer, in plot coordinates. Recharts' own
 * Tooltip is not used: with two scatter series (items and percentile marks) it
 * resolved the hovered index against the wrong series and named the wrong item.
 */
function hoverPlace(event: { clientX: number; clientY: number }, box: DOMRect): HoverPlace {
  const x = event.clientX - box.left
  const y = event.clientY - box.top
  return { x, y, flipX: x > box.width / 2, flipY: y > box.height / 2 }
}

function placeStyle(place: HoverPlace): React.CSSProperties {
  return {
    left: place.x + (place.flipX ? -16 : 16),
    top: place.y + (place.flipY ? -16 : 16),
    transform: `translate(${place.flipX ? '-100%' : '0'}, ${place.flipY ? '-100%' : '0'})`,
  }
}

interface BandHover {
  reading: ReturnType<typeof bandReading>
  x: number
  y: number
  /** Open toward the plot's centre so the tooltip never runs off an edge. */
  flipX: boolean
  flipY: boolean
}

/**
 * The heat map behind each column, bottom to top, matching Aging WIP's bands:
 * the ink warms as a state's time passes more of its own history.
 */
const HEAT_BANDS = [
  { from: null, to: 0.5, fill: SHEET_INK.green, opacity: 0.06 },
  { from: 0.5, to: 0.75, fill: SHEET_INK.green, opacity: 0.14 },
  { from: 0.75, to: 0.85, fill: SHEET_INK.amber, opacity: 0.14 },
  { from: 0.85, to: 0.95, fill: SHEET_INK.amber, opacity: 0.26 },
  { from: 0.95, to: null, fill: SHEET_INK.red, opacity: 0.16 },
] as const

/** Several items can share a column and a day count; they draw as one dot sized by count. */
interface DotPoint {
  kind: 'dot'
  key: string
  column: string
  days: number
  entries: StateEntry[]
}

interface MarkPoint {
  kind: 'mark'
  column: string
  days: number
  name: string
  stroke: string
  dash: string
}

type PlotPoint = DotPoint | MarkPoint

/**
 * Column by column, so the category axis takes the file's state order (Recharts
 * orders categories by first appearance). Within a column, small groups come
 * last so they draw over the big ones.
 */
function dotPoints(columns: TimeColumn[]): DotPoint[] {
  const points: DotPoint[] = []
  for (const column of columns) {
    const start = points.length
    const byDays = new Map<number, StateEntry[]>()
    for (const entry of column.entries) {
      const bucket = byDays.get(entry.days)
      if (bucket) bucket.push(entry)
      else byDays.set(entry.days, [entry])
    }
    for (const [days, entries] of byDays) {
      points.push({ kind: 'dot', key: `${column.label}|${days}`, column: column.label, days, entries })
    }
    const sorted = points.splice(start).sort((a, b) => b.entries.length - a.entries.length)
    points.push(...sorted)
  }
  return points
}

function radiusForCount(count: number): number {
  if (count <= 1) return 6
  return 6 + 3 * Math.sqrt(count)
}

/** Recharts types shape props as unknown, so positions are narrowed here. Must always return an element. */
function PlotShape({ activeKey, traced, ...props }: { activeKey?: string | null; traced?: string | null; [key: string]: unknown }) {
  const { cx, cy, payload } = props as { cx?: number; cy?: number; payload?: PlotPoint }
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return <g />
  if (payload.kind === 'mark') {
    return (
      <line
        x1={cx - MARK_HALF_WIDTH}
        x2={cx + MARK_HALF_WIDTH}
        y1={cy}
        y2={cy}
        stroke={payload.stroke}
        strokeWidth={3}
        strokeDasharray={payload.dash}
      />
    )
  }
  // While an item is traced, its dots are ringed in ink and the rest stand back.
  const holdsTraced = traced ? payload.entries.some(entry => entry.id === traced) : false
  return (
    <circle
      cx={cx}
      cy={cy}
      r={radiusForCount(payload.entries.length) + (holdsTraced ? 2 : 0)}
      fill={SHEET_INK.green}
      fillOpacity={traced && !holdsTraced ? 0.25 : undefined}
      stroke={holdsTraced ? SHEET_INK.ink : undefined}
      strokeWidth={holdsTraced ? 3 : undefined}
      className={`scatter-dot${activeKey === payload.key ? ' scatter-dot--active' : ''}`}
      style={{ cursor: 'pointer' }}
    />
  )
}

function dayNoun(days: number): string {
  return days === 1 ? 'day' : 'days'
}

function PlotTooltip({ point }: { point: PlotPoint }) {
  if (point.kind === 'mark') {
    return (
      <div className="bg-white p-3 border-2 border-gray-300 rounded shadow-lg">
        <p className="font-bold" style={{ color: point.stroke }}>{point.name} percentile</p>
        <p className="text-sm text-gray-900">{point.days.toFixed(1)} days in {point.column}</p>
      </div>
    )
  }
  return (
    <div className="bg-white p-3 border-2 border-gray-300 rounded shadow-lg max-h-64 overflow-y-auto">
      <p className="font-semibold text-lg text-gray-900 mb-1">{point.days} {dayNoun(point.days)} in {point.column}</p>
      {point.entries.map(entry => (
        <p key={entry.id} className="font-bold text-blue-600">{entry.id}</p>
      ))}
    </div>
  )
}

/**
 * How many times the median the 85th percentile is, or null when the median is
 * zero. The median is no forecast; it is here to show the shape of the tail.
 * A big ratio is a state most items pass through quickly while a few get stuck;
 * a ratio near 1 is a state that is uniformly slow or fast.
 */
function tailRatio(column: TimeColumn): number | null {
  const median = column.percentiles[0.5]
  return median > 0 ? column.percentiles[0.85] / median : null
}

/** A state needs this many items before it is worth calling out, by its tail or as the slowest. */
const MIN_ITEMS_FOR_TAIL = 5

/**
 * The state items stay in longest: the highest 85th percentile among states
 * with enough items to trust it. One item that sat for a year is an anecdote,
 * not the state's behaviour.
 */
function slowestState(columns: TimeColumn[], unflagged: ReadonlySet<string>): TimeColumn | undefined {
  return columns
    .filter(column => column.entries.length >= MIN_ITEMS_FOR_TAIL && !unflagged.has(normaliseHeader(column.label)))
    .sort((a, b) => b.percentiles[0.85] - a.percentiles[0.85])[0]
}

/** Below this ratio no state is called out as stuck-prone. */
const NOTABLE_TAIL = 2

function summary(columns: TimeColumn[], itemCount: number, unflagged: ReadonlySet<string>, unflaggedLabels: string[]): string {
  const states = columns.filter(column => column.entries.length > 0)
  const slowest = slowestState(states, unflagged)
  const parts = [`${itemCount} finished ${itemCount === 1 ? 'item' : 'items'}.`]
  if (slowest) {
    parts.push(`The slowest state is ${slowest.label}: 85% of items spent ${slowest.percentiles[0.85].toFixed(1)} days or less there, the longest of any state with ${MIN_ITEMS_FOR_TAIL} or more items${unflaggedLabels.length > 0 ? `, not counting ${unflaggedLabels.join(', ')}` : ''}.`)
  }
  const uneven = states
    .filter(column => column.entries.length >= MIN_ITEMS_FOR_TAIL)
    .map(column => ({ column, ratio: tailRatio(column) }))
    .filter((entry): entry is { column: TimeColumn; ratio: number } => entry.ratio !== null && entry.ratio >= NOTABLE_TAIL)
    .sort((a, b) => b.ratio - a.ratio)[0]
  if (uneven) {
    const { column, ratio } = uneven
    parts.push(`The biggest tail is ${column.label}: its 85th percentile is ${ratio.toFixed(1)}× its median (${column.percentiles[0.85].toFixed(1)} against ${column.percentiles[0.5].toFixed(1)} days), so most items pass through quickly but a few get stuck there.`)
  }
  return parts.join(' ')
}

function readingNote(column: TimeColumn): string {
  // A tail over a handful of items is noise, so it is shown only where the Reading would call it out.
  const ratio = column.entries.length >= MIN_ITEMS_FOR_TAIL ? tailRatio(column) : null
  const tail = ratio === null ? '' : ` (tail ×${ratio.toFixed(1)})`
  return `85th · median ${column.percentiles[0.5].toFixed(1)} d${tail} · ${column.entries.length} ${column.entries.length === 1 ? 'item' : 'items'}`
}

interface TimeInStateAnalysisProps {
  data: CsvRow[]
  /** State keys (normalised names) left off the chart. */
  hiddenStates?: readonly string[]
  /** State keys never flagged as the slowest, such as the state where the work itself happens. */
  unflaggedStates?: readonly string[]
  onUnflaggedStatesChange?: (keys: string[]) => void
}

export default function TimeInStateAnalysis({ data, hiddenStates, unflaggedStates = [], onUnflaggedStatesChange }: TimeInStateAnalysisProps) {
  const isMounted = useIsClient()
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set())
  const [hoveredPoint, setHoveredPoint] = useState<string | null>(null)
  const [bandHover, setBandHover] = useState<BandHover | null>(null)
  const [pointHover, setPointHover] = useState<{ point: PlotPoint; place: HoverPlace } | null>(null)
  const [traced, setTraced] = useState<{ id: string; others: string[] } | null>(null)

  /** Recharts passes the hovered point (its fields spread, the datum under payload) and the mouse event. */
  const hoverPoint = (point: unknown, event: unknown) => {
    const datum = ((point as { payload?: PlotPoint })?.payload ?? point) as PlotPoint | undefined
    const box = chartRef.current?.getBoundingClientRect()
    const mouse = event as { clientX?: number; clientY?: number } | undefined
    if (!datum?.kind || !box || typeof mouse?.clientX !== 'number' || typeof mouse.clientY !== 'number') return
    setPointHover({ point: datum, place: hoverPlace({ clientX: mouse.clientX, clientY: mouse.clientY }, box) })
    setHoveredPoint(datum.kind === 'dot' ? datum.key : null)
  }
  const clearPointHover = () => {
    setPointHover(null)
    setHoveredPoint(null)
  }
  const [view, setView] = useState<ChartView>('normal')
  const maximised = view === 'maximised'
  const chartRef = useRef<HTMLDivElement>(null)

  useEscapeToRestore(view, () => setView('normal'))

  const result = useMemo(() => {
    const all = timeInState(data, PS)
    const hidden = new Set(hiddenStates ?? [])
    return { ...all, columns: all.columns.filter(column => !hidden.has(normaliseHeader(column.label))) }
  }, [data, hiddenStates])
  const labels = result.columns.map(column => column.label)
  const unflagged = useMemo(() => new Set(unflaggedStates), [unflaggedStates])
  const unflaggedLabels = result.columns.filter(column => unflagged.has(normaliseHeader(column.label))).map(column => column.label)
  const slowest = useMemo(() => slowestState(result.columns, unflagged), [result, unflagged])
  const dots = useMemo(() => dotPoints(result.columns), [result])
  const marks = useMemo(() => result.columns
    .filter(column => column.entries.length > 0)
    .flatMap(column => PERCENTILE_LINES.filter(line => !hidden.has(line.p)).map((line): MarkPoint => ({
      kind: 'mark',
      column: column.label,
      days: column.percentiles[line.p],
      name: line.name,
      stroke: line.stroke,
      dash: line.dash,
    }))), [result, hidden])

  // Finished items by id, for the trace: the same rows the chart's dots come from.
  const finished = useMemo(() => {
    const columnMap = detectColumns(data)
    const byId = new Map<string, { row: CsvRow; cycleTime: number; itemType: string }>()
    if (!columnMap.id) return byId
    for (const row of data) {
      const cycleTime = cycleTimeFor(row, columnMap)
      const id = String(row[columnMap.id] ?? '').trim()
      if (cycleTime === null || !id || byId.has(id)) continue
      const itemType = (columnMap.itemType && itemTypeOf(row, columnMap.itemType)) || UNTYPED_ITEM_TYPE
      byId.set(id, { row, cycleTime, itemType })
    }
    return byId
  }, [data])
  // A filter can drop the traced item; the trace goes with it.
  const tracedItem = traced ? finished.get(traced.id) : undefined
  const trace = useMemo(
    () => (traced && tracedItem ? itemTrace(result.columns, rowStateDays(tracedItem.row, data), null) : null),
    [traced, tracedItem, result, data]
  )
  const tracedId = trace ? traced!.id : null
  const traceIds = useMemo(() => [...finished.keys()].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })), [finished])

  /** A click on a dot traces its first item and offers the rest; a mark click does nothing. */
  const clickPoint = (point: unknown) => {
    const datum = ((point as { payload?: PlotPoint })?.payload ?? point) as PlotPoint | undefined
    if (datum?.kind !== 'dot') return
    const ids = datum.entries.map(entry => entry.id)
    const keep = tracedId && ids.includes(tracedId) ? tracedId : ids[0]
    setTraced({ id: keep, others: ids.filter(id => id !== keep) })
  }
  const pickTraced = (id: string | null) => setTraced(id ? { id, others: traced?.others.includes(id) ? [traced.id, ...traced.others].filter(other => other !== id) : [] } : null)

  const yMax = Math.ceil(Math.max(1, ...dots.map(dot => dot.days)) * 1.1)
  const hasData = dots.length > 0

  const toggle = (p: number) => setHidden(prev => {
    const next = new Set(prev)
    if (next.has(p)) next.delete(p)
    else next.add(p)
    return next
  })

  return (
    <div className={maximised
      ? 'fixed inset-0 z-40 flex flex-col overflow-auto bg-gray-50 p-6 pt-20'
      : 'sheet-panel p-6'}>
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-2xl font-bold tracking-[0.08em] text-gray-900">Time Spent in State</h2>
        <div className="flex items-center gap-2">
          {isMounted && hasData && (
            <ExportPngButton targetRef={chartRef} filename="time-spent-in-state.png" />
          )}
          <ChartViewToggle view={view} onChange={setView} />
        </div>
      </div>
      {!maximised && (
        <p className="text-gray-600 mb-6">
          How many days finished items spent in each workflow state, with a percentile heat map per state.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4 mb-3 text-sm text-gray-700">
        {hasData && traceIds.length > 0 && (
          <TraceItemSelect ids={traceIds} value={tracedId} onChange={pickTraced} className="" />
        )}
        <span>Percentiles</span>
        {PERCENTILE_LINES.map(line => (
          <label key={line.name} className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!hidden.has(line.p)}
              onChange={() => toggle(line.p)}
              className="h-4 w-4"
              style={{ accentColor: line.stroke }}
            />
            <svg width="20" height="4" aria-hidden="true">
              <line x1="0" y1="2" x2="20" y2="2" stroke={line.stroke} strokeWidth={2} strokeDasharray={line.dash} />
            </svg>
            {line.name}
          </label>
        ))}
      </div>

      <div className={maximised ? 'flex flex-1 min-h-[16rem] w-full gap-4' : 'flex h-[40rem] w-full gap-4'}>
      <div ref={chartRef} className="sheet-plot relative h-full min-w-0 flex-1 select-none">
        {bandHover && (
          <div
            className="pointer-events-none absolute z-10 bg-white p-3 border-2 border-gray-300 rounded shadow-lg text-sm"
            style={placeStyle(bandHover)}
          >
            <p className="font-bold text-gray-900">{bandHover.reading.title}</p>
            <p className="text-gray-700">{bandHover.reading.range} in {bandHover.reading.column}</p>
            <p className="text-xs text-gray-500 mt-1">{bandHover.reading.share}</p>
          </div>
        )}
        {pointHover && !bandHover && (
          <div className="pointer-events-none absolute z-10" style={placeStyle(pointHover.place)}>
            <PlotTooltip point={pointHover.point} />
          </div>
        )}
        {isMounted && hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={CHART_MARGIN}>
              <CartesianGrid strokeDasharray="3 3" stroke={SHEET_INK.rule} vertical={false} />
              <XAxis
                dataKey="column"
                type="category"
                allowDuplicatedCategory={false}
                domain={labels}
                ticks={labels}
                interval={0}
                tick={WrappedTick}
                height={48}
              />
              <YAxis
                dataKey="days"
                type="number"
                domain={[0, yMax]}
                allowDecimals={false}
                // A 0-day dot would otherwise sit on the axis and cover its column label.
                padding={{ bottom: 16 }}
                label={{ value: 'Days in state', angle: -90, position: 'insideLeft', style: { textAnchor: 'middle', fill: SHEET_INK.inkSoft } }}
                tick={{ fill: SHEET_INK.inkSoft }}
              />
              {/* A heat strip per state, cell edges at that state's own percentiles. A sheet-coloured stroke parts the cells. */}
              {result.columns.filter(column => column.entries.length > 0).flatMap(column => {
                const top = Math.max(...column.entries.map(entry => entry.days))
                return HEAT_BANDS.map(band => (
                <ReferenceArea
                  key={`${column.label}-${band.from}`}
                  x1={column.label}
                  x2={column.label}
                  y1={band.from === null ? 0 : column.percentiles[band.from]}
                  // The top cell stops at the state's longest stay, so its height is that state's tail, not the chart's.
                  y2={band.to === null ? top : column.percentiles[band.to]}
                  fill={band.fill}
                  fillOpacity={band.opacity}
                  shape={(props: unknown) => (
                    <HeatStrip
                      {...(props as object)}
                      onHover={event => {
                        const box = chartRef.current?.getBoundingClientRect()
                        setBandHover(event && box ? { reading: bandReading(band, column, top), ...hoverPlace(event, box) } : null)
                      }}
                    />
                  )}
                  ifOverflow="hidden"
                />
                ))
              })}
              <Scatter
                name="Items"
                data={dots}
                dataKey="days"
                shape={(props: unknown) => <PlotShape {...(props as object)} activeKey={hoveredPoint} traced={tracedId} />}
                isAnimationActive={false}
                onClick={(point: unknown) => clickPoint(point)}
                onMouseEnter={(point: unknown, _index: number, event: unknown) => hoverPoint(point, event)}
                onMouseMove={(point: unknown, _index: number, event: unknown) => hoverPoint(point, event)}
                onMouseLeave={clearPointHover}
              />
              <Scatter
                name="Percentiles"
                data={marks}
                dataKey="days"
                shape={(props: unknown) => <PlotShape {...(props as object)} />}
                isAnimationActive={false}
                onMouseEnter={(point: unknown, _index: number, event: unknown) => hoverPoint(point, event)}
                onMouseMove={(point: unknown, _index: number, event: unknown) => hoverPoint(point, event)}
                onMouseLeave={clearPointHover}
              />
            </ScatterChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex flex-col items-center justify-center h-full">
            <p className="text-gray-500">{!isMounted ? 'Loading chart...' : 'No finished items with days per state match the current filter'}</p>
          </div>
        )}
      </div>
      {trace && tracedItem && hasData && (
        <ItemTracePanel
          itemId={tracedId!}
          detail={`${tracedItem.itemType === UNTYPED_ITEM_TYPE ? 'Finished' : `${tracedItem.itemType}, finished`} in ${tracedItem.cycleTime} ${dayNoun(tracedItem.cycleTime)}`}
          trace={trace}
          others={traced!.others}
          onSelect={id => pickTraced(id)}
          onClose={() => setTraced(null)}
        />
      )}
      </div>

      {!maximised && hasData && (
        <>
          <dl className="mt-6 grid grid-cols-2 border-l border-t border-gray-300 md:grid-cols-3">
            {result.columns.map(column => (
              <Reading
                key={column.label}
                label={column.label}
                value={column.entries.length > 0 ? `${column.percentiles[0.85].toFixed(1)} d` : '—'}
                note={readingNote(column)}
                ink={column === slowest ? 'text-red-700' : undefined}
                flag={column === slowest ? 'Slowest' : undefined}
                action={column === slowest && onUnflaggedStatesChange ? (
                  <button
                    type="button"
                    onClick={() => onUnflaggedStatesChange([...unflaggedStates, normaliseHeader(column.label)])}
                    className="text-blue-600 underline hover:text-blue-800"
                  >
                    Don&apos;t flag this state
                  </button>
                ) : undefined}
              />
            ))}
          </dl>
          {unflaggedLabels.length > 0 && onUnflaggedStatesChange && (
            <p className="mt-2 text-xs text-gray-500">
              Never flagged as slowest: {unflaggedLabels.join(', ')}.{' '}
              <button
                type="button"
                onClick={() => onUnflaggedStatesChange([])}
                className="text-blue-600 underline hover:text-blue-800"
              >
                Flag every state again
              </button>
            </p>
          )}
          <div className="mt-4 border-t border-gray-300 pt-3 text-sm text-gray-700">
            <span className="sheet-figure mr-2 text-xs uppercase tracking-[0.12em] text-gray-400">Reading</span>
            <p className="mt-1">{summary(result.columns, result.itemCount, unflagged, unflaggedLabels)}</p>
          </div>
          <div className="mt-6 text-sm text-gray-600 space-y-2">
            <p>
              <strong>Reading it:</strong> each dot is the days finished items spent in one state; a bigger dot is several items with the same count. Behind each column is a heat map of that state&apos;s own percentiles: green below the 75th, amber from the 75th to the 95th, red past the 95th. A tall red cell is a state with a long tail. Under each reading, the tail figure is the 85th percentile divided by the median: near 1, the state is uniformly quick or slow; well above 1, most items pass through quickly and a few get stuck. The median is there for that comparison, not as a forecast. An item with a blank cell for a state is left out of that column only.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
