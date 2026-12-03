/**
 * An item's journey for Animate: the states it landed in, oldest first, placed
 * on a board with one column per workflow state.
 *
 * States follow the Workflow states panel: merged names are one column, and a
 * hidden state has no column and no landing. Landings that end up in the same
 * column as the one before (a merge, or a hidden state between them) are one
 * stay, dated by the first.
 */

import { displayName, isDoneState, mergedStates, stateKey, type StateMerges, type TransitionLog } from './transitions'

export interface Landing {
  state: string
  /** Index into the board's states. */
  column: number
  /** When the item landed. Null for the state the first record moves it out of: the file does not say when it got there. */
  at: number | null
  /** Landed in a column to the left of the one it left. */
  back: boolean
}

export interface Journey {
  landings: Landing[]
  backMoves: number
  /** The item's latest state is a done state. */
  finished: boolean
}

export interface JourneyBoard {
  /** Column names in workflow order. */
  states: string[]
  /** By item id. Items with no landing in a shown state are absent. */
  journeys: Map<string, Journey>
}

export function journeyBoard(log: TransitionLog, merges: StateMerges, hidden: readonly string[] = []): JourneyBoard {
  const states = mergedStates(log, merges).filter(name => !hidden.includes(stateKey(name)))
  const columnOf = new Map(states.map((name, index) => [name, index]))
  const journeys = new Map<string, Journey>()

  for (const item of log.items) {
    const landings: Landing[] = []
    const land = (key: string, at: number | null) => {
      const state = displayName(log, merges, key)
      const column = columnOf.get(state)
      const previous = landings[landings.length - 1]
      if (column === undefined || previous?.column === column) return
      landings.push({ state, column, at, back: previous !== undefined && column < previous.column })
    }
    const first = item.transitions[0]
    if (first.from) land(first.from, null)
    for (const transition of item.transitions) land(transition.to, transition.at)
    if (landings.length === 0) continue
    journeys.set(item.id, {
      landings,
      backMoves: landings.filter(landing => landing.back).length,
      finished: isDoneState(item.transitions[item.transitions.length - 1].to),
    })
  }
  return { states, journeys }
}
