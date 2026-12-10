# Flowgauge

**An honest read on how work actually flows through your team.**

Flowgauge turns a CSV of work items into the flow charts delivery coaches and agile practitioners use to talk about predictability: cycle time scatterplots, process behaviour charts, aging work in progress, throughput run charts, Monte Carlo forecasts and more. Upload a file, pick an analysis, walk the team through what the data says, and export the chart as a PNG for the deck.

Its point of view is simple: **averages and estimates mislead; distribution, variation and probability tell the truth.** The app shows its working and names its own limits. It tells you what percentage of items an average-based forecast would actually be right for, it says a process behaviour chart with no red points is evidence of stability and not proof, and it keeps findings drawn from your data apart from general guidance.

### Your data stays in your browser

Everything runs client-side. The CSV is parsed in the page with Papaparse and never uploaded anywhere. No account, no backend, no persistence: the file is the session.

---

## Contents

- [Quick start](#quick-start)
- [Preparing your data](#preparing-your-data)
- [The analyses](#the-analyses)
- [Working with the charts](#working-with-the-charts)
- [Development](#development)
- [Project structure](#project-structure)
- [Deployment](#deployment)

---

## Quick start

```bash
git clone https://github.com/andyxr/ct_scan.git
cd ct_scan
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (Next.js moves to 3001 or 3002 if the port is busy). Upload a CSV, or click **Use demo data** to explore with a sample set. A **guided tour** is offered on first visit and walks through each screen using the real controls.

Requires Node.js 20 or later.

---

## Preparing your data

Flowgauge accepts two file shapes. It works out which one you've given it from the headers.

### 1. One row per item

The simplest format: one row per work item.

```csv
item_id,start_date,end_date,item_type,estimate
PROJ-101,2026-03-02,2026-03-06,Story,3
PROJ-102,2026-03-03,2026-03-12,Bug,1
PROJ-103,2026-03-04,,Story,5
```

| Column | Required | Notes |
|---|---|---|
| `item_id` | Yes | Any unique reference. |
| `start_date` | Yes | When work started (the commitment point). |
| `end_date` | Yes | When the item was finished. **Leave blank for items still in progress**: they feed Aging WIP rather than the completed-work charts. |
| `item_type` | No | Story, Bug, Task… Adds a type filter and per-type colouring on every chart. |
| `estimate` | No | Numeric (story points, t-shirt sizes as numbers, etc.). Unlocks Correlation Analysis. |
| `current_state` | No | Where an open item sits now. Lets Aging WIP group items by state. |
| `<state>_days` | No | One column per workflow state holding whole days, e.g. `in_progress_days`, `in_review_days`. Unlocks Time Spent in State and per-item traces. |

**Cycle time is always derived from the two dates**, counted as inclusive whole days, so an item started and finished on the same day has a cycle time of 1. A `cycle_time` column is recognised but ignored, so there is one source of truth.

### 2. One row per status change (transition log)

Upload a history of every status move and Flowgauge folds it into one row per item for you, with time-in-state columns worked out automatically.

```csv
item_id,transition_date,from_state,to_state,item_type
PROJ-101,2026-03-02,To Do,In Progress,Story
PROJ-101,2026-03-04,In Progress,In Review,Story
PROJ-101,2026-03-06,In Review,Done,Story
```

- **Start** is the first move into *In Progress*. Items that never got there are left out.
- **End** is the move that began the item's final run of done states (*Done*, *Won't Do*, *Abandoned*, *Closed*…). An item whose latest state isn't done is open.
- **Time in state** sums every visit to a state, so rework loops are counted.

**Jira status-change exports upload unedited**: their column names (`Key`, `Status Transition.date`, `Status Transition.from`, `Status Transition.to`, …) are accepted as aliases.

A **Workflow states** panel lets you merge states that mean the same thing (give *Review* and *In Review* the same name) and untick states to leave them out of the state charts.

### Flexible headers and dates

- **Header matching** ignores case, spaces, underscores and hyphens, and accepts common alternatives: `Key`, `Issue Key` or `Ticket` for the ID; `Started` or `Commitment Date` for the start; `Done`, `Resolved` or `Closed` for the end; `Story Points` or `Points` for the estimate; `Issue Type` for the type; `Status` for the current state.
- **Dates** may be ISO 8601 (`2026-03-02` or `2026-03-02T08:16:30Z`) or `DD/MM/YYYY` (`02/03/2026`), detected per value.
- A header that matches nothing is **rejected visibly at upload** rather than guessed at.

---

## The analyses

Eleven analyses, chosen from a **wheel** after upload. Each analysis is an icon disc on a ring, joined by a spoke to a centre hub. Point at a disc (or tab to it) and the hub gives its title and what it shows, with an **Open** button; click the disc to open it directly. An analysis your file can't support is greyed out, and the hub gives the reason (for example, *"Needs an estimate column"*). On narrow screens the wheel becomes a numbered list.

### Cycle time

#### Cycle Time Analysis
A scatterplot of every completed item: finish date against cycle time.

- **Percentile lines** at the 50th, 75th, 85th and 95th, so you can say *"85% of items finish within N days"*.
- **Sprint overlay**: set your sprint length and see how many items fitted inside one.
- **Average overlay**, labelled with the percentile the average actually lands on: a reminder of how often an average-based forecast is wrong.
- **SLE assessment**: set a Service Level Expectation (e.g. *85% of items within 14 days*) and get a verdict (*Meets SLE*, *Marginal*, *Misses SLE*, or *Too few items*), the gap in days, whether the misses are spread out or concentrated in a few outliers, a per-type breakdown, and whether the trend is improving, worsening or flat.
- **Item trace**: click a dot to see that item's days in each workflow state against what finished items typically spent there.

#### Cycle Time Histogram
How many items took each number of days, with the same percentile lines. The shape of the distribution (the long right tail especially) at a glance.

#### Aging Work In Progress
Every open item plotted by how long it has been running, against the cycle times of finished work. The chart for the daily stand-up.

- **Percentile bands** colour the background, so an item drifting into the red is visibly older than 95% of finished work.
- **By workflow state**: one column per state, in workflow order. With enough history (10 finished items through a state), each column gets its own **pace bands** built from how old items were when they left *that* state, so an item is read against its own step, not the whole process.
- **Stalled items**: anything that has sat in one state longer than a threshold you set (default 5 days) is drawn as a red-edged square.
- **Readings** under the chart: count, average and total age, the oldest item, how many are behind pace or past the SLE, where they cluster, and how many are stalled.
- **Questions for the team**: prompts for the conversation about items in the red: was it ready, is it still worth doing, is it too big?
- An **age cursor** follows the pointer to read off ages; dots that share an age show their count.

*Needs at least one item with a blank `end_date`.*

#### Time Spent in State
How many days finished items spent in each workflow state, with a tail figure per state and the **slowest state flagged**: where work waits. Trace an individual item to compare it against the norm.

*Needs `<state>_days` columns or a transition log.*

### Stability and variation

#### Process Behaviour Chart
A Wheeler/Shewhart XmR chart over cycle times, in completion order.

- **Central line and natural process limits**, calculated by default with Wheeler's **median moving range** method, which resists being inflated by a few extreme points (falls back to the average moving range when the median is zero).
- A companion **moving range chart** with its upper range limit.
- **Signal detection**: points outside the limits, and runs of 8 or more on one side of the central line. Signals are marked by size and a halo, not colour alone.
- **Zoom** into a range of items by dragging across the chart.

#### Throughput Run Chart
Items completed per day, week or fortnight against the median. Uses **run chart rules** (six or more on one side of the median is a shift; five or more rising or falling is a trend), which make no assumption about the distribution and suit small whole-number counts better than mean-based limits. Partial periods are drawn but kept out of the median and the rules.

#### Throughput Histogram
How often a day, week or fortnight finished a given number of items, with the median and the *"85% of the time"* figure.

#### Throughput by Item Type
Completions per day, week or fortnight, stacked by item type. Shows how capacity is really being spent between features, bugs and everything else.

### Estimation and forecasting

#### Correlation Analysis
Estimates against actual cycle times. Each marker spans the full range of cycle times seen for one estimate value, so you can see how much a "3" really tells you about how long something will take.

*Needs a numeric `estimate` column.*

#### Monte Carlo Simulation
Probabilistic forecasting by resampling your historical daily throughput, zero-delivery days included (dropping them would forecast a team that never has a quiet day). Answers both questions:

- **How many?** How many items will be done by a given date.
- **When?** When will N items be done. Shown as a calendar coloured by chance of completion on or before each day.

Results at **50%, 85% and 95% confidence**, with the simulated distribution as a histogram.

**Batch-close detection**: days where far more items were closed than the process normally finishes (usually bookkeeping, not a burst of delivery) are flagged with an XmR check on daily completions. You're asked once per file whether to cap them at the process limit so the forecast doesn't treat a backlog sweep as repeatable throughput.

### Workflow

#### Animate
Pick an item from a transition log and replay its journey on a board with one column per workflow state. Its card moves to each state it landed in, each landing dated; **moves back to an earlier state run leftward in red**. Play, step and speed controls.

*Needs a transition log.*

---

## Working with the charts

These work across every analysis:

| Feature | What it does |
|---|---|
| **Item type filter** | Narrow every chart to one or more types. Colours per type can be changed. |
| **Date range** | Restrict the analysis to a window of finish dates. |
| **Maximise** | Each chart can take over the full viewport and hide its explanatory text, for projecting in a room or on a call. |
| **PNG export** | Rasterises the chart at 2× resolution, with its readings panel where there is one, ready to drop into a slide deck or report. |
| **Analysis discs** | A row of icon discs across the top of every analysis, in the wheel's style: point at one for what it shows (or why it's unavailable), click to switch without losing filters. The last disc returns to the full wheel. |
| **Themes** | Default, MacOS8, Liquid Glass and Paper. Remembered between visits. |
| **Guided tour** | A step-by-step walkthrough of every screen, driven through the real controls. |

Charts are designed to stay legible at projection distance and as images away from the app. Series colours vary in both hue and lightness to remain distinguishable with common colour-vision deficiencies, and every animation respects `prefers-reduced-motion`.

---

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests for the analysis layer (`lib/`) |

`npm install` also points git at `.githooks/`, whose pre-commit hook blocks a commit while new source files under `app/`, `components/` or `lib/` are untracked: the commonest cause of a broken deploy.

### Tech stack

- **Next.js 15** (App Router) with **React 18**
- **TypeScript** in strict mode
- **Tailwind CSS 4** via PostCSS
- **Recharts 3** for charting
- **Papaparse** for in-browser CSV parsing
- **Lucide** icons
- **Vitest** for tests

---

## Project structure

```
app/            Next.js entry: page.tsx holds app state and routing between screens
components/     One component per analysis, plus controls, modals, tour and export
lib/            Pure, tested logic: CSV parsing, percentiles, SLE, XmR and run rules,
                Monte Carlo, aging, time-in-state, transition logs, batch closes, PNG export
```

The calculation logic lives in `lib/` with no React dependency, so each statistical method can be tested on its own. Each analysis component in `components/` reads from it and handles only presentation.

Themes are implemented as a token remap in `app/globals.css`: each theme rebinds Tailwind's colour, radius and shadow tokens under `[data-theme="…"]`, so components need no theme-specific classes. Item-type chart colours live in `lib/colours.ts`.

---

## Deployment

Configured for **Netlify** (`netlify.toml`): builds with `npm run build` on Node 20 using the Next.js runtime plugin. Because there's no backend, any host that can serve a Next.js app will do.

---

## About

Flowgauge is developed by Andy Deighton of [Ljomi Systems Ltd](https://ljomi-systems.com).
