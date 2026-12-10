'use client'

import Modal from '@/components/Modal'
import FlowgaugeLogo from '@/components/FlowgaugeLogo'

export default function AboutModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="About Flowgauge" hideTitle onClose={onClose}>
      <div className="max-w-md mx-auto">
        <FlowgaugeLogo loop />
        <p className="mt-8 text-center text-gray-700 leading-relaxed">
          Flowgauge was developed by Andy Deighton of <a href="https://ljomi-systems.com" target="_blank" rel="noopener noreferrer">Ljomi Systems Ltd</a>. Why spend
          money on 3rd party software when you can use Flowgauge instead?<br/>
          Recently added:
        </p>
        {/* Newest first. The list scrolls inside a fixed height so the dialog stays the same size as entries are added. */}
        <div
          className="mt-2 max-h-64 overflow-y-auto border border-gray-300 bg-gray-50 px-4 py-3"
          tabIndex={0}
          role="region"
          aria-label="Recently added features"
        >
          <ul className="list-disc space-y-2 pl-5 text-gray-700">
            <li>Analyses wheel: every analysis sits on a wheel round a centre that describes whichever one you point at, or says why your file can’t support it. On each analysis page the analyses are a row of icon discs in the same style: point at one to see what it shows, or use the last disc to go back to the full wheel. Both follow the chosen theme</li>
            <li>Aging Work In Progress pace bands: each workflow-state column gets its own colour bands, from how old finished items were when they left that state. An item is read against its own step, not the whole process: red means it is older than 95% of the work that went through that step. A state needs 10 finished items through it. The Bands control switches back to whole-process bands</li>
            <li>Aging Work In Progress stalled items: an item that has sat in one state for more than the days you set is drawn as a square with a red edge, and its tooltip says how long it has been there</li>
            <li>Aging Work In Progress readings under the chart: items in progress with their average and total age, the oldest item, how many are behind pace (or past the SLE), the state with the most of them, and the stalled count. They go into the PNG export</li>
            <li>Aging Work In Progress age cursor: move the pointer over the chart and a line reads off the age at that height</li>
            <li>Aging Work In Progress counts on dots: when several items share an age, the number is printed on the dot</li>
            <li>Aging Work In Progress questions for the team: under the chart, what to ask about an item in the red or stalled: was it ready, is it still worth doing, is it too big, and are the oldest items the ones nearest done</li>
            <li>Time Spent in State PNG export now includes the readings under the chart, with the slowest state flagged</li>
            <li>Animate: pick an item from a file of status changes and watch it travel state to state, each landing dated, with moves back to an earlier state in red</li>
            <li>Transition logs: upload one row per status change (<code>item_id</code>, <code>transition_date</code>, <code>from_state</code>, <code>to_state</code>), or a Jira status-change export as it is. Work starts at the first move to In Progress and ends at the final move to Done</li>
            <li>Workflow states panel: merge states by giving them the same name, and untick states to leave them out of the state charts</li>
            <li>Aging Work In Progress by workflow state: one column per state, in workflow order</li>
            <li>Time Spent in State from transitions: every visit to a state counted, with a tail figure per state and the slowest state flagged</li>
            <li>Trace an item on Cycle Time Analysis, Aging Work In Progress or Time Spent in State: its days in each workflow state, read against finished items, with states it skipped or has not reached yet marked</li>
          </ul>
        </div>
         <p className="mt-4 text-center text-gray-700 leading-relaxed">
          More features coming soon!
         </p>
      </div>
    </Modal>
  )
}
