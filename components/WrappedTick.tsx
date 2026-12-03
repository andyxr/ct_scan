'use client'

import { SHEET_INK } from '@/lib/colours'

/** Column names wrapped onto lines of about 12 characters, so long state names don't collide. */
export default function WrappedTick(props: unknown) {
  const { x, y, payload } = props as { x?: number; y?: number; payload?: { value?: string } }
  if (typeof x !== 'number' || typeof y !== 'number') return <g />
  const lines: string[] = []
  for (const word of String(payload?.value ?? '').split(' ')) {
    const last = lines[lines.length - 1]
    if (last && (last + ' ' + word).length <= 12) lines[lines.length - 1] = last + ' ' + word
    else lines.push(word)
  }
  return (
    <text x={x} y={y + 12} textAnchor="middle" fontSize={12} fill={SHEET_INK.inkSoft}>
      {lines.map((line, i) => <tspan key={i} x={x} dy={i === 0 ? 0 : 14}>{line}</tspan>)}
    </text>
  )
}
