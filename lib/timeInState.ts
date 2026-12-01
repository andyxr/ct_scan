/**
 * Time in state: how many days finished items spent in each workflow state.
 *
 * A file opts in with one column per state, headed `<state>_days` and holding
 * whole days (in_progress_days, in_review_days). Only the listed states are
 * charted; a blank cell leaves the item out of that state alone.
 */

import { COLUMN_ALIASES, UNTYPED_ITEM_TYPE, cycleTimeFor, detectColumns, itemTypeOf, normaliseHeader, percentile, type CsvRow } from './csv'

export interface StateColumn {
  /** The header as written in the file. */
  header: string
  /** Display name: the header without its days suffix, e.g. "In review". */
  label: string
}

export interface StateEntry {
  id: string
  itemType: string
  days: number
}

export interface TimeColumn {
  label: string
  /** Finished items with a value in this column, in file order. */
  entries: StateEntry[]
  /** Interpolated percentiles of entries' days, keyed by p. Zero when entries is empty. */
  percentiles: Record<number, number>
}

export interface TimeInState {
  columns: TimeColumn[]
  /** Finished items read, whether or not every state had a value. */
  itemCount: number
}

const DAYS_SUFFIX = 'days'

/** Headers that already name a role, such as cycle_time_days, never count as a state. */
const CLAIMED = new Set(Object.values(COLUMN_ALIASES).flat())

/** A state cell's days, or null for a blank or anything that is not a non-negative number. */
export function parseStateDays(value: unknown): number | null {
  const str = String(value ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(str)) return null
  return Math.ceil(Number(str))
}

function labelFor(header: string): string {
  const name = header.trim().replace(/[\s_-]*days$/i, '').replace(/[\s_-]+/g, ' ').trim()
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * The file's state columns, in header order: any header ending in "days" that
 * no other role claims and that holds at least one number.
 */
export function stateColumns(data: CsvRow[]): StateColumn[] {
  const headers = Object.keys(data[0] || {})
  const seen = new Set<string>()
  const columns: StateColumn[] = []
  for (const header of headers) {
    const key = normaliseHeader(header)
    if (key.length <= DAYS_SUFFIX.length || !key.endsWith(DAYS_SUFFIX)) continue
    if (CLAIMED.has(key) || seen.has(key)) continue
    seen.add(key)
    const label = labelFor(header)
    if (!label) continue
    if (!data.some(row => parseStateDays(row[header]) !== null)) continue
    columns.push({ header, label })
  }
  return columns
}

/** Days per state across the finished items in data. In-progress rows are ignored. */
export function timeInState(data: CsvRow[], ps: readonly number[]): TimeInState {
  const states = stateColumns(data)
  const columnMap = detectColumns(data)
  const stateEntries: StateEntry[][] = states.map(() => [])
  let itemCount = 0

  for (const row of data) {
    // Only finished rows with a usable start and end count.
    if (cycleTimeFor(row, columnMap) === null) continue
    itemCount++

    const id = columnMap.id ? String(row[columnMap.id] ?? 'Unknown') : 'Unknown'
    const itemType = (columnMap.itemType && itemTypeOf(row, columnMap.itemType)) || UNTYPED_ITEM_TYPE
    states.forEach((state, i) => {
      const days = parseStateDays(row[state.header])
      if (days !== null) stateEntries[i].push({ id, itemType, days })
    })
  }

  return {
    columns: states.map((state, i) => {
      const days = stateEntries[i].map(entry => entry.days)
      return { label: state.label, entries: stateEntries[i], percentiles: Object.fromEntries(ps.map(p => [p, percentile(days, p)])) }
    }),
    itemCount,
  }
}
