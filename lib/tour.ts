import type { AnalysisId } from './analyses'
import { GLASS_MODES, THEMES, type GlassMode, type ThemeId } from './theme'

/**
 * Which screen a tour step needs on show. The page owns the app state, so it
 * turns a scene into data and a selected analysis; any scene past the upload
 * screen runs on the demo file.
 */
export type TourScene =
  | { screen: 'upload' }
  | { screen: 'analyses' }
  | { screen: 'analysis'; id: AnalysisId }

/**
 * A control the step sets before it shows, by clicking it until its
 * `data-tour-state` reads `state`. Clicking the real control, rather than
 * reaching into component state, means the tour shows exactly what a user's
 * own click would.
 */
export interface TourEnsure {
  target: string
  state: string
}

export interface TourStep {
  id: string
  title: string
  body: string
  scene: TourScene
  /** `data-tour` value of the element to spotlight. None centres the toast on nothing in particular. */
  target?: string
  ensure?: TourEnsure
  /** Themes the step cycles the page through while it is up. */
  themes?: readonly ThemeFrame[]
}

export interface ThemeFrame {
  theme: ThemeId
  mode?: GlassMode
  label: string
}

/** Every theme, with Liquid Glass shown in each of its modes. Derived so a new theme joins the show. */
export const THEME_SHOW: readonly ThemeFrame[] = THEMES.flatMap<ThemeFrame>(t =>
  t.id === 'liquid-glass'
    ? GLASS_MODES.map(m => ({ theme: t.id, mode: m.id, label: `${t.label} ${m.label.toLowerCase()}` }))
    : [{ theme: t.id, label: t.label }]
)

export const TOUR_OFFERED_KEY = 'flowgauge-tour-offered'

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Flowgauge',
    body: 'This tour covers loading data, each chart, and the controls you’ll use most. It runs on demo data and puts back whatever you had open when it ends. Use the buttons or arrow keys; Esc leaves at any time.',
    scene: { screen: 'upload' },
  },
  {
    id: 'byo-csv',
    title: 'Bring your own CSV',
    body: 'Drop an export from your tracker here, or click to browse. It needs item_id, start_date and end_date, or one row per status change; estimate and item_type unlock more. The notes above show the shapes it accepts. Your file is read in the browser and never uploaded.',
    scene: { screen: 'upload' },
    target: 'byo-csv',
  },
  {
    id: 'demo-data',
    title: 'Or use demo data',
    body: 'No export to hand? Demo data loads a sample status-change log: 37 items across three months, 30 finished and 7 still in progress. The tour loads it next.',
    scene: { screen: 'upload' },
    target: 'demo-data',
  },
  {
    id: 'analyses',
    title: 'Pick an analysis',
    body: 'Each point on the wheel opens a chart. Point at one and the centre describes it; if your file can’t support it, such as Correlation without an estimate column, the centre says why.',
    scene: { screen: 'analyses' },
    target: 'analysis-list',
  },
  {
    id: 'cycle-time',
    title: 'Cycle Time Analysis',
    body: 'Each dot is a finished item: when it ended and how many days it took. The percentile lines show how long most work takes. The 85th is the usual basis for a service level expectation.',
    scene: { screen: 'analysis', id: 'cycle-time' },
    target: 'analysis-panel',
  },
  {
    id: 'analysis-nav',
    title: 'Switch analyses',
    body: 'These discs jump straight to another analysis; point at one to see what it shows, or why your file can’t support it. The last disc takes you back to the full wheel.',
    scene: { screen: 'analysis', id: 'cycle-time' },
    target: 'analysis-nav',
  },
  {
    id: 'cycle-time-histogram',
    title: 'Cycle Time Histogram',
    body: 'The same finished items, counted by how many days they took. Most work bunches on the left; the long tail on the right is what makes delivery unpredictable. The percentile lines match the scatterplot.',
    scene: { screen: 'analysis', id: 'cycle-time-histogram' },
    target: 'analysis-panel',
  },
  {
    id: 'item-types',
    title: 'Filter by item type',
    body: 'Tick one or more types to narrow every chart to them; All clears the filter. Each checkbox takes its type’s colour, so the row doubles as the chart key. Try it now.',
    scene: { screen: 'analysis', id: 'cycle-time' },
    target: 'item-types',
  },
  {
    id: 'aging-wip',
    title: 'Aging Work In Progress',
    body: 'Each dot is an item still open, in a column for the workflow state it sits in, placed by how long it has been running. Behind each column are its pace bands: how old finished items were when they left that state. An item in the red is older than 95% of work that went through that step, and needs a conversation. The dashed lines are the whole-process percentiles; Bands switches the colour to them. A square is a stalled item, sat in one state past the days you set. The readings underneath say how many are behind pace or stalled, and which state to look at first. Columns can switch to item type.',
    scene: { screen: 'analysis', id: 'aging-wip' },
    target: 'analysis-panel',
  },
  {
    id: 'workflow-states',
    title: 'Workflow states',
    body: 'A file of status changes lists its workflow states here. Untick a state to leave it out of Aging Work In Progress and Time Spent in State. Give two states the same name to merge them: in the demo, Review and Code Review are one step under two names. The tour has opened it for you.',
    scene: { screen: 'analysis', id: 'aging-wip' },
    target: 'workflow-states',
    ensure: { target: 'workflow-states-toggle', state: 'open' },
  },
  {
    id: 'time-in-state',
    title: 'Time Spent in State',
    body: 'Days finished items spent in each workflow state, with a heat strip of that state’s percentiles behind its column. The tail figure under each, 85th over median, tells a uniformly slow state from one where a few items get stuck. The slowest state is flagged; Don’t flag this state drops one you expect to be slow.',
    scene: { screen: 'analysis', id: 'time-in-state' },
    target: 'analysis-panel',
  },
  {
    id: 'trace-item',
    title: 'Trace an item',
    body: 'Pick an item here, or click its dot, to see its days in each shown workflow state beside the chart. Cycle Time Analysis and Aging Work In Progress have it too. Each bar is coloured by where it sits among finished items in that state. A dotted row is a state the item went round; on Aging Work In Progress, a hatched bar is the state it sits in now and faded rows are states it has not reached yet.',
    scene: { screen: 'analysis', id: 'time-in-state' },
    target: 'trace-item',
  },
  {
    id: 'animate',
    title: 'Animate',
    body: 'Replay one item’s status changes on a board with a column per workflow state. Its chip moves to each state it landed in and the date is stamped where it lands; a move back to an earlier state runs leftward in red. Pick an item, or let Surprise me choose; the tour has picked one that was sent back. Needs a file of status changes.',
    scene: { screen: 'analysis', id: 'animate' },
    target: 'analysis-panel',
    ensure: { target: 'animate-surprise', state: 'chosen' },
  },
  {
    id: 'process-behaviour',
    title: 'Process Behaviour Chart',
    body: 'Cycle times in the order items finished, with a central line and natural process limits. A point outside the limits is a signal worth investigating; points inside are routine variation.',
    scene: { screen: 'analysis', id: 'process-behaviour' },
    target: 'analysis-panel',
  },
  {
    id: 'sprint-length',
    title: 'Show sprint length',
    body: 'Show sprint length draws your sprint as a line across the chart and counts the items that finished within it. Set the length in days alongside; Explainer covers how to read it. The tour has ticked it for you.',
    scene: { screen: 'analysis', id: 'process-behaviour' },
    target: 'sprint-length',
    ensure: { target: 'sprint-toggle', state: 'on' },
  },
  {
    id: 'throughput-run',
    title: 'Throughput Run Chart',
    body: 'Items finished per week, or per day or fortnight, against the median. Six in a row on one side of the median, or five rising or falling, turns red: a sign the process changed. Hollow points are partial weeks at the edges of the data.',
    scene: { screen: 'analysis', id: 'throughput-run' },
    target: 'analysis-panel',
  },
  {
    id: 'throughput-histogram',
    title: 'Throughput Histogram',
    body: 'How often a week finished 0, 1, 2 or more items. It is the spread Monte Carlo samples from: a wide one, or a tall bar at zero, means less certain forecasts. The 85% line marks the count most weeks reach.',
    scene: { screen: 'analysis', id: 'throughput-histogram' },
    target: 'analysis-panel',
  },
  {
    id: 'throughput-by-type',
    title: 'Throughput by Item Type',
    body: 'Each week’s completions, stacked by type. Switch to Share % to see how the mix shifts, such as bugs taking a growing slice of capacity.',
    scene: { screen: 'analysis', id: 'throughput-by-type' },
    target: 'analysis-panel',
  },
  {
    id: 'correlation',
    title: 'Correlation Analysis',
    body: 'Each marker spans the shortest to longest cycle time for one estimate value. When the spans overlap heavily, estimates aren’t predicting how long work takes.',
    scene: { screen: 'analysis', id: 'correlation' },
    target: 'analysis-panel',
  },
  {
    id: 'monte-carlo-how-many',
    title: 'Monte Carlo: How many?',
    body: 'Pick a date and the simulation replays your daily throughput thousands of times to forecast how many items you’ll finish by then, at 50%, 85% and 95% confidence.',
    scene: { screen: 'analysis', id: 'monte-carlo' },
    target: 'analysis-panel',
    ensure: { target: 'mc-mode', state: 'how-many' },
  },
  {
    id: 'monte-carlo-when',
    title: 'Monte Carlo: When?',
    body: 'This switch asks the opposite question: enter how many items you want, and the forecast gives the dates you’re likely to have them by. Calendar lays those odds out day by day.',
    scene: { screen: 'analysis', id: 'monte-carlo' },
    target: 'mc-mode',
    ensure: { target: 'mc-mode', state: 'when' },
  },
  {
    id: 'themes',
    title: 'Pick a theme',
    body: 'The same sheet comes in several skins. The tour is cycling through them now; click one to hold it. Choose yours from Theme in the header and Flowgauge remembers it. Finish puts back your own theme and whatever you had open; Tour in the header runs this again.',
    scene: { screen: 'analysis', id: 'monte-carlo' },
    target: 'theme-select',
    themes: THEME_SHOW,
  },
]
