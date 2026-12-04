import { describe, expect, it } from 'vitest'
import { currentStateEntries, detectTransitionColumns, exitAges, missingTransitionHeaders, itemDates, mergedStates, parseDateTime, readTransitionLog, stateDaysUntil, toItemRows, uploadError } from './transitions'
import { detectColumns, hasUsableEstimate, toInProgressItems, toWorkItems } from './csv'
import { stateColumns, timeInState } from './timeInState'

const H = ['Issue Type', 'Key', 'Status Transition.date', 'Status Transition.from', 'Status Transition.to', 'Resolved'] as const
const row = (type: string, key: string, at: string, from: string, to: string, resolved = '') =>
  Object.fromEntries(H.map((h, i) => [h, [type, key, at, from, to, resolved][i]]))

// Newest first, as Jira exports it.
const LOG = [
  row('Story', 'A-1', '11/09/2026 12:06', 'Done', 'Done', '10/09/2026 15:27'),
  row('Story', 'A-1', '10/09/2026 15:27', 'In Review', 'Done', '10/09/2026 15:27'),
  row('Story', 'A-1', '05/09/2026 09:00', 'In Progress', 'In Review', '10/09/2026 15:27'),
  row('Story', 'A-1', '01/09/2026 09:00', 'To Do', 'In Progress', '10/09/2026 15:27'),
  row('Story', 'A-1', '01/08/2026 09:00', 'New', 'To Do', '10/09/2026 15:27'),
  row('Task', 'A-2', '20/11/2026 10:00', 'In Progress', 'TO DO'),
  row('Task', 'A-2', '10/11/2026 10:00', 'To Do', 'In Progress'),
  row('Task', 'A-2', '01/11/2026 10:00', 'New', 'To Do'),
  row('Task', 'A-3', '10/11/2026 10:00', 'New', 'To Do'),
  row('Bug', 'A-4', '03/10/2026 10:00', 'Review', "Won't Do", '03/10/2026 10:00'),
  row('Bug', 'A-4', '02/10/2026 10:00', 'In Progress', 'Review', '03/10/2026 10:00'),
  row('Bug', 'A-4', '01/10/2026 10:00', 'Review', 'In Progress', '03/10/2026 10:00'),
  row('Bug', 'A-4', '01/10/2026 10:00', 'New', 'Review', '03/10/2026 10:00'),
]

const log = () => readTransitionLog(LOG, detectTransitionColumns(LOG)!)

describe('transition logs', () => {
  it('detects the columns by name', () => {
    expect(detectTransitionColumns(LOG)).toEqual({ id: 'Key', itemType: 'Issue Type', when: 'Status Transition.date', from: 'Status Transition.from', to: 'Status Transition.to' })
    expect(detectTransitionColumns([{ item_id: 'X', start_date: '01/01/2025', end_date: '' }])).toBeNull()
  })

  it('detects the published headers', () => {
    const data = [{ item_id: 'C-1', item_type: 'Story', transition_date: '01/01/2026 09:00', from_state: 'To Do', to_state: 'In Progress', estimate: '3' }]
    expect(detectTransitionColumns(data)).toEqual({ id: 'item_id', itemType: 'item_type', when: 'transition_date', from: 'from_state', to: 'to_state', estimate: 'estimate' })
  })

  it('names missing transition headers', () => {
    const data = [{ item_id: 'C-1', transition_date: '01/01/2026 09:00', from_state: 'To Do' }]
    expect(missingTransitionHeaders(data)).toEqual(['to_state'])
    expect(uploadError(data)).toMatch(/no to_state column/)
    expect(missingTransitionHeaders([{ item_id: 'X', start_date: '01/01/2025', end_date: '' }])).toEqual([])
  })

  it('carries the estimate through for correlation', () => {
    const data = [
      { item_id: 'C-1', transition_date: '05/01/2026 09:00', from_state: 'In Progress', to_state: 'Done', estimate: '' },
      { item_id: 'C-1', transition_date: '01/01/2026 09:00', from_state: 'To Do', to_state: 'In Progress', estimate: '5' },
    ]
    const rows = toItemRows(readTransitionLog(data, detectTransitionColumns(data)!))
    expect(rows[0].estimate).toBe('5')
    expect(hasUsableEstimate(rows, detectColumns(rows))).toBe(true)
  })

  it('parses the time of day', () => {
    expect(new Date(parseDateTime('10/09/2026 15:27')!).getHours()).toBe(15)
  })

  it('folds case variants and orders the workflow', () => {
    const l = log()
    expect(l.names.todo).toBe('To Do')
    expect(l.states.slice(-2).sort()).toEqual(['done', 'wontdo'])
    expect(l.states.indexOf('new')).toBeLessThan(l.states.indexOf('inprogress'))
  })

  it('starts at the first In Progress and ends at the final run of done states', () => {
    const a1 = itemDates(log().items.find(i => i.id === 'A-1')!)!
    expect(a1.start).toBe(parseDateTime('01/09/2026 09:00'))
    expect(a1.end).toBe(parseDateTime('10/09/2026 15:27'))
    const a2 = itemDates(log().items.find(i => i.id === 'A-2')!)!
    expect(a2.end).toBeNull()
    expect(a2.current).toBe('todo')
    expect(itemDates(log().items.find(i => i.id === 'A-3')!)).toBeNull()
  })

  it('keeps same-minute ties in file order read oldest first', () => {
    const a4 = log().items.find(i => i.id === 'A-4')!
    expect(a4.transitions.map(t => t.to)).toEqual(['review', 'inprogress', 'review', 'wontdo'])
  })

  it('builds item rows the existing analyses read', () => {
    const rows = toItemRows(log())
    const cols = detectColumns(rows)
    expect(rows).toHaveLength(3)
    expect(toWorkItems(rows, cols).map(i => [i.id, i.cycleTime])).toEqual([['A-1', 10], ['A-4', 3]])
    expect(toInProgressItems(rows, cols).map(i => [i.id, i.currentState])).toEqual([['A-2', 'To Do']])
    const a1 = rows.find(r => r.item_id === 'A-1')!
    expect(a1['In Progress days']).toBe('4')
    expect(a1['In Review days']).toBe('6')
    expect(a1['New days']).toBe('')
  })

  it('merges states by name and feeds time in state', () => {
    const merges = { inreview: 'Review' }
    expect(mergedStates(log(), merges)).not.toContain('In Review')
    const rows = toItemRows(log(), merges)
    expect(stateColumns(rows).map(c => c.label).sort()).toEqual(['In Progress', 'Review'])
    const review = timeInState(rows, [0.5]).columns.find(c => c.label === 'Review')!
    expect(review.entries.map(e => [e.id, e.days])).toEqual([['A-1', 6], ['A-4', 1]])
  })

  it('validates uploads', () => {
    expect(uploadError(LOG)).toBeNull()
    expect(uploadError([row('Task', 'B-1', '01/01/2026 10:00', 'New', 'To Do')])).toMatch(/In Progress/)
  })
})

describe('stateDaysUntil', () => {
  it('runs an open item\'s current state to the until date', () => {
    expect(stateDaysUntil(log(), {}, 'A-2', new Date(2026, 10, 25, 10).getTime())).toEqual({ inprogress: 10, todo: 5 })
  })

  it('stops a finished item at its end, and cuts any item at an earlier until', () => {
    const later = new Date(2027, 0, 1).getTime()
    expect(stateDaysUntil(log(), {}, 'A-1', later)).toEqual({ inprogress: 4, inreview: 6 })
    expect(stateDaysUntil(log(), {}, 'A-1', new Date(2026, 8, 3, 9).getTime())).toEqual({ inprogress: 2 })
  })

  it('keys merged states by their merged name, and is null for unknown or unstarted items', () => {
    expect(stateDaysUntil(log(), { inreview: 'Review' }, 'A-1', Date.now())).toEqual({ inprogress: 4, review: 6 })
    expect(stateDaysUntil(log(), {}, 'A-3', Date.now())).toBeNull()
    expect(stateDaysUntil(log(), {}, 'nope', Date.now())).toBeNull()
  })
})

describe('exitAges', () => {
  it('ages each finished item at its last exit from each state, from its start', () => {
    const ages = exitAges(log())
    // A-1 starts 01/09: In Progress left 05/09, In Review left 10/09.
    expect(ages.get('A-1')).toEqual({ inprogress: 5, inreview: 10 })
    // A-4 passed Review before it started; only the exit after its start counts.
    expect(ages.get('A-4')).toEqual({ inprogress: 2, review: 3 })
    // Open and never-started items have none.
    expect(ages.has('A-2')).toBe(false)
    expect(ages.has('A-3')).toBe(false)
  })

  it('keys by merged name', () => {
    const ages = exitAges(log(), { inreview: 'Review' })
    expect(ages.get('A-1')).toEqual({ inprogress: 5, review: 10 })
  })
})

describe('currentStateEntries', () => {
  it('gives open items the time they entered the state they sit in now', () => {
    const entries = currentStateEntries(log())
    expect([...entries.keys()]).toEqual(['A-2'])
    expect(entries.get('A-2')).toBe(new Date(2026, 10, 20, 10).getTime())
  })
})
