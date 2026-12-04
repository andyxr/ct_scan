const SCALE = 2
const PADDING = 16
/** Space between the chart and a panel drawn under it. */
const APPEND_GAP = 16

/**
 * Rasterises a Recharts SVG and downloads it. Safe from canvas tainting because
 * Recharts emits plain inline SVG with no foreignObject or embedded images.
 * An HTML panel passed as `append` (boxes and text only, such as a row of
 * readings) is painted under the chart at its on-screen size.
 */
export async function exportSvgToPng(
  svg: SVGSVGElement,
  filename: string,
  background: string,
  append?: HTMLElement | null
): Promise<void> {
  const rect = svg.getBoundingClientRect()
  const appendRect = append?.getBoundingClientRect()
  const width = Math.max(rect.width, appendRect?.width ?? 0)
  const height = rect.height + (appendRect ? APPEND_GAP + appendRect.height : 0)

  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(rect.width))
  clone.setAttribute('height', String(rect.height))
  // Axis and label fonts come from external CSS, which the raster cannot reach,
  // so the sheet's mono family is named here. Resolved from the live custom
  // property rather than hard-coded, so the export cannot drift from the screen
  // it was taken from; the literal stack is the fallback for a raster taken
  // before the font variable has resolved.
  const sheetMono = getComputedStyle(document.documentElement)
    .getPropertyValue('--font-figure')
    .trim()
  clone.style.fontFamily = [sheetMono, '"Roboto Mono"', 'ui-monospace', 'monospace']
    .filter(Boolean)
    .join(', ')
  clone.style.fontVariantNumeric = 'tabular-nums lining-nums'
  inlineThemeFilters(svg, clone)

  const xml = new XMLSerializer().serializeToString(clone)
  const source = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)

  const image = await loadImage(source)

  const canvas = document.createElement('canvas')
  canvas.width = (width + PADDING * 2) * SCALE
  canvas.height = (height + PADDING * 2) * SCALE

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not get a 2D canvas context')
  }

  ctx.scale(SCALE, SCALE)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, width + PADDING * 2, height + PADDING * 2)
  ctx.drawImage(image, PADDING, PADDING, rect.width, rect.height)
  if (append) {
    await document.fonts?.ready
    paintElement(ctx, append, append, PADDING, PADDING + rect.height + APPEND_GAP)
  }

  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png')
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
}

/**
 * A theme can draw a chart through SVG filters set from CSS (Paper's hand-drawn
 * pens). That CSS, and the filter defs it points at, live outside the chart, so
 * the clone would export clean. Copy each element's computed filter and stroke
 * ends onto the clone, and the referenced filters into its own <defs>.
 */
function inlineThemeFilters(svg: SVGSVGElement, clone: SVGSVGElement): void {
  const live = [svg, ...svg.querySelectorAll('*')]
  const copies = [clone, ...clone.querySelectorAll('*')]
  const filterIds = new Set<string>()

  live.forEach((el, i) => {
    const copy = copies[i] as SVGElement | undefined
    if (!copy) return
    const style = getComputedStyle(el)
    const id = /url\(["']?#([^"')]+)["']?\)/.exec(style.filter)?.[1]
    if (id) {
      filterIds.add(id)
      copy.setAttribute('filter', `url(#${id})`)
    }
    if (style.strokeLinecap === 'round') copy.setAttribute('stroke-linecap', 'round')
    if (style.strokeLinejoin === 'round') copy.setAttribute('stroke-linejoin', 'round')
  })

  if (filterIds.size === 0) return
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
  filterIds.forEach((id) => {
    const filter = document.getElementById(id)
    if (filter) defs.appendChild(filter.cloneNode(true))
  })
  clone.insertBefore(defs, clone.firstChild)
}

/**
 * Paints an element's backgrounds, borders and text onto the canvas, at its
 * layout relative to `origin`, which lands at (x, y). Styles are read from the
 * live page, so the active theme carries into the export. Anything marked
 * data-export-skip (a button, say) is left out.
 */
function paintElement(ctx: CanvasRenderingContext2D, el: Element, origin: Element, x: number, y: number): void {
  if (el instanceof HTMLElement && el.dataset.exportSkip !== undefined) return
  const style = getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden') return
  const base = origin.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  const left = x + box.left - base.left
  const top = y + box.top - base.top

  if (!isTransparent(style.backgroundColor)) {
    ctx.fillStyle = style.backgroundColor
    ctx.fillRect(left, top, box.width, box.height)
  }
  // Each border sits inside the edge it belongs to.
  const { width: bw, height: bh } = box
  const sides: [string, string, string, (w: number) => [number, number, number, number]][] = [
    [style.borderTopWidth, style.borderTopStyle, style.borderTopColor, w => [left, top, bw, w]],
    [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor, w => [left, top + bh - w, bw, w]],
    [style.borderLeftWidth, style.borderLeftStyle, style.borderLeftColor, w => [left, top, w, bh]],
    [style.borderRightWidth, style.borderRightStyle, style.borderRightColor, w => [left + bw - w, top, w, bh]],
  ]
  for (const [width, kind, colour, rect] of sides) {
    const w = parseFloat(width)
    if (!w || kind === 'none' || isTransparent(colour)) continue
    ctx.fillStyle = colour
    ctx.fillRect(...rect(w))
  }

  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) paintText(ctx, child as Text, style, base, x, y)
    else if (child.nodeType === Node.ELEMENT_NODE) paintElement(ctx, child as Element, origin, x, y)
  }
}

/** Draws a text node line by line where the browser broke it, in its parent's font and ink. */
function paintText(ctx: CanvasRenderingContext2D, node: Text, style: CSSStyleDeclaration, base: DOMRect, x: number, y: number): void {
  const source = node.data
  if (!source.trim()) return
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  ctx.fillStyle = style.color
  ctx.textBaseline = 'alphabetic'
  const spacing = parseFloat(style.letterSpacing)
  if ('letterSpacing' in ctx) ctx.letterSpacing = Number.isFinite(spacing) ? `${spacing}px` : '0px'
  const ascent = ctx.measureText('Hg').fontBoundingBoxAscent

  // Group characters into the lines the browser laid them out on.
  const range = document.createRange()
  const lines: { text: string; left: number; top: number }[] = []
  for (let i = 0; i < source.length; i++) {
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const r = range.getClientRects()[0]
    if (!r) continue
    const line = lines[lines.length - 1]
    if (line && Math.abs(line.top - r.top) < 1) line.text += source[i]
    else lines.push({ text: source[i], left: r.left, top: r.top })
  }
  for (const line of lines) {
    const text = transformText(line.text.replace(/\s+/g, ' '), style.textTransform)
    ctx.fillText(text, x + line.left - base.left, y + line.top - base.top + ascent)
  }
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
}

function transformText(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase()
  if (transform === 'lowercase') return text.toLowerCase()
  return text
}

function isTransparent(colour: string): boolean {
  return colour === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(colour) || /\/\s*0\)$/.test(colour)
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not render the chart image'))
    image.src = source
  })
}
