'use client'

import { useMemo, useRef, useState } from 'react'
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, ResponsiveContainer, ReferenceArea, ReferenceLine } from 'recharts'
import { UNTYPED_ITEM_TYPE, detectColumns, normaliseHeader, formatDate, toInProgressItems, toWorkItems, type CsvRow } from '@/lib/csv'
import { MIN_PACE_ITEMS, agingBands, agingItems, bandIndex, cumulativeExitAges, olderThan, paceBands, stayDays, type AgingBands, type AgingItem, type ExitAges } from '@/lib/aging'
import { SHEET_INK } from '@/lib/colours'
import { TRACE_PERCENTILES, finishedRows, itemTrace, rowStateDays } from '@/lib/itemTrace'
import { timeInState } from '@/lib/timeInState'
import ItemTracePanel, { TraceItemSelect } from './ItemTracePanel'
import Reading from './Reading'
import { DEFAULT_SLE_DAYS } from '@/lib/sle'
import TypeColourControl from './TypeColourControl'
import WrappedTick from './WrappedTick'
import ExportPngButton from './ExportPngButton'
import ChartViewToggle, { ChartView, useEscapeToRestore } from './ChartViewToggle'
import { useIsClient } from './useIsClient'

interface AgingWipAnalysisProps {
  data: CsvRow[]
  /** Workflow states in order, for files that know them. Columns follow it; states it lacks come first. */
  stateOrder?: string[]
  /** State keys (normalised names) whose open items are left off the chart. */
  hiddenStates?: readonly string[]
  /** Colour per item type, keyed by the file's full type list. Absent for files with no item_type column. */
  typeColours?: Record<string, string>
  onTypeColourChange?: (type: string, colour: string) => void
  onResetTypeColours?: () => void
  /**
   * Days per state (normalised name) for one item up to a moment, for files
   * that log transitions. Without it the trace reads the row's state columns,
   * which a per-item file may leave blank for open items.
   */
  stateDaysFor?: (id: string, until: number) => Record<string, number> | null
  /**
   * Per finished item, its age when it last left each state, for files that
   * log transitions. Without it, ages are run up from the row's state columns.
   */
  exitAges?: ReadonlyMap<string, ExitAges>
  /** When each open item entered the state it sits in now, for files that log transitions. */
  enteredAt?: ReadonlyMap<string, number>
}

/** One mark on the chart. Several open items can share a type and an age. */
interface PlotPoint {
  key: string
  column: string
  ageDays: number
  items: AgingItem[]
  fill: string
  /** Its items have sat in their current state past the stalled threshold. */
  stalled: boolean
}

/** Column label for a file with no item_type column, in place of the (Untyped) sentinel. */
const SINGLE_COLUMN = 'Work in progress'

/** Column for an open item whose file gives no state. */
const NO_STATE = '(No state)'

type GroupBy = 'state' | 'type'

/** Days in one state before an item counts as stalled, until the user sets their own. */
const DEFAULT_STALLED_DAYS = 5

/** Per state: each column read against the ages finished items left that state at. Process: one set of bands from cycle time. */
type BandMode = 'state' | 'process'

const CHART_MARGIN = { top: 20, right: 136, bottom: 20, left: 60 }

const DEFAULT_POINT_COLOUR = SHEET_INK.green

/**
 * The bands an open item's age is read against, bottom to top. Ink deepens as
 * an item ages past more of the finished work: below the median is the process
 * ink, past the 85th is a caution, past the 95th is a deviation.
 */
const BAND_LINES = [
  { key: 'p50', name: '50th', stroke: SHEET_INK.inkSoft, dash: '2 4' },
  { key: 'p75', name: '75th', stroke: SHEET_INK.green, dash: '8 3' },
  { key: 'p85', name: '85th', stroke: SHEET_INK.blue, dash: '5 5' },
  { key: 'p95', name: '95th', stroke: SHEET_INK.red, dash: '12 4' },
] as const satisfies readonly { key: keyof AgingBands; name: string; stroke: string; dash: string }[]

const BAND_FILLS = [
  { from: null, to: 'p50', fill: SHEET_INK.green, opacity: 0.06 },
  { from: 'p50', to: 'p75', fill: SHEET_INK.green, opacity: 0.12 },
  { from: 'p75', to: 'p85', fill: SHEET_INK.amber, opacity: 0.12 },
  { from: 'p85', to: 'p95', fill: SHEET_INK.amber, opacity: 0.22 },
  { from: 'p95', to: null, fill: SHEET_INK.red, opacity: 0.14 },
] as const satisfies readonly { from: keyof AgingBands | null; to: keyof AgingBands | null; fill: string; opacity: number }[]

/**
 * With an SLE set, the target is the one line that matters, so the percentile
 * bands give way to two: inside the target and past it. The percentile lines
 * stay as thin references to where finished work landed.
 */
const SLE_FILLS = [
  { below: true, fill: SHEET_INK.green, opacity: 0.08 },
  { below: false, fill: SHEET_INK.red, opacity: 0.14 },
] as const

/** YYYY-MM-DD from local date parts. toISOString would shift the day by the timezone offset. */
function toInputValue(epoch: number): string {
  const date = new Date(epoch)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Local midnight for a YYYY-MM-DD input. new Date(str) would read it as UTC. */
function fromInputValue(value: string): number | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
}

function todayMs(): number {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

function radiusForCount(count: number): number {
  if (count <= 1) return 6
  return 6 + 3 * Math.sqrt(count)
}

function groupPlotPoints(items: AgingItem[], columnOf: (item: AgingItem) => string, stalled: ReadonlySet<string>, typeColours?: Record<string, string>): PlotPoint[] {
  const groups = new Map<string, AgingItem[]>()
  for (const item of items) {
    const key = `${columnOf(item)}|${item.itemType}|${item.ageDays}|${stalled.has(item.id)}`
    const bucket = groups.get(key)
    if (bucket) bucket.push(item)
    else groups.set(key, [item])
  }

  return [...groups.values()]
    .map(bucket => {
      const first = bucket[0]
      return {
        key: `${columnOf(first)}-${first.itemType}-${first.ageDays}-${stalled.has(first.id)}`,
        column: columnOf(first),
        ageDays: first.ageDays,
        items: bucket,
        fill: typeColours?.[first.itemType] ?? DEFAULT_POINT_COLOUR,
        stalled: stalled.has(first.id),
      }
    })
    .sort((a, b) => a.items.length - b.items.length)
}

/**
 * Recharts hands `shape` a props bag it types as `unknown`, so the positioning
 * fields are narrowed here rather than declared. Must always return an element.
 */
function AgingDot({ activeKey, traced, ...props }: { activeKey?: string | null; traced?: string | null; [key: string]: unknown }) {
  const { cx, cy, payload } = props as { cx?: number; cy?: number; payload?: PlotPoint }
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return <g />
  // While an item is traced, its dot is ringed in ink and the rest stand back.
  const holdsTraced = traced ? payload.items.some(item => item.id === traced) : false
  const r = radiusForCount(payload.items.length) + (holdsTraced ? 2 : 0)
  const dim = traced && !holdsTraced ? 0.25 : undefined
  const className = `scatter-dot${activeKey === payload.key ? ' scatter-dot--active' : ''}`
  // A stalled item is a square, so it stands out from its column without a new colour.
  const mark = payload.stalled ? (
    <rect
      x={cx - r}
      y={cy - r}
      width={r * 2}
      height={r * 2}
      fill={payload.fill}
      fillOpacity={dim}
      stroke={holdsTraced ? SHEET_INK.ink : SHEET_INK.red}
      strokeWidth={holdsTraced ? 3 : 2}
      className={className}
      data-key={payload.key}
      style={{ cursor: 'pointer' }}
    />
  ) : (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill={payload.fill}
      fillOpacity={dim}
      stroke={holdsTraced ? SHEET_INK.ink : undefined}
      strokeWidth={holdsTraced ? 3 : undefined}
      className={className}
      data-key={payload.key}
      style={{ cursor: 'pointer' }}
    />
  )
  if (payload.items.length === 1) return mark
  // Several items share this age: the count is printed on the mark, so a projected chart can be read without hovering.
  return (
    <g>
      {mark}
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={12}
        fontWeight={700}
        fill={SHEET_INK.stockRaised}
        fillOpacity={dim}
        pointerEvents="none"
      >
        {payload.items.length}
      </text>
    </g>
  )
}

const DAY_MS = 86400000

/** Where an age sits against a state's pace bands, by bandIndex. */
const PACE_WORDS = ['inside the 50th percentile', 'past the 50th percentile', 'past the 75th percentile', 'past the 85th percentile', 'past the 95th percentile'] as const

function AgingTooltip({
  active,
  payload,
  pace,
  stays,
}: {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: PlotPoint }>
  /** Days each item has sat in its current state, by id. */
  stays?: ReadonlyMap<string, number>
  /** Pace bands by state key, when the chart is showing them. */
  pace?: Record<string, AgingBands> | null
}) {
  if (!active || !payload?.[0]?.payload) return null
  const point = payload[0].payload
  const state = point.items[0].currentState
  const stateBands = state ? pace?.[normaliseHeader(state)] : undefined
  return (
    <div className="bg-white p-3 border-2 border-gray-300 rounded shadow-lg max-h-64 overflow-y-auto">
      {point.items.map(item => (
        <p key={item.id} className="font-bold text-blue-600">{item.id}</p>
      ))}
      <p className="font-semibold text-lg text-gray-900 mt-1">{point.ageDays} days old</p>
      {point.items[0].currentState && (
        <p className="text-sm text-gray-700">
          Now in {point.items[0].currentState}
          {stays?.has(point.items[0].id) && `, for ${stays.get(point.items[0].id)} ${stays.get(point.items[0].id) === 1 ? 'day' : 'days'}`}
          {point.stalled && <span className="ml-2 border border-red-700 px-1 text-xs font-bold uppercase tracking-[0.1em] text-red-700">Stalled</span>}
        </p>
      )}
      {state && stateBands && (
        <p className="text-sm text-gray-700">
          Pace in {state}: {PACE_WORDS[bandIndex(point.ageDays, stateBands)]}. 85% of finished items had left it by day {stateBands.p85.toFixed(1)}.
        </p>
      )}
      <p className="text-xs text-gray-500 mt-1">Started: {formatDate(point.items[0].startDate)}</p>
    </div>
  )
}

function itemNoun(count: number): string {
  return count === 1 ? 'item is' : 'items are'
}

function agingSummary(items: AgingItem[], bands: AgingBands, completedCount: number): string {
  const count = items.length
  const noun = itemNoun(count)
  if (completedCount === 0) {
    return `${count} ${noun} in progress. Nothing has completed in the selected window, so there are no cycle times to read the ages against.`
  }
  const past85 = olderThan(items, bands.p85).length
  const past95 = olderThan(items, bands.p95).length
  const oldest = items[0]
  const against = `85% of completed items finished within ${bands.p85.toFixed(1)} days.`
  if (past85 === 0) {
    return `${count} ${noun} in progress and none has yet reached the 85th percentile. ${against} The oldest, ${oldest.id}, is ${oldest.ageDays} days old.`
  }
  const tail = past95 > 0 ? ` ${past95} ${past95 === 1 ? 'is' : 'are'} past the 95th.` : ''
  return `${count} ${noun} in progress. ${past85} ${past85 === 1 ? 'has' : 'have'} already run longer than the 85th percentile.${tail} ${against} The oldest, ${oldest.id}, is ${oldest.ageDays} days old.`
}

/** Items older than their state's 85th pace percentile: they are slower through it than 85% of finished work. */
function paceSummary(items: AgingItem[], pace: Record<string, AgingBands>): string {
  const behind = items.filter(item => {
    const bands = item.currentState ? pace[normaliseHeader(item.currentState)] : undefined
    return bands !== undefined && item.ageDays > bands.p85
  })
  if (behind.length === 0) return 'Every item is inside the 85th pace percentile for the state it is in.'
  const named = behind.slice(0, 3).map(item => `${item.id} in ${item.currentState}`).join(', ')
  const more = behind.length > 3 ? ` and ${behind.length - 3} more` : ''
  return `${behind.length} ${behind.length === 1 ? 'item is' : 'items are'} older than 85% of finished items were when they left the same state: ${named}${more}.`
}

/** Which open items need a conversation first, by whatever the chart is reading ages against. */
interface Risk {
  label: string
  note: string
  items: AgingItem[]
}

function riskOf(items: AgingItem[], mode: { sleDays: number | null; pace: Record<string, AgingBands> | null; bands: AgingBands | null }): Risk | null {
  if (mode.sleDays !== null) {
    const sle = mode.sleDays
    return { label: 'Past the SLE', note: `older than ${sle} d`, items: olderThan(items, sle) }
  }
  if (mode.pace) {
    const pace = mode.pace
    return {
      label: 'Behind pace',
      note: 'past their state\'s 85th',
      items: items.filter(item => {
        const bands = item.currentState ? pace[normaliseHeader(item.currentState)] : undefined
        return bands !== undefined && item.ageDays > bands.p85
      }),
    }
  }
  if (mode.bands) return { label: 'Past the 85th', note: `older than ${mode.bands.p85.toFixed(1)} d`, items: olderThan(items, mode.bands.p85) }
  return null
}

/** The state holding the most at-risk items, or null when none have a state. */
function mostAtRisk(risky: AgingItem[]): { state: string; count: number } | null {
  const counts = new Map<string, number>()
  for (const item of risky) {
    if (item.currentState) counts.set(item.currentState, (counts.get(item.currentState) ?? 0) + 1)
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0]
  return top ? { state: top[0], count: top[1] } : null
}

function stalledSummary(stalled: AgingItem[], stalledDays: number): string {
  if (stalled.length === 0) return ''
  const named = stalled.slice(0, 3).map(item => item.id).join(', ')
  const more = stalled.length > 3 ? ` and ${stalled.length - 3} more` : ''
  return ` ${stalled.length} ${stalled.length === 1 ? 'has' : 'have'} sat in one state for more than ${stalledDays} days: ${named}${more}.`
}

/** Age is inclusive and the SLE is a ceiling, so an item on the target day is still inside it. */
function sleSummary(items: AgingItem[], sleDays: number): string {
  const count = items.length
  const past = olderThan(items, sleDays)
  const oldest = items[0]
  if (past.length === 0) {
    return `${count} ${itemNoun(count)} in progress and all are inside the ${sleDays}-day SLE. The oldest, ${oldest.id}, is ${oldest.ageDays} days old.`
  }
  const over = past[0].ageDays - sleDays
  return `${count} ${itemNoun(count)} in progress. ${past.length} ${past.length === 1 ? 'has' : 'have'} already run past the ${sleDays}-day SLE. The oldest, ${oldest.id}, is ${oldest.ageDays} days old, ${over} ${over === 1 ? 'day' : 'days'} over it.`
}

export default function AgingWipAnalysis({
  data,
  stateOrder,
  hiddenStates,
  typeColours,
  onTypeColourChange,
  onResetTypeColours,
  stateDaysFor,
  exitAges,
  enteredAt,
}: AgingWipAnalysisProps) {
  const isMounted = useIsClient()
  const [asOf, setAsOf] = useState<number>(() => todayMs())
  const [showSle, setShowSle] = useState(false)
  const [sleDays, setSleDays] = useState(DEFAULT_SLE_DAYS)
  const [hoveredPoint, setHoveredPoint] = useState<string | null>(null)
  // at: when the item was picked, so an open item's current stay is counted to then, not re-read each render.
  const [traced, setTraced] = useState<{ id: string; others: string[]; at: number } | null>(null)
  const [groupChoice, setGroupChoice] = useState<GroupBy>('state')
  const [bandMode, setBandMode] = useState<BandMode>('state')
  const [showStalled, setShowStalled] = useState(true)
  const [stalledDays, setStalledDays] = useState(DEFAULT_STALLED_DAYS)
  const readingsRef = useRef<HTMLDListElement>(null)
  // The item tooltip, drawn by hand: Recharts' own lost track of the mark under the pointer and stayed up after it left.
  const [hover, setHover] = useState<{ point: PlotPoint; x: number; y: number; flipX: boolean; flipY: boolean } | null>(null)
  const [cursor, setCursor] = useState<{ top: number; left: number; width: number; days: number } | null>(null)
  const [view, setView] = useState<ChartView>('normal')
  const maximised = view === 'maximised'
  const chartRef = useRef<HTMLDivElement>(null)

  useEscapeToRestore(view, () => setView('normal'))

  const { items, bands, completedCount, columns, plotPoints, hasStates, hiddenCount, stays, stalled } = useMemo(() => {
    const columnMap = detectColumns(data)
    const completed = toWorkItems(data, columnMap)
    const allItems = agingItems(toInProgressItems(data, columnMap), asOf)
    // Hidden states drop their open items; percentiles still read every completed item.
    const hidden = new Set(hiddenStates ?? [])
    const items = allItems.filter(item => !item.currentState || !hidden.has(normaliseHeader(item.currentState)))
    const typeOrder = Object.keys(typeColours ?? {})
    const typed = typeOrder.length > 0 && Boolean(columnMap.itemType)
    const hasStates = items.some(item => item.currentState)
    let columns: string[]
    let columnOf: (item: AgingItem) => string
    if (hasStates && groupChoice === 'state') {
      // One column per state with open work, in workflow order: the board, left to right.
      const stateOf = (item: AgingItem) => item.currentState ?? NO_STATE
      const order = stateOrder ?? []
      const open = [...new Set(items.map(stateOf))]
      const known = order.filter(state => open.includes(state))
      columns = [...open.filter(state => !order.includes(state)).sort(), ...known]
      columnOf = stateOf
    } else {
      // One column per type with open work, in the file's type order so columns
      // do not shuffle as the filter changes. A file with no types gets one column.
      const open = new Set(items.map(item => item.itemType))
      columns = typed ? typeOrder.filter(type => open.has(type)) : [SINGLE_COLUMN]
      columnOf = item => (typed ? item.itemType : SINGLE_COLUMN)
    }
    const stays = stayDays(items, data, asOf, enteredAt)
    const stalled = new Set(showStalled ? items.filter(item => (stays.get(item.id) ?? 0) > stalledDays).map(item => item.id) : [])
    return {
      stays,
      stalled,
      items,
      bands: agingBands(completed),
      completedCount: completed.length,
      columns,
      // Recharts orders categories by first appearance, so points go column by column.
      // The sort is stable, so small groups still draw over big ones within a column.
      plotPoints: groupPlotPoints(items, columnOf, stalled, typed ? typeColours : undefined)
        .sort((a, b) => columns.indexOf(a.column) - columns.indexOf(b.column)),
      hasStates,
      hiddenCount: allItems.length - items.length,
    }
  }, [data, asOf, typeColours, stateOrder, hiddenStates, groupChoice, enteredAt, showStalled, stalledDays])

  // Pace bands per state, from the ages finished items left each state at.
  const pace = useMemo(() => {
    const finished = finishedRows(data)
    return paceBands([...finished].map(([id, { row }]) => exitAges?.get(id) ?? cumulativeExitAges(row, data)))
  }, [data, exitAges])
  const byState = hasStates && groupChoice === 'state'
  const pacedColumns = byState ? columns.filter(column => pace[normaliseHeader(column)]) : []
  const unpacedColumns = byState ? columns.filter(column => column !== NO_STATE && !pace[normaliseHeader(column)]) : []
  const usePace = !showSle && bandMode === 'state' && pacedColumns.length > 0

  const paceTop = usePace ? Math.max(...pacedColumns.map(column => pace[normaliseHeader(column)].p95)) : 0
  // The SLE is a target, not data, so it has to be pulled into the range or it draws off the chart.
  /**
   * Where the pointer sits on the age axis. The plot area is read off the
   * chart's own clip rect, so it follows the margins and axis sizes Recharts
   * settled on.
   */
  const moveCursor = (event: React.MouseEvent<HTMLDivElement>) => {
    // The tooltip follows the mark under the pointer, read from the DOM on every move. Recharts
    // redraws its marks as the pointer moves and its enter and leave events miss some of them.
    const chartBox = event.currentTarget.getBoundingClientRect()
    const mark = event.target instanceof Element ? event.target.closest('.scatter-dot') : null
    const point = mark ? plotPoints.find(entry => entry.key === mark.getAttribute('data-key')) : undefined
    if (point) {
      const hx = event.clientX - chartBox.left
      const hy = event.clientY - chartBox.top
      // Open toward the plot's centre so the tooltip never runs off an edge.
      setHover({ point, x: hx, y: hy, flipX: hx > chartBox.width / 2, flipY: hy > chartBox.height / 2 })
      setHoveredPoint(point.key)
    } else {
      setHover(null)
      setHoveredPoint(null)
    }
    const svg = event.currentTarget.querySelector('svg.recharts-surface')
    const plot = svg?.querySelector('clipPath rect')
    if (!svg || !plot) return setCursor(null)
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(name => Number(plot.getAttribute(name)))
    const svgBox = svg.getBoundingClientRect()
    const box = event.currentTarget.getBoundingClientRect()
    const px = event.clientX - svgBox.left
    const py = event.clientY - svgBox.top
    if (!(height > 0) || px < x || px > x + width || py < y || py > y + height) return setCursor(null)
    setCursor({
      top: svgBox.top - box.top + py,
      left: svgBox.left - box.left + x,
      width,
      days: Math.round(yMax * (1 - (py - y) / height)),
    })
  }

  const yMax = Math.ceil(Math.max(items[0]?.ageDays ?? 0, bands.p95, paceTop, showSle ? sleDays : 0, 1) * 1.1)

  // Finished items' days per shown state, which a traced item's days are read against.
  const stateHistory = useMemo(() => {
    const hidden = new Set(hiddenStates ?? [])
    return timeInState(data, TRACE_PERCENTILES).columns.filter(column => !hidden.has(normaliseHeader(column.label)))
  }, [data, hiddenStates])
  const traceable = stateHistory.length > 0 || Boolean(stateDaysFor)

  // A filter, a hidden state or a new as-of date can drop the traced item; the trace goes with it.
  const tracedItem = traced ? items.find(item => item.id === traced.id) : undefined
  const trace = useMemo(() => {
    if (!tracedItem) return null
    // Time in the current state runs to the end of the as-of day, but not past now.
    const until = Math.min(traced!.at, asOf + DAY_MS)
    const idColumn = detectColumns(data).id
    const row = idColumn ? data.find(entry => String(entry[idColumn] ?? '').trim() === tracedItem.id) : undefined
    const days = stateDaysFor?.(tracedItem.id, until) ?? (row ? rowStateDays(row, data) : {})
    return itemTrace(stateHistory, days, tracedItem.currentState ?? '')
  }, [traced, tracedItem, asOf, data, stateDaysFor, stateHistory])
  const tracedId = trace ? traced!.id : null
  const traceIds = useMemo(() => items.map(item => item.id).sort((x, y) => x.localeCompare(y, undefined, { numeric: true })), [items])

  /** A click on a dot traces its first item and offers the rest. */
  const clickPoint = (point: unknown) => {
    const datum = ((point as { payload?: PlotPoint })?.payload ?? point) as PlotPoint | undefined
    if (!datum?.items) return
    const ids = datum.items.map(item => item.id)
    const keep = tracedId && ids.includes(tracedId) ? tracedId : ids[0]
    setTraced({ id: keep, others: ids.filter(id => id !== keep), at: Date.now() })
    // Opening the trace narrows the plot; the cursor is re-measured on the next move.
    setCursor(null)
  }
  const pickTraced = (id: string | null) => setTraced(id ? { id, others: traced?.others.includes(id) ? [traced.id, ...traced.others].filter(other => other !== id) : [], at: Date.now() } : null)

  const bandEdge = (key: keyof AgingBands | null, fallback: number) => (key === null ? fallback : bands[key])

  return (
    <div className={maximised
      ? 'fixed inset-0 z-40 flex flex-col overflow-auto bg-gray-50 p-6 pt-20'
      : 'sheet-panel p-6'}>
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-2xl font-bold tracking-[0.08em] text-gray-900">Aging Work In Progress</h2>
        <div className="flex items-center gap-2">
          {isMounted && items.length > 0 && (
            <ExportPngButton targetRef={chartRef} appendRef={readingsRef} filename="aging-work-in-progress.png" />
          )}
          <ChartViewToggle view={view} onChange={setView} />
        </div>
      </div>

      {/* The control block: a ruled strip of the operator's settings, seated
          under the field's heading the way a form groups its entry boxes. */}
      <div className="mb-4 flex flex-wrap items-center gap-x-6 border-y border-gray-300 bg-gray-100/60 px-3 pt-3">
        {/* Age depends on the day it is read. A file exported last week reads
            truer against its export date than against today. */}
        <label className="flex items-center gap-2 mb-4 text-sm text-gray-700">
          <span>Age as of</span>
          <input
            type="date"
            value={toInputValue(asOf)}
            onChange={e => {
              const next = fromInputValue(e.target.value)
              if (next !== null) setAsOf(next)
            }}
            className="px-2 py-1 border border-gray-300 rounded bg-white"
          />
          {asOf !== todayMs() && (
            <button
              type="button"
              onClick={() => setAsOf(todayMs())}
              className="text-blue-600 underline hover:text-blue-800"
            >
              Today
            </button>
          )}
        </label>
        {hasStates && (
          <label className="flex items-center gap-2 mb-4 text-sm text-gray-700">
            <span>Columns</span>
            <select
              value={groupChoice}
              onChange={e => setGroupChoice(e.target.value as GroupBy)}
              className="px-2 py-1 border border-gray-300 rounded bg-white"
            >
              <option value="state">Workflow state</option>
              <option value="type">Item type</option>
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 mb-4 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            checked={showSle}
            onChange={e => setShowSle(e.target.checked)}
            className="h-4 w-4 accent-green-600"
          />
          Show SLE
        </label>
        <label className="flex items-center gap-2 mb-4 text-sm text-gray-700">
          <span>SLE (days)</span>
          <input
            type="number"
            min="1"
            max="365"
            value={sleDays}
            onChange={e => setSleDays(Math.max(1, Math.min(365, parseInt(e.target.value) || DEFAULT_SLE_DAYS)))}
            className="w-20 px-2 py-1 border border-gray-300 rounded"
          />
        </label>
        {stays.size > 0 && (
          <label className="flex items-center gap-2 mb-4 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={showStalled}
              onChange={e => setShowStalled(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Stalled after</span>
            <input
              type="number"
              min="1"
              max="365"
              value={stalledDays}
              disabled={!showStalled}
              onChange={e => setStalledDays(Math.max(1, Math.min(365, parseInt(e.target.value) || DEFAULT_STALLED_DAYS)))}
              className="w-16 px-2 py-1 border border-gray-300 rounded disabled:opacity-50"
            />
            <span>days in one state</span>
          </label>
        )}
        {traceable && items.length > 0 && (
          <TraceItemSelect ids={traceIds} value={tracedId} onChange={pickTraced} />
        )}
        {byState && pacedColumns.length > 0 && (
          <label className="flex items-center gap-2 mb-4 text-sm text-gray-700">
            <span>Bands</span>
            <select
              value={bandMode}
              onChange={e => setBandMode(e.target.value as BandMode)}
              disabled={showSle}
              className="px-2 py-1 border border-gray-300 rounded bg-white disabled:opacity-50"
            >
              <option value="state">Pace per state</option>
              <option value="process">Whole process</option>
            </select>
          </label>
        )}
        <span className="flex items-center gap-2 mb-4 text-sm text-gray-500">
          Percentiles from {completedCount} completed {completedCount === 1 ? 'item' : 'items'}
        </span>
        {usePace && unpacedColumns.length > 0 && (
          <span className="flex items-center gap-2 mb-4 text-sm text-gray-500">
            No pace bands for {unpacedColumns.join(', ')}: fewer than {MIN_PACE_ITEMS} finished items left {unpacedColumns.length === 1 ? 'it' : 'them'}
          </span>
        )}
        {hiddenCount > 0 && (
          <span className="flex items-center gap-2 mb-4 text-sm text-gray-500">
            {hiddenCount} open {hiddenCount === 1 ? 'item' : 'items'} in hidden states
          </span>
        )}
      </div>

      {typeColours && onTypeColourChange && onResetTypeColours && (
        <TypeColourControl
          types={Object.keys(typeColours)}
          colours={typeColours}
          onChange={onTypeColourChange}
          onReset={onResetTypeColours}
        />
      )}

      <div className={maximised ? 'flex flex-1 min-h-[16rem] w-full gap-4' : 'flex h-[40rem] w-full gap-4'}>
      <div
        ref={chartRef}
        className="sheet-plot relative h-full min-w-0 flex-1 select-none"
        onMouseMove={moveCursor}
        onMouseLeave={() => {
          setCursor(null)
          setHover(null)
          setHoveredPoint(null)
        }}
      >
        {/* The age cursor: a rule across the plot at the pointer's height, read off in days. HTML, so it never reaches the PNG. */}
        {cursor && (
          <div
            className="pointer-events-none absolute z-10 border-t border-dashed"
            style={{ top: cursor.top, left: cursor.left, width: cursor.width, borderColor: SHEET_INK.inkSoft }}
          >
            <span
              className="sheet-figure absolute px-1 text-xs font-bold"
              style={{ left: 0, transform: 'translate(calc(-100% - 4px), -50%)', background: SHEET_INK.stockRaised, color: SHEET_INK.ink, border: `1px solid ${SHEET_INK.inkSoft}` }}
            >
              {cursor.days} d
            </span>
          </div>
        )}
        {hover && (
          <div
            className="pointer-events-none absolute z-20"
            style={{
              left: hover.x + (hover.flipX ? -16 : 16),
              top: hover.y + (hover.flipY ? -16 : 16),
              transform: `translate(${hover.flipX ? '-100%' : '0'}, ${hover.flipY ? '-100%' : '0'})`,
            }}
          >
            <AgingTooltip active payload={[{ payload: hover.point }]} pace={usePace ? pace : null} stays={stays} />
          </div>
        )}
        {isMounted && items.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={CHART_MARGIN}>
              <CartesianGrid strokeDasharray="3 3" stroke={SHEET_INK.rule} vertical={false} />
              <XAxis
                dataKey="column"
                type="category"
                allowDuplicatedCategory={false}
                // Every column is named up front so an empty type still holds its place.
                domain={columns}
                ticks={columns}
                interval={0}
                tick={WrappedTick}
                height={48}
              />
              <YAxis
                dataKey="ageDays"
                type="number"
                domain={[0, yMax]}
                label={{ value: 'Age (days)', angle: -90, position: 'insideLeft', style: { textAnchor: 'middle', fill: SHEET_INK.inkSoft } }}
                tick={{ fill: SHEET_INK.inkSoft }}
              />
                {showSle && SLE_FILLS.map(band => (
                <ReferenceArea
                  key={String(band.below)}
                  y1={band.below ? 0 : sleDays}
                  y2={band.below ? sleDays : yMax}
                  fill={band.fill}
                  fillOpacity={band.opacity}
                  strokeOpacity={0}
                  ifOverflow="hidden"
                />
              ))}
              {/* Pace: each column its own heat strip, edges at the ages finished items left that state. */}
              {usePace && pacedColumns.flatMap(column => {
                const stateBands = pace[normaliseHeader(column)]
                return BAND_FILLS.map(band => (
                  <ReferenceArea
                    key={`${column}-${band.from}`}
                    x1={column}
                    x2={column}
                    y1={band.from === null ? 0 : stateBands[band.from]}
                    y2={band.to === null ? yMax : stateBands[band.to]}
                    fill={band.fill}
                    fillOpacity={band.opacity}
                    stroke={SHEET_INK.stockRaised}
                    strokeWidth={2}
                    ifOverflow="hidden"
                  />
                ))
              })}
              {!showSle && !usePace && completedCount > 0 && BAND_FILLS.map(band => (
                <ReferenceArea
                  key={`${band.from}-${band.to}`}
                  y1={bandEdge(band.from, 0)}
                  y2={bandEdge(band.to, yMax)}
                  fill={band.fill}
                  fillOpacity={band.opacity}
                  strokeOpacity={0}
                  ifOverflow="hidden"
                />
              ))}
              {completedCount > 0 && BAND_LINES.map(line => (
                <ReferenceLine
                  key={line.key}
                  y={bands[line.key]}
                  stroke={line.stroke}
                  strokeWidth={showSle || usePace ? 1 : 2}
                  strokeDasharray={line.dash}
                  ifOverflow="visible"
                  label={{
                    value: `${line.name} (${bands[line.key].toFixed(1)}d)`,
                    position: 'right',
                    fill: line.stroke,
                  }}
                />
              ))}
              {showSle && (
                <ReferenceLine
                  y={sleDays}
                  stroke={SHEET_INK.blue}
                  strokeWidth={3}
                  strokeDasharray="6 3"
                  ifOverflow="visible"
                  label={{ value: `SLE ${sleDays}d`, position: 'insideTopLeft', fill: SHEET_INK.blue }}
                />
              )}
              <Scatter
                name="Age"
                data={plotPoints}
                dataKey="ageDays"
                shape={(props: unknown) => <AgingDot {...(props as object)} activeKey={hoveredPoint} traced={tracedId} />}
                isAnimationActive={false}
                onClick={(point: unknown) => traceable && clickPoint(point)}
              />
            </ScatterChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex flex-col items-center justify-center h-full">
            <p className="text-gray-500">
              {!isMounted ? 'Loading chart...' : 'No items in progress match the current filter'}
            </p>
          </div>
        )}
      </div>
      {trace && tracedItem && (
        <ItemTracePanel
          itemId={tracedItem.id}
          detail={`${tracedItem.itemType === UNTYPED_ITEM_TYPE ? 'Open' : `${tracedItem.itemType}, open`}, ${tracedItem.ageDays} ${tracedItem.ageDays === 1 ? 'day' : 'days'} old${tracedItem.currentState ? `, in ${tracedItem.currentState}` : ''}`}
          trace={trace}
          others={traced!.others}
          onSelect={id => pickTraced(id)}
          onClose={() => setTraced(null)}
        />
      )}
      </div>

      {!maximised && items.length > 0 && (() => {
        const risk = riskOf(items, { sleDays: showSle ? sleDays : null, pace: usePace ? pace : null, bands: completedCount > 0 ? bands : null })
        const worst = risk ? mostAtRisk(risk.items) : null
        const stalledItems = items.filter(item => stalled.has(item.id))
        const totalAge = items.reduce((sum, item) => sum + item.ageDays, 0)
        const oldest = items[0]
        return (
          <>
            {/* Insights: the figures a stand-up starts from, boxed like the other charts' readings and carried into the PNG. */}
            <dl ref={readingsRef} className="mt-6 grid grid-cols-2 border-l border-t border-gray-300 md:grid-cols-3 xl:grid-cols-5">
              <Reading
                label="In progress"
                value={String(items.length)}
                note={`average age ${(totalAge / items.length).toFixed(1)} d · total ${totalAge} d`}
              />
              <Reading
                label="Oldest"
                value={`${oldest.ageDays} d`}
                note={`${oldest.id}${oldest.currentState ? ` · ${oldest.currentState}` : ''}`}
              />
              {risk && (
                <Reading
                  label={risk.label}
                  value={String(risk.items.length)}
                  note={risk.note}
                  ink={risk.items.length > 0 ? 'text-red-700' : undefined}
                />
              )}
              {risk && hasStates && (
                <Reading
                  label="Most at risk"
                  value={worst ? worst.state : '—'}
                  note={worst ? `${worst.count} ${worst.count === 1 ? 'item' : 'items'} ${risk.label.toLowerCase()}` : 'no state'}
                  flag={worst ? 'Look here' : undefined}
                  ink={worst ? 'text-red-700' : undefined}
                />
              )}
              {showStalled && stays.size > 0 && (
                <Reading
                  label="Stalled"
                  value={String(stalledItems.length)}
                  note={`over ${stalledDays} d in one state · combined age ${stalledItems.reduce((sum, item) => sum + item.ageDays, 0)} d`}
                  ink={stalledItems.length > 0 ? 'text-red-700' : undefined}
                />
              )}
            </dl>
            {/* The reading recorded at the foot of the field, the way a form states
                its finding under the entry it was read from. */}
            <div className="mt-4 border-t border-gray-300 pt-3 text-sm text-gray-700">
              <span className="sheet-figure mr-2 text-xs uppercase tracking-[0.12em] text-gray-400">
                Reading
              </span>
              <p className="mt-1">
                {showSle ? sleSummary(items, sleDays) : agingSummary(items, bands, completedCount)}
                {usePace && ` ${paceSummary(items, pace)}`}
                {stalledSummary(stalledItems, stalledDays)}
              </p>
            </div>
            <div className="mt-6 text-sm text-gray-600 space-y-2">
              <p>
                <strong>Reading it:</strong> each dot is an item still in progress, in the column for the state it sits in, as high as its age in days. A number on a dot is how many items share that age. Behind each column are its pace bands: how old finished items were when they left that state. An item in the red is older than 95% of the work that went through that step; something is different about it. A square is a stalled item, sat in one state past the days set above. Move the pointer over the chart to read off an age.
              </p>
              <p>
                <strong>Questions for the team:</strong> start with the items in the red and the stalled squares. What is going on with it, and what would move it on? Was it ready to start? If not, put it back in the backlog; the earlier in the workflow, the more that helps. Is it still worth doing? If not, close it. Is it too big? Split it and finish the smaller pieces. Then look at the items started most recently, which can show trouble early. The oldest items should be the ones closest to done, on the right; an old item on the left needs a conversation first.
              </p>
            </div>
          </>
        )
      })()}
    </div>
  )
}
