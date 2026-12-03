import { describe, expect, it } from 'vitest'
import { itemTrace, rowStateDays, TRACE_PERCENTILES } from './itemTrace'
import type { TimeColumn } from './timeInState'

function column(label: string, days: number[]): TimeColumn {
  const sorted = [...days].sort((a, b) => a - b)
  const at = (p: number) => (sorted.length === 0 ? 0 : sorted[Math.round((sorted.length - 1) * p)])
  return {
    label,
    entries: days.map((d, i) => ({ id: label + i, itemType: 'Story', days: d })),
    percentiles: Object.fromEntries(TRACE_PERCENTILES.map(p => [p, at(p)])),
  }
}

const columns = [
  column('Backlog', []),
  column('In Progress', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
  column('Code Review', [1, 1, 2, 2, 3]),
  column('In Test', [2, 4, 6, 8, 10]),
  column('Done', []),
]

describe('itemTrace', () => {
  it('marks a finished item\'s states visited or skipped, and drops states nobody spends time in', () => {
    const trace = itemTrace(columns, { inprogress: 3, intest: 12 }, null)
    expect(trace.rows.map(row => [row.label, row.status, row.days])).toEqual([
      ['In Progress', 'visited', 3],
      ['Code Review', 'skipped', null],
      ['In Test', 'visited', 12],
    ])
  })

  it('bands days against the state\'s own percentiles', () => {
    const trace = itemTrace(columns, { inprogress: 3, intest: 12 }, null)
    expect(trace.rows[0].band).toBe(0)
    expect(trace.rows[2].band).toBe(4)
    expect(trace.rows[1].band).toBeNull()
  })

  it('splits an open item\'s empty states into skipped (behind it) and not yet reached (ahead)', () => {
    const trace = itemTrace(columns, { codereview: 2 }, 'Code Review')
    expect(trace.rows.map(row => row.status)).toEqual(['skipped', 'current', 'notYet'])
  })

  it('lists the current state even when no finished item has been there', () => {
    const trace = itemTrace(columns, { inprogress: 2, backlog: 1 }, 'Backlog')
    expect(trace.rows[0]).toMatchObject({ label: 'Backlog', status: 'current', days: 1, band: null, p85: null })
  })

  it('reads ahead of the last visited state when the current state is not shown', () => {
    const trace = itemTrace(columns, { inprogress: 2, blocked: 4 }, 'Blocked')
    expect(trace.rows.map(row => row.status)).toEqual(['visited', 'notYet', 'notYet'])
    expect(trace.hiddenDays).toBe(4)
  })
})

describe('rowStateDays', () => {
  it('reads the state columns of one row, keyed by normalised state', () => {
    const data = [
      { item_id: 'A', start_date: '01/01/2025', end_date: '05/01/2025', in_progress_days: '3', in_review_days: '' },
      { item_id: 'B', start_date: '01/01/2025', end_date: '05/01/2025', in_progress_days: '1', in_review_days: '2' },
    ]
    expect(rowStateDays(data[0], data)).toEqual({ inprogress: 3 })
    expect(rowStateDays(data[1], data)).toEqual({ inprogress: 1, inreview: 2 })
  })
})
