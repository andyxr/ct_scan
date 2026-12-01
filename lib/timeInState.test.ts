import { describe, expect, it } from 'vitest'
import { parseStateDays, stateColumns, timeInState } from './timeInState'

const rows = [
  { item_id: 'A', item_type: 'Story', start_date: '01/01/2025', end_date: '10/01/2025', in_progress_days: '4', in_review_days: '3' },
  { item_id: 'B', item_type: 'Bug', start_date: '05/01/2025', end_date: '05/01/2025', in_progress_days: '1', in_review_days: '1' },
  // Blank review: in progress only.
  { item_id: 'C', item_type: 'Story', start_date: '01/01/2025', end_date: '06/01/2025', in_progress_days: '5', in_review_days: '' },
  // In progress: ignored.
  { item_id: 'D', item_type: 'Story', start_date: '01/01/2025', end_date: '', in_progress_days: '2', in_review_days: '' },
]

describe('stateColumns', () => {
  it('finds every days column in header order, labelled without the suffix', () => {
    expect(stateColumns(rows)).toEqual([
      { header: 'in_progress_days', label: 'In progress' },
      { header: 'in_review_days', label: 'In review' },
    ])
  })

  it('skips headers another role claims, a bare days header, and columns with no numbers', () => {
    const row = { item_id: 'X', start_date: '01/01/2025', end_date: '02/01/2025', cycle_time_days: '2', days: '2', 'In Test Days': 'n/a', 'QA days': '1' }
    expect(stateColumns([row])).toEqual([{ header: 'QA days', label: 'QA' }])
  })
})

describe('parseStateDays', () => {
  it('reads whole and fractional days, rounding up, and rejects anything else', () => {
    expect([' 3 ', '0', '1.2', '', '-1', 'two', undefined].map(parseStateDays)).toEqual([3, 0, 2, null, null, null, null])
  })
})

describe('timeInState', () => {
  const result = timeInState(rows, [0.5])

  it('lists each state from finished items only, leaving blanks out of their state', () => {
    expect(result.columns.map(c => [c.label, c.entries.map(e => `${e.id}:${e.days}`)])).toEqual([
      ['In progress', ['A:4', 'B:1', 'C:5']],
      ['In review', ['A:3', 'B:1']],
    ])
  })

  it('counts finished items', () => {
    expect(result.itemCount).toBe(3)
  })

  it('takes percentiles per column', () => {
    expect(result.columns.map(c => c.percentiles[0.5])).toEqual([4, 2])
  })

  it('works with a single state', () => {
    const single = [{ item_id: 'A', start_date: '01/01/2025', end_date: '10/01/2025', in_review_days: '3' }]
    expect(timeInState(single, []).columns.map(c => [c.label, c.entries.length])).toEqual([['In review', 1]])
  })
})
