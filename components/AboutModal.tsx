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
        <ul className="list-disc list-inside mt-2 text-gray-700">
           <li>Animate: pick an item from a file of status changes and watch it travel state to state, each landing dated, with moves back to an earlier state in red</li>
           <li>Transition logs: upload one row per status change (<code>item_id</code>, <code>transition_date</code>, <code>from_state</code>, <code>to_state</code>), or a Jira status-change export as it is. Work starts at the first move to In Progress and ends at the final move to Done</li>
           <li>Workflow states panel: merge states by giving them the same name, and untick states to leave them out of the state charts</li>
           <li>Aging Work In Progress by workflow state: one column per state, in workflow order</li>
          <li>Aging Work In Progress pace bands: each state column is coloured by how old finished items were when they left that state, so an item is read against its own step, not the whole process. A state needs 10 finished items through it</li>
          <li>Aging Work In Progress stalled items and insights: an item that has sat in one state past a set number of days is drawn as a square; readings under the chart give the count and average age, the oldest item, how many are behind pace (or past the SLE), the state with the most of them, and the stalled count. They go into the PNG export</li>
           <li>Time Spent in State from transitions: every visit to a state counted, with a tail figure per state and the slowest state flagged</li>
           <li>Trace an item on Cycle Time Analysis, Aging Work In Progress or Time Spent in State: its days in each workflow state, read against finished items, with states it skipped or has not reached yet marked</li>
         </ul>
         <p className="mt-4 text-center text-gray-700 leading-relaxed">
          More features coming soon!
         </p>
      </div>
    </Modal>
  )
}
