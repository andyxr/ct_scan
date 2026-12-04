/**
 * Aging work in progress: how long each open item has been running, read
 * against the cycle times of the items that have finished.
 *
 * Age is counted the way cycle time is (see cycleTimeFor): inclusive whole
 * days, so an item started today is 1 day old. The two scales have to agree or
 * an open item could sit below a percentile line it has already passed.
 */

import { detectColumns, normaliseHeader, percentile, type CsvRow, type InProgressItem, type WorkItem } from './csv'
import { parseStateDays, stateColumns } from './timeInState'

export interface AgingItem {
  id: string
  itemType: string
  /** Workflow state it sits in now, when the file says. */
  currentState?: string
  startDate: number
  /** Inclusive whole days from start to the as-of date. */
  ageDays: number
}

/** The cycle-time percentiles an open item's age is read against. */
export interface AgingBands {
  p50: number
  p75: number
  p85: number
  p95: number
}

const DAY_MS = 86400000

function startOfDay(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Inclusive days from start to asOf, never below 1. A start after asOf still counts as day 1. */
export function ageInDays(startDate: number, asOf: number): number {
  const days = Math.round((startOfDay(asOf) - startOfDay(startDate)) / DAY_MS)
  return Math.max(days, 0) + 1
}

/** Open items with their age as of a date, oldest first. */
export function agingItems(items: readonly InProgressItem[], asOf: number): AgingItem[] {
  return items
    .map(item => ({
      id: item.id,
      itemType: item.itemType,
      currentState: item.currentState,
      startDate: item.startDate,
      ageDays: ageInDays(item.startDate, asOf),
    }))
    .sort((a, b) => b.ageDays - a.ageDays)
}

function bandsOf(values: readonly number[]): AgingBands {
  const list = [...values]
  return {
    p50: percentile(list, 0.5),
    p75: percentile(list, 0.75),
    p85: percentile(list, 0.85),
    p95: percentile(list, 0.95),
  }
}

/** Percentiles of completed cycle times. All zero when nothing has completed. */
export function agingBands(completed: readonly WorkItem[]): AgingBands {
  return bandsOf(completed.map(item => item.cycleTime))
}

/**
 * How old a finished item was when it last left each state: inclusive days
 * from its start, keyed by normalised state name. An open item in a state is
 * read against these ages, the way a finished item's cycle time is read
 * against the percentile lines.
 */
export type ExitAges = Readonly<Record<string, number>>

/** A state needs this many finished items through it before its pace bands mean anything. */
export const MIN_PACE_ITEMS = 10

/**
 * Exit ages from a one-row-per-item row's state columns: the running total of
 * days, in column order, up to and including each state. Assumes work moves
 * through the columns in order; a transition log gives exact ages instead.
 */
export function cumulativeExitAges(row: CsvRow, data: CsvRow[]): ExitAges {
  const out: Record<string, number> = {}
  let total = 0
  for (const column of stateColumns(data)) {
    const days = parseStateDays(row[column.header])
    if (days === null || days <= 0) continue
    total += days
    out[normaliseHeader(column.label)] = total
  }
  return out
}

/**
 * Pace percentiles per state: the ages at which finished items left it. States
 * with fewer than MIN_PACE_ITEMS finished items through them are absent.
 */
export function paceBands(items: readonly ExitAges[]): Record<string, AgingBands> {
  const ages = new Map<string, number[]>()
  for (const item of items) {
    for (const [state, age] of Object.entries(item)) {
      const list = ages.get(state)
      if (list) list.push(age)
      else ages.set(state, [age])
    }
  }
  const out: Record<string, AgingBands> = {}
  for (const [state, list] of ages) {
    if (list.length >= MIN_PACE_ITEMS) out[state] = bandsOf(list)
  }
  return out
}

/**
 * Days each open item has sat in its current state as of a date, inclusive
 * like age, by id. From when it entered the state when the file logs
 * transitions; otherwise from the row's column for that state, when filled.
 * Items with neither are absent.
 */
export function stayDays(
  items: readonly AgingItem[],
  data: CsvRow[],
  asOf: number,
  enteredAt?: ReadonlyMap<string, number>
): Map<string, number> {
  const out = new Map<string, number>()
  const idColumn = detectColumns(data).id
  const headerByState = new Map(stateColumns(data).map(column => [normaliseHeader(column.label), column.header]))
  for (const item of items) {
    const entered = enteredAt?.get(item.id)
    if (entered !== undefined) {
      out.set(item.id, Math.min(ageInDays(entered, asOf), item.ageDays))
      continue
    }
    const header = item.currentState ? headerByState.get(normaliseHeader(item.currentState)) : undefined
    if (!header || !idColumn) continue
    const row = data.find(entry => String(entry[idColumn] ?? '').trim() === item.id)
    const days = row ? parseStateDays(row[header]) : null
    if (days !== null && days > 0) out.set(item.id, Math.min(days, item.ageDays))
  }
  return out
}

/** Which band an age sits in: 0 up to the 50th, 1 to the 75th, 2 to the 85th, 3 to the 95th, 4 past it. */
export function bandIndex(age: number, bands: AgingBands): number {
  const edges = [bands.p50, bands.p75, bands.p85, bands.p95]
  const index = edges.findIndex(edge => age <= edge)
  return index === -1 ? edges.length : index
}

/** Open items whose age has passed a band, strictly. */
export function olderThan(items: readonly AgingItem[], days: number): AgingItem[] {
  return items.filter(item => item.ageDays > days)
}
