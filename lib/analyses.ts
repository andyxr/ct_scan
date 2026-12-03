import { ChartScatter, ChartNoAxesColumnIncreasing, Hourglass, Activity, ChartLine, ChartColumnBig, ChartColumnStacked, ChartColumn, Dices, Timer, Route, type LucideIcon } from 'lucide-react'
import { hasUsableEstimate, toInProgressItems, type ColumnMap, type CsvRow } from './csv'
import { stateColumns } from './timeInState'

export type AnalysisId = 'cycle-time' | 'cycle-time-histogram' | 'aging-wip' | 'time-in-state' | 'process-behaviour' | 'throughput-run' | 'throughput-histogram' | 'throughput-by-type' | 'correlation' | 'monte-carlo' | 'animate'

export interface Analysis {
  id: AnalysisId
  title: string
  description: string
  Icon: LucideIcon
  // Hover motion that echoes the chart: points scatter, sand runs, a trace
  // pulses, a run climbs, a histogram rises, bars grow, dice shake, a route advances.
  hoverClass: string
  /**
   * Why the whole file cannot support this analysis, or null when it can.
   * Judged on the unfiltered file: availability is a property of the upload,
   * not of the current type or date filter.
   */
  unavailableReason: (data: CsvRow[], columns: ColumnMap, hasTransitionLog: boolean) => string | null
}

const ESTIMATE_REQUIRED_REASON = 'Needs an estimate column'
const ESTIMATE_NOT_NUMERIC_REASON = 'The estimate column has values that are not numbers'
const IN_PROGRESS_REQUIRED_REASON = 'Needs at least one in-progress item: a row with a blank end_date'

const STATE_DAYS_REQUIRED_REASON = 'Needs a column of days per state, such as in_progress_days'

const TRANSITION_LOG_REQUIRED_REASON = 'Needs a file of status changes: one row per transition'

const always = () => null

function estimateReason(data: CsvRow[], columns: ColumnMap): string | null {
  if (hasUsableEstimate(data, columns)) return null
  return columns.estimate ? ESTIMATE_NOT_NUMERIC_REASON : ESTIMATE_REQUIRED_REASON
}

function inProgressReason(data: CsvRow[], columns: ColumnMap): string | null {
  return toInProgressItems(data, columns).length > 0 ? null : IN_PROGRESS_REQUIRED_REASON
}

export const ANALYSES: readonly Analysis[] = [
  {
    id: 'cycle-time',
    title: 'Cycle Time Analysis',
    description: 'Analyse cycle times with 85th percentile visualization',
    Icon: ChartScatter,
    hoverClass: 'group-hover:animate-bounce',
    unavailableReason: always,
  },
  {
    id: 'cycle-time-histogram',
    title: 'Cycle Time Histogram',
    description: 'How many items took each number of days, with percentile lines',
    Icon: ChartNoAxesColumnIncreasing,
    hoverClass: 'transition-transform duration-300 origin-bottom group-hover:scale-y-125',
    unavailableReason: always,
  },
  {
    id: 'aging-wip',
    title: 'Aging Work In Progress',
    description: 'See how long each open item has been running against completed cycle times',
    Icon: Hourglass,
    hoverClass: 'transition-transform duration-500 group-hover:rotate-180',
    unavailableReason: inProgressReason,
  },
  {
    id: 'time-in-state',
    title: 'Time Spent in State',
    description: 'How many days finished items spent in each workflow state',
    Icon: Timer,
    hoverClass: 'transition-transform duration-500 group-hover:rotate-90',
    unavailableReason: data => (stateColumns(data).length > 0 ? null : STATE_DAYS_REQUIRED_REASON),
  },
  {
    id: 'process-behaviour',
    title: 'Process Behaviour Chart',
    description: 'Visualise process stability and predictability',
    Icon: Activity,
    hoverClass: 'group-hover:animate-pulse',
    unavailableReason: always,
  },
  {
    id: 'throughput-run',
    title: 'Throughput Run Chart',
    description: 'Items completed per day, week or fortnight against the median',
    Icon: ChartLine,
    hoverClass: 'transition-transform duration-300 group-hover:-translate-y-1',
    unavailableReason: always,
  },
  {
    id: 'throughput-histogram',
    title: 'Throughput Histogram',
    description: 'How often each day, week or fortnight finished a given number of items',
    Icon: ChartColumnBig,
    hoverClass: 'transition-transform duration-300 origin-bottom group-hover:scale-y-125',
    unavailableReason: always,
  },
  {
    id: 'throughput-by-type',
    title: 'Throughput by Item Type',
    description: 'Items completed per day, week or fortnight, stacked by type',
    Icon: ChartColumnStacked,
    hoverClass: 'transition-transform duration-300 group-hover:-translate-y-1',
    unavailableReason: always,
  },
  {
    id: 'correlation',
    title: 'Correlation Analysis',
    description: 'Analyse correlation between estimates and cycle time ranges',
    Icon: ChartColumn,
    hoverClass: 'transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-6',
    unavailableReason: estimateReason,
  },
  {
    id: 'monte-carlo',
    title: 'Monte Carlo Simulation',
    description: 'Forecast delivery probabilities',
    Icon: Dices,
    hoverClass: 'group-hover:animate-wiggle',
    unavailableReason: always,
  },
  {
    id: 'animate',
    title: 'Animate',
    description: 'Replay one item’s journey through the workflow states, backward moves included',
    Icon: Route,
    hoverClass: 'transition-transform duration-300 group-hover:translate-x-1',
    unavailableReason: (_data, _columns, hasTransitionLog) => (hasTransitionLog ? null : TRANSITION_LOG_REQUIRED_REASON),
  },
]
