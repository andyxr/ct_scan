'use client'

import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { exportSvgToPng } from '@/lib/png'
import { SHEET_INK } from '@/lib/colours'

type Status = 'idle' | 'exporting' | 'error'

const LABELS: Record<Status, string> = {
  idle: 'Export PNG',
  exporting: 'Exporting...',
  error: 'Export failed',
}

interface ExportPngButtonProps {
  targetRef: React.RefObject<HTMLDivElement | null>
  filename: string
  /** A panel under the chart, such as its readings, painted into the PNG below it. */
  appendRef?: React.RefObject<HTMLElement | null>
}

export default function ExportPngButton({ targetRef, filename, appendRef }: ExportPngButtonProps) {
  const [status, setStatus] = useState<Status>('idle')
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (resetTimer.current !== null) {
        clearTimeout(resetTimer.current)
      }
    }
  }, [])

  const handleClick = async () => {
    const svg = targetRef.current?.querySelector('svg')
    if (!svg) {
      setStatus('error')
      resetTimer.current = setTimeout(() => setStatus('idle'), 3000)
      return
    }

    setStatus('exporting')
    try {
      // The exported chart keeps the active theme's plot surface, so a PNG dropped
      // into a deck still reads as the screen it was taken from.
      const surface = getComputedStyle(document.documentElement)
        .getPropertyValue('--sheet-stock-raised')
        .trim()
      await exportSvgToPng(svg, filename, surface || SHEET_INK.stockRaised, appendRef?.current)
      setStatus('idle')
    } catch {
      setStatus('error')
      resetTimer.current = setTimeout(() => setStatus('idle'), 3000)
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={status === 'exporting'}
      className="flex items-center gap-2 px-3 py-1.5 text-sm border border-gray-300 rounded hover:bg-gray-50 text-gray-700 disabled:opacity-50"
    >
      <Download className="w-4 h-4" />
      {LABELS[status]}
    </button>
  )
}
