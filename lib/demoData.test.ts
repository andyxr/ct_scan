import { describe, expect, it } from 'vitest'
import { DEMO_DATA, DEMO_ITEMS } from './demoData'
import { detectTransitionColumns, mergedStates, readTransitionLog, uploadError } from './transitions'
import { detectColumns, toInProgressItems, toWorkItems } from './csv'
import { stateColumns, timeInState } from './timeInState'

describe('demo data', () => {
  const log = readTransitionLog(DEMO_DATA, detectTransitionColumns(DEMO_DATA)!)

  it('uploads as a transition log', () => {
    expect(uploadError(DEMO_DATA)).toBeNull()
  })

  it('folds into 30 finished and 7 open items', () => {
    const columns = detectColumns(DEMO_ITEMS)
    expect(toWorkItems(DEMO_ITEMS, columns)).toHaveLength(30)
    expect(toInProgressItems(DEMO_ITEMS, columns)).toHaveLength(7)
  })

  it('keeps the outliers', () => {
    const items = toWorkItems(DEMO_ITEMS, detectColumns(DEMO_ITEMS))
    const byId = Object.fromEntries(items.map(item => [item.id, item.cycleTime]))
    expect(byId['DEMO-14']).toBe(34)
    expect(byId['DEMO-23']).toBe(29)
  })

  it('has Review and Code Review to merge, in workflow order', () => {
    expect(mergedStates(log, {})).toEqual(['To Do', 'In Progress', 'Code Review', 'Review', 'Ready for Test', 'Testing', 'Done'])
  })

  it('gives Time Spent in State a column per work state', () => {
    expect(stateColumns(DEMO_ITEMS).map(column => column.label)).toEqual(['In Progress', 'Code Review', 'Review', 'Ready for Test', 'Testing'])
  })

  it('makes Ready for Test the slowest state at the 85th percentile', () => {
    const columns = timeInState(DEMO_ITEMS, [0.5, 0.85]).columns.filter(column => column.entries.length >= 5)
    const slowest = [...columns].sort((a, b) => b.percentiles[0.85] - a.percentiles[0.85])
    expect(slowest[0].label).toBe('Ready for Test')
    expect(slowest[0].percentiles[0.85]).toBeGreaterThan(slowest[1].percentiles[0.85])
  })
})
