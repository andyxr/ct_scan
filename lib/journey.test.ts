import { describe, expect, it } from 'vitest'
import { journeyBoard } from './journey'
import { detectTransitionColumns, parseDateTime, readTransitionLog } from './transitions'

const row = (item_id: string, transition_date: string, from_state: string, to_state: string) => ({ item_id, transition_date, from_state, to_state })

const LOG = [
  row('A-1', '01/09/2026 09:00', 'To Do', 'In Progress'),
  row('A-1', '03/09/2026 09:00', 'In Progress', 'Review'),
  row('A-1', '04/09/2026 09:00', 'Review', 'In Progress'),
  row('A-1', '06/09/2026 09:00', 'In Progress', 'Review'),
  row('A-1', '07/09/2026 09:00', 'Review', 'In Review'),
  row('A-1', '08/09/2026 09:00', 'In Review', 'Done'),
  row('A-2', '02/09/2026 09:00', '', 'In Progress'),
  row('A-2', '05/09/2026 09:00', 'In Progress', 'Review'),
]

const log = readTransitionLog(LOG, detectTransitionColumns(LOG)!)
const at = (value: string) => parseDateTime(value)

describe('journeyBoard', () => {
  it('lands an item in each state in order, from the state its first record leaves', () => {
    const { states, journeys } = journeyBoard(log, {})
    expect(states).toEqual(['To Do', 'In Progress', 'Review', 'In Review', 'Done'])
    const journey = journeys.get('A-1')!
    expect(journey.landings.map(l => l.state)).toEqual(['To Do', 'In Progress', 'Review', 'In Progress', 'Review', 'In Review', 'Done'])
    expect(journey.landings[0].at).toBeNull()
    expect(journey.landings[1].at).toBe(at('01/09/2026 09:00'))
    expect(journey.landings.map(l => l.column)).toEqual([0, 1, 2, 1, 2, 3, 4])
    expect(journey.finished).toBe(true)
  })

  it('marks a move to an earlier state as back', () => {
    const journey = journeyBoard(log, {}).journeys.get('A-1')!
    expect(journey.landings.map(l => l.back)).toEqual([false, false, false, true, false, false, false])
    expect(journey.backMoves).toBe(1)
  })

  it('starts at the first landing when the first record names no from state', () => {
    const journey = journeyBoard(log, {}).journeys.get('A-2')!
    expect(journey.landings.map(l => [l.state, l.at])).toEqual([
      ['In Progress', at('02/09/2026 09:00')],
      ['Review', at('05/09/2026 09:00')],
    ])
    expect(journey.finished).toBe(false)
  })

  it('treats merged states as one column and one stay, dated by the first landing', () => {
    const { states, journeys } = journeyBoard(log, { inreview: 'Review' })
    expect(states).toEqual(['To Do', 'In Progress', 'Review', 'Done'])
    const landings = journeys.get('A-1')!.landings
    expect(landings.map(l => l.state)).toEqual(['To Do', 'In Progress', 'Review', 'In Progress', 'Review', 'Done'])
    expect(landings[4].at).toBe(at('06/09/2026 09:00'))
  })

  it('leaves out hidden states and joins the stays either side', () => {
    const { states, journeys } = journeyBoard(log, {}, ['review'])
    expect(states).toEqual(['To Do', 'In Progress', 'In Review', 'Done'])
    const journey = journeys.get('A-1')!
    expect(journey.landings.map(l => l.state)).toEqual(['To Do', 'In Progress', 'In Review', 'Done'])
    expect(journey.backMoves).toBe(0)
  })
})
