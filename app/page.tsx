'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import FileUpload from '@/components/FileUpload'
import ActionSelector from '@/components/ActionSelector'
import AnalysisNav from '@/components/AnalysisNav'
import ItemTypeControl from '@/components/ItemTypeControl'
import DateRangeControl from '@/components/DateRangeControl'
import {
  OPEN_DATE_RANGE,
  detectColumns,
  endDateSpan,
  filterByDateRange,
  filterByItemType,
  itemTypesIn,
  toInProgressItems,
  toWorkItems,
  type DateRange,
  type CsvRow,
} from '@/lib/csv'
import { colourForIndex } from '@/lib/colours'
import type { AnalysisId } from '@/lib/analyses'
import AboutLink from '@/components/AboutLink'
import ThemeSelect from '@/components/ThemeSelect'
import SplashScreen from '@/components/SplashScreen'
import GuidedTour, { TourOffer } from '@/components/GuidedTour'
import { DEMO_DATA } from '@/lib/demoData'
import { currentStateEntries, detectTransitionColumns, exitAges, mergedStates, readTransitionLog, stateDaysUntil, toItemRows, type StateMerges } from '@/lib/transitions'
import StateMergeControl from '@/components/StateMergeControl'
import { scanBatchCloses } from '@/lib/batchCloses'
import BatchCloseModal from '@/components/BatchCloseModal'
import { TOUR_OFFERED_KEY, TOUR_STEPS, type TourScene } from '@/lib/tour'

const CycleTimeAnalysis = dynamic(
  () => import('@/components/CycleTimeAnalysis'),
  { ssr: false }
)

const CorrelationAnalysis = dynamic(
  () => import('@/components/CorrelationAnalysis'),
  { ssr: false }
)

const ProcessBehaviourAnalysis = dynamic(
  () => import('@/components/ProcessBehaviourAnalysis'),
  { ssr: false }
)

const ThroughputRunAnalysis = dynamic(
  () => import('@/components/ThroughputRunAnalysis'),
  { ssr: false }
)

const ThroughputHistogramAnalysis = dynamic(
  () => import('@/components/ThroughputHistogramAnalysis'),
  { ssr: false }
)

const CycleTimeHistogramAnalysis = dynamic(
  () => import('@/components/CycleTimeHistogramAnalysis'),
  { ssr: false }
)

const ThroughputByTypeAnalysis = dynamic(
  () => import('@/components/ThroughputByTypeAnalysis'),
  { ssr: false }
)

const AgingWipAnalysis = dynamic(
  () => import('@/components/AgingWipAnalysis'),
  { ssr: false }
)

const TimeInStateAnalysis = dynamic(
  () => import('@/components/TimeInStateAnalysis'),
  { ssr: false }
)

const MonteCarloAnalysis = dynamic(
  () => import('@/components/MonteCarloAnalysis'),
  { ssr: false }
)

const AnimateJourney = dynamic(
  () => import('@/components/AnimateJourney'),
  { ssr: false }
)

export type AnalysisAction = AnalysisId | null

/** Whether Monte Carlo forecasts cap the file's batch-close days. Asked once per file. */
type BatchCloseChoice = 'undecided' | 'discount' | 'keep'

export default function Home() {
  /** The file as uploaded: one row per item, or one row per status transition. */
  const [upload, setUpload] = useState<CsvRow[]>([])
  const [stateMerges, setStateMerges] = useState<StateMerges>({})
  /** State keys left out of the state charts. */
  const [hiddenStates, setHiddenStates] = useState<string[]>([])
  /** State keys Time Spent in State never flags as the slowest. */
  const [unflaggedStates, setUnflaggedStates] = useState<string[]>([])
  const [selectedAction, setSelectedAction] = useState<AnalysisAction>(null)
  /** Empty means All. */
  const [itemTypeSelection, setItemTypeSelection] = useState<string[]>([])
  const [dateRange, setDateRange] = useState<DateRange>(OPEN_DATE_RANGE)
  /** User overrides only. Types without one fall back to the palette, so a new file leaves no stale keys. */
  const [colourOverrides, setColourOverrides] = useState<Record<string, string>>({})
  const [batchCloseChoice, setBatchCloseChoice] = useState<BatchCloseChoice>('undecided')

  // A transition log is folded into one row per item, so every analysis reads one shape.
  const transitionLog = useMemo(() => {
    const transitionColumns = detectTransitionColumns(upload)
    return transitionColumns ? readTransitionLog(upload, transitionColumns) : null
  }, [upload])
  const csvData = useMemo(
    () => (transitionLog ? toItemRows(transitionLog, stateMerges) : upload),
    [transitionLog, stateMerges, upload]
  )
  const workflowStates = useMemo(
    () => (transitionLog ? mergedStates(transitionLog, stateMerges) : undefined),
    [transitionLog, stateMerges]
  )
  // Per-item days per state to any moment, so an open item's trace includes its current state so far.
  const stateDaysFor = useMemo(
    () => (transitionLog ? (id: string, until: number) => stateDaysUntil(transitionLog, stateMerges, id, until) : undefined),
    [transitionLog, stateMerges]
  )
  // Per finished item, its age when it left each state: the Aging WIP pace bands.
  const stateExitAges = useMemo(
    () => (transitionLog ? exitAges(transitionLog, stateMerges) : undefined),
    [transitionLog, stateMerges]
  )
  // When each open item entered its current state: Aging WIP's stalled highlight.
  const enteredAt = useMemo(() => (transitionLog ? currentStateEntries(transitionLog) : undefined), [transitionLog])
  const columns = useMemo(() => detectColumns(csvData), [csvData])
  // Unfiltered: a batch close is a fact about the file, and filtering must not move the limit.
  const batchCloses = useMemo(() => scanBatchCloses(csvData), [csvData])
  const itemTypes = useMemo(() => itemTypesIn(csvData, columns), [csvData, columns])
  const endSpan = useMemo(() => endDateSpan(csvData, columns), [csvData, columns])
  const inProgressCount = useMemo(
    () => toInProgressItems(csvData, columns).length,
    [csvData, columns]
  )
  const filteredData = useMemo(
    () => filterByDateRange(filterByItemType(csvData, columns, itemTypeSelection), columns, dateRange),
    [csvData, columns, itemTypeSelection, dateRange]
  )
  const filteredCounts = useMemo(() => ({
    completed: toWorkItems(filteredData, columns).length,
    inProgress: toInProgressItems(filteredData, columns).length,
  }), [filteredData, columns])
  // Keyed off the unfiltered type list on purpose: a type keeps its colour whatever the filter shows.
  const typeColours = useMemo(() => Object.fromEntries(
    itemTypes.map((type, index) => [type, colourOverrides[type] ?? colourForIndex(index)])
  ), [itemTypes, colourOverrides])

  const [showSplash, setShowSplash] = useState(true)
  /** Index into TOUR_STEPS while the tour runs. */
  const [tourStep, setTourStep] = useState<number | null>(null)
  const [tourOffered, setTourOffered] = useState(false)
  /** What the user had open when the tour started, put back when it ends. */
  const beforeTour = useRef<{
    upload: CsvRow[]
    stateMerges: StateMerges
    hiddenStates: string[]
    unflaggedStates: string[]
    selectedAction: AnalysisAction
    itemTypeSelection: string[]
    dateRange: DateRange
    colourOverrides: Record<string, string>
    batchCloseChoice: BatchCloseChoice
  } | null>(null)

  // The tour is offered once the splash clears, to a browser that has never seen the offer.
  // Stable, because SplashScreen restarts its timers whenever onDone changes.
  const handleSplashDone = useCallback(() => {
    setShowSplash(false)
    try {
      if (!localStorage.getItem(TOUR_OFFERED_KEY)) setTourOffered(true)
    } catch {
      // Storage unavailable: no record of the offer, so no offer.
    }
  }, [])

  const handleFileUpload = (data: CsvRow[]) => {
    setUpload(data)
    setStateMerges({})
    setHiddenStates([])
    setUnflaggedStates([])
    setSelectedAction(null)
    setItemTypeSelection([])
    setDateRange(OPEN_DATE_RANGE)
    setColourOverrides({})
    setBatchCloseChoice('undecided')
  }

  const handleActionSelect = (action: AnalysisAction) => {
    setSelectedAction(action)
  }

  const handleReset = () => {
    setUpload([])
    setStateMerges({})
    setHiddenStates([])
    setUnflaggedStates([])
    setSelectedAction(null)
    setItemTypeSelection([])
    setDateRange(OPEN_DATE_RANGE)
    setColourOverrides({})
    setBatchCloseChoice('undecided')
  }

  const markTourOffered = () => {
    setTourOffered(false)
    try {
      localStorage.setItem(TOUR_OFFERED_KEY, '1')
    } catch {
      // Storage unavailable; the offer just comes back next visit.
    }
  }

  const showTourScene = (scene: TourScene) => {
    if (scene.screen === 'upload') return handleReset()
    // Reloading demo data only when it is not already open keeps a filter the user tried mid-tour.
    if (upload !== DEMO_DATA) handleFileUpload(DEMO_DATA)
    setSelectedAction(scene.screen === 'analysis' ? scene.id : null)
  }

  const goToTourStep = (index: number) => {
    setTourStep(index)
    showTourScene(TOUR_STEPS[index].scene)
  }

  const startTour = () => {
    markTourOffered()
    if (tourStep !== null) return
    beforeTour.current = { upload, stateMerges, hiddenStates, unflaggedStates, selectedAction, itemTypeSelection, dateRange, colourOverrides, batchCloseChoice }
    goToTourStep(0)
  }

  const endTour = () => {
    setTourStep(null)
    const before = beforeTour.current
    if (!before) return
    setUpload(before.upload)
    setStateMerges(before.stateMerges)
    setHiddenStates(before.hiddenStates)
    setUnflaggedStates(before.unflaggedStates)
    setSelectedAction(before.selectedAction)
    setItemTypeSelection(before.itemTypeSelection)
    setDateRange(before.dateRange)
    setColourOverrides(before.colourOverrides)
    setBatchCloseChoice(before.batchCloseChoice)
    beforeTour.current = null
  }

  const fileSpan = useMemo(() => {
    const items = toWorkItems(csvData, columns)
    if (items.length === 0) return null
    // toWorkItems returns items oldest-first by end date, so the ends are the span.
    return `${items[0].originalEndDate} – ${items[items.length - 1].originalEndDate}`
  }, [csvData, columns])

  return (
    // Column layout so the footer rule closes the sheet at the foot of the
    // viewport rather than floating directly under short content.
    <main className="flex min-h-screen flex-col">
      {showSplash && <SplashScreen onDone={handleSplashDone} />}
      {tourStep !== null && <GuidedTour index={tourStep} onNavigate={goToTourStep} onEnd={endTour} />}
      {tourOffered && tourStep === null && <TourOffer onStart={startTour} onDismiss={markTourOffered} />}
      {batchCloses.closes.length > 0 && batchCloseChoice === 'undecided' && tourStep === null && (
        <BatchCloseModal
          scan={batchCloses}
          onDiscount={() => setBatchCloseChoice('discount')}
          onKeep={() => setBatchCloseChoice('keep')}
        />
      )}

      {/* The sheet's printed banner. A form states what it is and what was
          entered on it before any of the entries. */}
      <header className="sheet-banner">
        <div className="container mx-auto flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <h1 className="text-2xl font-bold uppercase tracking-[0.2em]">Flowgauge</h1>
          <p className="text-xs tracking-[0.14em] opacity-75">
            Delivery flow record
          </p>
          {/* The stamped fields record what was entered on the sheet, so they
              appear once there is an entry rather than standing empty. */}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-[0.6875rem]">
            {csvData.length > 0 && (
              <>
                <SheetField label="Items" value={String(csvData.length)} />
                {inProgressCount > 0 && (
                  <SheetField label="In progress" value={String(inProgressCount)} />
                )}
                {fileSpan && <SheetField label="Span" value={fileSpan} />}
                {itemTypes.length > 0 && (
                  <SheetField label="Types" value={String(itemTypes.length)} />
                )}
              </>
            )}
            <button
              type="button"
              onClick={startTour}
              className="sheet-field px-2 py-1 underline decoration-1 underline-offset-2 hover:opacity-75"
            >
              Tour
            </button>
            <AboutLink />
            <ThemeSelect />
          </div>
        </div>
      </header>

      <div className="container mx-auto flex-1 px-4 py-8">

      {csvData.length === 0 ? (
        <FileUpload onUpload={handleFileUpload} />
      ) : selectedAction === null ? (
        <div>
          <div className="mb-4">
            <button
              onClick={handleReset}
              className="text-sm text-gray-600 hover:text-gray-900 underline"
            >
              Upload different file
            </button>
          </div>
          {/* Unfiltered on purpose: availability is a property of the file, not the current filter. */}
          <ActionSelector onActionSelect={handleActionSelect} data={csvData} hasTransitionLog={transitionLog !== null} />
        </div>
      ) : (
        <div>
          <AnalysisNav
            current={selectedAction}
            onSelect={handleActionSelect}
            onShowWheel={() => handleActionSelect(null)}
            onReset={handleReset}
            // Unfiltered on purpose: a type selection must never disable the tab the user is on.
            data={csvData}
            hasTransitionLog={transitionLog !== null}
          />

          <ItemTypeControl
            types={itemTypes}
            value={itemTypeSelection}
            onChange={setItemTypeSelection}
            typeColours={typeColours}
            completedCount={filteredCounts.completed}
            inProgressCount={filteredCounts.inProgress}
            inProgressCharted={selectedAction === 'aging-wip' || selectedAction === 'animate'}
          />

          <DateRangeControl
            value={dateRange}
            span={endSpan}
            onChange={setDateRange}
            matchedCount={filteredData.length}
            totalCount={csvData.length}
          />

          {transitionLog && (
            <StateMergeControl
              log={transitionLog}
              value={stateMerges}
              onChange={setStateMerges}
              hidden={hiddenStates}
              onHiddenChange={setHiddenStates}
            />
          )}

          <div data-tour="analysis-panel">
          {selectedAction === 'cycle-time' && (
            <CycleTimeAnalysis
              data={filteredData}
              hiddenStates={hiddenStates}
              typeColours={typeColours}
              onTypeColourChange={(type, colour) => setColourOverrides(prev => ({ ...prev, [type]: colour }))}
              onResetTypeColours={() => setColourOverrides({})}
            />
          )}

          {selectedAction === 'cycle-time-histogram' && (
            <CycleTimeHistogramAnalysis data={filteredData} />
          )}

          {selectedAction === 'aging-wip' && (
            <AgingWipAnalysis
              data={filteredData}
              stateOrder={workflowStates}
              hiddenStates={hiddenStates}
              stateDaysFor={stateDaysFor}
              exitAges={stateExitAges}
              enteredAt={enteredAt}
              typeColours={typeColours}
              onTypeColourChange={(type, colour) => setColourOverrides(prev => ({ ...prev, [type]: colour }))}
              onResetTypeColours={() => setColourOverrides({})}
            />
          )}

          {selectedAction === 'time-in-state' && (
            <TimeInStateAnalysis
              data={filteredData}
              hiddenStates={hiddenStates}
              unflaggedStates={unflaggedStates}
              onUnflaggedStatesChange={setUnflaggedStates}
            />
          )}

          {selectedAction === 'process-behaviour' && (
            <ProcessBehaviourAnalysis data={filteredData} />
          )}

          {selectedAction === 'throughput-run' && (
            <ThroughputRunAnalysis
              data={filteredData}
              batchCloses={batchCloses}
              discountBatchCloses={batchCloseChoice === 'discount'}
              onDiscountBatchClosesChange={discount => setBatchCloseChoice(discount ? 'discount' : 'keep')}
            />
          )}

          {selectedAction === 'throughput-histogram' && (
            <ThroughputHistogramAnalysis
              data={filteredData}
              batchCloses={batchCloses}
              discountBatchCloses={batchCloseChoice === 'discount'}
              onDiscountBatchClosesChange={discount => setBatchCloseChoice(discount ? 'discount' : 'keep')}
            />
          )}

          {selectedAction === 'throughput-by-type' && (
            <ThroughputByTypeAnalysis data={filteredData} typeColours={typeColours} />
          )}

          {selectedAction === 'correlation' && (
            <CorrelationAnalysis data={filteredData} />
          )}

          {selectedAction === 'monte-carlo' && (
            <MonteCarloAnalysis
              data={filteredData}
              batchCloses={batchCloses}
              discountBatchCloses={batchCloseChoice === 'discount'}
              onDiscountBatchClosesChange={discount => setBatchCloseChoice(discount ? 'discount' : 'keep')}
            />
          )}

          {selectedAction === 'animate' && transitionLog && (
            <AnimateJourney
              data={filteredData}
              log={transitionLog}
              merges={stateMerges}
              hiddenStates={hiddenStates}
              typeColours={typeColours}
            />
          )}
          </div>
        </div>
      )}
      </div>

      {/* The footer rule closes the sheet, the way a printed form states its own
          provenance at the bottom of the page. */}
      <footer className="container mx-auto px-4 pb-8">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t-2 border-gray-900 pt-2 text-[0.6875rem] uppercase tracking-[0.12em] text-gray-600">
          <span>Flowgauge</span>
          <span className="sheet-figure">Ljomi Systems</span>
          <span className="ml-auto">Read for deviation, not for comfort</span>
        </div>
      </footer>
    </main>
  )
}

/** A stamped field on the sheet's banner: boxed label, value set in mono. */
function SheetField({ label, value }: { label: string; value: string }) {
  return (
    <span className="sheet-field flex items-baseline gap-1.5 px-2 py-1">
      <span className="opacity-70">{label}</span>
      <span className="font-bold">{value}</span>
    </span>
  )
}