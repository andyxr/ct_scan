/**
 * Transition-log CSVs: one row per status change, rather than one row per item.
 *
 * Recognised by header name. The published headers are item_id,
 * transition_date, from_state and to_state, with optional item_type and
 * estimate; Jira's export names (Key, Status Transition.date and so on) are
 * accepted as aliases so its file uploads unedited. The rows are folded into one row per
 * item in the shape the rest of the app reads (item_id, item_type, start_date,
 * end_date, current_state and one "<state> days" column per workflow state), so
 * every analysis works on either format unchanged.
 *
 * - Start: the first move into In Progress. An item that never got there has
 *   not started and is left out.
 * - End: the move that began the item's final run of done states (Done, Won't
 *   Do, Abandoned and the like). An item whose latest state is not done is open.
 * - Time in state: the time between start and end spent in each state, summed
 *   across every visit and rounded up to whole days. A state the item passed
 *   through in no time is left blank.
 *
 * State names that differ only in case, spacing or punctuation are one state.
 * Anything further, such as Review and In Review, is merged by the user.
 */

import { COLUMN_ALIASES, normaliseHeader, parseDate, validationError, type CsvRow } from './csv'
import { ageInDays, type ExitAges } from './aging'

export interface TransitionColumns {
  id: string
  itemType?: string
  estimate?: string
  when: string
  from: string
  to: string
}

/** Canonical name first, then aliases, all normalised. */
const WHEN_ALIASES = ['transitiondate', 'statustransitiondate', 'transitiondatetime', 'transitioned', 'transitionedat', 'changed', 'changedat', 'changedate', 'date', 'timestamp']
const FROM_ALIASES = ['fromstate', 'statustransitionfrom', 'transitionfrom', 'fromstatus', 'statusfrom', 'from']
const TO_ALIASES = ['tostate', 'statustransitionto', 'transitionto', 'tostatus', 'statusto', 'to']

/** The headers a user is told to use. */
export const TRANSITION_HEADERS = {
  id: 'item_id',
  when: 'transition_date',
  from: 'from_state',
  to: 'to_state',
  itemType: 'item_type',
  estimate: 'estimate',
} as const

/** Folded state keys that mark an item finished. Read from the raw name, so a merge never moves an end date. */
const DONE_KEYS = new Set(['done', 'wontdo', 'abandoned', 'closed', 'resolved', 'cancelled', 'canceled', 'completed'])
const START_KEY = 'inprogress'

const DAY_MS = 86400000

type Found = { [K in keyof TransitionColumns]?: string }

/** Every transition role this file's headers name. */
function findTransitionColumns(data: CsvRow[]): Found {
  const byNormalised = new Map<string, string>()
  for (const header of Object.keys(data[0] || {})) {
    const key = normaliseHeader(header)
    if (!byNormalised.has(key)) byNormalised.set(key, header)
  }
  const find = (aliases: readonly string[]) => {
    for (const alias of aliases) {
      const header = byNormalised.get(alias)
      if (header !== undefined) return header
    }
    return undefined
  }
  return {
    id: find(COLUMN_ALIASES.id),
    when: find(WHEN_ALIASES),
    from: find(FROM_ALIASES),
    to: find(TO_ALIASES),
    itemType: find(COLUMN_ALIASES.itemType),
    estimate: find(COLUMN_ALIASES.estimate),
  }
}

/** Header-name match for a transition log, or null when the file is not one. */
export function detectTransitionColumns(data: CsvRow[]): TransitionColumns | null {
  const { id, when, from, to, itemType, estimate } = findTransitionColumns(data)
  if (!id || !when || !from || !to) return null
  return { id, when, from, to, itemType, estimate }
}

/**
 * Required transition headers this file lacks, when it is a transition log
 * with some missing; empty otherwise. A from or to state column is what marks
 * the file as a transition log: the per-item format never has one.
 */
export function missingTransitionHeaders(data: CsvRow[]): string[] {
  const found = findTransitionColumns(data)
  if (!found.from && !found.to) return []
  return (['id', 'when', 'from', 'to'] as const).filter(key => !found[key]).map(key => TRANSITION_HEADERS[key])
}

/** A transition timestamp: ISO, or DD/MM/YYYY with an optional HH:MM(:SS). Epoch ms, or null. */
export function parseDateTime(value: unknown): number | null {
  const str = String(value ?? '').trim()
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (dmy) {
    const [, d, m, y, hh, mm, ss] = dmy
    const year = Number(y) < 100 ? Number(y) + 2000 : Number(y)
    if (Number(d) < 1 || Number(d) > 31 || Number(m) < 1 || Number(m) > 12) return null
    const date = new Date(year, Number(m) - 1, Number(d), Number(hh ?? 0), Number(mm ?? 0), Number(ss ?? 0))
    return isNaN(date.getTime()) ? null : date.getTime()
  }
  return parseDate(str)?.getTime() ?? null
}

export interface Transition {
  at: number
  /** State keys: folded names, see stateKey. */
  from: string
  to: string
}

export interface ItemHistory {
  id: string
  itemType: string
  /** First non-blank estimate on the item's rows; blank when none. */
  estimate: string
  /** Chronological, self-transitions removed. */
  transitions: Transition[]
}

export interface TransitionLog {
  items: ItemHistory[]
  /** Every state key in workflow order. */
  states: string[]
  /** Display name per state key: its most common spelling in the file. */
  names: Record<string, string>
}

/** "TO REFINE", "To Refine" and "to-refine" are one state. */
export function stateKey(name: string): string {
  return normaliseHeader(name)
}

export function isDoneState(key: string): boolean {
  return DONE_KEYS.has(key)
}

/**
 * Read a transition log into per-item histories.
 *
 * Exports list transitions newest first or oldest first, and several changes
 * often share one timestamp. Ties keep file order, read in the file's own
 * direction, so a same-minute chain stays in the order it was written.
 */
export function readTransitionLog(data: CsvRow[], columns: TransitionColumns): TransitionLog {
  const spellings = new Map<string, Map<string, number>>()
  const spell = (raw: string) => {
    const name = raw.trim()
    const key = stateKey(name)
    if (!key) return ''
    const counts = spellings.get(key) ?? new Map<string, number>()
    counts.set(name, (counts.get(name) ?? 0) + 1)
    spellings.set(key, counts)
    return key
  }

  const rowsById = new Map<string, { itemType: string; estimate: string; rows: { at: number; from: string; to: string; index: number }[] }>()
  data.forEach((row, index) => {
    const id = String(row[columns.id] ?? '').trim()
    const at = parseDateTime(row[columns.when])
    const from = spell(String(row[columns.from] ?? ''))
    const to = spell(String(row[columns.to] ?? ''))
    if (!id || at === null || !to) return
    const entry = rowsById.get(id) ?? { itemType: '', estimate: '', rows: [] }
    if (!entry.itemType && columns.itemType) entry.itemType = String(row[columns.itemType] ?? '').trim()
    if (!entry.estimate && columns.estimate) entry.estimate = String(row[columns.estimate] ?? '').trim()
    entry.rows.push({ at, from, to, index })
    rowsById.set(id, entry)
  })

  // Which way does the file run? Majority vote over items whose first and last rows differ in time.
  let newestFirst = 0
  for (const { rows } of rowsById.values()) {
    const first = rows[0].at
    const last = rows[rows.length - 1].at
    if (first > last) newestFirst++
    else if (first < last) newestFirst--
  }
  const tie = newestFirst > 0 ? -1 : 1

  const items: ItemHistory[] = [...rowsById.entries()].map(([id, { itemType, estimate, rows }]) => ({
    id,
    itemType,
    estimate,
    transitions: [...rows]
      .sort((a, b) => a.at - b.at || tie * (a.index - b.index))
      .filter(t => t.from !== t.to)
      .map(({ at, from, to }) => ({ at, from, to })),
  })).filter(item => item.transitions.length > 0)

  const names: Record<string, string> = {}
  for (const [key, counts] of spellings) {
    names[key] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }

  return { items, states: workflowOrder(items, Object.keys(names)), names }
}

/**
 * States in the order work usually meets them: each state's average relative
 * position in an item's sequence of first visits. Done states always go last.
 */
function workflowOrder(items: ItemHistory[], keys: string[]): string[] {
  const sum = new Map<string, number>()
  const count = new Map<string, number>()
  for (const item of items) {
    const seen: string[] = []
    const visit = (key: string) => { if (key && !seen.includes(key)) seen.push(key) }
    item.transitions.forEach((t, i) => { if (i === 0) visit(t.from); visit(t.to) })
    seen.forEach((key, i) => {
      sum.set(key, (sum.get(key) ?? 0) + (seen.length > 1 ? i / (seen.length - 1) : 0))
      count.set(key, (count.get(key) ?? 0) + 1)
    })
  }
  const position = (key: string) => (isDoneState(key) ? 2 : 0) + (sum.get(key) ?? 0) / (count.get(key) || 1)
  return [...keys].sort((a, b) => position(a) - position(b))
}

/** User merges: state key to the name it is shown under. States given the same name are one state. */
export type StateMerges = Readonly<Record<string, string>>

export function displayName(log: TransitionLog, merges: StateMerges, key: string): string {
  return merges[key]?.trim() || log.names[key] || key
}

/** Merged state names in workflow order, each once. */
export function mergedStates(log: TransitionLog, merges: StateMerges): string[] {
  const out: string[] = []
  for (const key of log.states) {
    const name = displayName(log, merges, key)
    if (!out.includes(name)) out.push(name)
  }
  return out
}

/** Local YYYY-MM-DDTHH:MM:SS, which parseDate reads back. */
function isoLocal(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export const STATE_DAYS_SUFFIX = ' days'

export interface ItemDates {
  start: number
  /** Null while open. */
  end: number | null
  /** State key of the latest transition. */
  current: string
}

/** Start, end and current state of one item, or null when it never reached In Progress. */
export function itemDates(item: ItemHistory): ItemDates | null {
  const t = item.transitions
  const startIndex = t.findIndex(tr => tr.to === START_KEY)
  if (startIndex === -1) return null
  const current = t[t.length - 1].to
  if (!isDoneState(current)) return { start: t[startIndex].at, end: null, current }
  let j = t.length - 1
  while (j > 0 && isDoneState(t[j - 1].to)) j--
  return { start: t[startIndex].at, end: Math.max(t[j].at, t[startIndex].at), current }
}

/** Time per merged state name between start and until, summed across visits. */
function stateMs(log: TransitionLog, merges: StateMerges, item: ItemHistory, start: number, until: number): Map<string, number> {
  const ms = new Map<string, number>()
  const t = item.transitions
  t.forEach((tr, i) => {
    const from = Math.max(tr.at, start)
    const to = Math.min(t[i + 1]?.at ?? until, until)
    if (to <= from) return
    const name = displayName(log, merges, tr.to)
    ms.set(name, (ms.get(name) ?? 0) + to - from)
  })
  return ms
}

/**
 * Whole days per state for one item, from its start to its end or to until,
 * whichever comes first: an open item's stay in its current state runs to
 * until. Keyed by normalised state name; states with no time are absent.
 * Null for an item not in the log or never started.
 */
export function stateDaysUntil(log: TransitionLog, merges: StateMerges, id: string, until: number): Record<string, number> | null {
  const item = log.items.find(entry => entry.id === id)
  const dates = item && itemDates(item)
  if (!item || !dates) return null
  const ms = stateMs(log, merges, item, dates.start, Math.min(dates.end ?? until, until))
  return Object.fromEntries([...ms].map(([name, total]) => [normaliseHeader(name), Math.ceil(total / DAY_MS)]))
}

/**
 * Per finished item, how old it was when it last left each state between its
 * start and end, keyed by normalised merged state name. Rework counts: an
 * item sent back to a state is aged at its final exit.
 */
export function exitAges(log: TransitionLog, merges: StateMerges = {}): Map<string, ExitAges> {
  const out = new Map<string, ExitAges>()
  for (const item of log.items) {
    const dates = itemDates(item)
    if (!dates || dates.end === null) continue
    const { start, end } = dates
    const ages: Record<string, number> = {}
    const t = item.transitions
    t.forEach((tr, i) => {
      const leftAt = t[i + 1]?.at
      if (leftAt === undefined || leftAt <= start || leftAt > end) return
      ages[normaliseHeader(displayName(log, merges, tr.to))] = ageInDays(start, leftAt)
    })
    out.set(item.id, ages)
  }
  return out
}

/** When each open, started item moved into the state it sits in now. */
export function currentStateEntries(log: TransitionLog): Map<string, number> {
  const out = new Map<string, number>()
  for (const item of log.items) {
    const dates = itemDates(item)
    if (!dates || dates.end !== null) continue
    out.set(item.id, item.transitions[item.transitions.length - 1].at)
  }
  return out
}

/**
 * One row per started item. Every row carries every state column, blank where
 * the item spent no time there, so the first row's headers list them all in
 * workflow order.
 */
export function toItemRows(log: TransitionLog, merges: StateMerges = {}): CsvRow[] {
  const states = mergedStates(log, merges)
  const hasEstimates = log.items.some(item => item.estimate)
  const rows: CsvRow[] = []
  for (const item of log.items) {
    const dates = itemDates(item)
    if (!dates) continue

    const ms = dates.end === null ? new Map<string, number>() : stateMs(log, merges, item, dates.start, dates.end)

    const row: Record<string, string> = {
      item_id: item.id,
      item_type: item.itemType,
      start_date: isoLocal(dates.start),
      end_date: dates.end === null ? '' : isoLocal(dates.end),
      current_state: displayName(log, merges, dates.current),
    }
    if (hasEstimates) row.estimate = item.estimate
    for (const name of states) {
      const total = ms.get(name)
      row[name + STATE_DAYS_SUFFIX] = total ? String(Math.ceil(total / DAY_MS)) : ''
    }
    rows.push(row)
  }
  return rows
}

/** Why an upload can't be analysed, or null. Handles both formats. */
export function uploadError(data: CsvRow[]): string | null {
  if (data.length === 0) return 'That file has no rows.'
  const missing = missingTransitionHeaders(data)
  if (missing.length === 1) {
    return `That transition file has no ${missing[0]} column. Add a column headed "${missing[0]}" and upload it again.`
  }
  if (missing.length > 1) {
    return `That transition file is missing these columns: ${missing.join(', ')}. Add them and upload it again.`
  }
  const columns = detectTransitionColumns(data)
  if (!columns) return validationError(data)
  const log = readTransitionLog(data, columns)
  if (log.items.length === 0) return 'No transition rows had a usable date and state.'
  const rows = toItemRows(log)
  if (rows.length === 0) return 'No item ever moved to In Progress, so there is no start date to measure from.'
  return validationError(rows)
}
