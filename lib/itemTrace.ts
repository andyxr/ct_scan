/**
 * Item trace: one item's days in each workflow state, read against the days
 * finished items spent there.
 *
 * An item rarely passes through every state, so each state gets a status as
 * well as a count. A state the item spent time in is visited (or current, for
 * the state an open item sits in now). A state it has no time in is skipped
 * when the item has already got past it, and not yet reached when it lies
 * beyond where an open item has got to.
 */

import { UNTYPED_ITEM_TYPE, cycleTimeFor, detectColumns, itemTypeOf, normaliseHeader, type CsvRow } from './csv'
import { stateColumns, parseStateDays, type TimeColumn } from './timeInState'

export type TraceStatus = 'visited' | 'current' | 'skipped' | 'notYet'

export interface TraceRow {
  label: string
  /** Days the item spent in the state, or null when it spent none. */
  days: number | null
  status: TraceStatus
  /**
   * Which slice of the state's own history the days fall in, by percentile: 0
   * below the 50th, 1 to the 75th, 2 to the 85th, 3 to the 95th, 4 past it.
   * Null with no days, or no finished items to compare with.
   */
  band: number | null
  /** The state's 85th percentile over finished items, or null when it has none. */
  p85: number | null
}

export interface ItemTrace {
  rows: TraceRow[]
  /** Days the item spent in states left off the trace (hidden in the Workflow states panel). */
  hiddenDays: number
}

const BAND_EDGES = [0.5, 0.75, 0.85, 0.95] as const

/** Percentiles the trace needs from each column. */
export const TRACE_PERCENTILES: readonly number[] = BAND_EDGES

function bandFor(days: number, column: TimeColumn): number | null {
  if (column.entries.length === 0) return null
  const index = BAND_EDGES.findIndex(p => days <= column.percentiles[p])
  return index === -1 ? BAND_EDGES.length : index
}

export interface FinishedRow {
  row: CsvRow
  cycleTime: number
  itemType: string
}

/** Finished items by id, first row wins: the rows a finished-item chart's dots come from. */
export function finishedRows(data: CsvRow[]): Map<string, FinishedRow> {
  const columnMap = detectColumns(data)
  const byId = new Map<string, FinishedRow>()
  if (!columnMap.id) return byId
  for (const row of data) {
    const cycleTime = cycleTimeFor(row, columnMap)
    const id = String(row[columnMap.id] ?? '').trim()
    if (cycleTime === null || !id || byId.has(id)) continue
    const itemType = (columnMap.itemType && itemTypeOf(row, columnMap.itemType)) || UNTYPED_ITEM_TYPE
    byId.set(id, { row, cycleTime, itemType })
  }
  return byId
}

/** Days per state on a one-row-per-item row, keyed by normalised state name. */
export function rowStateDays(row: CsvRow, data: CsvRow[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const column of stateColumns(data)) {
    const days = parseStateDays(row[column.header])
    if (days !== null && days > 0) out[normaliseHeader(column.label)] = days
  }
  return out
}

/**
 * The trace over the shown columns, in their order. A column is listed when
 * finished items spend time there, the item does, or it is the item's current
 * state; states nobody spends measured time in (the backlog before start, done
 * after end) would only be noise.
 *
 * currentState is null for a finished item: every state without time is skipped.
 * For an open item, states without time beyond its current state (or, if that
 * state is not shown, beyond the last it spent time in) are not yet reached.
 */
export function itemTrace(columns: readonly TimeColumn[], days: Readonly<Record<string, number>>, currentState: string | null): ItemTrace {
  const currentKey = currentState === null ? null : normaliseHeader(currentState)
  const listed = columns.filter(column => {
    const key = normaliseHeader(column.label)
    return column.entries.length > 0 || (days[key] ?? 0) > 0 || key === currentKey
  })
  const keys = listed.map(column => normaliseHeader(column.label))

  let reached = -1
  if (currentKey !== null) {
    reached = keys.indexOf(currentKey)
    if (reached === -1) keys.forEach((key, i) => { if ((days[key] ?? 0) > 0) reached = i })
  }

  const rows = listed.map((column, i): TraceRow => {
    const key = keys[i]
    const value = days[key] ?? 0
    const p85 = column.entries.length > 0 ? column.percentiles[0.85] : null
    const status: TraceStatus = key === currentKey
      ? 'current'
      : value > 0
        ? 'visited'
        : currentKey !== null && i > reached
          ? 'notYet'
          : 'skipped'
    return { label: column.label, days: value > 0 ? value : null, status, band: value > 0 ? bandFor(value, column) : null, p85 }
  })

  const shown = new Set(keys)
  const hiddenDays = Object.entries(days).reduce((sum, [key, value]) => (shown.has(key) ? sum : sum + value), 0)
  return { rows, hiddenDays }
}
